import { estimateCompressionTokens } from "../../services/compression/stats.js";
import { sanitizeIdentity } from "../../services/identitySanitizer.js";
import { injectCaveman } from "../../rtk/caveman.js";
import { injectPonytail } from "../../rtk/ponytail.js";
import { injectCustomPrompt } from "../../rtk/customPrompt.js";
import { compressWithPxpipe, normalizePxpipeResult } from "../../rtk/pxpipe.js";
import { runCompressionSeam } from "./compressionHook.js";
import { shouldProtectCachedPrefix } from "../../config/promptCacheProviders.js";
import { isOpenRouterAnthropicModel } from "../../translator/concerns/openrouterAnthropicCache.js";
import { hasMediaBlocks } from "../../translator/concerns/modality.js";
import { normalizeContextBudgetConfig } from "../../services/compression/adaptiveCompression/types.js";
import { FORMATS } from "../../translator/formats.js";
import { isString } from "../../utils/typeChecks.js";
import { isCursorProvider } from "../../providers/cursorProviders.js";
import { formatHeadroomLog, formatHeadroomSizeLog, classifyHeadroomDiagnostic } from "../../rtk/headroom.js";
import { salvageOrphanedToolResults, fixMissingToolResponses } from "../../translator/concerns/toolCall.js";
import { normalizeClaudeAssistantTail } from "../../translator/concerns/claudeAssistantTail.js";
import { estimateTokens } from "../countTokensCore.js";
import { runCompressionStage } from "../../services/compression/stage.js";
import { compressMessages } from "../../rtk/index.js";

/**
 * Run RTK in place. With `gate` set (an rtk compression-stack step), a result
 * that fails the fidelity gate is rolled back in place (same object identity)
 * and reports no stats.
 */
export function compressRtkGated(target, enabled, gate, log) {
  if (!enabled) return null;
  return runCompressionStage(target, (working) => compressMessages(working, true), { id: "rtk", gate, log });
}

/**
 * Final-body request savers, executed once at the original dispatch boundary.
 * Reads the explicit per-request context below; callbacks and logging retain their
 * original order. Mutates the body in place and returns every binding consumed by
 * later cache anchoring, telemetry and response handling. No host runtime import.
 * @param {object} context - Request body, resolved policy, capabilities and callbacks.
 * @returns {Promise<object>} Final body, summary and compression telemetry.
 */
