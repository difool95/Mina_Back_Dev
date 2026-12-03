import { setTimeout as sleep } from 'node:timers/promises'

import { env } from '../../../config/env.js'
import { ANIMATE_LANE_PRICES, SEEDANCE } from '../../../lib/constants.js'
import { stepTiming } from '../../../lib/date.js'
import { sha256 } from '../../../lib/hash.js'
import { arkImageUrl } from '../../../lib/animateStep3/animateAssetRegistrationLib.js'
import { renumberImageTags, type motionPrompterOutput } from '../../../lib/animateStep7/animateMotionPrompterLib.js'
import { seedanceBody, seedanceStepType, seedanceText } from '../../../lib/animateStep9/animateSeedanceLib.js'
import type { AnimateLane, AnimateResolution, SeedanceRatio, SeedanceTask, TimedUpload } from '../../../types/mma/mma.types.js'
import { createSeedanceTask, getSeedanceTask, SeedanceError } from '../../thirdPartyClients/seedance.client.js'
import { assetHandle, type runAssetRegistration } from '../animateStep3/animateAssetRegistration.service.js'
import { readImage } from '../mmaStep4/mmaStillGenerate.service.js'
import { logMmaError } from '../mmaErrorLogger.service.js'

type Registration = Awaited<ReturnType<typeof runAssetRegistration>>

/**
 * Waits for a task to end. A failed or expired one throws Seedance's code; a check that fails (the network,
 * a busy API) is only logged and tried again at the next poll, as the task goes on at Seedance meanwhile.
 */
export async function waitForTask(id: string) {
  for (let polls = 0; polls < SEEDANCE.maxPolls; polls++) {
    await sleep(SEEDANCE.pollEveryMs)
    const task = await getSeedanceTask(id).catch((checkError) => (logMmaError(checkError), null))
    if (!task) continue
    if (task.status === 'succeeded') return task
    if (task.status !== 'queued' && task.status !== 'running') {
      throw new SeedanceError(`Seedance task ${task.status}: ${task.error?.message ?? 'no message'}`, task.error?.code ?? task.status)
    }
  }
  throw new Error(`Seedance task ${id} was still rendering after ${(SEEDANCE.maxPolls * SEEDANCE.pollEveryMs) / 60_000} minutes`)
}

/** Every `asset://` handle step 3 got, by the file's URL, and the silent twin of the video. */
function libraryHandles(registration: Registration | null) {
  const handles = new Map<string, string>()
  let twin: string | null = null
  for (const image of registration?.output.images ?? []) if (image.library_asset_id) handles.set(image.url, image.library_asset_id)
  for (const voice of registration?.output.audio ?? []) if (voice.library_asset_id) handles.set(voice.url, voice.library_asset_id)
  for (const video of registration?.output.videos ?? []) {
    if (video.video_uri) handles.set(video.video_url, video.video_uri)
    twin = video.muted_video_uri
  }

  return { handles, twin }
}

/**
 * Animate's MMA step 9: renders the video on Seedance 2.5.
 * - The gate: waits for step 3 (at most 90 s) for the files this render sends. A picture whose handle is
 *   missing (refused, or not ready) is left out and the render goes on; a video that needs one cannot be
 *   left out, so the render stops before any paid call.
 * - Builds the request (`seedanceBody`) and polls its task.
 * - Heals, each once: a picture Seedance refuses as a real person gets every picture registered; the video's
 *   own sound refused gets the silent twin and no sound (step 8); a voice refused gets registered.
 * - Downloads the video, which the pipeline stores once its last step is done (step 10 may still lay a
 *   track on it).
 * Returns the step's `mg_payload`, with what the pipeline needs next beside it.
 */
