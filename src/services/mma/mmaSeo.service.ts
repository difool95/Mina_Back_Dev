import { SEO_WRITER } from '../../lib/constants.js'
import { buildSeo, seoWriterPrompt } from '../../lib/mmaSeo/mmaSeoLib.js'
import type { AspectRatio, MmaPlatform, MmaSpend, SeedanceRatio, SeoReading } from '../../types/mma/mma.types.js'
import { openAiJson } from '../thirdPartyClients/openai.client.js'
import { logMmaError } from './mmaErrorLogger.service.js'

/**
 * gpt-4o-mini's sentence and keywords for the prompt, and the tokens they
 * cost. The reading is null when the call fails, and the SEO then falls back
 * to the prompt; the spend is null only when there was no answer to pay for.
 */
async function readPrompt(prompt: string, medium: 'image' | 'video'): Promise<{ reading: SeoReading | null; spend: MmaSpend['seo'] }> {
  try {
    const { answer, usage } = await openAiJson(SEO_WRITER.model, seoWriterPrompt(medium), prompt)
    const { sentence: rawSentence, keywords: rawKeywords } = answer as Partial<SeoReading>
    const sentence = String(rawSentence ?? '').trim()
    const keywords = Array.isArray(rawKeywords) ? rawKeywords.map((keyword) => String(keyword).trim()).filter(Boolean) : []

    return { reading: sentence || keywords.length ? { sentence, keywords } : null, spend: { model: SEO_WRITER.model, usage } }
  } catch (error) {
    logMmaError(error)
    return { reading: null, spend: null }
  }
}

/**
 * The generation's `mg_meta.seo`, written from its prompt (a still's step 3, an Animate's step 7), and what
 * writing it cost. Never fails: without gpt-4o-mini's reading, it is built from the cleaned prompt.
 * `videoSeconds` makes it an Animate's video of that length; a picture otherwise.
 */
export async function writeSeo(
  passId: string,
  generationId: string,
  prompt: string,
  { aspectRatio, platform }: { aspectRatio: AspectRatio | SeedanceRatio; platform: MmaPlatform },
  videoSeconds?: number,
) {
  const medium = videoSeconds === undefined ? 'image' : 'video'
  const { reading, spend } = await readPrompt(prompt, medium)

  return {
    seo: buildSeo({ reading, prompt, passId, generationId, ratio: aspectRatio, platform, medium, durationSec: videoSeconds ?? null }),
    spend,
  }
}
