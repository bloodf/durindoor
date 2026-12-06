/**
 * Billing ledger: epochs, event receipts and the usage write lifecycle.
 *
 * Concern boundary: every write that changes billable usage — the
 * saveRequestUsage commit, accepted-job settlement and retraction, legacy
 * receipt backfill — plus the per-key window totals that quota admission
 * reads from the same rows. Pricing happens before the transaction; nothing
 * inside a transaction callback awaits.
 *
 * Invariants:
 * - Transaction callbacks are synchronous. better-sqlite3/node:sqlite never
 *   yield mid-callback, so receipt claim, history insert, daily rollup,
 *   last-seen, lifetime counter and key totals commit or roll back together.
 * - The billing epoch is checked under the quota writer lock inside the same
 *   transaction (`assertBillingEpochSync`); missing or stale stamps fail closed.
 * - A `usageEventId` is charged exactly once: its hashed durable kv receipt
 *   survives history pruning and resets. Accepted jobs keep their key id in
 *   the receipt so a later terminal event settles lifetime totals even when
 *   the history row is gone.
 * - Usage is attributed to the admitted stable key id, not the secret.
 * - In-memory side effects (recent ring, active session, stats events) run
 *   only after commit.
 */
import { createHash } from "node:crypto";
import { COUNTED_USAGE_SQL } from "../../helpers/retentionQuotaWindow.js";
import { decodeUsdReceipt } from "../../../usage/receipt.js";
import { MAX_ATTRIBUTION_VALUES, validAttributionValue } from "../../../usageAttribution.js";
import { getAdapter } from "../../driver.js";
import { parseJson, stringifyJson } from "../../helpers/jsonCol.js";
import { incrementUsageDailyRollup } from "../../helpers/usageDailyRollups.js";
import { toLocalDateKey } from "../../../usagePeriods.js";
import { adjustApiKeyUsageSync, incrementApiKeyUsageSync } from "../apiKeyUsageTotalsRepo.js";
import { apiKeyUsageScope, hasStableApiKeyIdColumn, usageKeyIdentity } from "../../helpers/apiKeyAttribution.js";
import { QUOTA_WRITE_LOCK_SQL, QUOTA_WRITE_LOCK_SQL_PG } from "../quotaSql.js";
import { isBoolean, isNumber, isObject, isString } from "../../../../shared/utils/typeChecks.js";
import { USAGE_COST_FIELDS } from "../../../../shared/utils/usageCostAllocation.js";
import { usageTokenColumns, usageCacheReadCompleteness } from "../../migrations/usage-token-columns.js";
import { normalizeLedgerTokens } from "../../helpers/ledgerTokens.js";
import { aggregateEntryToDay } from "./aggregation.js";
import { refreshLastSeenSync, upsertLastSeen } from "./lastSeen.js";
import { apiKeyIdForSync, getOrCreateUsageIdentitySalt } from "./keyIdentity.js";
import { recentRing, scheduleStatsEvent, statsEmitter } from "./runtimeState.js";
import { finishActiveSession, pushToRing } from "./requestTracking.js";

/**
 * Price one request, keeping the per-rate split next to the total.
 *
 * `split` is null when the components do not make up the total, which is the
 * case for a provider-reported cost: there are no rates to divide it with.
 *
 * @returns {Promise<{cost: number|null, split: object|null, costStatus: string, costSource: string}>}
 */
async function calculateCost(provider, model, tokens) {
  const unknown = { cost: null, split: null, costStatus: "unknown", costSource: "unavailable" };
  if (!tokens) return unknown;
  for (const field of ["cost_usd", "cost_in_usd", "cost_in_usd_ticks"]) {
    if (tokens[field] == null) continue;
    // Receipts are numeric USD, never JavaScript-coerced booleans/strings/arrays.
    const cost = decodeUsdReceipt(tokens[field], field);
    if (cost === null) throw new TypeError(`Invalid usage ${field}`);
    return { cost, split: null, costStatus: "known", costSource: "provider" };
  }
  const { calculateCostBreakdown } = await import("open-sse/providers/pricing.js");
  const { resolvePricingForModel } = await import("../pricingRepo.js");
  const resolved = provider && model ? await resolvePricingForModel(provider, model) : null;
  if (!resolved) return unknown;
  const { pricing, provenance } = resolved;

  // Delegate to the shared cache-inclusive token pricing calculation.
  const breakdown = calculateCostBreakdown(tokens, pricing, { provider, model });
  const componentSum = USAGE_COST_FIELDS.reduce((sum, field) => sum + breakdown[field], 0);
  const split = componentSum === breakdown.totalCost ?
  Object.fromEntries(USAGE_COST_FIELDS.map((field) => [field, breakdown[field]])) : null;
  return { cost: breakdown.totalCost, split, costStatus: "estimated", costSource: "pricing", pricing: provenance };
}

