import { setTimeout as sleep } from 'node:timers/promises'

import { env } from '../../config/env.js'
import { GEMINI_FILE_POLL } from '../../lib/constants.js'
import type { GeminiUsage, ImageFile, NanoBananaPayload } from '../../types/mma/mma.types.js'

const GEMINI_API_URL = 'https://generativelanguage.googleapis.com'
const GEMINI_MODELS_URL = `${GEMINI_API_URL}/v1beta/models`

interface GeminiResponse {
  candidates?: {
    finishReason?: string
    content?: { parts?: { text?: string; thought?: boolean; inlineData?: { mimeType: string; data: string } }[] }
  }[]
  promptFeedback?: { blockReason?: string }
  usageMetadata?: GeminiUsage
  error?: { message: string }
}

/**
 * Asks NanoBanana Pro for one picture, and returns it with the tokens Gemini
 * reports. Gemini takes the reference pictures as base64 and answers with the
 * generated one the same way.
 */
export async function geminiImage(input: NanoBananaPayload['input'], images: ImageFile[]) {
  const response = await fetch(`${GEMINI_MODELS_URL}/${input.model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { text: input.prompt },
            ...images.map((image) => ({ inlineData: { mimeType: image.contentType, data: image.bytes.toString('base64') } })),
          ],
        },
      ],
      // No google_search / image_search tool: both are off for a still.
      generationConfig: {
        responseModalities: input.response_modalities,
        imageConfig: { aspectRatio: input.aspect_ratio, imageSize: input.resolution },
      },
    }),
  })

  const body = (await response.json()) as GeminiResponse
  if (!response.ok) throw new Error(`Gemini ${response.status}: ${body.error?.message ?? 'no message'}`)

  const candidate = body.candidates?.[0]
  const image = candidate?.content?.parts?.find((part) => part.inlineData)?.inlineData
  if (!image) {
    throw new Error(`Gemini returned no image (${candidate?.finishReason ?? body.promptFeedback?.blockReason ?? 'no candidate'})`)
  }
  const generated: ImageFile = { bytes: Buffer.from(image.data, 'base64'), contentType: image.mimeType }

  return { image: generated, usage: body.usageMetadata ?? {} }
}

/** A file on the Gemini Files API: usable once its `state` is `ACTIVE`. */
interface GeminiFile {
  name: string
  uri: string
  mimeType: string
  state: 'PROCESSING' | 'ACTIVE' | 'FAILED'
}

/**
 * Puts a file on the Gemini Files API (a resumable upload, started then sent in one go), and waits until
 * Gemini has processed it: a video stays `PROCESSING` for a while. Gemini deletes it by itself after 48 hours.
 */
async function uploadGeminiFile(file: ImageFile) {
  const start = await fetch(`${GEMINI_API_URL}/upload/v1beta/files`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': env.GEMINI_API_KEY,
      'x-goog-upload-protocol': 'resumable',
      'x-goog-upload-command': 'start',
      'x-goog-upload-header-content-length': String(file.bytes.length),
      'x-goog-upload-header-content-type': file.contentType,
    },
    body: JSON.stringify({ file: { display_name: 'mina-animate-reference' } }),
  })
  const uploadUrl = start.headers.get('x-goog-upload-url')
  if (!start.ok || !uploadUrl) throw new Error(`Gemini file upload ${start.status}: ${await start.text()}`)

  const sent = await fetch(uploadUrl, {
    method: 'POST',
    headers: { 'x-goog-upload-offset': '0', 'x-goog-upload-command': 'upload, finalize' },
    body: new Uint8Array(file.bytes),
  })
  const body = (await sent.json()) as { file?: GeminiFile; error?: { message: string } }
  if (!sent.ok || !body.file) throw new Error(`Gemini file upload ${sent.status}: ${body.error?.message ?? 'no file'}`)

  let uploaded = body.file
  for (let checks = 0; uploaded.state === 'PROCESSING'; checks++) {
    if (checks === GEMINI_FILE_POLL.maxChecks) throw new Error('Gemini was still processing the file')
    await sleep(GEMINI_FILE_POLL.everyMs)
    const response = await fetch(`${GEMINI_API_URL}/v1beta/${uploaded.name}`, { headers: { 'x-goog-api-key': env.GEMINI_API_KEY } })
    if (!response.ok) throw new Error(`Gemini file check ${response.status}: ${await response.text()}`)
    uploaded = (await response.json()) as GeminiFile
  }
  if (uploaded.state !== 'ACTIVE') throw new Error(`Gemini could not process the file (${uploaded.state})`)

  return uploaded
}

/** How a file is read: the sampling of a video, and anything beyond Gemini's defaults. */
export interface GeminiReadOptions {
  timeoutMs: number
  fps?: number
  mediaResolution?: string
  safetySettings?: { category: string; threshold: string }[]
}

/**
 * Asks Gemini to read a video or a sound and answer in JSON: the file goes through the Files API,
 * then comes before the prompt in one user message. Returns the parsed answer with the tokens it spent.
 */
export async function geminiReadFile<T>(model: string, file: ImageFile, prompt: string, options: GeminiReadOptions) {
  const uploaded = await uploadGeminiFile(file)

  const response = await fetch(`${GEMINI_MODELS_URL}/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    signal: AbortSignal.timeout(options.timeoutMs),
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            {
              fileData: { fileUri: uploaded.uri, mimeType: uploaded.mimeType },
              ...(options.fps && { videoMetadata: { fps: options.fps } }),
            },
            { text: prompt },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        ...(options.mediaResolution && { mediaResolution: options.mediaResolution }),
      },
      safetySettings: options.safetySettings,
    }),
  })

  const body = (await response.json()) as GeminiResponse
  if (!response.ok) throw new Error(`Gemini ${response.status}: ${body.error?.message ?? 'no message'}`)

  const candidate = body.candidates?.[0]
  const text = candidate?.content?.parts
    ?.filter((part) => part.text && !part.thought)
    .map((part) => part.text)
    .join('')
  if (!text) throw new Error(`Gemini returned no answer (${candidate?.finishReason ?? body.promptFeedback?.blockReason ?? 'no candidate'})`)

  return { answer: JSON.parse(text) as T, usage: body.usageMetadata ?? {} }
}
