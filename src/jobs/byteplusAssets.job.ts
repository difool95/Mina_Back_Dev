import { secondsUntilHour } from '../lib/clock.js'
import { ARK_ASSET_SWEEP_HOUR, TIME_ZONE } from '../lib/constants.js'
import { sweepExpiredArkAssets } from '../services/byteplusAssets.service.js'

/** Runs the Ark asset sweep once a day at ARK_ASSET_SWEEP_HOUR in TIME_ZONE, then schedules the next one. */
export function scheduleArkAssetSweep() {
  const wait = secondsUntilHour(ARK_ASSET_SWEEP_HOUR, TIME_ZONE)

  setTimeout(() => {
    void sweepExpiredArkAssets()
      .then((sweep) => console.log('Ark asset sweep finished', sweep))
      // An unhandled rejection in a timer takes the process down with it.
      .catch((error: unknown) => console.error('Ark asset sweep failed', error))
      .finally(scheduleArkAssetSweep)
  }, wait * 1000)

  console.log(`Next Ark asset sweep in ${Math.round(wait / 60)} min (${ARK_ASSET_SWEEP_HOUR}:00 ${TIME_ZONE})`)
}