/** Capture before dispatch, never in a completion callback. Null is the pre-cutover
 * generation. After cutover every producer must carry the captured billingEpoch;
 * missing or stale stamps fail closed, including events without idempotency IDs.
 */
export function getBillingEpochSync(db) {
  const row = db.get("SELECT value FROM kv WHERE scope = 'billing' AND key = 'epoch'");
  if (!row) return null;
  const epoch = parseJson(row.value, null);
  if (!isString(epoch) || !epoch.trim()) throw new Error("Invalid billing epoch storage");
  return epoch;
}

export async function getBillingEpoch() {
  return getBillingEpochSync(await getAdapter());
}

/** Call inside a transaction before any billing/job mutation. Shares the import
 * writer lock so a cutover cannot race between stamp validation and commit.
 */
export function assertBillingEpochSync(db, billingEpoch) {
  if (db.capabilities?.isPostgres) {
    if (!db.get(QUOTA_WRITE_LOCK_SQL_PG)) throw new Error("Usage storage is not initialized");
  } else {
    db.run(QUOTA_WRITE_LOCK_SQL);
  }
  const current = getBillingEpochSync(db);
  if ((billingEpoch ?? null) !== current) throw new Error("Stale or missing billing epoch");
}

// Event IDs already include their producer's scope. Hash the exact ID to
// preserve the existing global identity without retaining caller material.
const usageEventReceiptKey = (usageEventId) => createHash("sha256").update(usageEventId).digest("hex");

function claimUsageEventReceipt(db, usageEventId) {
  return db.run(`INSERT INTO kv(scope, key, value) VALUES('usageEventReceipts', ?, '1')
    ON CONFLICT(scope, key) DO NOTHING`, [usageEventReceiptKey(usageEventId)]).changes > 0;
}

/* An accepted-job receipt keeps the key row id so lifetime totals can still be
 * settled after history was pruned or reset. Settled receipts return to '1'. */
function setUsageEventReceiptSync(db, usageEventId, value) {
  db.run(`UPDATE kv SET value = ? WHERE scope = 'usageEventReceipts' AND key = ?`, [value, usageEventReceiptKey(usageEventId)]);
}

function acceptedReceiptSync(db, usageEventId) {
  const row = db.get(`SELECT value FROM kv WHERE scope = 'usageEventReceipts' AND key = ?`, [usageEventReceiptKey(usageEventId)]);
  const value = row ? parseJson(row.value, null) : null;
  return value?.state === "accepted" ? value : null;
}


// Apply a counter delta to the day that already holds an accepted row.
function addDayDeltaSync(db, row, delta) {
  const dateKey = toLocalDateKey(row.timestamp);
  const day = {};
  aggregateEntryToDay(day, {
    provider: row.provider, model: row.model, connectionId: row.connectionId, apiKey: row.apiKey, endpoint: row.endpoint,
    apiKeyId: row.apiKeyId || apiKeyIdForSync(db, row.apiKey), latencySamples: 0, ttftSamples: 0, timedCompletionTokens: 0, ...delta,
  });
  incrementUsageDailyRollup(db, dateKey, day);
}



/* Upgrade an accepted row in place: one request, now with the terminal usage.
 * Accepted rows never carry tokens or cost, so the new values are the delta. */
