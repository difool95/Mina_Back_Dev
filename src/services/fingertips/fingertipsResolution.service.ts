import { CROP, DOWNSCALE, UPSCALE, VIDEO_RESOLUTIONS } from '../../lib/constants.js'
import { upscaleMatchas } from '../../lib/fingertips/fingertipsLib.js'
import type { ResolutionRequest } from '../../types/fingertips.types.js'
import { markStatus } from '../mma/mma.service.js'
import { ffmpeg, videoInfo } from '../mma/mmaVideo.service.js'
import { putObject } from '../r2.service.js'
import { replicateRun } from '../thirdPartyClients/replicate.client.js'
import { startFingertips } from './fingertips.service.js'

async function readVideo(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not read ${url} (${response.status})`)

  return Buffer.from(await response.arrayBuffer())
}

//This method starts an Edit Resolution: the video on show made into `resolution`, by the short side of its frame. The video is read here rather than
//trusted from the studio, as its length sets the price. Higher: Crystal on Replicate, charged per video by its length (the studio's tooltip says how much).
//Lower: ffmpeg on this server, free, re-encoded as Crop's is. Either is a fingertips generation, so the new video joins the studio's carousel and the profile.
export async function startResolution(userId: string, { videoUrl, resolution }: ResolutionRequest) {
  const { seconds, width, height } = await videoInfo(videoUrl)
  const from = Math.min(width, height)
  const to = VIDEO_RESOLUTIONS[resolution]

  if (to <= from) {
    return startFingertips(userId, 'downscale', { imageUrl: videoUrl }, async (run) => {
      // Set first: a downscale that fails is still priced as its nothing rather than by a lane it does not have.
      run.spend.image = { engine: 'ffmpeg', tool: 'downscale', model: DOWNSCALE.model, usd: DOWNSCALE.usd }
      markStatus(run.generationId, 'generating')

      // The short side to `to`, the long one following the frame's shape (-2 keeps it even, as H.264 needs).
      const scaled = await ffmpeg({ 'video.mp4': await readVideo(videoUrl) }, (files, output) => [
        '-y',
        '-i',
        files['video.mp4']!,
        '-vf',
        `scale='if(gt(iw,ih),-2,${to})':'if(gt(iw,ih),${to},-2)':flags=lanczos`,
        ...CROP.encode,
        output,
      ])

      return { url: await putObject(`${run.outputPath}.mp4`, scaled, 'video/mp4') }
    })
  }

  const scale = to / from

  return startFingertips(userId, 'upscale', { imageUrl: videoUrl, matchas: upscaleMatchas(resolution, seconds) }, async (run) => {
    markStatus(run.generationId, 'generating')
    const upscaledUrl = await replicateRun(UPSCALE.model, { video: videoUrl, scale_factor: scale })
    const megapixels = (width * scale * height * scale) / 1_000_000
    run.spend.image = { engine: 'replicate', tool: 'upscale', model: UPSCALE.model, usd: megapixels * seconds * UPSCALE.usdPerMegapixelSecond }

    // Replicate's file only lasts an hour: it is copied to R2.
    return { url: await putObject(`${run.outputPath}.mp4`, await readVideo(upscaledUrl), 'video/mp4') }
  })
}
