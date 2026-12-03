import type { AspectRatio, MmaPlatform, MmaProvenance, MmaSeo, MmaSpend, StillLane } from './mma/mma.types.js'

/** An edit tool of the studio's right panel, by its `mg_mma_vars.modelKey`: the picture tools, and the video's ones (Edit Resolution is `upscale` or `downscale`, Edit FPS `fps_up` or `fps_down`, Erase `video_eraser`, Tweak `video_tweak`). */
export type FingertipsTool = 'tweak' | 'vectorize' | 'no_subject' | 'no_background' | 'expand' | 'eraser' | 'gif' | 'crop' | 'upscale' | 'downscale' | 'fps_up' | 'fps_down' | 'video_eraser' | 'video_tweak'

/** The video tools Seedance renders: Erase and Tweak. */
export type VideoEditTool = Extract<FingertipsTool, 'video_eraser' | 'video_tweak'>

/**
 * What the shared edit code reads of a tool's request: the file edited, the lane for the tools priced by it,
 * and `matchas` for a tool priced per file (an upscale, by the video's length).
 */
export type FingertipsStart = Pick<FingertipsRequest, 'imageUrl' | 'maskUrl'> & { lane?: StillLane; matchas?: number }

/** Edit Resolution (`POST /api/fingertips/resolution`): the video, on our R2, and the resolution it is made into. */
export interface ResolutionRequest {
  videoUrl: string
  resolution: '720p' | '1080p' | '4k'
}

/** Edit FPS (`POST /api/fingertips/fps`): the video, on our R2, and the frame rate it is made into. */
export interface FpsRequest {
  videoUrl: string
  fps: 12 | 24 | 30 | 60 | 120
}

/**
 * Edit Crop (`POST /api/fingertips/crop`): the video, on our R2, and the part kept, as fractions (0 to 1) of
 * its width and height from its top-left corner, so the box holds at any video size.
 */
export interface CropRequest {
  videoUrl: string
  x: number
  y: number
  width: number
  height: number
}

/** Erase or Tweak on a video (`POST /api/fingertips/video-erase` or `video-tweak`): one of Mina's videos, on our R2, and the user's note. */
export interface VideoEditRequest {
  videoUrl: string
  brief: string
}

/** What the video edit prompter answers. Only Tweak's says what becomes of the sound; Erase always keeps it. */
export interface VideoEditPrompterAnswer {
  video_prompt: string
  negative_prompt: string
  /** keep: the video's own soundtrack; new: the sound the prompt describes; none: silence. */
  audio?: 'keep' | 'new' | 'none'
}

/** Edit GIF (`POST /api/fingertips/gif`): the video, on our R2, and the GIF's width in pixels. */
export interface GifRequest {
  videoUrl: string
  width: 480 | 1080
}

/** What every edit tool is sent: the picture, and the lane that prices and renders it. */
export interface FingertipsRequest {
  /** The picture being edited, on our R2. */
  imageUrl: string
  lane: StillLane
  /** The ratio pill's, for the SEO's `ratio` and `platform` only: the edit keeps the picture's own shape. */
  aspectRatio: AspectRatio
  platform: MmaPlatform
  /** Erase only: its mask on R2, kept in `mg_mma_vars.inputs.mask_image`. */
  maskUrl?: string
}

export interface EraseRequest extends FingertipsRequest {
  /** The mask drawn in the browser, as a PNG data URL: white is erased, black is kept. */
  mask: string
}

export interface TweakRequest extends FingertipsRequest {
  /** What the user asked to change. */
  brief: string
}

/** The `mg_mma_vars` of an edit tool's generation: its input picture, never its output. */
export interface FingertipsMmaVars {
  /** The profile's Type, as a Create's `still` or `video`. */
  mode: 'fingertips'
  assets: { product_image_url: string }
  inputs: { image: string; preserve_alpha: boolean; mask_image?: string }
  /** What the edit was charged, read by the profile's details as a Create's is. */
  meta: { billing: { matchas: number } }
  modelKey: FingertipsTool
}

/** What a tool's own work hands back to the shared code, which finishes the generation row with it. */
export interface FingertipsOutput {
  url: string
  /** None on a GIF: no SEO writer, nothing written into the file. */
  seo?: MmaSeo
  provenance?: MmaProvenance
}

/** Passed to a tool's work: who it is for, and the paid calls it adds up as they return. */
export interface FingertipsRun {
  passId: string
  generationId: string
  spend: MmaSpend
  /** Where the result goes on R2, without its extension: `fingertips/<tool>/<generationId>`. */
  outputPath: string
}

/** What Tweak's prompter answers. */
export interface TweakPrompterAnswer {
  clean_prompt: string
  negative_prompt: string
}
