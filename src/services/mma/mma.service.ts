import { randomUUID } from 'node:crypto'

import { ANIMATE_READER, R2_VIDEOS_PREFIX, SCRIBE, SEEDANCE, STILL_GENERATION_COSTS, STILL_RENDERERS } from '../../lib/constants.js'
import { brandMemoryResolution, canBeBrandMemory } from '../../lib/brandMemory/brandMemoryLib.js'
import { stepTiming } from '../../lib/date.js'
import { animatePlan, aspectMismatch } from '../../lib/animatePlan/animatePlanLib.js'
import { registrationItems } from '../../lib/animateStep3/animateAssetRegistrationLib.js'
import { directorVideoRoute } from '../../lib/animateStep4/animateVideoRouterLib.js'
import { referenceSelection } from '../../lib/animateStep5/animateReferenceSelectionLib.js'
import { animateKnowledgeFacts, audioMode } from '../../lib/animateStep6/animateKnowledgeFilesLib.js'
import { animateBilling, animateCost, animateCostData, animateSeconds, costData } from '../../lib/mmaCost/mmaCostLib.js'
import { plainImage } from '../../lib/mmaStep1/mmaCreateAssetsLib.js'
import { stillMmaVars } from '../../lib/mmaVars/mmaVarsLib.js'
import type {
  AnimateGenerationRequest,
  AnimateSpend,
  GenerationOpening,
  MmaSpend,
  MmaStatus,
  StepTiming,
  StillGenerationRequest,
  StillGenerationResult,
} from '../../types/mma/mma.types.js'
import { markBrandMemoriesUsed, saveUsedUploadsAsBrandMemories } from '../../services/brandMemory.service.js'
import { recordTransaction, refundMmaCharge } from '../../services/credits.service.js'
import { costRates } from './mmaCostRates.service.js'
import { logMmaError } from './mmaErrorLogger.service.js'
import { writeSeo } from './mmaSeo.service.js'
import { runReferenceScan } from './animateStep1/animateReferenceScan.service.js'
import { runAnimateVision } from './animateStep2/animateVision.service.js'
import { runAssetRegistration } from './animateStep3/animateAssetRegistration.service.js'
import { runCreateAssetIntelligence } from './mmaStep1/mmaCreateAssets.service.js'
import { routeKnowledge, runKnowledgeFiles } from './mmaStep2/mmaKnowledgeFiles.service.js'
import { runMotionPrompter } from './animateStep7/animateMotionPrompter.service.js'
import { runSeedanceRender } from './animateStep9/animateSeedance.service.js'
import { runAudioOverlay } from './animateStep10/animateAudioOverlay.service.js'
import { imageSize } from './mmaUploads.service.js'
import { storeVideo } from './mmaVideo.service.js'
import { nearestRatio, toSeedanceRatio } from '../../lib/animateStep7/animateMotionPrompterLib.js'
import { runStillPrompter } from './mmaStep3/mmaStillPrompter.service.js'
import { runGptImage, runNanoBanana } from './mmaStep4/mmaStillGenerate.service.js'
import { supabase } from '../../services/thirdPartyClients/supabase.client.js'

/** The `mma_step` row holding one step's `mg_payload`, under its generation. */
function stepRow(passId: string, generationId: string, stepNo: number, stepType: string, payload: object, at: string) {
  return {
    mg_pass_id: passId,
    mg_created_at: at,
    mg_updated_at: at,
    mg_id: `mma_step:${generationId}:${stepNo}`,
    mg_record_type: 'mma_step',
    mg_generation_id: generationId,
    mg_parent_id: `generation:${generationId}`,
    mg_step_no: stepNo,
    mg_step_type: stepType,
    mg_payload: payload,
  }
}

/** Writes a finished step's row, dated when the step ended. */
async function insertStep(
  passId: string,
  generationId: string,
  stepNo: number,
  stepType: string,
  payload: { timing: StepTiming },
) {
  const { error } = await supabase
    .from('mega_generations')
    .insert(stepRow(passId, generationId, stepNo, stepType, payload, payload.timing.ended_at), { defaultToNull: false })

  if (error) throw new Error(error.message)
}

/** Updates the generation row the steps belong to. */
export async function updateGeneration(generationId: string, fields: object) {
  const { error } = await supabase
    .from('mega_generations')
    .update({ ...fields, mg_updated_at: new Date().toISOString() })
    .eq('mg_id', `generation:${generationId}`)

  if (error) throw new Error(error.message)
}

