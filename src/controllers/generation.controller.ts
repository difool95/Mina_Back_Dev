import type { Request, Response } from 'express'
import { z } from 'zod'

import { env } from '../config/env.js'
import { signedDownloadUrl } from '../services/r2.service.js'
import { restoreGeneration } from '../services/generations.service.js'

/**
 * A creation's download link: one of our R2 files (never a URL of the browser's choosing), saved by the
 * browser under `filename` with its own download bar.
 */
export function postDownloadLink(req: Request, res: Response) {
  const base = `${env.R2_PUBLIC_BASE_URL}/`
  const { url, filename } = z
    .object({ url: z.string().startsWith(base), filename: z.string().trim().min(1).max(200) })
    .parse(req.body)

  // The URL's path is encoded (a scene library picture sits under "Website%20Assets/…"): its key is the decoded path.
  const key = decodeURIComponent(url.slice(base.length).split(/[?#]/)[0]!)

  res.json({ url: signedDownloadUrl(key, filename) })
}

/** Brings back a generation a user deleted, while it can still be restored. */
export async function postRestoreGeneration(req: Request, res: Response) {
  const { generationId } = z.object({ generationId: z.uuid() }).parse(req.params)

  res.json(await restoreGeneration(generationId))
}
