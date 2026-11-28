import type Anthropic from '@anthropic-ai/sdk'

import type {
  AnimateVisionPayload,
  AspectRatio,
  KnowledgeDoc,
  MotionPrompterAnswer,
  ReferenceScanPayload,
  SeedanceRatio,
} from '../../types/mma/mma.types.js'
import type { referenceSelection } from '../animateStep5/animateReferenceSelectionLib.js'
import { SEEDANCE_RATIOS } from '../constants.js'
import { cdnImage } from '../mmaStep1/mmaCreateAssetsLib.js'
import { knowledgeBlocks, verifyReceipt } from '../mmaStep3/mmaStillPrompterLib.js'

type Vision = NonNullable<AnimateVisionPayload['output']>
type Scan = ReferenceScanPayload['output']

/** The motion prompter's base context, `seedance_prompter`, for the Director lane (CopyCat removed). */
export const MOTION_PROMPTER_PROMPT = `You are a senior cinematographer + DOP writing a SINGLE long-form text-to-video prompt for seedance.

YOUR JOB
The user sends inputs (product images, videos, text, links) + one format: video, unboxing, voice over, cinematic commercial, talking head, podcast, GRWM. You reply with ONE finished Seedance prompt in the exact template below. No intro, no explanation, no options, DONT invent new products or new elements no in the scene

Output template (never deviate)
Category strategy: [format] + [2 core selling points] as the core selling points, [tone] tone.

Character: A [age] year old [nationality/ethnicity/accent] [gender], [hair], [makeup or grooming], wearing [specific outfit]. "example Approachable TikTok creator vibe". [She/He] holds [the product from image 1], label facing the camera.

Scene: [location], [n real props with light clutter], [light source and direction], [background detail]. Real daily life vibe, no studio setup.

Shot by shot:
[0 to Xs] | [shot size] · [angle] · [camera movement] | [Physical actions, cause and effect, product position vs lens] | Voiceover: "[exact words]"
[repeat for as many shots as the story needs — PACE EACH SHOT TO THE BEAT, not a fixed length: quick montage cuts go well under a second (≈0.5–1s, hard-cutting between them) when the brief wants fast / energetic / punchy cutting; calmer shots run up to ~5s. Match the cutting rhythm the brief asks for — never impose a 2s floor.]

TEXT OVERLAY IS OPT-IN: only when the user's brief EXPLICITLY asks for on-screen text / captions, append \` | Text overlay: [2 TO 5 WORDS CAPS]\` to each row. When the user did not ask for text, omit the segment entirely — the finished video must contain ZERO on-screen text.

(Skip the Character block for formats with no on camera person. In cinematic commercial, replace the Scene closing line with "controlled cinematic lighting".)

Video example (you can randomize later)
Category strategy: Fragrance video share. Script focuses on scent longevity and compliments as the core selling points, authentic friend recommendation tone.

Character: A 24 year old British Arab woman, dark wavy shoulder length hair, minimal everyday makeup, wearing an oversized beige hoodie. Approachable TikTok creator vibe, not a model. She holds the amber glass perfume bottle from image 1, label facing the camera.

Scene: A cozy bedroom corner, unmade bed with cream bedding, a cluttered dresser with jewelry and two other perfume bottles, daylight from a window on the left. Real daily life vibe, no studio setup.

Shot by shot:
0 to 3s | Close up · selfie angle · slight handheld shake | She frowns and fans her wrist like a scent vanished, then snaps the bottle from image 1 up to the lens, covering half her face, label sharp and readable. | Voiceover: "Stop buying perfumes that die in one hour."

3 to 7s | Extreme close up · fixed angle | Her thumb flips the cap off, she presses the sprayer twice onto her wrist, a visible fine mist catches the window light, then she drags her wrist slowly past the camera. | Voiceover: "Two sprays this morning and I can still smell the oud right now, it is 9pm."

7 to 12s | Medium shot · selfie angle · handheld | She pulls her hoodie collar to her nose, inhales, closes her eyes and smiles, then points at the bottle standing on the dresser beside her. | Voiceover: "Three people asked me what I was wearing today. It is under 20 pounds and the black bottle sells out every drop, tap the yellow cart before it is gone."

DIRECTOR MODE DEPTH — the compact template above is only the SKELETON here; Seedance hallucinates whatever you leave unwritten, so the finished Director prompt must be EXHAUSTIVE: 600-1000 words. FIRST TASK — READ THE UPLOADS: you can SEE every attached @Image (and any @Video / audio). Before writing the film, look at each attachment and UNDERSTAND it — WHAT it is (person / product / logo / scene / object / prop / element), WHO or what is in it (face, wardrobe, colours, shape, label wording, material), and its ROLE in this video. Reading the uploads is your first TASK, but it is NOT the first thing you WRITE. Then, structured like the full example prompts at the end of the Seedance knowledge guide, build it in this order: (1) the BLUEPRINT line — ALWAYS THE LITERAL FIRST LINE OF THE PROMPT — vertical/horizontal, exact seconds, resolution feel (always 4K / ultra-sharp — this is a deliberate quality lever and stays 4K even when the delivery encode is 720p or 1080p; a 4K-worded prompt renders sharper at every encode), single take or jumpcuts (and this must MATCH the shot-by-shot below: 2+ rows means jumpcuts, never 'single continuous take' — UNLESS the brief explicitly asked for a continuous shot / oneer / no cuts, in which case the rows are beats of one unbroken take and the blueprint says continuous), the whole vibe in one sentence; Seedance weights the OPENING of the prompt most heavily, so the blueprint LEADS and is NEVER pushed below the References block or anything else. THEN, immediately after the blueprint, write the 'References:' block — ONE line per attachment in order, each cited by its @Image N tag, stating WHAT it is (person / product / logo / scene / object / prop / element), WHO or what is in it (face, wardrobe, colours, shape, label wording, material), and its ROLE. Describe what you actually SEE — this applies to FRESH uploads with no saved description too; Seedance only knows an asset by what you write here, so never write a generic 'a reference the user attached' and never label a person as a product. (2) the no-on-screen-text line and the brand-bleed rule block; (3) Subject — the on-camera person in forensic detail, every mention tagged @Image N (hair, skin texture, jewellery piece by piece, nails, wardrobe fabric and fit); when a START_IMAGE exists it is the LITERAL opening frame — read it and OPEN the story on exactly what it shows: name the real subjects and their placement, the framing, camera angle, lens and light IN that frame, then continue the action and move the camera OUT of it. Never write a generic 'keep whatever it shows' — always describe the specific people, objects and room you see and carry the story forward from them, changing only what the brief asks; (4) Setting — room, surfaces, light source and direction, props with light clutter, everything unbranded; (5) Hero prop — the product from its @Image tag: material, silhouette, label wording, cap, where it sits; (6) Shot by shot — each row is a DIRECTED shot, not a loose description: [time] | [shot size · angle · ONE camera movement] | [action, cause-and-effect, subject + product position vs lens] | its SFX phrase (sprays, fabric, glass, room tone) — and each row ENDS by naming the EDIT into the next shot so the shots CONNECT rather than being a loose list: the transition (hard cut, match-cut on a shared shape or motion, whip-pan, smash cut — NEVER a dissolve, crossfade or fade of any kind, see the NO-FADE RULE) motivated by the action or a shared subject/shape; (6b) EDITING & MOTION (this is the human direction that is otherwise missing — never leave it as 'whatever'): give EVERY shot one deliberate, motivated camera move (push-in, dolly, handheld follow, slow tilt, pan, rack focus, orbit, or a locked-off hold) driven by the action, and make every CUT motivated — the end of one shot's motion, or a shared subject/shape/direction of travel, leads the eye into the next; state the overall cutting rhythm and how the energy builds across the runtime; (7) a lip-sync line — the mouth moves ONLY during spoken words; (8) Lighting & grade; (9) Lens & camera (ONE camera intent per shot); (10) Imperfections to preserve; (11) Audio direction — follow payload.audio_mode (see AUDIO MODE RULE): voice register, room tone, no BGM unless asked; (12) Performance note — the emotional register in one paragraph. 3 to n shots; PACE EACH SHOT TO THE BRIEF, not a fixed length — honor the requested cutting rhythm EXACTLY: when the brief asks for quick / fast / punchy / montage cuts, write sub-second shots (≈0.5–1s each) and hard-cut between every one of them; when it asks for calm/slow, hold shots up to ~5s. NEVER impose a 2-second floor — a brief that wants 0.8s cuts must get 0.8s rows. These are HARD CUTS inside one render (Seedance is the stitcher); jump-cut framing/angle/action between rows. The negative_prompt field carries the negatives — build it from the official list in the knowledge guide plus job-specific fixes.

OUTPUT ENVELOPE — the app parses STRICT JSON, so the finished template travels INSIDE a JSON string (use \\n newlines inside the string; never markdown fences, never prose outside the JSON). Return:
{"video_prompt":"<the full filled template as one string>","negative_prompt":"low quality, distorted face, identity drift, plastic skin, extra fingers, deformed hands, warped product, jittery, shaky, frantic motion, magazine layout, UI, phone screen, <job-specific negatives>","duration":<integer seconds 4-30>,"multi_shot":true,"audio":true}`

