// F-1b compression seam — single execution path for the chatCore engine loop.
//
// Static-imports the F-1a compression service and registers builtin engines at
// module init (registerBuiltinEngines() is synchronous + idempotent). The
// disabled request path is preserved behaviorally: cfg.enabled !== true returns
// { body, headerValue: null } BEFORE any engine is resolved or applied, so the
// body reference is untouched even though the module graph is loaded.
//
// Production contract:
//   deriveDefaultPlan(engines, masterEnabled) -> { mode, stackedPipeline }
//   resolveAdaptivePlan({ basePlan, estimatedTokens, modelContextLimit, requestMaxTokens, config })
//      -> { plan: { mode, stackedPipeline }, telemetry }
//   planToEngineIds(planOrWrapper) -> string[]   (handles stacked + single-mode reverse map)
//   isEngineAvailable(id) -> boolean
//   getEngine(id).apply(body, { config, stepConfig }) -> Promise<{ body, compressed, stats }>
//   Engines NEVER mutate the caller's body (contract): per-step rollback and the
//   fidelity gate compare against stepInput, so an in-place mutation would defeat
//   both. The offline eval (eval/runFidelityEval.js) flags "input-mutated".
//   getEngine throws on unknown ids.
//
// Returns { body, headerValue, stackStats }:
//   - body: possibly-compressed body; original reference on disabled/no-op.
//   - headerValue: string for the X-DurinDoor-Compression response header when at
//     least one engine actually compressed (result.compressed === true) and the
//     final body differs from the input; otherwise null. Format:
//       "<engineId>[,<engineId>...]|<overallSavingsPercent>%"
//     overallSavingsPercent is computed from the stack INPUT vs final OUTPUT
//     token estimate (NOT a sum of per-engine percentages), rounded to 2 dp.
//   - stackStats: the stack's savings, or null when no step was credited:
//       { engines, steps, tokensBefore, tokensAfter, tokensSaved, savingsPercent }
//     `steps` holds one entry per credited engine with that step's own token
//     savings, so the caller can report WHERE the stack saved. Additive:
//     `body` and `headerValue` keep their existing contract.
//
// `deps` is an optional DI override used ONLY by tests/embedding hosts. When
// present it substitutes the real functions; production uses the static imports.

import {
  getEngine as realGetEngine,
  isEngineAvailable as realIsEngineAvailable,
  planToEngineIds as realPlanToEngineIds,
  registerBuiltinEngines } from
"../../services/compression/index.js";
import { deriveDefaultPlan as realDeriveDefaultPlan } from "../../services/compression/deriveDefaultPlan.js";
import { resolveAdaptivePlan as realResolveAdaptivePlan } from "../../services/compression/adaptiveCompression/resolveAdaptivePlan.js";
import { estimateCompressionTokens } from "../../services/compression/stats.js";
import { runCompressionStage } from "../../services/compression/stage.js";
import { isObject } from "../../utils/typeChecks.js";
import { serializeCachedPrefix } from "../../translator/concerns/openrouterAnthropicCache.js";

try {
  registerBuiltinEngines();
} catch {

  // Registration must never break module load; getEngine self-registers on demand too.
}
/**
 * Per-engine options from the trusted compressionEngines settings map (e.g. lite
 * truncateToolResults / maxToolLength). Only keys the engine declares in
 * getConfigSchema() are forwarded, and the result must pass the engine's
 * validateConfig(); any invalid option drops them all with a warning.
 *
 * `enabled` is a planner toggle and is forwarded only to headroom, whose own
 * configuration gate requires boolean `enabled: true` plus a non-empty `url`
 * (compressionEngines.headroom = { enabled, url }) both to count toward the
 * adaptive budget and to call the proxy (#2289). Other engines never receive
 * it, so an adaptive ladder step still runs when its map toggle is off.
 */
function engineStepOptions(engine, entry, log) {
  if (!isObject(entry) || !entry) return {};
  const declared = new Set((engine.getConfigSchema?.() ?? []).map((f) => f?.key).filter((k) => k && (k !== "enabled" || engine.id === "headroom")));
  const options = Object.fromEntries(Object.entries(entry).filter(([key]) => declared.has(key)));
  if (Object.keys(options).length === 0) return {};
  const verdict = engine.validateConfig?.(options);
  if (verdict && verdict.valid === false) {
    log?.warn?.("COMPRESS", `engine ${engine.id} options ignored: ${(verdict.errors || []).join("; ")}`);
    return {};
  }
  return options;
}

function bodyFormat(body) {
  if (Array.isArray(body?.contents)) return "gemini";
  if (body?.conversationState || body?.conversation_state) return "kiro";
  if (body?.anthropic_version || (Array.isArray(body?.messages) && body?.max_tokens !== undefined && (body?.system !== undefined || body?.stop_sequences !== undefined))) return "claude";
  return "openai";
}

