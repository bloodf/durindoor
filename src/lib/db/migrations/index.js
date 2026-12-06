// Migration registry — append new entries when schema changes.
// Each migration: { version: number, name: string, up(db): void }
// Versions MUST be unique. The runner applies every version missing from the
// recorded `appliedMigrations` set, so a lower version merged later still runs;
// keep each `up` safe to run after higher versions.
import m001 from "./001-initial.js";
import m002 from "./002-mcp-gateway.js";
import m003 from "./003-mcp-grant-tools.js";
import m004 from "./004-daily-token-limit.js";
import m005 from "./005-api-key-expiry.js";
import m006 from "./006-api-key-policy.js";
import m007 from "./007-provider-quota-snapshots.js";
import m008 from "./008-quota-reservations.js";
import m009 from "./009-encrypt-credentials.js";
import m010 from "./010-token-saver-events.js";
import m011 from "./011-model-capability-overrides.js";
import m012 from "./012-mcp-provider-connection.js";
import m013 from "./013-combo-invariant.js";
import m014 from "./014-api-key-provider-connections.js";
import m015 from "./015-combo-members.js";
import m016 from "./016-combo-capabilities.js";
import m017 from "./017-connection-groups.js";
import m018 from "./018-api-key-groups.js";
import m020 from "./020-token-saver-aggregates.js";
import m021 from "./021-usage-last-seen.js";
import m022 from "./022-token-saver-daily.js";
import m023 from "./023-usage-latency.js";
import m024 from "./024-usage-history-api-key-index.js";
import m025 from "./025-proxy-timeline.js";
import m026 from "./026-usage-unknown-cost.js";
import m027 from "./027-api-key-admin-scope.js";
import m028 from "./028-usage-unknown-cost-repair.js";
import m030 from "./030-usage-history-api-key-id.js";
import m031 from "./031-usage-session-attribution.js";
import m032 from "./032-session-capture.js";
import m033 from "./033-usage-history-api-key-id-backfill.js";

import m034 from "./034-usage-last-seen-key-identity.js";
import m035 from "./035-usage-daily-key-identity.js";

import m036 from "./036-stop-raw-usage-api-keys.js";
import m037 from "./037-usage-daily-rollups.js";
import m038 from "./038-antigravity-rotation.js";
import m039 from "./039-combo-custom-prompt.js";
import m040 from "./040-passkeys.js";
import m041 from "./041-entra-principals.js";
import m042 from "./042-usage-cache-read-completeness.js";

export const MIGRATIONS = [m001, m002, m003, m004, m005, m006, m007, m008, m009, m010, m011, m012, m013, m014, m015, m016, m017, m018, m020, m021, m022, m023, m024, m025, m026, m027, m028, m030, m031, m032, m033, m034, m035, m036, m037, m038, m039, m040, m041, m042].sort(
  (a, b) => a.version - b.version
);

export function latestVersion() {
  return MIGRATIONS.length ? MIGRATIONS[MIGRATIONS.length - 1].version : 0;
}
