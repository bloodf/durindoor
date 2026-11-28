import { canAccessManagementApi, isOperatorRequest } from "@/dashboardGuard";
import { originAbsentOrSame } from "@/lib/auth/requestOrigin";
import { getProviderConnectionById } from "@/lib/localDb";
import { resolveConnectionProxyConfig } from "@/lib/network/connectionProxy";
import { connectionCredential } from "open-sse/services/quota/providerHelpers.js";
import { getGlmResetCards, GlmResetCardsError } from "open-sse/services/usage/glmResetCards.js";
import { redeemGlmResetCard } from "open-sse/services/usage/glmResetCardRedemption.js";
import { isString } from "@/shared/utils/typeChecks.js";

const inFlight = new Set();
const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const failure = (code, error, status) => json({ reset: false, uncertain: code === "unknown_outcome", code, error }, status);

/** Operator-only consuming boundary. Re-read the selected account's inventory;
 * never accept a client URL, credential, expiry, proxy or refresh instruction. */
export async function POST(request, { params }) {
  let lock;
  try {
    if (!originAbsentOrSame(request) || request.headers.get("sec-fetch-site") === "cross-site") return failure("cross_origin", "Cross-origin request rejected.", 403);
    if (!(await isOperatorRequest(request)) || !(await canAccessManagementApi(request))) return failure("unauthorized", "Operator authorization required.", 403);
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return failure("invalid_body", "Expected a JSON card selection.", 400);
    let body;
    try { body = await request.json(); } catch { return failure("invalid_body", "Expected a JSON card selection.", 400); }
    if (!body || Array.isArray(body) || Object.keys(body).some((key) => !["recordId", "type"].includes(key)) ||
        !(Number.isSafeInteger(body.recordId) || (isString(body.recordId) && body.recordId.trim() && body.recordId.length <= 512)) ||
        !["FIVE_HOUR", "WEEK"].includes(body.type)) return failure("invalid_card", "Select a valid GLM reset card.", 400);
    const { connectionId } = await params;
    const connection = await getProviderConnectionById(connectionId);
    if (!connection) return failure("not_found", "Connection not found.", 404);
    if (connection.provider !== "glm") return failure("unsupported_provider", "Reset cards require international GLM.", 400);
    if (!["oauth", "apikey", "api_key", "auth_token"].includes(connection.authType)) return failure("unsupported_auth", "Unsupported GLM connection authentication.", 400);
    const credential = connectionCredential(connection, "apiKey", "accessToken");
    if (!credential) return failure("missing_credential", "GLM credential not available.", 401);
    if (inFlight.has(connectionId)) return failure("in_progress", "A reset is already in progress for this connection.", 409);
    inFlight.add(connectionId);
    lock = connectionId;
    const proxy = await resolveConnectionProxyConfig(connection.providerSpecificData);
    const inventory = await getGlmResetCards(credential, proxy);
    const card = inventory.cards.find((entry) => entry.type === body.type && entry.recordId === body.recordId);
    if (!card || Date.parse(card.expiresAt) <= Date.now()) return failure("unavailable_card", "Selected card is unavailable or expired. Refresh inventory.", 409);
    return json(await redeemGlmResetCard(credential, card, proxy));
  } catch (error) {
    if (error instanceof GlmResetCardsError) return failure(error.code, error.message, error.status);
    return failure("internal_error", "Could not reset GLM credits.", 500);
  } finally {
    if (lock !== undefined) inFlight.delete(lock);
  }
}
