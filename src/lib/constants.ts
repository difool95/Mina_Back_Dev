import type { FingertipsTool } from '../types/fingertips.types.js'
import type { AnimateLane, AnimateResolution, StillLane } from '../types/mma/mma.types.js'

/**
 * What an Animate costs, by lane and resolution: matchas per second of video, and
 * the discount (a fraction off) on the durations that have one.
 */
export const ANIMATE_LANE_PRICES: Record<
  AnimateLane,
  Record<AnimateResolution, { perSecond: number; discounts: Record<number, number> }>
> = {
  director: {
    '480p': { perSecond: 0.5, discounts: { 10: 0.1, 30: 0.2 } },
    '720p': { perSecond: 1, discounts: { 10: 0.1, 30: 0.2 } },
    '1080p': { perSecond: 2, discounts: { 10: 0.1, 30: 0.1 } },
  },
}

/** The durations an Animate can ask for, in seconds. */
export const ANIMATE_DURATION_RANGE = { min: 4, max: 30 }

/** What one Create (still image) generation costs, in matchas, on each lane. */
export const STILL_GENERATION_COSTS: Record<StillLane, number> = { niche: 1, creative: 1, creative_plus: 2 }

/**
 * The largest file the studio uploads. Pictures stop at 48 MB in the studio;
 * this is for an Animate video the browser could only copy, not compress.
 */
export const UPLOAD_MAX_SIZE = '200mb'

/**
 * The picture types the studio uploads, and the extension each is stored
 * under. The studio converts everything else (HEIC, AVIF, GIF…) before sending.
 */
const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

/** Every type the studio uploads: the pictures, plus Animate's videos and sounds, which it converts to MP4 and WAV first. */
export const UPLOAD_EXTENSIONS: Record<string, string> = {
  ...IMAGE_EXTENSIONS,
  'video/mp4': 'mp4',
  'audio/wav': 'wav',
  'audio/mpeg': 'mp3',
}

//THIS IS THE AGENT OF THE CREATE ASSET DIRECTOR, WHICH IS THE AGENT THAT WILL BE USED TO GENERATE MMA STEP 1 OF CREATE MODE. 
// IT IS A MEDIUM EFFORT AGENT THAT USES THE CLAUDE-SONNET-5 MODEL.
export const CREATE_ASSET_DIRECTOR = {
  key: 'create_asset_director',
  model: 'claude-sonnet-5',
  maxTokens: 8000,
  effort: 'medium',
} as const

//THIS IS THE AGENT OF THE STILL PROMPTER, WHICH WRITES THE CLEAN PROMPT OF MMA STEP 3 OF CREATE MODE FROM THE BRIEF,
// THE ASSET PLAN OF STEP 1 AND THE KNOWLEDGE GUIDES OF STEP 2. IT IS A HIGH EFFORT AGENT THAT USES THE CLAUDE-OPUS-5-5 MODEL.
export const STILL_PROMPTER = {
  key: 'still_create_prompter',
  model: 'claude-opus-5-5',
  maxTokens: 8000,
  effort: 'high',
} as const

/**
 * Animate's step 1 (`reference_scan`): Gemini reads the first video and the first audio,
 * each on its own call. The video is sampled at 5 frames a second in high resolution,
 * and is tried up to 3 times, 180 s each; the audio read is tried once.
 */
export const ANIMATE_READER = {
  model: 'gemini-3.7-flash',
  videoFps: 5,
  videoAttempts: 3,
  timeoutMs: 180_000,
} as const

/** ElevenLabs Scribe, which writes the exact words of Animate's audio with a timing for each one. */
export const SCRIBE = { model: 'scribe_v2' } as const

/**
 * Animate's step 2 (`mina_animate_vision`): Claude reads the brief, every image and step 1's reads once,
 * without thinking.
 * The brief is cut at `briefMaxChars`, the audio's transcript at `transcriptExcerptChars`, and the
 * camera evidence of the video stops after `cameraEvidenceScenes` scenes.
 */