/**
 * Marks the step the pipeline is starting, for the studio to choose what Mina
 * types meanwhile. Only logged when it fails: the picture matters more.
 */
export const markStatus = (generationId: string, status: MmaStatus) =>
  updateGeneration(generationId, { mg_mma_status: status }).catch(logMmaError)

/**
 * Gives the customer back the `matchas` they paid, then marks the generation as
 * failed with why in `mg_error`, and what the calls that did run cost, sold for
 * nothing, in `mg_cost_data`. The refund goes first: it is what the customer
 * cannot do without.
 */
async function failGeneration(
  passId: string,
  generationId: string,
  matchas: number,
  code: string,
  message: string,
  spentCostData: object,
) {
  await refundMmaCharge(passId, generationId, matchas)
  await updateGeneration(generationId, {
    mg_status: 'error',
    mg_mma_status: 'error',
    mg_error: { code, message },
    mg_cost_data: spentCostData,
  })
}

/** A still's failure: its lane's price back, and what its calls cost so far. */
const failStill = (passId: string, generationId: string, request: StillGenerationRequest, spend: MmaSpend, code: string, message: string) =>
  failGeneration(
    passId,
    generationId,
    STILL_GENERATION_COSTS[request.lane],
    code,
    message,
    costData(request.lane, spend, false, costRates()),
  )

/**
 * The MMA steps of a still, each fed by the one before. Nobody waits on them:
 * a step that fails says why in its payload's `error`, the steps after it do
 * not run, and the generation fails with that step's code and message.
 * Every paid call is added to `spend` as it returns, so `mg_cost_data` can be
 * priced whether the generation ends done or failed.
 */
async function runStillPipeline(
  userId: string,
  passId: string,
  generationId: string,
  imageSessionId: string,
  request: StillGenerationRequest,
  spend: MmaSpend,
) {
  const fail = (code: string, message: string | null) =>
    failStill(passId, generationId, request, spend, code, message ?? '')

  await markStatus(generationId, 'scanning')
  const assets = await runCreateAssetIntelligence(request.brief, request.uploads, request.brandMemories)
  if (assets.usage) spend.claude.push(assets.usage)

  const { error } = await supabase
    .from('mega_generations')
    .update({ mg_payload: assets, mg_updated_at: assets.timing.ended_at })
    .eq('mg_id', `mma_step:${generationId}:1`)

  if (error) throw new Error(error.message)
  if (!assets.output) return fail('create_asset_intelligence_failed', assets.error)

  // The uploads that can become brand memories
  const usingCategories = request.brandMemories.map((memory) => memory.category)
  const brandMemoryUploads = assets.output.items.filter((item) => canBeBrandMemory(item, usingCategories))
  saveUsedUploadsAsBrandMemories(userId, brandMemoryUploads.map((item) => plainImage(item.url))).catch(logMmaError)
  // The brand memories step 1 kept are counted as used, the same way: nothing waits on it.
  markBrandMemoriesUsed(userId, assets.output.used_memory_ids).catch(logMmaError)

  await markStatus(generationId, 'prompting')
  const knowledge = runKnowledgeFiles(request.lane, assets.output)
  await insertStep(passId, generationId, 2, 'knowledge_files', knowledge.payload)

  const prompt = await runStillPrompter(request.brief, assets.output, knowledge.docs)
  if (prompt.usage) spend.claude.push(prompt.usage)
  await insertStep(passId, generationId, 3, 'gpt_still_one_shot', prompt)
  if (!prompt.output) return fail('gpt_still_one_shot_failed', prompt.error)

  await markStatus(generationId, 'generating')

  // Written before the picture exists, from Claude's own prompt (no lock, no "Avoid:" list),
  // so step 4 can write it into the file before the upload.
  const { seo, spend: seoSpend } = await writeSeo(passId, generationId, prompt.output.debug.clean_prompt, request)
  spend.seo = seoSpend

  // The pictures step 3 sent Claude are the ones the image engine works from.
  const images = prompt.labeledImages.map((image) => image.url)
  const { lane } = request
  const stepType = lane === 'niche' ? 'nanobanana_generate' : 'gpt_image_2_generate'
  const generated =
    lane === 'niche'
      ? await runNanoBanana(prompt.output.clean_prompt, images, request.aspectRatio, seo)
      : await runGptImage(prompt.output.clean_prompt, images, request.aspectRatio, seo, STILL_RENDERERS[lane])
  spend.image = generated.spend
  const still = generated.payload
  await insertStep(passId, generationId, 4, stepType, still)
  if (!still.output) return fail(`${stepType}_failed`, still.error)

  //The picture exists by now, so a failed update here is only logged: no refund, and the generation is not marked as failed.
  //it's catched by logMmaError so that it doesn't reach the top level and trigger a refund, since the picture is already stored and the generation is done.
  await updateGeneration(generationId, {
    mg_status: 'done',
    mg_mma_status: 'done',
    mg_prompt: prompt.output.clean_prompt,
    mg_output_url: still.output,
    mg_meta: { seo, provenance: generated.provenance },
    mg_cost_data: costData(request.lane, spend, true, costRates()),
    mg_mma_vars: stillMmaVars({
      passId,
      generationId,
      imageSessionId,
      request,
      assetPlan: assets.output,
      knowledgeRoute: knowledge.payload.output.route,
      cleanPrompt: prompt.output.clean_prompt,
      outputUrl: still.output,
    }),
  }).catch(logMmaError)
}

