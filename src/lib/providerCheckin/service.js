import { isString, isNumber, isRecord } from "../../shared/utils/typeChecks.js";
import { createHash } from "node:crypto";
import { createCheckinController } from "../../../open-sse/services/providerCheckin/controller.js";
import { proxyAwareFetch } from "../../../open-sse/utils/proxyFetch.js";
import { getProviderConnectionById, getSettings } from "../localDb.js";
import { resolveConnectionProxyConfig } from "../network/connectionProxy.js";
import { currentCheckinConfig } from "./config.js";
import { withinDeadline } from "./deadline.js";

/** Existing DB decrypts connection rows. Match both id and regional provider;
 * there is no caller-supplied credential, proxy, refresh, or ownership override.
 */
export async function selectedAccounts(config) {
  const accounts = [];
  for (const selection of config.selections) {
    const row = await getProviderConnectionById(selection.accountId);
    if (!row || row.id !== selection.accountId || row.provider !== selection.provider || row.isActive !== true) continue;
    // Frozen MiniMax endpoint is agent.minimax.cn. Never send global/API keys,
    // or an account whose existing session-dispatch guard is disabled, there.
    if (row.provider === "minimax-code" && (row.providerSpecificData?.region !== "cn" || row.providerSpecificData?.enableSessionDispatch !== true)) continue;
    const token = row.accessToken;
    if (!isString(token) || !token.length || token.length > 16384 || /[\r\n]/.test(token)) continue;
    const metadata = row.providerSpecificData;
    if (metadata !== undefined && (!isRecord(metadata))) continue;
    if (["machineId", "userId", "enterpriseId", "domain"].some(field => {
      const value = metadata?.[field];
      return value !== undefined && (!isString(value) && !isNumber(value) || String(value).length > 4096 || /[\x00-\x1f\x7f]/.test(String(value)));
    })) continue;
    const proxyOptions = await resolveConnectionProxyConfig(row.providerSpecificData || {});
    if (proxyOptions?.source === "error" || proxyOptions?.vercelRelayUrl) continue;
    accounts.push({ ...row, provider: row.provider === "minimax-code" ? "minimax" : row.provider, proxyOptions });
  }
  return accounts;
}

/** Explicit request lifetime only. Bootstrap must own a separate controller via
 * createCheckinController; configure(saved config) starts it, stop() cancels it.
 * Importing this adapter never starts that lifecycle. Every outbound step checks
 * current persisted opt-in again, including between a probe and a claim.
 */
export async function runCheckinAction(config, mode, store, signal) {
  const fingerprint = JSON.stringify(config);
  const cancellation = new AbortController();
  signal = AbortSignal.any([signal, cancellation.signal]);
  const stillEnabled = async () => {
    if (signal.aborted || JSON.stringify(currentCheckinConfig(await withinDeadline(getSettings))) !== fingerprint) throw new Error("Check-in cancelled");
  };
  // Request-scoped cancellation only; never installed by import/default/GET.
  let checking = false;
  const monitor = setInterval(async () => {
    if (checking) return;
    checking = true;
    try { await stillEnabled(); } catch { cancellation.abort(); }
    finally { checking = false; }
  }, 100);
  let accountSnapshot;
  const snapshot = accounts => createHash("sha256").update(JSON.stringify(accounts)).digest("hex");
  const assertAccounts = async () => {
    if (snapshot(await withinDeadline(() => selectedAccounts(config))) !== accountSnapshot) throw new Error("Check-in cancelled");
  };
  const controller = createCheckinController({
    getAccounts: async () => {
      await stillEnabled();
      const accounts = await selectedAccounts(config);
      accountSnapshot = snapshot(accounts);
      return accounts;
    },
    reserve: async key => { await stillEnabled(); return store.reserve(key); },
    mark: store.mark,
    // Explicit API actions have no background scheduler ownership.
    schedule: () => undefined, unschedule: () => {},
    transport: { fetchImpl: async (...args) => {
      await stillEnabled(); await assertAccounts();
      const response = await proxyAwareFetch(...args);
      try { await stillEnabled(); await assertAccounts(); } catch (error) { void response.body?.cancel().catch(() => {}); throw error; }
      return response;
    } },
  });
  const stop = () => controller.stop();
  signal.addEventListener("abort", stop, { once: true });
  try {
    if (signal.aborted) return [];
    controller.configure({ ...config, selections: config.selections.map(s => ({ ...s, provider: s.provider === "minimax-code" ? "minimax" : s.provider })) });
    return (await controller.run({ mode, signal })).map(result => result.provider === "minimax" ? { ...result, provider: "minimax-code" } : result);
  } finally { clearInterval(monitor); signal.removeEventListener("abort", stop); controller.stop(); }
}
