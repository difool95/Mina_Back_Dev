import { env } from '../../../config/env.js'
import { ARK_ASSETS } from '../../../lib/constants.js'
import { stepTiming } from '../../../lib/date.js'
import { arkImageUrl, silentVideoUrl, videoPortraits } from '../../../lib/animateStep3/animateAssetRegistrationLib.js'
import type { ReferenceScanPayload, RegistrationBlocker, RegistrationItem } from '../../../types/mma/mma.types.js'
import { registerArkAsset } from '../../thirdPartyClients/byteplus.client.js'
import { supabase } from '../../thirdPartyClients/supabase.client.js'
import { logMmaError } from '../mmaErrorLogger.service.js'

type AssetType = keyof typeof ARK_ASSETS.groups

/**
 * A file's `asset://` handle: from `byteplus_assets` when it was registered before and is still Active,
 * else registered now (`sentUrl` is the copy Ark fetches) and saved there. The cache key is the file's
 * own URL, which names it by its content's SHA-256, so one row per asset is enough. A reused row's
 * `updated_at` is refreshed: the daily sweep deletes rows unused for ARK_ASSET_EXPIRY_DAYS, with their asset.
 * Only logged when the cache cannot be read or written: the handle matters more.
 */
export async function assetHandle(ownerPassId: string, url: string, sentUrl: string, assetType: AssetType, name: string) {
  const { data: cached, error } = await supabase
    .from('byteplus_assets')
    .select('id, asset_uri')
    .eq('source_url', url)
    .eq('status', 'Active')
    .limit(1)
    .maybeSingle()
  if (error) logMmaError(error)

  if (cached) {
    supabase
      .from('byteplus_assets')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', cached.id)
      .then(({ error: touchError }) => touchError && logMmaError(touchError))
    return { library_asset_id: cached.asset_uri as string, cached: true }
  }

  const assetUri = await registerArkAsset(sentUrl, assetType, name)
  const { error: saveError } = await supabase.from('byteplus_assets').insert(
    {
      source_url: url,
      asset_id: assetUri.slice('asset://'.length),
      asset_uri: assetUri,
      group_id: ARK_ASSETS.groups[assetType],
      media_type: assetType,
      status: 'Active',
      owner_pass_id: ownerPassId,
      ephemeral: true,
    },
    { defaultToNull: false },
  )
  if (saveError) logMmaError(saveError)

  return { library_asset_id: assetUri, cached: false }
}

/**
 * Animate's MMA step 3, `asset_library_registration`: gives every file Seedance would refuse as a raw URL
 * (a real person in a picture or a video, a real voice) its `asset://` handle in the Ark asset library,
 * reused from `byteplus_assets` when the file was registered before. Pictures and the voice go side by
 * side; a video's portraits (one per person, from step 1) come before the video itself, as Ark refuses
 * a video whose people it does not know.
 *
 * Nobody waits on it but step 9, which renders only once it is done. A file Ark refuses is written
 * with its error and listed in `blockers`; returns the step's `mg_payload`.
 */
export async function runAssetRegistration(passId: string, items: RegistrationItem[], scanVideo: ReferenceScanPayload['output']['video']) {
  const startedAt = new Date()
  const base = env.R2_PUBLIC_BASE_URL
  const ownerPassId = passId.slice('pass:user:'.length)
  const of = (mediaType: RegistrationItem['mediaType']) => items.filter((item) => item.mediaType === mediaType)

  // A refusal is kept on its file, so the files around it still get their handle.
  const register = async (url: string, sentUrl: string, assetType: AssetType, name: string) => {
    try {
      return { ...(await assetHandle(ownerPassId, url, sentUrl, assetType, name)), error: null }
    } catch (error) {
      logMmaError(error)
      return { library_asset_id: null, cached: false, error: (error as Error).message }
    }
  }

  const [images, videos, audio] = await Promise.all([
    Promise.all(
      of('image').map(async ({ url, name }) => {
        const upload_url = arkImageUrl(base, url)
        return { url, name, upload_url, ...(await register(url, upload_url, 'Image', name)) }
      }),
    ),
    Promise.all(
      of('video').map(async ({ url, name, silentTwin }) => {
        const portraits = await Promise.all(
          videoPortraits(base, url, scanVideo).map(async (portrait) => ({
            ...portrait,
            ...(await register(portrait.url, portrait.url, 'Image', portrait.character)),
          })),
        )
        const mutedUrl = silentTwin ? silentVideoUrl(base, url) : null
        const [video, muted] = await Promise.all([
          register(url, url, 'Video', name),
          mutedUrl ? register(mutedUrl, mutedUrl, 'Video', `${name} (silent)`) : null,
        ])
        return {
          video_url: url,
          video_uri: video.library_asset_id,
          // Only for step 8: a twin Ark refuses is no blocker, the render just cannot heal its sound.
          muted_video_url: mutedUrl,
          muted_video_uri: muted?.library_asset_id ?? null,
          muted_error: muted?.error ?? null,
          cached: video.cached,
          error: video.error,
          portraits,
          characters_found: portraits.length,
        }
      }),
    ),
    Promise.all(of('audio').map(async ({ url, name }) => ({ url, ...(await register(url, url, 'Audio', name)) }))),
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
      images,
      videos,
      audio,
      blockers,
      blocked: blockers.length ? `${blockers.length} file(s) could not be registered` : null,
      blocked_count: blockers.length,
    },
    timing: stepTiming(startedAt),
  }
}