export const ANIMATE_VISION = {
  key: 'animate_vision',
  model: 'claude-sonnet-5',
  effort: 'low',
  // The old call's limit: one run with 5 frames already answered in about 3,000 tokens.
  maxTokens: 12000,
  briefMaxChars: 8000,
  transcriptExcerptChars: 400,
  cameraEvidenceScenes: 12,
} as const

/**
 * How far a start image's shape may be from the render's before it is demoted to a reference (aspect
 * safety): 15%, so 3:4 against 2:3 passes, while 1:1 against 3:4 or 2:3 against 9:16 does not.
 */
export const ASPECT_SAFETY_TOLERANCE = 1.15

/**
 * Animate's step 9: the Seedance 2.5 render. Seedance expires a task not done within `taskExpiresSeconds`
 * (1 hour, the shortest it accepts for video), so a render Mina stopped waiting for is never delivered and
 * billed after its refund; its task is checked every `pollEveryMs` up to `maxPolls` times, a little longer
 * than that. The asset library is waited for at most `libraryGateMs` before it; the prompt sent must stay
 * under `promptMaxChars`.
 */
export const SEEDANCE = {
  model: 'dreamina-seedance-2-5-260628',
  taskExpiresSeconds: 3600,
  pollEveryMs: 10_000,
  maxPolls: 370,
  libraryGateMs: 90_000,
  promptMaxChars: 14_000,
} as const

/** The ratios Seedance 2.5 renders: the studio's 2:3 and 3:2 are not among them. */
export const SEEDANCE_RATIOS = ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'] as const

/** What Seedance 2.5 takes in one render: 50 reference materials in all, at most 30 of them images. */
export const SEEDANCE_REFERENCE_LIMITS = { materials: 50, images: 30 } as const

/**
 * Animate's step 3 (`asset_library_registration`): pictures are sent to the Ark asset library at most
 * `imageSize` px on their long side, and each new asset is checked until Ark has processed it.
 * Every asset goes in one of Mina's two fixed groups, by type: pictures (portraits included) in one,
 * videos in the other. A voice script goes with the videos: the old system had no audio group.
 */
export const ARK_ASSETS = {
  imageSize: 2160,
  poll: { everyMs: 2000, maxChecks: 150 },
  groups: { Image: 'group-20260731155303-svjlx', Video: 'group-20260731155115-stc8w', Audio: 'group-20260731155115-stc8w' },
} as const

/** How often, and how many times, an upload to the Gemini Files API is checked until Gemini has processed it. */
export const GEMINI_FILE_POLL = { everyMs: 2000, maxChecks: 90 } as const

//THIS IS THE AGENT OF THE MOTION PROMPTER, WHICH WRITES THE SEEDANCE PROMPT OF MMA STEP 7 OF ANIMATE MODE FROM THE BRIEF,
// THE IMAGES, THE USED AUDIO AND THE GUIDES OF STEP 6. IT IS A MEDIUM EFFORT AGENT THAT USES THE CLAUDE-OPUS-5-5 MODEL.
export const MOTION_PROMPTER = {
  key: 'motion_animate_prompter',
  model: 'claude-opus-5-5',
  // Its thinking counts too, and a long answer with many images ran past 12000. Kept under ~21000, past which the
  // SDK refuses a request that is not streamed.
  maxTokens: 20000,
  effort: 'medium',
} as const

/** MMA step 4 on the Niche lane: NanoBanana Pro, rendering in 4K. */
export const NANOBANANA = {
  model: 'gemini-3-pro-image-preview',
  resolution: '4K',
  /** Its name in `mg_mma_vars.meta.still_engine`. */
  stillEngine: 'gemini_3_pro_image_preview',
} as const

/** MMA step 4 on the Creative lane: GPT Image, at about 2K. */
export const GPT_IMAGE = {
  model: 'gpt-image-2.5-flare',
  quality: 'max',
  background: 'auto',
  moderation: 'low',
  /** Its "2K": as many pixels as 1536×1536, so the long side of a 9:16 picture is 2048. */
  pixelBudget: 1536 * 1536,
  resolution: '2K',
  /** Its name in `mg_mma_vars.meta.still_engine`. */
  stillEngine: 'gpt_image_2.5_flare',
} as const

