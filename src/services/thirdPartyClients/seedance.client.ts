import { env } from '../../config/env.js'
import type { SeedanceTask } from '../../types/mma/mma.types.js'

const SEEDANCE_TASKS_URL = 'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks'

/** A refusal or failure from Seedance, with its error code (`InputImageSensitiveContentDetected.PrivacyInformation`…). */
export class SeedanceError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message)
  }
}

/** One call to the Seedance tasks API, with the Ark API key (a Bearer token, unlike the asset library's AK/SK). */
async function seedanceRequest<T>(url: string, init: RequestInit = {}) {
  const response = await fetch(url, {
    ...init,
    headers: { authorization: `Bearer ${env.ARK_API_KEY}`, 'content-type': 'application/json' },
  })
  const body = (await response.json()) as T & { error?: { code: string; message: string } }
  if (!response.ok) {
    throw new SeedanceError(`Seedance ${response.status}: ${body.error?.message ?? 'no message'}`, body.error?.code ?? `http_${response.status}`)
  }

  return body
}

/** Creates a video generation task and returns its id. A request Seedance refuses outright throws its code. */
export const createSeedanceTask = async (request: object) =>
  (await seedanceRequest<{ id: string }>(SEEDANCE_TASKS_URL, { method: 'POST', body: JSON.stringify(request) })).id

/** A video generation task as it stands: queued, running, succeeded (with its video URL) or failed (with its error). */
export const getSeedanceTask = (id: string) => seedanceRequest<SeedanceTask>(`${SEEDANCE_TASKS_URL}/${id}`)
