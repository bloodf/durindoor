import { isRecord, isString } from "@/shared/utils/typeChecks.js";

/**
 * Account providers that can be checked in.
 *
 * Mirrors the supported provider ids of the frozen check-in adapters
 * (`open-sse/services/providerCheckin/adapters.js`, from decolua/9router #4937,
 * frozen head 15033ed69e2ad74de82e7b5e033de10dbd3f790c) with the MiniMax
 * API-key provider replaced by the CN account-only `minimax-code` id: the
 * staged MiniMax wire adapter is a CN account transport, never an API-key
 * provider.
 *
 * The list is spelled out here on purpose. Importing the adapter module would
 * pull a network-bearing transport into the settings schema, which must stay
 * free of provider transports.
 * `tests/unit/provider-checkin-config-4937.test.js` proves this list equals
 * the adapter-derived set.
 */
export const CHECKIN_ACCOUNT_PROVIDERS = Object.freeze([
  "codebuddy-cn",
  "codebuddy-intl",
  "qoder",
  "qoder-cn",
  "minimax-code",
]);

/** The inert configuration: check-in never runs unless an operator opts in. */
export const DISABLED = Object.freeze({ enabled: false, selections: [] });

/**
 * Strict opt-in boundary for the dedicated check-in settings.
 *
 * Returns the normalized configuration, or null when the value is malformed.
 * Imported, default, or malformed settings remain inert.
 *
 * @param {unknown} value
 * @returns {{ enabled: boolean, selections: { provider: string, accountId: string }[], timezoneId?: string } | null}
 */
export function validateCheckinConfig(value) {
  if (!isRecord(value) ||
      Object.keys(value).some(k => !["enabled", "selections", "timezoneId"].includes(k)) ||
      ![true, false].includes(value.enabled) || !Array.isArray(value.selections) || value.selections.length > 100) return null;
  const selections = []; const seen = new Set();
  for (const row of value.selections) {
    if (!isRecord(row) || Object.keys(row).some(k => !["provider", "accountId"].includes(k)) ||
        !CHECKIN_ACCOUNT_PROVIDERS.includes(row.provider) || !isString(row.accountId) ||
        !row.accountId.length || row.accountId.length > 256 || /[\x00-\x1f]/.test(row.accountId)) return null;
    const key = JSON.stringify([row.provider, row.accountId]);
    if (seen.has(key)) return null;
    seen.add(key); selections.push({ provider: row.provider, accountId: row.accountId });
  }
  if (value.enabled && !selections.length) return null;
  if (value.timezoneId !== undefined || selections.some(s => s.provider === "minimax-code")) {
    if (!isString(value.timezoneId) || value.timezoneId.length > 100) return null;
    try { new Intl.DateTimeFormat("en", { timeZone: value.timezoneId }).format(); } catch { return null; }
  }
  const config = { enabled: value.enabled, selections };
  if (value.timezoneId) config.timezoneId = value.timezoneId;
  return config;
}

/**
 * The effective check-in configuration of a settings row.
 *
 * A missing or malformed stored value stays disabled, so an imported or
 * partially written row can never enable a dispatch.
 *
 * @param {unknown} settings
 * @returns {{ enabled: boolean, selections: { provider: string, accountId: string }[], timezoneId?: string }}
 */
export function currentCheckinConfig(settings) {
  return validateCheckinConfig(settings?.autoCheckin) || DISABLED;
}
