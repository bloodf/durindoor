import { stripRecognizedContextSuffix } from "./contextSuffix.js";
import { hasResponsesContentItem, isResponsesEnvelope, isResponsesReceipt } from "../utils/responsesContent.js";
import { copyServedRouteProvenance, readServedRouteProvenance, withRouteResponseHeaders } from "../utils/routeResponseHeaders.js";
import { annotateClientAdmissionFailure, copyClientAdmissionFailure } from "./operationalMetrics.js";
import { annotateDirectResponse, annotateComboResponse, stripLegacyRouteHeaders } from "./routeAttribution.js";
import REGISTRY from "../providers/registry/index.js";
/**
 * Shared combo (model combo) handling with fallback support
 */

import { createHash } from "node:crypto";
import { checkFallbackError, formatRetryAfter } from "./accountFallback.js";
import { isWrongModelError } from "../config/errorConfig.js";
import { errorResponse, unavailableResponse, getClientStatusFromError, sanitizeErrorMessage } from "../utils/error.js";
import { isLocalStreamLifecycleError, isRequestScopedStreamError } from "../utils/streamLifecycle.js";
import { hasTokenLimitCompletion } from "../utils/streamTerminal.js";
import { peekStreamForContent } from "../utils/streamContentPeek.js";
import { isUnavailableNotice } from "../utils/unavailableNotice.js";
import { getCapabilitiesForModel } from "../providers/capabilities.js";
import { filterByContextRequirements, sortByContextSize, validateContextRequirementsMembers } from "./combo/contextRequirements.js";
import { createAffinityRelease, preferCommittedMember, commitSuccessfulComboMember } from "./combo/affinity.js";
import { explicitConversationSeed } from "./combo/sessionAffinity.js";
import { normalizeStickyLimit, recordRoundRobinServed, hasWeightedRotation } from "./combo/rotation.js";
import { updateComboModelScore } from "./combo/scoring.js";
import { planComboModels } from "./combo/planning.js";
import { resolveReasoningBufferedMaxTokens } from "./reasoningTokenBuffer.js";
import { extractTextContent } from "../translator/formats/gemini.js";
import { ROLE, OPENAI_BLOCK } from "../translator/schema/index.js";
import { CLAUDE_BLOCK, RESPONSES_ITEM } from "../translator/schema/blocks.js";
import { OPENAI_FINISH, CLAUDE_STOP, GEMINI_CONTENT_FILTER_FINISH_REASONS } from "../translator/schema/finishReasons.js";
import { HTTP_STATUS } from "../config/runtimeConfig.js";
import { isAutoComboId, familyOfAutoId, resolveAutoCombo } from "./autoComboResolver.js";
import { classifyTier } from "./jevClassifier.js";
import { JEV_STATE_CHAR_BUDGET, JEV_TIER_TO_TASK_LEVEL } from "../config/jev.js";

// Hard capabilities = input modalities; missing one drops request data (e.g. image
// stripped). Must be prioritized. Soft (e.g. search) only degrades a feature.
import { isBoolean, isFunction, isNumber, isObject, isString } from "../utils/typeChecks.js";
import { isCustomProviderId } from "../utils/providerPrefix.js";
const HARD_CAPS = new Set(["vision", "pdf", "audioInput", "videoInput"]);

const SSE_CONTENT_TYPE = "text/event-stream";

// Bound for a plain-text (non-JSON) provider error message kept for the
// fallback classifier. The message is diagnostic context, never a payload.
const PLAIN_ERROR_TEXT_LIMIT = 500;
const CONNECTION_RECOVERY_MESSAGE = "Connection recovery in progress";

/** Statuses on which a wrong-model rejection lets the next combo member serve (upstream #4340). */
const MODEL_REJECTION_STATUSES = new Set([HTTP_STATUS.BAD_REQUEST, HTTP_STATUS.NOT_FOUND, HTTP_STATUS.GONE]);

/** True only for the local recovery admission response emitted by chat routing. */
export function isConnectionRecoveryDiagnostic(status, message) {
  return status === HTTP_STATUS.SERVICE_UNAVAILABLE && message === CONNECTION_RECOVERY_MESSAGE;
}

