// Ensure proxyFetch is loaded to patch globalThis.fetch
import "open-sse/index.js";

import { getProviderConnectionById } from "@/lib/localDb";
import { consumeClaudeResetGrant } from "open-sse/services/usage.js";
import { resolveConnectionProxyConfig } from "@/lib/network/connectionProxy";
import { refreshAndUpdateCredentials } from "@/shared/services/providerCredentials";
import { sanitizeErrorMessage } from "open-sse/utils/error.js";
import {
  claimLimitResetRedemption,
  settleLimitResetRedemption,
  limitResetConflictResponse,
  limitResetUnknownResponse,
} from "@/lib/auth/limitResetRedemption";

// consumeClaudeResetGrant throws these before the reset POST is sent.
const PRE_DISPATCH_ERRORS = ["No Claude access token", "Invalid reset grant id", "Cannot resolve Claude organization"];

function isPreDispatchError(error) {
  const message = String(error?.message || "");
  return PRE_DISPATCH_ERRORS.some((prefix) => message.startsWith(prefix));
}

/**
 * A reset, a 4xx, or a 2xx naming an explicit non-reset result is definite.
 * 5xx and a 2xx without a parsable result may have spent the grant.
 */
function classifyResult(result) {
  if (result.ok) return "definite";
  if (result.status >= 400 && result.status < 500) return "definite";
  if (result.status >= 200 && result.status < 300 && result.result) return "definite";
  return "unknown";
}

// Spend one free Claude Code "limit reset" grant (irreversible). The
// dashboard only calls this from an explicit, confirmed user action.
// One redemption per connection runs at a time; an ambiguous provider outcome
// blocks later redemptions instead of resending (#2817, see limitResetRedemption).
export async function POST(request, { params }) {
  let connection;
  try {
    const { connectionId } = await params;
    const { grantId } = await request.json().catch(() => ({}));

    connection = await getProviderConnectionById(connectionId);
    if (!connection) {
      return Response.json({ error: "Connection not found" }, { status: 404 });
    }
    if (connection.provider !== "claude" || connection.authType !== "oauth") {
      return Response.json({ error: "Limit reset is only available for Claude OAuth connections." }, { status: 400 });
    }
    if (!grantId) {
      return Response.json({ error: "A grant id is required to reset a Claude limit." }, { status: 400 });
    }

    const proxyConfig = await resolveConnectionProxyConfig(connection.providerSpecificData);
    const proxyOptions = {
      connectionProxyEnabled: proxyConfig.connectionProxyEnabled === true,
      connectionProxyUrl: proxyConfig.connectionProxyUrl || "",
      connectionNoProxy: proxyConfig.connectionNoProxy || "",
      vercelRelayUrl: proxyConfig.vercelRelayUrl || "",
      strictProxy: proxyConfig.strictProxy === true,
      disableEnvProxy: proxyConfig.disableEnvProxy === true
    };

    ({ connection } = await refreshAndUpdateCredentials(connection, false, proxyOptions));

    const claim = await claimLimitResetRedemption(connection.id, "claude");
    if (!claim.claimed) return limitResetConflictResponse(claim.record);
    const { attemptId } = claim;
    let verdict = "definite";
    let result;
    try {
      result = await consumeClaudeResetGrant(connection.accessToken, grantId, proxyOptions);
      verdict = classifyResult(result);
    } catch (consumeError) {
      if (isPreDispatchError(consumeError)) throw consumeError;
      // Profile and reset failures are indistinguishable here, so any other
      // throw is treated as a possibly-sent redemption.
      verdict = "unknown";
      console.warn(`[Claude Reset] outcome unknown for ${attemptId}: ${sanitizeErrorMessage(consumeError?.message || consumeError)}`);
    } finally {
      await settleLimitResetRedemption(connection.id, attemptId, verdict);
    }
    if (verdict === "unknown") return limitResetUnknownResponse(attemptId);

    if (result.ok) return Response.json(result);
    const status = result.status >= 400 && result.status < 500 ? result.status : 409;
    return Response.json({
      ...result,
      message: result.message || `Reset not applied: ${result.reason || result.result || "unknown"}`
    }, { status });
  } catch (error) {
    const provider = connection?.provider ?? "unknown";
    const safeMessage = sanitizeErrorMessage(error?.message || error);
    console.warn(`[Claude Reset] ${provider}: ${safeMessage}`);
    return Response.json({ error: safeMessage }, { status: 500 });
  }
}
