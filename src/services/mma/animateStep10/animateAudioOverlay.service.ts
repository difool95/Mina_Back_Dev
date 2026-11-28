import { stepTiming } from '../../../lib/date.js'
import { overlayArgs } from '../../../lib/animateStep10/animateAudioOverlayLib.js'
import { readImage } from '../mmaStep4/mmaStillGenerate.service.js'
import { logMmaError } from '../mmaErrorLogger.service.js'
import { ffmpeg } from '../mmaVideo.service.js'

/**
 * Animate's MMA step 10, `audio_overlay`: lays the user's exact music or ambience on the rendered video, with
 * ffmpeg, as the brief asked (step 2's `audio_decision`). No AI call.
 *
 * Returns the mixed video, or null when ffmpeg failed: the render is already paid for, so it is delivered
 * without the track and the error is written to the step's `mg_payload`, returned beside it.
 */
export async function runAudioOverlay(job: {
  video: Buffer
  videoUrl: string
  audioUrl: string
  audioSeconds: number
  videoSeconds: number
  mix: 'replace' | 'under'
  briefQuote: string
}) {
  const startedAt = new Date()
  let mixed: Buffer | null = null
  let error: string | null = null

  try {
    const audio = (await readImage(job.audioUrl)).bytes
    mixed = await ffmpeg({ 'video.mp4': job.video, audio }, (files, output) =>
      overlayArgs(files['video.mp4']!, files.audio!, output, job.mix, Math.min(job.videoSeconds, job.audioSeconds)),
    )
  } catch (overlayError) {
    error = (overlayError as Error).message
    logMmaError(overlayError)
  }

  return {
    mixed,
    payload: {
      error,
      input: { video_url: job.videoUrl, audio_url: job.audioUrl, mix: job.mix, brief_quote: job.briefQuote },
      output: null as { final_url: string } | null,
      timing: stepTiming(startedAt),
    },
  }
}