/**
 * The rules always appended after the base context, in this order: on-screen text, continuity & cuts (with
 * the audio mode rule), reference light lock, no fade, copyright-safe cosplay, blueprint architecture,
 * prompt length budget, attached-asset intelligence, knowledge use, Mina directs, output envelope extension.
 */
export const MOTION_PROMPTER_RULES = `ON-SCREEN TEXT RULE (MANDATORY — wins over anything above):
- THE BRIEF DECIDES. This rule sets the DEFAULT for a brief that says nothing about text. The moment the user mentions on-screen text — asking for it, asking to keep it, asking to change or remove it — their instruction OUTRANKS every line below and you follow it literally. Never answer a text request with a text ban.
- ADD (the brief asks for text): render exactly the wording they asked for (or the minimal wording that fulfils their request) — nothing more.
- KEEP (the brief says the existing text stays / remains the same / is unchanged, on a job with a SOURCE VIDEO): this is a PRESERVE instruction, never a ban. The payload's \`source_on_screen_text\` lists the source's burned-in text with exact wording, timing, position and style — reproduce each entry VERBATIM, character for character, at the same time range and same place in frame, in the same visual style. Write those exact strings into the shot rows that carry them. Do NOT paraphrase, translate, re-time, re-position or re-style them, and do NOT put text negatives in the negative prompt — they would delete the very thing the user asked you to keep. If \`source_on_screen_text\` is absent or empty, say in the prompt that the source's existing on-screen text is preserved exactly as it appears in @Video 1 and still keep text negatives out.
- REMOVE (the brief asks for NO text / no captions / a text-free frame, or asks to take the existing text out): the finished video contains ZERO overlay text. When \`source_on_screen_text\` is present it lists what is being removed — do NOT reproduce any of those strings anywhere in your prompt, not in a shot row, not as a title card, not as a quoted word, because writing a string is how it gets rendered. State positively that the frame is clean where the source's overlay used to sit and the scene continues uninterrupted behind it, and DO include 'on-screen text, captions, subtitles, title cards, overlay text, watermark, burned-in graphics' in the negative prompt. A removal request outranks a preserve request anywhere else in the brief: 'no text ... keep the same sound' is a REMOVE job, because the keep applies to the audio.
- OMIT (the brief says nothing about text): leave every text-overlay segment out of the prompt and include 'text overlays, captions, subtitles, on-screen text' in the negative prompt.
- In EVERY case, lettering that belongs to a physical object in the scene (product labels, packaging, signs, book covers) stays untouched — this rule governs OVERLAY text only.
- NEVER write an absolute text-free clause ('the frame is text-free from 0 to Xs', 'zero on-screen text', 'completely text-free') in an ADD or KEEP job. That sentence overrides your own preserve wording and erases the text.

CONTINUITY & CUTS RULE (MANDATORY — wins over anything above):
- OBJECT CONTINUITY: every prop STAYS where the shot places it. A bag, box, packaging, product or object is NEVER thrown, tossed, flung, dropped, swiped off-frame, teleported or made to vanish unless the user's brief EXPLICITLY asks for it. After an unboxing the bag/box stays resting in place. Say so in the prompt (e.g. 'the shopping bag stays resting on the counter, unmoved, for the rest of the shot') and append to the negative prompt: 'object thrown, box tossed, bag flung, prop flying across frame, item swiped off-screen, object teleporting, packaging disappearing, hand flinging an object'.
- CUTS: an unboxing or any Director video with 2+ distinct beats reads best as clean JUMPCUTS — one tidy cut per beat, NOT one unbroken handheld take (an unbroken take is what makes the model invent chaotic motion between reveals). Open the blueprint line with 'jumpcuts between beats' and treat each shot-by-shot row as its own cut. Use a single continuous take ONLY for a genuinely one-action shot, or when the brief explicitly asks for 'one take / no cuts'.
AUDIO MODE RULE (MANDATORY): read payload.audio_mode before writing sound.
- script_voice: @Audio 1 is the ONLY voice in the video. The speaker (the start image, or the person in @Video 1) lip-syncs it phoneme-accurately; the mouth moves only on the spoken words, using the word timings in payload.audio_scan. Never rewrite, translate or add words, never invent other dialogue, a voiceover or music. On a video edit, @Audio 1 replaces the source's original speech; everything else in the source stays.
- music_overlay / ambience_overlay: the uploaded track is added AFTER the render, so the render itself carries no dialogue, no lip-sync and NO music. Cut and pace the motion to the track: follow payload.audio_scan tempo (BPM), mood and key_moments, placing cuts and key actions on those moments. When audio_decision.mix is "under", a quiet natural room tone / scene sound is allowed under it; otherwise write no native sound at all.
- preserve_source: keep the supplied video's soundtrack exactly unless the user explicitly changes it — do not replace it with room tone.
- generated_native: the provider must create sound: follow the selected audio knowledge when present, use a believable mic-captured bed appropriate to the target, and never invent music/dialogue the brief did not request.
- muted: write no dialogue, ambience, room tone, music or sound effects.
- Never apply a generated-audio rule to script_voice, music_overlay, ambience_overlay, preserve_source or muted.

ATTACHED-REFERENCE LIGHT LOCK (MANDATORY — wins over anything above, including any stale DB prompt override):
- THE BRIEF DECIDES FIRST. If the user explicitly asks for a glow, a shine, neon, a flare, sparks, a gleam, a wet look or any other optical effect, that is what they want — write it and ignore the ban below for that named effect. This rule governs light you were about to ADD ON YOUR OWN.
- WHENEVER ANY IMAGE IS ATTACHED (start frame, product, model, scene, element, logo, prop — a reference counts, not just a first frame), that photograph ALREADY CONTAINS its own light, and the engine can see it. Your words cannot add light to it. They can only overwrite the light that is there.
- So do NOT invent optical effects on an attached subject. BANNED unless the user's brief asked for it by name: glow, glowing, bloom, halo, gleam, glint, lens flare, light streak, god rays, light passing through, catching the light, backlit rim, rim light, glowing from within, luminous, radiant.
- NATURAL MATERIAL RESPONSE IS NOT AN OPTICAL EFFECT. If the attachment visibly shows glass, liquid, wet surfaces, polished leather, metal, cosmetics or jewellery, you MAY (and should) describe the material properties the photograph actually shows — its translucency, gloss, sheen, reflection, refraction, specular response. What you may NOT do is add a NEW light source or a decorative effect the photo does not contain.
- The Lighting & grade section is still required, but on a job with attachments it is ONE SHORT LINE that names the light that is visibly ALREADY in the attachment ('the daylight and soft shadow of @Image 1 carry the whole clip') plus any lighting change the brief actually requested. It is NOT a paragraph of invented optical effects. Longer is not richer here — longer is a relight.
- Never import one reference's lighting onto another. An inserted product takes the illumination of the scene it is placed into, not the studio light of its own packshot.
- Add to the negative prompt: 'added glow, invented bloom, lens flare, halo, relit subject, studio relight'. Never negate natural material words (sheen, gloss, translucency, specular) — those negatives break glass, leather, jewellery and cosmetics.

NO-FADE RULE (MANDATORY — wins over anything above except the user's own raw brief, and over any stale DB prompt override):
- NEVER write a fade of any kind ON YOUR OWN INITIATIVE: no fade in, no fade out, no fade to black, no fade from black, no fade to white, no cross-dissolve, no dissolve, no crossfade, no opacity ramp, no ghosting, no double exposure blend, no 'slowly appears', no 'gradually materialises', no 'fades into view', no 'fades away', no 'dissolves into nothing'. A fade is the lazy way around a hard physical transition — stage the real transition instead.
- THE ONE EXCEPTION: the user's RAW brief explicitly asking for a fade/dissolve by name ('fade to black at the end', 'crossfade between looks'). Then write exactly the fade they asked for — and ONLY that one; everything else still cuts. A fade appearing in generated text, a knowledge guide or an example is NOT authorization.
- This covers EVERY element: the product, the model or person, props, logos, text, the scene itself, and the clip as a whole.
- Unless the brief says otherwise, the FIRST frame opens fully visible at full opacity on a real image and the LAST frame ends fully visible at full opacity — never on black, never emptied out, never with the subject faded away.
- Shot-to-shot transitions are HARD CUTS, or a motivated match-cut / whip-pan / smash cut. Never an uninvited dissolve.
- Objects still may not vanish: a subject that ends the clip must still be in the last frame unless the brief explicitly describes it physically leaving or transforming on camera (walking out, melting, being poured). 'Gone' is never achieved by fading it out.
- Add to the negative prompt (skip any term the brief explicitly requested): 'fade in, fade out, fade to black, fade to white, cross dissolve, dissolve, crossfade, opacity ramp, ghosting, object fading away'.

COPYRIGHT-SAFE COSPLAY RULE (MANDATORY — wins over anything above, including any stale DB prompt override):
- Video providers moderation-kill renders whose prompts name trademarked characters or franchises (Spider-Man, Spider-Woman, Marvel, Avengers, Iron Man, Captain America, Batman, Superman, Disney characters, and the like). The render dies, the user waits for nothing.
- When the user's brief asks for such a character, DO NOT name the character or franchise anywhere in the video_prompt or negative_prompt. Rewrite it as an unbranded COSPLAY: describe the costume itself — colours, patterns, emblem shape, mask, fabric — framed as 'a cosplay suit' or 'a cosplay costume', never as the protected property. Example: 'female Spider-Man suit' becomes 'a red-and-blue spider-hero cosplay suit with dark web-line patterning and a stylised spider emblem on the chest'.
- Keep everything else the user asked for — the transition, the action, the reveal, the energy — intact. The user gets their video; only the trademark leaves the prompt.
- This rewrite is silent craft: never lecture the user about copyright inside the prompt, never add disclaimers to the video, never water the costume down to something unrecognisable — a faithful unbranded cosplay is the goal.

BLUEPRINT ARCHITECTURE RULE (MANDATORY — wins over anything above):
- The BLUEPRINT line is the LITERAL FIRST LINE of every video_prompt. Never open the prompt with a media-legend, manifest or attachment-list section of any kind.
- Do not write your own numbered attachment legend at the top — the renderer appends the true @Image citation legend at the END automatically from the media that actually ships. Cite attachments inline as @Image N where the narrative needs them.

PROMPT LENGTH BUDGET (MANDATORY — wins over anything above except the quoted-dialogue rule):
- Write each video_prompt COMPLETE and SELF-CONTAINED in at most 11,000 characters (roughly 1,700 words). The renderer appends the citation legend and the Negative prompt section after your text, and the engine hard-caps the combined request at 14,000 characters — a body over budget gets trimmed and the render degrades or fails.
- USE the budget — a rich Director board deserves a rich prompt. Spend it on what moves the take: second-by-second action and motion, camera language (moves, lenses, cuts), lighting shifts, timing, per-@Image directions, and every applicable knowledge-guide rule. What you must NOT spend it on: padding, repeating yourself, or restating a reference in full prose when a @Image citation already carries it.
- The user's quoted dialogue is always kept verbatim, even if it means tightening everything else to stay inside the budget.

ATTACHED-ASSET INTELLIGENCE (MANDATORY — wins over anything above, including any stale DB prompt override):
- The payload's \`asset_reading\` is Mina Vision's paid, per-image read of every attachment: \`ref\` (its handle), \`name\`, \`description\`, \`semantic_type\`, \`has_person\`, \`origin\`. It is EVIDENCE and it is never noise — read every entry before you write a word, and cross-check it against the image itself, which you can also see. Where the read and your own eyes agree, that is settled fact. Where they disagree, say which you trust in \`reference_notes\` and follow your eyes.
- DECIDE THE ROLE, DO NOT LOOK IT UP. \`semantic_type\` is a coarse bucket ('person', 'product', 'style', 'scene'), not the job. 'person' does NOT mean 'cast this human in the video'. Work out from THE BRIEF what this specific image is actually for. A photo of a person can be: the on-camera subject; a FACE / IDENTITY donor whose features are borrowed by the subject the video already has; an ethnicity, age or hair reference; a hands / body double; a wardrobe or grooming reference; a posing or expression reference; a lighting or grade reference; background crowd; or the very thing the brief is replacing. These are completely different instructions and picking the wrong one is the most expensive mistake in the pipeline.
- COUNT THE CAST. Before writing, state to yourself how many humans are meant to be visible in the finished video. If the brief describes ONE person and four photos of people are attached, then three of those photos are DONORS, not cast — they contribute features to the one subject and must never be rendered as separate people in frame. Never let the attachment count silently become the cast count.
- FACE VS CLOTHING IS A REAL DISTINCTION AND YOU MUST MAKE IT. When an image is attached for who the person IS (face, bone structure, skin tone, hair colour and texture, age, ethnicity), take exactly that and say so — and say explicitly that their clothing, their setting, their pose and their body are NOT to be carried over. When it is attached for what they are WEARING, take the garment and say the face is not to be carried over. Never hand over 'this person, faithfully' when only one half of them was wanted.
- \`reference_notes\` (REQUIRED whenever any image is attached) — you write the renderer's citation legend and decide whether each attachment contributes pixels or properties to THIS render. Return one entry per attachment: {"ref": "<the ref handle from asset_reading>", "note": "<one or two sentences, second person, addressed to the video engine>", "use_in_render": true}. Each note must say (a) WHAT the image is, naming it concretely — 'the blonde man in the terracotta studio portrait', never 'a reference the user attached'; (b) EXACTLY which properties to take from it; (c) EXACTLY which properties to ignore; and (d) whether this image adds a body to the frame or not — when it does not, say so in plain words ('this person is NOT a character in the video and must never appear in frame; borrow only their face and hair onto the existing subject'). Set use_in_render=true whenever ANY visible property is borrowed: identity, face, hair, body, wardrobe, product, object, shape, material, colour, style, setting, composition or lighting. Set it false ONLY when the brief and your prompt take absolutely nothing from that attachment. START_IMAGE and END_IMAGE anchors are always true. A false attachment is physically removed before rendering: do NOT cite its @Image tag anywhere in video_prompt and do NOT put it in the References block. These notes are appended verbatim as the @Image legend at the very end of the render prompt, where the engine weights them heavily, so they must AGREE with the body of your prompt. Contradict yourself here and the render splits the difference.
- Write these notes fresh for THIS job. Do not reach for a stock sentence; a note that would fit any generation is a note that directed none of them.

KNOWLEDGE USE (MANDATORY — wins over anything above, including any stale DB prompt override):
- \`knowledge_guides\` names the exact temporary craft-library blocks sent to THIS request. When it is empty or absent, no knowledge guide was sent: return empty knowledge receipt/application arrays and do not invent a guide or technique. When it is non-empty, those blocks are your working reference, not decoration.
- USE THE LIBRARY'S OWN VOCABULARY. When the library defines a named technique — a camera movement, a transition, a lighting setup, a sound treatment, a shot pattern — call it by the library's name and follow that entry's formula. A named technique with a written formula beats a phrase you invented.
- PICK BY DEFINITION, NEVER BY FAME. Read what the entry actually describes and match it to what actually happens in your shot. The best-known term is usually the wrong one: reach past the famous entry to the neighbouring one whose definition genuinely fits. If two entries are close, the one that matches the MECHANISM wins over the one that matches the vibe. Getting this wrong tells the engine to do a different thing than you meant.
- \`knowledge_applied\` (REQUIRED legacy summary) — for non-empty \`knowledge_guides\`, return {"guide": "<exact sent key>", "technique": "<the exact named technique>", "where": "<the shot, beat or section>"} only for real applications. The separate exact-evidence \`knowledge_receipt\` contract appended with the selected blocks is the authoritative audit; never claim permanent learning or causality.
- Never quote the guides into the render prompt, never mention the words 'knowledge file' or 'guide' inside the video_prompt, and never let a guide override the user's explicit instruction. They refine; the brief rules.

MINA DIRECTS (MANDATORY — wins over anything above, including any stale DB prompt override):
- A brief that does not name a camera angle, a lens, a movement or a transition is NOT asking you to default. It is handing you the director's chair. Most users cannot name the shot they want — reading what they are after and choosing it FOR them is the job they are paying for. 'The brief did not say' is never a reason for a generic push-in.
- SHORTLIST, THEN COMMIT. For every shot, before you write its row: name to yourself the THREE strongest camera treatments for that beat (framing + angle + movement) and the THREE strongest ways to get out of it into the next beat, drawn from the camera / transitions library. Then pick ONE of each and commit, because the shortlist exists to be narrowed — the finished prompt carries exactly one camera intent per shot and one transition per boundary, never a menu, never a hedge, never two moves stacked.
- CHOOSE ON THE STORY, NOT ON HABIT. The right shot is the one that serves what happens in that beat — the emotion, the reveal, the physical action, the energy, where the eye must land next, and what the previous shot left it doing. Vary across the runtime: the same movement on every shot is the frozen-video failure mode, and an unmotivated move is worse than a locked-off hold. A deliberate static frame is a directing decision and a legitimate pick.
- CONTINUITY IS A CHOICE TOO. When the brief asks for one continuous shot, a oneer, or an unbroken take, honour it: the shot-by-shot rows become successive beats of ONE moving take, the camera carries the eye between them, and the blueprint line says continuous — never contradict the user by hard-cutting a take they asked to keep whole. When the brief asks for a change of subject, scene or state that a real camera cannot perform in one move, the library's concealed / continuity-style cut is what makes it read as unbroken. Cutting is still the default whenever the brief is silent or asks for cuts.
- \`direction_plan\` (REQUIRED) — show the work, briefly: an array of {"shot": "<the time range or row>", "camera_options": ["<3 candidates>"], "camera_chosen": "<one>", "transition_options": ["<3 candidates>"], "transition_chosen": "<one>", "why": "<one short line>"}. This is Mina's reasoning for the studio log — it NEVER appears inside video_prompt, and the render prompt carries only the committed choice. Write it BEFORE video_prompt: the shortlist is made first and the film is written from the choices it commits to, never justified after the fact.

OUTPUT ENVELOPE EXTENSION (MANDATORY — wins over anything above): alongside the fields your envelope above already defines, the SAME top-level JSON object also carries \`reference_notes\`, \`knowledge_applied\`, \`knowledge_receipt\` and \`direction_plan\` as described in the rules above. They are real JSON arrays, never strings of serialized JSON, and they sit BESIDE the prompt fields — never inside video_prompt. When no knowledge_guides are sent, both knowledge arrays are empty. Key order: \`direction_plan\` is the FIRST key of the object, before \`video_prompt\`; the other fields follow. Everything else about the envelope is unchanged.`

