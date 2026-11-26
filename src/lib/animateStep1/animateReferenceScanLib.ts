import type { AudioReaderAnswer, ScribeTranscript, TimedUpload, VideoReaderAnswer } from '../../types/mma/mma.types.js'

/** The version of the video read step 1 writes, which the steps after it read. */
export const VIDEO_READER_SCHEMA = 'mina.animate.video_reader.v1'

/** Gemini's safety filters, all off for the video read: a creator's own clip must not be refused for its content. */
export const VIDEO_READER_SAFETY_OFF = [
  'HARM_CATEGORY_HARASSMENT',
  'HARM_CATEGORY_HATE_SPEECH',
  'HARM_CATEGORY_SEXUALLY_EXPLICIT',
  'HARM_CATEGORY_DANGEROUS_CONTENT',
].map((category) => ({ category, threshold: 'BLOCK_NONE' }))

/** The video read (Animate Director, Appendix A), sent after the video, with no system prompt. */
export const videoReaderPrompt = (totalDuration: number) => `Analyze this video (total duration: ${totalDuration}s) and provide:
1. CHARACTERS: Enumerate EVERY distinct person who appears or speaks (on-camera or off-camera narrator).
   Any visible portion of a real human counts as a person; a face or full body is NOT required. When only part of
   someone is visible, still create a character id for that human presence and include it in each scene's on_screen.
   This is the casting sheet a video model will recreate the video from — downstream prompts assign each
   spoken line and each shot to these ids, so be exhaustive and consistent. For each person provide:
   - "id": short snake_case handle reused EVERYWHERE for this person (e.g. "man_host", "woman_guest", "narrator")
   - "gender": "male" | "female" | "unknown"
   - "appearance": detailed physical description (age range, hair, skin, facial hair, wardrobe, jewellery) — empty string for a voice-only narrator
   - "role": their function in the video (e.g. "podcast host", "guest reviewer", "interviewer", "off-camera narrator")
   - "speaks": true when this person says ANY words in the video
   - "visible": true when any portion of this person is visible at least once; false for a voice-only narrator
   - "is_real_person": true for a real human likeness; false for animation, illustration, mannequin or synthetic characters
   - "voice": short voice descriptor for TTS/lip-sync casting (register + gender + accent, e.g. "warm mid-low male voice, neutral american")
   ALSO return top-level "has_visible_real_person": true when ANY real human likeness is visible anywhere in the video,
   including partial visibility; false for voice-only people and content containing only animated/synthetic characters.
2. SCENE DETECTION: Identify distinct scenes/shots based on visual cuts, camera changes, or significant transitions.
   For each scene provide the start time (seconds), end time (seconds), and a DETAILED description of what's happening visually.
   Extract as much format information as possible per scene — a video model will RECREATE this video from your notes:
   - "camera": framing + movement (e.g. "static selfie medium close-up", "slow push-in macro", "handheld follow")
   - "camera_timeline": the scene's camera and subject motion AS IT UNFOLDS, second by second — every pan, tilt, push,
     pull, drift, handheld sway, rack focus, speed change and subject entrance/exit with its timestamp (e.g.
     "0.0-1.2s slow push-in on the bag; 1.2s first apple drops toward lens; 3.5s banana falls camera-left; 5.8s view
     nearly covered"). This is the single most valuable field for the recreation — be exhaustive, never write "static"
     when ANYTHING moves inside the frame.
   - "transition_in": how this scene begins relative to the previous one — exactly one of "hard_cut" | "whip_pan" |
     "match_cut" | "fade" | "dissolve" | "wipe" | "none" (first scene) — plus a short note when the cut lands on an
     action (e.g. "hard_cut on the last apple landing").
   - "energy": the pacing/mood of the scene (e.g. "calm intimate", "upbeat", "fast-cut hype")
   - "setting": where it happens (e.g. "bedroom, morning window light", "parked car, moonroof light")
   - "on_screen": array of character ids visible in this scene (from the CHARACTERS list; empty when nobody is on screen)
   - "speaker": the character id whose voice is heard during this scene ("none" when nobody speaks; when several people
     speak inside one scene pick the DOMINANT speaker here and split the words per speaker in "dialogue" below)
   - "shot_key": short snake_case id for the recurring CAMERA SETUP (subject + framing), reused VERBATIM every time the
     same setup reappears (e.g. "man_host_medium" for every cut back to the host's medium shot, "woman_guest_closeup",
     "product_macro"). Same setup = same shot_key, always.
   EVERY visible hard cut starts a NEW scene — including rapid montage cuts, even sub-second ones. A fast-cut
   montage MUST come back as many short scenes with exact cut timestamps (a 0.8s cut is a 0.8s scene); NEVER
   smooth it into fewer longer scenes — the recreation copies your scene list's cutting rhythm exactly, so
   every cut you merge away is lost.
   Minimum scene duration: 0.2s — merge a scene into its neighbor ONLY when it is shorter than that.
   Maximum scenes: 32; only if the video has more cuts than that, merge the shortest ADJACENT pairs until it fits.
3. TRANSCRIPTION: Transcribe ONLY words actually SPOKEN by a person (on-camera or narrator), in the original language.
   CRITICAL: sung lyrics and background-music vocals are NOT spoken words. If a scene's audio is a song / music
   track / jingle with no one speaking, its text entry must be an EMPTY string — never write lyrics as dialogue.
   For each scene, provide the exact spoken text that occurs during that scene's time range.
   For each scene, also classify its audio as exactly one of: "speech" (a person speaking), "music"
   (song / soundtrack / sung vocals only), or "silence" (no meaningful audio).
   ALSO return "dialogue": the whole video's speech as an ordered list of turns, each attributed to the character
   who ACTUALLY says it — [{"speaker": "<character id>", "text": "their exact words", "start_sec": number}]. Never
   merge two people's words into one turn; a back-and-forth exchange is multiple turns.
4. CATEGORY: classify the WHOLE video as EXACTLY ONE of the following (return the label verbatim, choose the single best fit):
   video, on-camera, Commercial, Podcast, Voice over, Street interview, POV, Unboxing, Trend, ASMR, Logo animation, Motion, Anime, Cartoon, cinematic.
5. AUDIO NATURE: this is YOUR most important audio judgement — classify what the video's SOUND actually IS, as EXACTLY ONE of the labels below. A recreation is built entirely from this verdict, so listen carefully to who (if anyone) is speaking, whether they are on camera, and what non-speech sound carries the video:
   - "dialogue": two OR MORE people talking to each other on camera (a conversation / back-and-forth).
   - "monologue": ONE person delivering a monologue / speech / piece to camera (they are the on-screen subject).
   - "creator_to_camera": a single creator addressing the lens directly (phone-video review / talking-head), on camera.
   - "voiceover": narration over b-roll where the narrator is NOT the on-screen subject (a series of clips with a voice-over on top).
   - "sfx_only": NO speech at all — only real-world / foley / ambient sounds carry the video.
   - "music_only": music / soundtrack only, NO speech.
   - "asmr": close-mic tactile / whisper ASMR where the texture of the sound is the point.
   - "trailer": trailer / promo built on sound-effects + music (and at most a brief tagline VO), not a real conversation.
   Pick the SINGLE best fit for the whole video. Sung lyrics / background music are NOT speech.
6. SINGLE SETUP: set "single_setup" to true when the ENTIRE video is ONE continuous camera setup / location where only the action, subject or framing moves and there are NO hard cuts to a different place — even a LONG clip where the same subject does a bunch of things in the same spot. In that case ONE recreated frame is enough to anchor the whole video and the video model handles all the movement. Set it false ONLY when the video genuinely CUTS between different setups/locations that each need their own frame. When true, still list the scenes/beats you saw, but keep the SAME "shot_key" on every scene so downstream knows it is one setup.
7. OPENING (the video's first 1-2 seconds — replay them frame by frame; this is the single most-recreated moment and is ALWAYS reported, even for a one-scene single-setup video):
   Videos often START MID-MOTION or MID-TRANSITION — the subject enters frame, starts close to the lens and walks backward/forward, spins, or an edit transition is already underway — instead of opening on a settled static pose. Report exactly how THIS video begins:
   - "starts_mid_motion": true when the first frames are inside a movement / entrance / transition rather than a settled hold.
   - "type": exactly one of "static_hold" | "subject_enters_frame" | "walk_toward_camera" | "walk_away_from_camera" | "camera_move" | "transition_effect" | "other_motion".
   - "description": 1-2 sentences describing the entrance precisely — WHO moves, DIRECTION relative to the lens, what is revealed (e.g. "creator starts filling the frame close to the camera, then walks backward away from the lens, revealing the full outfit").
   - "settles_at_sec": the second where the opening motion resolves into the first stable framing (0 when the video opens already static).
   A single continuous take with no cuts can still open mid-motion — NEVER answer "static_hold" just because there are no cuts.
8. ON-SCREEN TEXT (burned-in graphics — NOT speech): list every piece of text VISIBLE in the frame — captions, subtitle
   bars, hook titles, price tags, sticker text, arrows with words, handwritten scrawl, countdown numbers, end cards.
   This is separate from the transcript: a silent video can be full of on-screen text, and a talking video can have none.
   For each one return: "text" (the EXACT wording, verbatim, original language, preserving line breaks as " / "),
   "start_sec" and "end_sec" (when it appears and disappears), "position" (top | upper-third | centre | lower-third |
   bottom | other, plus left/right when it is not centred) and "style" (one short phrase — font weight, colour,
   casing, background pill/outline, e.g. "bold white caps, black drop shadow" or "TikTok default caption pill").
   Read the text CHARACTER BY CHARACTER — a recreation reproduces exactly what you write here, so an approximate
   transcription becomes wrong text burned into the output. Return an EMPTY array when the frame carries no text.
   Do NOT list lettering that belongs to a physical object in the scene (a product label, a book cover, a shop sign)
   — that is part of the set, not an overlay.

Return STRICT JSON only (no markdown, no code fences):
{
  "has_visible_real_person": true | false,
  "characters": [{"id": "man_host", "gender": "male", "appearance": "...", "role": "...", "speaks": true, "visible": true, "is_real_person": true, "voice": "..."}],
  "scenes": [{"start_sec": number, "end_sec": number, "description": "detailed visual description", "camera": "framing + movement", "camera_timeline": "second-by-second camera + subject motion", "transition_in": "hard_cut" | "whip_pan" | "match_cut" | "fade" | "dissolve" | "wipe" | "none", "energy": "pacing/mood", "setting": "location + light", "on_screen": ["man_host"], "speaker": "man_host" | "none", "shot_key": "man_host_medium", "audio": "speech" | "music" | "silence"}],
  "transcript": {"full_text": "complete transcript", "scene_texts": ["text for scene 0", "text for scene 1", ...], "dialogue": [{"speaker": "man_host", "text": "...", "start_sec": number}]},
  "language": "detected language code (e.g. en, ar, fr)",
  "category": "exactly one label from the category list above",
  "audio_nature": "exactly one of: dialogue | monologue | creator_to_camera | voiceover | sfx_only | music_only | asmr | trailer",
  "single_setup": true | false,
  "opening": {"starts_mid_motion": true | false, "type": "static_hold" | "subject_enters_frame" | "walk_toward_camera" | "walk_away_from_camera" | "camera_move" | "transition_effect" | "other_motion", "description": "how the video begins", "settles_at_sec": number},
  "on_screen_text": [{"text": "exact visible wording", "start_sec": number, "end_sec": number, "position": "lower-third", "style": "bold white caps with black outline"}]
}`

