/**
 * Guards shared by whole-database backup import (`importDb`) and selective
 * transfer import (`importSelectiveDb`).
 *
 * Invariants:
 * - Antigravity recovery credentials and refresh leases are process/install
 *   local rotation state. No portable payload may carry them; both import
 *   paths reject such payloads before reading or writing the database.
 * - Duplicate secret-bearing values (API keys) are reported without echoing
 *   the secret when `revealDuplicate: false`.
 *
 * Transfer modules import repos/driver/helpers directly and never the public
 * `src/lib/db/index.js` barrel, so the barrel stays a pure facade with no cycle.
 */
import { isString } from "../../../shared/utils/typeChecks.js";

export const ANTIGRAVITY_IMPORT_FORBIDDEN_KEYS = Object.freeze([
  "antigravityRecoveryCredentials",
  "antigravityRefreshLeases",
]);

export function rejectAntigravityRotationPayload(payload) {
  for (const key of ANTIGRAVITY_IMPORT_FORBIDDEN_KEYS) {
    if (payload && Object.hasOwn(payload, key)) {
      throw new Error("Database import cannot carry Antigravity recovery or lease rows");
    }
  }
}

export function assertUniqueNonEmpty(rows, field, label, { revealDuplicate = true } = {}) {
  const seen = new Set();
  for (const row of rows) {
    const value = row?.[field];
    if (!isString(value) || !value.trim()) {
      throw new Error(`${label} ${field} must be a non-empty string`);
    }
    if (seen.has(value)) {
      throw new Error(revealDuplicate ?
      `Duplicate ${label} ${field}: ${value}` :
      `Duplicate ${label} ${field}`);
    }
    seen.add(value);
  }
  return seen;
}

