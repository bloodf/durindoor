/**
 * Provider connection inventory: reads, create/dedup, patch, reorder, auto-ping
 * opt-in and cleanup.
 *
 * Concern boundary: the CRUD surface over `providerConnections`. Health
 * lifecycle rules come from `health.js`; persistence primitives and the
 * encrypted codec come from `storage.js`. Deletion and its scoped-key guard
 * live in `deletion.js`.
 *
 * Invariants:
 * - Every transaction callback is synchronous; `applyProviderConnectionPatchInTx`
 *   stays a synchronous `InTx` export so callers can compose it.
 * - Credential patches take the writer lock before reading, then enforce in
 *   order: abort/supersede, revision (`expectedUpdatedAt`), refresh context,
 *   durable reauth refusal, Codex identity/workspace immutability, provider
 *   identity immutability.
 * - Antigravity rotation: a changed refresh token (or an explicit request)
 *   advances the lease generation inside the same transaction, unless the
 *   caller is the lease commit itself.
 * - Account dedup (Codex account id, Claude org, workspace, username, iFlow
 *   BXAuth, RenderHour subject, Microsoft 365 chathub path) is unchanged.
 */
import { v4 as uuidv4 } from "uuid";
import { getAdapter } from "../../driver.js";
import { extractCookieValue } from "../../../../shared/utils/cookieValue.js";
import { hasConflictingCodexAccountIds, resolveCodexAccountId } from "open-sse/shared/codexAccountId.js";
import { providerRefreshContextMatches } from "@/shared/utils/providerCredentialContext";
import { selectRenderHourConnection } from "../../../oauth/services/renderhour.js";
import {
  advanceAntigravityGeneration,
  seedAntigravityLease,
} from "../../../antigravity/leaseSql.js";
import { isBoolean, isFunction, isObject, isString } from "../../../../shared/utils/typeChecks.js";
import { codexRotationMismatch } from "open-sse/services/usage/codexCredentialBinding.js";
import {
  AUTO_PING_SETTINGS_KEYS,
  acquireConnectionWriteLock,
  reorderInTx,
  rowToConn,
  updateAutoPingEntryInTx,
  upsert
} from "./storage.js";
import {
  isDurableReauthPinned,
  mergeCodexReauthorization,
  mergeProviderConnectionWithHealthReset
} from "./health.js";

const OPTIONAL_FIELDS = [
"displayName", "email", "globalPriority", "defaultModel",
"accessToken", "refreshToken", "expiresAt", "tokenType",
"scope", "projectId", "apiKey", "managementApiKey", "testStatus", "firecrawlHeaders",
"lastTested", "lastError", "lastErrorAt", "rateLimitedUntil", "expiresIn", "errorCode",
"consecutiveUseCount", "idToken", "lastRefreshAt", "sessionToken"];

/**
 * Derive a human-readable connection name from provider identity data.
 *
 * For GitHub (Copilot) OAuth, prefer the stable account identity over a generic
 * "Account N" fallback so multiple accounts on the same machine stay
 * distinguishable: login → email → top-level email → display name → fallback.
 * Other providers keep the caller-supplied fallback unchanged.
 *
 * @param {object} data - Incoming connection payload (provider, email, providerSpecificData).
 * @param {string} fallbackName - Caller-provided default (e.g. `Account ${n}`).
 * @returns {string} Resolved connection name.
 */
function deriveConnectionName(data, fallbackName) {
  if (data.provider === "github") {
    return data.providerSpecificData?.githubLogin ||
    data.providerSpecificData?.githubEmail ||
    data.email ||
    data.providerSpecificData?.githubName ||
    fallbackName;
  }
  return fallbackName;
}

export async function getProviderConnections(filter = {}) {
  const db = await getAdapter();
  const where = [];
  const params = [];
  if (filter.provider) {where.push("provider = ?");params.push(filter.provider);}
  if (filter.isActive !== undefined) {where.push("isActive = ?");params.push(filter.isActive ? 1 : 0);}
  const sql = `SELECT * FROM providerConnections${where.length ? ` WHERE ${where.join(" AND ")}` : ""}`;
  const rows = db.all(sql, params);
  const list = rows.map(rowToConn);
  list.sort((a, b) => (a.priority || 999) - (b.priority || 999));
  return list;
}

