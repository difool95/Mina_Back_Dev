import type { AnimateVisionPayload } from '../../types/mma/mma.types.js'
import { stepTiming } from '../date.js'

type Vision = NonNullable<AnimateVisionPayload['output']>

/** How Seedance uses the uploaded video, and why. */
function route(startImage: string | null, images: string[], vision: Vision) {
  if (!startImage) {
    return { route: 'video_edit', reason: 'No uploaded first frame; the video is the source to edit.', confidence: 1, decided_by: 'deterministic', start_image_url: null }
  }

  const comparison = vision.frame_comparisons.find((candidate) => candidate.frame_index === images.indexOf(startImage))
  if (!comparison) {
    return { route: 'video_edit', reason: 'The start image was not compared with the video; the video is edited.', confidence: 0, decided_by: 'safe_fallback', start_image_url: startImage }
  }
  if (!comparison.similar_layout) {
    return { route: 'video_edit', reason: comparison.reason, confidence: comparison.confidence, decided_by: 'safe_fallback', start_image_url: startImage }
  }
  // Step 2 says the brief changes the subject and this frame still shows the old one: animating it would
  // keep what the brief replaces, so the video is edited and the frame dropped.
  if (vision.frame_decision.depicts_brief_result === false) {
    return {
      route: 'video_edit',
      reason: 'The start image matches the video but still shows what the brief replaces; the video is edited instead.',
      confidence: comparison.confidence,
      decided_by: 'replacement_route_guard',
      start_image_url: null,
    }
  }

  return { route: 'motion_control', reason: comparison.reason, confidence: comparison.confidence, decided_by: 'mina_animate_vision', start_image_url: startImage }
}

/**
 * Animate's step 4, `director_video_router`, with no AI call: whether Seedance edits the uploaded video
 * (`video_edit`) or animates the start image with the video's motion (`motion_control`, only when step 2
 * found the start image laid out like the video's opening frame). Runs when a video is attached and the
 * audio is not a voice script (video + voice is always `video_edit`). Returns the step's `mg_payload`;
 * its `output.start_image_url` is null when the swap guard dropped the start image.
 */
export function directorVideoRoute(videoUrl: string, startImage: string | null, images: string[], vision: Vision) {
  const startedAt = new Date()

  return {
    error: null,
    input: { auto_routing: true, start_image_url: startImage, source_video_url: videoUrl },
    output: { ...route(startImage, images, vision), applied: true, video_first_frame_url: vision.video_first_frame_url },
    timing: stepTiming(startedAt),
  }
}
