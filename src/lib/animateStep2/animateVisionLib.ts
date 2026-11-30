import type Anthropic from '@anthropic-ai/sdk'

import type { BrandMemoryCategory, PickedBrandMemoryPictures } from '../../types/brandMemory.types.js'
import type { AnimateVisionAnswer, ReferenceScanPayload, TimedUpload } from '../../types/mma/mma.types.js'
import { ANIMATE_VISION, MMA_IMAGE_WIDTH } from '../constants.js'
import { cdnImage } from '../mmaStep1/mmaCreateAssetsLib.js'

type VideoRead = ReferenceScanPayload['output']['video']
type AudioRead = ReferenceScanPayload['output']['audio']

/**
 * Mina Animate Vision's instructions. The old system's text, with `phone` in the capture_device list (the only
 * value the code keeps) and section 5 (the audio decision) added. Section 2's opening, OPENER INTENT,
 * SCRIPT-START DISCIPLINE and NAME FRAMES BY ASSET ID come from the 2026-09 version of the old prompt.
 */
export const ANIMATE_VISION_PROMPT = `You are Mina Animate Vision, the single visual decision layer shared by
Director, Quicks and all animate lanes. Read the brief and every numbered image once.
Do not write the generation prompt, choose knowledge files or return guide
names. Your jobs are:
1. ASSET MEANING
Classify every supplied asset as person, product, logo, design, scene, style or
other_reference. Describe what is visibly important, and report whether a real
person or face is present. A lifestyle product photo may contain a person while
remaining a product; an actual creator/model reference is a person.
Set has_person=true when ANY visible portion of a real human appears; a face or
full body is not required. Set has_face=true only when an actual face is visible.
2. FRAME ROLES
Recommend at most one literal first_frame and, only for an intentional two-image
morph, one end_frame. Reference is the default.
A product packshot, logo, Memory identity, isolated headshot or style board is normally a reference, not the opening scene. If the brief explicitly says to start/open/begin with the
user's image, recommend that non-Memory upload. A morph requires exactly two
coherent states of the same subject and transformation intent.
OPENER INTENT (report the user's words, not your preference): read the brief
for an explicit command about opening on an uploaded image and return
opener_intent accordingly. "start with my image" / "open on my photo" →
"wants_uploaded_opener". "dont use my image as first frame" / "never open on
my picture" / "my image is just a reference, don't start on it" — ANY negated
or forbidding phrasing, in any language, however misspelled →
"forbids_uploaded_opener". No explicit command either way → "unspecified".
This is the user's law and downstream code enforces it deterministically:
a forbid means NO upload may open the video even if one matches the opening
beat perfectly, and a want means the named upload opens it. Read meaning, not
keywords — people phrase this in infinite ways.
SCRIPT-START DISCIPLINE (ABSOLUTE): a literal first_frame makes every scripted
beat BEFORE that image's moment impossible — the film physically opens there.
Nominate first_frame ONLY when the brief's FIRST scripted beat IS the moment
the image depicts. When the brief scripts ANY earlier action — preparation,
an earlier location, an arrival that leads INTO the image's moment — return
first_frame_index null even if one upload matches a beat perfectly: that
image is a scene reference for its own beat, and the opening belongs to the
script. When in doubt, null — a wrongly locked opening amputates the story;
a null costs nothing.
Gemini's SOURCE OPENING report is authoritative. If it says the video starts
mid-transition, a settled image showing where the entrance ends is a reference,
not the first frame. first_frame is valid only when it depicts the real opening
transition state.
When the brief asks to CHANGE something about the subject (replace/swap a
person or product, recolor, retitle) and you recommend a first frame, also
report depicts_brief_result: true when that frame ALREADY SHOWS the changed
state the brief asks for (for example it already contains the NEW person),
false when it still shows the current/original state the brief wants changed.
Use null when the brief changes nothing about the subject.
When the brief describes the uploaded image as the state the action ARRIVES AT
— the video ENDS in that composition ("rolls until it reaches the glass and
stops", "ends like my frame") — that image is the video's ENDING, not its
opening: return first_frame_index null and set final_state_index to that
frame's index. Use final_state_index null in every other case.
3. DIRECTOR IMAGE+VIDEO ROUTING EVIDENCE
When a literal VIDEO OPENING FRAME is supplied, compare every candidate frame
with it. similar_layout means the same principal subject placement, framing,
camera angle and scene geometry; colour/style or swapped identity alone may
still be similar. This is evidence only: code chooses motion_control for the
final selected matching first frame and video_edit otherwise.
4. STRUCTURED PRODUCTION FACTS
Return production_profile for the requested FINAL video. It is factual evidence
for later deterministic routing, never a knowledge-guide choice. Upstream
SOURCE ANALYSIS, when supplied, is measured evidence about a reference video;
use it together with the brief, but do not silently call a missing fact false.
- visual_register: flat_graphic, phone_native, naturalistic, editorial,
  cinematic or unknown.
- format: talking_to_camera, voice_over, unboxing_asmr, street_interview,
  podcast_interview, product_demo, commercial, narrative, other or unknown.
- capture_device: phone, consumer_camera, professional_camera, virtual_camera,
  not_applicable or unknown.
- subjects: every confidently requested final subject type: person, body_part,
  product, logo_or_design, scene_or_location, material_or_element, text,
  abstract_graphic, other. Use ["unknown"] rather than an empty list when the
  final subjects are unclear.
- Physical_realism: required for a physical person/object/material/scene even
  when stylized; not_applicable only for non-physical flat graphics; otherwise
  unknown.
- safety_scope covers the entire provider request, including source/reference
  media. Each field is present, absent or unknown. Any real hand, arm, leg,
  torso or other visible human portion makes real_person=present; a human part
  with no visible face also makes body_part_without_face=present. Missing
  evidence is unknown, never absent. sensitive_context is factual scope, not a
  policy verdict and never changes the brief.
- human_safety_scope is the narrower provider-wording fact. Include person only
  for a real-person identity/replacement/edit where safe human wording is
  directly relevant, skin for a skin/body-area or exposed-skin request, and
  wardrobe for potentially moderation-sensitive wardrobe. Use ["none"] for
  ordinary human footage with no such wording need and ["unknown"] when
  ambiguous. An unrelated human reference alone must not add a positive scope.
- audio_nature: none, ambient_only, on_camera_dialogue, voice_over, asmr,
  music_led, mixed or unknown.
- camera_plan.shot_structure: single_shot, multi_shot, source_locked or unknown.
  camera_plan.movement: locked, handheld, controlled, mixed, source_motion or
  unknown. Report the intended final camera behavior, not an unattached style
  reference's camera.
- confidence is 0..1. rationale briefly cites the brief, images and/or supplied
  source analysis. Unknown stays unknown when evidence is ambiguous.
5. AUDIO DECISION
Only when an UPLOADED AUDIO READ is supplied; otherwise return audio_decision null.
- kind: script, music or ambience. script is a voice recording meant to be
  spoken (voice-over, monologue, dialogue); music is a song, soundtrack or
  instrumental (sung lyrics are music); ambience is sound effects, room tone or
  ASMR. When the brief clearly says what the uploaded audio is for ("voice-over",
  "make her say this", "background music", "soundtrack", "ambience"), follow the
  brief and set decided_by=brief; otherwise follow the audio read and set
  decided_by=audio_read.
- use_audio: true for a script. For music or ambience, true ONLY when the brief
  explicitly asks to add, use or put the UPLOADED sound in the video. A brief
  that asks for "some music" without pointing to the upload does not count.
  Otherwise false. Read the brief in any language.
- brief_quote: the exact words of the brief that ask to use the uploaded audio,
  in their original language; "" when there are none.
- mix: only when a SOURCE VIDEO is attached and the brief says what happens to
  its own sound: replace when the uploaded audio should replace it, under when
  the video's own sound is kept with the upload underneath. Otherwise null.
- rationale: one short plain sentence.
Return strict JSON:
{
  "production_profile": {
    "visual_register": "phone_native|naturalistic|editorial|cinematic|flat_graphic|unknown",
    "format": "talking_to_camera|voice_over|unboxing_asmr|street_interview|podcast_interview|product_demo|commercial|narrative|other|unknown",
    "capture_device": "phone|consumer_camera|professional_camera|virtual_camera|not_applicable|unknown",
    "subjects": ["person|body_part|product|logo_or_design|scene_or_location|material_or_element|text|abstract_graphic|other|unknown"],
    "physical_realism": "required|not_applicable|unknown",
    "safety_scope": {
      "real_person": "present|absent|unknown",
      "visible_face": "present|absent|unknown",
      "body_part_without_face": "present|absent|unknown",
      "sensitive_context": "present|absent|unknown"
    },
    "human_safety_scope": ["person|skin|wardrobe|none|unknown"],
    "audio_nature": "none|ambient_only|on_camera_dialogue|voice_over|asmr|music_led|mixed|unknown",
    "camera_plan": {
      "shot_structure": "single_shot|multi_shot|source_locked|unknown",
      "movement": "locked|handheld|controlled|mixed|source_motion|unknown"
    },
    "confidence": 0.9,
    "rationale": "short factual explanation"
  },
  "assets": [
    {
      "asset_id": "exact supplied id",
      "semantic_type": "person|product|logo|design|scene|style|other_reference",
      "name": "short visible identity",
      "description": "precise visual description",
      "has_person": true,
      "has_face": true
    }
  ],
  "frame_decision": {
    "morph": false,
    "first_frame_index": 0,
    "first_frame_asset_id": "asset_4",
    "end_frame_index": null,
    "end_frame_asset_id": null,
    "final_state_index": null,
    "final_state_asset_id": null,
    "matches_opening_state": true,
    "depicts_brief_result": null,
    "opener_intent": "wants_uploaded_opener|forbids_uploaded_opener|unspecified",
    "rationale": "short plain explanation"
  },
  "frame_comparisons": [
    {
      "frame_index": 0,
      "similar_layout": true,
      "confidence": 0.9,
      "reason": "short plain explanation"
    }
  ],
  "audio_decision": {
    "kind": "script|music|ambience",
    "use_audio": true,
    "brief_quote": "exact words of the brief, or empty",
    "mix": "replace|under|null",
    "decided_by": "brief|audio_read",
    "rationale": "short plain explanation"
  }
}
Use null first/end indexes when no uploaded frame should literally open/end the
video. Return one asset result per supplied asset and one comparison per frame
only when a VIDEO OPENING FRAME is present.
NAME FRAMES BY ASSET ID. Every frame_decision pick must fill BOTH fields: the
*_asset_id with the exact ASSET id printed on that image's label (for example
"asset_4") and the *_index with that image's FRAME INDEX label. These are TWO
DIFFERENT numbering systems — asset_4 is NOT frame index 4 and is often frame
index 0. When they would disagree, the asset id is the one that counts.`

