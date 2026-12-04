/**
 * Allowlists and pure validators for selective provider/combo transfer
 * bundles (`durindoor-selective-transfer`, version 1).
 *
 * Invariants:
 * - Only allowlisted top-level and providerSpecificData fields are accepted
 *   or emitted; prototype-polluting keys are always rejected.
 * - providerSpecificData has no at-rest crypto, so secret-like PSD keys and
 *   credentialed URLs never travel in either direction.
 * - Selections are unique, non-empty id lists. Nothing here touches storage.
 */
import { SENSITIVE_CONNECTION_FIELDS } from "../repos/connectionsRepo.js";
import { isBoolean, isNumber, isObject, isString } from "../../../shared/utils/typeChecks.js";

export const TRANSFER_CONNECTION_FIELDS = new Set([
  "id", "provider", "authType", "name", "email", "priority", "isActive", "createdAt", "updatedAt",
  "displayName", "globalPriority", "defaultModel", "testStatus", "lastError", "lastErrorAt", "errorCode",
  "expiresAt", "lastUsedAt", "consecutiveUseCount", "providerSpecificData", ...SENSITIVE_CONNECTION_FIELDS
]);
export const TRANSFER_SAFE_PSD_FIELDS = new Set([
  "baseUrl", "azureEndpoint", "deployment", "apiVersion", "accountId", "region", "projectId", "resourceUrl",
  "proxyPoolId", "cx", "connectionProxyEnabled", "connectionNoProxy", "githubLogin", "githubName", "githubEmail",
  "githubUserId", "username", "firstName", "lastName", "authMethod", "authKind", "profileArn",
  "codexFingerprintMode", "openaiStoreEnabled", "nativeJsonSchema", "copilotTokenExpiresAt",
  // Bedrock credential mode: without these a restored static-key row reads as a bearer token.
  "profile", "accessKeyId"
]);
export const TRANSFER_BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);
export const TRANSFER_SECRET_LIKE_KEYS = new Set([
  "accessToken", "refreshToken", "apiKey", "idToken", "firecrawlHeaders",
  "refresh_token", "proxyPassword", "proxyUrl", "password", "secret", "clientSecret",
  "copilotToken", "cookie", "authorization", "mimoPassToken", "dcaToken", "extraApiKeys", "BXAuth"
]);

export function isTransferObject(value) {
  return value && isObject(value) && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

export function isTransferScalar(value) {
  return value === null || isString(value) || isNumber(value) || isBoolean(value);
}

export function transferSafeUrl(value) {
  if (!isString(value) || !value) return value;
  let parsed;
  try { parsed = new URL(value); } catch { return value; }
  return parsed.username || parsed.password ? null : value;
}

export function validateTransferProvider(row) {
  if (!isTransferObject(row)) throw new Error("Provider transfer row is invalid");
  for (const key of Object.keys(row)) {
    if (TRANSFER_BLOCKED_KEYS.has(key) || !TRANSFER_CONNECTION_FIELDS.has(key)) throw new Error(`Provider transfer row has unsupported field: ${key}`);
  }
  if (!isString(row.provider) || !isString(row.authType)) throw new Error("Provider transfer row is incomplete");
  if (Object.hasOwn(row, "providerSpecificData")) {
    if (!isTransferObject(row.providerSpecificData)) throw new Error("Provider transfer providerSpecificData must be an object");
    for (const [key, value] of Object.entries(row.providerSpecificData)) {
      if (TRANSFER_BLOCKED_KEYS.has(key) || TRANSFER_SECRET_LIKE_KEYS.has(key) || !TRANSFER_SAFE_PSD_FIELDS.has(key) || !isTransferScalar(value) || transferSafeUrl(value) === null) throw new Error(`Provider transfer providerSpecificData has unsupported field: ${key}`);
    }
  }
}

export function validateTransferSelection(selection) {
  if (!selection || !isObject(selection) || Array.isArray(selection)) throw new Error("Transfer selection is required");
  const ids = (key) => {
    const value = selection[key] ?? [];
    if (!Array.isArray(value) || value.some((id) => !isString(id) || !id.trim()) || new Set(value).size !== value.length) {
      throw new Error(`Transfer ${key} must be unique non-empty IDs`);
    }
    return value;
  };
  return { providers: ids("providers"), combos: ids("combos") };
}

export const TRANSFER_COMBO_NAME_REGEX = /^[a-zA-Z0-9_.-]+$/;
export const TRANSFER_COMBO_FIELDS = new Set([
  "id", "name", "kind", "models", "members", "invariant", "capabilities", "allowedConnectionIds", "customPrompt", "noLog", "createdAt", "updatedAt"
]);

export function validateTransferCombo(row) {
  if (!isTransferObject(row)) throw new Error("Combo transfer row is invalid");
  for (const key of Object.keys(row)) {
    if (TRANSFER_BLOCKED_KEYS.has(key) || !TRANSFER_COMBO_FIELDS.has(key)) throw new Error(`Combo transfer row has unsupported field: ${key}`);
  }
  if (!isString(row.name) || !TRANSFER_COMBO_NAME_REGEX.test(row.name) || !Array.isArray(row.models)) throw new Error("Combo transfer row is incomplete or has an invalid name");
  if (Object.hasOwn(row, "noLog") && !isBoolean(row.noLog)) throw new Error("Combo transfer noLog must be a boolean");
  if (row.members != null && !Array.isArray(row.members)) throw new Error("Combo transfer members must be an array or null");
  if (row.invariant != null && !isTransferObject(row.invariant)) throw new Error("Combo transfer invariant must be an object or null");
  if (row.capabilities != null && !isTransferObject(row.capabilities)) throw new Error("Combo transfer capabilities must be an object or null");
  if (row.allowedConnectionIds != null && (!Array.isArray(row.allowedConnectionIds) || row.allowedConnectionIds.some((id) => !isString(id) || !id))) {
    throw new Error("Combo transfer allowedConnectionIds must contain non-empty connection IDs");
  }
}

