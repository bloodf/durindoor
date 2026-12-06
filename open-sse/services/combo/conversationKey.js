/**
 * Conversation fingerprinting for combo cache affinity (#2314).
 *
 * The helpers that derive a stable cache-affinity key from a request live
 * here so combo.js stays a dispatcher. The key hashes the immutable start of
 * the prompt (system + first user turn) plus a stable tool fingerprint, so an
 * appended turn never moves an existing conversation to another model.
 *
 * combo.js re-exports getConversationCacheKey, so the historical import path
 * keeps working.
 */

import { createHash } from "node:crypto";

import { isBoolean, isFunction, isNumber, isObject, isString } from "../../utils/typeChecks.js";
import { explicitConversationSeed } from "./sessionAffinity.js";

/**
 * Collapse whitespace and clip to a character budget.
 *
 * @param {unknown} value
 * @param {number} [maxChars]
 * @returns {string}
 */
export function normalizeFingerprintText(value, maxChars = 12000) {
  return String(value || "").
  replace(/\s+/g, " ").
  trim().
  slice(0, maxChars);
}

/**
 * Flatten any request text shape (strings, numbers, booleans, content
 * blocks, parts) into plain text chunks.
 *
 * @param {unknown} value
 * @param {string[]} [out]
 * @returns {string[]}
 */
export function collectText(value, out = []) {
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
 *
 * @param {object|null|undefined} body - client request body
 * @returns {string|null} the affinity key, or null when nothing fingerprints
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
