/**
 * Whole-database backup export (`exportDb`) and restore (`importDb`).
 *
 * Invariants (contract tested by db-api-key-backup-roundtrip and
 * db-quota-backup-roundtrip):
 * - `importDb` validates the complete payload (see ./backupValidation.js)
 *   before opening its transaction; validation failure performs no write.
 * - Restore runs in ONE synchronous `db.transaction` callback (never async),
 *   so any throw rolls back every delete/insert. Active quota reservations
 *   are rechecked inside that writer fence and refuse the restore.
 * - Scrubbed exports (default) drop connection secrets, API-key/gateway key
 *   bearer values, MCP env/headers/oauth, proxy relay secrets and scrubbed
 *   settings keys. `includeSecrets` exports decrypt to plaintext so another
 *   DATA_DIR can re-encrypt on import; API-key secret bytes round-trip verbatim.
 * - Imported credentials are re-encrypted; encrypted blobs are rejected.
 * - Each restore rotates the billing epoch atomically with totals/receipts and
 *   keeps live MFA/password settings.
 * - Antigravity rotation rows never travel; rows for missing connections are
 *   dropped inside the transaction.
 */
import { randomUUID } from "node:crypto";
import { getAdapter } from "../driver.js";
import { stringifyJson, parseJson } from "../helpers/jsonCol.js";
import { normalizeApiKeyPolicy } from "../helpers/apiKeyPolicy.js";
import { canonicalizeApiKeyExpiresAt } from "@/shared/utils/apiKeyExpiry";
import { canonicalizeQuotaNow } from "@/shared/utils/quotaSnapshot";
import { readQuotaPortableStateSync, writeQuotaPortableStateSync } from "../repos/quotaSnapshotsRepo.js";
import { assertNoActiveQuotaReservationsSync } from "../repos/quotaReservationsRepo.js";
import { SENSITIVE_CONNECTION_FIELDS } from "../repos/connectionsRepo.js";
import { isEncryptedBlob } from "../../crypto/columnCrypto.js";
import { encryptConnectionSecret, decryptConnectionSecret } from "../helpers/connectionSecrets.js";
import { EXPORT_SCRUBBED_SETTING_KEYS } from "../../settings/settingsSchema.js";
import { encryptProxyPoolSecrets, decryptProxyPoolSecrets } from "../repos/proxyPoolsRepo.js";
import { isBoolean, isObject, isString } from "../../../shared/utils/typeChecks.js";
import {
  decryptProviderSpecificData,
  encryptProviderSpecificData,
  scrubProxyPoolForExport,
  scrubProviderSpecificDataForExport,
  scrubCredentialedUrl,
  scrubSettingsSecretsForExport } from
"../helpers/providerSpecificDataSecrets.js";
import { normalizeComboMembers, normalizeComboCustomPrompt } from "../repos/combosRepo.js";
import { backfillUsageEventReceiptsSync, getBillingEpochSync } from "../repos/usageRepo.js";
import { dropAntigravityRowsForMissingConnections, noteImportedAntigravityToken } from "../../antigravity/leaseSql.js";
import { assertValidProviderNode, normalizeNodeBaseUrl } from "../../providerNodes/validateNode.js";
import { encryptNodeHeaderValues, decryptNodeHeaderValues, scrubNodeHeaderValues } from "../helpers/providerNodeHeaderSecrets.js";
import { assertUniqueNonEmpty, rejectAntigravityRotationPayload } from "./shared.js";
import {
  validateApiKeyImport,
  validateApiKeyProviderConnectionImport,
  validateConnectionGroupImport,
  validateQuotaImport } from
"./backupValidation.js";

/** Settings keys dropped from scrubbed portable exports (issues #2208, #2440). */
const SCRUBBED_SETTING_SECRET_KEYS = EXPORT_SCRUBBED_SETTING_KEYS;

/** Auth settings importDb must keep from the live install (issue #2297). */
const IMPORT_PRESERVED_AUTH_KEYS = Object.freeze([
  "mfaEnabled",
  "mfaSecret",
  "mfaBackupCodes",
  "password",
  "passwordSessionEpoch",
]);

