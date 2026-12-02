import { createHmac } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

import { env } from '../../config/env.js'
import { ARK_ASSETS } from '../../lib/constants.js'
import { hmac, sha256 } from '../../lib/hash.js'

const ARK_HOST = 'ark.ap-southeast-1.byteplusapi.com'
const ARK_REGION = 'ap-southeast-1'
const ARK_SERVICE = 'ark'
const ARK_VERSION = '2024-01-01'

/**
 * One call to the Ark OpenAPI (the asset library), signed with BytePlus's HMAC-SHA256 scheme: the same
 * shape as R2's SigV4, with the key chained over date, region, service and "request". Returns `Result`.
 */
async function arkOpenApi<T>(action: string, body: object) {
  const payload = JSON.stringify(body)
  const xDate = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')
  const scope = `${xDate.slice(0, 8)}/${ARK_REGION}/${ARK_SERVICE}/request`
  const query = `Action=${action}&Version=${ARK_VERSION}`
  const payloadHash = sha256(payload)

  // Sorted by name, as the signature requires. fetch sends Host itself.
  const sent = { 'content-type': 'application/json', 'x-content-sha256': payloadHash, 'x-date': xDate }
  const signed = Object.entries({ ...sent, host: ARK_HOST }).sort(([a], [b]) => a.localeCompare(b))
  const signedHeaders = signed.map(([name]) => name).join(';')
  const canonicalRequest = ['POST', '/', query, ...signed.map(([name, value]) => `${name}:${value}`), '', signedHeaders, payloadHash].join('\n')
  const signingKey = [ARK_REGION, ARK_SERVICE, 'request'].reduce(hmac, hmac(env.BYTEPLUS_SECRET_ACCESS_KEY, xDate.slice(0, 8)))
  const signature = createHmac('sha256', signingKey)
    .update(['HMAC-SHA256', xDate, scope, sha256(canonicalRequest)].join('\n'))
    .digest('hex')

  const response = await fetch(`https://${ARK_HOST}/?${query}`, {
    method: 'POST',
    headers: {
      ...sent,
      authorization: `HMAC-SHA256 Credential=${env.BYTEPLUS_ACCESS_KEY_ID}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
    body: payload,
  })
  const json = (await response.json()) as { ResponseMetadata?: { Error?: { Code: string; Message: string } }; Result?: T }
  const error = json.ResponseMetadata?.Error
  if (!response.ok || error || !json.Result) {
    throw new Error(`BytePlus ${action} ${response.status}: ${error ? `${error.Code} ${error.Message}` : 'no result'}`)
  }

  return json.Result
}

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
