// Protocol adapted from decolua/9router src/shared/services/checkinProviders.js,
// PR #4937 frozen head 15033ed69e2ad74de82e7b5e033de10dbd3f790c (MIT).
import { isString, isNumber, isBoolean, isRecord } from "../../../src/shared/utils/typeChecks.js";
import { proxyAwareFetch } from "../../utils/proxyFetch.js";

const hosts = Object.freeze({
  "codebuddy-cn": "https://copilot.tencent.com",
  "codebuddy-intl": "https://www.codebuddy.ai",
  qoder: "https://openapi.qoder.sh",
  "qoder-cn": "https://openapi.qoder.com.cn",
  minimax: "https://agent.minimax.cn",
});
export const LIMITS = Object.freeze({ timeoutMs: 10000, bodyBytes: 65536 });
export const unsupported = Object.freeze({
  cline: "Cline does not support daily check-in (no check-in endpoint upstream)",
  workbuddy: "WorkBuddy does not support daily check-in (no check-in endpoint upstream)",
  raccoon: "Raccoon Work does not support daily check-in (credits are granted server-side)",
});
export const supportedProviders = Object.freeze(Object.keys(hosts));
const result = (kind) => ({ kind, message: {
  unknown: "Check-in outcome is unknown; do not replay automatically.",
  failed: "Check-in request failed.", inactive: "No claimable activity.",
  unsupported: "Provider check-in is unsupported.",
}[kind] || "Check-in status confirmed." });
const number = (v) => (isNumber(v) || (isString(v) && v.trim())) && Number.isFinite(Number(v)) ? Number(v) : undefined;
const record = (v) => isRecord(v);
const credit = (v) => number(v) >= 0 ? { credit: number(v) } : {};

/** One explicit probe or claim. Uses existing decrypted connection fields; never saves credentials.
 * ctx: {signal, proxyOptions, timezoneId, fetchImpl?}. fetchImpl is a trusted test transport.
 * Unknown dispatch/read results contain no credit and must never be automatically replayed.
 */
