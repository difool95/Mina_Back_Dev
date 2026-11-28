import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

import { stepTiming } from '../../../lib/date.js'
import { overlayArgs } from '../../../lib/animateStep10/animateAudioOverlayLib.js'
import { readImage } from '../mmaStep4/mmaStillGenerate.service.js'
import { logMmaError } from '../mmaErrorLogger.service.js'

const run = promisify(execFile)

// The ffmpeg binary npm installed for this machine. Loaded with require: the package is CommonJS and its
// own types describe the import wrongly.
const ffmpegPath = createRequire(import.meta.url)('ffmpeg-static') as string

/**
 * Animate's MMA step 10, `audio_overlay`: lays the user's exact music or ambience on the rendered video, with
 * ffmpeg, as the brief asked (step 2's `audio_decision`). No AI call. The files go through a folder of their
 * own in the system's temp directory, removed after.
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
  const folder = await mkdtemp(join(tmpdir(), 'mina-overlay-'))
  let mixed: Buffer | null = null
  let error: string | null = null

  try {
    const [video, audio, output] = ['video.mp4', 'audio', 'mixed.mp4'].map((name) => join(folder, name)) as [string, string, string]
    await writeFile(video, job.video)
    await writeFile(audio, (await readImage(job.audioUrl)).bytes)
    await run(ffmpegPath, overlayArgs(video, audio, output, job.mix, Math.min(job.videoSeconds, job.audioSeconds)))
    mixed = await readFile(output)
  } catch (overlayError) {
    error = (overlayError as Error).message
    logMmaError(overlayError)
  } finally {
    await rm(folder, { recursive: true, force: true })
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