/** MMA step 4 on the Creative+ lane: GPT Image Sunburst, at about 4K. */
export const GPT_IMAGE_PLUS = {
  ...GPT_IMAGE,
  model: 'gpt-image-2.5-sunburst',
  /**
   * Its 4K: as many pixels as UHD 3840×2160, so a 9:16 picture is 2160×3840.
   * OpenAI refuses any edge over 3840, which this keeps every ratio under
   * (1:1 → 2880×2880, 3:4 → 2480×3312, 2:3 → 2336×3504).
   */
  pixelBudget: 3840 * 2160,
  resolution: '4K',
  stillEngine: 'gpt_image_25_sunburst',
} as const

/** The image engine each Create lane renders with in step 4. */
export const STILL_RENDERERS = { niche: NANOBANANA, creative: GPT_IMAGE, creative_plus: GPT_IMAGE_PLUS } as const

/** The `version` every `mg_mma_vars` carries. */
export const MMA_VARS_VERSION = '2025-12-23'

/** Writes a generation's search text (mg_meta.seo) from step 3's prompt. */
export const SEO_WRITER = { model: 'gpt-4o-mini' } as const

/** Reads a brand memory's picture into its name, description, tags and category. */
export const BRAND_MEMORY_SCANNER = { model: 'gpt-4o-mini' } as const

/** The most brand memories one user can keep. */
export const BRAND_MEMORY_MAX = 1000

/** The most pictures one brand memory holds. */
export const BRAND_MEMORY_MAX_IMAGES = 5

/** How long a brand memory can go unused (its `last_used_at`) before the daily sweep deletes it. */
export const BRAND_MEMORY_EXPIRY_DAYS = 90

/** How long a brand memory can go unused (its `last_used_at`) before the daily sweep sets its `use_count` back to 0. */
export const BRAND_MEMORY_USE_COUNT_RESET_DAYS = 7

/**
 * The `semantic_type`s an upload is saved as a brand memory for: the four brand memory categories
 * (logo, illustration, model, product). Create's step 1 says `other_design`, Animate's step 2 `design`.
 */
export const BRAND_MEMORY_SEMANTIC_TYPES = ['logo', 'other_design', 'design', 'person', 'product']

/** The hour of the day, in TIME_ZONE, the brand memory sweep runs at. */
export const BRAND_MEMORY_EXPIRY_HOUR = 9

/** The `mg_status` and `mg_mma_status` of a generation the user deleted; the archive no longer lists it. */
export const DELETED_STATUS = 'deleted'

/** How long a deleted generation (its `deleted_since`) can still be restored before the daily purge removes its rows. */
export const GENERATION_PURGE_DAYS = 30

/** The hour of the day, in TIME_ZONE, the deleted generations purge runs at. */
export const GENERATION_PURGE_HOUR = 10

/**
 * How long an asset registered for a render (`byteplus_assets.ephemeral`) can go unused before the
 * daily sweep deletes it from the Ark asset library and from the cache. Long, so pictures used again
 * skip registration: at a few generations a day this stays far under Ark's 1 million assets.
 */
export const ARK_ASSET_EXPIRY_DAYS = 30

/** The hour of the day, in TIME_ZONE, the Ark asset sweep runs at. */
export const ARK_ASSET_SWEEP_HOUR = 11

// Prices in USD per million tokens.Checked on 2026-10-16 against each provider's pricing page.
/** Claude: cache writes are the 5-minute kind (1.25× input), cache reads 0.1× input. */
export const CLAUDE_PRICES: Record<string, { input: number; output: number; cacheWrite: number; cacheRead: number }> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  'claude-sonnet-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.2 },
}

export const OPENAI_CHAT_PRICES: Record<string, { input: number; cachedInput: number; output: number }> = {
  'gpt-4o-mini': { input: 0.15, cachedInput: 0.075, output: 0.6 },
}

/** GPT Image never outputs text, so only its image output is billed. */
export const GPT_IMAGE_PRICES: Record<string, { textInput: number; imageInput: number; imageOutput: number }> = {
  'gpt-image-2.5-flare': { textInput: 5, imageInput: 8, imageOutput: 30 },
  // Not checked yet: flare's prices until sunburst's are known.
  'gpt-image-2.5-sunburst': { textInput: 5, imageInput: 8, imageOutput: 30 },
}

