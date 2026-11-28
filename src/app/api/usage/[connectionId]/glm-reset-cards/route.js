import { canAccessManagementApi } from "@/dashboardGuard";
import { getProviderConnectionById } from "@/lib/localDb";
import { resolveConnectionProxyConfig } from "@/lib/network/connectionProxy";
import { connectionCredential } from "open-sse/services/quota/providerHelpers.js";
import { getGlmResetCards, GlmResetCardsError } from "open-sse/services/usage/glmResetCards.js";

const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * GET /api/usage/[connectionId]/glm-reset-cards
 * Management-authorized read of one saved international GLM connection. Reuses
 * canonical credential and proxy resolution, never refreshes or writes tokens,
 * and exposes no redemption method. Query parameters cannot choose an origin,
 * credential, account or proxy. Provider/transport errors contain fixed text.
 */
export async function GET(request, { params }) {
  try {
    if (!(await canAccessManagementApi(request))) return json({ error: "Unauthorized", code: "unauthorized" }, 401);
    const { connectionId } = await params;
    const connection = await getProviderConnectionById(connectionId);
    if (!connection) return json({ error: "Connection not found.", code: "not_found" }, 404);
    if (connection.provider !== "glm") {
      return json({ error: "Reset-card inventory is only available for international GLM.", code: "unsupported_provider" }, 400);
    }
    if (!["oauth", "apikey", "api_key", "auth_token"].includes(connection.authType)) {
      return json({ error: "GLM reset-card inventory requires an OAuth or API-key connection.", code: "unsupported_auth" }, 400);
    }
    const credential = connectionCredential(connection, "apiKey", "accessToken");
    if (!credential) return json({ error: "GLM credential not available.", code: "missing_credential" }, 401);
    const proxyOptions = await resolveConnectionProxyConfig(connection.providerSpecificData);
    return json(await getGlmResetCards(credential, proxyOptions));
  } catch (error) {
    if (error instanceof GlmResetCardsError) return json({ error: error.message, code: error.code }, error.status);
    return json({ error: "Could not load GLM reset-card inventory.", code: "internal_error" }, 500);
  }
}