export async function getProviderConnectionById(id) {
  const db = await getAdapter();
  const row = db.get(`SELECT * FROM providerConnections WHERE id = ?`, [id]);
  return rowToConn(row);
}

/**
 * iFlow cookie reimports reuse the row for the same normalized BXAuth session,
 * not its display name or refreshed API key. Distinct sessions stay separate.
 */
export async function createProviderConnection(data, { shouldCommit, requireNewName, createOnly = false, requireNewCookieName = false } = {}) {
  const db = await getAdapter();
  // OAuth flows can be cancelled while an upstream exchange is in flight.
  // Check after the async adapter lookup and immediately before the synchronous
  // transaction so a superseded flow cannot persist a late credential.
  if (isFunction(shouldCommit) && !shouldCommit()) {
    throw new Error("OAuth flow was cancelled or superseded before commit");
  }
  const now = new Date().toISOString();
  let result;

  db.transaction(() => {
    if (requireNewCookieName && data.authType === "cookie" && data.name) {
      // Serialize the read and insert across database connections as well as
      // within this process, using the shared provider-connection write lock.
      acquireConnectionWriteLock(db, "Cookie connection creation requires an initialized schema");
    }
    const all = db.all(`SELECT * FROM providerConnections WHERE provider = ?`, [data.provider]).map(rowToConn);

    // Cookie imports create a new named target; check within the same transaction
    // as the insert so concurrent pairings cannot create duplicate targets.
    if (requireNewCookieName && data.authType === "cookie" && data.name &&
        all.some((c) => c.authType === "cookie" && c.name === data.name)) {
      const error = new Error("A cookie connection with this name already exists for this provider");
      error.code = "PROVIDER_CONNECTION_ALREADY_EXISTS";
      throw error;
    }

    let existing = null;
    // Microsoft 365 sign-ins are the same account only for the same tenant/object identity: two
    // tenants can share an email, and a sign-in without an email claim must still merge.
    if (data.authType === "oauth" && data.provider === "copilot-m365-web" && data.providerSpecificData?.chathubPath) {
      existing = all.find((c) => c.authType === "oauth" &&
      c.providerSpecificData?.chathubPath === data.providerSpecificData.chathubPath) || null;
    }
    // RenderHour plan sign-ins match on the account id (userinfo `sub`); email
    // decides only when an id is missing, and two different ids never match.
    if (data.authType === "oauth" && data.provider === "renderhour") {
      existing = selectRenderHourConnection(all, data);
    }
    if (!existing && data.authType === "oauth" && data.email && data.provider !== "copilot-m365-web" && data.provider !== "renderhour") {
      const incomingUsername = data.providerSpecificData?.username;
      const incomingWs = data.providerSpecificData?.chatgptAccountId;
      existing = all.find((c) => {
        if (c.authType !== "oauth" || c.email !== data.email) return false;
        // Codex/OpenAI can issue multiple OAuth grants for the same email.
        // Refresh tokens are rotated single-use; collapsing a new login onto an
        // existing bare-email row overwrites the first account's token pair and
        // makes it look "invalid" after adding a second account. Only update an
        // existing Codex row when both rows expose the same resolved account ID.
        if (data.provider === "codex") {
          if (hasConflictingCodexAccountIds(data.providerSpecificData) ||
          hasConflictingCodexAccountIds(c.providerSpecificData)) return false;
          const incomingId = resolveCodexAccountId(data.providerSpecificData);
          const existingId = resolveCodexAccountId(c.providerSpecificData);
          return !!incomingId && !!existingId && incomingId === existingId;
        }

        // Claude personal and Team accounts can share the same email (a user
        // can be a member of a Team org under the same login). Only collapse
        // them when both sides resolve to the same organization; missing
        // org uuid on either side falls through to the bare-email match below.
        if (data.provider === "claude") {
          const incomingOrgUuid = data.providerSpecificData?.claudeOrgUuid;
          const existingOrgUuid = c.providerSpecificData?.claudeOrgUuid;
          if (incomingOrgUuid && existingOrgUuid) return incomingOrgUuid === existingOrgUuid;
        }

        // Workspace providers use workspace ID when both sides have it
        const existingWs = c.providerSpecificData?.chatgptAccountId;
        if (incomingWs && existingWs) return incomingWs === existingWs;
        if (incomingWs && !existingWs) return false;
        if (!incomingWs && existingWs) return false;
        // Non-workspace providers: match on (email + username) so cross-IdP
        // accounts don't overwrite each other. Require username on both sides
        // — if only one side has it, treat as a distinct identity rather than
        // collapsing onto the bare-email fallback (which would re-introduce
        // the cross-IdP overwrite).
        const existingUsername = c.providerSpecificData?.username;
        if (incomingUsername && existingUsername) {
          return incomingUsername === existingUsername;
        }
        if (incomingUsername || existingUsername) return false;
        return true;
      });
    }
    if (!existing && data.provider === "iflow" && data.authType === "cookie") {
      const session = extractCookieValue(data.providerSpecificData?.cookie, "BXAuth");
      if (session) {
        existing = all.find((c) => c.authType === "cookie" &&
          extractCookieValue(c.providerSpecificData?.cookie, "BXAuth") === session);
      }
    }
    const isKeyLikeAuth = data.authType === "apikey" || data.authType === "auth_token";
    if (!existing && data.provider === "cursor" && data.providerSpecificData?.userId) {
      existing = all.find(
        (c) => c.providerSpecificData?.userId === data.providerSpecificData.userId
      );
    } else if (isKeyLikeAuth && data.name) {
      existing = all.find((c) => c.authType === data.authType && c.name === data.name);
    }
    // access_token: never dedup — user manages duplicates manually

    // Bulk add must never overwrite an existing key. When the caller flags a
    // create-only insert (requireNewName), a name collision is a hard error
    // instead of the default upsert — the UI planner assigns collision-free
    // names, and this guard catches any stale/concurrent state that slips past
    // it. Thrown inside the transaction so nothing is persisted.
    if (existing && requireNewName && isKeyLikeAuth) {
      const label = data.authType === "auth_token" ? "An auth token" : "An API key";
      const err = new Error(`${label} named "${data.name}" already exists for this provider`);
      err.code = "PROVIDER_CONNECTION_NAME_CONFLICT";
      throw err;
    }

    if (existing) {
      // #6499 — create-only (dashboard "add API key"): a duplicate (provider,
      // apikey|auth_token, name) must error, never silently upsert/overwrite. The explicit
      // update path is updateProviderConnection (PUT /api/providers/[id]).
      if (createOnly && isKeyLikeAuth) {
        const error = new Error(`A connection named "${data.name}" already exists for this provider`);
        error.code = "PROVIDER_CONNECTION_ALREADY_EXISTS";
        throw error;
      }
      const merged = data.provider === "codex" && data.authType === "oauth" && data.accessToken ?
      mergeCodexReauthorization(existing, data, now) :
      { ...mergeProviderConnectionWithHealthReset(existing, data, { replacesCredential: true }), updatedAt: now };
      upsert(db, merged);
      if ((merged.provider === "antigravity" || merged.provider === "agy") && isString(data.refreshToken) && data.refreshToken && data.refreshToken !== existing.refreshToken) {
        advanceAntigravityGeneration(db, merged.id, data.refreshToken, data.providerSpecificData?.antigravitySubject || null);
      }
      result = merged;
      return;
    }

    let connectionName = data.name || null;
    if (!connectionName && (data.authType === "oauth" || data.authType === "access_token")) {
      connectionName = deriveConnectionName(data, data.email || `Account ${all.length + 1}`);
    }
    let connectionPriority = data.priority;
    if (!connectionPriority) {
      connectionPriority = all.reduce((m, c) => Math.max(m, c.priority || 0), 0) + 1;
    }

    const conn = {
      id: uuidv4(),
      provider: data.provider,
      authType: data.authType || "oauth",
      name: connectionName,
      priority: connectionPriority,
      isActive: data.isActive !== undefined ? data.isActive : true,
      createdAt: now,
      updatedAt: now
    };
    for (const f of OPTIONAL_FIELDS) {
      if (data[f] !== undefined && data[f] !== null) conn[f] = data[f];
    }
    if (data.providerSpecificData && Object.keys(data.providerSpecificData).length > 0) {
      conn.providerSpecificData = data.providerSpecificData;
    }
    if (data.email !== undefined) conn.email = data.email;

    upsert(db, conn);
    if (conn.provider === "antigravity" || conn.provider === "agy") {
      seedAntigravityLease(db, conn.id, conn.refreshToken, conn.providerSpecificData?.antigravitySubject || null);
    }
    reorderInTx(db, data.provider);
    result = conn;
  });

  return result;
}