/** NanoBanana Pro: a 4K picture is 2,000 output tokens, so $0.24 of image output. Thinking bills as text output. */
export const GEMINI_IMAGE_PRICES: Record<string, { input: number; textOutput: number; imageOutput: number }> = {
  'gemini-3-pro-image-preview': { input: 2, textOutput: 12, imageOutput: 120 },
}

/**
 * Gemini's text answers (Animate's video and audio reads). Thinking bills as output. Checked on 2026-11-26:
 * these are 3.7 Flash's introductory rates, which double on 2027-01-01 to 1.50 in / 7.50 out.
 * No separate audio or video input rate was found, so both are billed as input.
 */
export const GEMINI_TEXT_PRICES: Record<string, { input: number; output: number }> = {
  'gemini-3.7-flash': { input: 0.75, output: 3.75 },
}

/**
 * Seedance's renders, by resolution, without and with a video among the inputs. Checked on 2026-11-28 on
 * BytePlus's pricing page (online inference). Only a video that renders is billed.
 */
export const SEEDANCE_PRICES: Record<string, Record<AnimateResolution, { withoutVideo: number; withVideo: number }>> = {
  'dreamina-seedance-2-5-260628': {
    // Not on the pricing page checked: counted at 720p's rate until it is.
    '480p': { withoutVideo: 10.7, withVideo: 6.4 },
    '720p': { withoutVideo: 10.7, withVideo: 6.4 },
    '1080p': { withoutVideo: 11.7, withVideo: 7.0 },
  },
}

/** ElevenLabs Scribe, in USD per hour of audio (batch transcription). Checked on 2026-11-26. */
export const SCRIBE_PRICES: Record<string, { perHour: number }> = {
  scribe_v2: { perHour: 0.22 },
}


/** What `mg_cost_data` is computed with, besides the per-token prices. */
export const MMA_COSTS = {
  schemaVersion: 'mma-cost-v3-2026-07-24',
  //This is the fixed monthly cost of all MINA External third parties, in USD, we change this value manually.
  fixedMonthlyTotalUsd: 2350,
  // The default number of generations per month, used until the cost-rates job has read last month's count, or when it fails.
  defaultGenerationsPerMonth: 1000,
  // The default exchange rate, used until the exchange-rate job has read today's rate, or when it fails.
  defaultUsdPerGbp: 1.27,
} as const

//This is the hour in dubai where the exchange rate job runs, it is set to 20:00 Dubai time, which is 16:00 UTC.
export const EXCHANGE_RATE_HOUR = 20

//This is the hour in dubai where the generations count job runs, it is set to 8:00 Dubai time, which is 4:00 UTC.
export const GENERATIONS_COUNT_HOUR = 8

//This is the endpoint of the API that returns the current exchange rate of GBP to USD, it is used by the exchange rate job to get the current exchange rate.
export const EXCHANGE_RATES_URL = 'https://open.er-api.com/v6/latest/GBP'

/** The R2 folder MMA's generated stills go in. */
export const R2_STILLS_PREFIX = 'mma/still'

/** The R2 folder Animate's rendered videos go in. */
export const R2_VIDEOS_PREFIX = 'mma/video'

/** The R2 folder the edit tools' pictures go in, one folder per tool (`fingertips/tweak/…`). */
export const R2_FINGERTIPS_PREFIX = 'fingertips'

/** The width Cloudflare resizes a picture to before an edit tool reads it. */
export const FINGERTIPS_IMAGE_WIDTH = 2048

/** The JPEG quality of the full-size copy Expand sends to Bria (the other tools use the 2048 px copy at 88). */
export const FINGERTIPS_EXPAND_QUALITY = 90