/** What sets a Create apart from an Animate in the rows that frame it and in its charge. */
interface GenerationKind {
  /** The matchas charged. */
  cost: number
  /** The charge's `mg_reason`. */
  reason: string
  /** The generation's `mg_mma_mode`. */
  mode: 'still' | 'video'
  /** The generation's `mg_type` and `mg_content_type`. */
  contentType: 'image' | 'video'
  /** The per-generation session's `mg_title`, also the generation's. */
  sessionTitle: string
  /** The per-generation session's `mg_meta.flow`. */
  flow: string
  /** The MMA step 1 row written empty with the generation, for a pipeline that fills it in. */
  firstStep?: string
}

/**
 * Opens a generation: the rows that frame it, then the matcha it costs. Shared by Create and Animate.
 *
 * Written to `mega_generations`, in this order:
 * - a "Mina Studio session" row, only the first time this browser tab's studio
 *   session is seen — a closed tab comes back with a new one;
 * - an "Image session" or "Video session" row, new for every generation;
 * - the `generation` row (and, for Create, its MMA step 1), skeletons the pipeline fills in;
 * - the `credit_transaction` charging for it, with the balance on `mega_customers`.
 */
async function openGeneration(userId: string, request: GenerationOpening, kind: GenerationKind) {
  const passId = `pass:user:${userId}`

  const { data: customer, error: customerError } = await supabase
    .from('mega_customers')
    .select('mg_credits')
    .eq('mg_pass_id', passId)
    .maybeSingle()

  if (customerError) throw new Error(customerError.message)
  if (!customer) throw new Error(`No mega_customers row for ${passId}`)

  // Checked before anything is written, so a refused generation leaves no rows behind.
  const creditsBefore = Number(customer.mg_credits ?? 0)
  const { cost } = kind
  if (creditsBefore < cost) throw new Error('Not enough matcha')

  // Check if this studio session has been seen before, so we only write the
  // "Mina Studio session" row once per tab. The image or video session and
  // generation rows are new every time.
  const { data: studioSession, error: sessionError } = await supabase
    .from('mega_generations')
    .select('mg_id')
    .eq('mg_id', `session:${request.studioSessionId}`)
    .eq('mg_pass_id', passId)
    .maybeSingle()

  if (sessionError) throw new Error(sessionError.message)

  const at = new Date().toISOString()
  const sessionId = randomUUID()
  const generationId = randomUUID()
  const owned = { mg_pass_id: passId, mg_created_at: at, mg_updated_at: at }
  const session = (id: string, title: string, meta: object) => ({
    ...owned,
    mg_id: `session:${id}`,
    mg_record_type: 'session',
    mg_status: 'succeeded',
    mg_meta: meta,
    mg_event_at: at,
    mg_session_id: id,
    mg_platform: request.platform,
    mg_title: title,
  })

  // The studio session row only if it is new; the image or video session and the generation (with Create's step 1) always.
  const rows = [
    ...(studioSession
      ? []
      : [
          session(request.studioSessionId, 'Mina Studio session', {
            ip: request.ip,
            requestId: `sess_${Date.now()}_${randomUUID()}`,
            userAgent: request.userAgent,
          }),
        ]),
    session(sessionId, kind.sessionTitle, { flow: kind.flow, source: 'mma' }),
    {
      ...owned,
      mg_id: `generation:${generationId}`,
      mg_record_type: 'generation',
      mg_generation_id: generationId,
      mg_mma_mode: kind.mode,
      mg_mma_status: 'progressing',
      mg_status: 'progressing',
      mg_mma_vars: {},
      mg_prompt: '',
      mg_output_url: '',
      mg_meta: {},
      mg_session_id: sessionId,
      mg_platform: request.platform,
      mg_title: kind.sessionTitle,
      mg_type: kind.contentType,
      mg_content_type: kind.contentType,
      mg_cost_data: {},
    },
    ...(kind.firstStep ? [stepRow(passId, generationId, 1, kind.firstStep, {}, at)] : []),
  ]

  // One insert for every row, each leaving the columns it does not set at the
  // table's default rather than null.
  const { error: insertError } = await supabase.from('mega_generations').insert(rows, { defaultToNull: false })
  if (insertError) throw new Error(insertError.message)

  const creditsAfter = creditsBefore - cost

  await recordTransaction({
    passId,
    delta: -cost,
    reason: kind.reason,
    refType: 'mma_charge',
    refId: `mma:${generationId}`,
    source: 'mma',
    meta: { expires_at: null, credits_after: creditsAfter, credits_before: creditsBefore },
    at,
  })

  const { error: updateError } = await supabase
    .from('mega_customers')
    .update({ mg_credits: creditsAfter, mg_updated_at: at })
    .eq('mg_pass_id', passId)

  if (updateError) throw new Error(updateError.message)

  return { passId, generationId, sessionId, credits: creditsAfter }
}