// HTTP-date allows IMF-fixdate and the two obsolete HTTP date formats.
const HTTP_DATE = /^(?:[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT|[A-Z][a-z]+, \d{2}-[A-Z][a-z]{2}-\d{2} \d{2}:\d{2}:\d{2} GMT|[A-Z][a-z]{2} [A-Z][a-z]{2} [ 0-9]\d \d{2}:\d{2}:\d{2} \d{4})$/;

function comboRetryAfter(response, legacyReset, now) {
  const header = response.headers?.get?.("retry-after")?.trim() || "";
  let reset = NaN;
  if (/^\d+$/.test(header)) {
    reset = now + Number(header) * 1000;
  } else if (HTTP_DATE.test(header)) {
    // The obsolete asctime format has an implicit GMT timezone.
    reset = Date.parse(header.endsWith(" GMT") ? header : `${header} GMT`);
  }
  if (reset >= now && Number.isFinite(new Date(reset).getTime())) return reset;
  const legacyIsTimestamp = isNumber(legacyReset) ||
    (isString(legacyReset) && (/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(legacyReset) || HTTP_DATE.test(legacyReset)));
  const legacyDeadline = legacyIsTimestamp ? new Date(legacyReset).getTime() : NaN;
  return legacyDeadline > now ? legacyDeadline : null;
}

function nonEmptyString(value) {
  return isString(value) && value.length > 0;
}

// Prefixes used when flattening tool turns into plain prose for panel models.
const TOOL_CALL_PREFIX = "[Called tools: ";
const TOOL_RESULT_PREFIX = "[Tool result: ";

// ─── Fingerprint account pin (#6696) ─────────────────────────────────────────
// The combo builder UI pins a specific account for fingerprint providers
// (mimocode/mcode/opencode) by encoding it as a composite model/connection id:
// `${realConnectionId}|fp|${fingerprint}`
// splitFingerprintPin parses that composite back into { realConnectionId,
// pinnedFingerprint } so the executor can resolve the exact account. Malformed
// (empty id or empty fingerprint) return null so callers fall through to the
// unpinned path unchanged — mirroring upstream splitFingerprintPin (#6696).
export const FP_PIN_SEPARATOR = "|fp|";

/** Set on a member's error response when the provider already accepted an async
 * job (#1085). Its outcome is unknown and it may still bill, so the combo returns
 * that response instead of starting a second billable job on the next member. */
export const ACCEPTED_JOB_HEADER = "x-durindoor-accepted-job";
// In-process marker: upstream response bodies and headers cannot impersonate local failures.
export const LOCAL_REQUEST_ERROR = Symbol("localRequestError");
export const LOCAL_POLICY_REJECTION = Symbol("localPolicyRejection");
// Reapply only locally recorded annotation arguments after an existing stream/header
// reconstruction. Upstream headers never seed this record or the foundation's WeakMap.
const responseRoutes = new WeakMap();
const RESPONSE_MARKERS = [
  LOCAL_REQUEST_ERROR, LOCAL_POLICY_REJECTION, Symbol.for("durindoor.localSchemaError"),
  "upstreamPartialOutput", "localAdmissionRejected", "localProgrammingError",
  "skipAntigravityTimeoutReplay", "claudeRequestScoped", "claudeFast",
];

function registryProvider(prefix) {
  if (!isString(prefix) || !prefix) return undefined;
  return REGISTRY.find((row) => row.id === prefix || row.alias === prefix || row.aliases?.includes(prefix));
}

/** Registry id, alias, or aliases name a public provider. Membership of
 * registry.models is not required: a canonical provider may serve a custom or
 * discovered model. A compatible-node id is not a public provider. A configured
 * prefix is public only when this call proved it for that node. Pins never qualify. */
function publicRouteModel(value) {
  if (!isString(value) || value.includes(FP_PIN_SEPARATOR)) return "unknown";
  const slash = value.indexOf("/");
  if (slash <= 0) return "unknown";
  const model = value.slice(slash + 1);
  if (!model || model.includes(FP_PIN_SEPARATOR)) return "unknown";
  const entry = registryProvider(value.slice(0, slash));
  return entry ? `${entry.id}/${model}` : "unknown";
}

function trustedPublicPrefix(prefix) {
  if (!isString(prefix) || !prefix || prefix.includes("/") || prefix.includes(FP_PIN_SEPARATOR)) return undefined;
  if (isCustomProviderId(prefix) || registryProvider(prefix)) return undefined;
  return prefix;
}

// The prefix is valid only for the private node it was proved against.
function boundPublicPrefix(provider, publicProvider) {
  if (!isCustomProviderId(provider)) return undefined;
  return trustedPublicPrefix(publicProvider);
}

function publicLeaf(provider, model, publicProvider) {
  const prefix = boundPublicPrefix(provider, publicProvider);
  if (prefix && isString(model) && model && !model.includes(FP_PIN_SEPARATOR)) return `${prefix}/${model}`;
  return publicRouteModel(`${provider}/${model}`);
}

function provenRequested(requestedModel, resolvedModel, publicProvider) {
  if (!isString(requestedModel) || !requestedModel || requestedModel.includes(FP_PIN_SEPARATOR)) return "unknown";
  const slash = requestedModel.indexOf("/");
  const prefix = slash > 0 ? requestedModel.slice(0, slash) : requestedModel;
  if (isCustomProviderId(prefix)) return "unknown";
  if (publicRouteModel(requestedModel) !== "unknown") return requestedModel;
  const trusted = trustedPublicPrefix(publicProvider);
  if (trusted && slash > 0 && prefix === trusted) {
    const model = requestedModel.slice(slash + 1);
    if (model && !model.includes(FP_PIN_SEPARATOR)) return requestedModel;
  }
  return resolvedModel !== "unknown" ? requestedModel : "unknown";
}

function copyRouteMarkers(source, target) {
  for (const key of RESPONSE_MARKERS) {
    const descriptor = Object.getOwnPropertyDescriptor(source, key);
    if (descriptor) Object.defineProperty(target, key, descriptor);
  }
  const routes = responseRoutes.get(source);
  if (routes) responseRoutes.set(target, routes);
  return copyClientAdmissionFailure(source, target);
}

function providerHeaderLeaks(header, resolvedModel) {
  if (!isString(header) || !header) return false;
  if (header.includes(FP_PIN_SEPARATOR) || isCustomProviderId(header)) return true;
  if (registryProvider(header)) return false;
  return resolvedModel === "unknown";
}

/** A pin, a private node id, or any non-registry qualified prefix must not be
 * republished. A registry-qualified name, or a bare local name with no
 * provider prefix, stays even when the attribution leaf is still unknown. */
function servedModelLeaks(served) {
  if (!isString(served) || !served || served === "unknown") return false;
  if (served.includes(FP_PIN_SEPARATOR)) return true;
  const slash = served.indexOf("/");
  const head = slash > 0 ? served.slice(0, slash) : served;
  if (isCustomProviderId(head)) return true;
  return slash > 0 && !registryProvider(head);
}

/** Drop unsafe served-model provenance. Remove a private provider header.
 * Keep a safe local served model, context window, and attempt count. */
function preparePublicResponse(response, provider, resolvedModel) {
  if (!(response instanceof Response)) return response;
  const served = readServedRouteProvenance(response)?.model;
  const servedHeader = response.headers.get("x-durindoor-model");
  const leakServed = servedModelLeaks(served);
  const leakHeader = servedModelLeaks(servedHeader);
  const providerHeader = response.headers.get("x-durindoor-provider");
  if (!leakServed && !leakHeader && !providerHeaderLeaks(providerHeader, resolvedModel)) return response;
  const headers = new Headers(response.headers);
  if (leakServed || leakHeader) headers.delete("x-durindoor-model");
  if (providerHeaderLeaks(providerHeader, resolvedModel)) {
    const slash = resolvedModel.indexOf("/");
    if (resolvedModel !== "unknown" && slash > 0) headers.set("x-durindoor-provider", resolvedModel.slice(0, slash));
    else headers.delete("x-durindoor-provider");
  }
  const wrapped = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
  if (!leakServed) copyServedRouteProvenance(response, wrapped);
  return copyRouteMarkers(response, wrapped);
}

function applyRoute(response, route) {
  return route.kind === "direct" ?
    annotateDirectResponse(route.identity, response) : annotateComboResponse(route.identity, response);
}

/** Preserve in-process failure ownership and trusted route composition, not Response internals. */
export function preserveRouteResponse(source, target) {
  if (source === target) return target;
  copyServedRouteProvenance(source, target);
  const routes = responseRoutes.get(source);
  if (routes) {
    for (const route of routes) target = applyRoute(target, route);
    responseRoutes.set(target, routes);
  }
  for (const key of RESPONSE_MARKERS) {
    const descriptor = Object.getOwnPropertyDescriptor(source, key);
    if (descriptor) Object.defineProperty(target, key, descriptor);
  }
  return copyClientAdmissionFailure(source, target);
}

function annotateRoute(response, route) {
  // The operator switch blocks new metadata. Forged legacy attribution still
  // comes off; this early return is the production path that reaches the strip.
  if (/^(?:0|false)$/i.test(process.env.DURINDOOR_ROUTE_HEADERS || "")) {
    const stripped = stripLegacyRouteHeaders(response);
    if (stripped === response) return response;
    for (const key of RESPONSE_MARKERS) {
      const descriptor = Object.getOwnPropertyDescriptor(response, key);
      if (descriptor) Object.defineProperty(stripped, key, descriptor);
    }
    return copyClientAdmissionFailure(response, stripped);
  }
  const annotated = applyRoute(response, route);
  for (const key of RESPONSE_MARKERS) {
    const descriptor = Object.getOwnPropertyDescriptor(response, key);
    if (descriptor) Object.defineProperty(annotated, key, descriptor);
  }
  copyClientAdmissionFailure(response, annotated);
  responseRoutes.set(annotated, [...(responseRoutes.get(response) || []), route]);
  return annotated;
}

/** Called after the single-model stages have completed all lifetime/body wrapping. */
export function annotateChatDirectResponse({ requestedModel, provider, model, publicProvider }, response) {
  // A nested combo owns its composition. A vision reroute keeps the final
  // leaf while the outer adapter restores the originally requested public name.
  // publicProvider applies only when this provider is the proved node. A prior
  // leaf stays, so a reroute cannot reuse the outer prefix as the served model.
  const prior = responseRoutes.get(response)?.at(-1);
  if (prior?.kind === "combo") return response;
  const prefix = boundPublicPrefix(provider, publicProvider);
  const resolvedModel = prior
    ? (prior.identity.resolvedModel || "unknown")
    : publicLeaf(provider, model, prefix);
  const requested = provenRequested(requestedModel, resolvedModel, prefix);
  return annotateRoute(preparePublicResponse(response, provider, resolvedModel), {
    kind: "direct",
    identity: { requestedModel: requested, resolvedModel },
  });
}

const LIFTED_TOOL_MEDIA = Symbol("liftedToolMedia");
const FUSION_REQUIRED_INPUT = Symbol("fusionRequiredInput");

// Only fusion can mint this provenance; JSON bodies and headers cannot supply it.
export function getFusionRequiredInput(body) {
  return body?.[FUSION_REQUIRED_INPUT] || [];
}

export function comboPolicyRejection(toolOutputVision = false) {
  const response = annotateClientAdmissionFailure(errorResponse(
    HTTP_STATUS.FORBIDDEN,
    "Access denied",
    toolOutputVision ? { code: "capability_unavailable" } : null
  ), "policy");
  response[LOCAL_POLICY_REJECTION] = true;
  return response;
}

export function splitFingerprintPin(id) {
  if (!isString(id)) return null;
  const idx = id.indexOf(FP_PIN_SEPARATOR);
  if (idx === -1) return null;
  const realConnectionId = id.slice(0, idx);
  const pinnedFingerprint = id.slice(idx + FP_PIN_SEPARATOR.length);
  if (!realConnectionId || !pinnedFingerprint) return null;
  return { realConnectionId, pinnedFingerprint };
}

// ─── Auto-combo no-auth candidate gating (OmniRoute #6889, fixes #6557) ─────
// A no-auth provider (opencode/mimocode/…) has no credential, so it enters the
// auto-combo pool by DEFAULT even with zero provider_connections rows. But a
// real connection row CAN exist for it (created via "Add Account" for a
// fingerprint provider), and that row's own `isActive=false` — the toggle on
// the main Providers grid card — must gate the pool too.
//
// Pure over its inputs so it runs in both the async catalog build
// (src/sse/services/model.js) and any sync dispatch path without a DB handle.

/**
 * Apply the #6557 gate to the default no-auth auto-combo candidates.
 *
 * Seed every eligible no-auth catalog key that has a non-empty model roster
 * (zero-row default), but skip any whose provider has an `isActive=false`
 * connection row (the grid toggle). The caller already seats active rows in
 * the catalog, so an enabled provider-account still wins over a separate
 * inactive row without this helper re-adding it.
 *
 * Eligibility is decided upstream by the caller via the canonical
 * `NOAUTH_PROVIDERS` config (open-sse/config/providers.js); this helper does
 * NOT re-check `noAuth`/`serviceKinds`.
 *
 * @param {Object} params
 * @param {Map<string,string>} params.idToKey connection `provider` id → catalog key
 * @param {Array<{id:string,alias?:string}>} params.noAuthEntries chat-eligible no-auth registry entries
 * @param {(key:string)=>Array<unknown>|undefined} params.getModels models lookup for a catalog key
 * @param {Set<string>} params.inactiveKeys catalog keys with ≥1 `isActive=false` connection row
 * @returns {string[]} catalog keys to include in the auto-combo catalog (deduped)
 */
export function applyNoAuthAutoComboGate({ idToKey, noAuthEntries, getModels, inactiveKeys }) {
  const keys = new Set();
  for (const entry of noAuthEntries || []) {
    const key = idToKey.get(entry.id) || entry.alias || entry.id;
    if (!key) continue;
    const models = getModels(key);
    if (!Array.isArray(models) || models.length === 0) continue;
    // #6557: honor the provider's own grid-card toggle (its connection row's
    // isActive=false). Scope is the isActive gate only.
    if (inactiveKeys.has(key) || entry.alias && inactiveKeys.has(entry.alias)) continue;
    keys.add(key);
  }
  return [...keys];
}

// ─── Model-family detection (auto-combo family helpers, #6509 / #6453) ───────
// Canonical surface lives in the dependency-free autoComboFamilies module so
// combo.js and the resolver share it without a cycle. Re-exported here for
// existing importers (tests + downstream combo code).
export {
  MODEL_FAMILIES,
  AUTO_FAMILY_IDS,
  isValidModelFamily,
  detectModelFamily,
  isProviderOverrideFamily } from
"./autoComboFamilies.js";

/**
 * Flatten tool turns into prose so panel models keep context without looping on
 * tools. Tool/function results become user turns because Anthropic rejects a
 * trailing assistant turn as unsupported prefill.
 *
 * @param {Array<Object>} messages
 * @returns {Array<Object>}
 */
function flattenToolHistory(messages) {
  return messages.
  filter((msg) => msg).
  map((msg) => {
    if (msg.role === "tool" || msg.role === "function") {
      return { role: "user", content: `${TOOL_RESULT_PREFIX}${extractTextContent(msg.content) || String(msg.content ?? "")}]` };
    }
    if (msg.role === "assistant" && Array.isArray(msg.tool_calls)) {
      const { tool_calls, ...rest } = msg;
      const names = tool_calls.map((c) => c?.function?.name || c?.name || "tool").join(", ");
      const base = extractTextContent(rest.content) || (isString(rest.content) ? rest.content : "");
      return { ...rest, content: `${base}${base ? "\n" : ""}${TOOL_CALL_PREFIX}${names}]` };
    }
    if (Array.isArray(msg.content)) {
      const hasToolUse = msg.content.some((c) => c.type === "tool_use");
      const hasToolResult = msg.content.some((c) => c.type === "tool_result");
      if (hasToolUse || hasToolResult) {
        const textParts = [];
        const toolNames = [];
        const toolResults = [];
        for (const block of msg.content) {
          if (block.type === "text" && block.text) textParts.push(block.text);
          if (block.type === "tool_use") toolNames.push(block.name || "tool");
          if (block.type === "tool_result") toolResults.push(extractTextContent(block.content) || String(block.content ?? ""));
        }
        const { ...rest } = msg;
        let newContent = textParts.join("\n");
        if (toolNames.length > 0) {
          newContent = `${newContent}${newContent ? "\n" : ""}${TOOL_CALL_PREFIX}${toolNames.join(", ")}]`;
        }
        if (toolResults.length > 0) {
          newContent = `${newContent}${newContent ? "\n" : ""}${TOOL_RESULT_PREFIX}${toolResults.join("\n")}]`;
        }
        return { ...rest, content: newContent };
      }
    }
    return msg;
  });
}

/**
 * Close synthesized panel histories with a user turn when clients provide an
 * assistant/model prefill, which Anthropic rejects on newer Claude models.
 *
 * @param {Array<Object>} messages
 * @returns {Array<Object>}
 */
function ensureTrailingUserTurn(messages) {
  const last = messages[messages.length - 1];
  if (last?.role !== "assistant" && last?.role !== "model") return messages;
  return [...messages, { role: "user", content: "Continue from where the previous assistant message left off." }];
}

// Chat tool results accept text only. Keep every paired result contiguous,
// then attach supported images/PDFs as user content after the tool-result run.
function liftChatToolMedia(body) {
  if (!Array.isArray(body?.messages)) return body;
  const messages = [];
  let pendingMedia = [];
  let changed = false;
  const isAttachment = (block) => block?.type === OPENAI_BLOCK.IMAGE_URL ||
    block?.type === OPENAI_BLOCK.FILE && isPdfFileBlock(block);
  const flushMedia = () => {
    if (pendingMedia.length === 0) return;
    messages.push({ role: ROLE.USER, content: pendingMedia });
    pendingMedia = [];
  };
  for (const message of body.messages) {
    if (message?.role !== ROLE.TOOL) flushMedia();
    if (message?.role === ROLE.TOOL && Array.isArray(message.content)) {
      const media = message.content.filter(isAttachment);
      if (media.length > 0) {
        changed = true;
        pendingMedia.push(...media);
        const text = message.content.filter((block) => !isAttachment(block));
        messages.push({ ...message, content: text.length > 0 ? text : [
          { type: OPENAI_BLOCK.TEXT, text: media.some((block) => block.type === OPENAI_BLOCK.FILE) ?
            "[tool returned media; see attached]" : "[tool returned an image; see attached]" }
        ] });
        continue;
      }
    }
    messages.push(message);
  }
  flushMedia();
  // Nested combos must still treat lifted tool media as non-degradable input.
  // The symbol stays in process and cannot become a client/upstream JSON field.
  return changed ? {
    ...body,
    messages: structuredClone(messages),
    [LIFTED_TOOL_MEDIA]: [...detectToolOutputCapabilities(body)]
  } : body;
}

function filterByInputCapabilities(models, required, capabilitiesMap) {
  return models.filter((model) => {
    const caps = capabilitiesMap?.get?.(model) ?? getCapabilitiesForModelByModelStr(model);
    return [...required].every((cap) => caps[cap] === true);
  });
}

// Reorder combo models by capability fit. Stable; never drops a model (fallback intact).
// Tier 0: satisfies all hard + all soft. Tier 1: all hard only. Tier 2: rest.
export function reorderByCapabilities(models, required, capabilitiesMap = null) {
  if (!required || required.size === 0 || !Array.isArray(models) || models.length <= 1) return models;
  const hard = [...required].filter((c) => HARD_CAPS.has(c));
  const soft = [...required].filter((c) => !HARD_CAPS.has(c));

  const tierOf = (m) => {
    const caps = capabilitiesMap?.get?.(m) ?? getCapabilitiesForModelByModelStr(m);
    if (!hard.every((c) => caps[c] === true)) return 2;
    return soft.every((c) => caps[c] === true) ? 0 : 1;
  };

  // Stable sort by tier (Array.prototype.sort is stable in modern engines).
  const reordered = models.
  map((m, i) => ({ m, i, t: tierOf(m) })).
  sort((a, b) => a.t - b.t || a.i - b.i).
  map((x) => x.m);

  return reordered.every((m, i) => m === models[i]) ? models : reordered;
}

const TASK_LEVEL_WEIGHT = {
  light: 1,
  standard: 2,
  heavy: 3,
  critical: 4
};

const TASK_TARGET_POWER = {
  light: 35,
  standard: 65,
  heavy: 95,
  critical: 120
};

const LIGHT_TASK_RE = /\b(hi|hello|thanks|thank you|ping|format|rewrite|grammar|translate|summari[sz]e|short|quick|one[- ]?liner|explain briefly)\b/i;
const HEAVY_TASK_RE = /\b(debug|root cause|architecture|architectural|refactor|migrate|implementation|implement|design|analy[sz]e|investigate|compare|benchmark|whitebox|codebase|end[- ]?to[- ]?end|e2e)\b/i;
const CRITICAL_TASK_RE = /\b(critical|security|vulnerability|exploit|rce|remote code execution|supply chain|account takeover|auth bypass|privilege escalation|tenant|cross[- ]tenant|sandbox escape|ssrf|deserialization|prod incident|data exfiltration|bug bounty)\b/i;

function splitModelString(modelStr) {
  const slash = isString(modelStr) ? modelStr.indexOf("/") : -1;
  return {
    provider: slash > 0 ? modelStr.slice(0, slash) : "",
    model: slash > 0 ? modelStr.slice(slash + 1) : String(modelStr || "")
  };
}

function getModelCapabilities(modelStr) {
  const { provider, model } = splitModelString(modelStr);
  return getCapabilitiesForModel(provider, model);
}

function taskWeight(level) {
  return TASK_LEVEL_WEIGHT[level] || TASK_LEVEL_WEIGHT.standard;
}

// Process-local runtime state, rotation, affinity and scoring live in
// ./combo/*.js (#2266). Re-exported here for existing importers.
export { comboConversationAffinity } from "./combo/affinity.js"; // test access to round-robin sticky pin state (#6733)
export { getComboModelQuotaHealth, getSmartScoredModels, resetComboScoring } from "./combo/scoring.js";
export { getRotatedModels, getWeightedModels, resetComboRotation } from "./combo/rotation.js";

function getCapabilitiesForModelByModelStr(modelStr) {
  const slash = isString(modelStr) ? modelStr.indexOf("/") : -1;
  const provider = slash > 0 ? modelStr.slice(0, slash) : "";
  const model = slash > 0 ? modelStr.slice(slash + 1) : modelStr;
  return getCapabilitiesForModel(provider, model);
}

// Trailing run of items after the last assistant/model turn = the current user
// turn. It may span several messages (e.g. text + image split across blocks),
// so we return all of them. History media (older turns) must not pin the combo
// to a vision model — those get stripped + placeholdered downstream instead.
function trailingUserItems(arr) {
  if (!Array.isArray(arr) || arr.length === 0) return [];
  const isAssistant = (r) => r === "assistant" || r === "model";
  let i = arr.length - 1;
  while (i >= 0 && !isAssistant(arr[i]?.role)) i--;
  return arr.slice(i + 1);
}

function addMimeCapabilities(mime, required) {
  if (!isString(mime)) return;
  if (mime.startsWith("image/")) required.add("vision");
  if (mime.startsWith("audio/")) required.add("audioInput");
  if (mime.startsWith("video/")) required.add("videoInput");
  if (mime === "application/pdf") required.add("pdf");
}

function addBlockCapabilities(b, required) {
  if (!b || !isObject(b)) return;
  const t = b.type;
  if (t === "image_url" || t === "image" || t === "input_image") required.add("vision");
  if (t === "input_audio" || t === "audio_url") required.add("audioInput");
  if (t === "video_url" || t === "video" || t === "input_video") required.add("videoInput");
  if (t === "file" || t === "document" || t === "input_file") required.add("pdf");
  // gemini parts: inlineData/fileData carry a mime
  addMimeCapabilities(b.inlineData?.mimeType || b.fileData?.mimeType, required);
}

const FILE_BLOCK_TYPES = new Set(["file", "document", "input_file"]);
const PDF_BASE64_PREFIX = "JVBERi0"; // base64 of "%PDF-"

// A tool-output file needs pdf support only when it is actually a PDF: declared
// application/pdf, a .pdf name/URL, or base64 bytes that start with %PDF-.
// Text documents and CSVs are forwarded as-is.
function isPdfFileBlock(b) {
  const src = isObject(b.source) ? b.source : null;
  const file = isObject(b.file) ? b.file : b;
  if (src?.media_type === "application/pdf") return true;
  const data = [src?.type === "base64" ? src.data : null, file.file_data].find(isString);
  if (data) {
    const mime = data.match(/^data:([^;,:]{1,255})/)?.[1];
    if (mime) return mime === "application/pdf";
    if (data.startsWith(PDF_BASE64_PREFIX)) return true;
  }
  const name = [file.filename, file.file_url, src?.type === "url" ? src.url : null].find(isString);
  return Boolean(name && /\.pdf(?:$|[?#])/i.test(name));
}

/**
 * Media modalities carried inside tool outputs on the current turn: Chat
 * `tool`/`function` messages, Claude `tool_result` blocks, Responses
 * `function_call_output`/`custom_tool_call_output` items and Gemini
 * `functionResponse.parts`. The modality strip pass cannot remove these
 * nested parts, so combo admission must route them to a capable member.
 *
 * @param {object} body - client request body (OpenAI/Claude/Gemini/Responses)
 * @returns {Set<string>} subset of "vision" | "audioInput" | "videoInput" | "pdf"
 */
export function detectToolOutputCapabilities(body) {
  const found = new Set();
  if (!body || !isObject(body)) return found;
  for (const cap of body[LIFTED_TOOL_MEDIA] || []) found.add(cap);
  const scan = (blocks) => {
    if (!Array.isArray(blocks)) return;
    for (const b of blocks) {
      if (FILE_BLOCK_TYPES.has(b?.type)) {
        if (isPdfFileBlock(b)) found.add("pdf");
      } else {
        addBlockCapabilities(b, found);
      }
    }
  };
  const scanToolMessage = (message) => {
    if (message?.role === ROLE.TOOL || message?.role === OPENAI_BLOCK.FUNCTION) scan(message.content);
    if (Array.isArray(message?.content)) {
      for (const block of message.content) {
        if (block?.type === CLAUDE_BLOCK.TOOL_RESULT) scan(block.content);
      }
    }
  };
  for (const message of trailingUserItems(body.messages)) scanToolMessage(message);
  for (const it of trailingUserItems(body.input)) {
    if (it?.type === RESPONSES_ITEM.FUNCTION_CALL_OUTPUT || it?.type === RESPONSES_ITEM.CUSTOM_TOOL_CALL_OUTPUT) {
      scan(it.output);
    } else {
      scanToolMessage(it);
    }
  }
  for (const c of trailingUserItems(body.contents || body.request?.contents)) {
    if (Array.isArray(c?.parts)) for (const p of c.parts) scan(p?.functionResponse?.parts);
  }
  return found;
}

// Detect which capabilities a request needs. Modalities (vision/audioInput/pdf) are
// scanned only on the current user turn, including tool outputs nested in it;
// "search", "tools", and "reasoning" are request-wide.
// Returns a Set of: "vision" | "audioInput" | "pdf" | "search" | "tools" | "reasoning".
export function detectRequiredCapabilities(body) {
  const required = new Set();
  if (!body || !isObject(body)) return required;

  const addByMime = (mime) => addMimeCapabilities(mime, required);

  const scanContent = (content) => {
    if (Array.isArray(content)) for (const b of content) addBlockCapabilities(b, required);
  };

  // Hermes/Ollama/Vercel AI SDK message shapes (message-level, not content blocks).
  const scanMessage = (m) => {
    if (!m || !isObject(m)) return;
    // Tool files use the actual-PDF classification in the nested scan below.
    // The legacy function role shares the schema's function discriminator.
    if (m.role === ROLE.TOOL || m.role === OPENAI_BLOCK.FUNCTION) return;

    // Downstream stripping handles structured blocks regardless of role. Message
    // fields and inline strings remain user-only routing signals.
    scanContent(m.content);
    if (m.role !== "user") return;

    // Ollama / Hermes images array (base64 strings)
    if (Array.isArray(m.images) && m.images.length > 0) required.add("vision");

    // Vercel AI SDK / Hermes attachments
    const attachments = Array.isArray(m.experimental_attachments) ?
    m.experimental_attachments :
    Array.isArray(m.attachments) ? m.attachments : null;
    if (attachments) {
      for (const att of attachments) {
        if (!att) continue;
        const mime = att.contentType || att.mediaType || isString(att.url) && att.url.match(/^data:([^;,:]{1,255})/)?.[1];
        if (mime) addByMime(mime);else
        if (att.url || att.data) required.add("vision");
      }
    }

    // Direct message-level modality properties
    if (m.image_url || m.image) required.add("vision");
    if (m.audio_url || m.audio) required.add("audioInput");
    if (m.video_url || m.video) required.add("videoInput");
    if (m.file || m.document) required.add("pdf");

    // Inline data URIs embedded in string content
    if (isString(m.content)) {
      if (m.content.includes("data:image/")) required.add("vision");
      if (m.content.includes("data:audio/")) required.add("audioInput");
      if (m.content.includes("data:video/")) required.add("videoInput");
      if (m.content.includes("data:application/pdf")) required.add("pdf");
    }
  };

  // Modalities: current user turn only (trailing user run across each known shape).
  for (const m of trailingUserItems(body.messages)) scanMessage(m); // openai / claude / hermes / ollama
  for (const it of trailingUserItems(body.input)) {
    if (it?.role !== ROLE.TOOL && it?.role !== OPENAI_BLOCK.FUNCTION) scanContent(it?.content);
  }
  const contents = body.contents || body.request?.contents; // gemini / antigravity
  for (const c of trailingUserItems(contents)) scanContent(c.parts);
  for (const cap of detectToolOutputCapabilities(body)) required.add(cap);


  for (const tool of body.tools || []) {
    const type = tool?.type || tool?.function?.name || tool?.name;
    if (isString(type) && /^web_search/.test(type)) required.add("search");
    if (
    tool?.type === "function" && isObject(tool.function) ||
    isString(tool?.name) && isObject(tool.input_schema) ||
    Array.isArray(tool?.functionDeclarations) && tool.functionDeclarations.some(isObject))
    {
      required.add("tools");
    }
  }

  const effort = body.reasoning_effort || body.reasoning?.effort;
  if (effort && String(effort).toLowerCase() !== "none") required.add("reasoning");

  return required;
}

/**
 * Build the bounded `state` string the Jev classifier judges.
 *
 * Only text the user typed in the current turn is sent to the third-party
 * classifier: `role: "user"` items from the trailing run (trailingUserItems, so
 * "the current ask" means the same as for the capability auto-switch). System
 * and developer prompts, `tool` / `function` messages, Claude `tool_result`
 * blocks and Responses tool outputs never leave the process, since they can
 * carry secrets. A Responses `input` string is the ask itself.
 *
 * @param {object} body - client request body (OpenAI/Claude/Gemini/Responses)
 * @param {number} [charBudget]
 * @returns {string} state text (may be "")
 */
export function buildJevState(body, charBudget = JEV_STATE_CHAR_BUDGET) {
  if (!body || !isObject(body)) return "";
  const parts = [];
  const pushText = (t) => {
    if (isString(t) && t.trim()) parts.push(t.trim());
  };

  // Plain string, or any block that carries a `text` field: covers OpenAI
  // `text`, the Responses API's `input_text`, and Gemini parts alike.
  const textOf = (content) => {
    if (isString(content)) return content;
    if (!Array.isArray(content)) return "";
    return content.filter((c) => c?.type !== "tool_result" && isString(c?.text)).map((c) => c.text).join("\n");
  };
  const userOnly = (items) => trailingUserItems(items).filter((it) => it?.role === "user");

  for (const m of userOnly(body.messages)) pushText(textOf(m.content)); // openai / claude / hermes / ollama
  if (isString(body.input)) pushText(body.input); // responses, string form
  // Responses items: any item that is not a user message (tool calls and outputs,
  // reasoning, item_reference, stored ids, ...) ends the earlier turn, so only
  // the trailing run of user items is sent.
  const input = Array.isArray(body.input) ? body.input : [];
  const lastNonUser = input.findLastIndex((it) => it?.role !== "user");
  for (const it of input.slice(lastNonUser + 1)) pushText(textOf(it.content)); // responses, item list
  const contents = body.contents || body.request?.contents; // gemini / antigravity
  // Gemini lets a single-turn request omit the role; functionResponse parts carry no `text`.
  for (const c of trailingUserItems(contents)) if (!c?.role || c.role === "user") pushText(textOf(c.parts));

  return parts.join("\n").slice(0, charBudget);
}

/**
 * Judge the request's complexity tier with Jev and translate it to a task level.
 *
 * Fail-open: returns null whenever the classifier is unconfigured, slow, broken
 * or unsure, and the caller then keeps the local heuristic level.
 *
 * @param {object} body - client request body
 * @param {object} log
 * @param {AbortSignal|null} signal - client request signal, cancels the call on disconnect
 * @param {object|null} backend - classifyTier overrides for another /v1/systemone server
 *        (a local Laya connection); null keeps the Jev env configuration
 * @returns {Promise<{level: string, tier: string, confidence: number, source: string}|null>}
 */
async function classifyTaskLevelWithJev(body, log, signal, backend = null) {
  const state = buildJevState(body);
  if (!state) return null;
  const classified = await classifyTier({ ...(backend || {}), state, log, signal });
  if (!classified) return null;
  const level = JEV_TIER_TO_TASK_LEVEL[classified.tier];
  if (!level) return null;
  return { level, tier: classified.tier, confidence: classified.confidence, source: classified.source || "jev" };
}

function normalizeFingerprintText(value, maxChars = 12000) {
  return String(value || "").
  replace(/\s+/g, " ").
  trim().
  slice(0, maxChars);
}

function collectText(value, out = []) {
  if (value == null) return out;
  if (isString(value) || isNumber(value) || isBoolean(value)) {
    out.push(String(value));
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectText(item, out);
    return out;
  }
  if (!isObject(value)) return out;

  if (isString(value.text)) out.push(value.text);
  if (isString(value.input_text)) out.push(value.input_text);
  if (isString(value.output_text)) out.push(value.output_text);
  if (isString(value.content)) out.push(value.content);else
  if (Array.isArray(value.content)) collectText(value.content, out);
  if (Array.isArray(value.parts)) collectText(value.parts, out);
  if (isString(value.query)) out.push(value.query);
  if (isString(value.url)) out.push(value.url);

  return out;
}

function estimatePromptChars(body) {
  const contents = body.contents || body.request?.contents;
  const parts = [
  body.system,
  body.instructions,
  body.messages,
  body.input,
  contents,
  body.query,
  body.url];

  return collectText(parts).join("\n").length;
}

function countMessages(body) {
  return (Array.isArray(body.messages) ? body.messages.length : 0) + (
  Array.isArray(body.input) ? body.input.length : 0) + (
  Array.isArray(body.contents) ? body.contents.length : 0) + (
  Array.isArray(body.request?.contents) ? body.request.contents.length : 0);
}

function maxRequestedOutput(body) {
  const candidates = [
  body.max_tokens,
  body.max_output_tokens,
  body.max_completion_tokens,
  body.generationConfig?.maxOutputTokens].
  map((v) => Number.parseInt(v, 10)).filter((v) => Number.isFinite(v));
  return candidates.length > 0 ? Math.max(...candidates) : 0;
}

function getTaskText(body) {
  const contents = body?.contents || body?.request?.contents;
  return collectText([
  body?.system,
  body?.instructions,
  body?.messages,
  body?.input,
  contents,
  body?.query,
  body?.url]
  ).join("\n");
}

function normalizeEffort(body) {
  return String(body?.reasoning_effort || body?.reasoning?.effort || "").toLowerCase();
}

function getTaskSignals(body) {
  const promptChars = estimatePromptChars(body || {});
  const messageCount = countMessages(body || {});
  const toolCount = Array.isArray(body?.tools) ? body.tools.length : 0;
  const outputTokens = maxRequestedOutput(body || {});
  const effort = normalizeEffort(body);
  const text = getTaskText(body || {});

  return {
    promptChars,
    messageCount,
    toolCount,
    outputTokens,
    effort,
    hasExplicitReasoning: Boolean(effort && effort !== "none" && effort !== "off" && effort !== "disabled"),
    lightKeyword: LIGHT_TASK_RE.test(text),
    heavyKeyword: HEAVY_TASK_RE.test(text),
    criticalKeyword: CRITICAL_TASK_RE.test(text)
  };
}

/**
 * Classify request difficulty for smart combo routing.
 *
 * This deliberately uses cheap, local signals only. It is not a semantic judge;
 * it is a routing hint so light requests stay on fast/cheap models while large,
 * tool-heavy, security-sensitive, or reasoning-heavy requests try stronger
 * models first. Fallback still tries every model.
 */
export function classifyTask(body) {
  const s = getTaskSignals(body || {});
  const reasons = [];
  const add = (condition, reason) => {
    if (condition) reasons.push(reason);
    return condition;
  };

  const effortIsHigh = /^(high|xhigh|max|maximum|hard|deep)$/.test(s.effort);
  const effortIsLight = !s.hasExplicitReasoning || /^(low|minimal|none|off|disabled)$/.test(s.effort);

  const critical =
  add(s.promptChars >= 100000, "huge-context") ||
  add(s.outputTokens >= 32768, "huge-output") ||
  add(s.toolCount >= 8 && s.promptChars >= 16000, "many-tools-large-context") ||
  add(s.criticalKeyword && (effortIsHigh || s.toolCount >= 3 || s.promptChars >= 8000), "critical-domain");

  if (critical) {
    return { level: "critical", weight: taskWeight("critical"), ...s, reasons };
  }

  const heavySignalCount = [
  add(s.promptChars >= 50000, "large-context"),
  add(s.promptChars >= 24000, "medium-large-context"),
  add(s.messageCount >= 16, "long-conversation"),
  add(s.toolCount >= 4, "many-tools"),
  add(s.outputTokens >= 8192, "large-output"),
  add(effortIsHigh, "high-reasoning-effort"),
  add(s.criticalKeyword, "security-sensitive"),
  add(s.heavyKeyword && s.promptChars >= 4000, "complex-task")].
  filter(Boolean).length;

  if (heavySignalCount >= 2 || s.promptChars >= 50000 || effortIsHigh) {
    return { level: "heavy", weight: taskWeight("heavy"), ...s, reasons };
  }

  const light =
  s.promptChars <= 2000 &&
  s.messageCount <= 3 &&
  s.toolCount === 0 &&
  s.outputTokens <= 1500 &&
  effortIsLight &&
  !s.criticalKeyword &&
  !s.heavyKeyword;

  if (light || s.lightKeyword && s.promptChars <= 4000 && s.toolCount === 0 && effortIsLight && !s.criticalKeyword) {
    return { level: "light", weight: taskWeight("light"), ...s, reasons: reasons.length ? reasons : ["small-simple-request"] };
  }

  return { level: "standard", weight: taskWeight("standard"), ...s, reasons: reasons.length ? reasons : ["default"] };
}

function modelPowerScore(modelStr, capabilitiesMap = null) {
  const { model } = splitModelString(modelStr);
  const id = `${modelStr || ""} ${model || ""}`.toLowerCase();
  const caps = capabilitiesMap?.get?.(modelStr) ?? getCapabilitiesForModelByModelStr(modelStr);

  let score = 35;
  if (caps.reasoning) score += 18;
  if (caps.search) score += 4;
  if (caps.tools) score += 3;
  if (caps.vision) score += 3;

  if (caps.contextWindow >= 1000000) score += 22;else
  if (caps.contextWindow >= 400000) score += 15;else
  if (caps.contextWindow >= 200000) score += 9;else
  if (caps.contextWindow <= 32000) score -= 10;

  if (caps.maxOutput >= 128000) score += 12;else
  if (caps.maxOutput >= 64000) score += 8;else
  if (caps.maxOutput <= 8192) score -= 8;

  if (/\b(opus|mythos|gpt-5|o3|o4|pro|max|ultra|deepseek-v4-pro|sonnet-4|glm-5|kimi-k2\.7|minimax-m3|reasoner)\b/i.test(id)) score += 28;
  if (/\b(coder|code|coding)\b/i.test(id)) score += 8;
  if (/\b(haiku|flash|mini|lite|small|nano|instant|fast|turbo|3\.5|8b|7b)\b/i.test(id)) score -= 24;

  return Math.max(0, Math.min(150, score));
}

export function scoreModelForTask(modelStr, task = classifyTask({}), required = new Set(), capabilitiesMap = null) {
  const caps = capabilitiesMap?.get?.(modelStr) ?? getCapabilitiesForModelByModelStr(modelStr);
  const target = TASK_TARGET_POWER[task.level] || TASK_TARGET_POWER.standard;
  const power = modelPowerScore(modelStr, capabilitiesMap);
  let score = 100 - Math.abs(power - target);

  const hard = [...(required || [])].filter((c) => HARD_CAPS.has(c));
  if (!hard.every((c) => caps[c] === true)) score -= 10000;

  if ((required?.has?.("reasoning") || task.weight >= TASK_LEVEL_WEIGHT.heavy) && !caps.reasoning) score -= 120;
  if (required?.has?.("search") && !caps.search) score -= 30;

  const estimatedPromptTokens = Math.ceil((task.promptChars || 0) / 4);
  if (caps.contextWindow && estimatedPromptTokens > caps.contextWindow * 0.85) score -= 200;
  if (caps.maxOutput && task.outputTokens && task.outputTokens > caps.maxOutput) score -= 80;

  if (task.level === "light" && power > 95) score -= 35;
  if (task.level === "standard" && power > 125) score -= 10;
  if (task.level === "heavy" && power < 65) score -= 60;
  if (task.level === "critical" && power < 85) score -= 100;

  return score;
}

export function reorderByTaskWeight(models, task = classifyTask({}), required = new Set(), capabilitiesMap = null) {
  if (!Array.isArray(models) || models.length <= 1) return models;

  const reordered = models.
  map((m, i) => ({ m, i, score: scoreModelForTask(m, task, required, capabilitiesMap) })).
  sort((a, b) => b.score - a.score || a.i - b.i).
  map((x) => x.m);

  return reordered.every((m, i) => m === models[i]) ? models : reordered;
}

function isHeavyRequest(body) {
  return classifyTask(body).weight >= TASK_LEVEL_WEIGHT.heavy;
}

function firstRoleText(items, roles, contentKey = "content") {
  if (!Array.isArray(items)) return "";
  for (const item of items) {
    if (!item || !isObject(item)) continue;
    if (!roles.has(item.role)) continue;
    const content = contentKey === "parts" ? item.parts : item.content;
    const text = normalizeFingerprintText(collectText(content).join("\n"));
    if (text) return text;
  }
  return "";
}

function allRoleText(items, roles, contentKey = "content") {
  if (!Array.isArray(items)) return "";
  return normalizeFingerprintText(items.
  filter((item) => item && isObject(item) && roles.has(item.role)).
  map((item) => collectText(contentKey === "parts" ? item.parts : item.content).join("\n")).
  filter(Boolean).
  join("\n"));
}

function firstNonEmptyTools(body) {
  const candidates = [
  body?.tools,
  body?.request?.tools,
  body?.tool_config?.tools,
  body?.toolConfig?.tools];
  for (const items of candidates) {
    if (Array.isArray(items) && items.length > 0) return items;
  }
  return [];
}

function stableToolFingerprint(tools, maxChars = 16384) {
  if (!Array.isArray(tools) || tools.length === 0) return "";
  const seen = new WeakSet();
  const parts = [];
  let budget = maxChars;

  const emit = (chunk) => {
    if (budget <= 0) return false;
    const collapsed = chunk.replace(/\s+/g, " ");
    const text = collapsed.length > budget ? collapsed.slice(0, budget) : collapsed;
    parts.push(text);
    budget -= text.length;
    return true;
  };
  const ignored = (value) => value === undefined || isFunction(value);
  const stack = [{ kind: "value", value: tools }];

  // Continuations schedule one child at a time, bounding stack growth for
  // wide schemas. Separators are emitted only after ignored values are skipped.
  while (stack.length > 0 && budget > 0) {
    const frame = stack.pop();

    if (frame.kind === "array") {
      let index = frame.index;
      while (index < frame.items.length && ignored(frame.items[index])) index++;
      if (index === frame.items.length) {
        emit("]");
        continue;
      }
      if (frame.wrote && !emit(",")) break;
      stack.push({ ...frame, index: index + 1, wrote: true });
      stack.push({ kind: "value", value: frame.items[index] });
      continue;
    }

    if (frame.kind === "object") {
      let index = frame.index;
      while (index < frame.keys.length && ignored(frame.value[frame.keys[index]])) index++;
      if (index === frame.keys.length) {
        emit("}");
        continue;
      }
      const key = frame.keys[index];
      if (frame.wrote && !emit(",")) break;
      if (!emit(`${JSON.stringify(key)}:`)) break;
      stack.push({ ...frame, index: index + 1, wrote: true });
      stack.push({ kind: "value", value: frame.value[key] });
      continue;
    }

    const value = frame.value;
    if (value === null) {
      emit("null");
      continue;
    }
    if (isString(value) || isNumber(value) || isBoolean(value)) {
      emit(JSON.stringify(value));
      continue;
    }
    if (!isObject(value)) continue;
    if (seen.has(value)) {
      emit("[Circular]");
      continue;
    }
    seen.add(value);

    if (Array.isArray(value)) {
      if (!emit("[")) break;
      if (value.length === 0) { emit("]"); continue; }
      stack.push({ kind: "array", items: value, index: 0, wrote: false });
      continue;
    }

    if (!emit("{")) break;
    const keys = Object.keys(value).sort();
    if (keys.length === 0) { emit("}"); continue; }
    stack.push({ kind: "object", value, keys, index: 0, wrote: false });
  }

  return normalizeFingerprintText(parts.join(""), maxChars);
}

function hashConversationSeed(seed, maxChars) {
  const normalized = normalizeFingerprintText(seed, maxChars);
  if (!normalized) return null;
  return createHash("sha1").update(normalized).digest("hex").slice(0, 24);
}

/**
 * Derive a stable cache-affinity key from explicit thread metadata when present,
 * otherwise from the immutable start of the prompt (system + first user turn).
 * Appended turns should not move an existing conversation to another model.
 */
export function getConversationCacheKey(body) {
  if (!body || !isObject(body)) return null;

  const explicitSeed = explicitConversationSeed(body);
  if (explicitSeed) return hashConversationSeed(explicitSeed);

  const systemRoles = new Set(["system", "developer"]);
  const userRoles = new Set(["user"]);
  const contents = body.contents || body.request?.contents;

  const tools = firstNonEmptyTools(body);
  const toolFingerprint = stableToolFingerprint(tools);
  const seedParts = [
  collectText(body.system).join("\n"),
  collectText(body.instructions).join("\n"),
  allRoleText(body.messages, systemRoles),
  allRoleText(body.input, systemRoles),
  allRoleText(contents, systemRoles, "parts"),
  firstRoleText(body.messages, userRoles),
  isString(body.input) ? body.input : firstRoleText(body.input, userRoles),
  firstRoleText(contents, userRoles, "parts"),
  body.query,
  body.url].
  filter(Boolean).
  join("\n");

  if (!toolFingerprint) return hashConversationSeed(seedParts);
  const promptFingerprint = normalizeFingerprintText(seedParts);
  if (!promptFingerprint) return null;
  return hashConversationSeed(`${promptFingerprint}\n${toolFingerprint}`, 12000 + 1 + toolFingerprint.length);
}

/**
 * Get combo models from combos data. `auto/<family>` resolves BEFORE the slash
 * guard and the combos-data lookup: a recognized auto id always returns an array
 * (possibly empty) — never null — so callers enter the combo path and fail fast
 * (handleComboChat emits a controlled 503) rather than falling through to a
 * literal "auto" provider or a combos-data miss.
 * @param {string} modelStr - Model string to check
 * @param {Array|Object} combosData - Array of combos or object with combos
 * @param {Object} [options] - { catalog, settings } for auto/* resolution
 * @returns {string[]|null} Array of models (empty for empty auto pool), or null if not a combo
 */

export function getComboModelsFromData(modelStr, combosData, options = {}) {
  // `auto/<family>` resolves BEFORE the slash guard and the combos-data lookup.
  // With a catalog supplied it materializes the family pool; with no catalog the
  // recognized auto id still short-circuits to [] (fail-fast) rather than
  // falling through to a literal "auto" provider or a combos-data miss. A
  // recognized auto id always returns an array (possibly empty) — never null.
  if (isAutoComboId(modelStr)) {
    const family = familyOfAutoId(modelStr);
    return resolveAutoCombo(family, options.catalog || {}, options.settings);
  }
  // Handle both array and object formats
  const combos = Array.isArray(combosData) ? combosData : combosData?.combos || [];

  // Exact-name match only. Slash-basename lookup was removed because it
  // shadowed genuine `provider/model` routing whenever a saved combo
  // happened to share the basename. Saved combos referenced as
  // `provider/name` must be stored under that full form, and a request
  // shaped like `provider/model` is then treated as provider routing.
  const combo = combos.find((c) => c.name === modelStr) || combos.find((c) => c.name === stripRecognizedContextSuffix(modelStr));
  if (combo && combo.models && combo.models.length > 0) {
    return combo.models;
  }
  return null;
}

/**
 * Handle combo chat with fallback
 * @param {Object} options
 * @param {string[]} options.models - Array of model strings to try
 * @param {Function} options.handleSingleModel - Dispatch callback (body, modelStr, signal, attemptOptions).
 *   Tool-output vision attempts set attemptOptions.reportComboPolicyRejections.
 * @param {Object} options.log - Logger object
 * @param {string} [options.comboName] - Name of the combo (for round-robin tracking)
 * @param {string} [options.comboStrategy] - Strategy: "fallback" or "round-robin"
 * @param {number|string} [options.comboStickyLimit=1] - Requests per combo model before switching
 * @param {Object} [options.contextRequirements] - Optional per-combo context-window
 *   config ({ minContextWindow, preferLargeContext, contextFilterMode }).
 *   Eligibility (minContextWindow) filters the pool BEFORE rotation so RR/affinity
 *   state is computed over eligible models; preferLargeContext sorts the rotated
 *   targets BEFORE task-aware reordering (upstream #6907 pipeline point).
 * @param {number} [options.comboTimeoutMs=0] - Per-model timeout; 0 disables
 * @returns {Promise<Response>}
 */
/**
 * Return an error message embedded in a successful JSON response.
 * Providers sometimes report backend failures with HTTP 200; cloning preserves
 * the original body for either fallback or direct return.
 * @param {Response} response
 * @returns {Promise<string|null>}
 */
export async function detectUpstreamError(response) {
  if (!response?.ok) return null;
  const contentType = response.headers?.get?.("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json" && !contentType?.endsWith("+json")) return null;
  try {
    const payload = await response.clone().json();
    const message = isString(payload?.error) ?
    payload.error :
    payload?.error?.message ?? payload?.message ?? payload?.detail;
    return isString(message) && message.trim() ? message.trim() : null;
  } catch {
    return null;
  }
}

/** The model/client-unavailable notice a 2xx JSON completion carries as its answer, or null. */
async function detectUnavailableNotice(response) {
  if (!response.headers?.get?.("content-type")?.toLowerCase().includes("json")) return null;
  try {
    const payload = await response.clone().json();
    const text = extractPanelText(payload?.response ?? payload);
    return isUnavailableNotice(text) ? text : null;
  } catch {
    return null;
  }
}

/**
 * Whether a successful (2xx) NON-STREAMING response has a meaningful body.
 * Returns true when the body is empty or a known "empty output" shape despite
 * a 200. Streaming/opaque responses are trusted (caller must not read them).
 *
 * A native Responses envelope (`object: "response"` with native `output`
 * items) is judged by those items and by its status. The envelope's own
 * `text` field is the request's text CONFIGURATION — metadata, not assistant
 * content — so it never makes a completed response with a valid native item
 * look empty (#1072).
 * @param {Response} response
 * @returns {Promise<boolean>}
 */
async function isBodyEmpty(response) {
  let bodyText = "";
  try {
    bodyText = await response.clone().text();
  } catch {
    return false;
  }
  if (!bodyText.trim()) return true;

  let payload;
  try {payload = JSON.parse(bodyText);} catch {return false;}
  if (!payload || Array.isArray(payload) && payload.length === 0) return true;
  if (!isObject(payload) || Object.keys(payload).length === 0) return true;

  if (hasTokenLimitCompletion(payload)) return false;

  // Policy refusals and paused provider turns are valid responses even without text.
  if ((Array.isArray(payload.choices) && payload.choices.some((choice) => choice?.finish_reason === OPENAI_FINISH.CONTENT_FILTER || nonEmptyString(choice?.message?.refusal))) ||
      payload.stop_reason === CLAUDE_STOP.REFUSAL || payload.stop_reason === CLAUDE_STOP.PAUSE_TURN ||
      payload.incomplete_details?.reason === OPENAI_FINISH.CONTENT_FILTER ||
      (Array.isArray(payload.candidates) && payload.candidates.some((candidate) => GEMINI_CONTENT_FILTER_FINISH_REASONS.has(candidate?.finishReason))) ||
      payload.promptFeedback?.blockReason) return false;

  const hasText = (value) => isString(value) && value.trim().length > 0;
  const hasBlock = (block) => hasText(block?.text) || hasText(block?.thinking) ||
    block?.type === CLAUDE_BLOCK.TOOL_USE || block?.type === CLAUDE_BLOCK.SERVER_TOOL_USE ||
    block?.type === RESPONSES_ITEM.FUNCTION_CALL || block?.type === RESPONSES_ITEM.CUSTOM_TOOL_CALL ||
    Boolean(block?.image_url || block?.image || block?.source || block?.audio || block?.file || block?.refusal);

  // Native Responses output items that carry client-usable content.
  const hasNativeOutput = (output) => Array.isArray(output) && output.some((item) =>
    hasResponsesContentItem(item) || hasBlock(item) ||
    (Array.isArray(item?.content) && item.content.some(hasBlock)) ||
    (Array.isArray(item?.summary) && item.summary.some(hasBlock)));

  if (Array.isArray(payload.choices)) {
    if (payload.choices.length === 0) return true;
    return payload.choices.every((choice) => {
      const message = choice?.message ?? choice?.delta;
      if (!message || !isObject(message)) return !hasText(choice?.text);
      return !hasText(choice?.text) && !hasText(message.content) &&
      !(Array.isArray(message.content) && message.content.some(hasBlock)) &&
      !hasText(message.reasoning_content) &&
      !hasText(message.reasoning) && !message.audio &&
      !(Array.isArray(message.tool_calls) && message.tool_calls.length > 0) &&
      !message.function_call;
    });
  }

  if (Object.prototype.hasOwnProperty.call(payload, "content")) {
    return !hasText(payload.content) &&
    !(Array.isArray(payload.content) && payload.content.some(hasBlock)) &&
    !(isObject(payload.content) && hasBlock(payload.content));
  }

  // A queued/in_progress receipt acknowledges an accepted background job even
  // when the envelope carries no output items. Checked before the generic
  // `text` branch so a receipt that also echoes a text configuration stays a
  // receipt instead of being read as an empty body.
  if (isResponsesReceipt(payload)) return false;

  // Native Responses envelope (#1072): the provider echoes the request's text
  // CONFIGURATION (`text: {format: {type: "json_schema"}}`) next to its native
  // output. That field is metadata, not assistant content — the generic `text`
  // branch below reads any non-string `text` as an empty body, which discarded
  // a completed response carrying a valid native item (an image_generation_call)
  // and made combo spend two more attempts and replace the answer with a
  // fallback. Judge the envelope by its native output items and status.
  if (isResponsesEnvelope(payload)) {
    if (hasNativeOutput(payload.output)) return false;
    // No native output: a `text` STRING is still content, while a text
    // configuration object is metadata and leaves the envelope empty.
    return !hasText(payload.text);
  }

  if (Object.prototype.hasOwnProperty.call(payload, "text")) return !hasText(payload.text);
  if (Array.isArray(payload.candidates)) return !payload.candidates.some((candidate) =>
    Array.isArray(candidate?.content?.parts) && candidate.content.parts.some((part) => hasText(part?.text) || part?.functionCall || part?.inlineData?.data || part?.inline_data?.data || part?.fileData || part?.file_data));
  if (Array.isArray(payload.output)) return !hasNativeOutput(payload.output);
  return false;
}

// Task-aware reordering for smart/task strategies. Optional Jev upgrade: when
// configured, the judged tier replaces the keyword/size heuristic level.
// Fail-open, so an unconfigured, slow, broken or unsure classifier leaves the
// heuristic level in place.
async function reorderForTask(models, { body, required, log, signal, jevClassify, decisionBackend, capabilitiesMap }) {
  let task = classifyTask(body);
  const backend = jevClassify && isFunction(decisionBackend) ? await decisionBackend().catch(() => null) : null;
  const judged = jevClassify ? await classifyTaskLevelWithJev(body, log, signal, backend) : null;
  if (judged && judged.level !== task.level) {
    task = { ...task, level: judged.level, weight: taskWeight(judged.level), reasons: [`${judged.source}:${judged.tier}`] };
  }
  const reordered = reorderByTaskWeight(models, task, required, capabilitiesMap);
  if (reordered[0] !== models[0]) {
    const reasons = Array.isArray(task.reasons) && task.reasons.length ? ` (${task.reasons.join(", ")})` : "";
    log.info("COMBO", `smart-route task=${task.level}${reasons} → ${reordered[0]}`);
  }
  return reordered;
}

// Request-content helpers the planner needs; see combo/planning.js.
const PLANNING_HELPERS = Object.freeze({
  getConversationCacheKey,
  detectRequiredCapabilities,
  detectToolOutputCapabilities,
  getFusionRequiredInput,
  reorderByCapabilities,
  filterByInputCapabilities,
  reorderForTask
});

/**
 * Build the ordered attempt plan for a combo request without dispatching.
 * Same pipeline and state updates as handleComboChat; exposed for diagnostics
 * and tests.
 */
export async function planComboRequest(options) {
  return planComboModels(options, PLANNING_HELPERS);
}

// SYNTX can accept a paid generate before a member deadline fires. Its executor
// marks an abort after that send as request-scoped, so the combo waits for the
// cancelled attempt to settle, bounded for a transport that ignores the abort.
const SYNTX_CANCELLATION_SETTLE_MS = 5000;

/** A deadline that left a SYNTX turn unsettled or possibly accepted: terminal, never replayed. */
function comboDeadlineOutcomeUnknownResponse(comboTimeoutMs) {
  const response = errorResponse(
    HTTP_STATUS.GATEWAY_TIMEOUT,
    `Combo member deadline (${comboTimeoutMs}ms) expired after the provider may have accepted the request; it was not retried`
  );
  response.claudeRequestScoped = true;
  return response;
}

/** Explicit no-alias-table mode for handleComboChat: ids are taken as canonical. */
function canonicalProviderIdOnly(value) {
  return value;
}

export async function handleComboChat({
  body,
  models,
  handleSingleModel,
  log,
  comboName,
  comboStrategy,
  comboStickyLimit = 1,
  apiKeyId = null,
  autoSwitch = true,
  // Chat-only: retry once, then fall through, on a 200 whose chat payload is
  // empty. Media routes turn it off; an empty transcript or fetch is a result.
  // Contract (#2766): that single retry is classified with the first response.
  // A tunneled HTTP 200 error is not success. A non-OK retry keeps its status,
  // headers, retry-after, and request-scoped, terminal, and local flags.
  checkEmptyBody = true,
  // Only the chat handler opts in. TTS, image, search and fetch bodies are not
  // a user chat turn (a TTS `input` is the utterance), so they never go to Jev.
  jevClassify = false,
  // Optional async resolver for the classifier backend (e.g. an active Laya
  // connection). Called only when a task-routing strategy actually classifies;
  // returning null keeps the Jev env configuration.
  decisionBackend = null,
  comboTimeoutMs = 0,
  quotaRanker = null,
  lockRanker = null,
  signal = null,
  contextRequirements = null,
  capabilitiesMap = null,
  comboMembers = [],
  // Callback boundary (#2255/#2314): synchronous `resolveProviderId(value)`
  // maps a provider alias to its canonical id (SYNTX settle detection and
  // billing-notice classification). The app wrapper in
  // src/sse/services/combo.js binds the app provider table here, so core never
  // imports UI provider metadata. It is a per-call argument only: never kept in
  // a registry, credentials, or serialized payloads. Omitted means the caller
  // has no alias table and member provider ids are compared as already
  // canonical; a non-function value is rejected.
  resolveProviderId = canonicalProviderIdOnly
}) {
  if (!isFunction(resolveProviderId)) {
    throw new TypeError("handleComboChat resolveProviderId must be a synchronous function");
  }
  const attemptedModels = [];
  const finish = (response, selectedModel = "failed") => annotateRoute(response, {
    kind: "combo",
    identity: { comboName: comboName || body?.model, selectedModel, attemptedModels: [...attemptedModels] },
  });
  const abortedResponse = () => finish(new Response(
    JSON.stringify({ error: { message: "Request aborted" } }),
    { status: 499, headers: { "Content-Type": "application/json" } }
  ));
  if (signal?.aborted) return abortedResponse();

  let plan = planComboModels({
    body, models, log, comboName, comboStrategy, comboStickyLimit, apiKeyId, autoSwitch,
    jevClassify, decisionBackend, quotaRanker, lockRanker, signal, contextRequirements,
    capabilitiesMap, comboMembers
  }, PLANNING_HELPERS);
  // Await only when an async planning step ran, so dispatch timing is unchanged.
  if (plan instanceof Promise) plan = await plan;
  if (!plan.ok) return finish(plan.response);
  const { activeModels, conversationCacheKey, toolOutputMedia } = plan;
  const successAffinity = {
    strategy: comboStrategy, stickyLimit: normalizeStickyLimit(comboStickyLimit),
    weighted: hasWeightedRotation(comboName), comboName, conversationCacheKey, apiKeyId
  };
  const rotatedModels = preferCommittedMember(plan.models, successAffinity);

  let lastError = null;
  let earliestRetryAfter = null;
  let recoveryBlockedTargets = 0;
  let earliestRetryStatus = null;
  let earliestRetryError = null;
  let lastStatus = null;
  // Status and message always come from the SAME failure (upstream 9router
  // #3873). Pinning the status to the first failure while the message tracked
  // the last paired one model's status with another's text. An authentication
  // failure stays the reported cause: a later member's rate limit must not
  // hide a credential problem the operator has to fix.
  const recordFailure = (status, message) => {
    if (lastStatus === 401 || lastStatus === 403) return;
    lastStatus = status;
    lastError = message;
  };
  let requestScopedResult = null;
  let localPolicyRejections = 0;

  // #6733: release the round-robin conversation-affinity pin when the pinned
  // first member fails (see createAffinityRelease).
  const releaseFailedAffinity = createAffinityRelease({
    strategy: comboStrategy,
    stickyLimit: normalizeStickyLimit(comboStickyLimit),
    comboName,
    conversationCacheKey,
    apiKeyId,
    activeModels
  });

  const dispatch = toolOutputMedia.has("vision") ?
    (attemptBody, model, attemptSignal) => handleSingleModel(attemptBody, model, attemptSignal, { reportComboPolicyRejections: true }) :
    handleSingleModel;

  members: for (let i = 0; i < rotatedModels.length; i++) {
    if (signal?.aborted) return abortedResponse();
    const modelStr = rotatedModels[i];
    let selectedModel = publicRouteModel(modelStr);
    const recordPublicAttempt = () => {
      // Distinct private candidates still count as distinct fallback positions.
      attemptedModels[i] = selectedModel === "unknown" ? `unknown-${i + 1}` : selectedModel;
    };
    recordPublicAttempt();
    const finishMember = (response) => finish(response, selectedModel);
    log.info("COMBO", `Trying model ${i + 1}/${rotatedModels.length}: ${modelStr}`);

    let timedOut = false;
    try {
      // Buffer an isolated per-attempt body so fallbacks always start from the
      // caller's original max_tokens value.
      let attemptBody = body;
      const nextMaxTokens = resolveReasoningBufferedMaxTokens(modelStr, body?.max_tokens);
      if (nextMaxTokens !== null && nextMaxTokens !== body?.max_tokens) {
        attemptBody = { ...body, max_tokens: nextMaxTokens };
      }
      // Per-attempt timeout: abort signal stops the underlying request when the
      // deadline fires, so quota/concurrency is released before fallback starts.
      // The timeout is a deadline for the first response; it does not replace
      // the streaming stall/first-chunk timeouts.
      let attemptSignal = null;
      let attemptController = null;
      if (comboTimeoutMs > 0) {
        attemptController = new AbortController();
        attemptSignal = attemptController.signal;
      }

      const runAttempt = async () => {
        if (comboTimeoutMs <= 0) {
          return dispatch(attemptBody, modelStr, attemptSignal);
        }
        let timeoutTimer = null;
        try {
          // MiniMax may already have accepted the POST. Await its cancellation
          // receipt instead of racing into a second model after the deadline.
          if (["minimax-code", "mmcode"].includes(splitModelString(modelStr).provider)) {
            timeoutTimer = setTimeout(() => attemptController.abort(), comboTimeoutMs);
            return await dispatch(attemptBody, modelStr, attemptSignal);
          }
          // An unqualified member (nested combo or bare alias) may also route to SYNTX.
          // Model resolution trims the provider prefix, so this check does too.
          const memberProvider = splitModelString(modelStr).provider.trim().toLowerCase();
          const syntxMember = memberProvider !== "" && resolveProviderId(memberProvider) === "syntx";
          if (!memberProvider || syntxMember) {
            let settleTimer = null;
            const unsettled = new Promise((resolve) => {
              timeoutTimer = setTimeout(() => {
                attemptController.abort();
                settleTimer = setTimeout(() => resolve(null), SYNTX_CANCELLATION_SETTLE_MS);
              }, comboTimeoutMs);
            });
            const pending = dispatch(attemptBody, modelStr, attemptSignal);
            try {
              const settled = await Promise.race([pending, unsettled]);
              if (settled !== null) return settled;
              pending.catch(() => {});
              // Caller cancellation keeps its 499: the catch below returns abortedResponse.
              if (signal?.aborted) throw new DOMException("Request aborted", "AbortError");
              // An unqualified member that never settled keeps the ordinary deadline fallback.
              if (!syntxMember) {
                const err = new Error(`Combo timeout after ${comboTimeoutMs}ms`);
                err.name = "AbortError";
                err.isComboTimeout = true;
                throw err;
              }
              log.warn("COMBO", `Model ${modelStr} did not settle after its ${comboTimeoutMs}ms deadline; not retrying`);
              return comboDeadlineOutcomeUnknownResponse(comboTimeoutMs);
            } finally {
              if (settleTimer) clearTimeout(settleTimer);
            }
          }
          return await Promise.race([
            dispatch(attemptBody, modelStr, attemptSignal),
            new Promise((_, reject) => {
              timeoutTimer = setTimeout(() => {
                const err = new Error(`Combo timeout after ${comboTimeoutMs}ms`);
                err.name = "AbortError";
                err.isComboTimeout = true;
                reject(err);
                attemptController.abort();
              }, comboTimeoutMs);
            })
          ]);
        } finally {
          if (timeoutTimer) clearTimeout(timeoutTimer);
        }
      };

      let result = await runAttempt();
      // One empty-body retry re-enters this classifier. Do not classify it apart
      // from the first response (#2766).
      let emptyBodyRetried = false;
      classifyAttempt: for (;;) {
      const memberRoute = responseRoutes.get(result)?.at(-1);
      if (memberRoute) {
        selectedModel = memberRoute.kind === "combo" ? memberRoute.identity.comboName : memberRoute.identity.resolvedModel;
        recordPublicAttempt();
      }

      if (result.upstreamPartialOutput === true) {
        releaseFailedAffinity(modelStr, i);
        return finishMember(result);
      }

      // A deadline abort after a request-scoped send (SYNTX paid generate) is
      // terminal: the provider may have accepted the turn, so no next member.
      if (result?.status === 499 && result.claudeRequestScoped === true && (attemptSignal?.aborted || signal?.aborted)) {
        if (signal?.aborted) {
          // Caller (or an outer combo's deadline) cancelled: the usual abort envelope, still request-terminal.
          const aborted = abortedResponse();
          aborted.claudeRequestScoped = true;
          return aborted;
        }
        releaseFailedAffinity(modelStr, i);
        log.warn("COMBO", `Model ${modelStr} timed out after ${comboTimeoutMs}ms after a request-scoped send; not retrying`);
        return finishMember(comboDeadlineOutcomeUnknownResponse(comboTimeoutMs));
      }
      // A timed-out attempt may return a 499 Response; treat it as a deadline miss
      // rather than a genuine failure and fall back to the next model.
      if (result?.status === 499 && attemptSignal?.aborted) {
        releaseFailedAffinity(modelStr, i);
        log.warn("COMBO", `Model ${modelStr} timed out after ${comboTimeoutMs}ms, falling to next`);
        continue members;
      }
      if (result.claudeRequestScoped === true) {
        releaseFailedAffinity(modelStr, i);
        return finishMember(result);
      }

      // A provider can tunnel a backend failure through HTTP 200. Classify that
      // payload before recording success so combo fallback can try the next model.
      if (result.ok) {
        const upstreamError = await detectUpstreamError(result);
        if (upstreamError) {
          const { shouldFallback } = checkFallbackError({
            status: result.status,
            errorText: upstreamError,
            headers: result.headers,
            ...splitModelString(modelStr),
          });
          if (!shouldFallback) {
            log.warn("COMBO", `Model ${modelStr} returned 200 with a non-fallback error`);
            return finishMember(result);
          }
          if (comboStrategy === "smart-scoring") updateComboModelScore(comboName, modelStr, false, result.status);
          releaseFailedAffinity(modelStr, i);
          // A 200 has no error status of its own; 503 keeps status and message paired (decolua/9router#4823).
          recordFailure(HTTP_STATUS.SERVICE_UNAVAILABLE, upstreamError);
          log.warn("COMBO", `Model ${modelStr} returned 200 with an error, trying next`);
          continue members;
        }

        // OmniRoute #21066: a 200 saying the model is gone is a failed member.
        const failOverNotice = (notice, status = HTTP_STATUS.GONE, kind = "an unavailable") => {
          const message = sanitizeErrorMessage(notice).slice(0, 300);
          if (comboStrategy === "smart-scoring") updateComboModelScore(comboName, modelStr, false, status);
          releaseFailedAffinity(modelStr, i);
          recordFailure(status, message);
          log.warn("COMBO", `Model ${modelStr} answered 200 with ${kind} notice, trying next`);
        };
        const jsonNotice = await detectUnavailableNotice(result);
        if (jsonNotice) {
          failOverNotice(jsonNotice);
          continue members;
        }

        let successfulResult = result;
        const contentType = (result.headers?.get?.("content-type") || "").toLowerCase();
        if (contentType.includes(SSE_CONTENT_TYPE)) {
          const { hasContent, body: replayBody, streamError, notice, billingNotice } = await peekStreamForContent(result, undefined, { detectUnavailableNotice: true, releaseOnProgress: true, billingNoticeProvider: resolveProviderId(splitModelString(modelStr).provider) });
          if (notice) {
            replayBody?.cancel("combo member reported itself unavailable").catch(() => {});
            failOverNotice(notice);
            continue members;
          }
          if (billingNotice) {
            replayBody?.cancel("combo member answered with a billing notice").catch(() => {});
            failOverNotice(billingNotice, HTTP_STATUS.PAYMENT_REQUIRED, "a billing");
            continue members;
          }
          if (!hasContent && result.claudeFast === true) {
            releaseFailedAffinity(modelStr, i);
            return finishMember(replayBody ? preserveRouteResponse(result, new Response(replayBody, {
              status: result.status,
              statusText: result.statusText,
              headers: result.headers
            })) : result);
          }
          if (!hasContent) {
            replayBody?.cancel("combo stream contained no meaningful frame").catch(() => {});
            // A request-scoped refusal (invalid request, context too long) may
            // still fall to another model, but it says nothing about this
            // model's health (OmniRoute #14585).
            const requestScoped = isRequestScopedStreamError(streamError);
            if (requestScoped) {
              // SSE envelopes have no HTTP status; these typed request errors
              // project to 400 and remain a candidate if no member succeeds.
              requestScopedResult ??= errorResponse(
                getClientStatusFromError(HTTP_STATUS.BAD_REQUEST, streamError.message),
                streamError.message
              );
            }
            if (comboStrategy === "smart-scoring" && !requestScoped) {
              updateComboModelScore(comboName, modelStr, false, HTTP_STATUS.SERVICE_UNAVAILABLE);
            }
            releaseFailedAffinity(modelStr, i);
            recordFailure(HTTP_STATUS.SERVICE_UNAVAILABLE, "Provider returned an empty stream");
            log.warn("COMBO", `Model ${modelStr} returned an empty stream, trying next`);
            continue members;
          }
          if (replayBody) {
            successfulResult = preserveRouteResponse(result, new Response(replayBody, {
              status: result.status,
              statusText: result.statusText,
              headers: result.headers
            }));
          }
        } else if (checkEmptyBody && !body?.stream && await isBodyEmpty(result)) {
          // The retry is classified from the top of this loop, so it cannot
          // skip tunneled-error, fallback, or local-flag handling (#2766).
          if (!emptyBodyRetried) {
            emptyBodyRetried = true;
            log.warn("COMBO", `Model ${modelStr} returned 200 but empty body, retrying once`);
            // Reuse runAttempt so the retry keeps the buffered attemptBody,
            // attemptSignal, and comboTimeoutMs deadline from the first attempt.
            result = await runAttempt();
            continue classifyAttempt;
          }
          if (comboStrategy === "smart-scoring") updateComboModelScore(comboName, modelStr, false, HTTP_STATUS.BAD_GATEWAY);
          releaseFailedAffinity(modelStr, i);
          recordFailure(HTTP_STATUS.BAD_GATEWAY, "Provider returned empty content");
          log.warn("COMBO", `Model ${modelStr} still empty after retry, falling to next`);
          continue members;
        }

        if (comboStrategy === "smart-scoring") updateComboModelScore(comboName, modelStr, true, null);
        if (comboStrategy === "round-robin") {
          recordRoundRobinServed({ models: activeModels, rotatedModels, comboName, stickyLimit: comboStickyLimit, servedModel: modelStr });
        }
        if (!signal?.aborted && !attemptSignal?.aborted &&
            !result[Symbol.for("durindoor.localSchemaError")]) {
          commitSuccessfulComboMember({ ...successAffinity, body, models: activeModels, model: modelStr });
        }
        log.info("COMBO", `Model ${modelStr} succeeded · ATTEMPT ${i + 1}/${rotatedModels.length}`);
        return finishMember(jevClassify ? preserveRouteResponse(successfulResult,
          withRouteResponseHeaders(successfulResult, { combo: comboName, attempts: i + 1 })) : successfulResult);
      }

      if (result[Symbol.for("durindoor.localSchemaError")]) {
        releaseFailedAffinity(modelStr, i);
        return finishMember(result);
      }

      if (result.headers?.get?.(ACCEPTED_JOB_HEADER)) {
        releaseFailedAffinity(modelStr, i);
        log.warn("COMBO", `Model ${modelStr} failed after the provider accepted the job; not trying other models`, { status: result.status });
        return finishMember(result);
      }

      // Extract error info from response
      let errorText = result.statusText || "";
      let errorBody = null;
      let retryAfter = null;
      // True only when the provider body was not JSON. A provider body is
      // upstream content and never a locally generated lifecycle event.
      let plainProviderBody = false;
      try {
        // Read one clone so direct-return paths retain the original body.
        const rawText = await result.clone().text();
        try {
          errorBody = JSON.parse(rawText);
          errorText = errorBody?.error?.message || errorBody?.error || errorBody?.message || errorText;
          retryAfter = errorBody?.retryAfter ?? errorBody?.error?.retry_after ?? null;
        } catch {
          // Preserve a bounded provider message for the fallback classifier.
          if (rawText && rawText.trim()) {
            plainProviderBody = true;
            errorText = rawText.substring(0, PLAIN_ERROR_TEXT_LIMIT);
          }
        }
      } catch {
        // Body unreadable — keep the status text
      }
      // Normalize error text to string (Worker-safe)
      if (!isString(errorText)) {
        try {errorText = JSON.stringify(errorText);} catch {errorText = String(errorText);}
      }

      if (isConnectionRecoveryDiagnostic(result.status, errorText)) recoveryBlockedTargets++;

      // A client-side abort that surfaced without a 499 (bare
      // request_signal_aborted / "Client disconnected" / "operation was aborted"
      // defaulting to 502) is a local stream lifecycle event, not a provider
      // failure. Do not spend a fallback attempt or accrue cooldown on it
      // (OmniRoute #7907/#7908) — surface the abort directly.
      // A provider's own body is upstream content: a plain-text body that
      // repeats an abort marker must not be reinterpreted as a locally
      // generated lifecycle event, so that path classifies the status text.
      if (isLocalStreamLifecycleError(plainProviderBody ? result.statusText : errorText)) {
        releaseFailedAffinity(modelStr, i);
        return abortedResponse();
      }

      // A local metadata failure is not an upstream or account-health signal.
      if (result[LOCAL_REQUEST_ERROR]) {
        releaseFailedAffinity(modelStr, i);
        requestScopedResult ??= result;
        continue members;
      }
      if (result[LOCAL_POLICY_REJECTION]) {
        localPolicyRejections++;
        releaseFailedAffinity(modelStr, i);
        continue members;
      }

      // Check if should fallback to next model
      const { shouldFallback, requestScoped, terminal } = checkFallbackError({
        status: result.status,
        errorText,
        headers: result.headers,
        structuredError: errorBody,
        ...splitModelString(modelStr),
      });

      // A request-scoped 4xx (validation, unsupported parameter, context overflow)
      // means this member cannot serve THIS request, not that its credential is
      // unhealthy. Try the next member without cooldown, waiting, or a smart-scoring
      // penalty (same rule as request-scoped stream refusals above). Upstream
      // 9router 5cdcddf5 (#5057). A wrong-model rejection is terminal for account
      // rotation (#750), but the next member names another model (upstream #4340).
      // 401/403 stay terminal: they include local key and model access denials.
      const modelRejected = MODEL_REJECTION_STATUSES.has(result.status) && isWrongModelError(errorText);
      if (!shouldFallback && (requestScoped || modelRejected)) {
        releaseFailedAffinity(modelStr, i);
        requestScopedResult ??= result;
        recordFailure(result.status, errorText || String(result.status));
        log.warn("COMBO", `Model ${modelStr} rejected the request (${result.status}), trying next`, { status: result.status });
        continue members;
      }

      if (!shouldFallback) {
        if (comboStrategy === "smart-scoring") updateComboModelScore(comboName, modelStr, false, result.status);
        log.warn("COMBO", `Model ${modelStr} failed (no fallback)`, { status: result.status });
        return finishMember(result);
      }

      // Billing and authentication failures can rotate without offering a reset.
      if (!terminal && result.status !== 401 && result.status !== 403) {
        const reset = comboRetryAfter(result, retryAfter, Date.now());
        if (reset !== null && (earliestRetryAfter === null || reset < earliestRetryAfter)) {
          earliestRetryAfter = reset;
          earliestRetryStatus = result.status;
          earliestRetryError = errorText || String(result.status);
        }
      }

      if (comboStrategy === "smart-scoring") updateComboModelScore(comboName, modelStr, false, result.status);

      // Transient failures fall through immediately; the next member may be healthy.
      // Fallback to next model
      releaseFailedAffinity(modelStr, i);
      recordFailure(result.status, errorText || String(result.status));
      log.warn("COMBO", `Model ${modelStr} failed, trying next`, { status: result.status });
      continue members;
      }
    } catch (error) {
      // The provider already completed billable work. A ledger failure must not
      // become another dispatch, a provider-health penalty, or a masked abort.
      if (error?.code === "USAGE_ACCOUNTING_FAILED") throw error;
      if (signal?.aborted) return abortedResponse();
      if (error?.isComboTimeout) {
        // Deadline miss is not a real failure; skip setting lastError so the final
        // "all models failed" message stays on the most recent genuine failure.
        releaseFailedAffinity(modelStr, i);
        log.warn("COMBO", `Model ${modelStr} timed out after ${comboTimeoutMs}ms, falling to next`);
        continue;
      }
      // A timeout abort was already handled above; any other AbortError here is
      // unexpected — treat it as a fallback-able error so the combo continues.
      if (error?.name === "AbortError") {
        releaseFailedAffinity(modelStr, i);
        log.warn("COMBO", `Model ${modelStr} aborted, trying next`);
        continue;
      }
      // Catch unexpected exceptions to ensure fallback continues
      releaseFailedAffinity(modelStr, i);
      recordFailure(500, error.message || String(error));
      log.warn("COMBO", `Model ${modelStr} threw error, trying next`, { error: lastError });
    }
  }

  // Keep the trusted marker through nested fallback. Every candidate must reject locally.
  if (rotatedModels.length > 0 && recoveryBlockedTargets === rotatedModels.length) {
    return finish(unavailableResponse(
      HTTP_STATUS.SERVICE_UNAVAILABLE,
      "All combo targets are waiting for connection recovery",
      null,
      ""
    ));
  }

  if (localPolicyRejections > 0 && localPolicyRejections === rotatedModels.length) {
    return finish(comboPolicyRejection(toolOutputMedia.has("vision")));
  }

  // A member rejected the request itself: return its own response (status and
  // body) instead of the synthesized envelope, so the client sees the real cause.
  // A transient failure with a retry hint wins: another member may serve the
  // request once it recovers, so the client keeps the Retry-After (#1433).
  // Only a retry hint still in the future beats the request-scoped rejection.
  if (requestScopedResult && earliestRetryAfter > Date.now()) {
    const retryHuman = formatRetryAfter(earliestRetryAfter);
    log.warn("COMBO", `No model served the request; returning the retryable failure | ${earliestRetryError} (${retryHuman})`);
    return finish(unavailableResponse(getClientStatusFromError(earliestRetryStatus, earliestRetryError), earliestRetryError, earliestRetryAfter, retryHuman));
  }
  if (requestScopedResult) {
    log.warn("COMBO", `No model served the request; returning the first request-scoped failure (${requestScopedResult.status})`);
    return finish(requestScopedResult);
  }

  // All models failed
  // Use 503 (Service Unavailable) rather than 406 (Not Acceptable) — 406 implies
  // the request itself is invalid, but here the providers are simply unavailable
  // or have no active credentials. 503 is more accurate and retryable by clients.
  const allDisabled = lastError && lastError.toLowerCase().includes("no credentials");
  const status = allDisabled ? HTTP_STATUS.SERVICE_UNAVAILABLE : getClientStatusFromError(lastStatus, lastError);
  const msg = lastError || "All combo models unavailable";

  if (earliestRetryAfter > Date.now() && status !== 401 && status !== 403) {
    const retryHuman = formatRetryAfter(earliestRetryAfter);
    log.warn("COMBO", `All models failed | ${msg} (${retryHuman})`);
    return finish(unavailableResponse(status, msg, earliestRetryAfter, retryHuman));
  }

  log.warn("COMBO", `All models failed | ${msg}`);
  return finish(new Response(
    JSON.stringify({ error: { message: msg } }),
    { status, headers: { "Content-Type": "application/json" } }
  ));
}

/**
 * Extract assistant text from a non-stream completion across formats
 * (OpenAI chat, Claude messages, Gemini, OpenAI Responses). Returns "" if none.
 * Panel responses are already translated to the client format by chatCore, so the
 * leaf content→string step reuses the translator's own extractTextContent.
 */
function extractPanelText(json) {
  if (!json || !isObject(json)) return "";

  // OpenAI chat completion
  const choice = json.choices?.[0];
  if (choice) {
    const msg = choice.message ?? choice.delta ?? {};
    const t = extractTextContent(msg.content);
    if (t.trim()) return t;
    if (isString(choice.text) && choice.text.trim()) return choice.text;
  }

  // Claude messages (text blocks share OpenAI's {type:"text"} shape)
  const claudeText = extractTextContent(json.content);
  if (claudeText.trim()) return claudeText;

  // Gemini (parts carry .text without a type discriminator)
  const parts = json.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) {
    const t = parts.map((p) => p?.text || "").join("");
    if (t.trim()) return t;
  }

  // OpenAI Responses API
  if (Array.isArray(json.output)) {
    const t = json.output.
    flatMap((o) => Array.isArray(o.content) ? o.content.map((c) => c?.text || "") : []).
    join("");
    if (t.trim()) return t;
  }

  return "";
}

/**
 * Append a synthesized user turn to whichever message array the request format uses.
 * Preserves the original conversation + system prompt so the judge has full context.
 *
 * Shape contract (#2763): the turn must land in the shape the request is actually
 * in, because each format's translator rebuilds its own turn list from that shape.
 * Chat bodies carry `messages`, Responses bodies carry `input` (an item array or a
 * plain string), Gemini bodies carry `contents`. A Responses body whose `input` is
 * a plain string is the one shape with no array to append to: adding a Chat
 * `messages` array beside it would be silently discarded, because the
 * Responses→Chat translation rebuilds `messages` from `input` and would leave the
 * judge with the original prompt only — no panel answers, no judge directive. So a
 * string `input` becomes an item array that keeps the original prompt and adds the
 * judge turn after it. `instructions` stays untouched and still reaches the judge
 * as the system turn.
 */
function appendUserTurn(body, text) {
  const next = { ...body };
  if (Array.isArray(body.messages)) {
    next.messages = [...body.messages, { role: "user", content: text }];
  } else if (Array.isArray(body.input)) {
    next.input = [...body.input, { role: "user", content: text }];
  } else if (isString(body.input)) {
    next.input = [
      { role: "user", content: body.input },
      { role: "user", content: text },
    ];
  } else if (Array.isArray(body.contents)) {
    next.contents = [...body.contents, { role: "user", parts: [{ text }] }];
  } else {
    next.messages = [{ role: "user", content: text }];
  }
  return next;
}

/**
 * Build the judge directive. Per OpenRouter's Fusion design, the judge does NOT
 * merge — it analyzes (consensus / contradictions / partial coverage / unique
 * insights / blind spots) then writes one answer grounded in that analysis.
 * ~3/4 of fusion's quality lift comes from this synthesis step.
 *
 * Sources are anonymized ("Source N") so the judge weighs substance, not the
 * reputation of a model brand.
 */
function buildJudgePrompt(answers) {
  const panel = answers.
  map((a, i) => `[Source ${i + 1}]\n${a.text}`).
  join("\n\n");

  return [
  `You are the JUDGE in a model-fusion panel. ${answers.length} expert models independently answered the user's most recent request. Their responses are below, anonymized by source.`,
  "",
  "Do NOT mention that multiple models were used, and do NOT refer to the sources. Produce ONE authoritative final answer addressed directly to the user.",
  "",
  "First, internally analyze the panel along these dimensions: consensus (points most sources agree on — treat as higher-confidence), contradictions (where they disagree — resolve with your own judgment), partial coverage, unique insights only one source surfaced, and blind spots every source missed. Then write the best possible final answer grounded in that analysis — more complete and correct than any single response, with no filler.",
  "",
  "=== PANEL RESPONSES ===",
  panel,
  "=== END PANEL RESPONSES ===",
  "",
  "Now write the final answer to the user's original request."].
  join("\n");
}

// Fusion tuning. Overridable per-combo via settings.comboStrategies[name].
const FUSION_DEFAULTS = {
  minPanel: 2, // answers needed before stragglers get a grace window
  stragglerGraceMs: 8000, // wait this long for laggards once quorum is reached
  panelHardTimeoutMs: 90000, // absolute cap so one hung model can't stall forever
  panelCancelDrainTimeoutMs: 5000 // wait for canceled calls to release quota before judge
};

/**
 * Collect panel responses with quorum-grace: as soon as `minPanel` calls succeed,
 * start a short grace timer for the rest, then proceed with whatever arrived. This
 * caps the straggler penalty (the slowest model otherwise dominates wall time) while
 * still preferring a full panel when everyone is fast. Bounded by a hard timeout.
 * Returns a stable sparse snapshot plus the indexes still running at cutoff.
 * Late settlements must not mutate the panel that will be sent to the judge.
 */
function collectPanel(calls, { minPanel, stragglerGraceMs, panelHardTimeoutMs }) {
  return new Promise((resolve) => {
    const out = new Array(calls.length);
    let settled = 0;
    let ok = 0;
    let finished = false;
    let graceTimer = null;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(hardTimer);
      if (graceTimer) clearTimeout(graceTimer);
      const results = out.slice();
      const pendingIndexes = Array.from({ length: results.length }, (_, index) =>
      results[index] === undefined ? index : null
      ).filter((index) => index !== null);
      resolve({ results, pendingIndexes });
    };
    const hardTimer = setTimeout(finish, panelHardTimeoutMs);
    calls.forEach((p, i) => {
      Promise.resolve(p).
      then((v) => {out[i] = v;}).
      catch((e) => {out[i] = { __error: e };}).
      finally(() => {
        settled++;
        if (out[i] && out[i].ok) ok++;
        if (settled === calls.length) return finish();
        if (ok >= minPanel && !graceTimer) graceTimer = setTimeout(finish, stragglerGraceMs);
      });
    });
  });
}

async function drainCancelledPanelCalls(calls, pendingIndexes, timeoutMs) {
  if (pendingIndexes.length === 0) return true;
  let timer = null;
  const drained = Promise.allSettled(pendingIndexes.map((index) => calls[index])).then(() => true);
  const timedOut = new Promise((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([drained, timedOut]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Handle a fusion combo: fan the prompt out to every panel model in parallel,
 * then a judge model synthesizes one final answer from all panel responses.
 *
 * Panel calls are forced non-streaming with tools stripped (the judge needs
 * complete prose to synthesize). The judge call keeps the client's original
 * stream flag + tools, so streaming and downstream tool use still work.
 *
 * Speed: quorum-grace collection caps the straggler penalty. Quality: the judge
 * runs the consensus/contradiction/blind-spot analysis before writing.
 *
 * Zero panel answers return 403 for unanimous local policy denial, otherwise 503.
 * A lone survivor answers directly unless an explicit judge is configured.
 *
 * @param {Object} options
 * @param {Object} options.body - Request body (client format)
 * @param {string[]} options.models - Panel model strings
 * @param {Function} options.handleSingleModel - (body, modelStr) => Promise<Response>
 * @param {Object} options.log - Logger
 * @param {string} [options.comboName] - Combo name (logging)
 * @param {string} [options.judgeModel] - Judge model; falls back to panel[0]
 * @param {Object} [options.tuning] - Override FUSION_DEFAULTS (minPanel, grace, timeout)
 * @param {boolean} [options.autoSwitch=true] - Admit only media-capable panel/judge
 *   models and preserve media tool histories; false keeps legacy panel flattening.
 * @param {Object} [options.contextRequirements] - Optional per-combo context-window
 *   requirements; filters the panel BEFORE fan-out so an ineligible model is
 *   never called (same eligibility semantics as handleComboChat).
 * @returns {Promise<Response>}
 */
export async function handleFusionChat({ body, models, handleSingleModel, log, comboName, judgeModel, tuning, contextRequirements = null, capabilitiesMap = null, autoSwitch = true }) {
  const allModels = Array.isArray(models) ? models.filter(Boolean) : [];
  if (allModels.length === 0) {
    return new Response(
      JSON.stringify({ error: { message: "Fusion combo has no models" } }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  // Members that do not resolve to a provider/model id cannot be evaluated for
  // context requirements. Fail controlled instead of silently treating them
  // as eligible/unknown in the panel.
  const memberCheck = validateContextRequirementsMembers(allModels, contextRequirements);
  if (!memberCheck.ok) {
    log.warn("FUSION", memberCheck.message);
    return new Response(
      JSON.stringify({ error: { message: memberCheck.message } }),
      { status: memberCheck.status, headers: { "Content-Type": "application/json" } }
    );
  }

  // Context-requirements eligibility filter must run here too: the fusion
  // branch in chat.js returns before handleComboChat, so without this call a
  // configured min-context filter would be silently ignored for fusion combos.
  const eligibleModels = filterByContextRequirements(allModels, contextRequirements, log, capabilitiesMap);
  const requiredInput = [...new Set([
    ...getFusionRequiredInput(body),
    ...(autoSwitch ? [...detectRequiredCapabilities(body)].filter((cap) => HARD_CAPS.has(cap)) : [])
  ])];
  const toolOutputVision = requiredInput.includes("vision") && detectToolOutputCapabilities(body).has("vision");
  const capableModels = filterByInputCapabilities(eligibleModels, requiredInput, capabilitiesMap);
  // Fusion cannot synthesize missing media. Validate the panel and any explicit
  // judge before fan-out; never silently replace an operator-selected judge.
  if (requiredInput.length > 0 && (capableModels.length === 0 ||
  judgeModel?.trim() && filterByInputCapabilities([judgeModel.trim()], requiredInput, capabilitiesMap).length === 0)) {
    return new Response(
      JSON.stringify({ error: { message: `Fusion requires [${requiredInput.join(",")}] input support`, type: "invalid_request_error", code: "capability_unavailable" } }),
      { status: HTTP_STATUS.BAD_REQUEST, headers: { "Content-Type": "application/json" } }
    );
  }
  const panel = sortByContextSize(capableModels, contextRequirements, log, capabilitiesMap);
  if (!Array.isArray(panel) || panel.length === 0) {
    const msg = `Combo "${comboName}" has no models matching context requirements`;
    log.warn("FUSION", msg);
    return new Response(
      JSON.stringify({ error: { message: msg } }),
      { status: 503, headers: { "Content-Type": "application/json" } }
    );
  }

  // A single-model fusion has nothing to fuse — unless the operator pinned an
  // explicit judgeModel (#6607 / #6455): then that lone model becomes the
  // panel-of-one and the configured judge still synthesizes the answer, so a
  // persisted judgeModel is never silently discarded. Without an explicit
  // judge, answer directly (judge would equal panel[0], nothing to fuse).
  const mediaBody = autoSwitch ? liftChatToolMedia(body) : body;
  const dispatchBody = requiredInput.length > 0 ? { ...mediaBody,
    [FUSION_REQUIRED_INPUT]: requiredInput } : mediaBody;
  if (panel.length === 1) {
    if (judgeModel && judgeModel.trim()) {

      // fall through to shared fan-out/judge path with a one-member panel
    } else {
      const result = await handleSingleModel(dispatchBody, panel[0]);
      return toolOutputVision && result?.[LOCAL_POLICY_REJECTION] ? comboPolicyRejection(true) : result;
    }
  }

  const cfg = { ...FUSION_DEFAULTS, ...(tuning || {}) };
  // #6521 (#6454): allow minPanel as low as 1 (was floor 2) so a 2-model panel
  // can proceed on a single answer instead of waiting for a quorum that never
  // arrives. Sanitize non-finite/fractional tuning so a NaN/Infinity value
  // can't disable the grace timer and stall until the hard timeout.
  const rawMin = Number(cfg.minPanel);
  const safeMin = Number.isFinite(rawMin) ? Math.floor(rawMin) : FUSION_DEFAULTS.minPanel;
  const minPanel = Math.min(Math.max(1, safeMin), panel.length);
  const judge = judgeModel && judgeModel.trim() ? judgeModel.trim() : panel[0];
  log.info("FUSION", `Combo "${comboName}" | panel=${panel.length} [${panel.join(", ")}] | judge=${judge} | quorum=${minPanel}`);

  // 1. Fan out to the panel in parallel: non-streaming, tools stripped (we want prose).
  const { tools, tool_choice, stream_options, ...rest } = dispatchBody;
  // Fusion runs panel models non-streaming; drop stream_options too, or providers
  // like DeepSeek reject it with "stream_options should be set along with stream = true".
  // See issue #3024.
  const makePanelBody = () => {
    // Panel executors may translate or otherwise mutate their request. Each concurrent
    // call needs its own graph so mutations cannot leak to siblings or the original/judge.
    const panelBody = { ...structuredClone(rest), stream: false };
    // structuredClone omits symbols; preserve admission provenance explicitly.
    if (rest[LIFTED_TOOL_MEDIA]) panelBody[LIFTED_TOOL_MEDIA] = [...rest[LIFTED_TOOL_MEDIA]];
    if (requiredInput.length > 0) panelBody[FUSION_REQUIRED_INPUT] = [...requiredInput];
    // Media tool histories must retain native call/result IDs and media blocks.
    // Keep legacy prose flattening when media admission is off or unnecessary.
    const hasMedia = requiredInput.length > 0;
    if (!hasMedia && Array.isArray(panelBody.messages)) {
      panelBody.messages = ensureTrailingUserTurn(flattenToolHistory(panelBody.messages));
    } else if (!hasMedia && Array.isArray(panelBody.input)) {
      panelBody.input = ensureTrailingUserTurn(flattenToolHistory(panelBody.input));
    }
    return panelBody;
  };

  const t0 = Date.now();
  const panelControllers = panel.map(() => new AbortController());
  const calls = panel.map((m, index) => Promise.resolve().
  then(() => handleSingleModel(makePanelBody(), m, true, panelControllers[index].signal)));
  const { results: settled, pendingIndexes } = await collectPanel(calls, { ...cfg, minPanel });
  for (const index of pendingIndexes) {
    const controller = panelControllers[index];
    if (!controller.signal.aborted) controller.abort("fusion_panel_complete");
  }
  if (pendingIndexes.length > 0) {
    const rawDrainTimeout = Number(cfg.panelCancelDrainTimeoutMs);
    const drainTimeoutMs = Number.isFinite(rawDrainTimeout) && rawDrainTimeout > 0 ?
    Math.min(Math.floor(rawDrainTimeout), FUSION_DEFAULTS.panelCancelDrainTimeoutMs) :
    FUSION_DEFAULTS.panelCancelDrainTimeoutMs;
    const drained = await drainCancelledPanelCalls(calls, pendingIndexes, drainTimeoutMs);
    if (!drained) {
      log.warn("FUSION", "Canceled panel calls did not acknowledge cleanup before the drain deadline");
      return new Response(
        JSON.stringify({ error: { message: "Fusion panel cleanup timed out" } }),
        { status: 503, headers: { "Content-Type": "application/json" } }
      );
    }
  }
  log.info("FUSION", `fan-out collected in ${Date.now() - t0}ms`);

  // 2. Collect successful answers.
  const answers = [];
  for (let i = 0; i < settled.length; i++) {
    const res = settled[i];
    const model = panel[i];
    if (!res) {log.warn("FUSION", `Panel ${model} dropped (straggler/timeout)`);continue;}
    if (res.__timeout) {log.warn("FUSION", `Panel ${model} timed out`);continue;}
    if (res.__error) {log.warn("FUSION", `Panel ${model} threw`, { error: res.__error?.message || String(res.__error) });continue;}
    if (!res.ok) {log.warn("FUSION", `Panel ${model} failed`, { status: res.status });continue;}
    try {
      const json = await res.clone().json();
      const text = extractPanelText(json);
      if (text) {
        answers.push({ model, text });
        log.info("FUSION", `Panel ${model} ok (${text.length} chars)`);
      } else {
        log.warn("FUSION", `Panel ${model} returned empty content`);
      }
    } catch (e) {
      log.warn("FUSION", `Panel ${model} unparseable`, { error: e.message || String(e) });
    }
  }

  // 3. Degrade gracefully when the panel is too thin to fuse.
  if (answers.length === 0) {
    if (pendingIndexes.length === 0 && settled.every((res) => res?.[LOCAL_POLICY_REJECTION] === true)) {
      return comboPolicyRejection(toolOutputVision);
    }
    log.warn("FUSION", "All panel models failed");
    return new Response(
      JSON.stringify({ error: { message: "All fusion panel models failed" } }),
      { status: 503, headers: { "Content-Type": "application/json" } }
    );
  }
  if (answers.length === 1) {
    // #6607 (#6455): with a single surviving panel answer, the cheap shortcut
    // (return that answer directly) is only valid when the judge WOULD have
    // been that same model anyway (judge === panel[0], i.e. no explicit
    // judgeModel). When the operator configured an explicit judgeModel, honor
    // it: run the judge over the lone collected answer instead of silently
    // replaying the survivor and discarding the judge configuration.
    const explicitJudge = judgeModel && judgeModel.trim();
    if (!explicitJudge) {
      log.info("FUSION", `Only ${answers[0].model} succeeded — answering directly (no fusion)`);
      return handleSingleModel(dispatchBody, answers[0].model);
    }
    log.info("FUSION", `Only ${answers[0].model} succeeded — still judging with explicit ${judge}`);
  }

  // 4. Judge analyzes + writes one final answer (streams to client if requested).
  const judgeBody = appendUserTurn(dispatchBody, buildJudgePrompt(answers));
  log.info("FUSION", `Judging ${answers.length} answers with ${judge}`);
  return handleSingleModel(judgeBody, judge);
}
