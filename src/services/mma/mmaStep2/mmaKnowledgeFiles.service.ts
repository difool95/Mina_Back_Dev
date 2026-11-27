import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { KNOWLEDGE_CATALOG_FILE, KNOWLEDGE_DIR, STILL_ENGINES } from '../../../lib/constants.js'
import { stepTiming } from '../../../lib/date.js'
import {
  KNOWLEDGE_ROUTER,
  estimateTokens,
  knowledgeFacts,
  knowledgeRoute,
} from '../../../lib/mmaStep2/mmaKnowledgeFilesLib.js'
import type {
  AnimateLane,
  CreateAssetOutput,
  KnowledgeCatalog,
  KnowledgeDoc,
  KnowledgeFacts,
  KnowledgeFilesPayload,
  StillLane,
} from '../../../types/mma/mma.types.js'

/** A file of the knowledge folder, with Unix line endings: the sizes and hashes in the receipts are taken on those. */
async function readKnowledge(file: string) {
  const text = (await readFile(join(KNOWLEDGE_DIR, file), 'utf8')).replaceAll('\r\n', '\n')

  return { text, hash: createHash('sha256').update(text).digest('hex') }
}

// Read once, when the backend starts: a guide missing from the folder stops it
// there, rather than failing a customer's generation halfway through.
const catalogFile = await readKnowledge(KNOWLEDGE_CATALOG_FILE)
const catalog: KnowledgeCatalog = JSON.parse(catalogFile.text)
//This line is for reading the knowledge files from the catalog and creating an array of KnowledgeDoc objects. It maps over the guides in the catalog and reads each guide file
//using the readKnowledge function, returning an array of KnowledgeDoc objects with the appropriate properties set.
const docs: KnowledgeDoc[] = await Promise.all(
  catalog.guides.map(async (guide) => {
    const { text, hash } = await readKnowledge(guide.file)
    return { ...guide, content: text, chars: text.length, tokens: estimateTokens(text.length), content_hash: hash }
  }),
)

/**
 * Knowledge files, for Create's step 2 and Animate's step 6: picks the guides the prompter is handed by
 * checking the production facts against the router catalog. There is no AI call, so it takes no time.
 *
 * Returns the step's `mg_payload`, and the guides it picked with their text.
 */
export function routeKnowledge(lane: StillLane | AnimateLane, mode: 'create' | 'animate', facts: KnowledgeFacts) {
  const startedAt = new Date()
  const route = knowledgeRoute(catalog, catalogFile.hash, docs, facts)

  const payload: KnowledgeFilesPayload = {
    error: null,
    input: { lane, mode, facts },
    output: {
      route,
      method: KNOWLEDGE_ROUTER,
      selected: route.sent_ready_docs.map(({ key, chars, title, tokens }) => ({ key, chars, title, tokens })),
    },
    timing: stepTiming(startedAt),
  }

  return { payload, docs: docs.filter((doc) => route.selected_keys.includes(doc.key)) }
}

/** Create's step 2: the facts are those of step 1's asset plan. */
export const runKnowledgeFiles = (lane: StillLane, assetPlan: CreateAssetOutput) =>
  routeKnowledge(lane, 'create', knowledgeFacts(assetPlan, STILL_ENGINES[lane]))
