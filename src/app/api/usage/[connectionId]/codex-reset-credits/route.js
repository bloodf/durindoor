// Ensure proxyFetch is loaded to patch globalThis.fetch
import "open-sse/index.js";

import { getProviderConnectionById, updateProviderConnection } from "@/lib/localDb";
import { consumeCodexRateLimitResetCredit, getCodexRateLimitResetCredits } from "open-sse/services/usage.js";
import { resolveConnectionProxyConfig } from "@/lib/network/connectionProxy";
import { refreshAndUpdateCredentials } from "@/shared/services/providerCredentials";
import { sanitizeErrorMessage } from "open-sse/utils/error.js";
import { isNonAdminApiKeyCaller } from "@/dashboardGuard";
import {
  claimLimitResetRedemption,
  settleLimitResetRedemption,
  limitResetConflictResponse,
  limitResetUnknownResponse,
} from "@/lib/auth/limitResetRedemption";

const AUTH_EXPIRED_PATTERNS = ["expired", "authentication", "unauthorized", "401", "re-authorize"];

function isAuthExpiredResult(result) {
  const values = [result?.message, result?.code, result?.raw?.detail, result?.raw?.error]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase());
  return values.some((value) => AUTH_EXPIRED_PATTERNS.some((pattern) => value.includes(pattern)));
}

function isAuthExpiredError(error) {
  return isAuthExpiredResult({ message: error?.message });
}

// consumeCodexRateLimitResetCredit throws these before it sends anything.
const PRE_DISPATCH_ERRORS = [
  "No Codex access token",
  "A redeem request id is required",
  "A ChatGPT account ID is required",
];

/**
 * Thrown consume errors are ambiguous (lost transport, unreadable body after
 * the provider may have applied the reset) unless raised before the request.
 */
function isPreDispatchError(error) {
  const message = String(error?.message || "");
  return PRE_DISPATCH_ERRORS.some((prefix) => message.startsWith(prefix));
}

/**
 * Success, no_credit and 4xx rejections are definite. 5xx and a 2xx without a
 * recognized code may have spent the credit, so they are "unknown".
 */
function classifyConsumeResult(result) {
  if (result.ok || result.noCredit) return "definite";
  if (result.status >= 400 && result.status < 500) return "definite";
  return "unknown";
}

class AmbiguousConsumeError extends Error {}

async function consumeOnce(connection, redeemRequestId, proxyOptions) {
  try {
    return await consumeCodexRateLimitResetCredit(
      connection.accessToken,
      redeemRequestId,
      proxyOptions,
      connection.providerSpecificData,
      connection.idToken,
    );
  } catch (error) {
    if (isPreDispatchError(error)) throw error;
    throw new AmbiguousConsumeError(sanitizeErrorMessage(error?.message || error));
  }
}

function getResponseForConsumeResult(result, redeemRequestId) {
  if (result.ok) {
    return Response.json({
      code: result.code,
      reset: true,
      windows_reset: result.windowsReset,
      redeemRequestId,
      credit: result.raw?.credit || null,
    });
  }

  if (result.noCredit) {
    return Response.json({
      code: "no_credit",
      reset: false,
      windows_reset: result.windowsReset,
      message: "No Codex reset credits available.",
    }, { status: 409 });
  }

  return Response.json({
    code: result.code || "unknown_response",
    reset: false,
    windows_reset: result.windowsReset,
    message: result.message || "Codex reset credit consume returned an unexpected response.",
  }, { status: result.status >= 400 && result.status < 500 ? result.status : 502 });
}

async function getCodexConnection(connectionId) {
  const connection = await getProviderConnectionById(connectionId);
  if (!connection) {
    return { response: Response.json({ error: "Connection not found" }, { status: 404 }) };
  }

  if (connection.provider !== "codex") {
    return { response: Response.json({ error: "Codex reset credits are only available for Codex connections." }, { status: 400 }) };
  }

  const isOAuth = connection.authType === "oauth";
  const isAccessToken = connection.authType === "access_token";
  if (!isOAuth && !isAccessToken) {
    return { response: Response.json({ error: "Codex reset credits require an OAuth or access-token connection." }, { status: 400 }) };
  }

  const proxyConfig = await resolveConnectionProxyConfig(connection.providerSpecificData);
  const proxyOptions = {
    connectionProxyEnabled: proxyConfig.connectionProxyEnabled === true,
    connectionProxyUrl: proxyConfig.connectionProxyUrl || "",
    connectionNoProxy: proxyConfig.connectionNoProxy || "",
    vercelRelayUrl: proxyConfig.vercelRelayUrl || "",
    strictProxy: proxyConfig.strictProxy === true,
    disableEnvProxy: proxyConfig.disableEnvProxy === true,
  };

  return { connection, isOAuth, proxyOptions };
}

async function refreshCodexConnection(connection, proxyOptions) {
  try {
    const result = await refreshAndUpdateCredentials(connection, false, proxyOptions);
    return { connection: result.connection };
  } catch (refreshError) {
    const safeMessage = sanitizeErrorMessage(refreshError?.message || refreshError);
    console.error("[Codex Reset Credits API] Credential refresh failed:", safeMessage);
    return { response: Response.json({ error: `Credential refresh failed: ${safeMessage}` }, { status: 401 }) };
  }
}

