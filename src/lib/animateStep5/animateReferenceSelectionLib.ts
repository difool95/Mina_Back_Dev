import type { AnimateVisionPayload } from '../../types/mma/mma.types.js'
import { SEEDANCE_REFERENCE_LIMITS } from '../constants.js'
import { stepTiming } from '../date.js'

type Asset = NonNullable<AnimateVisionPayload['output']>['asset_manifest'][number]

/** The version of the reference plan step 5 writes, which steps 7 and 9 read. */
const REFERENCE_PLAN_VERSION = 'seedance-reference-plan-v1'

/**
 * What Seedance is told about one reference, by what step 2 saw in it. The product wording is the old
 * system's; step 7 (the prompter) can rewrite any of them.
 */
function referenceNote(asset: Asset) {
  const read = `Mina read it as: ${asset.name} — ${asset.description}.`
  switch (asset.semantic_type) {
    case 'person':
      return `the person to feature — keep their face, hair, skin and build exactly as shown. ${read}`
    case 'scene':
      return `a setting reference — recreate this place, its layout and its light. ${read}`
    case 'style':
      return `a look reference — borrow its colour, light and grade only, never its subjects. ${read}`
    default:
      return `a reference the user attached — render this EXACT object (the product or item shown) faithfully in the scene; never restyle or replace it. ${read} If a person is visible in this image they are NOT a subject of this video and NOT the model: take only the item / styling from it and never carry their face, hair, body or identity into the scene.`
  }
}

/**
 * Animate's step 5, `seedance_reference_selection`, with no AI call: which images ride to Seedance and
 * in what order. The start and end frames are the anchors; every other image is a reference, each once.
 * A person leads, then the rest keep the order the user uploaded them in, and whatever does not fit
 * Seedance's 30 images (anchors included) is dropped with its reason. A reference needs its asset
 * library handle when step 2 saw a person in it, as step 3 registers exactly those.
 *
 * `startImage` is the one step 4 left: a start image its swap guard dropped is in neither list.
 * Returns the step's `mg_payload`, which is also the run's `meta.seedance_reference_plan`.
 */
export function referenceSelection(
  images: string[],
  startImage: string | null,
  endImage: string | null,
  references: string[],
  manifest: Asset[],
) {
  const startedAt = new Date()
  const assetOf = (url: string) => manifest.find((asset) => asset.url === url)!

  const anchors = [
    ...(startImage ? [{ url: startImage, role: 'start_frame' }] : []),
    ...(endImage ? [{ url: endImage, role: 'end_frame' }] : []),
  ]
  const unique = [...new Set(references)]
  const ordered = [
    ...unique.filter((url) => assetOf(url).semantic_type === 'person'),
    ...unique.filter((url) => assetOf(url).semantic_type !== 'person'),
  ]
  const room = SEEDANCE_REFERENCE_LIMITS.images - anchors.length

  const selected = ordered.slice(0, room).map((url, priority) => {
    const asset = assetOf(url)
    return {
      url,
      name: asset.name,
      note: referenceNote(asset),
      role: 'structural_reference',
      origin: asset.origin,
      priority,
      needs_asset: asset.library_required,
      semantic_type: asset.semantic_type,
      original_index: images.indexOf(url),
    }
  })

  return {
    version: REFERENCE_PLAN_VERSION,
    limit: SEEDANCE_REFERENCE_LIMITS.materials,
    reference_image_limit: SEEDANCE_REFERENCE_LIMITS.images,
    anchors,
    selected,
    dropped: ordered.slice(room).map((url) => ({ url, reason: `over Seedance's ${SEEDANCE_REFERENCE_LIMITS.images}-image limit` })),
    referenceUrls: selected.map((reference) => reference.url),
    referenceNotes: selected.map((reference) => reference.note),
    referenceNeedsAsset: selected.map((reference) => reference.needs_asset),
    timing: stepTiming(startedAt),
  }
}