/**
 * Starts a Create (still image) generation: its rows and charge (`openGeneration`),
 * then the MMA steps: step 1 fills its row in, steps 2, 3 and 4 add theirs.
 */
export async function startStillGeneration(
  userId: string,
  request: StillGenerationRequest,
): Promise<StillGenerationResult> {
  const { passId, generationId, sessionId, credits } = await openGeneration(userId, request, {
    cost: STILL_GENERATION_COSTS[request.lane],
    reason: `mma_still_${request.lane}`,
    mode: 'still',
    contentType: 'image',
    sessionTitle: 'Image session',
    flow: 'still_create',
    firstStep: 'create_asset_intelligence',
  })

//This line is for starting the MMA steps asynchronously: Create Asset Intelligence, the knowledge files, the still prompter, then the image engine.
//Any error thrown along the way (a row that could not be written…) is logged, the matcha is refunded and the generation marked as failed.
//The spend object is passed along to collect the usage of every paid call, so the generation's mg_cost_data can be calculated whether it ends done or failed.
  const spend: MmaSpend = { claude: [], seo: null, image: null }
  runStillPipeline(userId, passId, generationId, sessionId, request, spend)
    .catch((error) => {
      logMmaError(error)
      return failStill(passId, generationId, request, spend, 'mma_pipeline_failed', (error as Error).message)
    })
    .catch(logMmaError)

  return { generationId, credits }
}

/**
 * The MMA steps of an Animate, each fed by the one before, as `runStillPipeline`
 * does for a still. A step is numbered only when it runs. Steps 1 to 10 are written, and the plan
 * decided right after step 2.
 */