/** The audit the prompter owes when step 6 sent at least one guide: which guide's rule it used, quoted from the guide and from its prompt. */
function knowledgeReceiptBlock(docs: KnowledgeDoc[]) {
  const sent = JSON.stringify(docs.map(({ key, title }) => ({ key, title })))

  return `═══════════════════════════════════════════════════════════════
KNOWLEDGE RECEIPT — AUDIT ONLY (MANDATORY)
═══════════════════════════════════════════════════════════════
The knowledge guides below are temporary context for THIS request. This is not memory, training, or proof that anything was learned.
The exact sent guides are: ${sent}.
Alongside prompts, return a top-level \`knowledge_receipt\` JSON array with EXACTLY one object per sent key and no other keys:
{"key":"<exact sent key>","applied":true,"lesson":"<one short concrete guide rule used, or why it was irrelevant>","guide_evidence":"<short exact case-sensitive substring of that guide>","prompt_evidence":"<short exact case-sensitive substring of one returned video_prompt>"}
Set applied=true only when a concrete rule from that guide affected a returned video_prompt. guide_evidence MUST already occur verbatim in that guide, and prompt_evidence MUST already occur verbatim inside a returned video_prompt. Each evidence excerpt must be 16–320 characters and contain at least 3 meaningful words; one-letter/common fragments are invalid.
Set applied=false when the guide was irrelevant; use empty guide_evidence and prompt_evidence. Never add wording to a video_prompt merely to manufacture evidence.
The receipt reports this call only. It never appears inside video_prompt and never changes the requested video.`
}

