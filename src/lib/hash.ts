import { createHash, createHmac } from 'node:crypto'

/** SHA-256 of `data`, in hex: what request signatures (R2, BytePlus) hash payloads and requests with. */
export const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')

/** HMAC-SHA256 of `data` under `key`, as raw bytes, to chain into a signing key. */
export const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest()
