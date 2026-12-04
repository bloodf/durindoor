import { validateSearchRoute } from "../../translator/concerns/searchRouting.js";
import { chatbotRequest as validateNlpCloudRequest } from "../../executors/nlpcloud.js";
import { validateInputAudio } from "../../translator/validate.js";
import { createRequestLogger } from "../../utils/requestLogger.js";
import { sanitizeErrorMessage } from "../../utils/error.js";
import { HTTP_STATUS } from "../../config/runtimeConfig.js";
import { FORMATS } from "../../translator/formats.js";
import { PROVIDERS } from "../../config/providers.js";
import { maskRequestContent, normalizeMaskingMode } from "../../services/contentMasking.js";
import { stripUnsupportedModalities, hasMediaBlocks } from "../../translator/concerns/modality.js";
import { prefetchRemoteImages } from "../../translator/concerns/prefetch.js";
import { getNodeReportedModalities, hasStripEligibleMedia, withNodeModalities } from "../../providers/nodeModalities.js";
import { ensureToolCallIds, salvageOrphanedToolResults, fixMissingToolResponses } from "../../translator/concerns/toolCall.js";
import { isObject } from "../../../src/shared/utils/typeChecks.js";

/**
 * Ingress normalization, moved from runChatCore with request-local state only.
 * Closure inputs: body, contentMasking, clientRawRequest, log, finishTimeline,
 * createErrorResult, sourceFormat, targetFormat, cleanModel, stream, provider,
 * cleanUpstreamModel, credentials, passthrough, effectiveModelCapabilities,
 * buildChatProxyOptions, abortSignal. Imported helpers/constants stay imports.
 * Local-only state: maskingMode, clientLogBody, maskingConfig, masked, summary,
 * searchError, inputAudioError, caps, probeProxyOptions, image target and count.
 * Live outputs: body (reassigned/mutated), credentials.rawHeaders (mutated),
 * reqLogger (created). No other closure value is reassigned.
 * Returns the replaced body and request logger; media/tool repairs mutate body
 * in place and rawHeaders is assigned on the supplied credentials. Early results
 * preserve the caller's timeline/error callbacks and stop the remaining stages.
 * Runtime-dependent behavior stays injected through those callbacks.
 *
 * @param {object} context - Per-request values and host callbacks.
 * @returns {Promise<object>} { body, reqLogger } or { result } for an early exit.
 */
