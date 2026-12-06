/**
 * Usage reporting: history pages, dashboard stats, request logs and key
 * session reports.
 *
 * Concern boundary: read-only views over persisted usage plus the live
 * runtime snapshot. Nothing here writes usage rows or receipts. Cost splits
 * are finished by ./costBreakdown.js and token-saver totals come from
 * ./tokenSaver.js.
 *
 * Invariants:
 * - No report exposes key material: history rows carry `apiKeyMasked`, stats
 *   key buckets use public identities (database id or salted HMAC).
 * - Lookups of connection, node and key labels degrade to the safe fallback
 *   diagnostic instead of failing the report.
 * - A recent bucket reports its cache-read total together with a completeness
 *   flag: the total is known only when every row of the bucket recorded a
 *   cache-read count, so an unknown read is never presented as a known zero.
 */
import { getAdapter } from "../../driver.js";
import { parseJson } from "../../helpers/jsonCol.js";
import { addCostSplit, addLatency } from "../../helpers/usageCounters.js";
import { usageHistoryKeyColumnsSql, usageKeyIdentity, usageKeyStatsKey } from "../../helpers/apiKeyAttribution.js";
import { addLocalCalendarDays, getUsageCalendarCutoff, getUsagePeriodDays, localDateFromKey } from "../../../usagePeriods.js";
import { isNumber, isString } from "../../../../shared/utils/typeChecks.js";
import { deriveLatencyRates } from "../../../../shared/utils/usageFormat.js";
import { logFallback } from "./safeDiagnostics.js";
import { fingerprintApiKey, getOrCreateUsageIdentitySalt, maskApiKey } from "./keyIdentity.js";
import { lastErrorProvider, pendingRequests } from "./runtimeState.js";
import { getActiveSessions, getPendingKeyGroups } from "./requestTracking.js";
import { aggregateUsageWindow, loadDaysInDateRange, loadDaysInRange } from "./aggregation.js";
import { readLastSeen } from "./lastSeen.js";
import { applyCostBreakdowns } from "./costBreakdown.js";
import { getTokenSaverStats } from "./tokenSaver.js";

// Window durations in ms for history/reset queries. Calendar-day stats/charts use getUsagePeriodDays/getChartDayBucketCount from usagePeriods.js.
const PERIOD_MS = { "24h": 86400000 };

// Model label for account days saved before counters were kept per model.
const LEGACY_ACCOUNT_MODEL = "Earlier usage (models not recorded)";

export async function getUsageHistory(filter = {}) {
  const db = await getAdapter();
  const conds = [];
  const params = [];

  if (filter.provider) {conds.push("provider = ?");params.push(filter.provider);}
  if (filter.model) {conds.push("model = ?");params.push(filter.model);}
  if (filter.connectionId != null) {conds.push("connectionId = ?");params.push(filter.connectionId);}
  if (filter.startDate) {conds.push("timestamp >= ?");params.push(new Date(filter.startDate).toISOString());}
  if (filter.endDate) {conds.push("timestamp <= ?");params.push(new Date(filter.endDate).toISOString());}

  const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
  const rows = db.all(
    `SELECT timestamp, provider, model, connectionId, apiKey, apiKeyId, endpoint, cost, status, tokens,
            promptTokens, completionTokens, comboId, comboName
       FROM usageHistory ${where} ORDER BY id ASC`,
    params
  );

  return rows.map(mapUsageHistoryRow);
}

function mapUsageHistoryRow(r) {
  return {
    timestamp: r.timestamp, provider: r.provider, model: r.model,
    connectionId: r.connectionId, apiKeyMasked: maskApiKey(r.apiKeyId || r.apiKey), endpoint: r.endpoint,
    cost: r.cost, status: r.status,
    promptTokens: Number(r.promptTokens ?? parseJson(r.tokens, {}).prompt_tokens ?? 0),
    completionTokens: Number(r.completionTokens ?? parseJson(r.tokens, {}).completion_tokens ?? 0),
    tokens: {
      prompt_tokens: Number(r.promptTokens ?? parseJson(r.tokens, {}).prompt_tokens ?? 0),
      completion_tokens: Number(r.completionTokens ?? parseJson(r.tokens, {}).completion_tokens ?? 0),
      ...parseJson(r.tokens, {})
    },
    comboId: r.comboId,
    comboName: r.comboName
  };
}

