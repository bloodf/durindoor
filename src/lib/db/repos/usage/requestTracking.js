/**
 * Live request tracking: pending counters, active sessions and the recent ring.
 *
 * Concern boundary: in-memory, best-effort telemetry for the live dashboard
 * and the health overlay. Nothing here bills, prices or persists usage; the
 * billing ledger only calls `pushToRing` and `finishActiveSession` after its
 * transaction commits.
 *
 * Invariants:
 * - Every started pending call owns exactly one timeout and is decremented at
 *   most once: by request id, by the first matching (model, connection, key)
 *   call, or by its PENDING_TIMEOUT_MS timer. Counters never go below zero and
 *   empty buckets are deleted.
 * - Session telemetry never affects dispatch: its failures are logged through
 *   the safe fallback and swallowed.
 * - State lives in the shared runtime globals (see ./runtimeState.js), so
 *   every module instance sees the same counters, timers and sessions.
 */
import { randomUUID } from "node:crypto";
import { getAdapter } from "../../driver.js";
import { parseJson } from "../../helpers/jsonCol.js";
import { usageKeyIdentity } from "../../helpers/apiKeyAttribution.js";
import { logFallback } from "./safeDiagnostics.js";
import { loadPublicApiKeyIdentity } from "./keyIdentity.js";
import {
  activeSessionTimers, activeSessions, connCache, lastErrorProvider, pendingCalls, pendingRequests,
  pendingTimers, recentRing, scheduleStatsEvent,
} from "./runtimeState.js";

const PENDING_TIMEOUT_MS = 60 * 1000;
const RING_CAP = 50;
const CONN_CACHE_TTL_MS = 30 * 1000;
const ACTIVE_SESSION_TTL_MS = 120000;
const ACTIVE_SESSION_DONE_LINGER_MS = 20000;
const ACTIVE_SESSION_CAP = 200;

export function pushToRing(entry) {
  recentRing.items.push(entry);
  if (recentRing.items.length > RING_CAP) {
    recentRing.items = recentRing.items.slice(-RING_CAP);
  }
}

async function getConnectionMapCached() {
  if (Date.now() - connCache.ts < CONN_CACHE_TTL_MS) return connCache.map;
  try {
    const { getProviderConnections } = await import("../connectionsRepo.js");
    const all = await getProviderConnections();
    const map = {};
    for (const c of all) map[c.id] = c.name || c.email || c.id;
    connCache.map = map;
    connCache.ts = Date.now();
  } catch (error) { logFallback("cached connection lookup failed", error); }
  return connCache.map;
}

export async function ensureRingInitialized() {
  if (recentRing.initialized) return;
  recentRing.initialized = true;
  try {
    const db = await getAdapter();
    const rows = db.all(`SELECT timestamp, provider, model, connectionId, apiKey, apiKeyId, endpoint, cost, status, tokens, meta, usageEventId FROM usageHistory ORDER BY id DESC LIMIT ?`, [RING_CAP]);
    recentRing.items = rows.reverse().map((r) => ({
      timestamp: r.timestamp, provider: r.provider, model: r.model, connectionId: r.connectionId,
      apiKey: usageKeyIdentity(r.apiKeyId, r.apiKey, r.provider), endpoint: r.endpoint, cost: r.cost, status: r.status,
      tokens: parseJson(r.tokens, {}), storedEventId: r.usageEventId,
      completedAt: parseJson(r.meta, {})?.completedAt
    }));
  } catch (error) { logFallback("recent usage initialization failed", error); }
}

/**
 * Connection ids that completed a SUCCESSFUL request within `withinMs`.
 *
 * The health probe fires an independent validation request that can disagree
 * with the live chat path (a 5xx/timeout on the probe host, or an OAuth token
 * the probe can't use), so a provider that is actively serving traffic can read
 * as "down". Real request success is the strongest liveness signal; the health
 * monitor overlays this set to avoid reporting a working account as down.
 *
 * @param {number} withinMs lookback window in milliseconds
 * @param {number} [now] epoch ms (injectable for tests)
 * @returns {Promise<Set<string>>}
 */
