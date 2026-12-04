import type Anthropic from '@anthropic-ai/sdk'

import { env } from '../../../config/env.js'
import { MOTION_PROMPTER } from '../../../lib/constants.js'
import { stepTiming } from '../../../lib/date.js'
import {
  motionContent,
  motionImages,
  motionPrompterInput,
  motionPrompterOutput,
  motionPrompterSystem,
} from '../../../lib/animateStep7/animateMotionPrompterLib.js'
import { logMmaError } from '../mmaErrorLogger.service.js'
import { askClaude } from '../../thirdPartyClients/anthropic.client.js'
import type { MotionPrompterAnswer } from '../../../types/mma/mma.types.js'

type Job = Omit<Parameters<typeof motionPrompterInput>[0], 'images'> & {
  referencePlan: Parameters<typeof motionImages>[0]
}

/**
 * Animate's MMA step 7, `gpt_motion_one_shot`: asks the motion prompter (Claude) for the one long Seedance 2.5
 * prompt, from the brief, the images step 5 kept (each with its note), the used audio and step 2's reading,
 * with the guides step 6 picked in the system prompt. Code then applies its per-image notes and checks its
 * knowledge receipt (`motionPrompterOutput`).
 *
 * Returns the step's `mg_payload`. A failure is written to its `error` and leaves `output` null.
 */
export async function runMotionPrompter(job: Job) {
  const startedAt = new Date()
  const images = motionImages(job.referencePlan, job.vision.asset_manifest)
  const input = motionPrompterInput({ ...job, images })
  const payload = {
    raw: null as string | null,
    error: null as string | null,
    input,
    usage: null as Awaited<ReturnType<typeof askClaude>>['usage'] | null,
    output: null as ReturnType<typeof motionPrompterOutput> | null,
    request: null as Record<string, unknown> | null,
    provider: null as Awaited<ReturnType<typeof askClaude>>['provider'] | null,
    labeledImages: images.map(({ ref, url, label, note }) => ({ ref, url, label, note })),
  }

  try {
    const request: Anthropic.MessageCreateParamsNonStreaming = {
      model: MOTION_PROMPTER.model,
      system: [{ type: 'text', text: motionPrompterSystem(job.docs), cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: motionContent(input, images, env.R2_PUBLIC_BASE_URL) }],
      max_tokens: MOTION_PROMPTER.maxTokens,
      output_config: { effort: MOTION_PROMPTER.effort },
    }
    // The system prompt is the same on every run but for its guides, which step 6's row lists: it is not stored.
    const { system: _system, ...stored } = request
    payload.request = { ...stored, agent_key: MOTION_PROMPTER.key }

    const { message, routing, usage, provider } = await askClaude(
      request,
      job.docs.map((doc) => doc.title),
    )
    payload.request = { ...payload.request, ...routing }
    payload.usage = usage
    payload.provider = provider

    const text = message.content.map((block) => (block.type === 'text' ? block.text : '')).join('')
    payload.raw = text
    if (message.stop_reason === 'max_tokens') throw new Error("The motion prompter's answer was cut off (max_tokens)")
    // Asked for bare JSON; anything Claude puts around the object is dropped.
    const answer: MotionPrompterAnswer = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1) || '{}')
    if (!answer.video_prompt?.trim()) throw new Error(`The motion prompter answered without a prompt (${message.stop_reason})`)

    payload.output = motionPrompterOutput(answer, images, job.docs)
  } catch (error) {
    payload.error = (error as Error).message
    logMmaError(error)
  }

  return { ...payload, timing: stepTiming(startedAt) }
}