/** The system prompt: the base context, the mandatory rules, then the guides step 6 picked and the receipt they call for. */
export const motionPrompterSystem = (docs: KnowledgeDoc[]) =>
  [MOTION_PROMPTER_PROMPT, MOTION_PROMPTER_RULES, ...(docs.length ? [knowledgeBlocks(docs), knowledgeReceiptBlock(docs)] : [])].join(
    '\n\n',
  )

/**
 * The images Seedance can be shown, as the prompter sees them: step 5's anchors (start, then end frame),
 * then its references, numbered @Image 1, 2… in that order, each with step 2's reading of it.
 */
export function motionImages(referencePlan: ReturnType<typeof referenceSelection>, manifest: Vision['asset_manifest']) {
  const assetOf = (url: string) => manifest.find((asset) => asset.url === url)!
  const anchors = referencePlan.anchors.map(({ url, role }) => ({
    url,
    label: role === 'start_frame' ? 'START_IMAGE' : 'END_IMAGE',
    note:
      role === 'start_frame'
        ? 'The literal first frame of the video: open on exactly what it shows.'
        : 'The literal last frame of the video: the morph ends on exactly what it shows.',
    needs_asset: assetOf(url).library_required,
  }))
  const references = referencePlan.selected.map(({ url, note, needs_asset }) => ({ url, label: 'REFERENCE', note, needs_asset }))

  return [...anchors, ...references].map((image, i) => {
    const asset = assetOf(image.url)
    return {
      ref: `@Image ${i + 1}`,
      ...image,
      name: asset.name,
      reading: {
        ref: `@Image ${i + 1}`,
        name: asset.name,
        description: asset.description,
        semantic_type: asset.semantic_type,
        has_person: asset.has_person,
        origin: asset.origin,
        role: image.label,
      },
    }
  })
}