/** The audio read (Animate Director, Appendix B), sent after the sound, with no system prompt. */
export const audioReaderPrompt = (totalDuration: number) => `Listen to this audio file (total duration: ${totalDuration}s) and classify it. Return STRICT JSON only.

1. AUDIO NATURE — exactly one label for the WHOLE file:
   - "voiceover": a narrator speaking (script, ad read, explanation), with or without quiet background music.
   - "monologue": one person speaking as if to camera (talking-head style).
   - "dialogue": two or more people talking to each other.
   - "music_only": a song, soundtrack or instrumental. SUNG LYRICS ARE MUSIC, NOT SPEECH.
   - "sfx_only": no speech and no music — ambience, foley, room tone.
   - "asmr": close-mic whisper or tactile sounds where the texture is the point.
   - "mixed": clear speech AND prominent music, neither dominating.
2. SPEECH: "speech_share": 0..1, the share of the file where a person SPEAKS (singing does not count).
   "language": language code of the speech, or "" if none.
   "speaker": the main speaking voice, or null when nobody speaks —
   {"gender": "male" | "female" | "unknown", "age_range": "child" | "young_adult" | "adult" | "senior" | "unknown"}.
3. MUSIC (only when music is present, else null): "tempo_bpm" (number), "mood" (2-4 words),
   "key_moments": [{"sec": number, "what": "drop | build | beat switch | silence | climax | ending"}].
4. "summary": one short sentence describing what is heard.

{
  "audio_nature": "voiceover|monologue|dialogue|music_only|sfx_only|asmr|mixed",
  "speech_share": 0.0,
  "language": "",
  "speaker": { "gender": "unknown", "age_range": "unknown" },
  "music": { "tempo_bpm": 0, "mood": "", "key_moments": [] },
  "summary": ""
}`