// Export/import full DB
export async function exportDb({ now = Date.now(), includeSecrets = false } = {}) {
  const db = await getAdapter();
  const quotaNow = canonicalizeQuotaNow(now).timestamp;
  return db.transaction(() => {
    backfillUsageEventReceiptsSync(db);
    const settingsRow = db.get(`SELECT data FROM settings WHERE id = 1`);
    const out = {
      settings: settingsRow ? parseJson(settingsRow.data, {}) : {},
      providerConnections: db.all(`SELECT * FROM providerConnections`).map((r) => {
        const conn = { ...parseJson(r.data, {}), id: r.id, provider: r.provider, authType: r.authType, name: r.name, email: r.email, priority: r.priority, isActive: r.isActive === 1, createdAt: r.createdAt, updatedAt: r.updatedAt };
        if (!includeSecrets) {
          // SEC-B-02: scrub plaintext credentials from portable backups unless
          // explicitly opted-in. Encrypted blobs pass through but are still
          // scrubbed here — backups must never contain either form by default.
          for (const field of SENSITIVE_CONNECTION_FIELDS) delete conn[field];
          // Nested PSD secrets (cookie/clientSecret/mimoPassToken/…) use an
          // allowlist matching sanitizeProviderConnectionForClient.
          if (conn.providerSpecificData) {
            conn.providerSpecificData = scrubProviderSpecificDataForExport(conn.providerSpecificData);
          }
        } else {
          // Opt-in mode: decrypt to plaintext so a backup can be re-imported
          // into a different DATA_DIR (which has a different master key).
          for (const field of SENSITIVE_CONNECTION_FIELDS) {
            const value = conn[field];
            if (isEncryptedBlob(value)) conn[field] = decryptConnectionSecret(value, r.id, field);
          }
          if (conn.providerSpecificData) {
            conn.providerSpecificData = decryptProviderSpecificData(conn.providerSpecificData, r.id);
          }
        }
        return conn;
      }),
      providerNodes: db.all(`SELECT * FROM providerNodes`).map((r) => {
        const node = { ...parseJson(r.data, {}), id: r.id, type: r.type, name: r.name, createdAt: r.createdAt, updatedAt: r.updatedAt };
        if (!includeSecrets) return scrubNodeHeaderValues(node);
        if (Object.hasOwn(node, "customHeaders")) node.customHeaders = decryptNodeHeaderValues(node.customHeaders, r.id);
        return node;
      }),
      proxyPools: db.all(`SELECT * FROM proxyPools`).map((r) => {
        const pool = decryptProxyPoolSecrets({ ...parseJson(r.data, {}), id: r.id, isActive: r.isActive === 1, testStatus: r.testStatus, createdAt: r.createdAt, updatedAt: r.updatedAt }, r.id);
        return includeSecrets ? pool : scrubProxyPoolForExport(pool);
      }),
      apiKeys: db.all(`SELECT * FROM apiKeys`).map((r) => {
        let ac = [];
        try {ac = JSON.parse(r.allowedCombos);if (!Array.isArray(ac)) ac = [];} catch {}
        let policy = null;
        if (r.policy != null) {
          try {
            policy = normalizeApiKeyPolicy(JSON.parse(r.policy));
          } catch {
            // Never turn corrupt policy storage into an unrestricted backup.
            // The error names only the non-secret row ID.
            throw new Error(`API key ${r.id} has invalid policy JSON`);
          }
        }
        let expiresAt;
        try {
          expiresAt = canonicalizeApiKeyExpiresAt(r.expiresAt ?? null);
        } catch {
          throw new Error(`API key ${r.id} has invalid expiresAt storage`);
        }
        const keyRow = { id: r.id, key: r.key, name: r.name, machineId: r.machineId, isActive: r.isActive === 1, allowedCombos: ac, dailyLimitTokens: r.dailyLimitTokens ?? null, policy, expiresAt, isAdmin: r.isAdmin === 1 || r.isAdmin === true, createdAt: r.createdAt };
        // Scrubbed exports must not carry the bearer secret (issue #2208).
        if (!includeSecrets) delete keyRow.key;
        return keyRow;
      }),
      apiKeyGroups: db.all(`SELECT id, name, description, createdAt, updatedAt FROM apiKeyGroups ORDER BY name COLLATE NOCASE ASC`),
      apiKeyGroupMembers: db.all(
        `SELECT groupId, apiKeyId, createdAt FROM apiKeyGroupMembers ORDER BY groupId ASC, apiKeyId ASC`
      ),
      apiKeyProviderConnections: db.all(
        `SELECT apiKeyId, connectionId FROM apiKeyProviderConnections ORDER BY apiKeyId ASC, connectionId ASC`
      ),
      apiKeyUsageTotals: db.all(`SELECT * FROM apiKeyUsageTotals`).map((r) => ({
        apiKeyId: r.apiKeyId,
        totalTokens: Number(r.totalTokens) || 0,
        totalCost: Number(r.totalCost) || 0,
        totalRequests: Number(r.totalRequests) || 0,
        unknownCostRequests: Number(r.unknownCostRequests) || 0,
        updatedAt: r.updatedAt || null
      })),
      mcpInstances: db.all(`SELECT * FROM mcpInstances ORDER BY createdAt ASC`).map((r) => {
        const row = {
          id: r.id,
          slug: r.slug,
          title: r.title,
          kind: r.kind,
          transport: r.transport,
          url: r.url,
          command: r.command,
          args: parseJson(r.args, null),
          env: parseJson(r.env, null),
          headers: parseJson(r.headers, null),
          oauth: r.oauth === 1 || r.oauth === true,
          oauthTokens: parseJson(r.oauthTokens, null),
          providerConnectionId: r.providerConnectionId ?? null,
          enabled: r.enabled === 1 || r.enabled === true,
          createdAt: r.createdAt,
        };
        if (!includeSecrets) {
          row.env = null;
          row.headers = null;
          row.oauthTokens = null;
          if (scrubCredentialedUrl(row.url) === null) row.url = null;
        }
        return row;
      }),
      mcpGatewayKeys: db.all(`SELECT * FROM mcpGatewayKeys ORDER BY createdAt ASC`).map((r) => {
        const row = {
          id: r.id,
          name: r.name ?? null,
          key: r.key,
          machineId: r.machineId,
          isActive: r.isActive === 1 || r.isActive === true,
          createdAt: r.createdAt,
        };
        if (!includeSecrets) delete row.key;
        return row;
      }),
      mcpKeyGrants: db.all(
        `SELECT keyId, instanceId, toolAllowlist FROM mcpKeyGrants ORDER BY keyId ASC, instanceId ASC`
      ).map((r) => ({
        keyId: r.keyId,
        instanceId: r.instanceId,
        toolAllowlist: r.toolAllowlist == null || r.toolAllowlist === "" ? null : parseJson(r.toolAllowlist, null),
      })),
      modelCapabilityOverrides: db.all(
        `SELECT provider, modelId, overrideKey, overrideValue, refreshedAt FROM modelCapabilityOverrides`
      ),
      sessionCaptureTurns: db.all(
        `SELECT "id", "apiKeyId", "sessionId", "content", "byteSize", "createdAt", "expiresAt" FROM "sessionCaptureTurns"`
      ),
      usageEventReceipts: db.all(`SELECT key FROM kv WHERE scope = 'usageEventReceipts' ORDER BY key`).map((row) => row.key),
      billingEpoch: getBillingEpochSync(db),
      // Receipt presence/backfill proves individual events, not complete history.
      usageEventReceiptsVersion: db.get("SELECT value FROM kv WHERE scope = 'billing' AND key = 'receiptsVersion'")?.value === "1" ? 1 : null,
      billingCutoverVersion: db.get("SELECT value FROM kv WHERE scope = 'billing' AND key = 'cutoverVersion'")?.value === "1" ? 1 : null,
      quota: readQuotaPortableStateSync(db, { now: quotaNow }),
      combos: db.all(`SELECT * FROM combos`).map((r) => ({ noLog: !!db.get(`SELECT value FROM kv WHERE scope = ? AND key = ? AND value = ?`, ["comboNoLog", r.id, "true"]), id: r.id, name: r.name, kind: r.kind, customPrompt: normalizeComboCustomPrompt(r.customPrompt), models: parseJson(r.models, []), members: parseJson(r.members, null), invariant: r.invariant ? parseJson(r.invariant, null) : null, capabilities: r.capabilities ? parseJson(r.capabilities, null) : null, allowedConnectionIds: parseJson(r.allowedConnectionIds, []), createdAt: r.createdAt, updatedAt: r.updatedAt })),
      connectionGroups: db.all(`SELECT * FROM connectionGroups`).map((r) => ({ id: r.id, name: r.name, description: r.description, createdAt: r.createdAt, updatedAt: r.updatedAt })),
      connectionGroupMembers: db.all(`SELECT * FROM connectionGroupMembers`).map((r) => ({ groupId: r.groupId, connectionId: r.connectionId, createdAt: r.createdAt })),
      modelAliases: {},
      customModels: [],
      mitmAlias: {},
      pricing: {}
    };

    for (const r of db.all(`SELECT key, value FROM kv WHERE scope = 'modelAliases'`)) out.modelAliases[r.key] = parseJson(r.value);
    for (const r of db.all(`SELECT key, value FROM kv WHERE scope = 'customModels'`)) out.customModels.push(parseJson(r.value));
    for (const r of db.all(`SELECT key, value FROM kv WHERE scope = 'mitmAlias'`)) out.mitmAlias[r.key] = parseJson(r.value);
    for (const r of db.all(`SELECT key, value FROM kv WHERE scope = 'pricing'`)) out.pricing[r.key] = parseJson(r.value);

    if (!includeSecrets && out.settings) {
      // #2281: scrub nested outboundProxyUrl / operatorWebhooks secrets.
      out.settings = scrubSettingsSecretsForExport(out.settings);
      // #2208: drop top-level settings credential keys from scrubbed exports.
      for (const key of SCRUBBED_SETTING_SECRET_KEYS) delete out.settings[key];
    }

    // passkeys and passkeySessionRevocations are omitted on purpose.
    return out;
  });
}