export async function getRecentlyActiveConnectionIds(withinMs, now = Date.now()) {
  await ensureRingInitialized();
  const cutoff = now - withinMs;
  const ids = new Set();
  for (const item of recentRing.items) {
    if (!item.connectionId) continue;
    // status defaults to "ok"; anything explicitly "error" is not a success.
    if (item.status && item.status !== "ok") continue;
    // A settled job keeps its creation timestamp; liveness is when it finished.
    const finishedAt = item.completedAt || item.timestamp;
    const ts = finishedAt ? Date.parse(finishedAt) : NaN;
    if (Number.isFinite(ts) && ts >= cutoff) ids.add(item.connectionId);
  }
  return ids;
}

function evictActiveSession(requestId) {
  activeSessions.delete(requestId);
  clearTimeout(activeSessionTimers[requestId]);
  delete activeSessionTimers[requestId];
}

function scheduleActiveSessionEviction(requestId, delayMs) {
  clearTimeout(activeSessionTimers[requestId]);
  activeSessionTimers[requestId] = setTimeout(() => {
    evictActiveSession(requestId);
    scheduleStatsEvent("pending");
  }, delayMs);
  activeSessionTimers[requestId].unref?.();
}

/** Track one request identity for the live Sessions tab without affecting dispatch. */
function startActiveSession({ requestId = randomUUID(), clientId, sessionId, model, provider, connectionId }) {
  if (activeSessions.size >= ACTIVE_SESSION_CAP) evictActiveSession(activeSessions.keys().next().value);
  activeSessions.set(requestId, {
    requestId,
    clientId: clientId || "unknown",
    sessionId: sessionId || "",
    model: model || "unknown",
    provider: (provider || "unknown").toLowerCase(),
    connectionId: connectionId || null,
    startedAt: Date.now(),
    completedAt: null,
    durationMs: 0,
    promptTokens: null,
    completionTokens: null,
    status: "active"
  });
  scheduleActiveSessionEviction(requestId, ACTIVE_SESSION_TTL_MS);
  return requestId;
}

/** Finish one dashboard session by request id without mutating aggregate pending counters. */
export function finishActiveSession({ requestId, promptTokens, completionTokens, status }) {
  const target = requestId ? activeSessions.get(requestId) : null;
  if (!target) return;
  target.promptTokens = promptTokens ?? target.promptTokens;
  target.completionTokens = completionTokens ?? target.completionTokens;
  target.completedAt = Date.now();
  target.durationMs = target.completedAt - target.startedAt;
  target.status = status || "done";
  scheduleActiveSessionEviction(target.requestId, ACTIVE_SESSION_DONE_LINGER_MS);
}

export async function getActiveSessions() {
  const connectionMap = await getConnectionMapCached();
  return [...activeSessions.values()].map((session) => ({
    requestId: session.requestId,
    clientId: session.clientId,
    sessionId: session.sessionId,
    model: session.model,
    provider: session.provider,
    account: session.connectionId ? connectionMap[session.connectionId] || `Account ${session.connectionId.slice(0, 8)}...` : "Unknown",
    startedAt: session.startedAt,
    completedAt: session.completedAt,
    durationMs: session.status === "active" ? Date.now() - session.startedAt : session.durationMs,
    promptTokens: session.promptTokens,
    completionTokens: session.completionTokens,
    status: session.status
  }));
}

function changePendingCount({ modelKey, connectionId, keyName }, delta) {
  pendingRequests.byModel[modelKey] = Math.max(0, (pendingRequests.byModel[modelKey] || 0) + delta);
  if (pendingRequests.byModel[modelKey] === 0) delete pendingRequests.byModel[modelKey];
  if (!connectionId) return;

  pendingRequests.byAccount[connectionId] ||= {};
  pendingRequests.byAccount[connectionId][modelKey] = Math.max(0, (pendingRequests.byAccount[connectionId][modelKey] || 0) + delta);
  if (pendingRequests.byAccount[connectionId][modelKey] === 0) {
    delete pendingRequests.byAccount[connectionId][modelKey];
    if (Object.keys(pendingRequests.byAccount[connectionId]).length === 0) delete pendingRequests.byAccount[connectionId];
  }

  pendingRequests.byKey[connectionId] ||= {};
  pendingRequests.byKey[connectionId][modelKey] ||= {};
  pendingRequests.byKey[connectionId][modelKey][keyName] = Math.max(
    0,
    (pendingRequests.byKey[connectionId][modelKey][keyName] || 0) + delta,
  );
  if (pendingRequests.byKey[connectionId][modelKey][keyName] === 0) {
    delete pendingRequests.byKey[connectionId][modelKey][keyName];
    if (Object.keys(pendingRequests.byKey[connectionId][modelKey]).length === 0) delete pendingRequests.byKey[connectionId][modelKey];
    if (Object.keys(pendingRequests.byKey[connectionId]).length === 0) delete pendingRequests.byKey[connectionId];
  }
}