/** The frame of an R2 video at `second`, cut by Cloudflare from the file: no ffmpeg needed. */
export const videoFrame = (publicBaseUrl: string, url: string, second: number) =>
  `${publicBaseUrl}/cdn-cgi/media/mode=frame,time=${second}s,width=${MMA_IMAGE_WIDTH},format=jpg/${url.slice(publicBaseUrl.length + 1)}`

/** The asset type a brand memory's pictures start as, from its category; Vision may still correct it. */
const MEMORY_SEMANTIC_TYPES: Record<BrandMemoryCategory, string> = {
  logo: 'logo',
  illustration: 'design',
  model: 'person',
  product: 'product',
}

/**
 * The asset manifest Vision is shown before it reads anything: every image in the upload row's order
 * (its frame index), then the brand memories' pictures, then the source video. Animate has no pills, so
 * every upload starts as other_reference. A brand memory picture is always a reference, never a frame,
 * so it has no frame index, and it keeps its memory's name and the type of its category.
 */
export function visionManifest(images: string[], video: TimedUpload | undefined, brandMemories: PickedBrandMemoryPictures[]) {
  const items = images.map((url, i) => ({
    asset_id: `asset_${i + 1}`,
    url,
    origin: 'upload',
    semantic_type: 'other_reference',
    video_role: 'reference',
    name: '',
    description: '',
    frame_index: i as number | undefined,
    reference_locked: false,
  }))
  for (const memory of brandMemories) {
    for (const url of memory.images) {
      items.push({
        asset_id: `asset_${items.length + 1}`,
        url,
        origin: 'memory',
        semantic_type: MEMORY_SEMANTIC_TYPES[memory.category],
        video_role: 'reference',
        name: memory.name,
        description: '',
        frame_index: undefined,
        reference_locked: true,
      })
    }
  }
  if (video) {
    items.push({
      asset_id: `asset_${items.length + 1}`,
      url: video.url,
      origin: 'source_video',
      semantic_type: 'other_reference',
      video_role: 'source_video',
      name: '',
      description: '',
      frame_index: undefined,
      reference_locked: false,
    })
  }

  return items
}