/** A bounded history page; both filtering and pagination stay in SQL. */
export async function listUsageHistoryPage({ limit = 50, offset = 0, filters = {} } = {}) {
  const db = await getAdapter();
  const pageLimit = Number.isFinite(Number(limit)) ? Math.min(200, Math.max(1, Math.trunc(Number(limit)))) : 50;
  const pageOffset = Number.isFinite(Number(offset)) ? Math.max(0, Math.trunc(Number(offset))) : 0;
  const conds = [];
  const params = [];
  for (const column of ["provider", "model", "status", "connectionId"]) {
    if (filters[column] != null && filters[column] !== "") {
      conds.push(`${column} = ?`);
      params.push(filters[column]);
    }
  }
  if (filters.startDate) { conds.push("timestamp >= ?"); params.push(new Date(filters.startDate).toISOString()); }
  if (filters.endDate) { conds.push("timestamp <= ?"); params.push(new Date(filters.endDate).toISOString()); }
  const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
  const total = Number(db.get(`SELECT COUNT(*) AS total FROM usageHistory ${where}`, params)?.total || 0);
  const rows = db.all(
    `SELECT timestamp, provider, model, connectionId, apiKey, apiKeyId, endpoint, cost, status, tokens,
            promptTokens, completionTokens, comboId, comboName
       FROM usageHistory ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
    [...params, pageLimit, pageOffset]
  );
  return { rows: rows.map(mapUsageHistoryRow), total };
}

export async function getUsageStats(period = "all", opts = {}) {
  const db = await getAdapter();
  const identitySalt = getOrCreateUsageIdentitySalt(db);
  const now = new Date();

  const [{ getProviderConnections }, { getApiKeys }, { getProviderNodes }, { getGatewayKeys }] = await Promise.all([
  import("../connectionsRepo.js"),
  import("../apiKeysRepo.js"),
  import("../nodesRepo.js"),
  import("../mcpGatewayRepo.js")]
  );

  let allConnections = [];
  try {allConnections = await getProviderConnections();} catch (error) { logFallback("stats connection lookup failed", error); }
  const connectionMap = Object.create(null);
  for (const c of allConnections) connectionMap[c.id] = c.name || c.email || c.id;

  const providerNodeNameMap = Object.create(null);
  try {
    const nodes = await getProviderNodes();
    for (const n of nodes) if (n.id && n.name) providerNodeNameMap[n.id] = n.name;
  } catch (error) { logFallback("stats node lookup failed", error); }

  let allApiKeys = [];
  try {allApiKeys = await getApiKeys();} catch (error) { logFallback("stats API key lookup failed", error); }
  const apiKeyBySecret = new Map(allApiKeys.map((key) => [key.key, key]));
  const apiKeyById = new Map(allApiKeys.map((key) => [key.id, key]));
  let gatewayKeys = [];
  try {gatewayKeys = await getGatewayKeys();} catch (error) { logFallback("stats gateway key lookup failed", error); }
  const gatewayKeyByDigest = new Map(gatewayKeys.map((key) => [usageKeyIdentity(null, key.key, "mcp-gateway"), key]));

  // Resolve current labels for stable IDs without placing credentials in reports.
  const unknownApiKeyIds = new Map();
  function getPublicApiKeyIdentity(identity, provider) {
    if (!identity || identity === "local-no-key") {
      return { id: "local-no-key", keyName: "Local (No API Key)", apiKeyMasked: null };
    }
    const gatewayKey = provider === "mcp-gateway" ? gatewayKeyByDigest.get(identity) : null;
    if (gatewayKey) return {
      id: `mcp-gateway-key:${gatewayKey.id}`, keyName: gatewayKey.name || "MCP Gateway Key", apiKeyMasked: "***",
    };
    const keyInfo = provider !== "mcp-gateway" ? apiKeyById.get(identity) : null;
    if (keyInfo) return { id: `api-key:${keyInfo.id}`, keyName: keyInfo.name || "API Key", apiKeyMasked: "***" };
    const lookup = identity;
    if (!unknownApiKeyIds.has(lookup)) unknownApiKeyIds.set(lookup, unknownApiKeyIds.size + 1);
    return {
      id: `api-key:${fingerprintApiKey(lookup, identitySalt)}`,
      keyName: `Deleted API key ${unknownApiKeyIds.get(lookup)}`,
      apiKeyMasked: "***",
    };
  }

  function legacyIdentity(secret, provider) {
    return usageKeyIdentity(apiKeyBySecret.get(secret)?.id, secret, provider);
  }

  // recentRequests from live history (last 100 entries enough for 20 deduped)
  const recentRows = db.all(`SELECT h.id, h.usageEventId, h.timestamp, h.provider, h.model, h.tokens, h.status, ${usageHistoryKeyColumnsSql(db)} FROM usageHistory h ORDER BY h.id DESC LIMIT 100`);
  const seen = new Set();
  const recentRequests = recentRows.
  map((r) => {
    const t = parseJson(r.tokens, {}) || {};
    const identity = getPublicApiKeyIdentity(usageKeyIdentity(r.usageKeyId, r.legacyKey, r.provider), r.provider);
    return {
      eventKey: r.usageEventId ? `event:${r.usageEventId}` : `row:${r.id}`,
      apiKeyId: identity.id,
      keyName: identity.keyName,
      timestamp: r.timestamp, model: r.model, provider: r.provider || "",
      promptTokens: t.prompt_tokens || t.input_tokens || 0,
      completionTokens: t.completion_tokens || t.output_tokens || 0,
      cachedTokens: t.cached_tokens || t.cache_read_input_tokens || 0,
      status: r.status || "ok"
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

  const stats = {
    totalRequestsLifetime: Number(db.get("SELECT value FROM _meta WHERE key = 'totalRequestsLifetime'")?.value) || 0,
    totalRequests: 0,
    unknownCostRequests: 0,
    totalPromptTokens: 0, totalCompletionTokens: 0, totalCachedTokens: 0,
    totalReasoningTokens: 0, totalCacheCreationTokens: 0, totalCost: 0,
    byProvider: Object.create(null), byModel: Object.create(null), byAccount: Object.create(null), byApiKey: Object.create(null), byEndpoint: Object.create(null),
    last10Minutes: [],
    pending: pendingRequests,
    activeRequests: [],
    activeSessions: [],
    recentRequests,
    errorProvider: Date.now() - lastErrorProvider.ts < 10000 ? lastErrorProvider.provider : ""
  };

  // Active requests
  for (const [connectionId, models] of Object.entries(pendingRequests.byAccount)) {
    for (const [modelKey, count] of Object.entries(models)) {
      if (count > 0) {
        const accountName = connectionMap[connectionId] || `Account ${connectionId.slice(0, 8)}...`;
        const match = modelKey.match(/^(.*) \((.*)\)$/);
        stats.activeRequests.push({
          model: match ? match[1] : modelKey,
          provider: match ? match[2] : "unknown",
          account: accountName,
          count,
          keys: getPendingKeyGroups(connectionId, modelKey),
        });
      }
    }
  }

  stats.activeSessions = await getActiveSessions();

  // last10Minutes — query 10min window
  const currentMinuteStart = new Date(Math.floor(now.getTime() / 60000) * 60000);
  const tenMinutesAgo = new Date(currentMinuteStart.getTime() - 9 * 60 * 1000);
  const bucketMap = {};
  for (let i = 0; i < 10; i++) {
    const ts = currentMinuteStart.getTime() - (9 - i) * 60 * 1000;
    // `cachedInputTokens` is the bucket's cache-read total and
    // `cachedInputTokensComplete` says whether that total is known. An empty
    // bucket holds no unknown row, so its total is a known zero.
    bucketMap[ts] = { requests: 0, promptTokens: 0, completionTokens: 0, cost: 0, unknownCostRequests: 0, cachedInputTokens: 0, cachedInputTokensComplete: true };
    stats.last10Minutes.push(bucketMap[ts]);
  }
  const recent10 = db.all(
    `SELECT SUBSTR(timestamp, 1, 16) AS timestamp, COUNT(*) AS requests, SUM(promptTokens) AS promptTokens, SUM(completionTokens) AS completionTokens, SUM(cost) AS cost, SUM(CASE WHEN cost IS NULL THEN 1 ELSE 0 END) AS unknownCostRequests, SUM(CASE WHEN cachedTokensComplete IS NULL THEN NULL ELSE cachedTokens END) AS cachedInputTokens, SUM(CASE WHEN cachedTokensComplete IS NULL THEN 1 ELSE 0 END) AS unknownCachedInputRequests FROM usageHistory WHERE timestamp >= ? AND timestamp <= ? GROUP BY SUBSTR(timestamp, 1, 16)`,
    [tenMinutesAgo.toISOString(), now.toISOString()]
  );
  for (const r of recent10) {
    const tt = new Date(`${r.timestamp}:00.000Z`).getTime();
    const minuteStart = Math.floor(tt / 60000) * 60000;
    if (bucketMap[minuteStart]) {
      const bucket = bucketMap[minuteStart];
      bucket.requests += Number(r.requests);
      bucket.promptTokens += r.promptTokens || 0;
      bucket.completionTokens += r.completionTokens || 0;
      bucket.cost += r.cost || 0;
      bucket.unknownCostRequests += Number(r.unknownCostRequests) || 0;
      // `cachedTokens` is NOT NULL DEFAULT 0, so the numeric column alone
      // cannot tell a reported zero from an absent count: only the recorded
      // flag says which. A group whose rows are all unknown sums to NULL
      // (unknown), and a group with an unknown row keeps the sum of its known
      // rows and is marked incomplete. The flag is never inferred from the
      // numeric column, and a legacy row that retained no token data stays
      // unknown instead of counting as a known zero.
      if (Number(r.unknownCachedInputRequests) || 0) bucket.cachedInputTokensComplete = false;
      const groupCachedReads = isNumber(r.cachedInputTokens) && Number.isFinite(r.cachedInputTokens) ? r.cachedInputTokens : null;
      if (groupCachedReads === null) bucket.cachedInputTokens = null;
      else if (bucket.cachedInputTokens !== null) bucket.cachedInputTokens += groupCachedReads;
    }
  }

  // Custom calendar range (YYYY-MM-DD, inclusive). Validated defensively: both
  // present, well-formed, and start <= end. When active it forces the daily-
  // summary path bounded by the explicit dates, independent of the preset.
  const rawStart = isString(opts.startDate) ? opts.startDate.trim() : "";
  const rawEnd = isString(opts.endDate) ? opts.endDate.trim() : "";
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  let customStart = DATE_RE.test(rawStart) ? rawStart : "";
  let customEnd = DATE_RE.test(rawEnd) ? rawEnd : "";
  if (customStart && customEnd && customStart > customEnd) {
    [customStart, customEnd] = [customEnd, customStart];
  }
  const hasCustomRange = Boolean(customStart && customEnd);

  const useDailySummary = hasCustomRange || period !== "24h" && period !== "today";

  if (useDailySummary) {
    const maxDays = getUsagePeriodDays(period);
    const dayRows = hasCustomRange ?
    loadDaysInDateRange(db, customStart, customEnd, now) :
    loadDaysInRange(db, maxDays, now);

    for (const dr of dayRows) {
      const { dateKey, day } = dr;
      stats.totalRequests += Number(day.requests) || 0;
      stats.totalPromptTokens += day.promptTokens || 0;
      stats.totalCompletionTokens += day.completionTokens || 0;
      stats.totalCachedTokens += day.cachedTokens || 0;
      stats.totalReasoningTokens += day.reasoningTokens || 0;
      stats.totalCacheCreationTokens += day.cacheCreationTokens || 0;
      stats.totalCost += day.cost || 0;
      stats.unknownCostRequests += Number(day.unknownCostRequests) || 0;
      addLatency(stats, day, day.completionTokens || 0);

      for (const [prov, p] of Object.entries(day.byProvider || {})) {
        if (!stats.byProvider[prov]) stats.byProvider[prov] = { requests: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, reasoningTokens: 0, cacheCreationTokens: 0, cost: 0 };
        stats.byProvider[prov].requests += p.requests || 0;
        stats.byProvider[prov].promptTokens += p.promptTokens || 0;
        stats.byProvider[prov].completionTokens += p.completionTokens || 0;
        stats.byProvider[prov].cachedTokens += p.cachedTokens || 0;
        stats.byProvider[prov].reasoningTokens += p.reasoningTokens || 0;
        stats.byProvider[prov].cacheCreationTokens += p.cacheCreationTokens || 0;
        stats.byProvider[prov].cost += p.cost || 0;
        stats.byProvider[prov].unknownCostRequests = (stats.byProvider[prov].unknownCostRequests || 0) + (Number(p.unknownCostRequests) || 0);
        addLatency(stats.byProvider[prov], p, p.completionTokens || 0);
      }

      for (const [mk, m] of Object.entries(day.byModel || {})) {
        const rawModel = m.rawModel || mk.split("|")[0];
        const provider = m.provider || mk.split("|")[1] || "";
        const statsKey = provider ? `${rawModel} (${provider})` : rawModel;
        const providerDisplayName = providerNodeNameMap[provider] || provider;
        if (!stats.byModel[statsKey]) {
          stats.byModel[statsKey] = { requests: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, reasoningTokens: 0, cacheCreationTokens: 0, cost: 0, rawModel, provider: providerDisplayName, rawProvider: provider, lastUsed: dateKey };
        }
        addCostSplit(stats.byModel[statsKey], m);
        stats.byModel[statsKey].requests += m.requests || 0;
        stats.byModel[statsKey].promptTokens += m.promptTokens || 0;
        stats.byModel[statsKey].completionTokens += m.completionTokens || 0;
        stats.byModel[statsKey].cachedTokens += m.cachedTokens || 0;
        stats.byModel[statsKey].reasoningTokens += m.reasoningTokens || 0;
        stats.byModel[statsKey].cacheCreationTokens += m.cacheCreationTokens || 0;
        stats.byModel[statsKey].cost += m.cost || 0;
        stats.byModel[statsKey].unknownCostRequests = (stats.byModel[statsKey].unknownCostRequests || 0) + (Number(m.unknownCostRequests) || 0);
        addLatency(stats.byModel[statsKey], m, m.completionTokens || 0);
        if (dateKey > (stats.byModel[statsKey].lastUsed || "")) stats.byModel[statsKey].lastUsed = dateKey;
      }

      for (const [dayKey, a] of Object.entries(day.byAccount || {})) {
        // A blob saved under the bare connection id may hold several models'
        // tokens under its last model's name. It gets its own row, so it
        // neither inflates nor stops the split of a per-model row.
        const legacy = !a.connectionId;
        const connId = a.connectionId || dayKey;
        const accountName = connectionMap[connId] || `Account ${connId.slice(0, 8)}...`;
        const rawModel = legacy ? LEGACY_ACCOUNT_MODEL : a.rawModel || "";
        const provider = a.provider || "";
        const providerDisplayName = providerNodeNameMap[provider] || provider;
        const accountKey = `${rawModel} (${provider} - ${accountName})`;
        if (!stats.byAccount[accountKey]) {
          stats.byAccount[accountKey] = { requests: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, reasoningTokens: 0, cacheCreationTokens: 0, cost: 0, rawModel, provider: providerDisplayName, rawProvider: provider, connectionId: connId, accountName, lastUsed: dateKey };
        }
        addCostSplit(stats.byAccount[accountKey], a);
        if (legacy && Number(a.cost) > 0) stats.byAccount[accountKey].unsplit.mixed = true;
        stats.byAccount[accountKey].requests += a.requests || 0;
        stats.byAccount[accountKey].promptTokens += a.promptTokens || 0;
        stats.byAccount[accountKey].completionTokens += a.completionTokens || 0;
        stats.byAccount[accountKey].cachedTokens += a.cachedTokens || 0;
        stats.byAccount[accountKey].reasoningTokens += a.reasoningTokens || 0;
        stats.byAccount[accountKey].cacheCreationTokens += a.cacheCreationTokens || 0;
        stats.byAccount[accountKey].cost += a.cost || 0;
        stats.byAccount[accountKey].unknownCostRequests = (stats.byAccount[accountKey].unknownCostRequests || 0) + (Number(a.unknownCostRequests) || 0);
        addLatency(stats.byAccount[accountKey], a, a.completionTokens || 0);
        if (dateKey > (stats.byAccount[accountKey].lastUsed || "")) stats.byAccount[accountKey].lastUsed = dateKey;
      }

      for (const [akKey, ak] of Object.entries(day.byApiKey || {})) {
        const rawModel = ak.rawModel || akKey.split("|")[1] || "";
        const provider = ak.provider || akKey.split("|")[2] || "";
        const providerDisplayName = providerNodeNameMap[provider] || provider;
        // Old imported blobs may still have the original fingerprint in the
        // bucket key. New or migrated blobs carry the same identifier in both.
        const storedIdentity = ak.apiKey ?? akKey.split("|")[0];
        const keyIdentity = akKey === usageKeyStatsKey(storedIdentity, rawModel, provider)
          ? storedIdentity : legacyIdentity(ak.apiKey, provider);
        const identity = getPublicApiKeyIdentity(keyIdentity, provider);
        const { keyName, apiKeyMasked } = identity;
        const apiKeyKey = identity.id;
        const statsKey = usageKeyStatsKey(identity.id, rawModel, provider);
        if (!stats.byApiKey[statsKey]) {
          stats.byApiKey[statsKey] = { requests: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, reasoningTokens: 0, cacheCreationTokens: 0, cost: 0, rawModel, provider: providerDisplayName, rawProvider: provider, apiKeyMasked, keyName, apiKeyKey, lastUsed: dateKey };
        }
        addCostSplit(stats.byApiKey[statsKey], ak);
        stats.byApiKey[statsKey].requests += ak.requests || 0;
        stats.byApiKey[statsKey].promptTokens += ak.promptTokens || 0;
        stats.byApiKey[statsKey].completionTokens += ak.completionTokens || 0;
        stats.byApiKey[statsKey].cachedTokens += ak.cachedTokens || 0;
        stats.byApiKey[statsKey].reasoningTokens += ak.reasoningTokens || 0;
        stats.byApiKey[statsKey].cacheCreationTokens += ak.cacheCreationTokens || 0;
        stats.byApiKey[statsKey].cost += ak.cost || 0;
        stats.byApiKey[statsKey].unknownCostRequests = (stats.byApiKey[statsKey].unknownCostRequests || 0) + (Number(ak.unknownCostRequests) || 0);
        addLatency(stats.byApiKey[statsKey], ak, ak.completionTokens || 0);
        if (dateKey > (stats.byApiKey[statsKey].lastUsed || "")) stats.byApiKey[statsKey].lastUsed = dateKey;
      }

      for (const [epKey, ep] of Object.entries(day.byEndpoint || {})) {
        const endpoint = ep.endpoint || epKey.split("|")[0] || "Unknown";
        const rawModel = ep.rawModel || "";
        const provider = ep.provider || "";
        const providerDisplayName = providerNodeNameMap[provider] || provider;
        if (!stats.byEndpoint[epKey]) {
          stats.byEndpoint[epKey] = { requests: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, reasoningTokens: 0, cacheCreationTokens: 0, cost: 0, endpoint, rawModel, provider: providerDisplayName, rawProvider: provider, lastUsed: dateKey };
        }
        addCostSplit(stats.byEndpoint[epKey], ep);
        stats.byEndpoint[epKey].requests += ep.requests || 0;
        stats.byEndpoint[epKey].promptTokens += ep.promptTokens || 0;
        stats.byEndpoint[epKey].completionTokens += ep.completionTokens || 0;
        stats.byEndpoint[epKey].cachedTokens += ep.cachedTokens || 0;
        stats.byEndpoint[epKey].reasoningTokens += ep.reasoningTokens || 0;
        stats.byEndpoint[epKey].cacheCreationTokens += ep.cacheCreationTokens || 0;
        stats.byEndpoint[epKey].cost += ep.cost || 0;
        stats.byEndpoint[epKey].unknownCostRequests = (stats.byEndpoint[epKey].unknownCostRequests || 0) + (Number(ep.unknownCostRequests) || 0);
        addLatency(stats.byEndpoint[epKey], ep, ep.completionTokens || 0);
        if (dateKey > (stats.byEndpoint[epKey].lastUsed || "")) stats.byEndpoint[epKey].lastUsed = dateKey;
      }
    }

    // Exact period bounds, with raw history restricted to partial UTC days.
    const overlayCutoff = hasCustomRange ? localDateFromKey(customStart) : maxDays == null ? null : getUsageCalendarCutoff(period, now);
    const customEndExclusive = hasCustomRange ? addLocalCalendarDays(localDateFromKey(customEnd), 1) : null;
    const overlayEnd = customEndExclusive && customEndExclusive <= now ? new Date(customEndExclusive.getTime() - 1) : now;
    const lastUsedRows = readLastSeen(db, overlayCutoff, overlayEnd);
    // Collapse before resolving public identities (which hash keys) or parsing
    // dates: those operations should run once per coarse group, not once per
    // combination of account, key and endpoint.
    const views = [new Map(), new Map(), new Map(), new Map()];
    for (const row of lastUsedRows) {
      const base = JSON.stringify([row.provider, row.model]);
      const keys = [base, `${base}:${JSON.stringify(row.connectionId)}`, `${base}:${JSON.stringify(row.apiKey)}`, `${base}:${JSON.stringify(row.endpoint)}`];
      for (let i = 0; i < views.length; i++) {
        const previous = views[i].get(keys[i]);
        // MAX(timestamp) compares stored text, exactly as the former SQL did.
        if (!previous || row.timestamp > previous.timestamp) views[i].set(keys[i], row);
      }
    }
    for (const e of views[0].values()) {
      const ts = e.timestamp;
      const modelKey = e.provider ? `${e.model} (${e.provider})` : e.model;
      if (stats.byModel[modelKey] && new Date(ts) > new Date(stats.byModel[modelKey].lastUsed)) stats.byModel[modelKey].lastUsed = ts;
    }
    for (const e of views[1].values()) {
      if (!e.connectionId) continue;
      const accountName = connectionMap[e.connectionId] || `Account ${e.connectionId.slice(0, 8)}...`;
      const accountKey = `${e.model} (${e.provider} - ${accountName})`;
      if (stats.byAccount[accountKey] && new Date(e.timestamp) > new Date(stats.byAccount[accountKey].lastUsed)) stats.byAccount[accountKey].lastUsed = e.timestamp;
    }
    for (const e of views[2].values()) {
      const identity = getPublicApiKeyIdentity(e.apiKey, e.provider);
      const apiKeyKey = usageKeyStatsKey(identity.id, e.model, e.provider);
      if (stats.byApiKey[apiKeyKey] && new Date(e.timestamp) > new Date(stats.byApiKey[apiKeyKey].lastUsed)) stats.byApiKey[apiKeyKey].lastUsed = e.timestamp;
    }
    for (const e of views[3].values()) {
      const endpoint = e.endpoint || "Unknown";
      const endpointKey = `${endpoint}|${e.model}|${e.provider || "unknown"}`;
      if (stats.byEndpoint[endpointKey] && new Date(e.timestamp) > new Date(stats.byEndpoint[endpointKey].lastUsed)) stats.byEndpoint[endpointKey].lastUsed = e.timestamp;
    }
  } else {
    // 24h / today: live history
    let cutoff;
    if (period === "today") {
      const startOfDay = new Date(now);
      startOfDay.setHours(0, 0, 0, 0);
      cutoff = startOfDay.toISOString();
    } else {
      cutoff = new Date(now.getTime() - PERIOD_MS["24h"]).toISOString();
    }
    const filtered = aggregateUsageWindow(db, cutoff, now.toISOString());

    for (const r of filtered) {
      const tokens = r.tokens;
      const promptTokens = tokens.prompt_tokens || 0;
      const completionTokens = tokens.completion_tokens || 0;
      const cachedTokens = tokens.cached_tokens || tokens.cache_read_input_tokens || 0;
      const reasoningTokens = tokens.reasoning_tokens ||
      tokens.completion_tokens_details?.reasoning_tokens ||
      tokens.output_tokens_details?.reasoning_tokens ||
      0;
      const cacheCreationTokens = tokens.cache_creation_input_tokens || 0;
      const entryCost = r.cost || 0;
      const providerDisplayName = providerNodeNameMap[r.provider] || r.provider;

      stats.totalRequests += r.requests;
      stats.totalPromptTokens += promptTokens;
      stats.totalCompletionTokens += completionTokens;
      stats.totalCachedTokens += cachedTokens;
      stats.totalReasoningTokens += reasoningTokens;
      stats.totalCacheCreationTokens += cacheCreationTokens;
      stats.totalCost += entryCost;
      stats.unknownCostRequests += Number(r.unknownCostRequests) || 0;
      addLatency(stats, r, completionTokens);

      if (!stats.byProvider[r.provider]) stats.byProvider[r.provider] = { requests: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, reasoningTokens: 0, cacheCreationTokens: 0, cost: 0 };
      stats.byProvider[r.provider].requests += r.requests;
      stats.byProvider[r.provider].promptTokens += promptTokens;
      stats.byProvider[r.provider].completionTokens += completionTokens;
      stats.byProvider[r.provider].cachedTokens += cachedTokens;
      stats.byProvider[r.provider].reasoningTokens += reasoningTokens;
      stats.byProvider[r.provider].cacheCreationTokens += cacheCreationTokens;
      stats.byProvider[r.provider].cost += entryCost;
      addLatency(stats.byProvider[r.provider], r, completionTokens);
      stats.byProvider[r.provider].unknownCostRequests = (stats.byProvider[r.provider].unknownCostRequests || 0) + (Number(r.unknownCostRequests) || 0);

      const modelKey = r.provider ? `${r.model} (${r.provider})` : r.model;
      if (!stats.byModel[modelKey]) {
        stats.byModel[modelKey] = { requests: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, reasoningTokens: 0, cacheCreationTokens: 0, cost: 0, rawModel: r.model, provider: providerDisplayName, rawProvider: r.provider, lastUsed: r.timestamp };
      }
      addCostSplit(stats.byModel[modelKey], r);
      stats.byModel[modelKey].requests += r.requests;
      stats.byModel[modelKey].promptTokens += promptTokens;
      stats.byModel[modelKey].completionTokens += completionTokens;
      stats.byModel[modelKey].cachedTokens += cachedTokens;
      stats.byModel[modelKey].reasoningTokens += reasoningTokens;
      stats.byModel[modelKey].cacheCreationTokens += cacheCreationTokens;
      stats.byModel[modelKey].cost += entryCost;
      addLatency(stats.byModel[modelKey], r, completionTokens);
      stats.byModel[modelKey].unknownCostRequests = (stats.byModel[modelKey].unknownCostRequests || 0) + (Number(r.unknownCostRequests) || 0);
      if (new Date(r.timestamp) > new Date(stats.byModel[modelKey].lastUsed)) stats.byModel[modelKey].lastUsed = r.timestamp;

      if (r.connectionId) {
        const accountName = connectionMap[r.connectionId] || `Account ${r.connectionId.slice(0, 8)}...`;
        const accountKey = `${r.model} (${r.provider} - ${accountName})`;
        if (!stats.byAccount[accountKey]) {
          stats.byAccount[accountKey] = { requests: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, reasoningTokens: 0, cacheCreationTokens: 0, cost: 0, rawModel: r.model, provider: providerDisplayName, rawProvider: r.provider, connectionId: r.connectionId, accountName, lastUsed: r.timestamp };
        }
        addCostSplit(stats.byAccount[accountKey], r);
        stats.byAccount[accountKey].requests += r.requests;
        stats.byAccount[accountKey].promptTokens += promptTokens;
        stats.byAccount[accountKey].completionTokens += completionTokens;
        stats.byAccount[accountKey].cachedTokens += cachedTokens;
        stats.byAccount[accountKey].reasoningTokens += reasoningTokens;
        stats.byAccount[accountKey].cacheCreationTokens += cacheCreationTokens;
        stats.byAccount[accountKey].cost += entryCost;
        addLatency(stats.byAccount[accountKey], r, completionTokens);
        stats.byAccount[accountKey].unknownCostRequests = (stats.byAccount[accountKey].unknownCostRequests || 0) + (Number(r.unknownCostRequests) || 0);
        if (new Date(r.timestamp) > new Date(stats.byAccount[accountKey].lastUsed)) stats.byAccount[accountKey].lastUsed = r.timestamp;
      }

      const identity = getPublicApiKeyIdentity(r.keyIdentity, r.provider);
      const { keyName, apiKeyMasked } = identity;
      const apiKeyKey = identity.id;
      const akKey = usageKeyStatsKey(identity.id, r.model, r.provider);
      if (!stats.byApiKey[akKey]) {
        stats.byApiKey[akKey] = { requests: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, reasoningTokens: 0, cacheCreationTokens: 0, cost: 0, rawModel: r.model, provider: providerDisplayName, rawProvider: r.provider, apiKeyMasked, keyName, apiKeyKey, lastUsed: r.timestamp };
      }
      const ake = stats.byApiKey[akKey];
      addCostSplit(ake, r);
      ake.requests += r.requests;ake.promptTokens += promptTokens;ake.completionTokens += completionTokens;ake.cachedTokens += cachedTokens;ake.reasoningTokens += reasoningTokens;ake.cacheCreationTokens += cacheCreationTokens;ake.cost += entryCost;
      addLatency(ake, r, completionTokens);
      ake.unknownCostRequests = (ake.unknownCostRequests || 0) + (Number(r.unknownCostRequests) || 0);
      if (new Date(r.timestamp) > new Date(ake.lastUsed)) ake.lastUsed = r.timestamp;

      const endpoint = r.endpoint || "Unknown";
      const epKey = `${endpoint}|${r.model}|${r.provider || "unknown"}`;
      if (!stats.byEndpoint[epKey]) {
        stats.byEndpoint[epKey] = { requests: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, reasoningTokens: 0, cacheCreationTokens: 0, cost: 0, endpoint, rawModel: r.model, provider: providerDisplayName, rawProvider: r.provider, lastUsed: r.timestamp };
      }
      const epe = stats.byEndpoint[epKey];
      addCostSplit(epe, r);
      epe.requests += r.requests;epe.promptTokens += promptTokens;epe.completionTokens += completionTokens;epe.cachedTokens += cachedTokens;epe.reasoningTokens += reasoningTokens;epe.cacheCreationTokens += cacheCreationTokens;epe.cost += entryCost;
      addLatency(epe, r, completionTokens);
      epe.unknownCostRequests = (epe.unknownCostRequests || 0) + (Number(r.unknownCostRequests) || 0);
      if (new Date(r.timestamp) > new Date(epe.lastUsed)) epe.lastUsed = r.timestamp;
    }
  }

  await applyCostBreakdowns(stats);

  // Summed latency becomes rates exactly once, here, so the daily rollup and
  // the live-history path cannot drift apart.
  Object.assign(stats, deriveLatencyRates(stats));
  // How many requests actually carried timing. The rates above describe this
  // subset, so the UI can say so instead of implying the whole period was timed.
  stats.timedRequests = stats.latencySamples || 0;
  for (const bucket of ["byProvider", "byModel", "byAccount", "byApiKey", "byEndpoint"]) {
    for (const entry of Object.values(stats[bucket])) Object.assign(entry, deriveLatencyRates(entry));
  }

  // Prompt tokens are cache-inclusive, so cached / prompt is the hit ratio (port of 9router #1900).
  stats.cacheHitRatio = stats.totalPromptTokens > 0
    ? Math.min(1, stats.totalCachedTokens / stats.totalPromptTokens) : 0;

  // Aggregate Token Saver telemetry for the dashboard (port of 9router #2562).
  stats.tokenSaver = await getTokenSaverStats(period);
  return stats;
}

function formatLogDate(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

// No-op: request log is now derived from usageHistory table on read.
export async function appendRequestLog() {}

export async function getRecentLogs(limit = 200) {
  try {
    const db = await getAdapter();
    const rows = db.all(
      `SELECT timestamp, provider, model, connectionId, promptTokens, completionTokens, status, tokens FROM usageHistory ORDER BY id DESC LIMIT ?`,
      [limit]
    );
    if (!rows.length) return [];

    const connMap = {};
    try {
      const { getProviderConnections } = await import("../connectionsRepo.js");
      const connections = await getProviderConnections();
      for (const c of connections) connMap[c.id] = c.name || c.email || "";
    } catch (error) { logFallback("recent logs connection lookup failed", error); }

    return rows.map((r) => {
      const ts = formatLogDate(new Date(r.timestamp));
      const p = r.provider?.toUpperCase() || "-";
      const m = r.model || "-";
      const account = connMap[r.connectionId] || (r.connectionId ? r.connectionId.slice(0, 8) : "-");
      const tk = r.tokens ? parseJson(r.tokens, {}) : {};
      const sent = r.promptTokens ?? tk.prompt_tokens ?? "-";
      const received = r.completionTokens ?? tk.completion_tokens ?? "-";
      return `${ts} | ${m} | ${p} | ${account} | ${sent} | ${received} | ${r.status || "-"}`;
    });
  } catch (e) {
    console.error("[usageRepo] getRecentLogs failed:", e.message);
    return [];
  }
}

/** Bounded key-scoped report. Stored input is not corrected when cache counters exceed it. */
export async function listKeyUsageSessions(apiKeyId, limit = 50) {
  if (!apiKeyId) return [];
  const db = await getAdapter();
  const pageLimit = Number.isInteger(limit) ? Math.min(100, Math.max(1, limit)) : 50;
  return db.all(`SELECT usageSessionId AS sessionId, usageProjectId AS projectId,
      COUNT(*) AS requests, COALESCE(SUM(promptTokens), 0) AS promptTokens,
      COALESCE(SUM(completionTokens), 0) AS completionTokens,
      COALESCE(SUM(cachedTokens), 0) AS cacheRead,
      COALESCE(SUM(cacheCreationTokens), 0) AS cacheCreation,
      COALESCE(SUM(reasoningTokens), 0) AS reasoning,
      SUM(cost) AS cost, SUM(CASE WHEN cost IS NULL THEN 1 ELSE 0 END) AS unknownCostRequests,
      MAX(timestamp) AS lastUsed
    FROM usageHistory WHERE apiKeyId = ? AND (usageSessionId IS NOT NULL OR usageProjectId IS NOT NULL)
    GROUP BY usageSessionId, usageProjectId ORDER BY MAX(timestamp) DESC, usageSessionId, usageProjectId
    LIMIT ?`, [apiKeyId, pageLimit]).map(({ cacheRead, cacheCreation, reasoning, ...row }) => ({
    ...row,
    tokens: {
      input: row.promptTokens,
      uncachedInput: Math.max(0, row.promptTokens - cacheRead - cacheCreation),
      cacheRead,
      cacheCreation,
      output: row.completionTokens,
      reasoning,
      total: row.promptTokens + row.completionTokens,
    },
  }));
}
