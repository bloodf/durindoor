import { isString, isRecord } from "../../shared/utils/typeChecks.js";
import { supportedProviders } from "../../../open-sse/services/providerCheckin/adapters.js";
// The staged MiniMax wire adapter is CN account-only, never an API-key provider.
const accountProviders = supportedProviders.filter(provider => provider !== "minimax").concat("minimax-code");
export const DISABLED = Object.freeze({ enabled: false, selections: [] });
/** Strict opt-in boundary; imported/default/malformed settings remain inert. */
export function validateCheckinConfig(value) {
  if (!isRecord(value) ||
      Object.keys(value).some(k => !["enabled", "selections", "timezoneId"].includes(k)) ||
      ![true, false].includes(value.enabled) || !Array.isArray(value.selections) || value.selections.length > 100) return null;
  const selections = []; const seen = new Set();
  for (const row of value.selections) {
    if (!isRecord(row) || Object.keys(row).some(k => !["provider", "accountId"].includes(k)) ||
        !accountProviders.includes(row.provider) || !isString(row.accountId) ||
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
export function currentCheckinConfig(settings) {
  return validateCheckinConfig(settings?.autoCheckin) || DISABLED;
}
