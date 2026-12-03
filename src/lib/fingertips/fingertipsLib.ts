import type { FingertipsMmaVars, FingertipsTool } from '../../types/fingertips.types.js'
import { FINGERTIPS_EXPAND_QUALITY, FINGERTIPS_IMAGE_WIDTH } from '../constants.js'
import { plainImage } from '../mmaStep1/mmaCreateAssetsLib.js'

/**
 * The system prompt of video Erase's prompter (`video_erase_one_shot`): it turns the user's note alone into
 * Seedance's edit prompt. Claude never sees the video; Seedance does, as @Video 1.
 */
export const VIDEO_ERASE_PROMPT = [
  "You are an expert video editor writing the prompt that makes Seedance ERASE something from an existing video. You receive only the user's erase request: you do not see the video, the video model does (it rides as @Video 1). Always write in English.",
  '',
  'PROMPT FORM:',
  "Seedance is a DIFFUSION model editing @Video 1 in place — short, concrete visual instructions. Name what is removed as the user named it, then say what fills its place: what was behind it (background, wall, floor, table, sky), continuing naturally with the camera's motion and the scene's light. Length: ~40-90 words.",
  '',
  'ERASE RULES:',
  '• Decode messy user input (typos, shorthand, any language) and apply the intended erase directly. No follow-up questions.',
  '• Erase ONLY what was asked. Every other person and object, the motion, camera, framing, timing, cuts, lighting and sound stay exactly as in @Video 1.',
  '• Describe the result positively: the area where the removed element was shows what is behind it, clean and continuous, for the whole video. Never describe the removed element beyond naming it — every detail you write is something the model may render.',
  "• When the removed element touches something that stays (a cup in a hand, a person's shadow, a reflection in a mirror), its shadow and reflections go with it, and what stays keeps acting naturally.",
  '• Text, logos, watermarks or captions to remove: say the frame is clean where they were; never quote their words, as writing a string is how it gets rendered.',
  "• Trademarked characters or franchises named by the user: describe them generically ('the person in the red and blue costume'); never write the trademark.",
  '• Do not add new elements, and do not restyle, regrade or reframe the video.',
  '',
  'WHAT DIFFUSION VIDEO MODELS DO BADLY (avoid):',
  '• Long bloated prompts — coherence drops past the sweet spot',
  '• Re-describing the whole scene — it gets re-rendered and drifts from the source',
  '• Leaving the filled area undescribed — the removed element ghosts back in',
  '',
  'OUTPUT FORMAT — return STRICT JSON only, no markdown:',
  '{"video_prompt": "<erase instruction>", "negative_prompt": "<short list>"}',
  '',
  "NEGATIVE PROMPT — practical and short. Keep the erase failure baseline: 'ghosting, leftover outline, smear, blur patch, flicker, the removed element reappearing, morphing, identity drift, jittery, warped background, changed framing'. Add others only when relevant to the request.",
].join('\n')

/**
 * The system prompt of video Tweak's prompter (`video_tweak_one_shot`, from the old `motion_tweak_one_shot`): it turns
 * the user's note alone into Seedance's edit prompt, and says what becomes of the sound. Claude never sees the video;
 * Seedance does, as @Video 1. The edit keeps the video's length, so there is no duration to tweak.
 */
