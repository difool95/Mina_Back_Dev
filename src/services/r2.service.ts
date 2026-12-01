import { createHmac } from 'node:crypto'

import { env } from '../config/env.js'
import { R2_DOWNLOAD_LINK_SECONDS } from '../lib/constants.js'
import { hmac, sha256 } from '../lib/hash.js'

const R2_HOST = `${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`

/** The SigV4 signature of `canonicalRequest`, made at `amzDate` within `scope`, with the R2 secret key. */
function r2Signature(amzDate: string, scope: string, canonicalRequest: string) {
  const signingKey = ['auto', 's3', 'aws4_request'].reduce(hmac, hmac(`AWS4${env.R2_SECRET_ACCESS_KEY}`, amzDate.slice(0, 8)))

  return createHmac('sha256', signingKey)
    .update(['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonicalRequest)].join('\n'))
    .digest('hex')
}

/** URI-encoded as SigV4 wants it: `encodeURIComponent`, plus the five characters it leaves alone. */
const encodeRfc3986 = (value: string) =>
  encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)

//This method is for making requests to the R2 storage service. It takes the HTTP method (PUT or DELETE), the key of the object to be stored or deleted,
// and an optional file object containing the body and content type of the file to be stored, and signs the request with the appropriate AWS signature.
async function r2Request(method: 'PUT' | 'DELETE', key: string, file?: { body: Buffer; contentType: string }) {
  const host = R2_HOST
  const path = `/${env.R2_BUCKET}/${key}`
  const amzDate = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')
  const scope = `${amzDate.slice(0, 8)}/auto/s3/aws4_request`
  const payloadHash = sha256(file?.body ?? '')

  // Sorted by name, as the signature requires. fetch sends Host itself.
  const sent = {
    ...(file && { 'content-type': file.contentType }),
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  }
  const signed = Object.entries({ ...sent, host }).sort(([a], [b]) => a.localeCompare(b))
  const signedHeaders = signed.map(([name]) => name).join(';')
  const canonicalRequest = [
    method,
    path,
    '',
    ...signed.map(([name, value]) => `${name}:${value}`),
    '',
    signedHeaders,
    payloadHash,
  ].join('\n')
  const signature = r2Signature(amzDate, scope, canonicalRequest)

  const response = await fetch(`https://${host}${path}`, {
    method,
    headers: {
      ...sent,
      authorization: `AWS4-HMAC-SHA256 Credential=${env.R2_ACCESS_KEY_ID}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
    ...(file && { body: file.body }),
  })

  if (!response.ok) throw new Error(`R2 ${method} failed (${response.status}): ${await response.text()}`)
}

/** Stores a file in the R2 bucket and returns its public URL. */
export async function putObject(key: string, body: Buffer, contentType: string) {
  await r2Request('PUT', key, { body, contentType })

  return `${env.R2_PUBLIC_BASE_URL}/${key}`
}

export function deleteObject(key: string) {
  return r2Request('DELETE', key)
}

/**
 * A link that downloads `key` straight from R2 under `filename`: signed in its query (SigV4), valid for
 * R2_DOWNLOAD_LINK_SECONDS, and asking R2 to answer `Content-Disposition: attachment`. Opened by the browser
 * itself, so it saves the file with its own download bar, and nothing passes through this server.
 * The name is sent twice: plain ASCII for every browser, and UTF-8 for those that read it.
 */
export function signedDownloadUrl(key: string, filename: string) {
  const path = `/${env.R2_BUCKET}/${key.split('/').map(encodeRfc3986).join('/')}`
  const amzDate = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')
  const scope = `${amzDate.slice(0, 8)}/auto/s3/aws4_request`
  const asciiName = filename.replace(/[^\x20-\x7e]|["\\]/g, '_')

  const params: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${env.R2_ACCESS_KEY_ID}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(R2_DOWNLOAD_LINK_SECONDS),
    'X-Amz-SignedHeaders': 'host',
    'response-content-disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeRfc3986(filename)}`,
  }
  // Sorted by byte order, as the signature requires: the `X-Amz-` keys before `response-`.
  const query = Object.entries(params)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, value]) => `${encodeRfc3986(name)}=${encodeRfc3986(value)}`)
    .join('&')
  const canonicalRequest = ['GET', path, query, `host:${R2_HOST}`, '', 'host', 'UNSIGNED-PAYLOAD'].join('\n')

  return `https://${R2_HOST}${path}?${query}&X-Amz-Signature=${r2Signature(amzDate, scope, canonicalRequest)}`
}
