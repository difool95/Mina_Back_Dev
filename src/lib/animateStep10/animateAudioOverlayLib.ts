/** How much quieter the user's track plays under the video's own sound (`under`), and its fade-out at the end. */
const UNDER_VOLUME = '-12dB'
const FADE_SECONDS = 0.5

/**
 * The ffmpeg arguments that lay the user's track on the rendered video (Animate Director, step 10). The picture
 * is copied as it is, only the sound is encoded. The track fades out over its last half second, at the end of
 * the video or its own end when shorter (it plays once), and is padded with silence so the video, never the
 * track, decides the length.
 * - `replace`: the track is the only sound.
 * - `under`: the video's own sound is kept, the track 12 dB lower underneath.
 */
export function overlayArgs(video: string, audio: string, output: string, mix: 'replace' | 'under', endSeconds: number) {
  const track = `[1:a]afade=t=out:st=${Math.max(0, endSeconds - FADE_SECONDS)}:d=${FADE_SECONDS},apad`
  const filter =
    mix === 'under'
      ? `${track},volume=${UNDER_VOLUME}[music];[0:a][music]amix=inputs=2:duration=first:normalize=0[sound]`
      : `${track}[sound]`

  return ['-y', '-i', video, '-i', audio, '-filter_complex', filter, '-map', '0:v', '-map', '[sound]', '-c:v', 'copy', '-c:a', 'aac', '-shortest', output]
}
