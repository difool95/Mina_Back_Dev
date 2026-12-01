import { GIF } from '../../lib/constants.js'
import type { GifRequest } from '../../types/fingertips.types.js'
import { markStatus } from '../mma/mma.service.js'
import { ffmpeg } from '../mma/mmaVideo.service.js'
import { putObject } from '../r2.service.js'
import { startFingertips } from './fingertips.service.js'

//This method turns a video into a looping GIF with ffmpeg, in two passes so its colours stay clean: a palette built from the footage
//itself, then the GIF drawn with that palette. 12 fps, `width` pixels wide (the height follows the video's shape), cut at 250 frames.
async function videoToGif(video: Buffer, width: GifRequest['width']) {
  // Both passes read the same part of the video, so the palette is built from exactly the frames the GIF shows.
  const seconds = String(GIF.maxFrames / GIF.fps)
  const frames = `fps=${GIF.fps},scale=${width}:-1:flags=lanczos`

  const palette = await ffmpeg(
    { 'video.mp4': video },
    (files, output) => ['-y', '-t', seconds, '-i', files['video.mp4']!, '-vf', `${frames},palettegen`, output],
    'palette.png',
  )

  return ffmpeg(
    { 'video.mp4': video, 'palette.png': palette },
    (files, output) => [
      '-y',
      '-t',
      seconds,
      '-i',
      files['video.mp4']!,
      '-i',
      files['palette.png']!,
      '-lavfi',
      `${frames}[x];[x][1:v]paletteuse`,
      '-frames:v',
      String(GIF.maxFrames),
      // 0 is forever.
      '-loop',
      '0',
      output,
    ],
    'output.gif',
  )
}

//This method starts an Edit GIF: the video on show as a GIF, made here with ffmpeg, so it is free (no charge, no AI, no third party).
//It is a fingertips generation like the picture tools, so it shows in the profile; the studio downloads it once done.
export function startGif(userId: string, { videoUrl, width }: GifRequest) {
  return startFingertips(userId, 'gif', { imageUrl: videoUrl }, async (run) => {
    // Set first: a GIF that fails is still priced as GIF's nothing rather than by a lane it does not have.
    run.spend.image = { engine: 'ffmpeg', tool: 'gif', model: GIF.model, usd: GIF.usd }
    markStatus(run.generationId, 'generating')

    const response = await fetch(videoUrl)
    if (!response.ok) throw new Error(`Could not read ${videoUrl} (${response.status})`)
    const gif = await videoToGif(Buffer.from(await response.arrayBuffer()), width)

    return { url: await putObject(`${run.outputPath}.gif`, gif, 'image/gif') }
  })
}