/** Each edit tool's R2 folder, and whether it keeps the picture's transparency (`mg_mma_vars.inputs.preserve_alpha`). */
export const FINGERTIPS_TOOLS: Record<FingertipsTool, { folder: string; preserveAlpha: boolean }> = {
  tweak: { folder: 'tweak', preserveAlpha: true },
  vectorize: { folder: 'vectorize', preserveAlpha: false },
  no_subject: { folder: 'no_subject', preserveAlpha: true },
  no_background: { folder: 'no_background', preserveAlpha: true },
  expand: { folder: 'expand', preserveAlpha: true },
  eraser: { folder: 'eraser', preserveAlpha: true },
  gif: { folder: 'gif', preserveAlpha: false },
  crop: { folder: 'crop', preserveAlpha: false },
  upscale: { folder: 'upscale', preserveAlpha: false },
  downscale: { folder: 'downscale', preserveAlpha: false },
  fps_up: { folder: 'fps_up', preserveAlpha: false },
  fps_down: { folder: 'fps_down', preserveAlpha: false },
  video_eraser: { folder: 'video_eraser', preserveAlpha: false },
  video_tweak: { folder: 'video_tweak', preserveAlpha: false },
}

/** Erase's masks, beside the edit tools' folders: `fingertips/mask/<id>_mask_image.png`. */
export const FINGERTIPS_MASK_FOLDER = 'mask'

/**
 * Vectorize: Recraft on Replicate turns a picture into an SVG, for a flat
 * price per picture. Replicate's answer carries no cost, so `usd` is what
 * one picture is counted at in `mg_cost_data`.
 */
export const VECTORIZE = {
  provider: 'replicate',
  model: 'recraft-ai/recraft-vectorize',
  matchas: 0.1,
  usd: 0.01,
  /** The SEO is not read off the picture: it only carries Mina's tag, built from this text. */
  seoText: 'Vector illustration',
} as const

/** Remove Subject: Bria's erase_foreground erases the main subject and fills its place, for a flat price per picture ($0.05 on Bria's price list). */
export const NO_SUBJECT = {
  provider: 'bria',
  model: 'bria/image/edit/erase_foreground',
  matchas: 0.1,
  usd: 0.05,
  /** What the SEO writer writes the SEO from. */
  seoText: 'Scene without its subject',
} as const

/** Remove BG: Bria's remove_background cuts the subject out on a transparent background, for a flat price per picture ($0.018 on Bria's price list). */
export const NO_BACKGROUND = {
  provider: 'bria',
  model: 'bria/image/edit/remove_background',
  matchas: 0.1,
  usd: 0.018,
  /** What the SEO writer writes the SEO from. */
  seoText: 'Subject cut out on a transparent background',
} as const

/** Expand: Bria's expand grows the picture to the ratio picked in the Expand bar, generating what was outside it, for a flat price per picture ($0.032 on Bria's price list). */
export const EXPAND = {
  provider: 'bria',
  model: 'bria/image/edit/expand',
  matchas: 0.1,
  usd: 0.032,
  /** What the SEO writer writes the SEO from. */
  seoText: 'Scene expanded to a new aspect ratio',
} as const

export const ERASE = {
  provider: 'bria',
  model: 'bria/image/edit/erase',
  matchas: 0.2,
  usd: 0.04,
  /** What the SEO writer writes the SEO from. */
  seoText: 'Selected objects erased from the scene',
} as const

/**
 * Edit GIF: a video turned into a GIF here, with ffmpeg (ffmpeg-static), so no AI and no third party: free.
 * 12 frames a second, at most 250 frames (LinkedIn's limit, about 20 s), looping forever, at one of
 * `widths` pixels wide, the height following the video's shape.
 */
export const GIF = {
  provider: 'mina',
  model: 'ffmpeg-static',
  matchas: 0,
  usd: 0,
  fps: 12,
  maxFrames: 250,
  widths: [480, 1080],
} as const

/**
 * Edit Crop: a video cut to a rectangle here, with ffmpeg (ffmpeg-static), so no AI and no third party: free.
 * `encode` re-encodes the picture (the crop changes every frame) close to the source's quality (CRF 18, medium
 * preset), keeps the sound as it is, caps ffmpeg's threads so one crop never takes every core, and puts the index
 * first so the video plays before it has all loaded.
 */
