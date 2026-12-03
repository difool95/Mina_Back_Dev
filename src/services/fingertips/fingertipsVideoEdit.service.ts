import type Anthropic from '@anthropic-ai/sdk'

import { SEEDANCE, SEEDANCE_PRICES, VIDEO_EDIT_PROMPTER } from '../../lib/constants.js'
import { VIDEO_ERASE_PROMPT, VIDEO_TWEAK_PROMPT } from '../../lib/fingertips/fingertipsLib.js'
import { sha256 } from '../../lib/hash.js'
import { animateCost } from '../../lib/mmaCost/mmaCostLib.js'
import { seedanceBody, seedanceText } from '../../lib/animateStep9/animateSeedanceLib.js'
import type { VideoEditPrompterAnswer, VideoEditRequest, VideoEditTool } from '../../types/fingertips.types.js'
import { markStatus } from '../mma/mma.service.js'
import { assetHandle } from '../mma/animateStep3/animateAssetRegistration.service.js'
import { waitForTask } from '../mma/animateStep9/animateSeedance.service.js'
import { videoInfo } from '../mma/mmaVideo.service.js'
import { readImage } from '../mma/mmaStep4/mmaStillGenerate.service.js'
import { putObject } from '../r2.service.js'
import { askClaude } from '../thirdPartyClients/anthropic.client.js'
import { createSeedanceTask } from '../thirdPartyClients/seedance.client.js'
import { startFingertips } from './fingertips.service.js'

// What the sound of the edited video becomes, by the prompter's `audio`: Animate's audio mode, and whether Seedance makes sound.
const SOUND = {
  keep: { audioMode: 'preserve_source', generateAudio: true },
  new: { audioMode: 'generated_native', generateAudio: true },
  none: { audioMode: 'muted', generateAudio: false },
} as const

//This method starts an Erase or a Tweak on one of Mina's videos (the studio only sends hers, as Seedance takes them): Seedance edits
//the video in place from a prompt Claude writes out of the user's note alone, with the tool's own system prompt. The video is read
//here rather than trusted from the studio, as its length and resolution set the price: an Animate of that length, at 1080p when its
//short side is over 720 px, else 720p.
//Side by side: Claude writes the prompt, and the video gets its `asset://` handle (the cache first), so a video Ark refuses stops
//here, refunded, before any paid render. Then Animate's Seedance request on its `video_edit` route: Erase keeps the video's own
//sound, Tweak keeps it unless the user asked for another sound or none.
export async function startVideoEdit(userId: string, tool: VideoEditTool, { videoUrl, brief }: VideoEditRequest) {
  const { seconds, width, height } = await videoInfo(videoUrl)
  const resolution = Math.min(width, height) > 720 ? '1080p' : '720p'
  const matchas = animateCost('director', resolution, Math.ceil(seconds))

  return startFingertips(userId, tool, { imageUrl: videoUrl, matchas }, async (run) => {
    markStatus(run.generationId, 'prompting')
    const request: Anthropic.MessageCreateParamsNonStreaming = {
      model: VIDEO_EDIT_PROMPTER.model,
      system: [{ type: 'text', text: tool === 'video_eraser' ? VIDEO_ERASE_PROMPT : VIDEO_TWEAK_PROMPT, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: `${tool === 'video_eraser' ? 'Erase' : 'Tweak'} request: ${brief}` }],
      max_tokens: VIDEO_EDIT_PROMPTER.maxTokens,
      output_config: { effort: VIDEO_EDIT_PROMPTER.effort },
    }
    const [{ message, usage }, { library_asset_id: video }] = await Promise.all([
      askClaude(request, []),
      assetHandle(userId, videoUrl, videoUrl, 'Video', 'Edit source'),
    ])
    run.spend.claude.push(usage)

    const text = message.content.find((block) => block.type === 'text')?.text
    if (!text) throw new Error(`The video edit prompter answered without a prompt (${message.stop_reason})`)
    // Asked for bare JSON; anything Claude puts around the object is dropped.
    const answer: VideoEditPrompterAnswer = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
    const sound = SOUND[answer.audio ?? 'keep']

    // Set before the render: a render that fails is still priced as Seedance's, at nothing.
    run.spend.image = { engine: 'seedance', tool, model: SEEDANCE.model, usd: 0 }
    markStatus(run.generationId, 'generating')
    const body = seedanceBody({
      text: seedanceText({
        motionPrompt: answer.video_prompt,
        negativePrompt: answer.negative_prompt,
        route: 'video_edit',
        audioMode: sound.audioMode,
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
      generateAudio: sound.generateAudio,
      safetyIdentifier: sha256(`pass:user:${userId}`),
    })
    const task = await waitForTask(await createSeedanceTask(body))
    // Seedance bills a render with a video by its output tokens.
    run.spend.image.usd = ((task.usage?.completion_tokens ?? 0) * SEEDANCE_PRICES[SEEDANCE.model]![resolution].withVideo) / 1_000_000

    // Seedance's link lasts 24 hours: the video is copied to R2, where every edit lives.
    return { url: await putObject(`${run.outputPath}.mp4`, (await readImage(task.content!.video_url)).bytes, 'video/mp4') }
  })
}
