import { ANIMATE_READER } from '../../../lib/constants.js'
import { stepTiming } from '../../../lib/date.js'
import {
  VIDEO_READER_SAFETY_OFF,
  audioReaderPrompt,
  audioScan,
  videoReaderPrompt,
  videoScan,
} from '../../../lib/animateStep1/animateReferenceScanLib.js'
import type { AudioReaderAnswer, ReferenceScanPayload, TimedUpload, VideoReaderAnswer } from '../../../types/mma/mma.types.js'
import { geminiReadFile } from '../../thirdPartyClients/gemini.client.js'
import { scribeTranscribe } from '../../thirdPartyClients/elevenlabs.client.js'
import { readImage } from '../mmaStep4/mmaStillGenerate.service.js'
import { logMmaError } from '../mmaErrorLogger.service.js'

/** Gemini's video read, at 5 frames a second in high resolution, tried again when it fails. */
async function readVideo(video: TimedUpload) {
  const file = await readImage(video.url)

  for (let attempt = 1; ; attempt++) {
    try {
      return await geminiReadFile<VideoReaderAnswer>(ANIMATE_READER.model, file, videoReaderPrompt(video.seconds), {
        timeoutMs: ANIMATE_READER.timeoutMs,
        fps: ANIMATE_READER.videoFps,
        mediaResolution: 'MEDIA_RESOLUTION_HIGH',
        safetySettings: VIDEO_READER_SAFETY_OFF,
      })
    } catch (error) {
      if (attempt === ANIMATE_READER.videoAttempts) throw error
      logMmaError(error)
    }
  }
}

/**
 * Animate's MMA step 1, `reference_scan`: reads the first video and the first audio the user attached.
 * Up to three calls run side by side, so the step lasts as long as the slowest: Gemini reads the video,
 * Gemini reads what kind of sound the audio is, and Scribe writes its words with their timings.
 *
 * Returns the step's `mg_payload`. A read that fails is written to `output.errors` and leaves its part
 * null; the run goes on with whatever the other reads found.
 */
export async function runReferenceScan(video: TimedUpload | undefined, audio: TimedUpload | undefined): Promise<ReferenceScanPayload> {
  const startedAt = new Date()
  const errors: ReferenceScanPayload['output']['errors'] = { video: null, audio_read: null, transcript: null }

  const attempt = async <T>(key: keyof typeof errors, read: () => Promise<T>) => {
    try {
      return await read()
    } catch (error) {
      errors[key] = (error as Error).message
      logMmaError(error)
      return null
    }
  }

  // The audio is downloaded once, for both of its reads.
  const audioFile = audio && readImage(audio.url)

  const [videoRead, audioRead, transcript] = await Promise.all([
    video ? attempt('video', () => readVideo(video)) : null,
    audio
      ? attempt('audio_read', async () =>
          geminiReadFile<AudioReaderAnswer>(ANIMATE_READER.model, await audioFile!, audioReaderPrompt(audio.seconds), {
            timeoutMs: ANIMATE_READER.timeoutMs,
          }),
        )
      : null,
    audio ? attempt('transcript', async () => scribeTranscribe(await audioFile!)) : null,
  ])

  return {
    error: Object.values(errors).filter(Boolean).join('; ') || null,
    input: { video: video ?? null, audio: audio ?? null },
    output: {
      video: videoRead && videoScan(videoRead.answer, ANIMATE_READER.model),
      audio: audio ? audioScan(audio, audioRead?.answer ?? null, transcript) : null,
      errors,
    },
    usage: { video: videoRead?.usage ?? null, audio_read: audioRead?.usage ?? null },
    timing: stepTiming(startedAt),
  }
}
