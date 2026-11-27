import { ARK_ASSET_EXPIRY_DAYS, DAY_SECONDS } from '../lib/constants.js'
import { logMmaError } from './mma/mmaErrorLogger.service.js'
import { deleteArkAsset } from './thirdPartyClients/byteplus.client.js'
import { supabase } from './thirdPartyClients/supabase.client.js'

/**
 * Deletes the render assets (`ephemeral`) no generation used for ARK_ASSET_EXPIRY_DAYS: from the Ark
 * asset library first, then every `byteplus_assets` row of that asset. The old system wrote up to four
 * rows per asset (one per form of its address), so an asset goes only when none of its rows was used
 * within the window. An asset Ark will not delete keeps its rows, to be tried again the next day.
 */
export async function sweepExpiredArkAssets() {
  const cutoff = new Date(Date.now() - ARK_ASSET_EXPIRY_DAYS * DAY_SECONDS * 1000).toISOString()

  const { data: stale, error } = await supabase
    .from('byteplus_assets')
    .select('asset_id')
    .eq('ephemeral', true)
    .lt('updated_at', cutoff)
  if (error) throw new Error(error.message)

  const candidates = [...new Set((stale ?? []).map((row) => row.asset_id as string))]
  if (!candidates.length) return { deleted: 0, failed: 0 }

  const { data: fresh, error: freshError } = await supabase
    .from('byteplus_assets')
    .select('asset_id')
    .in('asset_id', candidates)
    .gte('updated_at', cutoff)
  if (freshError) throw new Error(freshError.message)

  const inUse = new Set((fresh ?? []).map((row) => row.asset_id as string))
  let deleted = 0
  let failed = 0
  for (const assetId of candidates.filter((id) => !inUse.has(id))) {
    try {
      await deleteArkAsset(assetId)
      const { error: deleteError } = await supabase.from('byteplus_assets').delete().eq('asset_id', assetId)
      if (deleteError) throw new Error(deleteError.message)
      deleted++
    } catch (sweepError) {
      logMmaError(sweepError)
      failed++
    }
  }

  return { deleted, failed }
}
