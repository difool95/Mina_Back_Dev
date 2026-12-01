import { env } from '../../config/env.js'
import { CROP } from '../../lib/constants.js'
import { cropEditParam } from '../../lib/fingertips/fingertipsLib.js'
import type { CropRequest } from '../../types/fingertips.types.js'
import { markStatus } from '../mma/mma.service.js'
import { putObject } from '../r2.service.js'
import { vodDirectEdit, vodPlayUrl, vodUploadByUrl } from '../thirdPartyClients/byteplus.client.js'
import { startFingertips } from './fingertips.service.js'

//This method starts an Edit Crop: the video on show cut to the box picked in the studio, by BytePlus VOD's Direct Edit. It is free (no charge, no AI).
//VOD only edits videos it holds, so the video is pulled into Mina's VOD space first; VOD's reading of it gives the pixel size the box is scaled to.
//The cropped video is then copied to R2, as a fingertips generation like the picture tools, so it shows in the studio and the profile.
export function startCrop(userId: string, { videoUrl, ...box }: CropRequest) {
  return startFingertips(userId, 'crop', { imageUrl: videoUrl }, async (run) => {
    // Set first: a crop that fails is still priced as Crop's nothing rather than by a lane it does not have.
    run.spend.image = { engine: 'vod', tool: 'crop', model: CROP.model, usd: CROP.usd }
    markStatus(run.generationId, 'generating')

    const source = await vodUploadByUrl(videoUrl)
    const outputVid = await vodDirectEdit(cropEditParam(source.Vid, source.SourceInfo, box, env.BYTEPLUS_VOD_SPACE))

    const response = await fetch(await vodPlayUrl(outputVid))
    if (!response.ok) throw new Error(`Could not read the cropped video (${response.status})`)

    return { url: await putObject(`${run.outputPath}.mp4`, Buffer.from(await response.arrayBuffer()), 'video/mp4') }
  })
}
