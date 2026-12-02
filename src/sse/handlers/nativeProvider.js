import { parseMediaType } from "../../shared/utils/mediaType.js";
import { admit } from "../services/admission.js";
import { getApiKeyById } from "@/lib/localDb";
import { errorResponse, readBoundedResponseText, sanitizeErrorMessageWithSecrets } from "open-sse/utils/error.js";
import { HTTP_STATUS } from "open-sse/config/runtimeConfig.js";
import { proxyAwareFetch } from "open-sse/utils/proxyFetch.js";
import { getProviderCredentialsWithQuotaPreflight } from "../services/auth.js";
import { enforceApiKeyModelPolicy } from "../services/apiKeyPolicy.js";
import { nativeDirectSessionAllowed, nativeUsageAdmission, observeNativeResponse } from "../services/nativeUsage.js";
import { getModelInfo } from "../services/model.js";
import REGISTRY from "open-sse/providers/registry/index.js";
import { findNativeOperation, nativeOrigin } from "./nativeProviderConfig.js";
import nativeModelSlots from "open-sse/handlers/nativeModelSlots.cjs";
import { isBoolean, isObject, isRecord, isString } from "../../shared/utils/typeChecks.js";
import { createNativeResourceOwner, readNativeResourceOwner } from "../services/nativeResourceOwners.js";
import { resolveCredentialProxyOptions } from "open-sse/services/oauthCredentialManager.js";
import { resolveResourceOwner } from "../services/resourceOwnership.js";
import { applyEdits, findNodeAtLocation, modify, parseTree } from "jsonc-parser";
import { getBillingEpoch } from "@/lib/db/repos/usageRepo.js";
import { annotateClientAdmissionFailure } from "open-sse/services/operationalMetrics.js";
const { collectNativeModelSlots } = nativeModelSlots;

const MAX_ERROR_BYTES = 8192;
const MAX_RESOURCE_LIST_REQUESTS = 10;
const RESOURCE_ID_NAMES = ["id", "task_id", "file_id", "voice_id", "request_id"];
const MAX_VOICE_REFERENCES = 16;
// Same alphabet findNativeOperation accepts for a resource ID in a path.
const RESOURCE_ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const FORWARD_HEADERS = new Set(["accept", "content-type", "anthropic-version", "anthropic-beta", "anthropic-workspace-id", "idempotency-key", "openai-beta", "x-client-request-id"]);
function fail(status, message) {
  return errorResponse(status, message);
}


// Check every ancestor used by model collection before JSON.parse and the tree
// can disagree about which duplicate property supplies the policy identity.
function hasAmbiguousModelPath(node, paths) {
  if (!node) return false;
  if (Array.isArray(paths)) return node.type === "array" && (node.children || []).some((child) => hasAmbiguousModelPath(child, paths[0]));
  if (node.type !== "object") return false;
  for (const [key, childPaths] of Object.entries(paths)) {
    const matches = (node.children || []).filter((property) => property.children?.[0]?.value === key);
    if (matches.length > 1) return true;
    if (matches.length && childPaths && hasAmbiguousModelPath(matches[0].children?.[1], childPaths)) return true;
  }
  return false;
}
const modelHolder = { model: null, tools: [{ type: null, model: null }] };
const modelPaths = {
  ...modelHolder,
  session: { ...modelHolder, type: null, delegation: { responses: modelHolder }, audio: { input: { transcription: { model: null } } } },
  input_audio_transcription: { model: null },
};
const batchModelPaths = { ...modelPaths, requests: [{ params: modelHolder }] };

// Every `voice_id` property at any depth (case-insensitive, duplicates kept), so
// voice_setting and timber_weights entries are all authorized. Non-strings → null.
function collectVoiceIds(node, ids = []) {
  for (const child of node?.children || []) {
    if (child.type !== "property") { collectVoiceIds(child, ids); continue; }
    const [key, value] = child.children || [];
    if (String(key?.value).toLowerCase() === "voice_id") ids.push(value?.type === "string" ? value.value : null);
    collectVoiceIds(value, ids);
  }
  return ids;
}

/**
 * MiniMax system voice IDs for the selected account, read from the same
 * `get_voice` catalog the dashboard uses. Returns null when the catalog cannot
 * be read, so callers fail closed.
 */