/**
 * A scene as step 1 writes it. Like the old system's payloads, the camera, its timeline, the energy, the
 * setting and who is on screen are folded into the description (`| camera: …`), their own fields left empty;
 * the transition, which those payloads do not show, is folded in the same way unless it is `none`.
 */
function scanScene(scene: VideoReaderAnswer['scenes'][number]) {
  const notes = [
    ['camera', scene.camera],
    ['camera timeline', scene.camera_timeline],
    ['energy', scene.energy],
    ['setting', scene.setting],
    ['on screen', scene.on_screen.join(', ')],
    ['transition in', scene.transition_in === 'none' ? '' : scene.transition_in],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => ` | ${label}: ${value}`)

  return {
    audio: scene.audio,
    camera: '',
    energy: '',
    end_sec: scene.end_sec,
    setting: '',
    speaker: scene.speaker === 'none' ? '' : scene.speaker,
    shot_key: scene.shot_key,
    on_screen: scene.on_screen,
    start_sec: scene.start_sec,
    description: scene.description + notes.join(''),
    duration_sec: Math.round((scene.end_sec - scene.start_sec) * 100) / 100,
  }
}

/** `output.video`: Gemini's video read in the `mina.animate.video_reader.v1` shape the old system wrote. */
export function videoScan(answer: VideoReaderAnswer, model: string) {
  return {
    kind: 'video',
    schema: VIDEO_READER_SCHEMA,
    model,
    category: answer.category,
    language: answer.language,
    audio_nature: answer.audio_nature,
    single_setup: answer.single_setup,
    has_visible_real_person: answer.has_visible_real_person,
    characters: answer.characters,
    dialogue: answer.transcript.dialogue,
    transcript: { text: answer.transcript.full_text, scene_texts: answer.transcript.scene_texts },
    on_screen_text: answer.on_screen_text,
    scenes: answer.scenes.map(scanScene),
    frames: [],
    opening: answer.opening,
  }
}

/**
 * `output.audio`: the kind of sound from Gemini's read, the words from Scribe. The language is Gemini's,
 * or Scribe's when Gemini heard none or failed.
 */
export function audioScan(audio: TimedUpload, read: AudioReaderAnswer | null, transcript: ScribeTranscript | null) {
  return {
    duration_sec: audio.seconds,
    audio_nature: read?.audio_nature ?? null,
    speech_share: read?.speech_share ?? null,
    language: read?.language || transcript?.language_code || '',
    speaker: read?.speaker ?? null,
    summary: read?.summary ?? null,
    music: read?.music ?? null,
    transcript: transcript?.text ?? null,
    words:
      transcript?.words
        .filter((word) => word.type === 'word')
        .map(({ text, start, end }) => ({ text, start, end })) ?? null,
  }
}
