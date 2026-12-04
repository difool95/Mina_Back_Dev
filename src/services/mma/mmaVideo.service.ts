import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

import { env } from '../../config/env.js'
import { videoMetadataArgs } from '../../lib/mmaSeo/mmaSeoLib.js'
import type { MmaProvenance, MmaSeo } from '../../types/mma/mma.types.js'
import { putObject } from '../r2.service.js'
import { logMmaError } from './mmaErrorLogger.service.js'

const run = promisify(execFile)

// The ffmpeg binary npm installed for this machine. Loaded with require: the package is CommonJS and its
// own types describe the import wrongly.
const ffmpegPath = createRequire(import.meta.url)('ffmpeg-static') as string

/**
 * Runs ffmpeg on `inputs` (file name → bytes) in a folder of its own in the system's temp directory, removed
 * after, and returns the file it wrote: an MP4 unless `outputName` names another (a GIF, its palette).
 * `args` gets each input's path and the output's.
 */
export async function ffmpeg(
  inputs: Record<string, Buffer>,
  args: (files: Record<string, string>, output: string) => string[],
  outputName = 'output.mp4',
) {
  const folder = await mkdtemp(join(tmpdir(), 'mina-ffmpeg-'))
  try {
    const files: Record<string, string> = {}
    for (const [name, bytes] of Object.entries(inputs)) {
      files[name] = join(folder, name)
      await writeFile(files[name]!, bytes)
    }
    const output = join(folder, outputName)
    await run(ffmpegPath, args(files, output))

    return await readFile(output)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/** A video's bytes, from its URL (an edit's input, or a provider's output copied to R2). */
export async function readVideo(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not read ${url} (${response.status})`)

  return Buffer.from(await response.arrayBuffer())
}

/**
 * A video's length, frame and frame rate, read by ffmpeg from a copy downloaded first, as every other ffmpeg
 * run here: ffmpeg fetching the URL itself fails on the server without a word. With no output named, ffmpeg
 * prints what it read and exits with an error, which is expected here.
 */
export async function videoInfo(url: string) {
  const bytes = await readVideo(url)
  const folder = await mkdtemp(join(tmpdir(), 'mina-ffmpeg-'))
  const file = join(folder, 'video.mp4')
  await writeFile(file, bytes)
  // A missing binary has no stderr, only its own message: kept for the error below.
  const { stderr } = await run(ffmpegPath, ['-hide_banner', '-i', file])
    .catch((error: { stderr?: string; message: string }) => ({ stderr: error.stderr || error.message }))
    .finally(() => rm(folder, { recursive: true, force: true }))
  const [, hours, minutes, seconds] = stderr.match(/Duration: (\d+):(\d+):([\d.]+)/) ?? []
  const [, width, height] = stderr.match(/Video: .*?, (\d+)x(\d+)/) ?? []
  const [, fps] = stderr.match(/Video: .*?, ([\d.]+) fps/) ?? []
  if (!seconds || !width) throw new Error(`Could not read the video ${url}: ${stderr.trim()}`)

  return { seconds: Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds), width: Number(width), height: Number(height), fps: Number(fps) }
}

/**
 * Puts an Animate's video on R2 with its SEO and Mina's credit written into the file first (the stream is
 * copied, never re-encoded), and returns its public URL and how the writing went, as `storeStill` does for a
 * picture. A video whose metadata cannot be written is still stored, without it.
 *
 * `path` is the key without its extension.
 */
export async function storeVideo(bytes: Buffer, seo: MmaSeo, path: string) {
  const key = `${path}.mp4`
  const url = `${env.R2_PUBLIC_BASE_URL}/${key}`
  const attemptedAt = new Date().toISOString()

  let stored = bytes
  let provenance: MmaProvenance = { url, reason: 'embedded', embedded: true, attempted_at: attemptedAt }
  try {
    stored = await ffmpeg({ 'video.mp4': bytes }, (files, output) => [
      '-y',
      '-i',
      files['video.mp4']!,
      '-map',
      '0',
      '-c',
      'copy',
      ...videoMetadataArgs(seo, url),
      '-movflags',
      '+use_metadata_tags',
      output,
    ])
  } catch (error) {
    logMmaError(error)
    provenance = { url, reason: 'embed_failed', embedded: false, attempted_at: attemptedAt }
  }

  await putObject(key, stored, 'video/mp4')

  return { url, provenance }
}