/**
 * Per-step savings of one credited stack step.
 *
 * The engine's own stats are the source of truth (originalTokens /
 * compressedTokens); a step whose engine reports no stats falls back to the
 * token estimate of its input/output bodies.
 */
function describeStackStep(engine, input, output, stats) {
  const tokensBefore = Number.isFinite(stats?.originalTokens) ? stats.originalTokens : estimateCompressionTokens(input);
  const tokensAfter = Number.isFinite(stats?.compressedTokens) ? stats.compressedTokens : estimateCompressionTokens(output);
  return {
    engine,
    tokensBefore,
    tokensAfter,
    tokensSaved: Math.max(0, tokensBefore - tokensAfter),
    savingsPercent: tokensBefore > 0 ? Math.round((tokensBefore - tokensAfter) / tokensBefore * 10000) / 100 : 0
  };
}

/**
 * Run the compression engine loop.
 *
 * @param {object} body translatedBody (final provider shape)
 * @param {object} [deps] optional DI override { isEngineAvailable, getEngine,
 *        deriveDefaultPlan, resolveAdaptivePlan, planToEngineIds } (tests only)
 * @param {object} cfg  { enabled, engines, applyOpts, adaptive, fidelityGate, log }
 *        applyOpts.headroomApplied / rtkApplied: true when the dedicated stage
 *        already handled this request (including skip/rollback), so the stack
 *        must not retry it.
 *        fidelityGate: { textInvariants?: boolean } — protected blocks (tool
 *        schemas, media, signatures, error results, instructions, fenced code)
 *        are always gated per step; textInvariants adds the opt-in number /
 *        URL / JSON-key / negation checks. A failing step is rolled back.
 *        protectCachedPrefix: true (OpenRouter anthropic/* only) rolls back any
 *        step that rewrites the cached prefix (tools + messages through the last
 *        cache_control marker), so a prompt-cache hit is never invalidated.
 * @returns {Promise<{body: object, headerValue: string|null, stackStats: object|null}>}
 */