type Manifest = ReturnType<typeof visionManifest>

/** Step 1's video read cut down to the facts Vision needs; transcripts and scene descriptions stay out. */
const sourceAnalysis = (video: NonNullable<VideoRead>) => ({
  kind: video.kind,
  category: video.category,
  audio_nature: video.audio_nature,
  has_visible_real_person: video.has_visible_real_person,
  single_setup: video.single_setup,
  scene_count: video.scenes.length,
  has_dialogue: video.dialogue.length > 0,
  has_on_screen_text: video.on_screen_text.length > 0,
  camera_evidence: video.scenes
    .slice(0, ANIMATE_VISION.cameraEvidenceScenes)
    .map((scene) => ({ camera: scene.camera, shot_key: scene.shot_key })),
})

const json = (value: unknown) => JSON.stringify(value, null, 2)

/** The data Vision reads before the images: brief, frame laws, step 1's reads and the manifest, a blank line apart. */
export function visionIntro(brief: string, manifest: Manifest, hasVideo: boolean, video: VideoRead, audio: AudioRead) {
  const frameCount = manifest.filter((item) => item.frame_index !== undefined).length

  return [
    `USER BRIEF:\n${brief.slice(0, ANIMATE_VISION.briefMaxChars) || '(empty)'}`,
    `FRAME COUNT: ${frameCount}`,
    // Animate has no pinned frames and no person-slot images yet; its Memory images are never frames, so not frame-locked.
    'USER PINNED FRAME INDEXES (law): none',
    'REFERENCE-LOCKED FRAME INDEXES (law): none',
    `SOURCE VIDEO: ${hasVideo ? 'attached' : 'none'}`,
    video
      ? `GEMINI SOURCE OPENING (source of truth):\n${json(video.opening)}`
      : 'GEMINI SOURCE OPENING: no mid-transition report supplied',
    video
      ? `STRUCTURED SOURCE ANALYSIS (existing Video Reader evidence; do not copy it blindly over the user's target):\n${json(sourceAnalysis(video))}`
      : 'STRUCTURED SOURCE ANALYSIS: none supplied',
    audio
      ? `UPLOADED AUDIO READ (null where the read failed):\n${json({
          audio_nature: audio.audio_nature,
          speech_share: audio.speech_share,
          summary: audio.summary,
          transcript_excerpt: audio.transcript?.slice(0, ANIMATE_VISION.transcriptExcerptChars) ?? null,
        })}`
      : 'UPLOADED AUDIO: none',
    `CURRENT ASSET MANIFEST (slot labels are hints; visual evidence may correct them):\n${json(
      manifest.map(({ url: _url, ...item }) => item),
    )}`,
  ].join('\n\n')
}