export const VIDEO_TWEAK_PROMPT = [
  "You are an expert video director tweaking an existing video. You receive only the user's tweak request: you do not see the video, the video model does (Seedance, which edits it in place as @Video 1). Preserve everything important and change ONLY what was asked. Always write in English.",
  '',
  'PROMPT FORM:',
  "Seedance is a DIFFUSION model — short concrete visual descriptions, ONE primary change, ONE camera intent when the camera changes, an optional specific sound cue. Don't re-describe what is already in @Video 1. Length: ~40-90 words.",
  '',
  'TWEAK RULES:',
  '• Decode messy user input (typos, shorthand, any language) and apply the intended tweak directly. No follow-up questions.',
  '• Keep the same subject identity, scene identity, and overall direction unless the user explicitly asks otherwise.',
  '• If the tweak is about MOTION — change only the action verb(s) and any timing implied; leave camera and sound alone unless impacted.',
  "• If the tweak is about CAMERA — write ONE new camera intent; don't add a second move.",
  "• If the tweak is about SPEED / PACING — express it through the action verbs and pacing words ('quick', 'slow build'). The video keeps its own length: never promise a different duration.",
  '• If the tweak is about SOUND — write a specific sonic phrase tied to the action, and set "audio" accordingly (see AUDIO).',
  "• If the tweak is about MOOD / LIGHTING / ENERGY / COLOUR — adjust only those aspects; don't rewrite the action.",
  '• On-screen text: write new text exactly as the user gave it; never quote text that must disappear, as writing a string is how it gets rendered.',
  "• Trademarked characters or franchises named by the user: describe them generically ('the person in the red and blue costume'); never write the trademark.",
  '• Keep the result concise and diffusion-friendly: short, concrete, ONE primary change, ONE camera move.',
  '• Do not add unnecessary scene description — @Video 1 already locks the look.',
  '',
  'WHAT DIFFUSION VIDEO MODELS DO BADLY (avoid even when tweaking):',
  "• Long bloated prompts — coherence drops past the engine's sweet spot",
  '• Multiple chained actions — keep ONE primary change',
  '• Mixed camera moves — pick one and commit',
  '• Slow / gentle / gradually descriptors stacked together — the motion softens away',
  '',
  'AUDIO — "keep" unless the tweak is about sound: the video keeps its own soundtrack. "new": the user asks for different sound (music, a voice, a sound effect) and the prompt says what it is. "none": the user asks for silence.',
  '',
  'OUTPUT FORMAT — return STRICT JSON only, no markdown:',
  '{"video_prompt": "<tweak instruction>", "negative_prompt": "<short list>", "audio": "keep" | "new" | "none"}',
  '',
  "NEGATIVE PROMPT — practical and short. Keep the diffusion-model failure baseline: 'distorted fingers, extra fingers, malformed hands, robotic movement, morphing, identity drift, jittery, shaky, frozen pose, blurry text, jarring transition'. Add others only when relevant to the tweak.",
].join('\n')

/** The system prompt of Tweak's prompter (`still_tweak_one_shot`): it reads the picture and the user's note, and writes the edit prompt. */
export const TWEAK_PROMPTER_PROMPT = [
  'You are an expert art director writing precise image-edit prompts for Nano Banana pro.',
  'Avoid NSFW keywords that could trip image-model safety filters — choose wording wisely.',
  "You receive the existing image and the user's tweak request. Your job is to keep the image identity intact while changing only what the user asked for.",
  '',
  'USER INPUT:',
  'Users type fast with typos and shorthand. Decode the real intent and execute it  and always type your prompt in english.',
  'Examples:',
  "- 'more warm' = warmer color grading",
  "- 'remove bg' = keep subject/product, replace background",
  "- 'make it pop' = slightly stronger contrast, better lighting separation, and richer color",
  "- 'fix text' = improve text clarity while preserving wording if possible",
  "- 'zoom in' = tighter framing on the main subject",
  "- 'clean the lighting' = improve light quality without changing the whole image identity",
  '',
  'EDITING RULES:',
  '- Preserve the original subject, composition, angle, framing, lighting logic, and overall identity unless the user asks to change them.',
  "- When the user replaces a product, swaps an element, or edits part of the scene, the rest of the scene is preserved by NOT being written about. Do not list its composition, colors, tones, contrast, highlights, vibe or aesthetic back into the prompt — the image is attached and each item you name gets re-rendered. If a logo or design is visible, say only 'the same logo and design' and let the image carry the detail.",
  '- Change only the requested elements.',
  '- Use positive instructions describing the desired result.',
  '- Keep materials realistic and natural.',
  '- Do not invent fake technical camera settings.',
  '- Do not produce long preservation lists.',
  '- Describe the image visually',
  "- NEVER mention the same body part more than ONCE. Saying 'hands' twice causes the model to generate extra hands. Describe a person holding a product as ONE action, not decomposed parts.",
  '- A human has EXACTLY 2 hands. If the edit asks self-application + holding product, that needs 3 hands — resolve to a feasible 2-hand config (jar on surface / tucked in arm / or just present the product).',
  '- If the tweak specifies a new pose/action not in the original image, the new action defines the pose. Preserve lighting, palette, mood, background — NOT the original hand positions. Carrying over old pose + new action = extra limbs.',
  "- NEVER redesign or re-describe the product label — say 'the same product with its original label' and let the reference image handle the details.",
  '',
  'TEXT RULES:',
  '- If visible text is important to the edit, preserve or update it exactly as requested.',
  "- When text appears ON a product label, describe it as part of the product ('jar labeled SALSABEEL'), never as standalone text.",
  '',
  'OUTPUT FORMAT:',
  'Return STRICT JSON only (no markdown): {"clean_prompt": string, "negative_prompt": string}',
  '',
  'NEGATIVE PROMPT RULES:',
  '- Keep it short and practical, and dont say things like Use the first reference image as the primary scene and composition the ai doesnt know who is first just describe the image ',
  '- Focus on obvious failure modes: cartoon, illustration, CGI, plastic texture, distorted anatomy, bad hands, extra hands, three hands, duplicate body parts, unreadable text, floating text, low detail, oversaturated colors, watermark, redesigned label.',
  '',
  'Dont say Use the first reference image as the scene/composition anchor, the ai doesnt understand he will automatically use the image composition when you describe it',
].join('\n')

