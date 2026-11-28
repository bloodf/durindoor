/**
 * Success-committed combo member pin (#5316 slice).
 *
 * The request-count pin in combo.js records the member selected before dispatch.
 * This key records only the member that returned usable output. Both keys share
 * the process-local conversation affinity map, its one-hour sliding TTL, and its
 * 1,000-entry cap. A missing, expired, or uncommitted entry is not a pin.
 */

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
  if (!entry || entry.committed !== true || typeof entry.model !== "string") return null;
  if (!Number.isFinite(now) || !Number.isFinite(entry.lastUsed) || now - entry.lastUsed > ttlMs) {
    return { drop: true };
  }
  const index = Array.isArray(models) ? models.indexOf(entry.model) : -1;
  if (index < 0) return { drop: true };
  return { index, model: entry.model };
}