function settleAcceptedRowSync(db, row, entry, costSplit, cachedTokensComplete) {
  const tokens = entry.tokens;
  // The row keeps its creation timestamp. Survives a restart for the health check.
  entry.meta = { ...entry.meta, completedAt: entry.timestamp };
  const columns = usageTokenColumns(tokens);
  db.run(`UPDATE usageHistory SET promptTokens = ?, completionTokens = ?, cost = ?, status = ?, tokens = ?, meta = ?,
    cachedTokens = ?, cachedTokensComplete = ?, reasoningTokens = ?, cacheCreationTokens = ?, ${USAGE_COST_FIELDS.map((field) => `${field} = ?`).join(", ")}
    WHERE id = ? AND status = 'accepted'`, [
    tokens.prompt_tokens, tokens.completion_tokens, entry.cost, entry.status || "ok", stringifyJson(tokens), stringifyJson(entry.meta),
    columns.cachedTokens, cachedTokensComplete, columns.reasoningTokens, columns.cacheCreationTokens, ...USAGE_COST_FIELDS.map((field) => costSplit[field]), row.id,
  ]);
  const unknownCostRequests = (entry.cost === null ? 1 : 0) - 1;
  addDayDeltaSync(db, row, { tokens, cost: entry.cost, requests: 0, unknownCostRequests, ...costSplit });
  // The accepted row keeps its own attribution, so a request that started
  // before a secret change still settles against the same key.
  adjustApiKeyUsageSync(db, apiKeyIdForSync(db, row.apiKey, row.apiKeyId), { tokens: tokens.total_tokens, cost: entry.cost ?? 0, unknownCostRequests });
}

/** Preserve legacy event identities before history removal or portable export.
 * Call inside the same transaction as the purge/export. Receipts contain no
 * accounting data and are retained independently of dashboard history.
 */
export function backfillUsageEventReceiptsSync(db, cutoffIso = null, op = "<") {
  if (db.capabilities?.isPostgres && !db.get(QUOTA_WRITE_LOCK_SQL_PG)) {
    throw new Error("Usage storage is not initialized");
  }
  // Retained analytics may include events newer than restored accounting.
  // After a cutover, receipts already commit with every new event; importing
  // old history identities would mix snapshots and resurrect discarded receipts.
  if (db.get("SELECT value FROM kv WHERE scope = 'billing' AND key = 'cutoverVersion'")?.value === "1") return;
  const where = cutoffIso === null ? "" : ` AND timestamp ${op === ">=" ? ">=" : "<"} ?`;
  for (const row of db.all(`SELECT usageEventId FROM usageHistory
    WHERE usageEventId IS NOT NULL AND usageEventId <> ''${where}`, cutoffIso === null ? [] : [cutoffIso])) {
    claimUsageEventReceipt(db, row.usageEventId);
  }
}

