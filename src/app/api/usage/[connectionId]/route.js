// Ensure proxyFetch is loaded to patch globalThis.fetch
import "open-sse/index.js";

import { getProviderConnectionById } from "@/lib/localDb";
import { getConnectionUsageSummary } from "@/lib/db/repos/monitoringUsageRepo.js";
import { fetchXaiOAuthAccount, fetchXaiQuota } from "@/lib/usage/xaiQuotaAdapter.js";
import { getUsageForProvider } from "open-sse/services/usage.js";
import { usageRuntime } from "@/sse/services/usage.js";
import { fetchGrokCliCreditsConfig } from "open-sse/services/usage/grok-cli.js";
import { resolveConnectionProxyConfig } from "@/lib/network/connectionProxy";
import { USAGE_APIKEY_PROVIDERS } from "@/shared/constants/providers";
import { backfillCursorConnectionIdentity } from "@/lib/oauth/services/cursorLocalStore.js";
import { sanitizeErrorMessage } from "open-sse/utils/error.js";
import { refreshAndUpdateCredentials } from "@/shared/services/providerCredentials";
import { isNonAdminApiKeyCaller } from "@/dashboardGuard";

const LOCAL_USAGE_COOKIE_PROVIDERS = {
  "grok-web": "Grok Web",
  "chatgpt-web": "ChatGPT Web",
  "zenmux-free": "ZenMux Free",
  suno: "Suno",
  udio: "Udio",
  "kimi-web": "Kimi Web",
  "perplexity-web": "Perplexity Web",
  "adapta-web": "Adapta Web",
  "t3-web": "T3 Chat Web",
  "yuanbao-web": "Yuanbao Web",
  "claude-web": "Claude Web",
  "gemini-web": "Gemini Web",
  "doubao-web": "Doubao Web",
  "zai-web": "Z.ai Web",
  "chatgpt-web-codex": "ChatGPT Web Codex",
  chatplayground: "ChatPlayground",
  lmarena: "Arena",
  maxai: "MaxAI",
  promptql: "PromptQL",
  "notion-web": "Notion AI Web",
  "notrack-web": "NoTrack Web",
  "tencent-aistudio-web": "Tencent AI Studio Web",
  "blackbox-web": "Blackbox Web",
  "conol-web": "Conol Web",
  "inner-ai-web": "Inner.ai Web",
  "poe-web": "Poe Web",
  "venice-web": "Venice Web",
  "v0-vercel-web": "v0 Vercel Web",
};

// Providers whose imported connections persist authType "access_token" instead
// of "oauth" (see src/app/api/oauth/[provider]/[action]/route.js). The saved
// token is already usable for a usage read and there is no refresh path, so
// these connections are token-only: eligible for usage, never refreshable.
const USAGE_TOKEN_ONLY_PROVIDERS = ["codex"];

// Detect auth-expired messages returned by usage providers instead of throwing
const AUTH_EXPIRED_PATTERNS = ["expired", "authentication", "unauthorized", "401", "re-authorize"];
function isAuthExpiredMessage(usage) {
  if (!usage?.message) return false;
  const msg = usage.message.toLowerCase();
  return AUTH_EXPIRED_PATTERNS.some((p) => msg.includes(p));
}

async function backfillCursorIdentity(connection) {
  return backfillCursorConnectionIdentity(connection);
}

/**
 * GET /api/usage/[connectionId] - Get usage data for a specific connection
 *
 * Eligible connection forms:
 *  - `authType: "oauth"` — refreshable OAuth. Credentials are refreshed first
 *    (admin-scoped) and one forced retry runs after an auth-expired result.
 *  - `authType: "apikey" | "api_key" | "auth_token"` — API-key providers
 *    listed in USAGE_APIKEY_PROVIDERS. Never refreshed.
 *  - `authType: "access_token"` — token-only providers listed in
 *    USAGE_TOKEN_ONLY_PROVIDERS (Codex). The import stores an already-usable
 *    token with no refresh path, so the read uses the saved token as-is and
 *    never refreshes, retries, or rewrites the stored token/authType.
 */
