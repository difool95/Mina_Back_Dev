import { createHmac } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

import { env } from '../../config/env.js'
import { ARK_ASSETS, VOD } from '../../lib/constants.js'
import { hmac, sha256 } from '../../lib/hash.js'

/** Where one BytePlus OpenAPI service answers, and what its signature is scoped to. */
interface ByteplusService {
  host: string
  region: string
  service: string
}

const ARK: ByteplusService = { host: 'ark.ap-southeast-1.byteplusapi.com', region: 'ap-southeast-1', service: 'ark' }
const ARK_VERSION = '2024-01-01'

/** URI-encoded as the signature wants it: `encodeURIComponent`, plus the five characters it leaves alone. */
const encode = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)

/** `params` as a query or form string, sorted by name, as the signature requires. */
const queryString = (params: Record<string, string>) =>
  Object.entries(params)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, value]) => `${encode(name)}=${encode(value)}`)
    .join('&')

/**
 * One call to a BytePlus OpenAPI (Ark's asset library, VOD), signed with BytePlus's HMAC-SHA256 scheme: the
 * same shape as R2's SigV4, with the key chained over date, region, service and "request". Sent as a GET with
 * `query` only, or as a POST with a JSON or form body. Returns `Result`.
 */
async function byteplusApi<T>(
  api: ByteplusService,
  action: string,
  version: string,
  { query = {}, json, form }: { query?: Record<string, string>; json?: object; form?: Record<string, string> } = {},
) {
  const payload = json ? JSON.stringify(json) : form ? queryString(form) : ''
  const contentType = json ? 'application/json' : form ? 'application/x-www-form-urlencoded' : null
  const xDate = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')
  const scope = `${xDate.slice(0, 8)}/${api.region}/${api.service}/request`
  const canonicalQuery = queryString({ Action: action, Version: version, ...query })
  const payloadHash = sha256(payload)

  // Sorted by name, as the signature requires. fetch sends Host itself.
  const sent = { ...(contentType && { 'content-type': contentType }), 'x-content-sha256': payloadHash, 'x-date': xDate }
  const signed = Object.entries({ ...sent, host: api.host }).sort(([a], [b]) => a.localeCompare(b))
  const signedHeaders = signed.map(([name]) => name).join(';')
  const method = contentType ? 'POST' : 'GET'
  const canonicalRequest = [method, '/', canonicalQuery, ...signed.map(([name, value]) => `${name}:${value}`), '', signedHeaders, payloadHash].join('\n')
  const signingKey = [api.region, api.service, 'request'].reduce(hmac, hmac(env.BYTEPLUS_SECRET_ACCESS_KEY, xDate.slice(0, 8)))
  const signature = createHmac('sha256', signingKey)
    .update(['HMAC-SHA256', xDate, scope, sha256(canonicalRequest)].join('\n'))
    .digest('hex')

  const response = await fetch(`https://${api.host}/?${canonicalQuery}`, {
    method,
    headers: {
      ...sent,
      authorization: `HMAC-SHA256 Credential=${env.BYTEPLUS_ACCESS_KEY_ID}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
    ...(payload && { body: payload }),
  })
  const body = (await response.json()) as { ResponseMetadata?: { Error?: { Code: string; Message: string } }; Result?: T }
  const error = body.ResponseMetadata?.Error
  if (!response.ok || error || !body.Result) {
    throw new Error(`BytePlus ${action} ${response.status}: ${error ? `${error.Code} ${error.Message}` : 'no result'}`)
  }

  return body.Result
}

/** Asks `check` every VOD poll until it answers, giving up past VOD's timeout. */
async function pollVod<T>(what: string, check: () => Promise<T | null>) {
  const deadline = Date.now() + env.BYTEPLUS_VOD_TIMEOUT_MS
  for (;;) {
    const done = await check()
    if (done) return done
    if (Date.now() > deadline) throw new Error(`BytePlus VOD was still ${what}`)
    await sleep(env.BYTEPLUS_VOD_POLL_MS)
  }
}

/**
 * Registers a public file in one of Mina's asset groups, waits until Ark has processed it (Processing → Active),
 * and returns the `asset://` handle Seedance takes in place of the file's URL. A file Ark refuses
 * (Failed, e.g. its moderation) throws with Ark's code and message.
 */
export async function registerArkAsset(url: string, assetType: keyof typeof ARK_ASSETS.groups, name: string) {
  const { Id } = await byteplusApi<{ Id: string }>(ARK, 'CreateAsset', ARK_VERSION, {
    json: { GroupId: ARK_ASSETS.groups[assetType], URL: url, AssetType: assetType, Name: name.slice(0, 64) },
  })

  for (let checks = 0; ; checks++) {
    const asset = await byteplusApi<{ Status: string; Error?: { Code: string; Message: string } }>(ARK, 'GetAsset', ARK_VERSION, {
      json: { Id },
    })
    if (asset.Status === 'Active') return `asset://${Id}`
    if (asset.Status === 'Failed') throw new Error(`Ark refused the ${assetType.toLowerCase()}: ${asset.Error?.Code} ${asset.Error?.Message}`)
    if (checks === ARK_ASSETS.poll.maxChecks) throw new Error(`Ark was still processing the ${assetType.toLowerCase()}`)
    await sleep(ARK_ASSETS.poll.everyMs)
  }
}

/** Deletes an asset from the library for good: its handle stops working for Seedance at once. */
export const deleteArkAsset = (assetId: string) => byteplusApi<object>(ARK, 'DeleteAsset', ARK_VERSION, { json: { Id: assetId } })

const vod = (): ByteplusService => ({ host: env.BYTEPLUS_VOD_HOST, region: env.BYTEPLUS_VOD_REGION, service: 'vod' })

/** What VOD read of a video it pulled in: its id, size in pixels, length in seconds and frame rate. */
interface VodSource {
  Vid: string
  SourceInfo: { Width: number; Height: number; Duration: number; Fps?: number }
}

/** Pulls a public video into Mina's VOD space (`UploadMediaByUrl`) and waits until VOD has it, with what it read of it. */
export async function vodUploadByUrl(url: string) {
  const { Data } = await byteplusApi<{ Data: { JobId: string }[] }>(vod(), 'UploadMediaByUrl', VOD.mediaVersion, {
    form: { SpaceName: env.BYTEPLUS_VOD_SPACE, URLSets: JSON.stringify([{ SourceUrl: url, FileExtension: '.mp4' }]) },
  })
  const jobId = Data[0]!.JobId

  return pollVod('pulling the video in', async () => {
    const { Data: status } = await byteplusApi<{ Data: { MediaInfoList: (VodSource & { State: string })[] } }>(
      vod(),
      'QueryUploadTaskInfo',
      VOD.mediaVersion,
      { query: { JobIds: jobId } },
    )
    const job = status.MediaInfoList[0]
    if (job?.State === 'failed') throw new Error('BytePlus VOD could not pull the video in')

    return job?.State === 'success' ? job : null
  })
}

/** Runs a Direct Edit (`SubmitDirectEditTaskAsync`) and waits for it, returning the edited video's id. */
export async function vodDirectEdit(editParam: object) {
  const { ReqId } = await byteplusApi<{ ReqId: string }>(vod(), 'SubmitDirectEditTaskAsync', VOD.editVersion, {
    json: { Uploader: env.BYTEPLUS_VOD_SPACE, Application: 'VideoTrackToB', EditParam: editParam },
  })

  return pollVod('editing the video', async () => {
    const [task] = await byteplusApi<{ Status: string; Message?: string; OutputVid?: string }[]>(
      vod(),
      'GetDirectEditResult',
      VOD.editVersion,
      { json: { ReqIds: [ReqId] } },
    )
    if (task?.Status === 'failed_run' || task?.Status === 'user_canceled') throw new Error(`BytePlus VOD edit ${task.Status}: ${task.Message ?? ''}`)

    return task?.Status === 'success' && task.OutputVid ? task.OutputVid : null
  })
}

/**
 * A link to download a VOD video from (`GetPlayInfo`): the space must publish on upload and have a playback domain.
 * Not asked for over HTTPS: only this server downloads it, and a space whose domain has no certificate has none for HTTPS.
 */
export async function vodPlayUrl(vid: string) {
  const { PlayInfoList } = await byteplusApi<{ PlayInfoList: { MainPlayUrl: string }[] }>(vod(), 'GetPlayInfo', VOD.mediaVersion, {
    query: { Vid: vid },
  })
  const url = PlayInfoList[0]?.MainPlayUrl
  if (!url) throw new Error(`BytePlus VOD has no play URL for ${vid}`)

  return url
}
