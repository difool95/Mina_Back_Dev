import type {
  AnimateResolution,
  AspectRatio,
  CreateAssetItem,
  MmaPlatform,
  StillLane,
  StudioUpload,
  TimedUpload,
} from './mma/mma.types.js'

/**
 * What a `.mina` prompt file carries, sealed: the studio as it stood when the
 * generation was made, so anyone who drops it on their studio gets it back.
 * An Animate's file opens Animate, with its pills and upload row; a still's opens Create.
 */
export interface PromptFileInputs {
  mode: 'create' | 'animate'
  brief: string
  lane: StillLane
  platform: MmaPlatform
  aspectRatio: AspectRatio
  uploads: StudioUpload[]
  /** An Animate's only, each left out when its row did not keep it. */
  resolution?: AnimateResolution
  durationSeconds?: number
  isSoundOn?: boolean
  images?: string[]
  videos?: TimedUpload[]
  audios?: TimedUpload[]
}

/** The slice of a generation's `mg_mma_vars` a prompt file is made from. Older rows may lack any of it. */
export interface PromptFileVars {
  mode?: string
  inputs?: {
    brief?: string
    still_lane?: StillLane
    platform?: MmaPlatform
    aspect_ratio?: AspectRatio
    /** An Animate's resolution, under the old system's key. */
    mode?: AnimateResolution
    duration_sec?: number
    generate_audio?: boolean
    image_urls?: string[]
    memory_image_urls?: string[]
    videos?: TimedUpload[]
    audios?: TimedUpload[]
  }
  meta?: {
    create_asset_plan?: { items?: Pick<CreateAssetItem, 'url' | 'slot_hint' | 'origin'>[] }
    /** All an older Animate kept of its settings. */
    billing?: { resolution?: AnimateResolution; duration_sec?: number }
  }
}
