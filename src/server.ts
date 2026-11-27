import { createApp } from './app.js'
import { env } from './config/env.js'
import { scheduleAutoRefill } from './jobs/autoRefill.job.js'
import { scheduleBrandMemoryExpiry } from './jobs/brandMemory.job.js'
import { scheduleArkAssetSweep } from './jobs/byteplusAssets.job.js'
import { scheduleExchangeRate, scheduleGenerationsCount } from './jobs/costRates.job.js'
import { scheduleCreditExpiry } from './jobs/credits.job.js'
import { schedulePurgeDeletedGenerations } from './jobs/generations.job.js'

createApp().listen(env.PORT, () => {
  console.log(`Mina API listening on http://localhost:${env.PORT}`)
})

// Here rather than in app.ts, so importing the app still starts no timers.
scheduleCreditExpiry()
scheduleAutoRefill()
scheduleExchangeRate()
scheduleGenerationsCount()
scheduleBrandMemoryExpiry()
schedulePurgeDeletedGenerations()
scheduleArkAssetSweep()