/**
 * The user message: the intro, then each image after its label line. Every manifest image first,
 * then the video's opening frame when there is one. The source video itself is never shown.
 * Claude fetches each image from its URL itself.
 */
export function visionContent(
  intro: string,
  manifest: Manifest,
  publicBaseUrl: string,
  openingFrame: string | null,
): Anthropic.ContentBlockParam[] {
  const text = (value: string) => ({ type: 'text' as const, text: value })
  const labeled = manifest
    .filter((item) => item.origin !== 'source_video')
    .map((item) => ({
      label: `ASSET ${item.asset_id} · current slot classification=${item.semantic_type} · origin=${item.origin} · ${
        item.frame_index === undefined ? `Memory identity "${item.name}", reference only, NOT A FRAME` : `FRAME INDEX=${item.frame_index}`
      }`,
      url: cdnImage(publicBaseUrl, item.url, 'scene'),
    }))
  if (openingFrame) {
    labeled.push({
      label: "VIDEO OPENING FRAME — literal frame extracted at the source video's beginning; comparison evidence only",
      url: openingFrame,
    })
  }

  return [
    text(intro),
    ...labeled.flatMap(({ label, url }, i) => [
      text(`IMAGE ${i + 1}: ${label}`),
      { type: 'image' as const, source: { type: 'url' as const, url } },
    ]),
  ]
}

