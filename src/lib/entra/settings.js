/**
 * Entra inference settings (#1113), stored raw under the `entraInference` settings
 * key. The parser in `./config.js` is the only config contract; this module adds
 * the checks that need local rows. Design candidate: MIT OmniRoute PR14665,
 * d221a73cb335e4c68899b842837ab41cc737ec85; no upstream source is copied here.
 */
import { getApiKeyById } from "@/lib/db/repos/apiKeysRepo.js";
import { getSettings, updateSettings } from "@/lib/db/repos/settingsRepo.js";
import { isApiKeyExpired } from "../../shared/utils/apiKeyExpiry.js";
import { isBoolean, isRecord, isString } from "../../shared/utils/typeChecks.js";
import { parseEntraConfig } from "./config.js";

const PUBLIC_KEYS = ["enabled", "tenantId", "audience", "requiredScope", "allowedClientIds", "groupMappings"];

/** A rejected write. Messages and `fields` never repeat submitted or stored values. */
export class EntraSettingsError extends Error {
  constructor(message, fields) {
    super(message);
    this.name = "EntraSettingsError";
    this.fields = fields;
  }
}

/** Copy only the public fields of a value the parser has not rejected. */
function pickPublic(raw) {
  const config = { enabled: false };
  for (const key of PUBLIC_KEYS) {
    if (raw?.[key] !== undefined) config[key] = structuredClone(raw[key]);
  }
  return config;
}

/**
 * The stored public config; `{ enabled: false }` when nothing is stored. The
 * result parses to the same state as the stored value. A value the parser rejects
 * is not echoed: it is reported as `{ enabled, configurationInvalid: true }`,
 * which the parser also rejects, so a damaged row is never laundered into a
 * valid or silently disabled configuration.
 */
export async function getEntraSettings() {
  const stored = (await getSettings()).entraInference;
  if (parseEntraConfig(stored).state === "invalid") {
    return { enabled: stored?.enabled === true, configurationInvalid: true };
  }
  return pickPublic(stored);
}

/** Every mapping must name a live, ordinary, non-admin API key row. */
async function assertTemplates(groupMappings) {
  const checked = new Map();
  for (const [index, { apiKeyId }] of groupMappings.entries()) {
    if (!checked.has(apiKeyId)) {
      const row = await getApiKeyById(apiKeyId);
      checked.set(apiKeyId, row?.id === apiKeyId && row.isActive === true && row.isAdmin === false &&
        !isApiKeyExpired(row.expiresAt) && isString(row.key) && !/^entra:/i.test(row.key));
    }
    if (!checked.get(apiKeyId)) {
      throw new EntraSettingsError(
        `Group mapping ${index + 1}: the template key must exist, be active, unexpired, non-admin and not an Entra per-person key`,
        ["groupMappings"],
      );
    }
  }
}

/**
 * Replace the whole Entra config, leaving every other setting untouched.
 * `enabled` is required. Unknown fields, parser-invalid values (enabled or not)
 * and an empty `allowedClientIds` list (it would admit no client; omit it to
 * allow any) are rejected. Template rows are checked whenever the result is
 * enabled or the mappings change, so an operator can always switch Entra off
 * after a template was revoked. Only mapping IDs are stored, never key secrets.
 *
 * @param {unknown} raw
 * @returns {Promise<object>} the stored public config
 * @throws {EntraSettingsError}
 */
export async function updateEntraSettings(raw) {
  if (!isRecord(raw) || !isBoolean(raw.enabled)) {
    throw new EntraSettingsError("Invalid Entra settings: enabled must be true or false", ["enabled"]);
  }
  const parsed = parseEntraConfig(raw);
  if (parsed.state === "invalid") {
    throw new EntraSettingsError(`Invalid Entra settings: ${parsed.errors.join(", ")}`, parsed.errors);
  }
  if (raw.allowedClientIds?.length === 0) {
    throw new EntraSettingsError("Invalid Entra settings: omit allowedClientIds instead of sending an empty list", ["allowedClientIds"]);
  }
  const next = pickPublic(raw);
  if (next.groupMappings) {
    const stored = next.enabled ? undefined : (await getSettings()).entraInference?.groupMappings;
    if (next.enabled || JSON.stringify(stored) !== JSON.stringify(next.groupMappings)) {
      await assertTemplates(next.groupMappings);
    }
  }
  await updateSettings({ entraInference: next });
  return next;
}