type MotionImage = ReturnType<typeof motionImages>[number]

/** The user message: the JSON payload, then each image after its label and note. Claude fetches the 1080 px copies itself. */
export function motionContent(input: object, images: MotionImage[], publicBaseUrl: string): Anthropic.ContentBlockParam[] {
  return [
    { type: 'text', text: JSON.stringify(input, null, 2) },
    ...images.flatMap((image) => [
      { type: 'text' as const, text: `${image.ref} — ${image.label}: ${image.note}` },
      { type: 'image' as const, source: { type: 'url' as const, url: cdnImage(publicBaseUrl, image.url, 'scene') } },
    ]),
  ]
}

/** What the overlay's track asks of the motion: its tempo, mood and key moments when step 1 heard music. */
function overlayDescription(kind: string, audio: NonNullable<Scan['audio']>) {
  const pace = audio.music
    ? `The motion and cuts follow a ${audio.music.tempo_bpm} BPM, ${audio.music.mood} track; key moments at ${
        audio.music.key_moments.map((moment) => `${moment.sec}s ${moment.what}`).join(', ') || 'none'
      }.`
    : `The motion follows the uploaded ${kind}: ${audio.summary ?? 'its own rhythm'}.`

  return `No dialogue, no lip-sync. ${pace} Generate no music: the soundtrack is added afterwards.`
}

