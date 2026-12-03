import type Anthropic from '@anthropic-ai/sdk'

import { SEEDANCE, SEEDANCE_PRICES, VIDEO_ERASE_PROMPTER } from '../../lib/constants.js'
import { VIDEO_ERASE_PROMPT } from '../../lib/fingertips/fingertipsLib.js'
import { sha256 } from '../../lib/hash.js'
import { animateCost } from '../../lib/mmaCost/mmaCostLib.js'
import { seedanceBody, seedanceText } from '../../lib/animateStep9/animateSeedanceLib.js'
import type { VideoEraseRequest, VideoErasePrompterAnswer } from '../../types/fingertips.types.js'
import { markStatus } from '../mma/mma.service.js'
import { assetHandle } from '../mma/animateStep3/animateAssetRegistration.service.js'
import { waitForTask } from '../mma/animateStep9/animateSeedance.service.js'
import { videoInfo } from '../mma/mmaVideo.service.js'
import { readImage } from '../mma/mmaStep4/mmaStillGenerate.service.js'
import { putObject } from '../r2.service.js'
import { askClaude } from '../thirdPartyClients/anthropic.client.js'
import { createSeedanceTask } from '../thirdPartyClients/seedance.client.js'
import { startFingertips } from './fingertips.service.js'

//This method starts an Erase on one of Mina's videos (the studio only sends hers, as Seedance takes them): Seedance edits the video
//in place from a prompt Claude writes out of the user's note alone. The video is read here rather than trusted from the studio, as
//its length and resolution set the price: an Animate of that length, at 1080p when its short side is over 720 px, else 720p.
//Side by side: Claude writes the prompt, and the video gets its `asset://` handle (the cache first), so a video Ark refuses stops
//here, refunded, before any paid render. Then Animate's Seedance request on its `video_edit` route, the video's own sound kept.
export async function startVideoErase(userId: string, { videoUrl, brief }: VideoEraseRequest) {
  const { seconds, width, height } = await videoInfo(videoUrl)
  const resolution = Math.min(width, height) > 720 ? '1080p' : '720p'
  const matchas = animateCost('director', resolution, Math.ceil(seconds))

  return startFingertips(userId, 'video_eraser', { imageUrl: videoUrl, matchas }, async (run) => {
    markStatus(run.generationId, 'prompting')
    const request: Anthropic.MessageCreateParamsNonStreaming = {
      model: VIDEO_ERASE_PROMPTER.model,
      system: [{ type: 'text', text: VIDEO_ERASE_PROMPT, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: `Erase request: ${brief}` }],
      max_tokens: VIDEO_ERASE_PROMPTER.maxTokens,
      output_config: { effort: VIDEO_ERASE_PROMPTER.effort },
    }
    const [{ message, usage }, { library_asset_id: video }] = await Promise.all([
      askClaude(request, []),
      assetHandle(userId, videoUrl, videoUrl, 'Video', 'Erase source'),
    ])
    run.spend.claude.push(usage)

    const text = message.content.find((block) => block.type === 'text')?.text
    if (!text) throw new Error(`The erase prompter answered without a prompt (${message.stop_reason})`)
    // Asked for bare JSON; anything Claude puts around the object is dropped.
    const answer: VideoErasePrompterAnswer = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))

    // Set before the render: a render that fails is still priced as Seedance's, at nothing.
    run.spend.image = { engine: 'seedance', tool: 'video_eraser', model: SEEDANCE.model, usd: 0 }
    markStatus(run.generationId, 'generating')
    const body = seedanceBody({
      text: seedanceText({
        motionPrompt: answer.video_prompt,
        negativePrompt: answer.negative_prompt,
        route: 'video_edit',
        audioMode: 'preserve_source',
        hasVideo: true,
        imageLegend: [],
      }),
      images: [],
      video,
      isEdit: true,
      audio: null,
      ratio: null,
      durationSeconds: seconds,
      resolution,
      generateAudio: true,
      safetyIdentifier: sha256(`pass:user:${userId}`),
    })
    const task = await waitForTask(await createSeedanceTask(body))
    // Seedance bills a render with a video by its output tokens.
    run.spend.image.usd = ((task.usage?.completion_tokens ?? 0) * SEEDANCE_PRICES[SEEDANCE.model]![resolution].withVideo) / 1_000_000

    // Seedance's link lasts 24 hours: the video is copied to R2, where every edit lives.
    return { url: await putObject(`${run.outputPath}.mp4`, (await readImage(task.content!.video_url)).bytes, 'video/mp4') }
  })
}