async function runAnimatePipeline(
  userId: string,
  passId: string,
  generationId: string,
  _videoSessionId: string,
  request: AnimateGenerationRequest,
  cost: number,
  spend: AnimateSpend,
) {
  const fail = (code: string, message: string | null) =>
    failGeneration(passId, generationId, cost, code, message ?? '', animateCostData(spend, 0, costRates()))

  // Only the first video and the first audio are read.
  const [video] = request.videos
  const [audio] = request.audios
  let stepNo = 0

  await markStatus(generationId, 'scanning')

  // A failed read is in the payload's errors, never a stop: the steps after it decide without it.
  let scan = null
  if (video || audio) {
    const scanned = await runReferenceScan(video, audio)
    await insertStep(passId, generationId, ++stepNo, 'reference_scan', scanned)
    scan = scanned.output

    for (const usage of [scanned.usage.video, scanned.usage.audio_read]) {
      if (usage) spend.gemini.push({ model: ANIMATE_READER.model, usage })
    }
    if (audio && scan.audio?.transcript != null) spend.scribe.push({ model: SCRIBE.model, seconds: audio.seconds })
  }

  const vision = await runAnimateVision(request.brief, request.images, video, audio, scan, request.brandMemories)
  if (vision.usage) spend.claude.push(vision.usage)
  await insertStep(passId, generationId, ++stepNo, 'mina_animate_vision', vision)
  if (!vision.output) return fail('mina_animate_vision_failed', vision.error)

  // Decided in code with no row of its own: the flow and the role of every image. Nothing here stops
  // the run: a voice with no face to speak it goes to Seedance as text + audio.
  let plan = animatePlan(request.images, video, vision.output, scan?.video ?? null, false)

  // The shape Seedance renders: the user's ratio pill (as the nearest ratio Seedance has), or on a video job
  // the source's own, when measured.
  const renderRatio = !video ? toSeedanceRatio(request.aspectRatio) : video.width && video.height ? nearestRatio(video.width, video.height) : null
  // Aspect safety: a literal first frame must have the render's shape, or the pill would crop it. A lip-sync
  // face is a reference to Seedance, not a first frame. An image that cannot be measured keeps its role.
  if (plan.start_image_url && plan.flow !== 'seedance_lipsync' && renderRatio) {
    const size = await imageSize(plan.start_image_url).catch((error) => (logMmaError(error), null))
    if (size && aspectMismatch(size.width, size.height, renderRatio)) {
      plan = animatePlan(request.images, video, vision.output, scan?.video ?? null, true)
    }
  }
  // Step 3 runs beside the steps after it, numbered now and written when it ends: only step 9 waits for
  // it, before the render. A voice script rides as @Audio 1, so it is registered too; a video whose render
  // keeps its own sound also registers its silent twin, for step 8.
  const decision = vision.output.audio_decision
  const soundMode = audioMode(!!video, request.isSoundOn, decision)
  const keepsOwnSound = !!video && (soundMode === 'preserve_source' || (plan.audioOverlay && decision?.mix === 'under'))
  const items = registrationItems(vision.output.asset_manifest, decision?.kind === 'script' ? audio!.url : null, keepsOwnSound)
  const registrationNo = items.length ? ++stepNo : 0
  const registration = items.length
    ? runAssetRegistration(passId, items, scan?.video ?? null)
        .then(async (result) => {
          await insertStep(passId, generationId, registrationNo, 'asset_library_registration', result).catch(logMmaError)
          return result
        })
        .catch((error) => (logMmaError(error), null))
    : Promise.resolve(null)

  // A video with a voice script is always edited: the router only runs for the other video jobs.
  let routing = null
  if (plan.flow === 'seedance_video') {
    routing = directorVideoRoute(video!.url, plan.start_image_url, request.images, vision.output)
    await insertStep(passId, generationId, ++stepNo, 'director_video_router', routing)
  }
  // The swap guard can drop the start image: it then leaves the job altogether.
  const startImage = routing ? routing.output.start_image_url : plan.start_image_url
  const dropped = startImage !== plan.start_image_url

  await markStatus(generationId, 'prompting')
  // The brand memories' pictures are references only, after the user's own.
  const referencePlan = referenceSelection(
    request.images,
    startImage,
    plan.end_image_url,
    [...plan.frame_reference_image_urls, ...request.brandMemories.flatMap((memory) => memory.images)],
    vision.output.asset_manifest,
  )
  await insertStep(passId, generationId, ++stepNo, 'seedance_reference_selection', referencePlan)

  const knowledge = routeKnowledge(request.lane, 'animate', animateKnowledgeFacts(vision.output, !!video, request.isSoundOn))
  await insertStep(passId, generationId, ++stepNo, 'knowledge_files', knowledge.payload)

  // Kept in the shared state, where the Animate Director puts it. Only logged when the write fails.
  // The request rides along under the old system's keys (a clip's resolution under `mode`), for the profile's Re-create.
  const vars = {
    mode: 'video',
    inputs: {
      brief: request.brief,
      video_lane: request.lane,
      mode: request.resolution,
      aspect_ratio: request.aspectRatio,
      platform: request.platform,
      duration_sec: request.durationSeconds,
      generate_audio: request.isSoundOn,
      image_urls: request.images,
      // The brand memories' pictures it was sent, which a prompt file carries as uploads.
      memory_image_urls: request.brandMemories.flatMap((memory) => memory.images),
      videos: request.videos,
      audios: request.audios,
      start_image_url: startImage,
      end_image_url: plan.end_image_url,
      frame_reference_image_urls: plan.frame_reference_image_urls,
    },
    meta: {
      flow: plan.flow,
      billing: animateBilling(request.lane, request.resolution, request.durationSeconds, plan.flow),
      frame_role_decision: dropped
        ? { ...plan.frame_role_decision, firstFrame: null, decidedBy: routing!.output.decided_by }
        : plan.frame_role_decision,
      audio_decision: vision.output.audio_decision,
      ...(routing && { director_video_routing: routing.output }),
      seedance_reference_plan: referencePlan,
      knowledge_routes: [knowledge.payload.output.route],
    },
  }
  await updateGeneration(generationId, { mg_mma_vars: vars }).catch(logMmaError)

  // The length the render will have: a video edit keeps the source's, a lip-sync the voice's, else the user's pick.
  const flowSeconds = video ? video.seconds : plan.flow === 'seedance_lipsync' ? audio!.seconds : request.durationSeconds
  const motion = await runMotionPrompter({
    brief: request.brief,
    flow: plan.flow,
    route: routing?.output.route ?? (plan.flow === 'seedance_video_voice' ? 'video_edit' : null),
    audioMode: knowledge.payload.input.facts.audio_mode,
    durationSeconds: flowSeconds,
    aspectRatio: renderRatio,
    referencePlan,
    vision: vision.output,
    scan,
    docs: knowledge.docs,
  })
  if (motion.usage) spend.claude.push(motion.usage)
  await insertStep(passId, generationId, ++stepNo, 'gpt_motion_one_shot', motion)
  if (!motion.output) return fail('gpt_motion_one_shot_failed', motion.error)

  // Step 7 is the last to drop a reference, so what it kept is what the render uses: the brand memories among it
  // count as used, and the uploads among it can become brand memories. Nothing waits on either, as after a still's step 1.
  const keptUrls = motion.output.references.map((reference) => reference.url)
  const memoryResolution = brandMemoryResolution(request.brandMemories, keptUrls)
  markBrandMemoriesUsed(userId, memoryResolution.used_ids).catch(logMmaError)
  const usingCategories = request.brandMemories.map((memory) => memory.category)
  const brandMemoryUploads = vision.output.asset_manifest.filter((asset) =>
    canBeBrandMemory({ ...asset, use_in_generation: keptUrls.includes(asset.url) }, usingCategories),
  )
  saveUsedUploadsAsBrandMemories(userId, brandMemoryUploads.map((asset) => asset.url)).catch(logMmaError)

  const { motion_prompt, negative_prompt, debug: _debug, ...intelligence } = motion.output
  const prompted = {
    ...vars,
    prompts: { motion_prompt, gpt_negative_prompt: negative_prompt },
    meta: { ...vars.meta, prompter_intelligence: intelligence, product_memory_resolution: memoryResolution },
  }
  await updateGeneration(generationId, { mg_mma_vars: prompted }).catch(logMmaError)

  await markStatus(generationId, 'generating')
  // Sound off, or music laid on afterwards over a render that does not keep the video's own sound: a silent render.
  const generateAudio = soundMode !== 'muted' && (!plan.audioOverlay || keepsOwnSound)
  const render = await runSeedanceRender({
    passId,
    flow: plan.flow,
    route: routing?.output.route ?? (plan.flow === 'seedance_video_voice' ? 'video_edit' : null),
    references: motion.output.references,
    motionPrompt: motion_prompt,
    negativePrompt: negative_prompt,
    video,
    videoNeedsAsset: vision.output.asset_manifest.some((asset) => asset.origin === 'source_video' && asset.library_required),
    scriptUrl: decision?.kind === 'script' ? audio!.url : null,
    audioMode: soundMode,
    generateAudio,
    ratio: renderRatio,
    // Already the audio's length, rounded up, when an audio is attached (`animateSeconds`).
    durationSeconds: request.durationSeconds,
    resolution: request.resolution,
    lane: request.lane,
    registration,
  })
  if (render.usage) {
    const { completion_tokens } = render.usage
    spend.seedance.push({ model: SEEDANCE.model, completion_tokens, resolution: request.resolution, withVideo: !!video })
  }
  await insertStep(passId, generationId, ++stepNo, render.stepType, render.payload)

  // Step 8: the video's own sound was refused and the silent twin rendered instead.
  if (render.audioDegrade && render.video) {
    const degrade = {
      error: 'The provider refused the audio during rendering — the video re-rendered without sound using the muted source-video twin',
      status: 'healed',
      timing: stepTiming(new Date()),
    }
    await insertStep(passId, generationId, ++stepNo, 'audio_ref_degrade', degrade)
  }

  if (!render.video) return fail(render.code ?? `${render.stepType}_failed`, render.payload.error)

  // Step 10: the user's music or ambience laid on the render, when the brief asked for it.
  let final = render.video
  let overlay = null
  if (plan.audioOverlay) {
    overlay = await runAudioOverlay({
      video: render.video,
      videoUrl: render.renderedUrl!,
      audioUrl: audio!.url,
      audioSeconds: audio!.seconds,
      videoSeconds: video ? video.seconds : request.durationSeconds,
      // Without the video's own sound (no video, or its silent twin rendered), the track can only replace it.
      mix: decision?.mix === 'under' && keepsOwnSound && !render.audioDegrade ? 'under' : 'replace',
      briefQuote: decision?.brief_quote ?? '',
    })
    if (overlay.mixed) final = overlay.mixed
  }

  // The video's SEO, written like a still's from its prompt (gpt-4o-mini, priced in the spend), then the video
  // stored once with it and Mina's credit written in: the mixed one, or the render as it came.
  const { seo, spend: seoSpend } = await writeSeo(
    passId,
    generationId,
    motion_prompt,
    { aspectRatio: renderRatio ?? request.aspectRatio, platform: request.platform },
    video ? video.seconds : request.durationSeconds,
  )
  spend.seo = seoSpend
  const { url: videoUrl, provenance } = await storeVideo(final, seo, `${R2_VIDEOS_PREFIX}/${generationId}_${Date.now()}`)
  if (overlay) {
    if (overlay.mixed) overlay.payload.output = { final_url: videoUrl }
    await insertStep(passId, generationId, ++stepNo, 'audio_overlay', overlay.payload)
  }

  // The video exists by now, so a failed update here is only logged: no refund.
  await updateGeneration(generationId, {
    mg_status: 'done',
    mg_mma_status: 'done',
    mg_prompt: motion_prompt,
    mg_output_url: videoUrl,
    mg_meta: { seo, provenance },
    mg_cost_data: animateCostData(spend, cost, costRates()),
    mg_mma_vars: {
      ...prompted,
      outputs: {
        seedance_prediction_id: render.taskIds.at(-1),
        seedance_tasks: render.taskIds,
        rendered_video_url: render.renderedUrl,
        seedance_video_url: videoUrl,
      },
      meta: {
        ...prompted.meta,
        ...(render.audioDegrade && { audio_degrade: true, mina_notice: 'Your video finished without its original sound.' }),
      },
    },
  }).catch(logMmaError)
}