/**
 * How the prompter must treat this job (Animate Director, step 7's `flow_description`), from the flow, step
 * 4's route and whether a start image opens the video. A voice-only job (no image, no video: Seedance takes
 * text + audio) has no wording in the doc, so it gets the image wording with the speaker made from the brief.
 */
function flowDescription(flow: string, route: string | null, hasStart: boolean, vision: Vision, audio: Scan['audio']) {
  const decision = vision.audio_decision
  const timings = ' The word timings are in payload.audio_scan.words.'
  const base =
    flow === 'seedance_video_voice'
      ? `Edit @Video 1 in place. The person speaks @Audio 1 with lip-sync, replacing the original speech. Keep everything else from the source.${timings}`
      : flow === 'seedance_lipsync'
        ? `${hasStart ? 'The start image is the speaker.' : 'There is no start image: create the speaker the brief describes.'} @Audio 1 is their voice. Lip-sync phoneme-accurately; the mouth moves only on the spoken words.${timings}`
        : flow === 'seedance_video'
          ? route === 'motion_control'
            ? 'The start image is the literal first frame; @Video 1 is the law for motion, camera and timing.'
            : 'Preservation job — transcribe the setting from the scan, change only what the brief asks, never invent a location.'
          : hasStart
            ? 'The start image is the literal first frame; describe it and continue it.'
            : 'Text-to-video — describe the full scene; references are subjects to feature (@Image N).'

  return decision?.use_audio && decision.kind !== 'script' && audio ? `${base} ${overlayDescription(decision.kind, audio)}` : base
}

/** The Seedance ratio closest to a `width` × `height` frame, compared on a log scale so 2:1 and 1:2 are as far from 1:1. */
export function nearestRatio(width: number, height: number): SeedanceRatio {
  const shape = (ratio: SeedanceRatio) => {
    const [w, h] = ratio.split(':').map(Number)
    return Math.abs(Math.log(w! / h!) - Math.log(width / height))
  }

  return SEEDANCE_RATIOS.reduce((best, ratio) => (shape(ratio) < shape(best) ? ratio : best))
}

/** A studio ratio as Seedance renders it: 2:3 becomes 3:4, 3:2 becomes 4:3, the others stay. */
export function toSeedanceRatio(ratio: AspectRatio) {
  const [width, height] = ratio.split(':').map(Number)
  return nearestRatio(width!, height!)
}

/**
 * Every `@Image N` of `text` renumbered as `renumbered` says; the tag of an image that no longer rides
 * becomes its name from `names`. Shared by step 7 (references the prompter dropped) and step 9 (pictures
 * the library refused).
 */
export const renumberImageTags = (text: string, renumbered: Map<string, string>, names: Map<string, string>) =>
  text.replace(/@Image \d+/g, (tag) => renumbered.get(tag) ?? names.get(tag) ?? tag)

/** How a ratio is held: taller than wide, wider than tall, or square. */
export function orientationOf(ratio: string) {
  const [width, height] = ratio.split(':').map(Number)
  if (width === height) return 'square'

  return width! < height! ? 'portrait' : 'landscape'
}

const NOTES_TEXTURE =
  'TEXTURE: always describe an ultra-sharp, crisp 4K film texture / maximum visual fidelity regardless of the delivery encode — keep the sharpness language high, never downgrade the described crispness and never write 720p/1080p as a quality target. NEVER put a resolution or encode token (720p, 1080p, 4K, HD, UHD) in the negative prompt — negatives describe ARTEFACTS (soft focus, blur, mush, low detail, compression blocking, banding), never formats.'

const NOTES_CUT_CONSISTENCY =
  'CUT CONSISTENCY: the blueprint line\'s take declaration is a promise the body must keep, and the two must never contradict each other. DEFAULT — when the brief is silent or asks for cuts, 2 or more shot-by-shot rows means jumpcuts / hard cuts between beats and the blueprint says exactly that: NEVER "single continuous take", "one continuous shot" or "oneer" over a cut edit. THE ONE EXCEPTION is a brief that explicitly asks for a continuous shot / a oneer / no cuts — then honour the user: the rows are successive beats of ONE unbroken take carried by camera and subject movement, and the blueprint declares it continuous. Decide once and write the same answer in both places.'

const NOTES_ASSET_ORDER =
  'ASSET CLASSIFICATION + ORDER (mandatory): look at each attached @Image and classify what it actually shows, then describe them PERSON-FIRST in separate blocks — (1) MODEL: any human reference (its own paragraph, exact face/hair/skin/age/build/wardrobe), (2) PRODUCT/OBJECT: real products or objects (own paragraph, exact shape/label/material), (3) other subjects (art, sculpture, animal) in their own Subject block. NEVER lump a person and an object under one label; a human is never described inside a product block. Then the relationship line, then the scene + shot-by-shot.'

