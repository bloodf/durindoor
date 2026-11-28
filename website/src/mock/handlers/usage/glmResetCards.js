import { isString } from "@/shared/utils/typeChecks.js";
import { reply } from "../../http.js";

const CONNECTIONS = "providers.connections";
const CARDS = "usage.glmResetCards";
// Browser-local synthetic fixtures only. Controls are per account so an unhappy
// path in one modal cannot affect another. No provider request or real credit use.
export const GLM_RESET_DEMO_CONTROLS = "usage.glmResetCards.controls";
const unknown = "Reset outcome is unknown. Refresh inventory and check the Z.ai dashboard before using another card.";
const failure = (code, error, status, uncertain = false) => reply({ reset: false, uncertain, code, error }, { status, headers: { "Cache-Control": "no-store" } });
const eligible = (card) => ["FIVE_HOUR", "WEEK"].includes(card?.type) &&
  (Number.isSafeInteger(card.recordId) || (isString(card.recordId) && card.recordId.trim())) &&
  Number.isFinite(Date.parse(card.expiresAt)) && Date.parse(card.expiresAt) > Date.now();

export default function registerGlmResetCards(router, { store }) {
  store.define(CARDS, () => ({}));
  store.define(GLM_RESET_DEMO_CONTROLS, () => ({}));
  const connection = (id) => store.find(CONNECTIONS, id);
  const controls = (id) => store.get(GLM_RESET_DEMO_CONTROLS)?.[id] || {};
  const cardsFor = (id) => {
    const all = store.get(CARDS) || {};
    if (Object.hasOwn(all, id)) return all[id];
    const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
    const cards = [{ recordId: `demo-${id}-five-hour`, type: "FIVE_HOUR", expiresAt }, { recordId: `demo-${id}-week`, type: "WEEK", expiresAt }];
    store.set(CARDS, { ...all, [id]: cards });
    return cards;
  };
  router.get("/api/usage/:connectionId/glm-reset-cards", ({ params }) => {
    const id = params.connectionId, account = connection(id);
    if (!account) return reply({ error: "Connection not found.", code: "not_found" }, { status: 404 });
    if (account.provider !== "glm") return reply({ error: "Reset-card inventory is only available for international GLM.", code: "unsupported_provider" }, { status: 400 });
    if (controls(id).inventoryError) return reply({ error: "Could not load GLM reset-card inventory.", code: "internal_error" }, { status: 500 });
    const cards = cardsFor(id).filter(eligible).sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt));
    return reply({ availableCount: cards.length, cards }, { headers: { "Cache-Control": "no-store" } });
  });
  router.post("/api/usage/:connectionId/glm-reset-cards/redeem", ({ params, body }) => {
    const id = params.connectionId, account = connection(id);
    if (!body || Array.isArray(body) || Object.keys(body).some((key) => !["recordId", "type"].includes(key)) ||
        !(Number.isSafeInteger(body.recordId) || (isString(body.recordId) && body.recordId.trim() && body.recordId.length <= 512)) ||
        !["FIVE_HOUR", "WEEK"].includes(body.type)) return failure("invalid_card", "Select a valid GLM reset card.", 400);
    if (!account) return failure("not_found", "Connection not found.", 404);
    if (account.provider !== "glm") return failure("unsupported_provider", "Reset cards require international GLM.", 400);
    const cards = cardsFor(id);
    const selected = cards.find((card) => card.recordId === body.recordId && card.type === body.type && eligible(card));
    if (!selected) return failure("unavailable_card", "Selected card is unavailable or expired. Refresh inventory.", 409);
    if (controls(id).outcome === "denied") return failure("unauthorized", "Operator authorization required.", 403);
    // Simulate one possible lost-response outcome: the synthetic card disappears.
    // A repeated POST never consumes another card or reports fabricated success.
    store.set(CARDS, { ...store.get(CARDS), [id]: cards.filter((card) => card !== selected) });
    if (controls(id).outcome === "unknown") return failure("unknown_outcome", unknown, 502, true);
    return reply({ reset: true, uncertain: false }, { headers: { "Cache-Control": "no-store" } });
  });
}