export async function GET(request, { params }) {
  let connection;
  try {
    const { connectionId } = await params;
    const resolved = await getCodexConnection(connectionId);
    if (resolved.response) return resolved.response;
    ({ connection } = resolved);
    const { isOAuth, proxyOptions } = resolved;

    if (isOAuth) {
      // A refresh rewrites stored credentials, so it needs the change principal.
      if (await isNonAdminApiKeyCaller(request)) {
        return Response.json({ error: "Refreshing OAuth credentials requires an admin-scoped API key" }, { status: 403 });
      }
      const refreshed = await refreshCodexConnection(connection, proxyOptions);
      if (refreshed.response) return refreshed.response;
      connection = refreshed.connection;
    }

    let result;
    try {
      result = await getCodexRateLimitResetCredits(connection.accessToken, proxyOptions, connection.providerSpecificData, connection.idToken);
    } catch (fetchError) {
      if (!isOAuth || !connection.refreshToken || !isAuthExpiredError(fetchError)) throw fetchError;
      const retryResult = await refreshAndUpdateCredentials(connection, true, proxyOptions);
      connection = retryResult.connection;
      result = await getCodexRateLimitResetCredits(connection.accessToken, proxyOptions, connection.providerSpecificData, connection.idToken);
    }

    return Response.json(result);
  } catch (error) {
    const provider = connection?.provider ?? "unknown";
    const safeMessage = sanitizeErrorMessage(error?.message || error);
    console.warn(`[Codex Reset Credits] ${provider}: ${safeMessage}`);
    return Response.json({ error: safeMessage }, { status: 500 });
  }
}

export async function POST(request, { params }) {
  let connection;
  try {
    const { connectionId } = await params;
    const resolved = await getCodexConnection(connectionId);
    if (resolved.response) return resolved.response;
    ({ connection } = resolved);
    const { isOAuth, proxyOptions } = resolved;

    if (isOAuth) {
      const refreshed = await refreshCodexConnection(connection, proxyOptions);
      if (refreshed.response) return refreshed.response;
      connection = refreshed.connection;
    }

    // One redemption per connection, claimed durably BEFORE any spend (#2817).
    const claim = await claimLimitResetRedemption(connection.id, "codex");
    if (!claim.claimed) return limitResetConflictResponse(claim.record);
    const { attemptId } = claim;
    // Server-generated redeem id prevents client-controlled replay; the
    // auth-refresh retry below reuses it as the provider idempotency key.
    const redeemRequestId = attemptId;
    let verdict = "definite";

    let consumeResult;
    try {
      consumeResult = await consumeOnce(connection, redeemRequestId, proxyOptions);

      if (isOAuth && isAuthExpiredResult(consumeResult) && connection.refreshToken) {
        let refreshedConnection = null;
        try {
          refreshedConnection = (await refreshAndUpdateCredentials(connection, true, proxyOptions)).connection;
        } catch (retryError) {
          console.warn(
            `[Codex Reset Credits] force refresh failed: ${sanitizeErrorMessage(retryError?.message || retryError)}`,
          );
        }
        if (refreshedConnection) {
          connection = refreshedConnection;
          consumeResult = await consumeOnce(connection, redeemRequestId, proxyOptions);
        }
      }
      verdict = classifyConsumeResult(consumeResult);
    } catch (error) {
      if (error instanceof AmbiguousConsumeError) {
        verdict = "unknown";
        console.warn(`[Codex Reset Credits] outcome unknown for ${attemptId}: ${error.message}`);
        return limitResetUnknownResponse(attemptId);
      }
      throw error;
    } finally {
      await settleLimitResetRedemption(connection.id, attemptId, verdict);
    }

    if (verdict === "unknown") return limitResetUnknownResponse(attemptId);

    if (consumeResult.ok) {
      // Upstream usage windows just reset — the local modelLock_* cooldowns
      // predicted the old windows and would otherwise keep this connection
      // unusable until they expire on their own or are cleared manually.
      const latestConnection = await getProviderConnectionById(connection.id);
      const lockUpdates = Object.fromEntries(
        Object.keys(latestConnection || {})
          .filter((key) => key.startsWith("modelLock_"))
          .map((key) => [key, null]),
      );
      await updateProviderConnection(connection.id, {
        ...lockUpdates,
        testStatus: "active",
        lastError: null,
        errorCode: null,
        lastErrorAt: null,
        backoffLevel: 0,
      });
    }

    return getResponseForConsumeResult(consumeResult, redeemRequestId);
  } catch (error) {
    const provider = connection?.provider ?? "unknown";
    const safeMessage = sanitizeErrorMessage(error?.message || error);
    console.warn(`[Codex Reset Credits] ${provider}: ${safeMessage}`);
    return Response.json({ error: safeMessage }, { status: 500 });
  }
}