export async function normalizeIngressRequest({
  body, contentMasking, clientRawRequest, log, finishTimeline, createErrorResult,
  sourceFormat, targetFormat, cleanModel, stream, provider, cleanUpstreamModel,
  credentials, passthrough, effectiveModelCapabilities, buildChatProxyOptions, abortSignal
}) {
  // Opt-in PII / credential masking (#1112) on the source body, before request
  // logging and any translation, so neither disk logs nor any provider format
  // see the originals. Logs counts per type only, never the matched values.
  // Not affected by the token-saver bypass header: it is a data-protection
  // control, not a saver. Mask mode fails CLOSED: if masking throws, the
  // request is rejected rather than sent unmasked; warn mode fails open.
  const maskingMode = normalizeMaskingMode(contentMasking?.mode);
  if (contentMasking?.mode && !maskingMode) {
    log?.warn?.("MASKING", "unknown contentMasking.mode; masking is off (use off, warn or mask)");
  }
  let clientLogBody = clientRawRequest?.body;
  if (maskingMode === "warn" || maskingMode === "mask") {
    try {
      const maskingConfig = { ...contentMasking, mode: maskingMode };
      const masked = maskRequestContent(body, maskingConfig);
      if (masked.total > 0) {
        body = masked.body;
        const summary = Object.entries(masked.counts).map(([k, n]) => `${k}:${n}`).join(",");
        log?.warn?.("MASKING", `${maskingMode === "mask" ? "masked" : "detected"} ${masked.total} (${summary})`);
      }
      if (maskingMode === "mask" && clientLogBody && isObject(clientLogBody)) {
        clientLogBody = maskRequestContent(clientLogBody, maskingConfig).body;
      }
    } catch (e) {
      log?.warn?.("MASKING", `failed: ${sanitizeErrorMessage(e?.message)}`);
      if (maskingMode === "mask") {
        finishTimeline("error", "error", "content masking failed");
        return { result: createErrorResult(500, "Content masking failed; request not sent") };
      }
    }
  }

  const reqLogger = await createRequestLogger(sourceFormat, targetFormat, cleanModel);
  if (clientRawRequest) reqLogger.logClientRawRequest(clientRawRequest.endpoint, clientLogBody, clientRawRequest.headers);
  reqLogger.logRawRequest(body);
  log?.debug?.("FORMAT", `${sourceFormat} → ${targetFormat} | stream=${stream}`);

  const searchError = validateSearchRoute(body, sourceFormat, targetFormat, provider);
  if (searchError) {
    finishTimeline("error", "error", searchError);
    return { result: createErrorResult(HTTP_STATUS.BAD_REQUEST, searchError) };
  }

  // Validate before generic modality stripping can discard unsupported inputs.
  if (provider === "nlpcloud" && (hasMediaBlocks(body) || body?.tools?.length || body?.functions?.length)) {
    finishTimeline("error", "error", "NLP Cloud supports text conversations only");
    return { result: createErrorResult(HTTP_STATUS.BAD_REQUEST, "NLP Cloud supports text conversations only") };
  }
  if (provider === "nlpcloud" && sourceFormat === FORMATS.OPENAI) {
    try { validateNlpCloudRequest(body, stream); }
    catch (error) {
      finishTimeline("error", "error", error.message);
      return { result: createErrorResult(HTTP_STATUS.BAD_REQUEST, error.message) };
    }
  }

  // Reject unsupported original audio before modality stripping replaces it with text.
  const inputAudioError = validateInputAudio(body, sourceFormat, targetFormat, cleanUpstreamModel);
  if (inputAudioError) {
    finishTimeline("error", "error", inputAudioError);
    return { result: createErrorResult(HTTP_STATUS.BAD_REQUEST, inputAudioError) };
  }

  // Expose raw client headers to translators/executors for session-id resolution
  if (credentials) credentials.rawHeaders = clientRawRequest?.headers || {};

  // Auto-strip media blocks the model can't read (vision/audio/pdf) before translation.
  if (!passthrough) {
    let caps = effectiveModelCapabilities;
    // A user-defined compatible node knows its own models better than the static
    // name tables: when the request carries media that would be stripped, let
    // guarded, connection-scoped node discovery turn support back on (#5818).
    if ((caps.vision === false || caps.audioInput === false || caps.pdf === false) && hasStripEligibleMedia(body)) {
      const probeProxyOptions = buildChatProxyOptions(credentials);
      caps = withNodeModalities(caps, await getNodeReportedModalities(provider, cleanModel, credentials, {
        proxyOptions: probeProxyOptions,
        signal: abortSignal
      }));
    }
    if (stripUnsupportedModalities(body, sourceFormat, caps)) {
      log?.debug?.("MODALITY", `stripped unsupported media for ${provider}/${cleanModel}`);
    }
    // Convert remote image URLs to base64 for targets that can't fetch URLs.
    try {
      const claudeImagesRequireBase64 = PROVIDERS[provider]?.quirks?.claudeImagesRequireBase64 ||
      provider === "ollama" ||
      provider === "ollama-local";
      const imageTargetFormat = claudeImagesRequireBase64 &&
      targetFormat === FORMATS.CLAUDE ?
      FORMATS.OLLAMA :
      targetFormat;
      const n = await prefetchRemoteImages(body, sourceFormat, imageTargetFormat, { signal: abortSignal });
      if (n > 0) log?.debug?.("MODALITY", `prefetched ${n} remote image(s) for ${targetFormat}`);
    } catch (e) {
      if (e?.name === "AbortError" || abortSignal?.aborted) {
        finishTimeline("aborted", "abort", "image prefetch aborted");
        return { result: createErrorResult(499, "Request aborted") };
      }
      log?.warn?.("MODALITY", `image prefetch failed: ${sanitizeErrorMessage(e?.message)}`);
    }
  }

  // Salvage orphaned tool results before translation so the translator never
  // sees stale call_id references that client-side history truncation left
  // behind. Salvage folds orphan text into user text (non-lossy) rather than
  // deleting it, preserving Kiro's orphan-salvage semantics. Runs
  // unconditionally: salvage understands messages[] and contents[].
  /**
   * decolua/9router#3369: resolve missing result IDs before orphan salvage and
   * response repair; otherwise those passes demote or replace real output.
   */
  // targetFormat lets a target that validates its own tool-call arguments
  // (e.g. CommandCode) keep rejecting malformed JSON instead of having it
  // silently coerced to "{}" before its own translator ever sees it.
  ensureToolCallIds(body, targetFormat);
  salvageOrphanedToolResults(body);
  fixMissingToolResponses(body);

  return { body, reqLogger };
}