export const CROP = {
  provider: 'mina',
  model: 'ffmpeg-static',
  matchas: 0,
  usd: 0,
  encode: ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-threads', '2', '-movflags', '+faststart'],
} as const

/** Edit Resolution's targets, by the short side of the video they make (a 9:16 1080p is 1080 × 1920). */
export const VIDEO_RESOLUTIONS = { '720p': 720, '1080p': 1080, '4k': 2160 } as const

/**
 * Edit Resolution to a higher resolution: Crystal on Replicate, which bills $0.10 per megapixel of the output
 * per second at up to 30 fps (our videos are 24 fps). Sold per video, by its length: `matchasPer5s` for every
 * 5 seconds, so `matchas` (the flat price) is never used.
 */
export const UPSCALE = {
  provider: 'replicate',
  model: 'philz1337x/crystal-video-upscaler',
  matchas: 0,
  matchasPer5s: { '720p': 0, '1080p': 2, '4k': 8 },
  usdPerMegapixelSecond: 0.1,
} as const

/** Edit Resolution to a lower resolution: ffmpeg here, re-encoded as Crop's is, so free. */
export const DOWNSCALE = { provider: 'mina', model: 'ffmpeg-static', matchas: 0, usd: 0 } as const

/** Edit FPS's targets, in frames a second. */
export const VIDEO_FPS = [12, 24, 30, 60, 120] as const

/**
 * Edit FPS to a higher frame rate: BytePlus VOD's video enhancement (AI frame interpolation) at its Fast tier,
 * billed per minute of the output by its resolution and frame rate (`usdPerMinute`, by the short side, then the
 * fps band: up to 30, 60, 120). Sold per video, by its length: `matchasPer5s` for every 5 seconds, so `matchas`
 * (the flat price) is never used. A 4K at 120 fps costs $0.28 every 5 s, under the 1 matcha (£0.50 bulk) it sells for.
 */
export const FPS_UP = {
  provider: 'byteplus',
  model: 'byteplus-vod-enhance-fast',
  matchas: 0,
  matchasPer5s: { 12: 0, 24: 0.2, 30: 0.2, 60: 0.5, 120: 1 },
  usdPerMinute: {
    720: { 30: 0.1033, 60: 0.2066, 120: 0.4132 },
    1080: { 30: 0.2066, 60: 0.4132, 120: 0.8264 },
    1440: { 30: 0.4132, 60: 0.8264, 120: 1.6528 },
    2160: { 30: 0.8264, 60: 1.6528, 120: 3.3056 },
  },
} as const

/** Edit FPS to a lower frame rate: ffmpeg here, re-encoded as Crop's is, so free. */
export const FPS_DOWN = { provider: 'mina', model: 'ffmpeg-static', matchas: 0, usd: 0 } as const

/**
 * Erase and Tweak on a video: Seedance edits one of Mina's videos, sold as an Animate of its length at its
 * resolution (`animateCost`), so `matchas` (the flat price) is never used.
 */
export const VIDEO_EDIT = { provider: 'seedance', model: SEEDANCE.model, matchas: 0 } as const

//THIS IS THE AGENT THAT WRITES THE SEEDANCE PROMPT OF ERASE AND TWEAK ON A VIDEO FROM THE USER'S NOTE ALONE (IT NEVER SEES THE VIDEO),
//WITH `video_erase_one_shot` OR `video_tweak_one_shot` AS ITS SYSTEM PROMPT.
export const VIDEO_EDIT_PROMPTER = {
  model: 'claude-opus-5-5',
  maxTokens: 2000,
  effort: 'medium',
} as const

/** The edit tools sold at a flat price per picture rather than by lane (an upscale is priced per video instead). */
export const FINGERTIPS_FLAT_TOOLS: Partial<
  Record<
    FingertipsTool,
    typeof VECTORIZE | typeof NO_SUBJECT | typeof NO_BACKGROUND | typeof EXPAND | typeof ERASE | typeof GIF | typeof CROP | typeof UPSCALE | typeof DOWNSCALE | typeof FPS_UP | typeof FPS_DOWN | typeof VIDEO_EDIT
  >
