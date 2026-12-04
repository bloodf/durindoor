/**
 * API-key attribution and public key identity for usage data.
 *
 * Concern boundary: everything that turns a stored key secret or key id into
 * (a) the stable key id a usage row is charged to, or (b) a credential-free
 * identity that reports and live views may expose. No usage SQL lives here
 * beyond the installation salt row in `_meta`.
 *
 * Invariants:
 * - Reports never carry raw key material. Registered keys are exposed by
 *   database id, deleted or unknown keys by an installation-salted HMAC, and
 *   `maskApiKey` reveals no secret-derived characters at all.
 * - The admitted stable key id wins over the stored secret
 *   (`apiKeyIdForSync`), so a later secret change cannot move usage between
 *   keys. `apiKeyIdForSync` is synchronous and safe inside transactions.
 */
import { createHmac, randomBytes } from "node:crypto";
import { getMetaSync } from "../../helpers/metaStore.js";
import { resolveUsageApiKeyIdSync, usageKeyIdentity } from "../../helpers/apiKeyAttribution.js";
import { isString } from "../../../../shared/utils/typeChecks.js";
import { logFallback } from "./safeDiagnostics.js";

export function maskApiKey(key) {
  if (!key || !isString(key)) return null;
  // Legacy keys contain only 32 bits of secret material (`sk-<8 hex>`).
  // Revealing a prefix, or an unsalted digest that verifies guesses offline,
  // makes those keys practical to recover. Usage APIs therefore expose no
  // secret-derived characters at all.
  return "***";
}

const USAGE_IDENTITY_SALT_META_KEY = "usageIdentitySalt";

export function getOrCreateUsageIdentitySalt(adapter) {
  const existing = getMetaSync(adapter, USAGE_IDENTITY_SALT_META_KEY);
  if (existing) return existing;
  const generated = randomBytes(32).toString("hex");
  adapter.run(`INSERT OR IGNORE INTO _meta(key, value) VALUES(?, ?)`, [USAGE_IDENTITY_SALT_META_KEY, generated]);
  return getMetaSync(adapter, USAGE_IDENTITY_SALT_META_KEY);
}

/**
 * Derives a stable installation-scoped identity without exposing API-key
 * material or an offline-verifiable unsalted digest.
 */
export function fingerprintApiKey(key, salt) {
  if (!key || !isString(key)) return null;
  return `hmac-sha256:${createHmac("sha256", salt).update(key).digest("hex")}`;
}

// Project key identities without exposing stored secrets, including deleted keys.
function createPublicApiKeyIdentity(apiKeyMap, gatewayKeyMap, identitySalt) {
  // API responses use database IDs for registered keys and salted HMACs for
  // deleted/unknown keys. Neither identity contains raw key material.
  const unknownApiKeyIds = new Map();
  return function getPublicApiKeyIdentity(apiKey, internalIdentity = apiKey, provider = null) {
    if (!apiKey && (!internalIdentity || String(internalIdentity).startsWith("local-no-key"))) {
      return { id: "local-no-key", keyName: "Local (No API Key)", apiKeyMasked: null };
    }
    // Gateway and API keys live in separate tables. Resolve MCP rows first
    // against gateway keys, with a separate ID namespace for cross-table collisions.
    const gatewayKey = provider === "mcp-gateway" && apiKey ? gatewayKeyMap[apiKey] : null;
    if (gatewayKey?.id) {
      return {
        id: `mcp-gateway-key:${gatewayKey.id}`,
        keyName: gatewayKey.name || "MCP Gateway Key",
        apiKeyMasked: maskApiKey(apiKey)
      };
    }
    // A shared secret cannot prove that old MCP history used an ordinary key.
    // Keep unmatched MCP rows opaque, including after gateway deletion, rather
    // than assigning a surviving/imported ordinary key's identity to them.
    const keyInfo = provider !== "mcp-gateway" && apiKey ? apiKeyMap[apiKey] : null;
    if (keyInfo?.id) {
      return {
        id: `api-key:${keyInfo.id}`,
        keyName: keyInfo.name || "API Key",
        apiKeyMasked: maskApiKey(apiKey)
      };
    }
    const lookup = apiKey || String(internalIdentity);
    if (!unknownApiKeyIds.has(lookup)) {
      unknownApiKeyIds.set(lookup, unknownApiKeyIds.size + 1);
    }
    const ordinal = unknownApiKeyIds.get(lookup);
    return {
      id: `api-key:${fingerprintApiKey(lookup, identitySalt)}`,
      keyName: `Deleted API key ${ordinal}`,
      apiKeyMasked: maskApiKey(apiKey || "unknown")
    };
  }

}

export async function loadPublicApiKeyIdentity(db) {
  const [{ getApiKeys }, { getGatewayKeys }] = await Promise.all([import("../apiKeysRepo.js"), import("../mcpGatewayRepo.js")]);
  let keys = [];
  let gatewayKeys = [];
  try { keys = await getApiKeys(); } catch (error) { logFallback("API key identity lookup failed", error); }
  try { gatewayKeys = await getGatewayKeys(); } catch (error) { logFallback("gateway key identity lookup failed", error); }
  const apiKeyMap = Object.create(null);
  const gatewayKeyMap = Object.create(null);
  for (const key of keys) { apiKeyMap[key.key] = key; apiKeyMap[key.id] = key; }
  for (const key of gatewayKeys) { gatewayKeyMap[key.key] = key; gatewayKeyMap[usageKeyIdentity(null, key.key, "mcp-gateway")] = key; }
  return createPublicApiKeyIdentity(apiKeyMap, gatewayKeyMap, getOrCreateUsageIdentitySalt(db));
}

// The stable key id of one usage row. The id carried from admission wins,
// because it survives a later secret change; the stored secret is the
// fallback for rows written before the stable id was recorded.
export const apiKeyIdForSync = (db, apiKey, admittedApiKeyId = null) =>
  resolveUsageApiKeyIdSync(db, apiKey, admittedApiKeyId);
