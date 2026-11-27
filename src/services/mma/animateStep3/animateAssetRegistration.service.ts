import { env } from '../../../config/env.js'
import { stepTiming } from '../../../lib/date.js'
import { arkImageUrl, videoPortraits } from '../../../lib/animateStep3/animateAssetRegistrationLib.js'
import type { ReferenceScanPayload, RegistrationBlocker, RegistrationItem } from '../../../types/mma/mma.types.js'
import { createArkAssetGroup, registerArkAsset } from '../../thirdPartyClients/byteplus.client.js'
import { logMmaError } from '../mmaErrorLogger.service.js'

/**
 * Animate's MMA step 3, `asset_library_registration`: registers every file Seedance would refuse as a
 * raw URL (a real person in a picture or a video, a real voice) in the Ark asset library, in a group of
 * its own for this generation, and returns each one's `asset://` handle. Pictures and the voice go side
 * by side; a video's portraits (one per person, from step 1) are registered before the video itself,
 * as Ark refuses a video whose people it does not know.
 *
 * Nobody waits on it but step 9, which renders only once it is done. A file Ark refuses is written
 * with its error and listed in `blockers`; returns the step's `mg_payload`.
 */
export async function runAssetRegistration(generationId: string, items: RegistrationItem[], scanVideo: ReferenceScanPayload['output']['video']) {
  const startedAt = new Date()
  const base = env.R2_PUBLIC_BASE_URL
  const of = (mediaType: RegistrationItem['mediaType']) => items.filter((item) => item.mediaType === mediaType)

  try {
    const groupId = await createArkAssetGroup(`mina_${generationId}`)

    // A refusal is kept on its file, so the files around it still get their handle.
    const register = async (url: string, assetType: 'Image' | 'Video' | 'Audio', name: string) => {
      try {
        return { library_asset_id: await registerArkAsset(groupId, url, assetType, name), error: null }
      } catch (error) {
        logMmaError(error)
        return { library_asset_id: null, error: (error as Error).message }
      }
    }

    const [images, videos, audio] = await Promise.all([
      Promise.all(
        of('image').map(async ({ url, name }) => {
          const upload_url = arkImageUrl(base, url)
          return { url, name, upload_url, ...(await register(upload_url, 'Image', name)) }
        }),
      ),
      Promise.all(
        of('video').map(async ({ url, name }) => {
          const portraits = await Promise.all(
            videoPortraits(base, url, scanVideo).map(async (portrait) => ({
              ...portrait,
              ...(await register(portrait.url, 'Image', portrait.character)),
            })),
          )
          const video = await register(url, 'Video', name)
          return { video_url: url, video_uri: video.library_asset_id, error: video.error, portraits, characters_found: portraits.length }
        }),
      ),
      Promise.all(of('audio').map(async ({ url, name }) => ({ url, ...(await register(url, 'Audio', name)) }))),
    ])

    const blockers: RegistrationBlocker[] = [
      ...images.filter((image) => image.error).map((image) => ({ kind: 'image' as const, url: image.url, reason: image.error! })),
      ...videos.filter((video) => video.error).map((video) => ({ kind: 'video' as const, url: video.video_url, reason: video.error! })),
      ...audio.filter((voice) => voice.error).map((voice) => ({ kind: 'audio' as const, url: voice.url, reason: voice.error! })),
    ]

    return {
      error: null,
      input: { items },
      output: {
        group_id: groupId,
        images,
        videos,
        audio,
        blockers,
        blocked: blockers.length ? `${blockers.length} file(s) could not be registered` : null,
        blocked_count: blockers.length,
      },
      timing: stepTiming(startedAt),
    }
  } catch (error) {
    logMmaError(error)
    return { error: (error as Error).message, input: { items }, output: null, timing: stepTiming(startedAt) }
  }
}
