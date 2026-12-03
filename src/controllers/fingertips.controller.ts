import type { Request, Response } from 'express'
import { z } from 'zod'

import { env } from '../config/env.js'
import { startErase } from '../services/fingertips/fingertipsErase.service.js'
import { startExpand } from '../services/fingertips/fingertipsExpand.service.js'
import { startCrop } from '../services/fingertips/fingertipsCrop.service.js'
import { startGif } from '../services/fingertips/fingertipsGif.service.js'
import { startNoBackground, startNoBackgroundAll } from '../services/fingertips/fingertipsNoBackground.service.js'
import { startNoSubject, startNoSubjectAll } from '../services/fingertips/fingertipsNoSubject.service.js'
import { startFps } from '../services/fingertips/fingertipsFps.service.js'
import { startResolution } from '../services/fingertips/fingertipsResolution.service.js'
import { startTweak } from '../services/fingertips/fingertipsTweak.service.js'
import { startVectorize, startVectorizeAll } from '../services/fingertips/fingertipsVectorize.service.js'
import { startVideoEdit } from '../services/fingertips/fingertipsVideoEdit.service.js'

const fingertipsBody = z.object({
  // One of our R2 files, never a URL of the browser's choosing, which the API would go and fetch.
  imageUrl: z.string().startsWith(`${env.R2_PUBLIC_BASE_URL}/`),
  brief: z.string().trim().min(4),
  lane: z.enum(['niche', 'creative', 'creative_plus']),
  aspectRatio: z.enum(['9:16', '16:9', '3:4', '4:3', '2:3', '3:2', '1:1']),
  platform: z.enum(['tiktok', 'instagram-post', 'print', 'square']),
})

/** Tweak: charges the lane, starts the edit, and answers at once with the generation to poll. */
export async function postTweak(req: Request, res: Response) {
  // requireUser has already resolved this from the verified bearer token.
  res.json(await startTweak(req.userId!, fingertipsBody.parse(req.body)))
}

/** Vectorize: the same body without the note. */
export async function postVectorize(req: Request, res: Response) {
  res.json(await startVectorize(req.userId!, fingertipsBody.omit({ brief: true }).parse(req.body)))
}

/** Vectorize All: the same body, with every picture of the carousel instead of one. */
export async function postVectorizeAll(req: Request, res: Response) {
  const body = fingertipsBody
    .omit({ brief: true, imageUrl: true })
    .extend({ imageUrls: z.array(fingertipsBody.shape.imageUrl).min(1) })

  res.json(await startVectorizeAll(req.userId!, body.parse(req.body)))
}

/** Remove Subject: the same body as Vectorize. */
export async function postNoSubject(req: Request, res: Response) {
  res.json(await startNoSubject(req.userId!, fingertipsBody.omit({ brief: true }).parse(req.body)))
}

/** Remove all Subject: the same body, with every picture of the carousel instead of one. */
export async function postNoSubjectAll(req: Request, res: Response) {
  const body = fingertipsBody
    .omit({ brief: true, imageUrl: true })
    .extend({ imageUrls: z.array(fingertipsBody.shape.imageUrl).min(1) })

  res.json(await startNoSubjectAll(req.userId!, body.parse(req.body)))
}

/** Remove BG: the same body as Remove Subject. */
export async function postNoBackground(req: Request, res: Response) {
  res.json(await startNoBackground(req.userId!, fingertipsBody.omit({ brief: true }).parse(req.body)))
}

/** Remove all BG: the same body, with every picture of the carousel instead of one. */
export async function postNoBackgroundAll(req: Request, res: Response) {
  const body = fingertipsBody
    .omit({ brief: true, imageUrl: true })
    .extend({ imageUrls: z.array(fingertipsBody.shape.imageUrl).min(1) })

  res.json(await startNoBackgroundAll(req.userId!, body.parse(req.body)))
}

/** Expand: the same body as Remove BG, its `aspectRatio` being the ratio picked in the Expand bar. */
export async function postExpand(req: Request, res: Response) {
  res.json(await startExpand(req.userId!, fingertipsBody.omit({ brief: true }).parse(req.body)))
}

/** Edit GIF: the video on show (one of our R2 files) and the GIF's width, 480 or 1080 pixels. Free, so no lane. */
export async function postGif(req: Request, res: Response) {
  const body = z.object({
    videoUrl: fingertipsBody.shape.imageUrl,
    width: z.union([z.literal(480), z.literal(1080)]),
  })

  res.json(await startGif(req.userId!, body.parse(req.body)))
}

/** Edit Crop: the video on show (one of our R2 files) and the part kept, as fractions of the video that stay inside it. Free, so no lane. */
export async function postCrop(req: Request, res: Response) {
  const share = z.number().min(0).max(1)
  const body = z
    .object({ videoUrl: fingertipsBody.shape.imageUrl, x: share, y: share, width: share.positive(), height: share.positive() })
    .refine(({ x, width }) => x + width <= 1, 'The box runs past the video')
    .refine(({ y, height }) => y + height <= 1, 'The box runs past the video')

  res.json(await startCrop(req.userId!, body.parse(req.body)))
}

/** Edit Resolution: the video on show (one of our R2 files) and the resolution it is made into. Priced by the service, from the video itself. */
export async function postResolution(req: Request, res: Response) {
  const body = z.object({ videoUrl: fingertipsBody.shape.imageUrl, resolution: z.enum(['720p', '1080p', '4k']) })

  res.json(await startResolution(req.userId!, body.parse(req.body)))
}

/** Edit FPS: the video on show (one of our R2 files) and the frame rate it is made into. Priced by the service, from the video itself. */
export async function postFps(req: Request, res: Response) {
  const body = z.object({ videoUrl: fingertipsBody.shape.imageUrl, fps: z.union([z.literal(12), z.literal(24), z.literal(30), z.literal(60), z.literal(120)]) })

  res.json(await startFps(req.userId!, body.parse(req.body)))
}

/** Erase and Tweak on a video: the video on show (one of our R2 files) and the user's note. Priced by the service, from the video itself. */
const videoEditBody = z.object({ videoUrl: fingertipsBody.shape.imageUrl, brief: fingertipsBody.shape.brief })

export async function postVideoErase(req: Request, res: Response) {
  res.json(await startVideoEdit(req.userId!, 'video_eraser', videoEditBody.parse(req.body)))
}

export async function postVideoTweak(req: Request, res: Response) {
  res.json(await startVideoEdit(req.userId!, 'video_tweak', videoEditBody.parse(req.body)))
}

/** Erase: the same body as Remove BG, with the mask drawn in the browser as a PNG data URL. */
export async function postErase(req: Request, res: Response) {
  const body = fingertipsBody.omit({ brief: true }).extend({ mask: z.string().startsWith('data:image/png;base64,') })

  res.json(await startErase(req.userId!, body.parse(req.body)))
}