> = {
  video_eraser: VIDEO_EDIT,
  video_tweak: VIDEO_EDIT,
  crop: CROP,
  upscale: UPSCALE,
  downscale: DOWNSCALE,
  fps_up: FPS_UP,
  fps_down: FPS_DOWN,
  vectorize: VECTORIZE,
  no_subject: NO_SUBJECT,
  no_background: NO_BACKGROUND,
  expand: EXPAND,
  eraser: ERASE,
  gif: GIF,
}

export const REPLICATE_API_URL = 'https://api.replicate.com/v1'

export const BRIA_API_URL = 'https://engine.prod.bria-api.com/v2'

//This variable is the number of milliseconds to wait between each poll to Replicate for the status of a generation. It is set to 2000ms, which is 2 seconds.
export const REPLICATE_POLL_MS = 2000

/** What a generated picture is stored under, by type: the picture types, plus the SVG Vectorize makes. */
export const GENERATED_EXTENSIONS: Record<string, string> = { ...IMAGE_EXTENSIONS, 'image/svg+xml': 'svg' }

/** The agent that reads the picture and writes Tweak's edit prompt. */
export const TWEAK_PROMPTER = {
  key: 'still_tweak_one_shot',
  model: 'claude-opus-5-5',
  maxTokens: 4000,
  effort: 'high',
} as const

/** How every MMA call caches its prompt, stored beside the request. The token counts come from the response. */
export const MMA_PROMPT_CACHE = {
  ttl: '5m',
  mode: 'explicit',
  type: 'ephemeral',
  scope: 'tools_and_system_prefix',
  provider: 'anthropic',
}

/** The image engine each Create lane renders with, which decides the engine guide step 2 picks. */
export const STILL_ENGINES: Record<StillLane, string> = {
  niche: 'nano_banana',
  creative: 'gpt_image',
  creative_plus: 'gpt_image',
}

/**
 * The knowledge guides and their router catalog, from the project root: `tsc`
 * does not copy them into `dist`, so they are read where they sit in `src`.
 */
export const KNOWLEDGE_DIR = 'src/server/mma/knowledge'

export const KNOWLEDGE_CATALOG_FILE = 'knowledge-router-catalog.json'

/** The width Cloudflare resizes every picture to before Claude reads it. */
export const MMA_IMAGE_WIDTH = 1080

/** The R2 folder customers' uploads go in, one `owner_` folder each. */
export const R2_UPLOADS_PREFIX = 'mina-assets'

/** How long a download link stays valid: enough for the browser to start the download, too short to be shared. */
export const R2_DOWNLOAD_LINK_SECONDS = 300

/** Matchas handed to a user the first time they sign in. */
export const SIGNUP_BONUS = 3

/** How long a lot of matchas stays spendable. */
export const LOT_LIFETIME_MONTHS = 1

/**
 * The clock every scheduled job is set by. Dubai holds UTC+4 all year, so
 * there is no DST step to schedule around.
 */
export const TIME_ZONE = 'Asia/Dubai'

/** The hour of that day the expiry sweep runs at. */
export const CREDIT_EXPIRY_HOUR = 8

export const DAY_SECONDS = 86_400

/**
 * The matcha packs a customer can buy, priced in GBP. Kept in step with
 * `Mina_Front_Dev/src/lib/constants.ts`
 */
export const MATCHA_PACKS = [
  { matchas: 100, gbp: 60 },
  { matchas: 500, gbp: 300 },
  { matchas: 1500, gbp: 900 },
  { matchas: 5000, gbp: 2500 },
] as const

/**
 * What every `.mina` prompt file starts with, ahead of its sealed inputs. The
 * number is the format's version: a new one can be read beside the old.
 */
export const PROMPT_FILE_PREFIX = 'MINA-PROMPT-FILE-1:'

/** Authenticated encryption, so a file edited by hand fails to open rather than opening wrong. */
export const PROMPT_FILE_CIPHER = 'aes-256-gcm'

/** How often the auto-refill cron looks for customers to charge. */
export const AUTO_REFILL_INTERVAL_MS = 10 * 60 * 1000

/** Customers fetched per page while scanning for auto-refill candidates. */
export const AUTO_REFILL_PAGE_SIZE = 200
