import type { CropRequest, FingertipsMmaVars, FingertipsTool } from '../../types/fingertips.types.js'
import { FINGERTIPS_EXPAND_QUALITY, FINGERTIPS_IMAGE_WIDTH } from '../constants.js'
import { plainImage } from '../mmaStep1/mmaCreateAssetsLib.js'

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

//This method builds Edit Crop's Direct Edit request (BytePlus VOD's EditParam): the whole video, cut to the box. The box comes as fractions
//of the video and VOD crops in pixels, so it is scaled by the size VOD read of the video. The output is the box's size, kept even (H.264 needs it),
//at the video's own frame rate, saved in `spaceName`.
export function cropEditParam(
  vid: string,
  source: { Width: number; Height: number; Duration: number; Fps?: number },
  box: Omit<CropRequest, 'videoUrl'>,
  spaceName: string,
) {
  const even = (pixels: number) => Math.floor(pixels / 2) * 2
  const width = even(box.width * source.Width)
  const height = even(box.height * source.Height)

  return {
    Canvas: { Width: width, Height: height },
    Output: { Fps: source.Fps || 30 },
    Track: [
      [
        {
          Type: 'video',
          Source: `vid://${vid}`,
          TargetTime: [0, Math.round(source.Duration * 1000)],
          Extra: [{ Type: 'crop', PosX: Math.round(box.x * source.Width), PosY: Math.round(box.y * source.Height), Width: width, Height: height }],
        },
      ],
    ],
    Upload: { SpaceName: spaceName },
  }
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