export async function importDb(payload, { now = Date.now() } = {}) {
  if (!payload || !isObject(payload) || Array.isArray(payload)) {
    throw new Error("Invalid database payload");
  }
  rejectAntigravityRotationPayload(payload);
  // payload.passkeys and payload.passkeySessionRevocations are ignored.
  // Import does not delete the live credential or revocation rows.
  const incomingNodes = payload.providerNodes ?? [];
  if (!Array.isArray(incomingNodes)) throw new Error("providerNodes must be an array");
  assertUniqueNonEmpty(incomingNodes, "id", "Provider node", { revealDuplicate: false });
  // No masks or encrypted envelopes are portable input. The existing node
  // validator checks complete identities, URLs and lists before mutation.
  const nodeWrites = incomingNodes.map((node) => ({ ...node,
    ...assertValidProviderNode(node, { type: node.type, strict: true, requireIdentity: true }) }));
  // Validate before opening the transaction or deleting any existing rows.
  // This makes duplicate keys, dangling totals, and malformed policies a hard
  // import error instead of silently collapsing or weakening enforcement.
  const { apiKeys, totals } = validateApiKeyImport(payload);
  // Every full restore replaces accounting, so rotate the billing generation
  // atomically with totals and receipts. This also preserves charged legacy
  // totals without allowing old callbacks or pending jobs to charge them again.
  // Producers must capture billingEpoch before dispatch, never at completion.
  const receipts = payload.usageEventReceipts ?? [];
  if (!Array.isArray(receipts) || receipts.some((key) => !isString(key) || !/^[a-f0-9]{64}$/.test(key))) {
    throw new Error("Database import requires valid usageEventReceipts alongside lifetime usage totals");
  }
  if (payload.usageEventReceiptsVersion != null && payload.usageEventReceiptsVersion !== 1) {
    throw new Error("Unsupported usageEventReceiptsVersion");
  }
  if (payload.usageEventReceiptsVersion === 1 && !Array.isArray(payload.usageEventReceipts)) {
    throw new Error("Complete billing backups require usageEventReceipts");
  }
  if (payload.billingCutoverVersion != null && payload.billingCutoverVersion !== 1) {
    throw new Error("Unsupported billingCutoverVersion");
  }
  if (payload.billingCutoverVersion === 1 &&
      (!isString(payload.billingEpoch) || !payload.billingEpoch.trim() || !Array.isArray(payload.usageEventReceipts))) {
    throw new Error("Cutover backups require billingEpoch and usageEventReceipts");
  }
  const importedEpoch = payload.billingEpoch ?? null;
  if (importedEpoch !== null && (!isString(importedEpoch) || !importedEpoch.trim())) {
    throw new Error("Invalid imported billingEpoch");
  }
  const { groups, members, combos } = validateConnectionGroupImport(payload);
  const quotaNow = canonicalizeQuotaNow(now).timestamp;
  const { quota } = validateQuotaImport(payload, { now: quotaNow });
  const apiKeyProviderConnections = validateApiKeyProviderConnectionImport(payload, {
    apiKeyIds: new Set(apiKeys.map((key) => key.id)),
    providerConnectionIds: new Set((payload.providerConnections ?? []).map((connection) => connection.id)),
  });
  const comboWrites = combos.map((combo) => {
    if (!combo || !isObject(combo) || Array.isArray(combo) || !Array.isArray(combo.models)) {
      throw new Error("Combo import row is invalid");
    }
    if (Object.hasOwn(combo, "noLog") && !isBoolean(combo.noLog)) throw new Error("Combo noLog must be a boolean");
    return { ...combo, customPrompt: normalizeComboCustomPrompt(combo.customPrompt), members: normalizeComboMembers(combo.models, combo.members) };
  });
  const db = await getAdapter();
  // sql.js has process-local transactions, not a shared writer fence. Ordinary
  // fallback reads/writes remain supported, but destructive cutover must fail
  // before locks, receipt backfill, epoch changes, or any other mutation.
  if (db.capabilities?.sharedFileTransactions !== true) {
    throw new Error("Database import requires a transactional engine with shared writer fencing; sql.js cutover is unsupported");
  }

  const apiKeyGroups = Array.isArray(payload.apiKeyGroups) ? payload.apiKeyGroups : [];
  const apiKeyGroupMembers = Array.isArray(payload.apiKeyGroupMembers) ? payload.apiKeyGroupMembers : [];
  const mcpInstances = Array.isArray(payload.mcpInstances) ? payload.mcpInstances : [];
  const mcpGatewayKeys = Array.isArray(payload.mcpGatewayKeys) ? payload.mcpGatewayKeys : [];
  const mcpKeyGrants = Array.isArray(payload.mcpKeyGrants) ? payload.mcpKeyGrants : [];
  const modelCapabilityOverrides = Array.isArray(payload.modelCapabilityOverrides) ? payload.modelCapabilityOverrides : [];
  const sessionCaptureTurns = Array.isArray(payload.sessionCaptureTurns) ? payload.sessionCaptureTurns : [];

  db.transaction(() => {
    // Acquire SQLite's writer lock and recheck inside the destructive
    // transaction so another process cannot reserve between guard and wipe.
    assertNoActiveQuotaReservationsSync(db, { now: quotaNow });
    // Snapshot and resolve omissions only after acquiring the existing writer
    // fence. Never carry a secret across a type/origin or node-ID boundary.
    const priorNodes = new Map(db.all(`SELECT * FROM providerNodes`).map((row) => [row.id, { ...parseJson(row.data, {}), id: row.id, type: row.type }]));
    const persistedNodes = nodeWrites.map((node) => {
      const next = { ...node };
      const prior = priorNodes.get(node.id);
      if (next.customHeaders !== undefined) {
        next.customHeaders = encryptNodeHeaderValues(next.customHeaders, next.id);
      } else if (prior && Object.hasOwn(prior, "customHeaders")) {
        const origin = (n) => new URL(normalizeNodeBaseUrl(n.type, n.baseUrl)).origin;
        if (prior.type !== next.type || origin(prior) !== origin(next)) throw new Error("Explicit custom headers or clear required for changed node identity");
        // Authenticate even preserved ciphertext; corruption must not become
        // a successful restore or an empty configured list.
        decryptNodeHeaderValues(prior.customHeaders, prior.id);
        next.customHeaders = prior.customHeaders;
      }
      return next;
    });
    // Keep live MFA/password material across restore (issue #2297). Read before
    // the settings wipe so a backup cannot disable MFA or swap the password.
    const priorSettingsRow = db.get(`SELECT data FROM settings WHERE id = 1`);
    const priorSettings = priorSettingsRow ? parseJson(priorSettingsRow.data, {}) : {};
    const billingEpoch = randomUUID();
    db.run(`INSERT INTO kv(scope, key, value) VALUES('billing', 'epoch', ?)
      ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value`, [stringifyJson(billingEpoch)]);
    db.run("DELETE FROM kv WHERE scope = 'mediaJobs'");
    // A new generation proves only post-fence replay coverage, not historical
    // completeness. Restore the receipt snapshot matching the imported totals;
    // never union later local receipts with earlier accounting.
    db.run("DELETE FROM kv WHERE scope = 'billing' AND key IN ('receiptsVersion', 'cutoverVersion')");
    db.run("INSERT INTO kv(scope, key, value) VALUES('billing', 'cutoverVersion', '1')");
    db.run("DELETE FROM kv WHERE scope = 'usageEventReceipts'");
    for (const key of receipts) {
      db.run(`INSERT INTO kv(scope, key, value) VALUES('usageEventReceipts', ?, '1')
        ON CONFLICT(scope, key) DO NOTHING`, [key]);
    }
    // Retain MCP credentials when importing a scrubbed export into the same
    // installation, matching provider-connection secret preservation.
    // Scrubbed exports drop relaySecret; keep the live (encrypted) value per pool id.
    const priorPoolRelaySecrets = new Map(db.all(`SELECT id, data FROM proxyPools`).map((row) => [row.id, parseJson(row.data, {}).relaySecret]));
    const priorMcpSecrets = new Map(db.all(`SELECT id, url, env, headers, oauthTokens FROM mcpInstances`).map((row) => [row.id, row]));
    // Wipe all tables (keep _meta)
    // Usage history is intentionally retained for operator analytics, but its
    // key associations belong to the pre-import key set. Clear both so
    // restored keys cannot inherit attribution from retained history.
    db.run(`UPDATE usageHistory SET apiKey = NULL, apiKeyId = NULL WHERE apiKey IS NOT NULL OR apiKeyId IS NOT NULL`);
    // Preserve per-model/account/endpoint maxima while detaching old key identities.
    db.run(`INSERT INTO usageLastSeen(dateKey, provider, model, connectionId, apiKey, endpoint, lastUsed)
      SELECT dateKey, provider, model, connectionId, '', endpoint, MAX(lastUsed)
      FROM usageLastSeen WHERE apiKey <> '' GROUP BY dateKey, provider, model, connectionId, endpoint
      ON CONFLICT (dateKey, provider, model, connectionId, apiKey, endpoint) DO UPDATE SET
        lastUsed = CASE WHEN excluded.lastUsed > usageLastSeen.lastUsed THEN excluded.lastUsed ELSE usageLastSeen.lastUsed END`);
    db.run("DELETE FROM usageLastSeen WHERE apiKey <> ''");
    // Keep the totals and non-key dimensions from the pre-import rollups.
    db.run("DELETE FROM usageDailyRollups WHERE dimension = 'byApiKey'");
    db.run(`DELETE FROM settings`);
    db.run(`DELETE FROM quotaReservationItems`);
    db.run(`DELETE FROM quotaReservations`);
    db.run(`DELETE FROM quotaFetchStates`);
    db.run(`DELETE FROM providerQuotaSnapshots`);
    db.run(`DELETE FROM connectionGroupMembers`);
    db.run(`DELETE FROM connectionGroups`);
    db.run(`DELETE FROM providerConnections`);
    db.run(`DELETE FROM providerNodes`);
    db.run(`DELETE FROM proxyPools`);
    db.run(`DELETE FROM apiKeyUsageTotals`);
    db.run(`DELETE FROM apiKeyProviderConnections`);
    db.run(`DELETE FROM apiKeyGroupMembers`);
    db.run(`DELETE FROM apiKeyGroups`);
    db.run(`DELETE FROM mcpKeyGrants`);
    db.run(`DELETE FROM mcpGatewayKeys`);
    db.run(`DELETE FROM mcpInstances`);
    db.run(`DELETE FROM modelCapabilityOverrides`);
    // Captures belong to the pre-import keys, even when an imported ID matches.
    db.run('DELETE FROM "sessionCaptureTurns"');
    db.run(`DELETE FROM apiKeys`);
    db.run(`DELETE FROM combos`);
    db.run(`DELETE FROM kv WHERE scope = ?`, ["comboNoLog"]);
    db.run(`DELETE FROM kv WHERE scope IN ('modelAliases', 'customModels', 'mitmAlias', 'pricing')`);

    // Settings — re-apply live MFA/password fields so import cannot strip 2FA.
    if (payload.settings) {
      const nextSettings = { ...payload.settings };
      for (const key of IMPORT_PRESERVED_AUTH_KEYS) {
        if (Object.hasOwn(priorSettings, key)) nextSettings[key] = priorSettings[key];
        else delete nextSettings[key];
      }
      // A scrubbed export omits these; keep the live values (issue #2440).
      for (const key of SCRUBBED_SETTING_SECRET_KEYS) {
        if (!Object.hasOwn(nextSettings, key) && Object.hasOwn(priorSettings, key)) nextSettings[key] = priorSettings[key];
      }
      db.run(`INSERT INTO settings(id, data) VALUES(1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data`, [stringifyJson(nextSettings)]);
    } else if (Object.keys(priorSettings).length > 0) {
      const kept = {};
      for (const key of [...IMPORT_PRESERVED_AUTH_KEYS, ...SCRUBBED_SETTING_SECRET_KEYS]) {
        if (Object.hasOwn(priorSettings, key)) kept[key] = priorSettings[key];
      }
      if (Object.keys(kept).length > 0) {
        db.run(`INSERT INTO settings(id, data) VALUES(1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data`, [stringifyJson(kept)]);
      }
    }

    for (const c of payload.providerConnections || []) {
      const { id, provider, authType, name, email, priority, isActive, createdAt, updatedAt, ...rest } = c;
      const importedRefresh = isString(c.refreshToken) && c.refreshToken && !isEncryptedBlob(c.refreshToken) ? c.refreshToken : null;
      for (const field of SENSITIVE_CONNECTION_FIELDS) {
        const value = rest[field];
        if (isEncryptedBlob(value)) throw new Error(`Import field "${field}" must not contain an encrypted credential blob`);
        if (isString(value) && value.length > 0 && !isEncryptedBlob(value)) {
          rest[field] = encryptConnectionSecret(value, id, field);
        }
      }
      if (rest.providerSpecificData) {
        rest.providerSpecificData = encryptProviderSpecificData(rest.providerSpecificData, id);
      }
      db.run(
        `INSERT OR REPLACE INTO providerConnections(id, provider, authType, name, email, priority, isActive, data, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, provider, authType || "oauth", name || null, email || null, priority || null, isActive === false ? 0 : 1, stringifyJson(rest), createdAt || new Date().toISOString(), updatedAt || new Date().toISOString()]
      );
      noteImportedAntigravityToken(db, { connectionId: id, provider, refreshToken: importedRefresh });
    }
    dropAntigravityRowsForMissingConnections(db);
    for (const n of persistedNodes) {
      const { id, type, name, createdAt, updatedAt, ...rest } = n;
      db.run(
        `INSERT OR REPLACE INTO providerNodes(id, type, name, data, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?)`,
        [id, type || null, name || null, stringifyJson(rest), createdAt || new Date().toISOString(), updatedAt || new Date().toISOString()]
      );
    }
    for (const p of payload.proxyPools || []) {
      const { id, isActive, testStatus, createdAt, updatedAt, ...rest } = p;
      if (isEncryptedBlob(rest.relaySecret)) throw new Error(`Import field "relaySecret" must not contain an encrypted credential blob`);
      let poolData = encryptProxyPoolSecrets(rest, id);
      if (!Object.hasOwn(rest, "relaySecret") && priorPoolRelaySecrets.get(id)) {
        poolData = { ...poolData, relaySecret: priorPoolRelaySecrets.get(id) };
      }
      db.run(
        `INSERT OR REPLACE INTO proxyPools(id, isActive, testStatus, data, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?)`,
        [id, isActive === false ? 0 : 1, testStatus || "unknown", stringifyJson(poolData), createdAt || new Date().toISOString(), updatedAt || new Date().toISOString()]
      );
    }
    writeQuotaPortableStateSync(db, quota);
    for (const k of apiKeys) {
      db.run(
        `INSERT INTO apiKeys(id, key, name, machineId, isActive, allowedCombos, dailyLimitTokens, policy, expiresAt, isAdmin, createdAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [k.id, k.key, k.name || null, k.machineId || null, k.isActive === false ? 0 : 1, JSON.stringify(k.allowedCombos || []), k.dailyLimitTokens ?? null, k.policy == null ? null : stringifyJson(normalizeApiKeyPolicy(k.policy)), k.expiresAt || null, k.isAdmin === true ? 1 : 0, k.createdAt || new Date().toISOString()]
      );
    }
    for (const group of apiKeyGroups) {
      if (!group || !isString(group.id) || !isString(group.name)) continue;
      db.run(
        `INSERT INTO apiKeyGroups(id, name, description, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?)`,
        [group.id, group.name, group.description ?? null, group.createdAt || new Date().toISOString(), group.updatedAt || new Date().toISOString()]
      );
    }
    for (const member of apiKeyGroupMembers) {
      if (!member || !isString(member.groupId) || !isString(member.apiKeyId)) continue;
      db.run(
        `INSERT OR IGNORE INTO apiKeyGroupMembers(groupId, apiKeyId, createdAt) VALUES(?, ?, ?)`,
        [member.groupId, member.apiKeyId, member.createdAt || new Date().toISOString()]
      );
    }
    for (const relation of apiKeyProviderConnections) {
      db.run(
        `INSERT INTO apiKeyProviderConnections(apiKeyId, connectionId) VALUES(?, ?)`,
        [relation.apiKeyId, relation.connectionId]
      );
    }
    if (Object.hasOwn(payload, "apiKeyUsageTotals")) {
      for (const total of totals) {
        if (!total?.apiKeyId) continue;
        db.run(
          `INSERT INTO apiKeyUsageTotals(apiKeyId, totalTokens, totalCost, totalRequests, unknownCostRequests, updatedAt) VALUES(?, ?, ?, ?, ?, ?)`,
          [total.apiKeyId, Number(total.totalTokens) || 0, Number(total.totalCost) || 0, Number(total.totalRequests) || 0, total.unknownCostRequests ?? 0, total.updatedAt || null]
        );
      }
    } else {
      // Full backups created before durable totals cannot prove historical
      // usage. The import intentionally clears local history attribution and
      // starts each imported key at zero rather than attaching unrelated rows
      // that happen to reuse the same literal secret.
      for (const key of apiKeys) {
        db.run(
          `INSERT INTO apiKeyUsageTotals(apiKeyId, totalTokens, totalCost, totalRequests, updatedAt) VALUES(?, 0, 0, 0, NULL)`,
          [key.id]
        );
      }
    }
    for (const group of groups) {
      db.run(
        `INSERT INTO connectionGroups(id, name, description, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?)`,
        [group.id, group.name, group.description ?? null, group.createdAt || new Date().toISOString(), group.updatedAt || new Date().toISOString()]
      );
    }
    for (const member of members) {
      db.run(
        `INSERT INTO connectionGroupMembers(groupId, connectionId, createdAt) VALUES(?, ?, ?)`,
        [member.groupId, member.connectionId, member.createdAt || new Date().toISOString()]
      );
    }
    for (const c of comboWrites) {
      if (c.noLog === true) db.run(`INSERT INTO kv(scope, key, value) VALUES(?, ?, ?)`, ["comboNoLog", c.id, "true"]);
      db.run(
        `INSERT OR REPLACE INTO combos(id, name, kind, models, members, invariant, capabilities, allowedConnectionIds, customPrompt, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [c.id, c.name, c.kind || null, stringifyJson(c.models), c.members == null ? null : stringifyJson(c.members), c.invariant == null ? null : stringifyJson(c.invariant), c.capabilities == null ? null : stringifyJson(c.capabilities), stringifyJson(c.allowedConnectionIds || []), c.customPrompt, c.createdAt || new Date().toISOString(), c.updatedAt || new Date().toISOString()]
      );
    }
    for (const inst of mcpInstances) {
      if (!inst || !isString(inst.id) || !isString(inst.slug)) continue;
      const prior = priorMcpSecrets.get(inst.id);
      const env = inst.env == null && prior ? parseJson(prior.env, null) : inst.env;
      const headers = inst.headers == null && prior ? parseJson(prior.headers, null) : inst.headers;
      const oauthTokens = inst.oauthTokens == null && prior ? parseJson(prior.oauthTokens, null) : inst.oauthTokens;
      const url = inst.url == null && prior ? prior.url : inst.url;
      db.run(
        `INSERT INTO mcpInstances(id, slug, title, kind, transport, url, command, args, env, headers, oauth, oauthTokens, providerConnectionId, enabled, createdAt)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          inst.id,
          inst.slug,
          inst.title ?? null,
          inst.kind || "custom",
          inst.transport || "stdio",
          url ?? null,
          inst.command ?? null,
          inst.args == null ? null : stringifyJson(inst.args),
          env == null ? null : stringifyJson(env),
          headers == null ? null : stringifyJson(headers),
          inst.oauth ? 1 : 0,
          oauthTokens == null ? null : stringifyJson(oauthTokens),
          inst.providerConnectionId ?? null,
          inst.enabled === false ? 0 : 1,
          inst.createdAt || new Date().toISOString(),
        ]
      );
    }
    for (const gk of mcpGatewayKeys) {
      if (!gk || !isString(gk.id) || !isString(gk.key)) continue;
      db.run(
        `INSERT INTO mcpGatewayKeys(id, name, key, machineId, isActive, createdAt) VALUES(?, ?, ?, ?, ?, ?)`,
        [gk.id, gk.name ?? null, gk.key, gk.machineId ?? null, gk.isActive === false ? 0 : 1, gk.createdAt || new Date().toISOString()]
      );
    }
    for (const grant of mcpKeyGrants) {
      if (!grant || !isString(grant.keyId) || !isString(grant.instanceId)) continue;
      db.run(
        `INSERT OR IGNORE INTO mcpKeyGrants(keyId, instanceId, toolAllowlist) VALUES(?, ?, ?)`,
        [grant.keyId, grant.instanceId, grant.toolAllowlist == null ? null : stringifyJson(grant.toolAllowlist)]
      );
    }
    for (const row of modelCapabilityOverrides) {
      if (!row || !isString(row.provider) || !isString(row.modelId) || !isString(row.overrideKey)) continue;
      db.run(
        `INSERT INTO modelCapabilityOverrides(provider, modelId, overrideKey, overrideValue, refreshedAt)
         VALUES(?, ?, ?, ?, ?)
         ON CONFLICT(provider, modelId, overrideKey) DO UPDATE SET
           overrideValue = excluded.overrideValue,
           refreshedAt = excluded.refreshedAt`,
        [row.provider, row.modelId, row.overrideKey, row.overrideValue ?? "", row.refreshedAt || new Date().toISOString()]
      );
    }
    for (const turn of sessionCaptureTurns) {
      if (!turn || !isString(turn.id) || !isString(turn.apiKeyId) || !isString(turn.sessionId)) continue;
      const byteSize = Number(turn.byteSize);
      if (!Number.isSafeInteger(byteSize) || byteSize < 1 || byteSize > 16384) continue;
      db.run(
        `INSERT OR REPLACE INTO "sessionCaptureTurns" ("id", "apiKeyId", "sessionId", "content", "byteSize", "createdAt", "expiresAt")
         VALUES(?, ?, ?, ?, ?, ?, ?)`,
        [turn.id, turn.apiKeyId, turn.sessionId, turn.content ?? "", byteSize, turn.createdAt || new Date().toISOString(), turn.expiresAt || new Date().toISOString()]
      );
    }
    for (const [a, m] of Object.entries(payload.modelAliases || {})) {
      db.run(`INSERT OR REPLACE INTO kv(scope, key, value) VALUES('modelAliases', ?, ?)`, [a, stringifyJson(m)]);
    }
    for (const m of payload.customModels || []) {
      const k = `${m.providerAlias}|${m.id}|${m.type || "llm"}`;
      db.run(`INSERT OR REPLACE INTO kv(scope, key, value) VALUES('customModels', ?, ?)`, [k, stringifyJson(m)]);
    }
    for (const [tool, mappings] of Object.entries(payload.mitmAlias || {})) {
      db.run(`INSERT OR REPLACE INTO kv(scope, key, value) VALUES('mitmAlias', ?, ?)`, [tool, stringifyJson(mappings || {})]);
    }
    for (const [provider, models] of Object.entries(payload.pricing || {})) {
      db.run(`INSERT OR REPLACE INTO kv(scope, key, value) VALUES('pricing', ?, ?)`, [provider, stringifyJson(models || {})]);
    }
  });

  // Return a secret-preserving snapshot so in-process callers can re-import the
  // post-restore state. HTTP handlers never forward this object to clients.
  return await exportDb({ now: quotaNow, includeSecrets: true });
}