export function finishPendingRequest(requestId, error = false) {
  const call = pendingCalls.get(requestId);
  if (!call) return false;
  pendingCalls.delete(requestId);
  clearTimeout(call.timer);
  delete pendingTimers[requestId];
  changePendingCount(call, -1);
  if (error && call.provider) {
    lastErrorProvider.provider = call.provider.toLowerCase();
    lastErrorProvider.ts = Date.now();
  }
  scheduleStatsEvent("pending");
  return true;
}

export function trackPendingRequest(model, provider, connectionId, started, error = false, session = null, keyName = "Local (No API Key)") {
  const modelKey = provider ? `${model} (${provider})` : model;
  const safeKeyName = keyName || "Unknown API Key";
  if (!started) {
    if (session?.requestId) return finishPendingRequest(session.requestId, error);
    const match = [...pendingCalls.entries()].find(([, call]) =>
      call.modelKey === modelKey && call.connectionId === connectionId && call.keyName === safeKeyName
    );
    return match ? finishPendingRequest(match[0], error) : false;
  }

  const requestId = session?.requestId || randomUUID();
  const call = { requestId, modelKey, provider, connectionId, keyName: safeKeyName, timer: null };
  changePendingCount(call, 1);
  if (session) {
    try { startActiveSession({ ...session, requestId, model, provider, connectionId }); } catch (error) { logFallback("active session telemetry failed", error); }
  }
  call.timer = setTimeout(() => finishPendingRequest(requestId), PENDING_TIMEOUT_MS);
  call.timer.unref?.();
  pendingCalls.set(requestId, call);
  pendingTimers[requestId] = call.timer;
  scheduleStatsEvent("pending");
  return requestId;
}

export function getPendingKeyGroups(connectionId, modelKey) {
  return Object.entries(pendingRequests.byKey?.[connectionId]?.[modelKey] || {})
    .filter(([, count]) => count > 0)
    .map(([name, count]) => ({ name, count }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

export async function getActiveRequests() {
  const activeRequests = [];
  const connectionMap = await getConnectionMapCached();

  for (const [connectionId, models] of Object.entries(pendingRequests.byAccount)) {
    for (const [modelKey, count] of Object.entries(models)) {
      if (count > 0) {
        const accountName = connectionMap[connectionId] || `Account ${connectionId.slice(0, 8)}...`;
        const match = modelKey.match(/^(.*) \((.*)\)$/);
        activeRequests.push({
          model: match ? match[1] : modelKey,
          provider: match ? match[2] : "unknown",
          account: accountName,
          count,
          keys: getPendingKeyGroups(connectionId, modelKey),
        });
      }
    }
  }

  await ensureRingInitialized();
  const getPublicApiKeyIdentity = await loadPublicApiKeyIdentity(await getAdapter());
  const seen = new Set();
  const recentRequests = [...recentRing.items].
  sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).
  map((e, index) => {
    const t = e.tokens || {};
    return {
      eventKey: e.storedEventId ? `event:${e.storedEventId}` : `row:${index}`,
      apiKeyId: getPublicApiKeyIdentity(e.apiKey, undefined, e.provider).id,
      keyName: getPublicApiKeyIdentity(e.apiKey, undefined, e.provider).keyName,
      timestamp: e.timestamp, model: e.model, provider: e.provider || "",
      promptTokens: t.prompt_tokens || t.input_tokens || 0,
      completionTokens: t.completion_tokens || t.output_tokens || 0,
      cachedTokens: t.cached_tokens || t.cache_read_input_tokens || 0,
      status: e.status || "ok"
    };
  }).
  filter((e) => {
    if (e.promptTokens === 0 && e.completionTokens === 0) return false;
    const key = e.eventKey;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).
  slice(0, 20).map(({ eventKey, ...request }) => request);

  const errorProvider = Date.now() - lastErrorProvider.ts < 10000 ? lastErrorProvider.provider : "";
  return { activeRequests, activeSessions: await getActiveSessions(), recentRequests, errorProvider, pending: pendingRequests };
}
