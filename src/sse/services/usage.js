/**
 * App binding of the open-sse usage runtime (`UsageRuntime` in
 * `open-sse/services/usage.js`) to the real persistence (#2255/#2314).
 *
 * Callback boundary: open-sse never imports app storage. This module binds
 *   - getUsageHistory({ provider, connectionId, startDate }) -> usage history rows
 *   - getSensenovaUsage(connection, proxyOptions) -> ONE stable SenseNova reader
 *     whose readConnection/swap callbacks hit the DB and return the CAS result
 *     (including `applied`) unchanged.
 * Callers pass `usageRuntime` as `options.runtime`; nothing registers it globally.
 *
 * The SenseNova reader owns the single-flight map and the memory rotations that
 * keep a consumed refresh token recoverable, so it must never be built per
 * request. It is cached on globalThis so separately bundled route modules (and
 * dev hot reloads) still share one instance in the process.
 *
 * DB members are wrappers that look up their target at call time, so loading
 * this module opens nothing.
 *
 * @module src/sse/services/usage
 */
import * as localDb from "@/lib/localDb";
import { createSensenovaUsage } from "open-sse/services/usage/sensenova.js";

const SENSENOVA_INSTANCE = Symbol.for("durindoor.usage.sensenova");

function sensenovaUsage() {
  globalThis[SENSENOVA_INSTANCE] ??= createSensenovaUsage({
    readConnection: (id) => localDb.getProviderConnectionById(id),
    swap: (id, expected, next) => localDb.compareAndSwapProviderSpecificData(id, expected, next)
  });
  return globalThis[SENSENOVA_INSTANCE];
}

/** @type {Readonly<import("open-sse/services/usage.js").UsageRuntime>} */
export const usageRuntime = Object.freeze({
  getUsageHistory: async (filter) => {
    const { getUsageHistory } = await import("@/lib/db/repos/usageRepo.js");
    return getUsageHistory(filter);
  },
  getSensenovaUsage: (connection, proxyOptions = null) => sensenovaUsage().getSensenovaUsage(connection, proxyOptions)
});
