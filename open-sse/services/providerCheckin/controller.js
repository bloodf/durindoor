import { isString } from "../../../src/shared/utils/typeChecks.js";
import { createHash } from "node:crypto";
import { providerCheckin, supportedProviders } from "./adapters.js";

/** Provider day: UTC+8 except MiniMax's explicitly supplied IANA timezone. */
export function checkinDay(provider, now, timezoneId) {
  if (provider !== "minimax") return new Date(now + 8 * 3600000).toISOString().slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezoneId, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
}

/** Inert, single-owner controller. No global state or timers until configure opt-in.
 * Dependencies: getAccounts() -> <=100 existing decrypted rows {id,provider,...};
 * reserve(key) -> atomic durable boolean (false if already reserved), mark(key,kind).
 * reserve MUST persist before dispatch, never expire unknown reservations automatically,
 * and serialize across all controllers/processes. mark records only proved success.
 * Both must be bounded promises. No storage or credential format is introduced here.
 * configure(checkinOptions) explicitly opts in; checkinOptions are nested controller
 * options owned by this instance, not top-level global settings
 * run({mode:'probe'|'claim',signal}), stop(), status(); caller owns authentication.
 */
export function createCheckinController({ getAccounts, reserve, mark, now = Date.now, transport = {},
  schedule = setTimeout, unschedule = clearTimeout }) {
  let controllerOptions = { enabled: false, selections: [] };
  let timer; let active; let busy = false; let generation = 0;
  const known = new Set();
  const bounded = async (fn) => {
    let timeout;
    try {
      return await Promise.race([Promise.resolve().then(fn), new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("dependency timeout")), 10000);
      })]);
    } finally { clearTimeout(timeout); }
  };
  const stop = () => {
    controllerOptions = { enabled: false, selections: [] }; generation++;
    if (timer !== undefined) unschedule(timer);
    timer = undefined; active?.abort();
  };
  const run = async ({ mode = "claim", signal } = {}) => {
    if (busy || !controllerOptions.enabled || !controllerOptions.selections.length) return [];
    if (!["probe", "claim"].includes(mode)) return [];
    busy = true;
    const version = generation;
    active = new AbortController();
    const abort = () => active?.abort();
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    const output = [];
    try {
      const accounts = await bounded(getAccounts);
      if (!Array.isArray(accounts) || accounts.length > 100) return [];
      for (const selection of controllerOptions.selections) {
        if (version !== generation || active.signal.aborted) break;
        const matches = accounts.filter(a => a.id === selection.accountId && a.provider === selection.provider && a.isActive !== false);
        if (matches.length !== 1) continue;
        const account = matches[0];
        const day = checkinDay(account.provider, now(), controllerOptions.timezoneId);
        const key = createHash("sha256").update(JSON.stringify([account.provider, account.id, day, account.provider === "minimax" ? controllerOptions.timezoneId : "UTC+8"])).digest("hex");
        if (mode === "claim") {
          if (known.has(key) || known.size >= 10000) continue;
          // Fence before dispatch. A failed mark cannot make a claim replayable.
          if (!await bounded(() => reserve(key))) continue;
          known.add(key);
        }
        if (version !== generation || active.signal.aborted) break;
        const outcome = await providerCheckin(account.provider, account, mode, {
          ...transport, timezoneId: controllerOptions.timezoneId, signal: active.signal,
          proxyOptions: account.proxyOptions,
        });
        output.push({ provider: account.provider, ...outcome });
        if (mode === "claim" && ["claimed", "already-claimed"].includes(outcome.kind)) await bounded(() => mark(key, outcome.kind));
      }
    } catch { output.push({ kind: "failed", message: "Check-in controller unavailable." }); }
    finally { signal?.removeEventListener("abort", abort); active = undefined; busy = false; }
    return output;
  };
  const arm = (version) => {
    timer = schedule(async () => {
      timer = undefined;
      if (version !== generation) return;
      await run();
      if (version === generation && controllerOptions.enabled) arm(version);
    }, 60000);
  };
  return {
    run, stop,
    status: () => ({ enabled: controllerOptions.enabled, running: busy, scheduled: timer !== undefined }),
    /**
     * Applies nested controller options to this controller instance only.
     * `checkinOptions` are local controller options, not top-level global settings:
     * they are never read from or written to the settings store.
     * @param {{enabled?: boolean, selections?: Array<{provider: string, accountId: string}>, timezoneId?: string}} checkinOptions
     */
    configure(checkinOptions = {}) {
      stop();
      if (checkinOptions.enabled !== true || !Array.isArray(checkinOptions.selections) || !checkinOptions.selections.length || checkinOptions.selections.length > 100) return;
      const selections = checkinOptions.selections.filter(s => supportedProviders.includes(s?.provider) && isString(s.accountId) && s.accountId.length > 0 && s.accountId.length <= 256);
      if (!selections.length) return;
      if (selections.some(s => s.provider === "minimax")) {
        try { if (!checkinOptions.timezoneId) return; new Intl.DateTimeFormat("en", { timeZone: checkinOptions.timezoneId }).format(); } catch { return; }
      }
      controllerOptions = { enabled: true, selections: selections.map(s => ({ provider: s.provider, accountId: s.accountId })), timezoneId: checkinOptions.timezoneId };
      arm(generation);
    },
  };
}