// Critical: OAuth refresh token race — atomic merge inside transaction
export function applyProviderConnectionPatchInTx(db, id, data, {
  expectedUpdatedAt = null,
  expectedRefreshContext = null,
  returnCommitResult = false,
  signal = null,
  shouldCommit = null,
  shouldCommitConnection = null,
  // Compatibility fallback writer (#1324/#1311): re-read under the write lock
  // and refuse demoting a concurrent durable reauth marker.
  refuseIfReauth = false,
  // The patch carries a new sign-in or import, not a refresh of the stored one.
  replacesCredential = false,
  // The patch carries rotated tokens from a refresh grant. Implied by
  // expectedRefreshContext.
  refreshRotation = false,
  antigravityLeaseCommit = false,
  advanceAntigravityGeneration: shouldAdvanceAntigravityGeneration = false
} = {}) {
  let result;
  db.transaction(() => {
    if (signal?.aborted) throw new DOMException("Provider connection update aborted", "AbortError");
    if (isFunction(shouldCommit) && !shouldCommit()) {
      const error = new Error("Provider connection update superseded");
      error.code = "PROVIDER_CONNECTION_UPDATE_SUPERSEDED";
      throw error;
    }
    // Acquire SQLite's writer lock before reading the compare-and-swap state.
    // In WAL mode a deferred read snapshot cannot otherwise be upgraded after
    // another process commits a competing token rotation.
    acquireConnectionWriteLock(db, "Provider credential update requires an initialized schema");
    const row = db.get(`SELECT * FROM providerConnections WHERE id = ?`, [id]);
    if (!row) {result = null;return;}
    const existing = rowToConn(row);
    if (signal?.aborted) throw new DOMException("Provider connection update aborted", "AbortError");
    if (isFunction(shouldCommitConnection) && !shouldCommitConnection(existing)) {
      result = returnCommitResult ? { applied: false, connection: existing } : existing;
      return;
    }
    if (expectedUpdatedAt && existing.updatedAt !== expectedUpdatedAt) {
      const error = new Error("Provider connection changed during credential refresh");
      error.code = "PROVIDER_CONNECTION_REVISION_CONFLICT";
      throw error;
    }
    if (!providerRefreshContextMatches(existing, expectedRefreshContext)) {
      result = returnCommitResult ? { applied: false, connection: existing } : existing;
      return;
    }
    if (refuseIfReauth && isDurableReauthPinned(existing)) {
      result = returnCommitResult ? { applied: false, connection: existing } : existing;
      return;
    }
    // A refresh must never move a Codex connection to another ChatGPT identity.
    const identityMismatch = !replacesCredential && (refreshRotation || expectedRefreshContext) &&
      codexRotationMismatch(existing, data);
    if (identityMismatch) {
      console.warn(`[TOKEN_REFRESH] Rejected Codex OAuth identity change during token rotation: ${identityMismatch}`);
      result = returnCommitResult ? { applied: false, connection: existing } : existing;
      return;
    }
    if (Object.hasOwn(data, "provider") && data.provider !== existing.provider) {
      const error = new Error("A provider connection cannot change provider identity in place");
      error.code = "PROVIDER_IDENTITY_IMMUTABLE";
      throw error;
    }
    const merged = { ...mergeProviderConnectionWithHealthReset(existing, data, { replacesCredential }), updatedAt: new Date().toISOString() };
    const selectedWorkspace = existing.provider === "codex" && existing.providerSpecificData?.codexSelectedWorkspaceId;
    if (selectedWorkspace && (
      merged.providerSpecificData?.codexSelectedWorkspaceId !== selectedWorkspace ||
      hasConflictingCodexAccountIds(merged.providerSpecificData) ||
      resolveCodexAccountId(merged.providerSpecificData, merged.idToken) !== selectedWorkspace ||
      (data.idToken && resolveCodexAccountId({}, data.idToken) !== selectedWorkspace)
    )) {
      const error = new Error("Codex connection workspace cannot be changed");
      error.code = "PROVIDER_IDENTITY_IMMUTABLE";
      throw error;
    }
    upsert(db, merged);
    if (!antigravityLeaseCommit && (existing.provider === "antigravity" || existing.provider === "agy")) {
      const nextRefresh = isString(data.refreshToken) && data.refreshToken ? data.refreshToken : null;
      const subject = data.providerSpecificData?.antigravitySubject || existing.providerSpecificData?.antigravitySubject || null;
      if (shouldAdvanceAntigravityGeneration || (nextRefresh && nextRefresh !== existing.refreshToken)) {
        advanceAntigravityGeneration(db, id, nextRefresh || existing.refreshToken, subject);
      }
    }
    if (data.isActive === false) updateAutoPingEntryInTx(db, existing.provider, id, false, null);
    if (data.priority !== undefined) reorderInTx(db, existing.provider);
    result = returnCommitResult ? { applied: true, connection: merged } : merged;
  });
  return result;
}

