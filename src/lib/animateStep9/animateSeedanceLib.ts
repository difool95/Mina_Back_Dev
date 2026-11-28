import type { AnimateResolution, SeedanceRatio } from '../../types/mma/mma.types.js'
import { SEEDANCE } from '../constants.js'

/** The step row each flow renders under (Animate Director, step 9). */
export const seedanceStepType = (flow: string) =>
  flow === 'seedance' ? 'seedance_generate' : flow === 'seedance_lipsync' ? 'seedance_lipsync_generate' : 'seedance_motion_control_generate'

/** The old system's legend lines for the source video and its own sound. */
const VIDEO_EDIT_LINE =
  "@Video 1 is the user's SOURCE video — this edit is applied to it; keep its motion, timing, camera language and cut rhythm and change only what the prompt asks for."
const MOTION_CONTROL_LINE = '@Video 1 is the motion source: the start image is animated with its motion, camera language and timing.'
const OWN_SOUND_LINE =
  "@Video 1's own soundtrack IS the sound bed — keep it exactly as it is, unchanged in timing and level, and sync any new action to its beats; never replace it with a different track, added music or room tone."
const VOICE_LINE = '@Audio 1 is the voice: the only speech in the video, lip-synced exactly on its words.'

/**
 * The text Seedance reads, as the old system sent it: step 7's prompt, on a video edit the line handing it
 * @Video 1, then the citation legend (the video, its sound or the voice, then one line per image), then the
 * negatives. When the whole runs over Seedance's limit, the prompt is cut, never the legend or the negatives.
 */
export function seedanceText(job: {
  motionPrompt: string
  negativePrompt: string
  route: string | null
  audioMode: string
  hasVideo: boolean
  imageLegend: string[]
}) {
  const script = job.audioMode === 'script_voice'
  const editIntro =
    job.route === 'video_edit'
      ? `@Video 1 is the source video. Apply this edit to it, keeping everything not mentioned unchanged (same subject, framing, pacing${script ? '' : ' and sound'}):`
      : null
  const legend = [
    job.hasVideo ? (job.route === 'motion_control' ? MOTION_CONTROL_LINE : VIDEO_EDIT_LINE) : null,
    job.audioMode === 'preserve_source' ? OWN_SOUND_LINE : null,
    script ? VOICE_LINE : null,
    ...job.imageLegend,
  ].filter(Boolean)

  const tail = [
    editIntro,
    legend.length ? `References (citation legend for the attached inputs): ${legend.join(' ')}` : null,
    job.negativePrompt ? `Negative prompt: ${job.negativePrompt}` : null,
  ].filter(Boolean)
  const room = SEEDANCE.promptMaxChars - tail.join('\n\n').length - 2

  return [job.motionPrompt.slice(0, room), ...tail].join('\n\n')
}

/**
 * The create-task request. Seedance's modes cannot be mixed: with only a start (and end) frame it is
 * first-frame image-to-video (the ratio then follows that image); with references, a video or a voice,
 * every image is a reference image, the start frame first. A video job keeps the source's shape
 * (`adaptive`); an edit must also send `-1` (Seedance keeps the source's length), while motion control and
 * every other job send their seconds, which on a video job are already the video's length.
 */
export function seedanceBody(job: {
  text: string
  images: { url: string; role: string }[]
  video: string | null
  isEdit: boolean
  audio: string | null
  ratio: SeedanceRatio | null
  durationSeconds: number
  resolution: AnimateResolution
  generateAudio: boolean
  safetyIdentifier: string
}) {
  const firstFrameMode = !job.video && !job.audio && job.images.length > 0 && job.images.every((image) => image.role !== 'REFERENCE')
  const imageRole = (role: string) => (!firstFrameMode ? 'reference_image' : role === 'END_IMAGE' ? 'last_frame' : 'first_frame')

  return {
    model: SEEDANCE.model,
    content: [
      { type: 'text', text: job.text },
      ...job.images.map((image) => ({ type: 'image_url', image_url: { url: image.url }, role: imageRole(image.role) })),
      ...(job.video ? [{ type: 'video_url', video_url: { url: job.video }, role: 'reference_video' }] : []),
      ...(job.audio ? [{ type: 'audio_url', audio_url: { url: job.audio }, role: 'reference_audio' }] : []),
    ],
    ratio: job.video || firstFrameMode || !job.ratio ? 'adaptive' : job.ratio,
    duration: job.isEdit ? -1 : job.durationSeconds,
    resolution: job.resolution,
    generate_audio: job.generateAudio,
    watermark: false,
    execution_expires_after: SEEDANCE.taskExpiresSeconds,
    safety_identifier: job.safetyIdentifier,
  }
}