export async function providerCheckin(provider, connection, mode = "probe", ctx = {}) {
  if (!Object.hasOwn(hosts, provider)) return result("unsupported");
  if (!["probe", "claim"].includes(mode)) return result("failed");
  const token = connection?.accessToken || (provider === "minimax" ? connection?.apiKey : "");
  if (!isString(token) || !token || /[\r\n]/.test(token)) return result("failed");
  const psd = connection.providerSpecificData || {};
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  const proxy = ctx.proxyOptions;
  if (proxy?.vercelRelayUrl) return result("failed");
  const strict = proxy?.enabled === true || proxy?.connectionProxyEnabled === true || proxy?.strictProxy === true;
  const proxyOptions = strict ? { ...proxy, strictProxy: true } : proxy;
  const controller = new AbortController();
  const abort = () => controller.abort();
  ctx.signal?.addEventListener("abort", abort, { once: true });
  if (ctx.signal?.aborted) abort();
  const timer = setTimeout(abort, LIMITS.timeoutMs);
  let dispatched = false;
  // Race transport AND body reads: even a stalled injected transport cannot hold the caller.
  let rejectAbort;
  const aborted = new Promise((_, reject) => { rejectAbort = () => reject(new Error("aborted")); });
  controller.signal.addEventListener("abort", rejectAbort, { once: true });
  const request = async (path, method) => {
    if (controller.signal.aborted) throw new Error("aborted");
    if (method === "POST" && (path.includes("/claim") || path.endsWith("/daily-checkin"))) dispatched = true;
    const init = { method, headers, redirect: "error", noTransportReplay: true, signal: controller.signal };
    if (method === "POST") init.body = "{}";
    const response = await Promise.race([(ctx.fetchImpl || proxyAwareFetch)(hosts[provider] + path, init, proxyOptions), aborted]);
    if (response.redirected) throw new Error("redirect");
    if ([401, 403].includes(response.status)) { void response.body?.cancel().catch(() => {}); return { rejected: true }; }
    const reader = response.body?.getReader();
    if (!reader) throw new Error("body");
    const chunks = []; let size = 0;
    try {
      while (true) {
        const { done, value } = await Promise.race([reader.read(), aborted]);
        if (done) break;
        size += value.byteLength;
        if (size > LIMITS.bodyBytes) throw new Error("size");
        chunks.push(value);
      }
    } finally { void reader.cancel().catch(() => {}); }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    const body = JSON.parse(new TextDecoder().decode(bytes));
    if (!record(body)) throw new Error("shape");
    return { body, status: response.status, ok: response.ok };
  };
  try {
    if (provider.startsWith("codebuddy")) {
      Object.assign(headers, { "Content-Type": "application/json", "X-Domain": new URL(hosts[provider]).hostname,
        "X-Product": "SaaS", "X-Product-Code": "codebuddy", "User-Agent": "CodeBuddyIDE/1.106.1" });
      if (psd.domain && psd.domain !== headers["X-Domain"]) return result("failed");
      if (psd.userId) headers["X-User-Id"] = psd.userId;
      if (psd.enterpriseId) { headers["X-Enterprise-Id"] = psd.enterpriseId; headers["X-Tenant-Id"] = psd.enterpriseId; }
      const r = await request(`/v2/billing/meter/${mode === "probe" ? "checkin-activity-status" : "daily-checkin"}`, "POST");
      if (r.rejected) return result("failed");
      const code = number(r.body.code);
      if (mode === "claim" && [200, 400].includes(r.status) && [10001, 1001].includes(code)) return result("already-claimed");
      if (!r.ok) return result(dispatched ? "unknown" : "failed");
      if ([1002, 1003].includes(code)) return result("inactive");
      if (code !== 0 || !record(r.body.data)) return result(dispatched ? "unknown" : "failed");
      if (mode === "claim") return { ...result("claimed"), ...credit(r.body.data.credit) };
      const d = r.body.data;
      if (!isBoolean(d.today_checked_in) || !isBoolean(d.active)) return result("unknown");
      return result(d.today_checked_in ? "already-claimed" : d.active ? "claimable" : "inactive");
    }
    if (provider.startsWith("qoder")) {
      Object.assign(headers, { "User-Agent": "Qoder", "Cosy-ClientType": "10" });
      if (psd.machineId) { headers["Cosy-MachineToken"] = psd.machineId; headers["Cosy-MachineType"] = "5"; }
      const r = await request("/sash/api/v1/me/campaigns", "GET");
      if (r.rejected) return result("failed");
      if (!r.ok || !Array.isArray(r.body.campaigns)) return result("unknown");
      const campaigns = r.body.campaigns.filter(record);
      if (campaigns.some(c => c.actionType === "CLAIM_BENEFIT" && c.claimStatus === "CLAIMED")) return result("already-claimed");
      const c = campaigns.find(c => c.actionType === "CLAIM_BENEFIT" && c.claimStatus === "CLAIMABLE" && isString(c.campaignId) && c.campaignId.length > 0);
      if (!c) return result("inactive");
      if (mode === "probe") return result("claimable");
      headers["Content-Type"] = "application/json";
      const claim = await request(`/sash/api/v1/me/campaigns/${encodeURIComponent(c.campaignId)}/claim`, "POST");
      if (claim.rejected) return result("failed");
      if (!claim.ok) return result("unknown");
      if (claim.body.replayed === true) return result("already-claimed");
      const d = record(claim.body.data) ? claim.body.data : claim.body;
      if (number(d.benefit?.amount) === undefined) return result("unknown");
      return { ...result("claimed"), ...credit(d.benefit.amount) };
    }
    const zone = ctx.timezoneId;
    if (!isString(zone) || zone.length > 100) return result("failed");
    new Intl.DateTimeFormat("en", { timeZone: zone }).format();
    const r = await request(`/minimax-cloud/api/v1/signin/${mode === "probe" ? "status" : "claim"}?timezone_id=${encodeURIComponent(zone)}`, mode === "probe" ? "GET" : "POST");
    if (r.rejected) return result("failed");
    if (!r.ok) return result(dispatched ? "unknown" : "failed");
    if (r.body.base_resp && number(r.body.base_resp.status_code) !== 0) return result("failed");
    const d = record(r.body.data) ? r.body.data : r.body;
    if (mode === "claim") {
      if (number(d.claim_result) === 2) return result("already-claimed");
      return number(d.claim_result) === 1 ? { ...result("claimed"), ...credit(d.points) } : result("unknown");
    }
    const today = d.panel?.days?.find(day => day?.isToday === true);
    return result(number(today?.status) === 3 ? "already-claimed" : number(today?.status) === 2 ? "claimable" : "unknown");
  } catch { return result(dispatched ? "unknown" : "failed"); }
  finally {
    clearTimeout(timer);
    ctx.signal?.removeEventListener("abort", abort);
    controller.signal.removeEventListener("abort", rejectAbort);
  }
}