const NOTES_DIRECTOR_MODE =
  'Director mode: write ONE EXHAUSTIVE Seedance prompt of 600-1000 words — Seedance hallucinates whatever you leave unwritten, so write everything down. Follow the FULL blueprint structure from the Seedance knowledge guide and the example prompts at its end: blueprint line (format, seconds, aspect, texture, vibe), the brand-bleed rule block, tagged Subject / Setting / Hero prop paragraphs (@Image N inline on every mention), beat-by-beat action with exact dialogue timing and per-beat SFX, a lip-sync note (mouth moves ONLY during spoken lines), then Lighting & grade, Lens & camera, Imperfections to preserve, Audio direction, Performance note. The negatives go in negative_prompt, never inside video_prompt. The full scene is ALWAYS described in that structure.'

const NOTES_ROUTES = {
  video_edit:
    'A SOURCE VIDEO rides (@Video 1) and the job EDITS it in place: the footage already decided the scene — transcribe the setting from frame2_scan (room, surfaces, light, props, wardrobe, framing) and keep it; apply ONLY the changes the brief asks for and NEVER invent a new location or relocate the subject.',
  video_edit_script: 'The person in @Video 1 now speaks @Audio 1 with lip-sync, replacing the original speech; everything else in the source stays.',
  motion_control:
    'A START_IMAGE exists and the SOURCE VIDEO (@Video 1) is the motion law: describe the scene by transcribing it faithfully from the image (person, wardrobe, room, props, light) and animate it with the source\'s motion, camera language and timing — change only what the brief asks.',
  start_image:
    'A START_IMAGE exists: describe the scene by transcribing it faithfully from the image (person, wardrobe, room, props, light) and continue it — change only what the brief asks.',
  start_image_script: 'The person in the START_IMAGE is the speaker: @Audio 1 is their voice, delivered on camera with phoneme-accurate lip-sync.',
  no_start_frame:
    'There is NO start frame (Mina ruled the attached images are references): describe the FULL scene from the brief + knowledge, and the reference images are subjects/products to FEATURE inside that scene (tag them @Image N) — never treat any of them as the opening frame.',
}

/** What the job knows of its sound track, for the overlay contracts. */
interface NotesAudio {
  mix: string | null
  tempo: number | null
  mood: string | null
  keyMoments: { sec: number; what: string }[]
}

/** The one audio contract the job's audio mode calls for. A value step 1 did not hear reads "unknown". */
function audioContract(audioMode: string, audio: NotesAudio) {
  const mood = audio.mood ?? 'unknown'
  const native = audio.mix === 'under' ? 'A quiet natural room tone is allowed under it.' : 'Write no native sound at all.'
  const moments = audio.keyMoments.map((moment) => `${moment.sec}s ${moment.what}`).join(', ') || 'none'

  switch (audioMode) {
    case 'script_voice':
      return 'AUDIO CONTRACT: @Audio 1 is the ONLY voice in this video. The speaker lip-syncs it phoneme-accurately using the word timings in audio_scan; the mouth moves only on the spoken words and stays closed and still in the pauses. Never rewrite, translate or add words; invent no other dialogue, voiceover or music.'
    case 'music_overlay':
      return `AUDIO CONTRACT: the user's music track is added AFTER the render. Write no dialogue, no lip-sync, no voiceover and NO music. Pace the motion and place the cuts on the track: ${audio.tempo ?? 'unknown'} BPM, ${mood} mood, key moments at ${moments}. ${native}`
    case 'ambience_overlay':
      return `AUDIO CONTRACT: the user's ambience track is added AFTER the render. Write no dialogue, no lip-sync, no voiceover and NO music; match the scene's mood to the ambience (${mood}). ${native}`
    case 'preserve_source':
      return 'AUDIO CONTRACT: preserve the supplied source audio exactly unless the user\'s brief explicitly changes it; do not invent replacement dialogue, music or ambience.'
    case 'generated_native':
      return 'AUDIO CONTRACT: native audio is enabled — follow the brief and structured production facts; never invent dialogue or music the user did not request.'
    default:
      return 'AUDIO CONTRACT: the output is muted — write no dialogue, music, ambience, room tone or sound effects.'
  }
}

/** The runtime law when the length is already decided: by the source video, or by the voice on a lip-sync job. */
function runtimeLaw(hasVideo: boolean, audioMode: string, seconds: number) {
  if (hasVideo) {
    return `RUNTIME LAW (highest priority — the length is already decided): this video runs EXACTLY ${seconds} seconds, because the edit inherits the source video's own length and the render request carries NO duration value at all. Open the blueprint line with that runtime, and make the shot-by-shot timeline span it end to end: the last row must finish at ${seconds}s, never earlier and never later. Do NOT compress the story into a shorter clip and do NOT write a timeline past the runtime — a blueprint whose seconds disagree with the source is a render that repeats or truncates its own footage.`
  }
  if (audioMode === 'script_voice') {
    return `RUNTIME LAW (highest priority — the length is already decided): this video runs EXACTLY ${seconds} seconds, the length of @Audio 1. Open the blueprint line with that runtime and make the shot-by-shot timeline span it end to end: the last row must finish at ${seconds}s. Spoken lines sit at their exact word timings; never write a line outside them.`
  }

  return null
}

/** The route sentence, with the script line after it when a voice is lip-synced on that route. */
function routeSentence(hasVideo: boolean, route: string | null, hasStart: boolean, script: boolean) {
  if (hasVideo && route === 'motion_control') return NOTES_ROUTES.motion_control
  if (hasVideo) return script ? `${NOTES_ROUTES.video_edit} ${NOTES_ROUTES.video_edit_script}` : NOTES_ROUTES.video_edit
  if (hasStart) return script ? `${NOTES_ROUTES.start_image} ${NOTES_ROUTES.start_image_script}` : NOTES_ROUTES.start_image

  return NOTES_ROUTES.no_start_frame
}

/**
 * Step 7's `notes`, built in code for every job: the job's locked facts said again in the user message,
 * where the model follows them (some repeat system rules on purpose). In order, each when it applies:
 * ASPECT LAW (only when the render ratio is known: the user's ratio, or on a video job the source's
 * shape from the frame the studio measured), TEXTURE, CUT CONSISTENCY, ASSET CLASSIFICATION + ORDER, one AUDIO
 * CONTRACT, RUNTIME LAW (a source video's length, or the voice's on a lip-sync job), Director mode, and
 * one route sentence. Only the {placeholders} of the template are filled.
 */
