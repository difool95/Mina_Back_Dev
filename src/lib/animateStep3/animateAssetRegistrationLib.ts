import type { AnimateVisionPayload, ReferenceScanPayload, RegistrationItem } from '../../types/mma/mma.types.js'
import { videoFrame } from '../animateStep2/animateVisionLib.js'
import { ARK_ASSETS } from '../constants.js'

/**
 * The files Ark must know before Seedance accepts them: every asset step 2 marked `library_required`
 * (a picture showing a person, a video with someone in it or unread) and a voice script, which rides
 * as `@Audio 1`. Music and ambience are never sent to Seedance, so never registered. A video whose render
 * keeps its own sound (`silentTwin`) also gets its silent twin registered, for step 8's retry.
 */
export function registrationItems(
  manifest: NonNullable<AnimateVisionPayload['output']>['asset_manifest'],
  scriptUrl: string | null,
  silentTwin: boolean,
) {
  const items: RegistrationItem[] = manifest
    .filter((asset) => asset.library_required)
    .map((asset) => ({
      url: asset.url,
      name: asset.name || asset.asset_id,
      mediaType: asset.origin === 'source_video' ? 'video' : 'image',
      ...(asset.origin === 'source_video' && silentTwin && { silentTwin }),
    }))
  if (scriptUrl) items.push({ url: scriptUrl, name: 'Voice script', mediaType: 'audio' })

  return items
}

/**
 * An R2 video without its sound track, cut by Cloudflare from the file: no ffmpeg needed. Without a size
 * Cloudflare shrinks it, so it gets its 2000 px ceiling, which `scale-down` never enlarges to: the studio's
 * videos (1920 px at most) keep their own size.
 */
export const silentVideoUrl = (publicBaseUrl: string, url: string) =>
  `${publicBaseUrl}/cdn-cgi/media/mode=video,audio=false,width=2000,height=2000,fit=scale-down/${url.slice(publicBaseUrl.length + 1)}`

/** A picture as Ark receives it: Cloudflare's PNG copy, at most 2160 px on its long side. */
export const arkImageUrl = (publicBaseUrl: string, url: string) =>
  `${publicBaseUrl}/cdn-cgi/image/width=${ARK_ASSETS.imageSize},height=${ARK_ASSETS.imageSize},fit=scale-down,quality=90,format=png/${url.slice(publicBaseUrl.length + 1)}`

/**
 * One portrait per real person seen in the video, which Ark must know before it accepts the video:
 * the frame in the middle of the first scene they are on screen in, from step 1's characters and scenes.
 */
export function videoPortraits(publicBaseUrl: string, videoUrl: string, scan: ReferenceScanPayload['output']['video']) {
  return (scan?.characters ?? []).flatMap(({ id, is_real_person, visible }) => {
    const scene = scan!.scenes.find((candidate) => candidate.on_screen.includes(id))
    if (!is_real_person || !visible || !scene) return []

    const second = Math.round(((scene.start_sec + scene.end_sec) / 2) * 10) / 10
    return [{ url: videoFrame(publicBaseUrl, videoUrl, second), character: id, timestamp_sec: second }]
  })
}