/** `value` when it is one of `allowed`, else `fallback`: anything off the list Claude invents is dropped. */
const oneOf = (value: unknown, allowed: readonly string[], fallback = 'unknown') =>
  allowed.includes(value as string) ? (value as string) : fallback

/** The values of `values` on the list, or ["unknown"] when none is. */
function listOf(values: unknown, allowed: readonly string[]) {
  const kept = Array.isArray(values) ? values.filter((value) => allowed.includes(value)) : []

  return kept.length ? (kept as string[]) : ['unknown']
}

const SCOPE = ['present', 'absent']

/** The production profile with every value checked against its list; whatever is missing reads unknown. */
function productionProfile(profile: AnimateVisionAnswer['production_profile'] | undefined) {
  const scope = profile?.safety_scope

  return {
    visual_register: oneOf(profile?.visual_register, ['flat_graphic', 'phone_native', 'naturalistic', 'editorial', 'cinematic']),
    format: oneOf(profile?.format, [
      'talking_to_camera',
      'voice_over',
      'unboxing_asmr',
      'street_interview',
      'podcast_interview',
      'product_demo',
      'commercial',
      'narrative',
      'other',
    ]),
    capture_device: oneOf(profile?.capture_device, ['phone', 'consumer_camera', 'professional_camera', 'virtual_camera', 'not_applicable']),
    subjects: listOf(profile?.subjects, [
      'person',
      'body_part',
      'product',
      'logo_or_design',
      'scene_or_location',
      'material_or_element',
      'text',
      'abstract_graphic',
      'other',
      'unknown',
    ]),
    physical_realism: oneOf(profile?.physical_realism, ['required', 'not_applicable']),
    safety_scope: {
      real_person: oneOf(scope?.real_person, SCOPE),
      visible_face: oneOf(scope?.visible_face, SCOPE),
      body_part_without_face: oneOf(scope?.body_part_without_face, SCOPE),
      sensitive_context: oneOf(scope?.sensitive_context, SCOPE),
    },
    human_safety_scope: listOf(profile?.human_safety_scope, ['person', 'skin', 'wardrobe', 'none', 'unknown']),
    audio_nature: oneOf(profile?.audio_nature, ['none', 'ambient_only', 'on_camera_dialogue', 'voice_over', 'asmr', 'music_led', 'mixed']),
    camera_plan: {
      shot_structure: oneOf(profile?.camera_plan?.shot_structure, ['single_shot', 'multi_shot', 'source_locked']),
      movement: oneOf(profile?.camera_plan?.movement, ['locked', 'handheld', 'controlled', 'mixed', 'source_motion']),
    },
    confidence: Math.min(Math.max(Number(profile?.confidence) || 0, 0), 1),
    rationale: profile?.rationale ?? '',
  }
}

/** What each step 1 sound label makes the uploaded audio; `mixed` depends on how much of it is speech. */
const AUDIO_KINDS: Record<string, string> = {
  voiceover: 'script',
  monologue: 'script',
  dialogue: 'script',
  music_only: 'music',
  sfx_only: 'ambience',
  asmr: 'ambience',
}

/** A `mixed` audio is a script when at least this share of it is speech. */
const SCRIPT_SPEECH_SHARE = 0.6

/** The video sounds that carry their own speech: a music laid over them goes under it, not instead of it. */
const SPEAKING_VIDEO = ['dialogue', 'monologue', 'creator_to_camera', 'voiceover']

/**
 * The audio decision with the Animate Director's rules applied on top of Claude's answer:
 * - kind: the brief's when Claude says the brief decided, else step 1's audio read, else music;
 * - use_audio: always for a script; music or ambience only when Claude quotes the brief asking for it;
 * - mix (with a video, a used music or ambience): the brief's, else under a speaking video, else replace.
 */