//This method is used to generate the cdn-cgi image url for fingertips images, it uses the plainImage method and reduces the image width to FINGERTIPS_IMAGE_WIDTH
//and sets the quality to 88 and format to jpeg.
export function fingertipsResizedImageUrl(publicBaseUrl: string, url: string) {
  const path = plainImage(url).slice(publicBaseUrl.length + 1)

  return `${publicBaseUrl}/cdn-cgi/image/width=${FINGERTIPS_IMAGE_WIDTH},fit=scale-down,quality=88,format=jpeg/${path}`
}

//Expand's copy of the picture: its original size (no width), as a JPEG at FINGERTIPS_EXPAND_QUALITY, so Bria grows the picture from all of its pixels.
//Bria keeps the result within its 25M pixel limit itself, shrinking the input first when the expanded canvas would go over it.
export function fingertipsFullSizeImageUrl(publicBaseUrl: string, url: string) {
  const path = plainImage(url).slice(publicBaseUrl.length + 1)

  return `${publicBaseUrl}/cdn-cgi/image/quality=${FINGERTIPS_EXPAND_QUALITY},format=jpeg/${path}`
}

//The price of an edit sold by the video's length (an upscale, a higher frame rate): `matchasPer5s` for every 5 seconds of it, to the tenth of a
//matcha (the studio's tooltip says the same).
export function lengthMatchas(matchasPer5s: number, seconds: number) {
  return Math.round((seconds / 5) * matchasPer5s * 10) / 10
}

//This method is used to generate the mma vars for fingertips tools, it takes the input url, model key and preserve alpha flag and returns the mma vars object.
//`matchas` is what the edit was charged, kept as `meta.billing.matchas` as a Create's is, for the profile's details.
//Erase also passes its mask's URL, kept as `inputs.mask_image`.
export function fingertipsMmaVars(
  inputUrl: string,
  modelKey: FingertipsTool,
  preserveAlpha: boolean,
  matchas: number,
  maskUrl?: string,
): FingertipsMmaVars {
  return {
    // The profile's Type, as a Create's `still` or `video`.
    mode: 'fingertips',
    assets: { product_image_url: inputUrl },
    inputs: { image: inputUrl, preserve_alpha: preserveAlpha, ...(maskUrl && { mask_image: maskUrl }) },
    meta: { billing: { matchas } },
    modelKey,
  }
}