export async function updateProviderConnection(id, data, options = {}) {
  const db = await getAdapter();
  return applyProviderConnectionPatchInTx(db, id, data, options);
}

export async function setProviderConnectionAutoPing(id, enabled, schedule = undefined) {
  if (!isBoolean(enabled) && !(enabled === undefined && schedule !== undefined)) {
    throw new TypeError("enabled must be a boolean");
  }
  if (schedule !== undefined && schedule !== null && (!isObject(schedule) || schedule.enabled !== true)) {
    throw new TypeError("schedule must be an enabled schedule object or null");
  }
  const db = await getAdapter();
  let result = null;
  db.transaction(() => {
    const row = db.get(
      `SELECT id, provider, authType, isActive FROM providerConnections WHERE id = ?`,
      [id]
    );
    if (!row) return;
    const settingsKey = AUTO_PING_SETTINGS_KEYS[row.provider];
    const activating = enabled === true || Boolean(schedule);
    if (!settingsKey || row.authType !== "oauth" || activating && row.isActive !== 1) {
      const error = new Error("Auto-ping is available only for active Claude or Codex OAuth connections");
      error.code = "AUTO_PING_INELIGIBLE";
      throw error;
    }
    const updated = updateAutoPingEntryInTx(db, row.provider, id, enabled, schedule);
    result = {
      connectionId: id,
      provider: row.provider,
      enabled: updated.config.connections[id] === true,
      schedule: updated.config.schedules[id] || null,
      settingsKey,
      config: updated.config
    };
  });
  return result;
}

