import { isRecord, isString } from "../../../src/shared/utils/typeChecks.js";

/**
 * Success-committed combo member pin (#5316 slice).
 *
 * The request-count pin in combo.js records the member selected before dispatch.
 * This key records only the member that returned usable output for a declared
 * conversation, session, or thread. A prompt fingerprint or request URL is not
 * a conversation and does not commit. Both keys share the process-local
 * conversation affinity map, its one-hour sliding TTL, and its 1,000-entry cap.
 * A missing, expired, or uncommitted entry is not a pin.
 */

const EXPLICIT_CONVERSATION_FIELDS = [
  "conversation_id",
  "conversationId",
  "thread_id",
  "threadId",
  "session_id",
  "sessionId"
];

/**
 * @param {object|null|undefined} body
 * @returns {string|null} `explicit:<id>`, or null when the body declares no session.
 */
export function explicitConversationSeed(body) {
  if (!isRecord(body)) return null;
  const sources = [body, body.metadata];
  for (const source of sources) {
    if (!isRecord(source)) continue;
    for (const field of EXPLICIT_CONVERSATION_FIELDS) {
      const value = source[field];
      if (value == null) continue;
      const text = isString(value) ? value : String(value);
      if (text.trim()) return `explicit:${text.trim()}`;
    }
  }
  return null;
}

export function successAffinityStorageKey(rotationKey, conversationKey, apiKeyId) {
  const base = apiKeyId ?
    `${rotationKey}:${conversationKey}:key:${JSON.stringify(apiKeyId)}` :
    `${rotationKey}:${conversationKey}`;
  return `${base}:ok`;
}

/**
 * @param {string[]|null|undefined} models
 * @param {{ committed?: boolean, model?: string, lastUsed?: number }|null|undefined} entry
 * @param {number} now
 * @param {number} ttlMs
 * @returns {{ index: number, model: string }|{ drop: true }|null}
 *   null means there is no success pin. drop means a stale pin must be removed.
 */
export function resolveCommittedMember(models, entry, now, ttlMs) {
  if (!entry || entry.committed !== true || !isString(entry.model)) return null;
  if (!Number.isFinite(now) || !Number.isFinite(entry.lastUsed) || now - entry.lastUsed > ttlMs) {
    return { drop: true };
  }
  const index = Array.isArray(models) ? models.indexOf(entry.model) : -1;
  if (index < 0) return { drop: true };
  return { index, model: entry.model };
}