export async function GET(request, { params }) {
  let connection;
  try {
    const { connectionId } = await params;


    // Get connection from database
    connection = await getProviderConnectionById(connectionId);
    if (!connection) {
      return Response.json({ error: "Connection not found" }, { status: 404 });
    }

    connection = await backfillCursorIdentity(connection);

    // Web-session subscriptions expose no stable quota API (#2034). Report what
    // DurinDoor itself recorded for this saved session instead of "unavailable".
    const localCookieLabel = connection.authType === "cookie" ? LOCAL_USAGE_COOKIE_PROVIDERS[connection.provider] : null;
    if (localCookieLabel) {
      return Response.json(await aggregateLocalUsage(connection, localCookieLabel));
    }

    // Allow OAuth connections, plus whitelisted apikey providers (glm/minimax/kiro/...)
    // Kiro's headless api-key flow persists authType "api_key" (underscore) while
    // generic apikey providers persist "apikey" — accept both spellings here.
    const isOAuth = connection.authType === "oauth";
    const isApikeyAuth =
      connection.authType === "apikey" ||
      connection.authType === "api_key" ||
      connection.authType === "auth_token";
    const isApikeyEligible =
      isApikeyAuth && USAGE_APIKEY_PROVIDERS.includes(connection.provider);

    // Token-only: the OAuth import persists a pasted access token as authType
    // "access_token". That form carries a ready-to-use token with no refresh
    // path, so it qualifies for a usage read without being classified as
    // refreshable OAuth. Restricted to the providers that support it, so an
    // arbitrary access_token provider stays unavailable.
    const isTokenOnly =
      connection.authType === "access_token" &&
      USAGE_TOKEN_ONLY_PROVIDERS.includes(connection.provider);

    if (!isOAuth && !isApikeyEligible && !isTokenOnly) {
      return Response.json({ message: "Usage not available for this connection" });
    }

    // Usage and refresh share the connection's durable OAuth egress policy.
    const proxyConfig = await resolveConnectionProxyConfig(connection.providerSpecificData);
    const proxyOptions = {
      connectionProxyEnabled: proxyConfig.connectionProxyEnabled === true,
      connectionProxyUrl: proxyConfig.connectionProxyUrl || "",
      connectionNoProxy: proxyConfig.connectionNoProxy || "",
      vercelRelayUrl: proxyConfig.vercelRelayUrl || "",
      strictProxy: proxyConfig.strictProxy === true,
      disableEnvProxy: proxyConfig.disableEnvProxy === true,
    };

    // Refresh credentials only for OAuth connections (apikey has no token
    // refresh, and token-only connections carry no refresh path at all — even
    // when they hold a stale refreshToken field).
    if (isOAuth) {
      // A refresh rewrites stored credentials, so it needs the change principal.
      if (await isNonAdminApiKeyCaller(request)) {
        return Response.json({ error: "Refreshing OAuth usage requires an admin-scoped API key" }, { status: 403 });
      }
      try {
        const result = await refreshAndUpdateCredentials(connection, false, proxyOptions);
        connection = result.connection;
      } catch (refreshError) {
        const safeMessage = sanitizeErrorMessage(refreshError?.message || refreshError);
        console.error(`[Usage API] Credential refresh failed: ${safeMessage}`);
        return Response.json({
          error: `Credential refresh failed: ${safeMessage}`
        }, { status: 401 });
      }
    }

    // xAI OAuth: show the account's billing quotas and plan (upstream
    // decolua/9router#2672) plus the SuperGrok weekly pool from grok.com's
    // gRPC-web GetGrokCreditsConfig. Each read fails open to local history.
    if (connection.provider === 'xai') {
      const local = await aggregateLocalUsage(connection, 'xAI / Grok Build');
      if (isOAuth && connection.accessToken) {
        return Response.json(await addXaiOAuthQuotas(local, connection, proxyOptions));
      }
      if (!isOAuth) {
        const snapshot = await fetchXaiQuota({ connection, proxyOptions });
        return Response.json({ ...local, ...snapshot, message: snapshot.outcome === "success" ? null : local.message, quotas: { ...local.quotas, ...snapshot.quotas } });
      }
      return Response.json(local);
    }
    if (connection.provider === 'opencode-go') {
      return Response.json(await aggregateLocalUsage(connection, 'OpenCode Go'));
    }
    if (connection.provider === 'opencode') {
      return Response.json(await aggregateLocalUsage(connection, 'OpenCode'));
    }

    // Explicit refresh bypasses the quota cache, but never the provider's 429
    // cooldown. Keep force=1 for existing API consumers and Refresh All.
    const searchParams = new URL(request.url).searchParams;
    const force = searchParams.get("refresh") === "1" || searchParams.get("force") === "1";

    // Fetch usage from provider API. The app usage runtime binds the DB-backed
    // callbacks (usage history, the shared SenseNova reader) for open-sse.
    let usage = await getUsageForProvider(connection, proxyOptions, { force, runtime: usageRuntime });

    // If provider returned an auth-expired message instead of throwing,
    // force-refresh token and retry once (OAuth only). The retry honors the
    // same force flag so the second call doesn't get masked by a stale cache.
    // A token-only connection is never refreshable, so it is never replayed.
    if (isOAuth && isAuthExpiredMessage(usage) && connection.refreshToken) {
      try {
        const retryResult = await refreshAndUpdateCredentials(connection, true, proxyOptions);
        connection = retryResult.connection;
        usage = await getUsageForProvider(connection, proxyOptions, { force, runtime: usageRuntime });
      } catch (retryError) {
        console.warn(
          `[Usage] ${connection.provider}: force refresh failed: ${sanitizeErrorMessage(retryError?.message || retryError)}`,
        );
      }
    }

    return Response.json(usage);
  } catch (error) {
    const provider = connection?.provider ?? "unknown";
    const safeMessage = sanitizeErrorMessage(error?.message || error);
    console.warn(`[Usage] ${provider}: ${safeMessage}`);
    return Response.json({ error: safeMessage }, { status: 500 });
  }
}

