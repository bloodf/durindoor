/** Function-result sanitation and turn grouping preserve unmatched data and no-op references. */
import { isObject, isRecord, isString } from "../../../../src/shared/utils/typeChecks.js";
import { isGemini4Model } from "../../../providers/capabilities.js";
/**
 * Gemini documents a maximum function schema nesting depth of 32. Stop there
 * so attacker-adjacent tool results cannot exhaust the translator stack; any
 * deeper JSON remains byte-equivalent but is not rewritten.
 */
const MAX_FUNCTION_RESPONSE_SANITIZE_DEPTH = 32;

/**
 * Recursively rewrites keys Gemini interprets as schema references in parsed
 * function-response JSON while preserving array shape and scalar values.
 * Existing legal sibling keys win collisions; rewritten keys receive stable
 * `_2`, `_3`, ... suffixes in source-key order. Upstream PR #3411. Keep this
 * separate from general JSON parsing so tool-call arguments retain their keys.
 *
 * @param {unknown} value Parsed JSON value; live Date/class instances are unsupported.
 * @param {number} [depth=0] Current traversal depth.
 * @returns {unknown} Sanitized JSON value.
 */
export function sanitizeFunctionResponseResult(value, depth = 0) {
  if (!value || !isObject(value) || depth >= MAX_FUNCTION_RESPONSE_SANITIZE_DEPTH) return value;
  if (Array.isArray(value)) return value.map((nestedValue) => sanitizeFunctionResponseResult(nestedValue, depth + 1));

  const entries = Object.entries(value);
  const sanitized = Object.create(null);
  const rewrite = ([key]) => key === "definitions" || /[$#/]/.test(key);

  for (const [key, nestedValue] of entries.filter((entry) => !rewrite(entry))) {
    sanitized[key] = sanitizeFunctionResponseResult(nestedValue, depth + 1);
  }
  for (const [key, nestedValue] of entries.filter(rewrite).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
    const baseKey = key === "definitions" ? "_definitions" : key.replace(/[$#/]/g, "_");
    let sanitizedKey = baseKey;
    for (let suffix = 2; Object.hasOwn(sanitized, sanitizedKey); suffix++) sanitizedKey = `${baseKey}_${suffix}`;
    sanitized[sanitizedKey] = sanitizeFunctionResponseResult(nestedValue, depth + 1);
  }
  return sanitized;
}

/**
 * Tool text for a Gemini functionResponse that uses the Gemini CLI `{ output }`
 * wrapper (upstream #5863), or null when the response has another shape. An
 * `output` with sibling fields is not a bare wrapper, so nothing is dropped.
 */
export function geminiCliOutputText(response) {
  if (!isObject(response) || Array.isArray(response)) return null;
  const keys = Object.keys(response);
  if (keys.length !== 1 || keys[0] !== "output") return null;
  return isString(response.output) ? response.output : JSON.stringify(response.output ?? null);
}

// Gemini 4 rejects a user turn whose last part is not a functionResponse.
function moveFunctionResponsesLast(content) {
  if (content?.role !== "user" || !content.parts?.some((part) => part?.functionResponse)) return content;
  return {
    ...content,
    parts: [...content.parts.filter((part) => !part?.functionResponse), ...content.parts.filter((part) => part?.functionResponse)]
  };
}

/**
 * Gemini 4 (Argon) request rules (upstream 9router eb373017 / #4802): drop the
 * removed sampling params and order functionResponse parts last in user turns.
 * Returns the request unchanged for other models, otherwise a new object.
 */
export function applyGemini4RequestRules(request, model) {
  if (!isGemini4Model(model) || !request) return request;
  const { temperature: _temperature, topP: _topP, topK: _topK, ...generationConfig } = request.generationConfig || {};
  return {
    ...request,
    ...(request.generationConfig && { generationConfig }),
    ...(Array.isArray(request.contents) && { contents: request.contents.map(moveFunctionResponsesLast) })
  };
}

// ── Split functionResponse turns (CLIProxyAPI 13e0642 gemini_gemini_request.go, MIT) ──
// Clients may split parallel functionResponse parts across consecutive user or
// function turns, sometimes out of order. Gemini pairs them positionally with
// the preceding model turn's functionCall parts, so they are grouped back into
// one user turn in call order. Incomplete, excess and unmatched responses are
// kept so the provider still rejects genuinely corrupt histories.
const geminiFunctionCallOf = (part) => part?.functionCall ?? part?.function_call;
const geminiFunctionResponseOf = (part) => part?.functionResponse ?? part?.function_response;
const trimmedName = (value) => (isString(value) ? value.trim() : "");
const plainId = (value) => (isString(value) ? value : "");

function pendingGeminiCalls(parts) {
  if (!Array.isArray(parts)) return [];
  return parts.flatMap((part) => {
    const call = geminiFunctionCallOf(part);
    return isRecord(call) ? [{ id: plainId(call.id), name: isString(call.name) ? call.name : "" }] : [];
  });
}

// A response turn must be a non-empty parts array without calls; anything else
// is a boundary the pairing validator has to see where the client put it.
function isGeminiResponseBoundary(parts) {
  return !Array.isArray(parts) || parts.length === 0 || parts.some((part) => isRecord(geminiFunctionCallOf(part)));
}

function geminiResponsesNeedReordering(responses, calls) {
  if (responses.length !== calls.length || responses.length <= 1) return false;
  return responses.some((part, index) => {
    const response = geminiFunctionResponseOf(part);
    const { id, name } = calls[index];
    if (id && plainId(response.id) !== id) return true;
    const responseName = trimmedName(response.name);
    return Boolean(name && responseName && responseName !== name);
  });
}

function geminiFunctionResponsesNeedGrouping(contents) {
  let calls = [];
  let responseTurns = 0;
  let deferredOther = false;
  for (const content of contents) {
    if (!isRecord(content)) { calls = []; continue; }
    if (content.role === "model") {
      calls = pendingGeminiCalls(content.parts);
      responseTurns = 0;
      deferredOther = false;
      continue;
    }
    if (calls.length === 0) continue;
    if (isGeminiResponseBoundary(content.parts)) { calls = []; continue; }
    const responses = content.parts.filter((part) => isRecord(geminiFunctionResponseOf(part)));
    if (responses.length === 0) { deferredOther = true; continue; }
    responseTurns += 1;
    if (responseTurns > 1 || deferredOther || responses.length < content.parts.length) return true;
    if (geminiResponsesNeedReordering(responses, calls)) return true;
  }
  return false;
}

// Exact id+name first (parallel calls may share a placeholder id), then id,
// then name, then nameless responses, then whatever is left in client order.
function orderGeminiFunctionResponses(collected, calls) {
  const used = new Array(collected.length).fill(false);
  const slots = new Array(calls.length).fill(null);
  const take = (slot, predicate) => {
    const index = collected.findIndex((part, i) => !used[i] && predicate(geminiFunctionResponseOf(part)));
    if (index < 0) return;
    used[index] = true;
    slots[slot] = collected[index];
  };
  const passes = [
    ({ id, name }) => id && name ? (response) => plainId(response.id) === id && trimmedName(response.name) === name : null,
    ({ id }) => id ? (response) => plainId(response.id) === id : null,
    ({ name }) => name ? (response) => trimmedName(response.name) === name : null,
    ({ name }) => name ? (response) => trimmedName(response.name) === "" : null,
    () => () => true,
  ];
  for (const pass of passes) {
    calls.forEach((call, slot) => {
      const predicate = slots[slot] === null ? pass(call) : null;
      if (predicate) take(slot, predicate);
    });
  }
  return [...slots.filter(Boolean), ...collected.filter((_, index) => !used[index])];
}

/**
 * Group split consecutive functionResponse turns into one user turn ordered
 * like the preceding model turn's functionCall parts. Accepts camelCase and
 * snake_case parts. Returns the input array unchanged when nothing needs it.
 * Run before tool-name sanitization and signature handling.
 *
 * @param {unknown[]} contents Gemini `contents` array.
 * @returns {unknown[]}
 */
export function groupGeminiFunctionResponses(contents) {
  if (!Array.isArray(contents) || !geminiFunctionResponsesNeedGrouping(contents)) return contents;
  const out = [];
  let calls = [];
  let collected = [];
  let deferred = [];
  const flush = () => {
    if (collected.length > 0) out.push({ role: "user", parts: orderGeminiFunctionResponses(collected, calls) });
    out.push(...deferred);
    calls = [];
    collected = [];
    deferred = [];
  };
  for (const content of contents) {
    if (!isRecord(content)) { flush(); out.push(content); continue; }
    if (content.role === "model") {
      flush();
      out.push(content);
      calls = pendingGeminiCalls(content.parts);
      continue;
    }
    if (calls.length === 0) { out.push(content); continue; }
    if (isGeminiResponseBoundary(content.parts)) { flush(); out.push(content); continue; }
    const responses = content.parts.filter((part) => isRecord(geminiFunctionResponseOf(part)));
    if (responses.length === 0) { deferred.push(content); continue; }
    collected.push(...responses);
    const others = content.parts.filter((part) => !isRecord(geminiFunctionResponseOf(part)));
    if (others.length > 0) deferred.push({ ...content, role: "user", parts: others });
  }
  flush();
  return out;
}