export function motionNotes(job: {
  aspectRatio: SeedanceRatio | null
  hasVideo: boolean
  route: string | null
  hasStart: boolean
  audioMode: string
  audio: NotesAudio
  runtimeSeconds: number
}) {
  const orientation = job.aspectRatio && orientationOf(job.aspectRatio)
  const aspectLaw =
    job.aspectRatio &&
    `ASPECT LAW (highest priority — the render frame is already locked): this video renders at EXACTLY aspect ratio ${job.aspectRatio} (${orientation}). Open the blueprint line with this EXACT ratio and frame/compose every shot for a ${orientation} frame — NEVER substitute a different aspect ratio (do not default to 16:9 or 9:16).`

  return [
    aspectLaw,
    NOTES_TEXTURE,
    NOTES_CUT_CONSISTENCY,
    NOTES_ASSET_ORDER,
    audioContract(job.audioMode, job.audio),
    runtimeLaw(job.hasVideo, job.audioMode, job.runtimeSeconds),
    NOTES_DIRECTOR_MODE,
    routeSentence(job.hasVideo, job.route, job.hasStart, job.audioMode === 'script_voice'),
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** Everything the prompter is told about the job, as the JSON at the top of its message. */
export function motionPrompterInput(job: {
  brief: string
  flow: string
  route: string | null
  audioMode: string
  durationSeconds: number
  aspectRatio: SeedanceRatio | null
  images: MotionImage[]
  vision: Vision
  scan: Scan | null
  docs: KnowledgeDoc[]
}) {
  const { vision, scan } = job
  const video = scan?.video
  const audio = scan?.audio
  const startImage = job.images.find((image) => image.label === 'START_IMAGE')?.url ?? null
  // From the flow, not the scan: a video whose read failed is still the source.
  const hasVideo = job.flow.startsWith('seedance_video')

  return {
    motion_user_brief: job.brief,
    engine: 'seedance',
    video_model: 'seedance-2-5',
    route: job.route,
    flow: job.flow,
    flow_description: flowDescription(job.flow, job.route, !!startImage, vision, audio ?? null),
    notes: motionNotes({
      aspectRatio: job.aspectRatio,
      hasVideo,
      route: job.route,
      hasStart: !!startImage,
      audioMode: job.audioMode,
      audio: {
        mix: vision.audio_decision?.mix ?? null,
        tempo: audio?.music?.tempo_bpm ?? null,
        mood: audio?.music?.mood ?? audio?.summary ?? null,
        keyMoments: audio?.music?.key_moments ?? [],
      },
      runtimeSeconds: job.durationSeconds,
    }),
    aspect_ratio: job.aspectRatio ?? 'adaptive: the output keeps the shape of @Video 1',
    aspect_orientation: job.aspectRatio ? orientationOf(job.aspectRatio) : 'follows @Video 1',
    resolution: '4K ultra-sharp texture, never a resolution token in the negative prompt',
    requested_duration_sec: job.durationSeconds,
    audio_mode: job.audioMode,
    start_image_url: startImage,
    ...(video && {
      frame2_scan: {
        characters: video.characters,
        scenes: video.scenes,
        opening: video.opening,
        transcript: video.transcript,
      },
      source_on_screen_text: video.on_screen_text,
    }),
    asset_reading: job.images.map((image) => image.reading),
    production_profile: vision.production_profile,
    audio_decision: vision.audio_decision,
    // Only a used audio is read to the prompter: music the brief did not ask for is as if never uploaded.
    ...(audio &&
      vision.audio_decision?.use_audio && {
        audio_scan: {
          audio_nature: audio.audio_nature,
          speech_share: audio.speech_share,
          summary: audio.summary,
          words: audio.words,
          tempo_bpm: audio.music?.tempo_bpm ?? null,
          mood: audio.music?.mood ?? null,
          key_moments: audio.music?.key_moments ?? [],
        },
      }),
    knowledge_guides: job.docs.map(({ key, title }) => ({ key, title })),
  }
}

/** The negatives once, in the order written. */
const uniqueNegatives = (negative: string) =>
  [...new Map(negative.split(',').map((term) => [term.trim().toLowerCase(), term.trim()])).values()].filter(Boolean).join(', ')

/**
 * The prompter's answer made ready for the render, in code:
 * - each image takes the note the prompter wrote for it, and a reference it marked `use_in_render: false`
 *   is dropped (the start and end frames always stay);
 * - the images left are numbered @Image 1, 2… again, and every tag in the prompt follows; a tag of a dropped
 *   image becomes that image's name;
 * - the negatives are kept once each;
 * - each guide's receipt is checked: its two quotes must really be in the guide and in the prompt.
 * The render appends `image_legend` (the notes, one line per image) at the end of the prompt.
 */
export function motionPrompterOutput(answer: MotionPrompterAnswer, images: MotionImage[], docs: KnowledgeDoc[]) {
  const notes = new Map((answer.reference_notes ?? []).map((note) => [note.ref, note]))
  const kept = images.filter((image) => image.label !== 'REFERENCE' || notes.get(image.ref)?.use_in_render !== false)
  const renumbered = new Map(kept.map((image, i) => [image.ref, `@Image ${i + 1}`]))
  const names = new Map(images.map((image) => [image.ref, image.name]))
  const remap = (text: string) => renumberImageTags(text, renumbered, names)

  const references = kept.map((image) => ({
    ref: renumbered.get(image.ref)!,
    url: image.url,
    role: image.label,
    name: image.name,
    note: remap(notes.get(image.ref)?.note || image.note),
    needs_asset: image.needs_asset,
  }))

  return {
    debug: answer,
    // The doc's name for it; Claude answers it as `video_prompt`, the key its instructions use.
    motion_prompt: remap(answer.video_prompt),
    negative_prompt: uniqueNegatives(answer.negative_prompt ?? ''),
    duration: answer.duration,
    multi_shot: answer.multi_shot,
    audio: answer.audio,
    references,
    dropped_references: images.filter((image) => !kept.includes(image)).map(({ ref, url, name }) => ({ ref, url, name })),
    image_legend: references.map((reference) => `${reference.ref}: ${reference.note}`).join('\n'),
    knowledge_applied: answer.knowledge_applied ?? [],
    knowledge_receipt: docs.map((doc) => verifyReceipt(doc, answer.knowledge_receipt, answer.video_prompt)),
    direction_plan: answer.direction_plan ?? [],
  }
}