export async function runCompressionSeam(body, deps, cfg = {}) {
  const none = { body, headerValue: null, stackStats: null };
  if (!cfg?.enabled) return none; // disabled: never touch engines

  const isEngineAvailable = deps?.isEngineAvailable ?? realIsEngineAvailable;
  const getEngine = deps?.getEngine ?? realGetEngine;
  const deriveDefaultPlan = deps?.deriveDefaultPlan ?? realDeriveDefaultPlan;
  const resolveAdaptivePlan = deps?.resolveAdaptivePlan ?? realResolveAdaptivePlan;
  const planToEngineIds = deps?.planToEngineIds ?? realPlanToEngineIds;

  let engineIds;
  let stepById = {};
  let overAdaptiveTarget = false;
  try {
    const basePlan = deriveDefaultPlan(cfg.engines || {}, true);
    const adaptive = cfg.adaptive || {};
    // Forward the FULL adaptive config when a mode is supplied so computeTarget()
    // sees every budget field it dereferences (outputReserve/safetyMargin/pct/
    // absoluteBudget). mode:"off" short-circuits the resolver before any of
    // those reads, so a bare { mode:"off" } stays safe for the non-adaptive path.
    const config = adaptive.mode ?
    { policy: "default", ...adaptive } :
    { mode: "off" };
    const resolved = resolveAdaptivePlan({
      basePlan,
      estimatedTokens: adaptive.estimatedTokens ?? 0,
      modelContextLimit: adaptive.modelContextLimit ?? 0,
      requestMaxTokens: adaptive.requestMaxTokens ?? 0,
      config,
      // Credit only engines that will actually do work on this request: an
      // unconfigured engine (headroom without a proxy URL) or RTK that already
      // ran at its dedicated position would otherwise claim a fit for free.
      isAvailable: (id) => {
        if (!isEngineAvailable(id)) return false;
        if (id === "rtk" && cfg.applyOpts?.rtkApplied === true) return false;
        if (id === "headroom" && cfg.applyOpts?.headroomApplied === true) return false;
        const engine = getEngine(id);
        return engine.isConfigured?.({ config: cfg.applyOpts || {}, stepConfig: engineStepOptions(engine, cfg.engines?.[id]) }) ?? true;
      }
    });
    const plan = resolved?.plan ?? resolved ?? basePlan;
    const t = resolved?.telemetry;
    if (t) {
      overAdaptiveTarget = t.headroomBefore < 0;
      cfg.log?.debug?.("COMPRESS", `adaptive ${t.policy} target=${t.target} headroom=${t.headroomBefore}->${t.headroomAfter} stages=${t.stagesApplied.join(",") || "none"} fit=${t.fit}`);
    }
    engineIds = planToEngineIds(plan);
    for (const step of plan?.stackedPipeline || []) {
      if (step && step.engine) stepById[step.engine] = step;
    }
  } catch (e) {
    cfg.log?.warn?.("COMPRESS", `plan derivation failed, body unchanged: ${e?.message || e}`);
    return none; // planning failed -> fail-open
  }

  if (!Array.isArray(engineIds) || engineIds.length === 0) return none; // nothing to run

  const inputTokens = estimateCompressionTokens(body);
  const inputSerialized = JSON.stringify(body);

  // Per-engine fail-open: availability check + dispatch + apply are wrapped together,
  // so an unknown/unavailable id (getEngine throws) or a throwing apply rolls back
  // ONLY this step and the loop continues.
  let working = body;
  const compressedEngineIds = [];
  const stepStats = [];
  for (const id of engineIds) {
    const stepInput = working;
    try {
      if (id === "headroom" && cfg.applyOpts?.headroomApplied === true) continue;
      if (id === "rtk" && cfg.applyOpts?.rtkApplied === true) continue;
      if (!isEngineAvailable(id)) continue; // unavailable -> skip, keep stepInput
      // Always forward stepConfig per contract {config, stepConfig}. Stacked steps
      // carry the real planner step (with intensity); single-mode plans have an
      // empty stackedPipeline, so synthesize a minimal {engine} step.
      const engine = getEngine(id);
      const step = { ...engineStepOptions(engine, cfg.engines?.[id], cfg.log), ...(stepById[id] ?? { engine: id }) };
      const format = cfg.applyOpts?.format ?? bodyFormat(working);
      if (id === "headroom") step.format = format;
      const engineConfig = { format, ...(cfg.applyOpts || {}) };
      // An adaptive input budget may be tighter than the raw context window.
      if (id === "lite" && overAdaptiveTarget) engineConfig.cachedPrefix = false;
      const opts = {
        config: engineConfig,
        stepConfig: step
      };
      const prefixBefore = cfg.protectCachedPrefix === true ? serializeCachedPrefix(stepInput) : null;
      // Isolate every engine even if an implementation violates its no-mutation contract.
      const stepOutput = structuredClone(stepInput);
      const res = await runCompressionStage(stepOutput, async (isolated) => {
        const result = await engine.apply(isolated, opts);
        if (!result || !isObject(result) || !result.body || !isObject(result.body)) {
          throw new Error(`engine ${id} returned malformed result`);
        }
        if (prefixBefore !== null && prefixBefore !== serializeCachedPrefix(result.body)) {
          throw new Error("cached prompt prefix would change");
        }
        return result;
      }, { id, gate: cfg.fidelityGate, log: cfg.log, resultBody: (result) => result.body });
      if (!res) continue;
      const stepOutSerialized = JSON.stringify(stepOutput);
      working = stepOutput;
      // Credit the engine only when it BOTH reports compression AND actually
      // changed this step's body. A compressed:true no-op clone must not be
      // advertised, and the engine must not appear in the header list.
      if (res.compressed === true && stepOutSerialized !== JSON.stringify(stepInput)) {
        compressedEngineIds.push(id);
        // The step's own savings: the hook knows them per engine, so it keeps
        // them for the telemetry report (the header value stays unchanged).
        stepStats.push(describeStackStep(id, stepInput, stepOutput, res.stats));
      }
    } catch (e) {
      cfg.log?.warn?.("COMPRESS", `engine ${id} failed, step rolled back: ${e?.message || e}`);
      working = stepInput; // roll back only this step; continue
    }
  }

  if (compressedEngineIds.length === 0) return none;

  // Require an actual content change: engines may return a fresh-but-identical
  // clone with compressed:true (no-op pass). Reference identity is not a signal.
  const outputSerialized = JSON.stringify(working);
  if (outputSerialized === inputSerialized) return none;

  const outputTokens = estimateCompressionTokens(working);
  const savingsPercent =
  inputTokens > 0 ? Math.round((inputTokens - outputTokens) / inputTokens * 10000) / 100 : 0;

  return {
    body: working,
    headerValue: `${compressedEngineIds.join(",")}|${savingsPercent}%`,
    // The stack's savings: credited steps, per-step savings and the overall
    // token delta (the same estimate the header percent is derived from).
    stackStats: {
      engines: [...compressedEngineIds],
      steps: stepStats,
      tokensBefore: inputTokens,
      tokensAfter: outputTokens,
      tokensSaved: Math.max(0, inputTokens - outputTokens),
      savingsPercent
    }
  };
}