// Only identified best-effort events on better-sqlite3 may be replayed. Its
// transaction wrapper rolls back on failure; the durable receipt also protects
// against duplicate accounting. Other adapters and strict callers retain their
// existing failure behavior. Delays yield instead of blocking the event loop.
async function commitUsageTransaction(db, entry, write) {
  const delays = [25, 100, 250];
  for (let attempt = 0; ; attempt++) {
    try {
      return db.transaction(write);
    } catch (error) {
      if (entry.strict || !entry.usageEventId || db.driver !== "better-sqlite3" ||
          error?.code !== "SQLITE_BUSY" || attempt === delays.length) throw error;
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
  }
}

/**
 * Commit one event to history, daily aggregates and key totals atomically.
 * Explicit cost is USD: known finite nonnegative values (including zero) are
 * never repriced. Unknown/estimated native costs may use an operator tariff. costStatus is known (authoritative), estimated,
 * or unknown. Missing cost uses provider token charges, then configured pricing.
 * Metadata retains modality, nativeUnits and cost provenance. Aggregates sum
 * known numeric charges only; unknownCostRequests preserves unpriced daily and
 * dimension counts. Zero aggregate spend does not imply free usage.
 * usageEventId identifies retries, not identical payloads. Its durable kv receipt
 * commits with accounting and survives history resets. strict propagates
 * validation and storage errors; successful duplicates return true.
 *
 * cachedTokensComplete records whether the cache-read count was reported at all:
 * it is read from the raw tokens before normalization and before the write-time
 * coalescing to 0, so an unknown cache read is never stored as a known zero. A
 * caller whose usage was already canonicalized passes `cacheReadKnown`.
 *
 * apiKeyId is the stable id of the key that was admitted for this event. It
 * is authoritative over the stored secret: only the id survives a later
 * secret change, so the request stays attached to the key's budgets. The
 * secret is still stored, and legacy rows without an id keep their existing
 * scoped association through it.
 */
export async function saveRequestUsage(entry) {
  entry = { ...entry };
  try {
    // MCP records terminal tool calls only; accepted-job settlement is unsupported.
    if (entry.provider === "mcp-gateway" && entry.status === "accepted") {
      throw new TypeError("MCP usage must be terminal");
    }
    const db = await getAdapter();

    if (entry.usageEventId != null && (!isString(entry.usageEventId) || !entry.usageEventId.trim())) {
      throw new TypeError("Usage event ID must be a nonempty string");
    }
    if (entry.apiKeyId != null && (!isString(entry.apiKeyId) || !entry.apiKeyId.trim())) {
      throw new TypeError("Usage API key ID must be a nonempty string");
    }
    if (entry.timestamp === undefined) entry.timestamp = new Date().toISOString();
    if (!isString(entry.timestamp) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(entry.timestamp) ||
        !Number.isFinite(Date.parse(entry.timestamp)) ||
        new Date(`${entry.timestamp.slice(0, 10)}T00:00:00.000Z`).toISOString().slice(0, 10) !== entry.timestamp.slice(0, 10)) {
      throw new TypeError("Usage timestamp must be a valid ISO timestamp");
    }
    entry.timestamp = new Date(entry.timestamp).toISOString();
    if (entry.tokens != null && (!isObject(entry.tokens) || Array.isArray(entry.tokens))) {
      throw new TypeError("Usage tokens must be an object");
    }
    // Cache-read completeness is read from the RAW usage, before
    // normalizeLedgerTokens() and usageTokenColumns() coalesce a missing count
    // to 0. A caller that already canonicalized its usage (and so cannot tell an
    // absent count from an explicit zero) passes `cacheReadKnown` explicitly;
    // anything but a boolean is ignored and the raw usage decides.
    const rawTokens = entry.tokens ?? {};
    const cachedTokensComplete = isBoolean(entry.cacheReadKnown) ?
      (entry.cacheReadKnown ? 1 : null) :
      usageCacheReadCompleteness(rawTokens);
    entry.tokens = normalizeLedgerTokens(entry.tokens ?? {});
    let priced;
    if (entry.cost !== undefined) {
      const costStatus = entry.costStatus ?? (entry.cost === null ? "unknown" : "known");
      if (!["known", "estimated", "unknown"].includes(costStatus) ||
          (costStatus === "unknown" ? entry.cost !== null :
            !isNumber(entry.cost) || !Number.isFinite(entry.cost) || entry.cost < 0)) {
        throw new TypeError("Usage cost must match known, estimated or unknown costStatus");
      }
      priced = { cost: entry.cost, split: null, costStatus, costSource: entry.costSource ?? (costStatus === "unknown" ? "unavailable" : "caller") };
    } else {
      if (entry.costStatus !== undefined || entry.costSource !== undefined) throw new TypeError("Usage cost provenance requires an explicit cost");
      priced = await calculateCost(entry.provider, entry.model, entry.tokens);
    }
    if (!isString(priced.costSource) || !priced.costSource.trim()) throw new TypeError("Usage costSource must be nonempty");
    if (entry.nativeUnits !== undefined && (entry.nativeUnits === null || !isObject(entry.nativeUnits) || Array.isArray(entry.nativeUnits) ||
        Object.values(entry.nativeUnits).some((value) => !isNumber(value) || !Number.isFinite(value) || value < 0))) {
      throw new TypeError("Usage nativeUnits must contain finite nonnegative numbers");
    }
    // A reported token-shaped USD receipt outranks a handler's provisional
    // native estimate (for example STT's builtin per-minute fallback).
    if (entry.modality && priced.costStatus !== "known") {
      const field = ["cost_usd", "cost_in_usd", "cost_in_usd_ticks"].find((name) => entry.tokens[name] != null);
      const receipt = field ? entry.tokens[field] : undefined;
      if (isNumber(receipt) && Number.isFinite(receipt) && receipt >= 0) {
        priced = await calculateCost(entry.provider, entry.model, entry.tokens);
      }
    }
    // Provider receipts are authoritative. An operator tariff can replace an
    // unavailable or estimated native valuation, never a known numeric charge.
    // Native tariffs never price chat, whose rows must not depend on them.
    if (entry.modality && entry.modality !== "chat" && priced.costStatus !== "known") {
      const { resolveNativePricing } = await import("../pricingRepo.js");
      const nativePrice = await resolveNativePricing(entry.provider, entry.model, entry.modality, entry.nativeUnits);
      // Both unknown: keep the caller's source, which says why (e.g. accepted-job).
      if (nativePrice && !(nativePrice.cost === null && priced.cost === null)) priced = nativePrice;
    }
    entry.cost = priced.cost;
    const accepted = entry.status === "accepted";
    if (accepted && (!entry.usageEventId || entry.cost !== null || entry.tokens.total_tokens > 0)) {
      throw new TypeError("Accepted usage needs an event id and no measured cost or tokens");
    }
    entry.requests = 1;
    entry.unknownCostRequests = entry.cost === null ? 1 : 0;
    entry.meta = { ...entry.meta, costStatus: priced.costStatus, costSource: priced.costSource };
    // Reserved ledger evidence must describe this valuation, not caller metadata.
    if (priced.pricing) entry.meta.pricing = priced.pricing;
    else delete entry.meta.pricing;
    if (entry.modality !== undefined) entry.meta.modality = entry.modality;
    if (entry.nativeUnits !== undefined) entry.meta.nativeUnits = entry.nativeUnits;
    const costSplit = priced.split || Object.fromEntries(USAGE_COST_FIELDS.map((field) => [field, null]));

    const tokens = entry.tokens || {};
    const promptTokens = tokens.prompt_tokens;
    const completionTokens = tokens.completion_tokens;
    // Stored on the usage row itself so throughput aggregates per model,
    // account and key without joining requestDetails. 0 means "not timed".
    for (const field of ["latencyMs", "ttftMs"]) {
      if (entry[field] != null && (!isNumber(entry[field]) || !Number.isFinite(entry[field]) || entry[field] < 0)) {
        throw new TypeError("Usage timing must contain finite nonnegative numbers");
      }
    }
    const latencyMs = Math.round(entry.latencyMs ?? 0);
    const ttftMs = Math.round(entry.ttftMs ?? 0);
    // The writer accepts one event, never caller-supplied aggregate samples.
    entry.latencySamples = latencyMs > 0 ? 1 : 0;
    entry.ttftSamples = ttftMs > 0 ? 1 : 0;
    entry.timedCompletionTokens = latencyMs > ttftMs ? completionTokens : 0;

    let inserted = false;
    let settled = false;
    // The key this event was charged to, resolved inside the transaction.
    let attributedApiKeyId = null;

    // Every request is a distinct event — never deduplicate on identical field
    // payloads, or parallel writes that share fields (same timestamp + provider +
    // model + connectionId + tokens) would silently clobber each other (write loss).
    // Only an explicit idempotency key (`usageEventId`) dedupes — that is a real
    // retry of the SAME logical event, not a coincidentally-identical new event.
    // All writes (receipt claim, history insert, daily upsert, lifetime counter) happen in ONE
    // transaction; better-sqlite3/node:sqlite are synchronous, so no JS yield
    // occurs mid-transaction and the writes remain atomic/serialized in-process.
    // Scope storage identity, not the caller's request ID used by live sessions.
    const usageEventId = entry.usageEventId && entry.billingEpoch != null ?
      JSON.stringify(["billing", entry.billingEpoch, entry.usageEventId]) : entry.usageEventId;
    await commitUsageTransaction(db, entry, () => {
      inserted = false;
      settled = false;
      attributedApiKeyId = null;
      // Reuse the quota writer lock: the schema row exists even when this day
      // and lifetime counter do not. PostgreSQL holds it until commit/rollback.
      // ponytail: global writer lock; use per-day locks if throughput demands it.
      assertBillingEpochSync(db, entry.billingEpoch);
      // Idempotency: only when the caller supplies a real event id.
      if (entry.usageEventId) {
        const claimed = claimUsageEventReceipt(db, usageEventId);
        const existing = db.get(`SELECT * FROM usageHistory WHERE usageEventId = ?`, [usageEventId]);
        if (existing) {
          // A terminal event with the job's identity settles its accepted row.
          if (existing.status === "accepted" && !accepted) {
            settleAcceptedRowSync(db, existing, entry, costSplit, cachedTokensComplete);
            attributedApiKeyId = apiKeyIdForSync(db, existing.apiKey, existing.apiKeyId);
            setUsageEventReceiptSync(db, usageEventId, "1");
            settled = true;
            return;
          }
          if (!existing.endpoint && entry.endpoint) {
            db.run(`UPDATE usageHistory SET endpoint = ? WHERE id = ?`, [entry.endpoint, existing.id]);
            // Endpoint enrichment moves a row between dimension groups.
            refreshLastSeenSync(db, existing);
            upsertLastSeen(db, { ...existing, endpoint: entry.endpoint });
          }
          return;
        }
        if (!claimed) {
          // History holding the accepted row was pruned or reset; lifetime totals were not.
          const receipt = !accepted && acceptedReceiptSync(db, usageEventId);
          if (receipt) {
            adjustApiKeyUsageSync(db, receipt.apiKeyId, { tokens: entry.tokens.total_tokens, cost: entry.cost ?? 0, unknownCostRequests: (entry.cost === null ? 1 : 0) - 1 });
            setUsageEventReceiptSync(db, usageEventId, "1");
            settled = true;
          }
          return;
        }
      }

      // The stable key id rides along with the row. It is the key's account,
      // not its credential, so the row stays attached to the key's budgets
      // even when the secret changes later.
      const apiKeyId = apiKeyIdForSync(db, entry.apiKey, entry.apiKeyId);
      attributedApiKeyId = apiKeyId;
      // The writer lock serializes admission of new labels across concurrent writes.
      // Existing labels continue to work at the cap; excess labels are discarded,
      // never the billable usage event. Only retained history counts toward the cap.
      const boundedLabel = (column, value) => {
        if (!apiKeyId || !validAttributionValue(value)) return null;
        const existing = db.get(`SELECT 1 AS found FROM usageHistory WHERE apiKeyId = ? AND ${column} = ? LIMIT 1`, [apiKeyId, value]);
        if (existing) return value;
        const count = db.get(`SELECT COUNT(DISTINCT ${column}) AS count FROM usageHistory WHERE apiKeyId = ?`, [apiKeyId]);
        return Number(count?.count || 0) < MAX_ATTRIBUTION_VALUES ? value : null;
      };
      const usageSessionId = boundedLabel("usageSessionId", entry.usageAttribution?.sessionId);
      const usageProjectId = boundedLabel("usageProjectId", entry.usageAttribution?.projectId);
      const historyColumns = [
        "timestamp", "provider", "model", "connectionId", "apiKey", "endpoint",
        "promptTokens", "completionTokens", "cost", "status", "tokens", "meta",
        "usageEventId", "comboId", "comboName", "usageSessionId", "usageProjectId",
        "cachedTokens", "cachedTokensComplete", "reasoningTokens", "cacheCreationTokens",
        "latencyMs", "ttftMs", ...USAGE_COST_FIELDS,
      ];
      const tokenColumns = usageTokenColumns(tokens);
      const historyValues = [
        entry.timestamp, entry.provider || null, entry.model || null,
        entry.connectionId || null, apiKeyId && entry.provider !== "mcp-gateway" ? null : (usageKeyIdentity(null, entry.apiKey, entry.provider) || null), entry.endpoint || null,
        promptTokens, completionTokens, entry.cost, entry.status || "ok",
        stringifyJson(tokens), stringifyJson(entry.meta), usageEventId || null,
        entry.comboId || null, entry.comboName || null, usageSessionId, usageProjectId,
        tokenColumns.cachedTokens, cachedTokensComplete, tokenColumns.reasoningTokens, tokenColumns.cacheCreationTokens,
        latencyMs, ttftMs, ...USAGE_COST_FIELDS.map((field) => costSplit[field]),
      ];
      // A database that predates the stable id keeps its old shape; its rows
      // stay attributed through the secret association alone.
      if (hasStableApiKeyIdColumn(db)) {
        historyColumns.splice(5, 0, "apiKeyId");
        historyValues.splice(5, 0, apiKeyId);
      }
      const insert = db.run(
        `INSERT OR IGNORE INTO usageHistory(${historyColumns.join(", ")}) VALUES(${historyColumns.map(() => "?").join(", ")})`,
        historyValues
      );
      if ((insert?.changes ?? 0) === 0) return;
      upsertLastSeen(db, entry, apiKeyId);

      const dateKey = toLocalDateKey(entry.timestamp);
      const day = {};
      aggregateEntryToDay(day, { ...entry, apiKeyId, latencyMs, ttftMs, ...costSplit });
      incrementUsageDailyRollup(db, dateKey, day);

      // Atomic counter increment in same transaction
      db.run(`INSERT INTO _meta(key, value) VALUES('totalRequestsLifetime', '1')
        ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(_meta.value AS BIGINT) + 1 AS TEXT)`);
      // Failed MCP calls remain attributed in history/daily stats, but do not
      // consume key policy totals. Other providers' errors still count.
      if (apiKeyId && !(entry.provider === "mcp-gateway" && entry.status === "error")) {
        incrementApiKeyUsageSync(db, apiKeyId, {
          tokens: tokens.total_tokens,
          cost: entry.cost
        });
      }
      if (accepted) setUsageEventReceiptSync(db, usageEventId, stringifyJson({ state: "accepted", apiKeyId }));
      inserted = true;
    });

    if (settled) {
      // Keep the accepted item's place and time, as the history row does.
      recentRing.items = recentRing.items.map((item) => item.storedEventId === usageEventId && item.status === "accepted" ?
        { ...item, cost: entry.cost, status: entry.status || "ok", tokens: entry.tokens, meta: entry.meta, completedAt: entry.timestamp } : item);
      scheduleStatsEvent("update", 250);
      if (entry.apiKey) statsEmitter.emit("apiKeyUsage", entry.apiKey, entry.provider === "mcp-gateway" && entry.status === "error" ? 0 : (Number(promptTokens) || 0) + (Number(completionTokens) || 0), attributedApiKeyId);
    }

    if (inserted) {
      pushToRing({ ...entry, apiKey: usageKeyIdentity(attributedApiKeyId, entry.apiKey, entry.provider), storedEventId: usageEventId });
      // Non-success usage remains billable history but must not overwrite the
      // request lifecycle's error/cancellation state with a completed session.
      if (!entry.status || entry.status === "ok") {
        finishActiveSession({ requestId: entry.usageEventId, promptTokens, completionTokens, status: "done" });
      }
      scheduleStatsEvent("update", 250);
      // Not debounced: per-key limit caches must see new usage immediately,
      // and the tokens-per-minute window is fed from this event.
      if (entry.apiKey) statsEmitter.emit("apiKeyUsage", entry.apiKey, entry.provider === "mcp-gateway" && entry.status === "error" ? 0 : (Number(promptTokens) || 0) + (Number(completionTokens) || 0), attributedApiKeyId);
    }
    return true;
  } catch (e) {
    console.error("Failed to save usage stats:", e);
    const msg = String(e && e.message || "");
    if (entry.strict || /syntax error|does not exist|collation/i.test(msg)) throw e;
    return false;
  }
}

/**
 * Remove an accepted job's row when the provider reported the job failed, so it
 * consumes no successful-use allowance. Idempotent; a settled or missing event is
 * left alone. The receipt stays claimed, so a later replay cannot add the event.
 * billingEpoch is the job's creation epoch.
 */
export async function retractAcceptedUsage({ usageEventId, billingEpoch }) {
  if (!isString(usageEventId) || !usageEventId.trim()) throw new TypeError("Usage event ID must be a nonempty string");
  const db = await getAdapter();
  const storageId = billingEpoch != null ? JSON.stringify(["billing", billingEpoch, usageEventId]) : usageEventId;
  let changed = false;
  db.transaction(() => {
    assertBillingEpochSync(db, billingEpoch);
    const receipt = acceptedReceiptSync(db, storageId);
    if (!receipt) return;
    const row = db.get(`SELECT * FROM usageHistory WHERE usageEventId = ? AND status = 'accepted'`, [storageId]);
    if (row) {
      db.run(`DELETE FROM usageHistory WHERE id = ?`, [row.id]);
      addDayDeltaSync(db, row, { tokens: {}, cost: 0, requests: -1, unknownCostRequests: -1 }, getOrCreateUsageIdentitySalt(db));
      refreshLastSeenSync(db, row);
      db.run(`UPDATE _meta SET value = CAST(CAST(value AS BIGINT) - 1 AS TEXT) WHERE key = 'totalRequestsLifetime'`);
    }
    adjustApiKeyUsageSync(db, receipt.apiKeyId, { requests: -1, unknownCostRequests: -1 });
    setUsageEventReceiptSync(db, storageId, "1");
    changed = true;
  });
  if (changed) {
    recentRing.items = recentRing.items.filter((item) => !(item.storedEventId === storageId && item.status === "accepted"));
    scheduleStatsEvent("update", 250);
  }
}

// Usage totals for one API key: today, optionally this week, and this month
// (used by per-key limits). One scan from the earliest window start covers all.
// COALESCE preserves historical NULL provider/status rows; only explicit MCP errors are exempt.
//
// The window belongs to the key, not to its secret. Rows carrying the stable
// key id are counted directly; legacy rows without one keep their existing
// scoped association through the stored secret. The two branches are disjoint,
// so a row is never counted twice, and a later secret change cannot empty a
// key's window.
export async function getApiKeyWindowUsageTotals(apiKey, dayStartIso, monthStartIso, apiKeyId = null, weekStartIso = null) {
  const empty = () => ({ inputTokens: 0, outputTokens: 0, requests: 0, cost: 0, unknownCostRequests: 0 });
  const withWeek = Boolean(weekStartIso);
  if (!apiKey && !apiKeyId) {
    const none = { day: empty() };
    if (withWeek) none.week = empty();
    none.month = empty();
    return none;
  }
  const db = await getAdapter();
  const resolvedId = apiKeyId || apiKeyIdForSync(db, apiKey);
  const scope = apiKeyUsageScope(db, { apiKeyId: resolvedId, apiKey });
  // One pass over the widest window; each period is a conditional sum. The
  // weekly window is optional so callers that never ask for it keep the
  // original { day, month } shape.
  const windows = [["day", dayStartIso], ...(withWeek ? [["week", weekStartIso]] : []), ["month", monthStartIso]];
  const columns = [];
  const columnParams = [];
  for (const [name, start] of windows) {
    const cap = name[0].toUpperCase() + name.slice(1);
    columns.push(
      `COALESCE(SUM(CASE WHEN timestamp >= ? THEN promptTokens ELSE 0 END), 0) AS in${cap}`,
      `COALESCE(SUM(CASE WHEN timestamp >= ? THEN completionTokens ELSE 0 END), 0) AS out${cap}`,
      `COALESCE(SUM(CASE WHEN timestamp >= ? THEN 1 ELSE 0 END), 0) AS req${cap}`,
      `COALESCE(SUM(CASE WHEN timestamp >= ? THEN cost ELSE 0 END), 0) AS cost${cap}`,
      `COALESCE(SUM(CASE WHEN timestamp >= ? AND cost IS NULL THEN 1 ELSE 0 END), 0) AS unk${cap}`
    );
    columnParams.push(start, start, start, start, start);
  }
  const earliest = windows.map(([, start]) => start).sort()[0];
  const row = db.get(
    `SELECT ${columns.join(",\n       ")}
     FROM usageHistory WHERE ${scope.clause} AND timestamp >= ?
       AND ${COUNTED_USAGE_SQL}`,
    [...columnParams, ...scope.params, earliest]
  );
  const n = (v) => Number(v) || 0;
  const read = (cap) => ({
    inputTokens: n(row?.[`in${cap}`]),
    outputTokens: n(row?.[`out${cap}`]),
    requests: n(row?.[`req${cap}`]),
    cost: n(row?.[`cost${cap}`]),
    unknownCostRequests: n(row?.[`unk${cap}`]),
  });
  const totals = { day: read("Day") };
  if (withWeek) totals.week = read("Week");
  totals.month = read("Month");
  return totals;
}
