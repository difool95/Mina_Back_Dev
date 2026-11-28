import type { AnimateVisionPayload, KnowledgeFacts } from '../../types/mma/mma.types.js'

type Vision = NonNullable<AnimateVisionPayload['output']>

/**
 * What happens to the sound (Animate Director, step 6): the voice script, music or ambience laid on
 * afterwards, sound off, the source video's own sound, or sound Seedance makes from the brief.
 * An uploaded music or ambience the brief does not ask for counts as no audio file.
 */
export function audioMode(hasVideo: boolean, isSoundOn: boolean, audio: Vision['audio_decision']) {
  if (audio?.kind === 'script') return 'script_voice'
  if (audio?.use_audio) return `${audio.kind}_overlay`
  if (!isSoundOn) return 'muted'

  return hasVideo ? 'preserve_source' : 'generated_native'
}

/**
 * The facts Animate's step 6 routes the knowledge guides on, for the Seedance 2.5 prompt of step 7.
 * They come from step 2's production profile (the final video's register, format, subjects, sound)
 * and from what is attached; never from the brief's words. A source video locks the result to it.
 */
export function animateKnowledgeFacts(vision: Vision, hasVideo: boolean, isSoundOn: boolean): KnowledgeFacts {
  const profile = vision.production_profile

  return {
    media: 'video',
    phase: 'video_prompt',
    engine: 'seedance',
    engine_version: '2_5',
    audio_mode: audioMode(hasVideo, isSoundOn, vision.audio_decision),
    camera_plan: false,
    target_format: profile.format,
    source_faithful: hasVideo,
    target_subjects: profile.subjects,
    human_safety_scope: profile.human_safety_scope,
    target_audio_nature: profile.audio_nature,
    target_output_medium: 'unknown',
    target_capture_device: profile.capture_device,
    target_visual_register: profile.visual_register,
    requires_physical_realism: profile.physical_realism === 'unknown' ? null : profile.physical_realism === 'required',
  }
}