export async function reorderProviderConnections(providerId) {
  const db = await getAdapter();
  db.transaction(() => reorderInTx(db, providerId));
}

/**
 * Atomically set the full priority order of a provider's connections.
 * `orderedIds` MUST be exactly the provider's connection ids (no dups, none
 * missing) — anything else throws inside the transaction and nothing persists.
 */
export async function reorderProviderConnectionsByIds(providerId, orderedIds) {
  const db = await getAdapter();
  db.transaction(() => {
    const rows = db.all(`SELECT id FROM providerConnections WHERE provider = ?`, [providerId]);
    const existing = new Set(rows.map((r) => r.id));
    const requested = new Set(orderedIds);
    if (requested.size !== orderedIds.length) throw new Error("duplicate connection ids");
    if (requested.size !== existing.size || [...requested].some((id) => !existing.has(id))) {
      throw new Error("orderedIds must match the provider's connection set exactly");
    }
    orderedIds.forEach((id, i) => {
      db.run(`UPDATE providerConnections SET priority = ? WHERE id = ?`, [i + 1, id]);
    });
  });
}

export async function cleanupProviderConnections() {
  const db = await getAdapter();
  const fieldsToCheck = [
  "displayName", "email", "globalPriority", "defaultModel",
  "accessToken", "refreshToken", "expiresAt", "tokenType",
  "scope", "projectId", "apiKey", "managementApiKey", "testStatus",
  "lastTested", "lastError", "lastErrorAt", "rateLimitedUntil", "expiresIn",
  "consecutiveUseCount"];

  let cleaned = 0;
  db.transaction(() => {
    const rows = db.all(`SELECT * FROM providerConnections`);
    for (const row of rows) {
      const conn = rowToConn(row);
      let dirty = false;
      for (const f of fieldsToCheck) {
        if (conn[f] === null || conn[f] === undefined) {
          if (f in conn) {delete conn[f];cleaned++;dirty = true;}
        }
      }
      if (conn.providerSpecificData && Object.keys(conn.providerSpecificData).length === 0) {
        delete conn.providerSpecificData;
        cleaned++;
        dirty = true;
      }
      if (dirty) upsert(db, conn);
    }
  });
  return cleaned;
}
