import type {
  AnimateVisionPayload,
  ReferenceScanPayload,
  TimedUpload,
} from '../../types/mma/mma.types.js'
import { ASPECT_SAFETY_TOLERANCE } from '../constants.js'

type Vision = NonNullable<AnimateVisionPayload['output']>

/**
 * Which kind of video job an Animate is, from what is attached and step 2's audio decision
 * (Animate Director, "Flows"). Music or ambience never changes the flow: when the brief asks for it,
 * it is laid on the rendered video afterwards (`audioOverlay`).
 */
function animateFlow(hasVideo: boolean, audio: Vision['audio_decision']) {
  const script = audio?.kind === 'script'
  if (hasVideo) return script ? 'seedance_video_voice' : 'seedance_video'

  return script ? 'seedance_lipsync' : 'seedance'
}

/**
 * The face that speaks a script on a lip-sync job: the start image, else a picture of a person, an upload
 * before a brand memory (the manifest lists them in that order). A lip-sync always sends a voice, so
 * Seedance takes every image as a reference: a memory speaker is still never a literal frame.
 * Null is fine: Seedance 2.5 takes text + audio with no image and makes the speaker from the brief,
 * so there is no speaker library (the doc's step 2b is dropped), and a product picture stays a
 * reference rather than a face.
 */
function lipsyncSpeaker(startImage: string | null, manifest: Vision['asset_manifest']) {
  const pictures = manifest.filter((asset) => asset.origin !== 'source_video')

  return (
    startImage ??
    pictures.find((asset) => asset.semantic_type === 'person' && asset.has_face)?.url ??
    null
  )
}

/** Whether a `width` × `height` picture is too far from `ratio` to open a render of that shape. */
export function aspectMismatch(width: number, height: number, ratio: string) {
  const [w, h] = ratio.split(':').map(Number)
  return Math.abs(Math.log(width / height) - Math.log(w! / h!)) > Math.log(ASPECT_SAFETY_TOLERANCE)
}

/**
 * What the Animate pipeline decides in code right after step 2, with no row of its own: the flow, whether
 * the audio is laid on afterwards, and the role of every image (Animate Director, "right after step 2").
 * - The first frame is Vision's pick; an end frame only rides a morph that has a first frame. A final
 *   state stays a reference and is named apart. Every other image is a reference, so references only
 *   and text-to-video are both valid.
 * - On a lip-sync job the speaking face becomes the start image.
 * - Aspect safety: a first frame whose shape is too far from the render's (`isStartMismatched`, measured
 *   by the pipeline) is demoted to a reference, as the render keeps the user's ratio pill.
 * Animate has no pinned frames yet. Brand memory pictures are not in `images`, so they never take a frame
 * role: the pipeline adds them to the references for step 5.
 */
export function animatePlan(
  images: string[],
  video: TimedUpload | undefined,
  vision: Vision,
  scanVideo: ReferenceScanPayload['output']['video'],
  isStartMismatched: boolean,
) {
  const frames = vision.frame_decision
  const image = (index: number | null) => (index === null ? null : (images[index] ?? null))

  const flow = animateFlow(!!video, vision.audio_decision)
  const firstFrame = isStartMismatched ? null : image(frames.first_frame_index)
  const endFrame = frames.morph && firstFrame ? image(frames.end_frame_index) : null
  const speaker = flow === 'seedance_lipsync' ? lipsyncSpeaker(firstFrame, vision.asset_manifest) : null
  const startImage = speaker ?? firstFrame
  const references = images.filter((url) => url !== startImage && url !== endFrame)

  return {
    flow,
    /** Music or ambience the brief asked for, laid on the rendered video by step 10. */
    audioOverlay: vision.audio_decision?.kind !== 'script' && vision.audio_decision?.use_audio === true,
    start_image_url: startImage,
    end_image_url: endFrame,
    frame_reference_image_urls: references,
    frame_role_decision: {
      pins: [],
      morph: !!endFrame,
      firstFrame: startImage,
      endFrame,
      final_state_url: image(frames.final_state_index),
      references,
      frameCount: images.length,
      decidedBy: isStartMismatched ? 'aspect_safety' : speaker && speaker !== firstFrame ? 'lipsync_speaker' : 'mina_animate_vision',
      rationale: isStartMismatched ? 'Opening image demoted to reference: aspect_mismatch.' : frames.rationale,
      source_opening: scanVideo?.opening ?? null,
    },
  }
}
