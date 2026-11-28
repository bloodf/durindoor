/**
 * One provider-node validation shared by the create route, the update route and
 * nodesRepo insert/update, so every entry point applies the same rules and
 * returns the same messages and HTTP statuses.
 *
 * `strict` (routes): name and prefix are required, an OpenAI-compatible node
 * needs a valid apiType, and the base URL is required unless the caller passes
 * a `baseUrlDefault`. Lenient (repo): only fields that are present are checked,
 * because internal callers may insert partial nodes or patch a single field.
 */
import { normalizeSystemoneBaseUrl } from "open-sse/config/systemone.js";
import { assertOutboundUrlAllowed } from "open-sse/utils/outboundUrlGuard.js";
import { isValidProviderIconUrl } from "../../shared/utils/providerIcon.js";
import { isRecord, isString } from "../../shared/utils/typeChecks.js";
import { normalizeCustomHeaders, resolveCustomHeadersForSave } from "open-sse/utils/customHeaders.js";
import { CUSTOM_HEADER_MASK } from "open-sse/config/customHeaders.js";

export const PROVIDER_NODE_INVALID = "PROVIDER_NODE_INVALID";
export const OPENAI_COMPATIBLE_API_TYPES = ["chat", "responses"];

export class ProviderNodeValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "ProviderNodeValidationError";
    this.code = PROVIDER_NODE_INVALID;
    this.status = status;
  }
}

function isAllowedNodeBaseUrl(value) {
  try {
    assertOutboundUrlAllowed(value);
    return true;
  } catch {
    return false;
  }
}

function fail(error, status = 400) {
  return { ok: false, error, status };
}

// Drop the endpoint suffix a user may paste so it is not appended twice at runtime.
export function normalizeNodeBaseUrl(type, baseUrl) {
  let value = baseUrl.trim();
  if (type === "anthropic-compatible") {
    value = value.replace(/\/$/, "");
    if (value.endsWith("/messages")) value = value.slice(0, -"/messages".length);
  } else if (type === "custom-embedding") {
    value = value.replace(/\/$/, "");
    if (value.endsWith("/embeddings")) value = value.slice(0, -"/embeddings".length);
  } else if (type === "systemone-compatible") {
    value = normalizeSystemoneBaseUrl(value);
  }
  return value;
}

/**
 * @param {object} input node fields (name, prefix, apiType, baseUrl, iconUrl)
 * Masks may pass structural route validation with `deferHeaderResolution`;
 * repository updates supply transaction-local `storedCustomHeaders` instead.
 * `requireIdentity` validates complete portable nodes before import mutation.
 * @param {{ type?: string, strict?: boolean, baseUrlDefault?: string, storedCustomHeaders?: Array, deferHeaderResolution?: boolean, requireIdentity?: boolean }} [options]
 * @returns {{ ok: true, value: object } | { ok: false, error: string, status: number }}
 */
export function validateProviderNode(input, { type, strict = false, baseUrlDefault, storedCustomHeaders = [], deferHeaderResolution = false, requireIdentity = false } = {}) {
  const { name, prefix, apiType, baseUrl, iconUrl } = input || {};
  const value = {};
  // Routes treat only `undefined` as absent; repo callers also pass null for "unset".
  const present = (field) => (strict ? field !== undefined : field != null);

  if (requireIdentity || (input?.customHeaders !== undefined && input?.id !== undefined)) {
    if (!["openai-compatible", "anthropic-compatible", "custom-embedding", "systemone-compatible"].includes(type) ||
        !isString(input?.id) || !input.id.startsWith(`${type}-`) || !/^[a-zA-Z0-9_.-]+$/.test(input.id.slice(type.length + 1))) return fail("Invalid provider node identity");
  }

  if (baseUrl !== undefined && baseUrl !== null && !isString(baseUrl)) return fail("Invalid base URL");

  if (strict || present(name)) {
    if (!isString(name) || !name.trim()) return fail("Name is required");
    value.name = name.trim();
  }

  if (strict || (present(prefix) && prefix !== "")) {
    if (!isString(prefix) || !prefix.trim()) return fail("Prefix is required");
    value.prefix = prefix.trim();
  }

  if (present(iconUrl)) {
    if (!isValidProviderIconUrl(iconUrl)) return fail("Invalid icon URL");
    value.iconUrl = iconUrl.trim();
  }

  if (type === "openai-compatible" && (strict || present(apiType))) {
    if (!OPENAI_COMPATIBLE_API_TYPES.includes(apiType)) return fail("Invalid OpenAI compatible API type");
    value.apiType = apiType;
  }

  if (strict || present(baseUrl)) {
    const raw = isString(baseUrl) && baseUrl.trim() ? baseUrl : baseUrlDefault;
    if (!isString(raw) || !raw.trim()) return fail("Base URL is required");
    if (!isAllowedNodeBaseUrl(raw.trim())) return fail("Invalid or blocked base URL");
    try {
      value.baseUrl = normalizeNodeBaseUrl(type, raw);
    } catch (error) {
      return fail(error.message);
    }
    if (!isAllowedNodeBaseUrl(value.baseUrl)) return fail("Invalid or blocked base URL");
  }

  if (input?.customHeaders !== undefined) {
    if (!["openai-compatible", "anthropic-compatible"].includes(type)) return fail("Custom headers require a compatible node");
    // Routes check shape without resolving a mask against their stale read.
    // Only the repository supplies current decrypted headers inside its transaction.
    const incoming = input.customHeaders;
    const entries = Array.isArray(incoming) ? incoming : isRecord(incoming) ? Object.entries(incoming).map(([name, value]) => ({ name, value })) : null;
    if (deferHeaderResolution && entries?.some((entry) => entry?.value === CUSTOM_HEADER_MASK && (!isString(entry.name) || !entry.name.trim()))) return fail("Re-enter the header value");
    const maskedNames = new Set((entries || []).filter((entry) => entry?.value === CUSTOM_HEADER_MASK && isString(entry.name)).map((entry) => entry.name.trim().toLowerCase()));
    const checked = deferHeaderResolution && entries ?
      normalizeCustomHeaders(entries.map((entry) => entry?.value === CUSTOM_HEADER_MASK ? { ...entry, value: "" } : entry)) :
      resolveCustomHeadersForSave(incoming, storedCustomHeaders);
    if (checked.error) return fail(checked.error);
    value.customHeaders = checked.headers.map((entry) => deferHeaderResolution && maskedNames.has(entry.name.toLowerCase()) ? { ...entry, value: CUSTOM_HEADER_MASK } : entry);
  }

  return { ok: true, value };
}

export function assertValidProviderNode(input, options) {
  const result = validateProviderNode(input, options);
  if (!result.ok) throw new ProviderNodeValidationError(result.error, result.status);
  return result.value;
}
