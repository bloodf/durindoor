import { isRecord } from "@/shared/utils/typeChecks.js";
import { isOperatorRequest, hasValidCliToken, originPresentAndSame } from "@/dashboardGuard";
import { requireSameOrigin } from "@/lib/auth/requireSameOrigin.js";
import { getSettings, updateSettings } from "@/lib/localDb";
import { DATA_DIR } from "@/lib/dataDir.js";
import { currentCheckinConfig, validateCheckinConfig } from "@/lib/providerCheckin/config.js";
import { selectedAccounts, runCheckinAction } from "@/lib/providerCheckin/service.js";
import { createReservationStore } from "@/lib/providerCheckin/reservations.js";

import { withinDeadline } from "@/lib/providerCheckin/deadline.js";

export const runtime = "nodejs";
const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
async function authorize(request, mutate = false) {
  if (!await isOperatorRequest(request)) return reply({ error: "Unauthorized" }, 401);
  if (mutate) return requireSameOrigin(request, { allowCliToken: hasValidCliToken, isSameOrigin: originPresentAndSame });
  return null;
}
async function readBody(request) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new Error("Invalid body");
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Invalid body");
  let timer; let bytes = 0; const chunks = [];
  try {
    return await Promise.race([(async () => {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 32768) throw new Error("Invalid body");
        chunks.push(Buffer.from(value));
      }
      const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (!isRecord(value)) throw new Error("Invalid body");
      return value;
    })(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Invalid body")), 2000); })]);
  } finally { clearTimeout(timer); void reader.cancel().catch(() => {}); }
}
export async function GET(request) {
  try {
    const denial = await authorize(request); if (denial) return denial;
    return reply({ config: currentCheckinConfig(await getSettings()), lifecycle: "stopped" });
  } catch { return reply({ error: "Check-in unavailable" }, 503); }
}
export async function PATCH(request) {
  try {
    const denial = await authorize(request, true); if (denial) return denial;
    let config;
    try { config = validateCheckinConfig(await readBody(request)); } catch { /* Fixed validation error below. */ }
    if (!config) return reply({ error: "Invalid check-in settings" }, 400);
    // Validate eligibility through the existing connection and effective proxy APIs.
    if (config.enabled && (await withinDeadline(() => selectedAccounts(config))).length !== config.selections.length) return reply({ error: "Ineligible check-in selection" }, 400);
    await withinDeadline(() => updateSettings({ autoCheckin: config }));
    return reply({ config });
  } catch { return reply({ error: "Check-in unavailable" }, 503); }
}
export async function POST(request) {
  try {
    const denial = await authorize(request, true); if (denial) return denial;
    let body;
    try { body = await readBody(request); } catch { return reply({ error: "Invalid check-in action" }, 400); }
    if (Object.keys(body).length !== 1 || !["probe", "claim"].includes(body.mode)) return reply({ error: "Invalid check-in action" }, 400);
    const config = currentCheckinConfig(await getSettings());
    if (!config.enabled) return reply({ error: "Check-in disabled" }, 409);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15000)]);
    const store = createReservationStore(DATA_DIR);
    const results = await withinDeadline(() => store.runExclusive(() => runCheckinAction(config, body.mode, store, signal)), 20000);
    return reply({ results });
  } catch { return reply({ error: "Check-in unavailable" }, 503); }
}
