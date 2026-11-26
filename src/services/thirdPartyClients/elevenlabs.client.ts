import { env } from '../../config/env.js'
import { SCRIBE } from '../../lib/constants.js'
import type { ImageFile, ScribeTranscript } from '../../types/mma/mma.types.js'

/** Has ElevenLabs Scribe write the exact words of a sound, each with its start and end, without tagging sound events. */
export async function scribeTranscribe(file: ImageFile) {
  const form = new FormData()
  form.append('model_id', SCRIBE.model)
  form.append('tag_audio_events', 'false')
  form.append('timestamps_granularity', 'word')
  form.append('file', new Blob([new Uint8Array(file.bytes)], { type: file.contentType }), 'audio')

  const response = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST',
    headers: { 'xi-api-key': env.ELEVENLABS_API_KEY },
    body: form,
  })
  if (!response.ok) throw new Error(`Scribe ${response.status}: ${await response.text()}`)

  return (await response.json()) as ScribeTranscript
}