export async function applyRequestSavers({
  translatedBody,
  provider,
  preTranslateRtk,
  runRtk,
  rtkGate,
  log,
  headroomStats,
  headroomDiagnostics,
  onHeadroomEvent,
  cleanModel,
  headroomDurationMs,
  tokenSaverEnabled,
  headroomEnabled,
  compressionEnabled,
  compressionAdaptive,
  compressionEngines,
  runHeadroom,
  finalFormat,
  sourceFormat,
  effectiveModelCapabilities,
  compressionFidelityGate,
  executor,
  requestContext,
  cavemanEnabled,
  cavemanLevel,
  ponytailEnabled,
  ponytailLevel,
  customPromptEnabled,
  customPrompt,
  comboPrompts,
  pxpipeEnabled,
  cleanUpstreamModel,
  pxpipeMinChars,
  pxpipeTimeoutMs,
  pxpipeTransform,
  pxpipeAllowedModels,
  onPxpipeEvent,
}) {
  // Token-saver summary parts, printed as one "⚙" line at the end (only active ones)
  const xf = [];

  // RTK: compress tool_result content. Skipped when already compressed
  // pre-translate above (cursor) so a retry never double-compresses a body.
  const rtkStats = isCursorProvider(provider) ? preTranslateRtk : compressRtkGated(translatedBody, runRtk, rtkGate, log);
  if (rtkStats?.hits?.length) {
    const saved = rtkStats.bytesBefore - rtkStats.bytesAfter;
    const pct = rtkStats.bytesBefore > 0 ? (saved / rtkStats.bytesBefore * 100).toFixed(0) : "0";
    xf.push(`RTK −${saved}B(${pct}%)`);
  }

  if (headroomStats) {
    const before = headroomStats.tokens_before || 0;
    const after = headroomStats.tokens_after || 0;
    const delta = headroomStats.tokens_saved || 0;
    const pct = before > 0 ? (delta / before * 100).toFixed(1) : "0";
    xf.push(`HEADROOM −${delta}tok(${pct}%)`);
    log?.info?.("HEADROOM", formatHeadroomLog(headroomStats));
    log?.info?.("HEADROOM", formatHeadroomSizeLog(headroomDiagnostics));
    try {
      onHeadroomEvent?.({
        provider,
        model: cleanModel,
        applied: true,
        tokensBefore: before,
        tokensAfter: after,
        tokensSaved: delta,
        bodyBytesBefore: headroomDiagnostics?.before?.bodyBytes || 0,
        bodyBytesAfter: headroomDiagnostics?.after?.bodyBytes || 0,
        messageBytesBefore: headroomDiagnostics?.before?.messageBytes || 0,
        messageBytesAfter: headroomDiagnostics?.after?.messageBytes || 0,
        durationMs: headroomDurationMs
      });
    } catch {/* stats must not break requests */}
  } else if (tokenSaverEnabled && headroomEnabled) {
    const hrDiagnostic = classifyHeadroomDiagnostic(headroomDiagnostics, headroomStats, headroomEnabled);
    log?.warn?.("HEADROOM", `skipped: ${headroomDiagnostics.reason || "compression unavailable"}${headroomDiagnostics.endpoint ? ` (${headroomDiagnostics.endpoint})` : ""}`);
    try {
      onHeadroomEvent?.({
        provider,
        model: cleanModel,
        applied: false,
        reason: hrDiagnostic,
        durationMs: headroomDurationMs
      });
    } catch {/* stats must not break requests */}
  }

  // Compression engine stack (F-1b): runs AFTER rtk/headroom, BEFORE salvage/caveman/pxpipe.
  // Single execution path: runCompressionSeam owns plan derivation + per-engine
  // fail-open and reports which engines actually compressed plus overall savings
  // as a response-header value. Catastrophic seam failure restores the pre-stack
  // snapshot and emits no header. Fail-open throughout.
  let compressionHeaderValue = null;
  let compressionStats = null;
  // The stack's own savings (per-step breakdown + overall delta). Additive:
  // the key is absent unless the stack actually credited a step.
  let compressionStackStats;
  if (tokenSaverEnabled && compressionEnabled) {
    const adaptiveBudget = normalizeContextBudgetConfig(compressionAdaptive);
    const preStackSnapshot = structuredClone(translatedBody);
    try {
      const estimatedTokens = estimateTokens(translatedBody);
      const { body: compressedBody, headerValue, stackStats } = await runCompressionSeam(translatedBody, undefined, {
        enabled: true,
        engines: compressionEngines ?? {},
        // The resolved outgoing format disambiguates minimal Claude and OpenAI bodies.
        applyOpts: {
          ...adaptiveBudget, rtkApplied: runRtk, headroomApplied: runHeadroom, format: finalFormat, sourceFormat,
          cachedPrefix: shouldProtectCachedPrefix({
            provider, format: finalFormat, estimatedTokens,
            contextWindow: effectiveModelCapabilities.contextWindow
          })
        },
        fidelityGate: { textInvariants: compressionFidelityGate === true },
        protectCachedPrefix: isOpenRouterAnthropicModel(provider, cleanModel),
        adaptive: {
          ...adaptiveBudget,
          estimatedTokens,
          // Unknown (null) limit -> resolver skips adaptive; it never claims fit.
          modelContextLimit: effectiveModelCapabilities.contextWindow,
          // Output reserve of the RESOLVED model: the request's own cap clamped to
          // the model maxOutput, else the operator/documented default; 0 falls
          // back to adaptiveBudget.outputReserve inside computeTarget.
          requestMaxTokens: executor.resolveEffectiveOutputReservation?.(translatedBody, {
            ...requestContext, modelCapabilities: effectiveModelCapabilities
          }) || null
        },
        log
      });
      translatedBody = compressedBody;
      if (headerValue) {
        compressionHeaderValue = headerValue;
        const tokensBefore = estimateCompressionTokens(preStackSnapshot);
        const tokensAfter = estimateCompressionTokens(compressedBody);
        compressionStats = { tokensBefore, tokensAfter, tokensSaved: Math.max(0, tokensBefore - tokensAfter) };
        compressionStackStats = stackStats || undefined;
        xf.push(`COMPRESS:${headerValue}`);
      }
    } catch (err) {
      translatedBody = preStackSnapshot;
      log?.warn?.("COMPRESS", `stack failed, passthrough: ${err?.message || err}`);
    }
  }

  // Re-run salvage + fixMissing after RTK/Headroom compression — both
  // compressors can remove assistant turns containing tool_calls, which would
  // otherwise leave dangling tool results that strict providers reject with 400.
  // Salvage first (fold orphan text), then fixMissing (re-insert empty results
  // for any call that lost its response) to restore the tool-pairing invariant.
  salvageOrphanedToolResults(translatedBody);
  fixMissingToolResponses(translatedBody);
  if (finalFormat === FORMATS.CLAUDE) translatedBody = normalizeClaudeAssistantTail(translatedBody);

  // Behavioral style prompts are skipped when the request carries media: on
  // susceptible models a terse/style system prompt measurably degrades multimodal
  // grounding, and the saving is not worth a wrong answer about an image. Text-only
  // requests keep the full token-saver behavior.
  const carriesMedia = hasMediaBlocks(translatedBody);

  // Caveman: inject terse-style system prompt
  if (tokenSaverEnabled && cavemanEnabled && cavemanLevel && !carriesMedia) {
    const applied = runCompressionStage(translatedBody, (working) => {
      injectCaveman(working, finalFormat, cavemanLevel);
      return true;
    }, { id: "caveman-prompt", gate: { additive: true }, log });
    if (applied) xf.push(`CAVEMAN-PROMPT:${cavemanLevel}`);
  }

  // Ponytail: inject lazy-senior-dev system prompt
  if (tokenSaverEnabled && ponytailEnabled && ponytailLevel && !carriesMedia) {
    const applied = runCompressionStage(translatedBody, (working) => {
      injectPonytail(working, finalFormat, ponytailLevel);
      return true;
    }, { id: "ponytail-prompt", gate: { additive: true }, log });
    if (applied) xf.push(`PONYTAIL:${ponytailLevel}`);
  }

  // Kiro stores instructions as a prefix in user content. Inject the global
  // and combo instructions together there to retain outer-to-inner order.
  const globalPrompt = tokenSaverEnabled && customPromptEnabled && isString(customPrompt) && customPrompt.trim() ? customPrompt : "";
  const kiroCombined = (finalFormat === FORMATS.KIRO || isString(translatedBody.conversationState?.currentMessage?.userInputMessage?.content)) && globalPrompt && comboPrompts.length;
  if (globalPrompt && !kiroCombined && runCompressionStage(translatedBody, (working) => injectCustomPrompt(working, finalFormat, globalPrompt), { id: "custom-prompt", gate: { additive: true }, log })) {
    xf.push(`CUSTOMPROMPT:${globalPrompt.trim().length}c`);
  }
  // Configured combo instructions are routing policy, independent of savers.
  if (comboPrompts.length) {
    runCompressionStage(translatedBody, (working) => injectCustomPrompt(working, finalFormat, [...(kiroCombined ? [globalPrompt] : []), ...comboPrompts].join("\n\n")), { id: "combo-prompt", gate: { additive: true }, log });
  }

  // PXPIPE: image bulky context (Claude-format bodies only), last saver before dispatch
  let pxpipeSummary = null;
  if (tokenSaverEnabled && pxpipeEnabled) {
    const pxpipeDiagnostics = {};
    const pxpipeResult = normalizePxpipeResult(await runCompressionStage(translatedBody, (working) => compressWithPxpipe(working, {
      enabled: true, format: finalFormat, model: cleanUpstreamModel,
      minChars: pxpipeMinChars, timeoutMs: pxpipeTimeoutMs, transform: pxpipeTransform,
      diagnostics: pxpipeDiagnostics, allowedModels: pxpipeAllowedModels
    }), { id: "pxpipe", gate: { textInvariants: compressionFidelityGate === true }, log, resultBody: (result, working) => result.body ?? working }), pxpipeDiagnostics);
    pxpipeSummary = pxpipeResult.summary;
    if (pxpipeSummary?.applied) xf.push(`PXPIPE:${pxpipeSummary.imageCount}img`);
    try {onPxpipeEvent?.({ provider, model: cleanModel, ...pxpipeSummary });} catch {/* stats must not break requests */}
  }

  // Re-salvage + re-fix after PXPIPE in case compression removed assistant/tool turns.
  salvageOrphanedToolResults(translatedBody);
  fixMissingToolResponses(translatedBody);

  // Opt-in (DURINDOOR_SANITIZE_IDENTITY=1): neutralise harness names in system text and tool descriptions.
  {
    const sanitized = sanitizeIdentity(translatedBody);
    if (sanitized !== translatedBody) {
      translatedBody = sanitized;
      xf.push("IDENTITY");
    }
  }

  const savers = {
    translatedBody,
    xf,
    rtkStats,
    compressionHeaderValue,
    compressionStats,
    pxpipeSummary
  };
  // Absent unless the stack credited a step, so the previous return shape
  // (and its consumers) are untouched when no stack ran.
  if (compressionStackStats) savers.compressionStackStats = compressionStackStats;
  return savers;
}