async function minimaxSystemVoiceIds(origin, authorization, credentials, signal) {
  const headers = new Headers({ authorization, "content-type": "application/json", "accept-encoding": "identity" });
  let response;
  try {
    response = await proxyAwareFetch(new URL("/v1/get_voice", origin), { method: "POST", headers, body: JSON.stringify({ voice_type: "all" }), signal, redirect: "error" }, resolveCredentialProxyOptions(credentials));
  } catch { return null; }
  if (!response.ok) { await response.body?.cancel(); return null; }
  let catalog;
  try { catalog = await response.json(); } catch { return null; }
  if ((catalog?.base_resp && catalog.base_resp.status_code !== 0) || !Array.isArray(catalog?.system_voice)) return null;
  return new Set(catalog.system_voice.map((entry) => entry?.voice_id).filter(isString));
}

function connectionHeader(response, connectionId) {
  const headers = new Headers(response.headers);
  headers.set("x-9router-connection-id", String(connectionId));
  headers.set("Access-Control-Expose-Headers", "x-9router-connection-id");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function forwardError(response, credentials) {
  const text = await readBoundedResponseText(response, { maxBytes: MAX_ERROR_BYTES });
  let message = text || `Native provider returned HTTP ${response.status}`;
  try {
    const parsed = JSON.parse(text);
    message = parsed.error?.message || parsed.message || parsed.base_resp?.status_msg || message;
  } catch { /* Non-JSON errors still pass through the common secret redactor. */ }
  return errorResponse(response.status, sanitizeErrorMessageWithSecrets(message,
    [credentials.apiKey, credentials.accessToken, credentials.refreshToken, credentials.providerSpecificData?.connectionProxyUrl]));
}

/**
 * Native vendor proxy. Account pins select credentials, never resource owners.
 * Anthropic files and batches require recorded ownership, including list entries;
 * only the existing operator authorization may cross owners, not unknown records.
 * Inspect JSON before forwarding so model and background policy binds to the
 * dispatched body. Reject ambiguous model paths and non-string form models;
 * reconstructed forms use a fresh transport boundary. Opaque bytes are reserved
 * for file operations.
 *
 * An operation's optional previous-resource field (OpenAI Responses
 * `previous_response_id`) is authorized before dispatch. Omit it to start a new
 * response. When present, it must be one well-formed string, spelled exactly, in
 * the JSON body only. It needs an owner recorded on the selected connection in
 * the current billing epoch, matching the caller (or operator permission) and
 * the creation model. Unknown records are refused, for the operator too. An
 * account pin may be needed to select the creating connection.
 *
 * MiniMax custom voices (#2814): `get_voice` keeps system voices and only the
 * custom entries recorded for the caller on the selected connection (operator:
 * any recorded owner; unknown entries are hidden from everyone). TTS bodies
 * naming a `voice_id` need a matching owner record, or an ID in the account's
 * system catalog; otherwise nothing is sent upstream. Pins never grant owners.
 */
export async function handleNativeProvider(request, provider, path) {
  const operation = findNativeOperation(provider, request.method, path);
  if (!operation) return fail(HTTP_STATUS.NOT_FOUND, "Unknown native operation");
  const origin = nativeOrigin(provider);
  if (!origin) return fail(HTTP_STATUS.BAD_REQUEST, "Unknown provider");

  const { apiKey, auth, error: admissionError } = await admit(request, { kind: "nativeProvider" });
  if (admissionError) return admissionError;
  const billingEpoch = auth.billingEpoch;

  const url = new URL(request.url);
  const queryModel = url.searchParams.get("model");
  url.searchParams.delete("model");
  const hasBody = request.method !== "GET" && request.method !== "DELETE" && request.body !== null;
  const contentType = request.headers.get("content-type") || "";
  const mediaType = parseMediaType(contentType);
  // Inspect before forwarding: only file uploads may carry opaque bytes;
  // all other body-bearing operations derive policy from JSON or multipart.
  if (hasBody && (!mediaType || (operation.kind !== "file" && !["application/json", "multipart/form-data"].includes(mediaType)))) {
    return fail(HTTP_STATUS.BAD_REQUEST, "Unsupported native content type");
  }
  if (hasBody && mediaType === "multipart/form-data" &&
    ["responses", "chat", "messages", "batches", "realtime", "realtime-translation", "realtime-transcription", "live"].includes(operation.kind)) {
    return fail(HTTP_STATUS.BAD_REQUEST, "Native operation requires JSON");
  }
  let parsed = null;
  let multipart = null;
  let rawBody = hasBody ? request.body : null;
  let jsonBody = null;
  let jsonTree = null;
  const modelEdits = [];
  if (hasBody && mediaType === "application/json") {
    try {
      jsonBody = await request.clone().text();
      parsed = JSON.parse(jsonBody);
      jsonTree = parseTree(jsonBody);
      if (hasAmbiguousModelPath(jsonTree, operation.kind === "batches" ? batchModelPaths : modelPaths)) return fail(HTTP_STATUS.BAD_REQUEST, "Ambiguous native model field");
    } catch { return fail(HTTP_STATUS.BAD_REQUEST, "Invalid JSON body"); }
  } else if (hasBody && mediaType === "multipart/form-data" && operation.kind !== "file") {
    try { multipart = await request.clone().formData(); } catch { return fail(HTTP_STATUS.BAD_REQUEST, "Invalid multipart body"); }
    if (multipart.getAll("model").length > 1) return fail(HTTP_STATUS.BAD_REQUEST, "Ambiguous native model field");
    const value = multipart.get("model");
    if (value !== null && !isString(value)) return fail(HTTP_STATUS.BAD_REQUEST, "Invalid native model field");
    parsed = isString(value) ? { model: value } : null;
  }
  let slots;
  try { slots = collectNativeModelSlots(parsed, operation.kind); } catch { return fail(HTTP_STATUS.BAD_REQUEST, "Invalid native model fields"); }
  const suppliedModel = queryModel || slots[0]?.holder?.[slots[0]?.key] || null;
  if (!suppliedModel || !isString(suppliedModel)) {
    return fail(HTTP_STATUS.BAD_REQUEST, "Missing gateway model identity");
  }
  const identities = [
    ...(queryModel ? [{ holder: null, key: null, value: queryModel, primary: true }] : []),
    ...slots,
  ];
  let model = null;
  for (const slot of identities) {
    const rawIdentity = slot.value || slot.holder[slot.key];
    if (!isString(rawIdentity) || !rawIdentity) return fail(HTTP_STATUS.BAD_REQUEST, "Mixed model identities");
    const identity = rawIdentity.includes("/") ? rawIdentity : `${provider}/${rawIdentity}`;
    const resolved = await getModelInfo(identity);
    if (!resolved.provider || resolved.provider !== provider || !resolved.model) return fail(HTTP_STATUS.BAD_REQUEST, "Model does not belong to native provider");
    const registryProvider = REGISTRY.find((entry) => entry.id === provider || entry.alias === provider || entry.aliases?.includes(provider));
    const registryModel = registryProvider?.models?.find((entry) => entry.id === resolved.model || entry.aliases?.includes(resolved.model));
    if (!registryModel) return fail(HTTP_STATUS.BAD_REQUEST, "Unknown native provider model");
    if (registryModel?.routingUnavailableReason) return fail(HTTP_STATUS.BAD_REQUEST, registryModel.routingUnavailableReason);
    if (operation.kind === "documentParsing" && registryModel?.kind !== "documentParsing") {
      return fail(HTTP_STATUS.BAD_REQUEST, "Model does not support native document parsing");
    }
    const canonicalIdentity = `${provider}/${resolved.model}`;
    const policyError = await enforceApiKeyModelPolicy(request, canonicalIdentity, apiKey, { limits: false });
    if (policyError) return policyError;
    if (slot.primary) {
      if (model && model !== resolved.model) return fail(HTTP_STATUS.BAD_REQUEST, "Mixed model identities");
      model = resolved.model;
    } else if (!model) {
      model = resolved.model;
    }
    if (slot.holder) {
      if (jsonTree) {
        const holderNode = findNodeAtLocation(jsonTree, slot.path.slice(0, -1));
        if (holderNode?.children?.filter((property) => property.children?.[0]?.value === slot.key).length !== 1) {
          return fail(HTTP_STATUS.BAD_REQUEST, "Ambiguous native model field");
        }
        const node = findNodeAtLocation(jsonTree, slot.path);
        modelEdits.push({ offset: node.offset, length: node.length, content: JSON.stringify(resolved.model) });
      }
      slot.holder[slot.key] = resolved.model;
    }
  }
  const dispatchInference = !operation.accountBound && !["file", "realtime", "realtime-translation", "realtime-transcription", "live"].includes(operation.kind);
  const observeCompletion = operation.completionPoll === true;
  if ((parsed?.background === true || operation.kind === "batches" && request.method === "POST" && !operation.accountBound) &&
    !await nativeDirectSessionAllowed(apiKey)) {
    return annotateClientAdmissionFailure(fail(HTTP_STATUS.FORBIDDEN, "Usage-capped API keys cannot delegate native background or batch inference"), "policy");
  }
  if (dispatchInference) {
    const dailyError = await nativeUsageAdmission(apiKey, auth.apiKeyId);
    if (dailyError) return dailyError;
    const policyError = await enforceApiKeyModelPolicy(request, `${provider}/${model}`, apiKey);
    if (policyError) return policyError;
  }
  const nativeUsageEventId = dispatchInference ? crypto.randomUUID() : null;
  const asynchronousCreation = operation.createsResource && ["task_id", "request_id"].includes(operation.resourceResponseField) || parsed?.background === true;
  if (["realtime", "realtime-translation", "realtime-transcription", "live"].includes(operation.kind) &&
    !await nativeDirectSessionAllowed(apiKey)) {
    return annotateClientAdmissionFailure(fail(HTTP_STATUS.FORBIDDEN, "Usage-capped API keys cannot mint direct native sessions"), "policy");
  }
  let voiceIds = [];
  if (operation.voiceReferences) {
    // Only the JSON body may name voices; a query or form copy would bypass the scan.
    if (multipart) return fail(HTTP_STATUS.BAD_REQUEST, "Native operation requires JSON");
    if ([...url.searchParams.keys()].some((name) => name.toLowerCase() === "voice_id")) return fail(HTTP_STATUS.BAD_REQUEST, "Ambiguous native resource ID");
    const ids = collectVoiceIds(jsonTree);
    if (ids.some((id) => !isString(id) || !id)) return fail(HTTP_STATUS.BAD_REQUEST, "Invalid native voice reference");
    voiceIds = [...new Set(ids)];
    if (voiceIds.length > MAX_VOICE_REFERENCES) return fail(HTTP_STATUS.BAD_REQUEST, "Too many native voice references");
  }
  const trackedResource = operation.resourceParam || operation.resourceQuery || operation.resourceBodyField;
  const ownsResources = operation.createsResource || trackedResource || operation.listsResources || operation.listsVoices || voiceIds.length > 0;
  const requestOwner = ownsResources ? await resolveResourceOwner(request, auth) : null;
  if (ownsResources && (!requestOwner?.authorized || !requestOwner.ownerId)) return fail(HTTP_STATUS.FORBIDDEN, "Native resource ownership requires an API key");
  if (multipart) {
    if (parsed?.model) multipart.set("model", parsed.model);
    if (provider === "xai" && model === "stt") multipart.delete("model");
    if (provider === "xai" && operation.kind === "stt") {
      const ordered = new FormData();
      for (const [name, value] of multipart) if (name !== "file") ordered.append(name, value);
      for (const value of multipart.getAll("file")) ordered.append("file", value);
      multipart = ordered;
    }
    rawBody = multipart;
  } else if (jsonBody !== null) {
    rawBody = applyEdits(jsonBody, modelEdits);
    if (["openai", "minimax", "minimax-cn"].includes(provider) && operation.kind === "chat" && parsed?.stream === true) {
      rawBody = applyEdits(rawBody, modify(rawBody, ["stream_options", "include_usage"], true, {}));
    }
  }

  const pinnedConnectionId = request.headers.get("x-connection-id");
  if (operation.accountBound && !pinnedConnectionId) return fail(HTTP_STATUS.BAD_REQUEST, "x-connection-id is required for account-bound operation");
  const credentials = await getProviderCredentialsWithQuotaPreflight(provider, null, model, {
    apiKeyId: auth.apiKeyId,
    preferredConnectionId: pinnedConnectionId || null,
    strictConnectionId: pinnedConnectionId || null,
    signal: request.signal,
  });
  if (!credentials || credentials.allRateLimited || credentials.providerDisabled || (pinnedConnectionId && credentials.connectionId !== pinnedConnectionId)) {
    return fail(credentials?.providerDisabled ? HTTP_STATUS.FORBIDDEN : HTTP_STATUS.SERVICE_UNAVAILABLE, "Provider account unavailable");
  }
  const pathParts = path.split("/").filter(Boolean);
  const patternParts = operation.path.split("/").filter(Boolean);
  const resourceIndex = operation.resourceParam ? patternParts.findIndex((part) => part === `{${operation.resourceParam}}`) : -1;
  const bodyResourceNode = operation.resourceBodyField && jsonTree ? findNodeAtLocation(jsonTree, [operation.resourceBodyField]) : null;
  const bodyResourceId = bodyResourceNode?.type === "number" ? jsonBody.slice(bodyResourceNode.offset, bodyResourceNode.offset + bodyResourceNode.length) : parsed?.[operation.resourceBodyField];
  const pollResourceId = operation.resourceParam ? pathParts[resourceIndex] : operation.resourceQuery ? url.searchParams.get(operation.resourceQuery) : bodyResourceId;
  // Authorize exactly one identifier: a provider's parser may pick a different repeat.
  // Names compare case-insensitively; only a query-ID operation may carry one, under its own name.
  const identifierField = trackedResource || operation.resourceRequestField;
  if (identifierField) {
    const idNames = new Set([identifierField, ...RESOURCE_ID_NAMES].map((name) => name.toLowerCase()));
    const queryIds = [...url.searchParams.keys()].filter((name) => idNames.has(name.toLowerCase()));
    if (queryIds.length > (operation.resourceQuery ? 1 : 0) || queryIds.some((name) => name !== operation.resourceQuery)) {
      return fail(HTTP_STATUS.BAD_REQUEST, "Ambiguous native resource ID");
    }
  }
  if (operation.resourceBodyField) {
    const field = operation.resourceBodyField.toLowerCase();
    const repeats = (jsonTree?.children || []).filter((property) => String(property.children?.[0]?.value).toLowerCase() === field).length;
    if (repeats > 1) return fail(HTTP_STATUS.BAD_REQUEST, "Ambiguous native resource ID");
  }
  if (trackedResource && (!isString(pollResourceId) || !pollResourceId)) return fail(HTTP_STATUS.BAD_REQUEST, "Missing native resource ID");
  // Some creations name their resource in the request; refuse an ID another caller already owns.
  const requestedResourceId = operation.resourceRequestField ? parsed?.[operation.resourceRequestField] : null;
  if (operation.resourceRequestField) {
    const field = operation.resourceRequestField.toLowerCase();
    const repeats = (jsonTree?.children || []).filter((property) => String(property.children?.[0]?.value).toLowerCase() === field).length;
    if (!isString(requestedResourceId) || !requestedResourceId || repeats !== 1) return fail(HTTP_STATUS.BAD_REQUEST, "Missing native resource ID");
    const existing = await readNativeResourceOwner(provider, credentials.connectionId, requestedResourceId);
    if (existing?.ownerId && !requestOwner.allowAllOwners && existing.ownerId !== requestOwner.ownerId) return fail(HTTP_STATUS.FORBIDDEN, "Forbidden");
  }
  if (operation.previousResourceField) {
    // The reference is only read: billing stays with this request, not its creator.
    const field = operation.previousResourceField;
    const matchesField = (name) => String(name).toLowerCase() === field;
    const repeats = (jsonTree?.children || []).filter((property) => matchesField(property.children?.[0]?.value));
    if ([...url.searchParams.keys()].some(matchesField) || repeats.length > 1 || (repeats.length && repeats[0].children[0].value !== field)) {
      return fail(HTTP_STATUS.BAD_REQUEST, "Ambiguous native resource ID");
    }
    if (repeats.length) {
      const previousId = parsed[field];
      if (!isString(previousId) || !RESOURCE_ID_PATTERN.test(previousId)) return fail(HTTP_STATUS.BAD_REQUEST, "Invalid native resource reference");
      const previous = await readNativeResourceOwner(provider, credentials.connectionId, previousId);
      if (!previous?.ownerId) return fail(HTTP_STATUS.FORBIDDEN, "Unknown native resource owner");
      if (!requestOwner.allowAllOwners && previous.ownerId !== requestOwner.ownerId) return fail(HTTP_STATUS.FORBIDDEN, "Forbidden");
      if (previous.model && previous.model !== model) return fail(HTTP_STATUS.BAD_REQUEST, "Native resource model does not match its creation model");
    }
  }
  const resourceOwner = trackedResource ? await readNativeResourceOwner(provider, credentials.connectionId, pollResourceId) : null;
  if (trackedResource && !resourceOwner?.ownerId) return fail(HTTP_STATUS.FORBIDDEN, "Unknown native resource owner");
  if (resourceOwner && !requestOwner.allowAllOwners && resourceOwner.ownerId !== requestOwner.ownerId) return fail(HTTP_STATUS.FORBIDDEN, "Forbidden");
  if (resourceOwner?.model && resourceOwner.model !== model) return fail(HTTP_STATUS.BAD_REQUEST, "Native resource model does not match its creation model");
  // Foreign custom voices fail before any upstream call; unrecorded IDs must be system voices.
  const unrecordedVoiceIds = [];
  for (const voiceId of voiceIds) {
    const owner = await readNativeResourceOwner(provider, credentials.connectionId, voiceId);
    if (!owner?.ownerId) unrecordedVoiceIds.push(voiceId);
    else if (!requestOwner.allowAllOwners && owner.ownerId !== requestOwner.ownerId) return fail(HTTP_STATUS.FORBIDDEN, "Forbidden");
  }
  // Completion must have durable creation identity before any upstream work.
  if (observeCompletion && (!isString(resourceOwner?.usageEventId) || !resourceOwner.usageEventId.trim())) {
    return fail(HTTP_STATUS.FORBIDDEN, "Native resource billing identity is unavailable");
  }
  const keyedCreator = resourceOwner && !["local", "operator"].includes(resourceOwner.ownerId);
  const creator = observeCompletion && keyedCreator ? await getApiKeyById(resourceOwner.ownerId) : null;
  if (observeCompletion && keyedCreator && !creator?.key) return fail(HTTP_STATUS.FORBIDDEN, "Native resource creator key is no longer available");
  const secret = credentials.apiKey || credentials.accessToken;
  if (!secret) return fail(HTTP_STATUS.SERVICE_UNAVAILABLE, "Provider account unavailable");

  const headers = new Headers();
  for (const [name, value] of request.headers) if (FORWARD_HEADERS.has(name.toLowerCase())) headers.set(name, value);
  // Fetch supplies the boundary for reconstructed FormData; opaque uploads keep theirs.
  if (multipart) headers.delete("content-type");
  if (operation.auth === "x-api-key" || provider === "anthropic") headers.set("x-api-key", secret);
  else headers.set("authorization", `Bearer ${secret}`);
  headers.set("accept-encoding", "identity");
  const upstream = new URL(path, origin);
  for (const [name, value] of url.searchParams) upstream.searchParams.append(name, value);
  const listLimit = operation.listsResources ? Number(url.searchParams.get("limit") ?? 20) : null;
  if (operation.listsResources && (!Number.isInteger(listLimit) || listLimit < 1 || listLimit > 1000)) {
    return fail(HTTP_STATUS.BAD_REQUEST, "Native resource list limit must be an integer between 1 and 1000");
  }
  if (operation.listsResources) {
    // Client cursors are resource IDs too: reject foreign/unknown IDs before
    // upstream responses can expose whether they exist. Internal continuation
    // cursors below are never returned to clients and stay account-local.
    for (const name of ["after_id", "before_id"]) {
      const values = url.searchParams.getAll(name);
      if (values.length > 1 || (values.length && !values[0])) {
        return fail(HTTP_STATUS.BAD_REQUEST, "Invalid native resource list cursor");
      }
      if (!values.length) continue;
      const owner = await readNativeResourceOwner(provider, credentials.connectionId, values[0]);
      if (!owner?.ownerId || (!requestOwner.allowAllOwners && owner.ownerId !== requestOwner.ownerId)) {
        return fail(HTTP_STATUS.FORBIDDEN, "Forbidden");
      }
    }
  }
  // Polls retain the creation generation, not the polling caller's fresh stamp.
  const operationBillingEpoch = resourceOwner ? resourceOwner.billingEpoch : billingEpoch;
  if ((operationBillingEpoch ?? null) !== await getBillingEpoch()) {
    return fail(HTTP_STATUS.FORBIDDEN, "Stale or missing billing epoch");
  }
  if (unrecordedVoiceIds.length) {
    const systemVoices = await minimaxSystemVoiceIds(origin, headers.get("authorization"), credentials, request.signal);
    if (!systemVoices) return fail(HTTP_STATUS.BAD_GATEWAY, "Native voice catalog unavailable");
    if (unrecordedVoiceIds.some((voiceId) => !systemVoices.has(voiceId))) return fail(HTTP_STATUS.FORBIDDEN, "Unknown native resource owner");
    // The catalog read is an external await: re-fence the same admitted epoch
    // (never a refreshed stamp) so a retirement during it cannot bill a send.
    if ((operationBillingEpoch ?? null) !== await getBillingEpoch()) {
      return fail(HTTP_STATUS.FORBIDDEN, "Stale or missing billing epoch");
    }
  }
  let response;
  try {
    response = await proxyAwareFetch(upstream, { method: request.method, headers, body: rawBody, signal: request.signal, redirect: "error", duplex: rawBody ? "half" : undefined }, resolveCredentialProxyOptions(credentials));
  } catch {
    return fail(HTTP_STATUS.BAD_GATEWAY, "Native provider request failed");
  }
  if (!response.ok) return forwardError(response, credentials);
  if (operation.listsResources) {
    // Collect limit + 1 visible entries; only the extra entry proves has_more.
    // Raw has_more and other upstream metadata can reveal foreign resources.
    // Cap the entire scan; fail without a partial page if visibility is unresolved.
    // Hidden cursors stay internal, never client tokens. No cursor state is consumed.
    const cursorField = url.searchParams.has("before_id") ? "first_id" : "last_id";
    const cursorParam = cursorField === "first_id" ? "before_id" : "after_id";
    const seenCursors = new Set([url.searchParams.get(cursorParam)]);
    const result = [];
    let requests = 1;
    while (true) {
      let page;
      try { page = await response.json(); } catch { return fail(HTTP_STATUS.BAD_GATEWAY, "Invalid native resource list"); }
      if (!Array.isArray(page?.data) || !isBoolean(page.has_more)) return fail(HTTP_STATUS.BAD_GATEWAY, "Invalid native resource list");
      const entries = cursorParam === "before_id" ? page.data.slice().reverse() : page.data;
      for (const entry of entries) {
        if (!isString(entry?.id) || !entry.id) continue;
        const owner = await readNativeResourceOwner(provider, credentials.connectionId, entry.id);
        if (owner?.ownerId && (requestOwner.allowAllOwners || owner.ownerId === requestOwner.ownerId)) result.push(entry);
        if (result.length > listLimit) break;
      }
      const hasMoreVisible = result.length > listLimit;
      if (hasMoreVisible || !page.has_more) {
        const data = result.slice(0, listLimit);
        if (cursorParam === "before_id") data.reverse();
        response = Response.json({ data, first_id: data[0]?.id ?? null, last_id: data.at(-1)?.id ?? null, has_more: hasMoreVisible });
        break;
      }
      if (requests >= MAX_RESOURCE_LIST_REQUESTS) return fail(HTTP_STATUS.BAD_GATEWAY, "Native resource list scan limit exceeded; pagination could not be resolved safely");
      const cursor = page[cursorField];
      if (!isString(cursor) || !cursor || seenCursors.has(cursor)) return fail(HTTP_STATUS.BAD_GATEWAY, "Invalid native resource list cursor");
      seenCursors.add(cursor);
      upstream.searchParams.set(cursorParam, cursor);
      requests++;
      try {
        response = await proxyAwareFetch(upstream, { method: request.method, headers, signal: request.signal, redirect: "error" }, resolveCredentialProxyOptions(credentials));
      } catch { return fail(HTTP_STATUS.BAD_GATEWAY, "Native provider request failed"); }
      if (!response.ok) {
        await response.body?.cancel();
        return fail(HTTP_STATUS.BAD_GATEWAY, "Native resource list continuation failed");
      }
    }
  }
  if (operation.listsVoices) {
    // Categories other than system_voice hold account-private voices: keep owned entries only.
    let catalog;
    try { catalog = await response.json(); } catch { return fail(HTTP_STATUS.BAD_GATEWAY, "Invalid native voice list"); }
    if (!isRecord(catalog)) return fail(HTTP_STATUS.BAD_GATEWAY, "Invalid native voice list");
    const visible = {};
    for (const [key, value] of Object.entries(catalog)) {
      // System voices, status and scalars pass; unrecognized nested records are dropped.
      if (key === "system_voice" || key === "base_resp" || value === null || !isObject(value)) { visible[key] = value; continue; }
      if (!Array.isArray(value)) continue;
      visible[key] = [];
      for (const entry of value) {
        const owner = isString(entry?.voice_id) && entry.voice_id ? await readNativeResourceOwner(provider, credentials.connectionId, entry.voice_id) : null;
        if (owner?.ownerId && (requestOwner.allowAllOwners || owner.ownerId === requestOwner.ownerId)) visible[key].push(entry);
      }
    }
    response = Response.json(visible);
  }
  let createdResourceId = null;
  const responseHeaders = new Headers();
  for (const name of ["content-type", "content-disposition", "x-request-id"]) {
    const value = response.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  responseHeaders.set("Access-Control-Allow-Origin", "*");
  responseHeaders.set("Cache-Control", "no-store");
  response = new Response(response.body, { status: response.status, statusText: response.statusText, headers: responseHeaders });
  if (dispatchInference || observeCompletion || operation.createsResource) {
    response = observeNativeResponse(response, {
      apiKey: resourceOwner ? creator?.key : apiKey,
      // The stable id of the key the usage belongs to: the resource creator
      // for a completion poll, otherwise the key admitted for this request.
      apiKeyId: resourceOwner ? (keyedCreator ? creator?.id ?? null : null) : (auth.apiKeyId ?? null),
      provider, model: resourceOwner?.model || model, connectionId: credentials.connectionId, endpoint: path,
      // Creation and completion polls share one operation ID, never a reusable resource ID.
      terminalOnly: observeCompletion || asynchronousCreation,
      usageEventId: observeCompletion ? resourceOwner?.usageEventId : nativeUsageEventId,
      billingEpoch: operationBillingEpoch,
      modality: operation.kind, tokens: dispatchInference || observeCompletion ? {} : null, nativeUnits: {},
      cost: null, costStatus: "unknown", costSource: "provider-cost-unavailable",
      onValue: operation.createsResource ? async (metadata) => {
        const field = operation.resourceResponseField || operation.resourceResponsePath?.at(-1);
        const resourceId = metadata?.[field];
        if (!resourceId || createdResourceId) return;
        if (!isString(resourceId)) throw new Error("Native resource ownership could not be recorded");
        await createNativeResourceOwner({ ownerId: requestOwner.ownerId, provider, model, connectionId: credentials.connectionId, resourceId, usageEventId: nativeUsageEventId, billingEpoch });
        createdResourceId = resourceId;
      } : null,
      onEnd: operation.createsResource ? async () => {
        // A request-named resource is recorded only after a clean, non-error response.
        if (requestedResourceId) {
          await createNativeResourceOwner({ ownerId: requestOwner.ownerId, provider, model, connectionId: credentials.connectionId, resourceId: requestedResourceId, usageEventId: nativeUsageEventId, billingEpoch });
          createdResourceId = requestedResourceId;
        }
        if (!createdResourceId) throw new Error("Native resource response omitted its ownership ID");
      } : null
    });
  }
  return operation.returnsConnection ? connectionHeader(response, credentials.connectionId) : response;
}

export function handleOpenAINativeSession(request, path) {
  return handleNativeProvider(request, "openai", path);
}
