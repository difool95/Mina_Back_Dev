import { createHmac } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

import { env } from '../../config/env.js'
import { ARK_ASSETS } from '../../lib/constants.js'
import { hmac, sha256 } from '../../lib/hash.js'

/** The two BytePlus OpenAPIs Mina calls: Ark's asset library, and VOD (Edit FPS's frame interpolation). */
const ARK = { host: 'ark.ap-southeast-1.byteplusapi.com', region: 'ap-southeast-1', service: 'ark' }
const VOD = { host: env.BYTEPLUS_VOD_HOST, region: env.BYTEPLUS_VOD_REGION, service: 'vod' }

/**
 * One call to a BytePlus OpenAPI, signed with BytePlus's HMAC-SHA256 scheme: the same shape as R2's SigV4,
 * with the key chained over date, region, service and "request". Returns `Result`. A GET (some VOD reads)
 * sends `body` as the query instead.
 */
async function openApi<T>(api: typeof ARK, version: string, action: string, body: Record<string, unknown>, method = 'POST') {
  const isGet = method === 'GET'
  const payload = isGet ? '' : JSON.stringify(body)
  const xDate = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')
  const scope = `${xDate.slice(0, 8)}/${api.region}/${api.service}/request`
  const query = new URLSearchParams({ Action: action, Version: version, ...(isGet ? (body as Record<string, string>) : {}) })
  query.sort()
  const payloadHash = sha256(payload)

  // Sorted by name, as the signature requires. fetch sends Host itself.
  const sent = { 'content-type': 'application/json', 'x-content-sha256': payloadHash, 'x-date': xDate }
  const signed = Object.entries({ ...sent, host: api.host }).sort(([a], [b]) => a.localeCompare(b))
  const signedHeaders = signed.map(([name]) => name).join(';')
  const canonicalRequest = [method, '/', query.toString(), ...signed.map(([name, value]) => `${name}:${value}`), '', signedHeaders, payloadHash].join('\n')
  const signingKey = [api.region, api.service, 'request'].reduce(hmac, hmac(env.BYTEPLUS_SECRET_ACCESS_KEY, xDate.slice(0, 8)))
  const signature = createHmac('sha256', signingKey)
    .update(['HMAC-SHA256', xDate, scope, sha256(canonicalRequest)].join('\n'))
    .digest('hex')

  const response = await fetch(`https://${api.host}/?${query}`, {
    method,
    headers: {
      ...sent,
      authorization: `HMAC-SHA256 Credential=${env.BYTEPLUS_ACCESS_KEY_ID}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
    ...(isGet ? {} : { body: payload }),
  })
  const json = (await response.json()) as { ResponseMetadata?: { Error?: { Code: string; Message: string } }; Result?: T }
  const error = json.ResponseMetadata?.Error
  if (!response.ok || error || !json.Result) {
    throw new Error(`BytePlus ${action} ${response.status}: ${error ? `${error.Code} ${error.Message}` : 'no result'}`)
  }

  return json.Result
}

const arkOpenApi = <T>(action: string, body: Record<string, unknown>) => openApi<T>(ARK, '2024-01-01', action, body)

/**
 * Registers a public file in one of Mina's asset groups, waits until Ark has processed it (Processing → Active),
 * and returns the `asset://` handle Seedance takes in place of the file's URL. A file Ark refuses
 * (Failed, e.g. its moderation) throws with Ark's code and message.
 */
export async function registerArkAsset(url: string, assetType: keyof typeof ARK_ASSETS.groups, name: string) {
  const { Id } = await arkOpenApi<{ Id: string }>('CreateAsset', {
    GroupId: ARK_ASSETS.groups[assetType],
    URL: url,
    AssetType: assetType,
    Name: name.slice(0, 64),
  })

  for (let checks = 0; ; checks++) {
    const asset = await arkOpenApi<{ Status: string; Error?: { Code: string; Message: string } }>('GetAsset', { Id })
    if (asset.Status === 'Active') return `asset://${Id}`
    if (asset.Status === 'Failed') throw new Error(`Ark refused the ${assetType.toLowerCase()}: ${asset.Error?.Code} ${asset.Error?.Message}`)
    if (checks === ARK_ASSETS.poll.maxChecks) throw new Error(`Ark was still processing the ${assetType.toLowerCase()}`)
    await sleep(ARK_ASSETS.poll.everyMs)
  }
}

/** Deletes an asset from the library for good: its handle stops working for Seedance at once. */
export const deleteArkAsset = (assetId: string) => arkOpenApi<object>('DeleteAsset', { Id: assetId })

/** Asks VOD again every BYTEPLUS_VOD_POLL_MS until `read` gives a value, up to BYTEPLUS_VOD_TIMEOUT_MS. */
async function pollVod<T>(what: string, read: () => Promise<T | undefined>) {
  for (const deadline = Date.now() + env.BYTEPLUS_VOD_TIMEOUT_MS; Date.now() < deadline; await sleep(env.BYTEPLUS_VOD_POLL_MS)) {
    const value = await read()
    if (value) return value
  }
  throw new Error(`BytePlus VOD was still busy with ${what}`)
}

/**
 * Frame interpolation on BytePlus VOD: the public video is imported into Mina's space, enhanced at the Fast tier
 * to `fps` (the AI inserting the frames in between, at the video's own resolution), and the new video's play URL
 * returned. Each step is VOD's own async job, polled until it is done; one that fails throws with VOD's word.
 */
export async function interpolateVodFps(url: string, fps: number) {
  const { JobId } = await openApi<{ JobId: string }>(VOD, '2023-01-01', 'UploadMediaByUrl', {
    SpaceName: env.BYTEPLUS_VOD_SPACE,
    URLSets: [{ SourceUrl: url }],
  })
  const sourceVid = await pollVod('the import', async () => {
    const { Data } = await openApi<{ Data: { MediaInfoList: { State: string; Vid: string }[] } }>(VOD, '2023-01-01', 'QueryUploadTaskInfo', {
      JobIds: JobId,
    }, 'GET')
    const media = Data.MediaInfoList[0]
    if (media?.State === 'failed') throw new Error('BytePlus VOD could not import the video')
    return media?.State === 'success' ? media.Vid : undefined
  })

  const { RunId } = await openApi<{ RunId: string }>(VOD, '2025-07-01', 'StartExecution', {
    Input: { Type: 'Vid', Vid: sourceVid },
    Operation: {
      Type: 'Task',
      Task: { Type: 'Enhance', Enhance: { Type: 'Moe', MoeEnhance: { Config: 'common', Target: { Fps: fps }, VideoStrategy: { EnhanceLevel: 'Fast' } } } },
    },
  })
  const outputVid = await pollVod('the frame interpolation', async () => {
    const execution = await openApi<{ Status: string; Output?: { Task?: { Enhance?: { Vid?: string } } } }>(VOD, '2025-07-01', 'GetExecution', { RunId }, 'GET')
    if (/fail|cancel/i.test(execution.Status)) throw new Error(`BytePlus VOD frame interpolation ${execution.Status}`)
    return execution.Status === 'Success' ? execution.Output?.Task?.Enhance?.Vid : undefined
  })

  const { PlayInfoList } = await openApi<{ PlayInfoList: { MainPlayUrl: string }[] }>(VOD, '2023-01-01', 'GetPlayInfo', { Vid: outputVid, Format: 'mp4' }, 'GET')
  const playUrl = PlayInfoList[0]?.MainPlayUrl
  if (!playUrl) throw new Error(`BytePlus VOD gave no play URL for ${outputVid}`)

  return playUrl
}