/**
 * Starts an Animate (video) generation: its rows and charge (`openGeneration`),
 * priced on the server from the lane, resolution and the length it will have, then its MMA steps.
 */
export async function startAnimateGeneration(
  userId: string,
  picked: AnimateGenerationRequest,
): Promise<StillGenerationResult> {
  // Charged and rendered for the length the video will really have, whatever the request's pill said.
  const request = { ...picked, durationSeconds: animateSeconds(picked) }
  const cost = animateCost(request.lane, request.resolution, request.durationSeconds)
  const { passId, generationId, sessionId, credits } = await openGeneration(userId, request, {
    cost,
    reason: 'mma_video',
    mode: 'video',
    contentType: 'video',
    sessionTitle: 'Video session',
    flow: 'video_animate',
  })

  // Started without waiting, like a still's: anything thrown is logged, the matcha refunded and the generation marked failed.
  // Every paid call is added to `spend` as it returns, for the generation's `mg_cost_data`.
  const spend: AnimateSpend = { gemini: [], scribe: [], claude: [], seo: null, seedance: [] }
  runAnimatePipeline(userId, passId, generationId, sessionId, request, cost, spend)
    .catch((error) => {
      logMmaError(error)
      return failGeneration(passId, generationId, cost, 'mma_pipeline_failed', (error as Error).message, animateCostData(spend, 0, costRates()))
    })
    .catch(logMmaError)

  return { generationId, credits }
}
