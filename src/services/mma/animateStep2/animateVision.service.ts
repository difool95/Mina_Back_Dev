import type Anthropic from '@anthropic-ai/sdk'

import { env } from '../../../config/env.js'
import { ANIMATE_VISION } from '../../../lib/constants.js'
import { stepTiming } from '../../../lib/date.js'
import {
  ANIMATE_VISION_PROMPT,
  videoFrame,
  visionContent,
  visionIntro,
  visionManifest,
  visionOutput,
} from '../../../lib/animateStep2/animateVisionLib.js'
import type { PickedBrandMemoryPictures } from '../../../types/brandMemory.types.js'
import type { AnimateVisionAnswer, AnimateVisionPayload, ReferenceScanPayload, TimedUpload } from '../../../types/mma/mma.types.js'
import { askClaude } from '../../thirdPartyClients/anthropic.client.js'
import { logMmaError } from '../mmaErrorLogger.service.js'

/**
 * Animate's MMA step 2, Mina Animate Vision: Claude reads the brief, every image, the video's opening frame
 * and step 1's reads once, and returns what each asset is, which frame opens or ends the video, the
 * production facts and, with an audio, whether and how the audio is used. Code checks every verdict.
 * Claude is not asked when there is nothing to read (no image, no video, no audio): every verdict then
 * takes its default.
 *
 * `scan` is step 1's output, or null when step 1 did not run. The ticked brand memories' pictures are read
 * too, as references only. Returns the step's `mg_payload`; a failure is written to its `error` and leaves `output` null.
 */
export async function runAnimateVision(
  brief: string,
  images: string[],
  video: TimedUpload | undefined,
  audio: TimedUpload | undefined,
  scan: ReferenceScanPayload['output'] | null,
  brandMemories: PickedBrandMemoryPictures[],
): Promise<AnimateVisionPayload> {
  const startedAt = new Date()
  const payload: Omit<AnimateVisionPayload, 'timing'> = {
    error: null,
    input: { brief, images, video_url: video?.url ?? null, audio_url: audio?.url ?? null, brand_memories: brandMemories },
    request: null,
    raw: null,
    usage: null,
    provider: null,
    output: null,
  }

  try {
    const reads = { video: scan?.video ?? null, audio: scan?.audio ?? null }
    const manifest = visionManifest(images, video, brandMemories)
    const openingFrame = video ? videoFrame(env.R2_PUBLIC_BASE_URL, video.url, 0) : null
    let answer: AnimateVisionAnswer | null = null

    if (images.length || video || audio) {
      const intro = visionIntro(brief, manifest, !!video, reads.video, reads.audio)
      // No thinking: it is left off, as the old system's call was.
      const request: Anthropic.MessageCreateParamsNonStreaming = {
        model: ANIMATE_VISION.model,
        system: [{ type: 'text', text: ANIMATE_VISION_PROMPT, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: visionContent(intro, manifest, env.R2_PUBLIC_BASE_URL, openingFrame) }],
        max_tokens: ANIMATE_VISION.maxTokens,
        output_config: { effort: ANIMATE_VISION.effort },
      }
      // The system prompt is the same on every run, so it is not stored.
      const { system: _system, ...stored } = request
      payload.request = { ...stored, agent_key: ANIMATE_VISION.key }

      const { message, routing, usage, provider } = await askClaude(request, [])
      payload.request = { ...payload.request, ...routing }
      payload.usage = usage
      payload.provider = provider

      const text = message.content.map((block) => (block.type === 'text' ? block.text : '')).join('')
      payload.raw = text
      // Claude sometimes wraps its JSON in a code fence: only what lies between the outer braces is read.
      const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
      if (!json) throw new Error(`Mina Animate Vision answered without its JSON (${message.stop_reason})`)
      answer = JSON.parse(json) as AnimateVisionAnswer
    }

    payload.output = visionOutput(answer, manifest, reads, !!video, openingFrame)
  } catch (error) {
    payload.error = (error as Error).message
    logMmaError(error)
  }

  return { ...payload, timing: stepTiming(startedAt) }
}