function audioDecision(answer: AnimateVisionAnswer['audio_decision'] | undefined, audio: NonNullable<AudioRead>, video: VideoRead, hasVideo: boolean) {
  const nature = audio.audio_nature
  const fromRead =
    nature === 'mixed' ? ((audio.speech_share ?? 0) >= SCRIPT_SPEECH_SHARE ? 'script' : 'music') : nature && AUDIO_KINDS[nature]
  const byBrief = answer?.decided_by === 'brief' && ['script', 'music', 'ambience'].includes(answer.kind)
  const kind = byBrief ? answer!.kind : (fromRead ?? 'music')

  const briefQuote = answer?.brief_quote?.trim() ?? ''
  const useAudio = kind === 'script' || (answer?.use_audio === true && briefQuote !== '')
  const mix =
    !hasVideo || !useAudio || kind === 'script'
      ? null
      : oneOf(answer?.mix, ['replace', 'under'], SPEAKING_VIDEO.includes(video?.audio_nature ?? '') ? 'under' : 'replace')

  return {
    kind,
    use_audio: useAudio,
    brief_quote: briefQuote,
    mix,
    decided_by: byBrief ? 'brief' : fromRead ? 'audio_read' : 'default',
    rationale: useAudio ? (answer?.rationale ?? '') : 'the brief does not ask to use the uploaded audio',
  }
}

/**
 * Step 2's output: Claude's answer checked by code. `answer` is null when there was nothing to read
 * (no image, no video, no audio), and every verdict then takes its default.
 * - The manifest keeps Claude's reading of each asset; the video's person comes from step 1's read, and
 *   needs the asset library unless that read definitely saw nobody. An image needs it when it shows a person.
 * - Each frame pick is read from the asset id Claude names, else its frame index; one that is not a
 *   frame becomes null. A brief that forbids opening on an upload leaves no first frame.
 * - Comparisons are only kept when an opening frame was shown.
 */
export function visionOutput(
  answer: AnimateVisionAnswer | null,
  manifest: Manifest,
  scan: { video: VideoRead; audio: AudioRead },
  hasVideo: boolean,
  openingFrame: string | null,
) {
  const frameCount = manifest.filter((item) => item.frame_index !== undefined).length
  const frameIndex = (value: unknown) =>
    Number.isInteger(value) && (value as number) >= 0 && (value as number) < frameCount ? (value as number) : null
  const frames = answer?.frame_decision
  // The asset id Claude names wins over its frame index: the two numberings are easy to mix up.
  // A brand memory picture is never a frame, so naming one picks no frame at all.
  const frameOf = (assetId: unknown, index: unknown) => {
    const named = manifest.find((item) => item.asset_id === assetId)
    if (named?.origin === 'memory') return null

    return named?.frame_index ?? frameIndex(index)
  }
  const openerIntent = oneOf(frames?.opener_intent, ['wants_uploaded_opener', 'forbids_uploaded_opener'], 'unspecified')

  return {
    model: answer ? ANIMATE_VISION.model : null,
    asset_manifest: manifest.map((item) => {
      const read = answer?.assets?.find((asset) => asset.asset_id === item.asset_id)
      const hasPerson = item.origin === 'source_video' ? scan.video?.has_visible_real_person !== false : read?.has_person === true

      return {
        asset_id: item.asset_id,
        url: item.url,
        origin: item.origin,
        semantic_type: oneOf(
          read?.semantic_type,
          ['person', 'product', 'logo', 'design', 'scene', 'style', 'other_reference'],
          item.semantic_type,
        ),
        // A brand memory keeps its own name, the one the brief calls it by.
        name: item.name || (read?.name ?? ''),
        description: read?.description ?? '',
        has_person: hasPerson,
        has_face: read?.has_face === true,
        library_required: hasPerson,
      }
    }),
    frame_decision: {
      morph: frames?.morph === true,
      // A brief that forbids opening on an upload is the user's law: no first frame, whatever Claude picked.
      first_frame_index:
        openerIntent === 'forbids_uploaded_opener' ? null : frameOf(frames?.first_frame_asset_id, frames?.first_frame_index),
      end_frame_index: frameOf(frames?.end_frame_asset_id, frames?.end_frame_index),
      final_state_index: frameOf(frames?.final_state_asset_id, frames?.final_state_index),
      matches_opening_state: frames?.matches_opening_state ?? null,
      depicts_brief_result: frames?.depicts_brief_result ?? null,
      opener_intent: openerIntent,
      rationale: frames?.rationale ?? '',
    },
    frame_comparisons: openingFrame
      ? (answer?.frame_comparisons ?? []).filter((comparison) => frameIndex(comparison.frame_index) !== null)
      : [],
    video_first_frame_url: openingFrame,
    production_profile: productionProfile(answer?.production_profile),
    audio_decision: scan.audio ? audioDecision(answer?.audio_decision, scan.audio, scan.video, hasVideo) : null,
  }
}
