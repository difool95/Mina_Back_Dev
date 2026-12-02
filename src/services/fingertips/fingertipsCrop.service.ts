import { CROP } from '../../lib/constants.js'
import type { CropRequest } from '../../types/fingertips.types.js'
import { markStatus } from '../mma/mma.service.js'
import { ffmpeg } from '../mma/mmaVideo.service.js'
import { putObject } from '../r2.service.js'
import { startFingertips } from './fingertips.service.js'

//This method starts an Edit Crop: the video on show cut to the box picked in the studio, with ffmpeg on this server, so it is free (no charge, no AI,
//no third party). The box comes as fractions of the video, which ffmpeg scales by the video's own size (`iw`, `ih`), kept even as H.264 needs.
//Only the picture is re-encoded; the sound is copied. It is a fingertips generation like the picture tools, so it shows in the studio and the profile.
export function startCrop(userId: string, { videoUrl, x, y, width, height }: CropRequest) {
  return startFingertips(userId, 'crop', { imageUrl: videoUrl }, async (run) => {
    // Set first: a crop that fails is still priced as Crop's nothing rather than by a lane it does not have.
    run.spend.image = { engine: 'ffmpeg', tool: 'crop', model: CROP.model, usd: CROP.usd }
    markStatus(run.generationId, 'generating')

    const response = await fetch(videoUrl)
    if (!response.ok) throw new Error(`Could not read ${videoUrl} (${response.status})`)

    const even = (expression: string) => `trunc(${expression}/2)*2`
    const cropped = await ffmpeg({ 'video.mp4': Buffer.from(await response.arrayBuffer()) }, (files, output) => [
      '-y',
      '-i',
      files['video.mp4']!,
      '-vf',
      `crop=${even(`iw*${width}`)}:${even(`ih*${height}`)}:${even(`iw*${x}`)}:${even(`ih*${y}`)}`,
      ...CROP.encode,
      output,
    ])

    return { url: await putObject(`${run.outputPath}.mp4`, cropped, 'video/mp4') }
  })
}
