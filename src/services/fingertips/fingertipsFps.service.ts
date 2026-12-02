import { CROP, FPS_DOWN, FPS_UP } from '../../lib/constants.js'
import { lengthMatchas } from '../../lib/fingertips/fingertipsLib.js'
import type { FpsRequest } from '../../types/fingertips.types.js'
import { markStatus } from '../mma/mma.service.js'
import { ffmpeg, readVideo, videoInfo } from '../mma/mmaVideo.service.js'
import { putObject } from '../r2.service.js'
import { interpolateVodFps } from '../thirdPartyClients/byteplus.client.js'
import { startFingertips } from './fingertips.service.js'

//This method starts an Edit FPS: the video on show made into `fps` frames a second. The video is read here rather than trusted from the studio, as
//its length sets the price. Higher: BytePlus VOD's frame interpolation, charged per video by its length (the studio's tooltip says how much).
//Lower: ffmpeg on this server dropping frames, free, re-encoded as Crop's is. Either is a fingertips generation, as Edit Resolution's.
export async function startFps(userId: string, { videoUrl, fps }: FpsRequest) {
  const { seconds, width, height, fps: from } = await videoInfo(videoUrl)

  // Rounded, so a 23.976 fps video counts as 24.
  if (fps <= Math.round(from)) {
    return startFingertips(userId, 'fps_down', { imageUrl: videoUrl }, async (run) => {
      // Set first: a change that fails is still priced as its nothing rather than by a lane it does not have.
      run.spend.image = { engine: 'ffmpeg', tool: 'fps_down', model: FPS_DOWN.model, usd: FPS_DOWN.usd }
      markStatus(run.generationId, 'generating')

      const changed = await ffmpeg({ 'video.mp4': await readVideo(videoUrl) }, (files, output) => [
        '-y',
        '-i',
        files['video.mp4']!,
        '-vf',
        `fps=${fps}`,
        ...CROP.encode,
        output,
      ])

      return { url: await putObject(`${run.outputPath}.mp4`, changed, 'video/mp4') }
    })
  }

  return startFingertips(userId, 'fps_up', { imageUrl: videoUrl, matchas: lengthMatchas(FPS_UP.matchasPer5s[fps], seconds) }, async (run) => {
    markStatus(run.generationId, 'generating')
    const playUrl = await interpolateVodFps(videoUrl, fps)
    // BytePlus bills the output's minutes by its resolution band (the short side; lower than 720p counts as 720p) and frame rate band.
    const short = Math.min(width, height)
    const resolution = short <= 720 ? 720 : short <= 1080 ? 1080 : short <= 1440 ? 1440 : 2160
    const band = fps <= 30 ? 30 : fps <= 60 ? 60 : 120
    run.spend.image = { engine: 'byteplus', tool: 'fps_up', model: FPS_UP.model, usd: (seconds / 60) * FPS_UP.usdPerMinute[resolution][band] }

    // VOD's file stays in Mina's VOD space: it is copied to R2, where every edit lives.
    return { url: await putObject(`${run.outputPath}.mp4`, await readVideo(playUrl), 'video/mp4') }
  })
}