/** Merge live xAI OAuth quotas ahead of the local-history card. */
async function addXaiOAuthQuotas(local, connection, proxyOptions) {
  const [credits, account] = await Promise.all([
    fetchGrokCliCreditsConfig(connection.accessToken, proxyOptions).catch(() => null),
    fetchXaiOAuthAccount({ connection, proxyOptions }).catch(() => null),
  ]);
  const live = account?.outcome === "success" ? { ...account.quotas } : {};
  let weekly = null;
  if (credits && Number.isFinite(credits.percentUsed)) {
    const used = Math.round(Math.max(0, Math.min(100, credits.percentUsed)));
    weekly = {
      used,
      total: 100,
      remainingPercentage: Math.max(0, 100 - used),
      resetAt: credits.resetAt || null,
      unlimited: false,
    };
    // The aggregate billing "Credits" row is the same weekly pool.
    delete live.Credits;
  }
  const quotas = weekly ? { 'Weekly SuperGrok': weekly, ...live } : live;
  if (Object.keys(quotas).length === 0) return local;
  // The dashboard hides the quota table while `message` is set.
  const { message: _message, ...card } = local;
  const plan = account?.outcome === "success" ? account.plan : card.plan || 'xAI / Grok Build';
  return {
    ...card,
    plan,
    quotas: { ...quotas, ...local.quotas },
    displayMessage: weekly ?
      `xAI / Grok Build — SuperGrok weekly pool ${weekly.used}% used.` :
      `xAI ${plan} — live account quota.`,
  };
}

/**
 * Aggregate usage from local usageHistory for providers without public quota APIs.
 * xAI does not expose a public per-account quota endpoint (the billing console
 * requires a session cookie, not an API key), so we surface real spend and token
 * usage from DurinDoor's own request log over the last 30 days, grouped per model.
 */
async function aggregateLocalUsage(connection, label) {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const totals = await getConnectionUsageSummary({
    provider: connection.provider, connectionId: connection.id, startDate: since,
  });

  if (!totals.requests) {
    return {
      message: `${label} connected. No requests recorded in the last 30 days.`,
      quotas: {},
      displayMessage: `${label} connected. No usage yet.`,
    };
  }


  // Cumulative aggregates have no cap, so the progress bar is meaningless.
  // Mark them as unlimited + remaining: 100 so the dashboard renders the
  // green "🟢 100%" badge and hides the bar instead of "🔴 0%".
  const unlimited = { remaining: 100, resetAt: null, unlimited: true };

  const quotas = {
    'Total spend (30d)': {
      used: Number(totals.cost.toFixed(4)),
      total: 0,
      unit: 'usd',
      ...unlimited,
    },
    'Total tokens (30d)': {
      used: totals.prompt + totals.completion,
      total: 0,
      ...unlimited,
    },
  };

  for (const [model, used] of Object.entries(totals.byModel)) {
    quotas[model + ' (30d)'] = {
      used,
      total: 0,
      unit: 'tokens',
      ...unlimited,
    };
  }

  return {
    plan: label,
    displayMessage: `${label} connected. ${totals.requests} requests in the last 30 days.`,
    quotas,
  };
}