export async function runSeedanceRender(job: {
  passId: string
  flow: string
  route: string | null
  references: ReturnType<typeof motionPrompterOutput>['references']
  motionPrompt: string
  negativePrompt: string
  video: TimedUpload | undefined
  videoNeedsAsset: boolean
  scriptUrl: string | null
  audioMode: string
  generateAudio: boolean
  ratio: SeedanceRatio | null
  durationSeconds: number
  resolution: AnimateResolution
  lane: AnimateLane
  registration: Promise<Registration | null>
}) {
  const startedAt = new Date()
  const stepType = seedanceStepType(job.flow)
  const taskIds: string[] = []
  const refused = new Set<string>()
  let input: object | null = null
  let generateAudio = job.generateAudio
  let privacyHeal = false
  let audioDegrade: string | null = null
  let scriptRetried = false
  let task: SeedanceTask | null = null
  let video: Buffer | null = null
  let error: unknown = null

  const { handles, twin } = libraryHandles(await Promise.race([job.registration, sleep(SEEDANCE.libraryGateMs, null)]))
  const names = new Map(job.references.map((reference) => [reference.ref, reference.name]))

  const build = () => {
    const riding = job.references.filter((reference) => !refused.has(reference.url) && (!reference.needs_asset || handles.has(reference.url)))
    const renumbered = new Map(riding.map((reference, i) => [reference.ref, `@Image ${i + 1}`]))
    const remap = (text: string) => renumberImageTags(text, renumbered, names)
    const video = job.video && (audioDegrade ? twin : (handles.get(job.video.url) ?? job.video.url))

    return seedanceBody({
      text: seedanceText({
        motionPrompt: remap(job.motionPrompt),
        negativePrompt: job.negativePrompt,
        route: job.route,
        audioMode: job.audioMode,
        hasVideo: !!job.video,
        imageLegend: riding.map((reference) => `${renumbered.get(reference.ref)}: ${remap(reference.note)}`),
      }),
      images: riding.map((reference) => ({ url: handles.get(reference.url) ?? reference.url, role: reference.role })),
      video: video ?? null,
      isEdit: job.route === 'video_edit',
      audio: job.scriptUrl && (handles.get(job.scriptUrl) ?? job.scriptUrl),
      ratio: job.ratio,
      durationSeconds: job.durationSeconds,
      resolution: job.resolution,
      generateAudio,
      safetyIdentifier: sha256(job.passId),
    })
  }

  try {
    if (job.video && job.videoNeedsAsset && !handles.has(job.video.url)) {
      throw new SeedanceError('The source video shows a real person and is not in the asset library', 'MINA_BUSY_REAL_PERSON_INPUT')
    }

    for (;;) {
      input = build()
      try {
        taskIds.push(await createSeedanceTask(input))
        task = await waitForTask(taskIds.at(-1)!)
        break
      } catch (renderError) {
        const code = renderError instanceof SeedanceError ? renderError.code : ''
        const ownSound = !!job.video && !job.scriptUrl && generateAudio
        if (!privacyHeal && code.startsWith('InputImageSensitiveContentDetected')) {
          privacyHeal = true
          const ownerPassId = job.passId.slice('pass:user:'.length)
          for (const reference of job.references.filter((candidate) => !handles.has(candidate.url))) {
            const url = arkImageUrl(env.R2_PUBLIC_BASE_URL, reference.url)
            await assetHandle(ownerPassId, reference.url, url, 'Image', reference.name)
              .then(({ library_asset_id }) => handles.set(reference.url, library_asset_id))
              .catch((registerError) => (logMmaError(registerError), refused.add(reference.url)))
          }
        } else if (!audioDegrade && ownSound && twin && code.includes('AudioSensitiveContentDetected')) {
          audioDegrade = (renderError as Error).message
          generateAudio = false
        } else if (!scriptRetried && job.scriptUrl && !handles.has(job.scriptUrl) && code.startsWith('InputAudioSensitiveContentDetected')) {
          scriptRetried = true
          const voice = await assetHandle(job.passId.slice('pass:user:'.length), job.scriptUrl, job.scriptUrl, 'Audio', 'Voice script')
          handles.set(job.scriptUrl, voice.library_asset_id)
        } else {
          throw renderError
        }
      }
    }

    // Seedance's link lasts 24 hours: the video is fetched now.
    video = (await readImage(task.content!.video_url)).bytes
  } catch (renderError) {
    error = renderError
    logMmaError(renderError)
  }

  const usage = task?.usage ?? null

  return {
    stepType,
    video,
    /** Seedance's own link to the render, valid 24 hours. */
    renderedUrl: task?.content?.video_url ?? null,
    usage,
    taskIds,
    audioDegrade,
    /** Seedance's code when it refused, for the generation's error. */
    code: error instanceof SeedanceError ? error.code : null,
    payload: {
      flow: job.flow,
      error: error ? (error as Error).message : null,
      input,
      model: SEEDANCE.model,
      output: {
        raw: task ? [{ usage, prediction_id: task.id }] : [],
        usage,
        videos: video ? [{ url: task!.content!.video_url }] : [],
      },
      provider: {
        seedance: {
          usage,
          task_ids: taskIds,
          privacy_heal: privacyHeal,
          audio_degrade: !!audioDegrade,
          audio_degrade_reason: audioDegrade,
          director_route: job.route,
          generate_audio: generateAudio,
          video_audio_variant: audioDegrade ? 'muted' : 'original',
        },
      },
      sec_rate: ANIMATE_LANE_PRICES[job.lane][job.resolution].perSecond,
      resolution: job.resolution.toUpperCase(),
      video_lane: job.lane,
      video_engine: stepType,
      timing: stepTiming(startedAt),
    },
  }
}
