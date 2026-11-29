import { isRecord, isString, isBoolean } from "@/shared/utils/typeChecks";
import { badRequest, reply } from "../http.js";

const COLLECTION = "checkin.config";
const DEMO_ACCOUNT = { provider: "qoder", accountId: "demo-checkin-qoder" };

// Demo-only state. These handlers never contact a provider or start a scheduler.
export default function register(router, { store }) {
  store.define(COLLECTION, () => ({ enabled: false, selections: [] }));
  const claimed = new Set();
  router.get("/api/checkin", () => ({ config: store.get(COLLECTION), lifecycle: "stopped" }));
  router.patch("/api/checkin", ({ body }) => {
    if (!isRecord(body) || !isBoolean(body.enabled) || !Array.isArray(body.selections) ||
        Object.keys(body).some(key => !["enabled", "selections", "timezoneId"].includes(key)) ||
        body.selections.length > 1 || (body.enabled && !body.selections.length) ||
        body.selections.some(row => !isRecord(row) || Object.keys(row).length !== 2 ||
          row.provider !== DEMO_ACCOUNT.provider || row.accountId !== DEMO_ACCOUNT.accountId)) {
      return badRequest("Invalid check-in configuration");
    }
    if (body.timezoneId !== undefined) {
      if (!isString(body.timezoneId) || !body.timezoneId.length) return badRequest("Invalid check-in configuration");
      try { new Intl.DateTimeFormat("en", { timeZone: body.timezoneId }).format(); }
      catch { return badRequest("Invalid check-in configuration"); }
    }
    const config = structuredClone(body);
    store.set(COLLECTION, config);
    return { config };
  });
  router.post("/api/checkin", ({ body }) => {
    if (!isRecord(body) || Object.keys(body).length !== 1 || !["probe", "claim"].includes(body.mode)) return badRequest("Invalid check-in action");
    const config = store.get(COLLECTION);
    if (!config.enabled) return reply({ error: "Check-in disabled" }, { status: 409 });
    return { results: config.selections.map(({ provider, accountId }) => {
      const prior = claimed.has(accountId);
      if (body.mode === "claim") claimed.add(accountId);
      return { provider, kind: prior ? "already-claimed" : body.mode === "probe" ? "claimable" : "claimed", message: "Demo result only. No provider request was sent." };
    }) };
  });
}
