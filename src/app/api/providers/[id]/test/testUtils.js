import { probeCodeBuddyKey } from "open-sse/executors/codebuddy-auth.js";
import { buildKiroIdentityHeaders } from "../../../../../../open-sse/shared/kiroHeaders.js";
import { fetchOpenCodeServerModels } from "open-sse/services/opencodeServer.js";
import { probeAssemblyAiKey } from "open-sse/services/assemblyai.js";
import { validateT3Session } from "open-sse/executors/t3-chat-web.js";
import { buildYuanbaoCookie } from "open-sse/executors/yuanbao-web.js";
import { parsePoeCookie } from "open-sse/executors/poe-web.js";
import { v0SessionCookie } from "open-sse/executors/v0-vercel-web.js";
import { ANTIGRAVITY_IDE_USER_AGENT, KIMI_PLATFORM_CHAT_URL } from "../../../../../../open-sse/providers/shared.js";
import { getProviderConnectionById, updateProviderConnection, getSettings } from "@/lib/localDb";
import { resolveConnectionProxyConfig } from "@/lib/network/connectionProxy";
import { testProxyUrl } from "@/lib/network/proxyTest";
import { AI_PROVIDERS, isOpenAICompatibleProvider, isAnthropicCompatibleProvider } from "@/shared/constants/providers";
import { getDefaultModel } from "open-sse/config/providerModels.js";
import { resolveOllamaLocalHost, PROVIDERS, resolveXiaomiTokenplanBaseUrl } from "open-sse/config/providers.js";
import { CODEX_CLI_USER_AGENT } from "open-sse/config/appConstants.js";
import { GROK_CLI_PAGER_USER_AGENT, GROK_CLI_VERSION } from "open-sse/config/grokCli.js";
import { openaiToCommandCodeRequest } from "open-sse/translator/request/openai-to-commandcode.js";
import { resolveConnectionParams } from "open-sse/executors/copilot-m365-connection.js";
import { extractZenmuxCtoken } from "open-sse/executors/zenmux-free.js";
import { checkCopilotWebCredential } from "open-sse/executors/copilot-web.js";
import { probeRegistryProvider } from "@/app/api/providers/providerProbe.js";
import { buildNextAuthSessionCookie, buildPerplexitySessionCookie } from "@/lib/providers/webCookieAuth.js";
import {
  refreshProviderCredentials,
  shouldRefreshCredentials } from
"open-sse/services/oauthCredentialManager.js";
// The core manager stays app-free, so its app-owned callbacks (Antigravity lease
// exchange, Codex refresh claim, xAI token exchange) only exist behind the
// adapter's frozen `runtimeOptions` binding. Import it from the app adapter —
// never rebuild a runtime here — and pass it on every manager call below.
import { runtimeOptions } from "@/sse/services/tokenRefresh";
import {
  GEMINI_CONFIG,
  ANTIGRAVITY_CONFIG,
  KIRO_CONFIG,
  QWEN_CONFIG,
  CLAUDE_CONFIG,
  CLINE_CONFIG,
  KILOCODE_CONFIG,
  KIMCHI_CONFIG } from
"@/lib/oauth/constants/oauth";
import { buildClineHeaders } from "@/shared/utils/clineAuth";
import { providerRefreshContext } from "@/shared/utils/providerCredentialContext";
import { applyCodexAccountHeader } from "open-sse/shared/codexAccountId.js";
import { sanitizeErrorMessage } from "open-sse/utils/error.js";
import { rotationGroupFor } from "open-sse/services/refreshSerializer.js";
import { OPENCODE_GO_USAGE_URL, classifyOpenCodeGoValidation } from "open-sse/services/usage/opencode-go.js";
import { OutboundUrlGuardError, guardedProbeFetch } from "open-sse/utils/outboundUrlGuard.js";
import { normalizeKiroRegion } from "open-sse/config/kiroRegions.js";
import { storedGheBinding, gheBoundFetch } from "@/lib/oauth/providerParity/copilot/gheConnection.js";
import { gheSelectedProxy } from "open-sse/executors/gheBindingInput.js";

import { isConversationProbeProvider, skippedWebSessionError } from "@/lib/providers/conversationProbe.js";

// OAuth provider test endpoints
import { isString } from "../../../../../shared/utils/typeChecks.js";
import { ANTHROPIC_VALIDATION_MODEL } from "@/shared/constants/anthropicValidation";
import { isByteplusKeyAccepted } from "@/lib/providers/byteplusKeyProbe.js";
export const OAUTH_TEST_CONFIG = {
  claude: { checkExpiry: true, refreshable: true },
  // Native Microsoft 365 sign-in rows: the token expiry is the probe, and an expired one renews with its refresh token.
  "copilot-m365-web": { checkExpiry: true, refreshable: true },
  codex: {
    url: "https://chatgpt.com/backend-api/codex/responses",
    method: "POST",
    authHeader: "Authorization",
    authPrefix: "Bearer ",
    extraHeaders: { "Content-Type": "application/json", "originator": "codex_cli_rs", "User-Agent": CODEX_CLI_USER_AGENT },
    // Minimal invalid body — triggers fast 400 without consuming quota
    body: JSON.stringify({ model: "gpt-5.3-codex", input: [], stream: false, store: false }),
    // 400 (bad request) means auth succeeded; only 401/403 means token is bad
    acceptStatuses: [400],
    refreshable: true
  },
  "gemini-cli": {
    url: "https://www.googleapis.com/oauth2/v1/userinfo?alt=json",
    method: "GET",
    authHeader: "Authorization",
    authPrefix: "Bearer ",
    refreshable: true
  },
  antigravity: {
    url: "https://www.googleapis.com/oauth2/v1/userinfo?alt=json",
    method: "GET",
    authHeader: "Authorization",
    authPrefix: "Bearer ",
    refreshable: true
  },
  agy: {
    url: "https://www.googleapis.com/oauth2/v1/userinfo?alt=json",
    method: "GET",
    authHeader: "Authorization",
    authPrefix: "Bearer ",
    refreshable: true
  },
  "grok-cli": {
    url: "https://cli-chat-proxy.grok.com/v1/chat/completions",
    method: "POST",
    authHeader: "Authorization",
    authPrefix: "Bearer ",
    extraHeaders: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "x-grok-client-version": GROK_CLI_VERSION,
      "x-grok-client-identifier": "grok-pager",
      "User-Agent": GROK_CLI_PAGER_USER_AGENT
    },
    // Minimal invalid body: a 400 means auth reached the upstream service.
    body: JSON.stringify({ model: "grok-build", messages: [] }),
    acceptStatuses: [400],
    refreshable: true
  },
  github: {
    url: "https://api.github.com/user",
    method: "GET",
    authHeader: "Authorization",
    authPrefix: "Bearer ",
    extraHeaders: { "User-Agent": "9Router", "Accept": "application/vnd.github+json" }
  },
  "ghe-copilot": {
    // Resolve the OAuth issuer from durable provenance before probing it.
    buildUrl: (_token, connection) => `${storedGheBinding(connection, null, { refresh: true }).gheUrl}/api/v3/user`,
    method: "GET",
    authHeader: "Authorization",
    authPrefix: "Bearer ",
    extraHeaders: { "User-Agent": "DurinDoor", "Accept": "application/vnd.github+json" }
  },
  iflow: {
    // iFlow getUserInfo requires accessToken as query param, not header
    buildUrl: (token) => `https://iflow.cn/api/oauth/getUserInfo?accessToken=${encodeURIComponent(token)}`,
    method: "GET",
    noAuth: true
  },
  qwen: { checkExpiry: true, refreshable: true },
  kiro: { checkExpiry: true, refreshable: true },
  "amazon-q": { checkExpiry: true, refreshable: true },
  // A minted Muse key has no expiry; presence is the check, and a dca-only
  // login is reminted on first use.
  "muse-code": { tokenExists: true },
  // Opt-in session providers (#2034). The test never calls their gateways: a stored
  // credential is the check, and a token with an expiry is checked locally.
  "devin-desktop": { tokenExists: true },
  freebuff: { tokenExists: true },
  "zed-hosted": { tokenExists: true },
  "minimax-code": { checkExpiry: true, refreshable: false },
  workbuddy: { checkExpiry: true, refreshable: false },
  qoder: {
    // Test by hitting Qoder's userinfo endpoint with the device token.
    // refreshable: false because the device-flow refresh endpoint returns
    // 403 for our flow (users re-login when expired). No checkExpiry —
    // we want the actual URL probe to run so revoked tokens surface.
    url: "https://openapi.qoder.sh/api/v1/userinfo",
    method: "GET",
    authHeader: "Authorization",
    authPrefix: "Bearer ",
    refreshable: false
  },
  "qoder-cn": {
    // Same shape as intl qoder, CN host.
    url: "https://openapi.qoder.com.cn/api/v1/userinfo",
    method: "GET",
    authHeader: "Authorization",
    authPrefix: "Bearer ",
    refreshable: false
  },
  "kimi-coding": { checkExpiry: true, refreshable: false },
  "kimi-ai": { checkExpiry: true, refreshable: false },
  cursor: { tokenExists: true },
  kilocode: {
    url: `${KILOCODE_CONFIG.apiBaseUrl}/api/profile`,
    method: "GET",
    authHeader: "Authorization",
    authPrefix: "Bearer "
  },
  cline: { refreshable: true },
  gitlab: {
    // Test by hitting the GitLab user API — requires api or read_user scope
    url: "https://gitlab.com/api/v4/user",
    method: "GET",
    authHeader: "Authorization",
    authPrefix: "Bearer "
  },
  "gitlab-duo": {
    buildUrl: (_token, connection) => {
      const baseUrl = (connection.providerSpecificData?.baseUrl || process.env.GITLAB_DUO_BASE_URL || process.env.GITLAB_BASE_URL || "https://gitlab.com").replace(/\/$/, "");
      return `${baseUrl}/api/v4/user`;
    },
    method: "GET",
    authHeader: "Authorization",
    authPrefix: "Bearer "
  },
  // Real probe: billing endpoint answers code:0 for a valid token, 401/403 otherwise.
  // tokenExists was a no-op that never caught revoked/expired tokens.
  "codebuddy-cn": {
    url: PROVIDERS["codebuddy-cn"]?.usage?.url || "https://copilot.tencent.com/v2/billing/meter/get-user-resource",
    method: "POST",
    authHeader: "Authorization",
    authPrefix: "Bearer ",
    extraHeaders: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(PROVIDERS["codebuddy-cn"]?.headers || {}),
    },
    body: "{}",
    refreshable: true,
  },
  kimchi: {
    url: KIMCHI_CONFIG.validationUrl || "https://api.cast.ai/v1/llm/openai/supported-providers",
    method: "GET",
    authHeader: "Authorization",
    authPrefix: "Bearer ",
    extraHeaders: {
      Accept: "application/json",
      "User-Agent": "kimchi/0.1.50"
    },
    refreshable: false
  }
};

async function probeClineAccessToken(accessToken, effectiveProxy) {
  const res = await fetchWithConnectionProxy("https://api.cline.bot/api/v1/users/me", {
    method: "GET",
    headers: buildClineHeaders(accessToken, {
      Accept: "application/json"
    })
  }, effectiveProxy);

  return res;
}

const CLOUD_CODE_ASSIST_TEST_URL = "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist";
const CLOUD_CODE_ASSIST_TEST_BODY = JSON.stringify({
  metadata: {
    ideType: "IDE_UNSPECIFIED",
    platform: "PLATFORM_UNSPECIFIED",
    pluginType: "GEMINI"
  }
});

function parseProviderErrorMessage(bodyText, fallback) {
  if (!bodyText) return fallback;
  try {
    const parsed = JSON.parse(bodyText);
    const message = parsed?.error?.message || parsed?.message || parsed?.error;
    if (isString(message) && message.trim()) return message.trim();
    if (message) return JSON.stringify(message);
  } catch {

    // fall through
  }
  return bodyText.trim() || fallback;
}

async function probeCloudCodeAssistAccess(connection, accessToken, effectiveProxy = null) {
  const userAgent = connection.provider === "antigravity" || connection.provider === "agy" ?
  ANTIGRAVITY_IDE_USER_AGENT :
  "google-api-nodejs-client/9.15.1 gemini-cli/0.34.0";

  const res = await fetchWithConnectionProxy(CLOUD_CODE_ASSIST_TEST_URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "User-Agent": userAgent
    },
    body: CLOUD_CODE_ASSIST_TEST_BODY
  }, effectiveProxy);

  if (res.ok) return { valid: true, error: null };

  const bodyText = await res.text().catch(() => "");
  return {
    valid: false,
    error: parseProviderErrorMessage(bodyText, `API returned ${res.status}`),
    status: res.status
  };
}

async function refreshOAuthToken(connection, effectiveProxy = null) {
  const provider = connection.provider;
  const refreshToken = connection.refreshToken;
  if (!refreshToken) return null;

  try {
    if (provider === "gemini-cli" || provider === "antigravity" || provider === "agy") {
      const config = provider === "gemini-cli" ? GEMINI_CONFIG : ANTIGRAVITY_CONFIG;
      const response = await fetchWithConnectionProxy("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: config.clientId,
          client_secret: config.clientSecret,
          grant_type: "refresh_token",
          refresh_token: refreshToken
        })
      }, effectiveProxy);
      if (!response.ok) return null;
      const data = await response.json();
      return { accessToken: data.access_token, expiresIn: data.expires_in, refreshToken: data.refresh_token || refreshToken };
    }

    if (provider === "codex" || provider === "grok-cli" || provider === "copilot-m365-web") {
      return await refreshProviderCredentials(provider, connection, console, effectiveProxy, runtimeOptions);
    }

    if (provider === "claude") {
      const response = await fetchWithConnectionProxy(CLAUDE_CONFIG.tokenUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({
          grant_type: "refresh_token",
          refresh_token: refreshToken,
          client_id: CLAUDE_CONFIG.clientId
        })
      }, effectiveProxy);
      if (!response.ok) return null;
      const data = await response.json();
      return { accessToken: data.access_token, expiresIn: data.expires_in, refreshToken: data.refresh_token || refreshToken };
    }

    if (provider === "kiro" || provider === "amazon-q") {
      const psd = connection.providerSpecificData || {};
      const clientId = psd.clientId || connection.clientId;
      const clientSecret = psd.clientSecret || connection.clientSecret;
      /**
       * Stored provider metadata is an untrusted hostname component. Normalize
       * it before constructing the regional AWS OIDC endpoint; invalid values
       * throw into this function's fail-closed refresh path before network I/O.
       */
      const region = normalizeKiroRegion(psd.region || connection.region || "us-east-1");
      if (clientId && clientSecret) {
        const endpoint = `https://oidc.${region}.amazonaws.com/token`;
        const response = await fetchWithConnectionProxy(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId, clientSecret, refreshToken, grantType: "refresh_token" })
        }, effectiveProxy);
        if (!response.ok) return null;
        const data = await response.json();
        return { accessToken: data.accessToken, expiresIn: data.expiresIn || 3600, refreshToken: data.refreshToken || refreshToken };
      }
      const response = await fetchWithConnectionProxy(KIRO_CONFIG.socialRefreshUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...buildKiroIdentityHeaders({ refreshToken }) },
        body: JSON.stringify({ refreshToken })
      }, effectiveProxy);
      if (!response.ok) return null;
      const data = await response.json();
      return { accessToken: data.accessToken, expiresIn: data.expiresIn || 3600, refreshToken: data.refreshToken || refreshToken };
    }

    if (provider === "qwen") {
      const response = await fetchWithConnectionProxy(QWEN_CONFIG.tokenUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: refreshToken,
          client_id: QWEN_CONFIG.clientId
        })
      }, effectiveProxy);
      if (!response.ok) return null;
      const data = await response.json();
      return { accessToken: data.access_token, expiresIn: data.expires_in, refreshToken: data.refresh_token || refreshToken };
    }

    if (provider === "cline") {
      const response = await fetchWithConnectionProxy(CLINE_CONFIG.refreshUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          refreshToken,
          grantType: "refresh_token",
          clientType: "extension"
        })
      }, effectiveProxy);
      if (!response.ok) return null;
      const payload = await response.json();
      const data = payload?.data || payload;
      const expiresIn = data?.expiresAt ?
      Math.max(1, Math.floor((new Date(data.expiresAt).getTime() - Date.now()) / 1000)) :
      3600;
      return {
        accessToken: data?.accessToken,
        expiresIn,
        refreshToken: data?.refreshToken || refreshToken
      };
    }

    return null;
  } catch {
    console.log(`Error refreshing ${provider} token`);
    return null;
  }
}

function isTokenExpired(connection) {
  return shouldRefreshCredentials(connection.provider, connection);
}

async function testOAuthConnection(connection, effectiveProxy = null) {
  // Xiaomi MiMo session-login rows hold a passToken, not an access token: the
  // account-service handshake is the probe.
  if (connection.provider === "xiaomi-mimo") {
    const { getMimoAccountCookie } = await import("open-sse/utils/mimoAccount.js");
    const cookie = await getMimoAccountCookie(connection.providerSpecificData, effectiveProxy);
    return cookie ?
    { valid: true, error: null, refreshed: false, newTokens: null } :
    { valid: false, error: "Xiaomi account session expired. Sign in again.", refreshed: false };
  }
  const config = OAUTH_TEST_CONFIG[connection.provider];
  if (!config) return { valid: false, error: "Provider test not supported", refreshed: false };
  if (!connection.accessToken) return { valid: false, error: "No access token", refreshed: false };

  // Cursor uses protobuf API - can only verify token exists, not test endpoint
  if (config.tokenExists) {
    return { valid: true, error: null, refreshed: false, newTokens: null };
  }

  let accessToken = connection.accessToken;
  let refreshed = false;
  let newTokens = null;

  const tokenExpired = isTokenExpired(connection);
  // Front 2 (OmniRoute 697946381d): rotating-refresh providers (Codex/OpenAI
  // share one Auth0 client_id) mint a single-use refresh_token on every
  // refresh. Manually testing sibling accounts back-to-back would refresh them
  // in parallel and make Auth0 revoke the whole token family
  // (openai/codex#9648), killing every account but the last. Never
  // proactively refresh them here — probe with the current access_token and
  // let the reactive, serialized 401 path (or the next real request) handle
  // genuine expiry. Same guard as quotaAutoPing.js.
  if (
  config.refreshable &&
  tokenExpired &&
  connection.refreshToken &&
  rotationGroupFor(connection.provider) === null)
  {
    const tokens = await refreshOAuthToken(connection, effectiveProxy);
    if (tokens) {
      accessToken = tokens.accessToken;
      refreshed = true;
      newTokens = tokens;
    } else {
      return { valid: false, error: "Token expired and refresh failed", refreshed: false };
    }
  }

  if (config.checkExpiry) {
    if (refreshed) return { valid: true, error: null, refreshed, newTokens };
    if (tokenExpired) return { valid: false, error: "Token expired", refreshed: false };
    return { valid: true, error: null, refreshed: false, newTokens: null };
  }

  try {
  if (connection.provider === "gemini-cli" || connection.provider === "antigravity" || connection.provider === "agy") {
    const initial = await probeCloudCodeAssistAccess(connection, accessToken, effectiveProxy);
    if (initial.valid) return { valid: true, error: null, refreshed, newTokens };

    if (initial.status === 401 && config.refreshable && !refreshed && connection.refreshToken) {
      const tokens = await refreshOAuthToken(connection, effectiveProxy);
      if (tokens?.accessToken) {
        refreshed = true;
        newTokens = tokens;
        const retry = await probeCloudCodeAssistAccess(connection, tokens.accessToken, effectiveProxy);
        if (retry.valid) return { valid: true, error: null, refreshed: true, newTokens: tokens };
        return { valid: false, error: retry.error, refreshed: true, newTokens: tokens };
      }
      return { valid: false, error: "Token invalid or revoked", refreshed: false };
    }

    return { valid: false, error: initial.error, refreshed, newTokens };
  }

  if (connection.provider === "cline") {
    const tryProbe = async (token) => {
      const res = await probeClineAccessToken(token, effectiveProxy);
      if (res.ok) return { valid: true, error: null, refreshed, newTokens };
      if (res.status === 401) return { valid: false, error: refreshed ? "API rejected token after refresh (401)" : "Token invalid or revoked", refreshed, newTokens };
      if (res.status === 403) return { valid: false, error: "Access denied", refreshed, newTokens };
      return { valid: false, error: `API returned ${res.status}`, refreshed, newTokens };
    };

    const initial = await tryProbe(accessToken);
    if (initial.valid || initial.error !== "Token invalid or revoked" || refreshed || !connection.refreshToken) {
      return initial;
    }

    const tokens = await refreshOAuthToken(connection, effectiveProxy);
    if (!tokens?.accessToken) {
      return { valid: false, error: "Token invalid or revoked", refreshed: false };
    }

    refreshed = true;
    newTokens = tokens;
    accessToken = tokens.accessToken;
    return await tryProbe(accessToken);
  }

    const gheBinding = connection.provider === "ghe-copilot" ?
      storedGheBinding(connection, gheSelectedProxy(connection, effectiveProxy), { refresh: true }) : null;
    const testUrl = gheBinding ? `${gheBinding.gheUrl}/api/v3/user` :
      config.buildUrl ? config.buildUrl(accessToken, connection) : config.url;
    const headers = config.noAuth ?
    { ...config.extraHeaders } :
    { [config.authHeader]: `${config.authPrefix}${accessToken}`, ...config.extraHeaders };
    if (connection.provider === "codex") {
      applyCodexAccountHeader(headers, connection.providerSpecificData);
    }
    const fetchOpts = { method: config.method, headers };
    if (config.body) fetchOpts.body = config.body;
    const res = gheBinding ? await gheBoundFetch(gheBinding, testUrl, fetchOpts) :
      await fetchWithConnectionProxy(testUrl, fetchOpts, effectiveProxy);

    const accepted = res.ok || config.acceptStatuses && config.acceptStatuses.includes(res.status);
    if (accepted) return { valid: true, error: null, refreshed, newTokens };

    // Generic OAuth endpoint failures do not establish credential rejection.
    // Preserve saved metadata through testSingleConnection's unavailable boundary.
    if (res.status === 429 || res.status >= 500) {
      return { valid: false, unavailable: true, error: "Provider unavailable - try again later", refreshed, newTokens };
    }

    if (res.status === 401 && config.refreshable && !refreshed && connection.refreshToken) {
      const tokens = await refreshOAuthToken(connection, effectiveProxy);
      if (tokens?.accessToken) {
        refreshed = true;
        newTokens = tokens;
        if (connection.provider === "codex") {
          // The refresh grant has already rotated even when the follow-up
          // probe fails. Commit the replacement before attempting that probe.
          const commit = await updateProviderConnection(connection.id, {
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            idToken: tokens.idToken,
            lastRefreshAt: tokens.lastRefreshAt,
            expiresIn: tokens.expiresIn,
            expiresAt: tokens.expiresAt
          }, {
            expectedRefreshContext: providerRefreshContext(connection),
            returnCommitResult: true
          });
          if (!commit?.applied) {
            return { valid: false, unavailable: true, error: "Provider credentials changed during the test" };
          }
        }
        if (connection.provider === "codex") newTokens = null;
        const retryUrl = config.buildUrl ? config.buildUrl(tokens.accessToken, connection) : testUrl;
        const retryHeaders = config.noAuth ?
        { ...config.extraHeaders } :
        { [config.authHeader]: `${config.authPrefix}${tokens.accessToken}`, ...config.extraHeaders };
        if (connection.provider === "codex") {
          applyCodexAccountHeader(retryHeaders, connection.providerSpecificData);
        }
        const retryOpts = { method: config.method, headers: retryHeaders };
        if (config.body) retryOpts.body = config.body;
        const retryRes = await fetchWithConnectionProxy(retryUrl, retryOpts, effectiveProxy);
        const retryAccepted = retryRes.ok || config.acceptStatuses && config.acceptStatuses.includes(retryRes.status);
        if (retryAccepted) {
          return { valid: true, error: null, refreshed: true, newTokens: connection.provider === "codex" ? null : tokens };
        }
        if (retryRes.status === 429 || retryRes.status >= 500) {
          return { valid: false, unavailable: true, error: "Provider unavailable - try again later", refreshed, newTokens };
        }
        return { valid: false, error: retryRes.status === 401 ? "API rejected token after refresh (401)" : retryRes.status === 403 ? "Access denied" : `API returned ${retryRes.status}`, refreshed, newTokens };
      }
      return { valid: false, error: "Token invalid or revoked (refresh failed)", refreshed: false };
    }

    if (res.status === 401) return { valid: false, error: refreshed ? "API rejected token after refresh (401)" : "Token invalid or revoked", refreshed, newTokens };
    if (res.status === 403) return { valid: false, error: "Access denied", refreshed, newTokens };
    return { valid: false, error: `API returned ${res.status}`, refreshed, newTokens };
  } catch (err) {
    // Do not turn SSRF blocks or arbitrary application errors into outages.
    if (!(err instanceof OutboundUrlGuardError) && (err.name === "TimeoutError" || err.name === "AbortError")) {
      return { valid: false, unavailable: true, error: "Provider unavailable - request interrupted", refreshed, newTokens };
    }
    return { valid: false, error: refreshed ? "Provider probe failed after token refresh" : err.message, refreshed, newTokens };
  }
}

let providerTestFetchOverride = null;

/** Test seam for asserting that validation retains its resolved proxy context. */
export function __setProviderTestFetchForTesting(fetchFn) {
  const previous = providerTestFetchOverride;
  providerTestFetchOverride = fetchFn;
  return () => {providerTestFetchOverride = previous;};
}

const CONNECTION_TEST_TIMEOUT_MS = 15_000;

/**
 * Route a connection probe through its resolved proxy with a 15-second
 * deadline, without discarding cancellation supplied by the caller.
 */
export async function fetchWithConnectionProxy(url, options = {}, effectiveProxy = null) {
  const timeoutSignal = AbortSignal.timeout(CONNECTION_TEST_TIMEOUT_MS);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;
  const boundedOptions = { ...options, signal };
  if (providerTestFetchOverride) return providerTestFetchOverride(url, boundedOptions, effectiveProxy);
  const { proxyAwareFetch } = await import("open-sse/utils/proxyFetch.js");
  return proxyAwareFetch(url, boundedOptions, effectiveProxy);
}

const LOCAL_OPENAI_COMPATIBLE_PROVIDERS = new Set([
"9router",
"lm-studio",
"vllm",
"lemonade",
"llamafile",
"llama-cpp",
"mlx",
"triton",
"docker-model-runner",
"xinference",
"oobabooga"]
);

export function resolveLocalOpenAICompatibleBaseUrl(connection) {
  const { provider } = connection;
  if (!LOCAL_OPENAI_COMPATIBLE_PROVIDERS.has(provider)) return null;

  const cfg = AI_PROVIDERS[provider] || PROVIDERS[provider];
  const registryBaseUrl = cfg?.transport?.baseUrl || cfg?.defaultBaseUrl || cfg?.baseUrl;
  const raw = connection.providerSpecificData?.baseUrl || connection.baseUrl || registryBaseUrl;
  if (!raw) return null;

  return raw.replace(/\/chat\/completions\/?$/, "").replace(/\/+$/, "");
}

async function exchangeGigaChatApiKey(apiKey, effectiveProxy = null) {
  const cfg = PROVIDERS.gigachat;
  const res = await fetchWithConnectionProxy(cfg.tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      Authorization: `Basic ${apiKey}`,
      RqUID: crypto.randomUUID()
    },
    body: new URLSearchParams({ scope: cfg.tokenScope || "GIGACHAT_API_PERS" })
  }, effectiveProxy);

  if (!res.ok) return null;
  const token = await res.json().catch(() => null);
  return token?.access_token || null;
}

async function testRegistryOpenAIConnection(connection, effectiveProxy = null) {
  const cfg = PROVIDERS[connection.provider];
  if (!cfg || cfg.format !== "openai" || !cfg.baseUrl) return null;
  if (cfg.noAuth) return { valid: true, error: null };

  const headers = { "Content-Type": "application/json", ...(cfg.headers || {}) };
  if (cfg.authHeader === "x-api-key") headers["X-API-Key"] = connection.apiKey;else
  headers.Authorization = `Bearer ${connection.apiKey}`;

  if (cfg.probeUsesBaseUrl) {
    const res = await fetchWithConnectionProxy(cfg.baseUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: connection.defaultModel || getDefaultModel(connection.provider) || "test",
        messages: [{ role: "user", content: "ping" }],
        max_tokens: 10,
        stream: false
      })
    }, effectiveProxy);
    const valid = res.status !== 401 && res.status !== 403;
    return { valid, error: valid ? null : "Invalid API key" };
  }

  // Use cfg.modelsUrl when present; scoped providers may not expose /models
  // beside their chat endpoint.
  const modelsUrl = cfg.modelsUrl || cfg.baseUrl.replace(/\/chat\/completions$/, "/models").replace(/\/chatbot$/, "/models");
  try {
    const modelsRes = await fetchWithConnectionProxy(modelsUrl, { headers }, effectiveProxy);
    if (modelsRes.status === 401 || modelsRes.status === 403) {
      return { valid: false, error: "Invalid API key" };
    }
    if (modelsRes.ok) return { valid: true, error: null };
  } catch {

    // Fall back to chat below.
  }
  const res = await fetchWithConnectionProxy(cfg.baseUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: connection.defaultModel || getDefaultModel(connection.provider) || "test",
      messages: [{ role: "user", content: "ping" }],
      max_tokens: 10,
      stream: false
    })
  }, effectiveProxy);
  const valid = res.status !== 401 && res.status !== 403;
  return { valid, error: valid ? null : "Invalid API key" };
}

// proxyAwareFetch refuses a guarded probe dispatcher on a proxy route before any byte is sent, since the
// proxy would bypass the guard's DNS check. That refusal says nothing about the credential.
const GUARDED_PROBE_PROXY_REFUSAL = "Guarded provider probe cannot use an outbound proxy";
const UNVERIFIED_PROXY_TEST_ERROR = "Not verified: provider probes cannot use this connection's outbound proxy, so nothing was sent";

/** The exact predispatch proxy refusal, thrown or returned as a blocked probe result. */
function isGuardedProbeProxyRefusal(value) {
  if (!value) return false;
  if (value instanceof OutboundUrlGuardError) return value.code === "OUTBOUND_URL_GUARD_BLOCKED" && value.message === GUARDED_PROBE_PROXY_REFUSAL;
  return value.blocked === true && value.error === GUARDED_PROBE_PROXY_REFUSAL;
}

/** Unverified, not invalid: testSingleConnection keeps the stored status and error unchanged. */
const unverifiedTestResult = (error) => ({ valid: false, skipped: true, unverified: true, error });

async function testApiKeyConnection(connection, effectiveProxy = null) {
  if (["codebuddy-cn", "codebuddy-intl"].includes(connection.provider) && connection.accessToken) {
    return testOAuthConnection(connection, effectiveProxy);
  }
  if (connection.provider === "opencode-server") {
    const result = await fetchOpenCodeServerModels(connection);
    return { valid: !result.error, error: result.error ?? null };
  }
  if (isOpenAICompatibleProvider(connection.provider)) {
    const modelsBase = connection.providerSpecificData?.baseUrl;
    if (!modelsBase) return { valid: false, error: "Missing base URL" };
    try {
      const res = await fetchWithConnectionProxy(`${modelsBase.replace(/\/$/, "")}/models`, {
        // Keyless nodes get no auth header: an empty Bearer is rejected by stacked gateways.
        headers: connection.apiKey ? { "Authorization": `Bearer ${connection.apiKey}` } : {}
      }, effectiveProxy);
      return { valid: res.ok, error: res.ok ? null : "Invalid API key or base URL" };
    } catch (err) {
      return { valid: false, error: err.message };
    }
  }

  if (isAnthropicCompatibleProvider(connection.provider)) {
    let modelsBase = connection.providerSpecificData?.baseUrl;
    if (!modelsBase) return { valid: false, error: "Missing base URL" };
    try {
      modelsBase = modelsBase.replace(/\/$/, "");
      if (modelsBase.endsWith("/messages")) modelsBase = modelsBase.slice(0, -9);
      if (modelsBase.endsWith("/v1")) modelsBase = modelsBase.slice(0, -3);
      const messagesUrl = `${modelsBase}/v1/messages`;
      const model = connection.defaultModel || ANTHROPIC_VALIDATION_MODEL;
      const headers = { "anthropic-version": "2023-06-01", "content-type": "application/json" };
      if (connection.apiKey) {
        headers["x-api-key"] = connection.apiKey;
        headers.Authorization = `Bearer ${connection.apiKey}`;
      }
      const res = await fetchWithConnectionProxy(messagesUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model,
          max_tokens: 10,
          messages: [{ role: "user", content: "test" }]
        })
      }, effectiveProxy);
      // 400/529 still confirms key accepted; only 401/403 = bad key
      const valid = res.status !== 401 && res.status !== 403;
      return { valid, error: valid ? null : "Invalid API key or base URL" };
    } catch (err) {
      return { valid: false, error: err.message };
    }
  }

  const localBaseUrl = resolveLocalOpenAICompatibleBaseUrl(connection);
  if (localBaseUrl) {
    try {
      const authHeaders = connection.apiKey ? { Authorization: `Bearer ${connection.apiKey}` } : undefined;

      const modelsRes = await fetchWithConnectionProxy(`${localBaseUrl}/models`, authHeaders ? { headers: authHeaders } : {}, effectiveProxy);
      if (modelsRes.ok) {
        return { valid: true, error: null };
      }
      if (modelsRes.status === 401 || modelsRes.status === 403) {
        return { valid: false, error: "Invalid API key" };
      }

      const chatHeaders = connection.apiKey ?
      { Authorization: `Bearer ${connection.apiKey}`, "content-type": "application/json" } :
      { "content-type": "application/json" };
      const chatRes = await fetchWithConnectionProxy(
        `${localBaseUrl}/chat/completions`,
        {
          method: "POST",
          headers: chatHeaders,
          body: JSON.stringify({
            model: connection.defaultModel || getDefaultModel(connection.provider) || "test",
            max_tokens: 10,
            messages: [{ role: "user", content: "test" }]
          })
        },
        effectiveProxy
      );
      if (chatRes.ok) {
        return { valid: true, error: null };
      }
      if (chatRes.status === 401 || chatRes.status === 403) {
        return { valid: false, error: "Invalid API key" };
      }
      return { valid: false, error: "Invalid endpoint" };
    } catch (err) {
      return { valid: false, error: err.message };
    }
  }

  try {
    switch (connection.provider) {
      case "cloudflare-ai":{
          const psd = connection.providerSpecificData || {};
          const accountId = psd.accountId;
          if (!accountId) return { valid: false, error: "Missing Account ID" };
          const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`;
          const res = await fetchWithConnectionProxy(url, {
            method: "POST",
            headers: { "Authorization": `Bearer ${connection.apiKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({ model: getDefaultModel("cloudflare-ai"), messages: [{ role: "user", content: "test" }], max_tokens: 10 })
          }, effectiveProxy);
          const valid = res.status !== 401 && res.status !== 403 && res.status !== 404;
          return { valid, error: valid ? null : "Invalid API token or Account ID" };
        }
      case "gigachat":{
          const accessToken = await exchangeGigaChatApiKey(connection.apiKey, effectiveProxy);
          if (!accessToken) return { valid: false, error: "Invalid API key" };
          const res = await fetchWithConnectionProxy(PROVIDERS.gigachat.modelsUrl || "https://gigachat.devices.sberbank.ru/api/v1/models", {
            headers: { Authorization: `Bearer ${accessToken}` }
          }, effectiveProxy);
          const valid = res.status !== 401 && res.status !== 403;
          return { valid, error: valid ? null : "Invalid API key" };
        }
      case "azure":{
          const psd = connection.providerSpecificData || {};
          const endpoint = (psd.azureEndpoint || "").replace(/\/$/, "");
          const deployment = psd.deployment || "gpt-4";
          const apiVersion = psd.apiVersion || "2024-10-01-preview";
          const url = `${endpoint}/openai/deployments/${deployment}/chat/completions?api-version=${apiVersion}`;
          const headers = { "api-key": connection.apiKey, "Content-Type": "application/json" };
          if (psd.organization) headers["OpenAI-Organization"] = psd.organization;
          const res = await fetchWithConnectionProxy(url, {
            method: "POST", headers,
            body: JSON.stringify({ messages: [{ role: "user", content: "test" }], max_completion_tokens: 1 })
          }, effectiveProxy);
          const valid = res.status !== 401 && res.status !== 403;
          return { valid, error: valid ? null : "Invalid API key or Azure configuration" };
        }
      case "kimchi":{
          const res = await fetchWithConnectionProxy(
            KIMCHI_CONFIG.validationUrl,
            {
              method: "GET",
              headers: {
                Accept: "application/json",
                Authorization: `Bearer ${connection.apiKey}`,
                "User-Agent": "kimchi/0.1.40"
              }
            },
            effectiveProxy
          );
          return { valid: res.ok, error: res.ok ? null : "Invalid API key", refreshed: false };
        }
      case "openai":{
          const res = await fetchWithConnectionProxy("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "vercel-ai-gateway":{
          const res = await fetchWithConnectionProxy("https://ai-gateway.vercel.sh/v1/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "anthropic":{
          const res = await fetchWithConnectionProxy("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: { "x-api-key": connection.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
            body: JSON.stringify({ model: ANTHROPIC_VALIDATION_MODEL, max_tokens: 10, messages: [{ role: "user", content: "test" }] })
          }, effectiveProxy);
          const valid = res.status !== 401;
          return { valid, error: valid ? null : "Invalid API key" };
        }
      case "gemini":{
          const res = await fetchWithConnectionProxy(`https://generativelanguage.googleapis.com/v1/models?key=${connection.apiKey}`, {}, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "openrouter":{
          const res = await fetchWithConnectionProxy("https://openrouter.ai/api/v1/auth/key", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "glm":{
          const res = await fetchWithConnectionProxy("https://api.z.ai/api/anthropic/v1/messages", {
            method: "POST",
            headers: { "x-api-key": connection.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
            body: JSON.stringify({ model: "glm-4.7", max_tokens: 10, messages: [{ role: "user", content: "test" }] })
          }, effectiveProxy);
          const valid = res.status !== 401 && res.status !== 403;
          return { valid, error: valid ? null : "Invalid API key" };
        }
      case "bigmodel":{
          const res = await testRegistryOpenAIConnection(connection, effectiveProxy);
          if (res) return res;
          break;
        }
      case "glm-cn":{
          const res = await fetchWithConnectionProxy("https://open.bigmodel.cn/api/coding/paas/v4/chat/completions", {
            method: "POST",
            headers: { "Authorization": `Bearer ${connection.apiKey}`, "content-type": "application/json" },
            body: JSON.stringify({ model: "glm-4.7", max_tokens: 10, messages: [{ role: "user", content: "test" }] })
          }, effectiveProxy);
          const valid = res.status !== 401 && res.status !== 403;
          return { valid, error: valid ? null : "Invalid API key" };
        }
      case "minimax":
      case "minimax-cn":{
          const endpoints = { minimax: "https://api.minimax.io/anthropic/v1/messages", "minimax-cn": "https://api.minimaxi.com/anthropic/v1/messages" };
          const res = await fetchWithConnectionProxy(endpoints[connection.provider], {
            method: "POST",
            headers: { "x-api-key": connection.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
            body: JSON.stringify({ model: "minimax-m2", max_tokens: 10, messages: [{ role: "user", content: "test" }] })
          }, effectiveProxy);
          const valid = res.status !== 401 && res.status !== 403;
          return { valid, error: valid ? null : "Invalid API key" };
        }
      case "kimi":{
          const res = await fetchWithConnectionProxy(KIMI_PLATFORM_CHAT_URL, {
            method: "POST",
            headers: { Authorization: `Bearer ${connection.apiKey}`, "content-type": "application/json" },
            body: JSON.stringify({ model: "kimi-for-coding", max_tokens: 10, messages: [{ role: "user", content: "test" }] })
          }, effectiveProxy);
          const valid = res.status !== 401 && res.status !== 403;
          return { valid, error: valid ? null : "Invalid API key" };
        }
      case "alicode":
      case "alicode-intl":{
          // Aliyun Coding Plan uses OpenAI-compatible API
          const aliBaseUrl = connection.provider === "alicode-intl" ?
          "https://coding-intl.dashscope.aliyuncs.com/v1/chat/completions" :
          "https://coding.dashscope.aliyuncs.com/v1/chat/completions";
          const res = await fetchWithConnectionProxy(aliBaseUrl, {
            method: "POST",
            headers: { "Authorization": `Bearer ${connection.apiKey}`, "content-type": "application/json" },
            body: JSON.stringify({ model: getDefaultModel(connection.provider), max_tokens: 10, messages: [{ role: "user", content: "test" }] })
          }, effectiveProxy);
          const valid = res.status !== 401 && res.status !== 403;
          return { valid, error: valid ? null : "Invalid API key" };
        }
      case "volcengine-ark":
      case "byteplus":{
          const res = await fetchWithConnectionProxy(PROVIDERS[connection.provider]?.baseUrl, {
            method: "POST",
            headers: { "Authorization": `Bearer ${connection.apiKey}`, "content-type": "application/json" },
            body: JSON.stringify({ model: getDefaultModel(connection.provider), max_tokens: 10, messages: [{ role: "user", content: "test" }] })
          }, effectiveProxy);
          const valid = connection.provider === "byteplus" ?
          await isByteplusKeyAccepted(res) :
          res.status !== 401 && res.status !== 403;
          return { valid, error: valid ? null : "Invalid API key" };
        }
      case "deepseek":{
          const res = await fetchWithConnectionProxy("https://api.deepseek.com/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "groq":{
          const res = await fetchWithConnectionProxy("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "mistral":{
          const res = await fetchWithConnectionProxy("https://api.mistral.ai/v1/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "xai":{
          const res = await fetchWithConnectionProxy("https://api.x.ai/v1/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "nvidia":{
          const res = await fetchWithConnectionProxy("https://integrate.api.nvidia.com/v1/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "perplexity":{
          const res = await fetchWithConnectionProxy("https://api.perplexity.ai/v1/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "together":{
          const res = await fetchWithConnectionProxy("https://api.together.xyz/v1/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "tokenrouter":{
          const baseUrl = connection.providerSpecificData?.baseUrl || "https://api.tokenrouter.com/v1";
          const res = await fetchWithConnectionProxy(`${baseUrl.replace(/\/$/, "")}/models`, {
            headers: { Authorization: `Bearer ${connection.apiKey}` }
          }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key or base URL" };
        }
      case "fireworks":{
          const res = await fetchWithConnectionProxy("https://api.fireworks.ai/inference/v1/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "cerebras":{
          const res = await fetchWithConnectionProxy("https://api.cerebras.ai/v1/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "novita":{
          const res = await fetchWithConnectionProxy("https://api.novita.ai/openai/v1/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "cohere":{
          const res = await fetchWithConnectionProxy(PROVIDERS.cohere.validateUrl, { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "nebius":{
          const res = await fetchWithConnectionProxy("https://api.studio.nebius.ai/v1/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "siliconflow":{
          const res = await fetchWithConnectionProxy("https://api.siliconflow.com/v1/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "hyperbolic":{
          const res = await fetchWithConnectionProxy("https://api.hyperbolic.xyz/v1/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "ollama":{
          const res = await fetchWithConnectionProxy("https://ollama.com/api/tags", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          // Public tags proves reachability, not account-key validity.
          if (res.ok) return { valid: false, skipped: true, error: "Model endpoint reachable; credentials not verified" };
          return { valid: false, error: "Invalid API key" };
        }
      case "ollama-local":{
          const host = resolveOllamaLocalHost(connection);
          const res = await fetchWithConnectionProxy(`${host}/api/tags`, {}, effectiveProxy);
          if (res.ok && connection.apiKey) return { valid: false, skipped: true, error: "Model endpoint reachable; credentials not verified" };
          return { valid: res.ok, error: res.ok ? null : `Ollama not reachable at ${host}` };
        }
      case "deepgram":{
          const res = await fetchWithConnectionProxy("https://api.deepgram.com/v1/projects", { headers: { Authorization: `Token ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "assemblyai":{
          return probeAssemblyAiKey(connection.apiKey, (url, options) => fetchWithConnectionProxy(url, options, effectiveProxy));
        }
      case "nanobanana":{
          const res = await fetchWithConnectionProxy("https://api.nanobananaapi.ai/v1/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "fal-ai":{
          const res = await fetchWithConnectionProxy("https://api.fal.ai/v1/models?limit=1", { headers: { Authorization: `Key ${connection.apiKey}` } }, effectiveProxy);
          const valid = res.status !== 401 && res.status !== 403;
          return { valid, error: valid ? null : "Invalid API key" };
        }
      case "huggingface":{
          // Keep transient whoami failures from overwriting the saved connection status.
          const res = await fetchWithConnectionProxy("https://huggingface.co/api/whoami-v2", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy).catch(() => null);
          if (!res) return { valid: false, unavailable: true, error: "HuggingFace token check unavailable" };
          if (res.ok) return { valid: true, error: null };
          if (res.status === 401 || res.status === 403) return { valid: false, error: "Invalid API key" };
          return { valid: false, unavailable: true, error: "HuggingFace token check unavailable" };
        }
      case "chutes":{
          const res = await fetchWithConnectionProxy("https://llm.chutes.ai/v1/models", { headers: { Authorization: `Bearer ${connection.apiKey}` } }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }

      case "copilot-m365-web":{
          const params = resolveConnectionParams(connection);
          if (!("error" in params)) {
            return { valid: true, error: null, refreshed: false, newTokens: null };
          }
          return { valid: false, error: params.error, refreshed: false, newTokens: null };
        }

      case "t3-web":{
          if (effectiveProxy?.vercelRelayUrl) {
            return { valid: false, error: "T3 Chat sessions require a route without an HTTP relay." };
          }
          return validateT3Session(connection, (url, options) => fetchWithConnectionProxy(url, options, effectiveProxy));
        }

      case "perplexity-web":{
          const res = await fetchWithConnectionProxy("https://www.perplexity.ai/api/auth/session", {
            method: "GET",
            headers: {
              "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36",
              Cookie: buildPerplexitySessionCookie(connection.apiKey)
            }
          }, effectiveProxy);
          if (!res.ok) return { valid: false, error: "Invalid session cookie" };
          const data = await res.json().catch(() => null);
          const valid = !!(data && data.user);
          return { valid, error: valid ? null : "Session expired — re-paste cookie" };
        }
      case "opencode-go":{
          /** Guard the authenticated usage probe and retain the resolved connection route. */
          const res = await guardedProbeFetch(
            OPENCODE_GO_USAGE_URL,
            { headers: { Authorization: `Bearer ${connection.apiKey}`, Accept: "application/json" } },
            undefined,
            (url, options) => fetchWithConnectionProxy(url, options, effectiveProxy)
          );
          return classifyOpenCodeGoValidation(res, await res.text().catch(() => ""));
        }
      case "opencode-zen":{
          const res = await fetchWithConnectionProxy("https://opencode.ai/zen/v1/chat/completions", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${connection.apiKey}` },
            body: JSON.stringify({ model: getDefaultModel("opencode-zen") || "big-pickle", messages: [{ role: "user", content: "ping" }], max_tokens: 10, stream: false })
          }, effectiveProxy);
          const valid = res.status !== 401 && res.status !== 403;
          return { valid, error: valid ? null : "Invalid API key" };
        }
      case "xiaomi-mimo":
      case "xiaomi-tokenplan":{
          const baseUrls = { "xiaomi-mimo": "https://api.xiaomimimo.com/v1", "xiaomi-tokenplan": resolveXiaomiTokenplanBaseUrl(connection) };
          const res = await fetchWithConnectionProxy(`${baseUrls[connection.provider]}/models`, {
            headers: { Authorization: `Bearer ${connection.apiKey}` }
          }, effectiveProxy);
          // A valid Token Plan key may lack permission to list models (upstream #3311).
          const valid = res.ok || connection.provider === "xiaomi-tokenplan" && res.status === 403;
          return { valid, error: valid ? null : "Invalid API key" };
        }
      case "blackbox":{
          const baseUrl = PROVIDERS["blackbox"]?.baseUrl?.replace(/\/chat\/completions$/, "") || "https://api.blackbox.ai/v1";
          const res = await fetchWithConnectionProxy(`${baseUrl}/models`, {
            headers: { Authorization: `Bearer ${connection.apiKey}` }
          }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "pollinations":{
          const baseUrl = PROVIDERS["pollinations"]?.baseUrl?.replace(/\/chat\/completions\/?$/, "") || "https://gen.pollinations.ai/v1";
          const headers = connection.apiKey ? { Authorization: `Bearer ${connection.apiKey}` } : {};
          const res = await fetchWithConnectionProxy(`${baseUrl}/models`, { headers }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Pollinations test failed" };
        }
      case "nan":
      case "paraloncloud":
      case "nube":
      case "kenari":{
          const config = PROVIDERS[connection.provider] || {};
          const validateUrl = config.validateUrl || config.baseUrl?.replace(/\/chat\/completions\/?$/, "/models");
          if (!validateUrl) return { valid: false, error: "Provider test not supported" };
          const res = await fetchWithConnectionProxy(validateUrl, {
            headers: { Authorization: `Bearer ${connection.apiKey}` }
          }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "digitalocean":{
          const res = await fetchWithConnectionProxy("https://inference.do-ai.run/v1/models", {
            headers: { Authorization: `Bearer ${connection.apiKey}` }
          }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "puter":{
          const baseUrl = PROVIDERS["puter"]?.baseUrl?.replace(/\/chat\/completions\/?$/, "") || "https://api.puter.com/puterai/openai/v1";
          const res = await fetchWithConnectionProxy(`${baseUrl}/models`, {
            headers: { Authorization: `Bearer ${connection.apiKey}` }
          }, effectiveProxy);
          return { valid: res.ok, error: res.ok ? null : "Invalid API key" };
        }
      case "bailian-coding-plan":{
          const cfg = PROVIDERS[connection.provider];
          const res = await fetchWithConnectionProxy(cfg.baseUrl, {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${connection.apiKey}`,
              "anthropic-version": "2023-06-01",
              "content-type": "application/json",
              ...(cfg.headers || {})
            },
            body: JSON.stringify({
              model: getDefaultModel(connection.provider) || "claude-sonnet-4-20250514",
              max_tokens: 10,
              messages: [{ role: "user", content: "test" }]
            })
          }, effectiveProxy);
          const valid = res.status !== 401 && res.status !== 403;
          return { valid, error: valid ? null : "Invalid API key" };
        }
      case "agentrouter":{
          const cfg = PROVIDERS[connection.provider];
          const res = await fetchWithConnectionProxy(cfg.baseUrl, {
            method: "POST",
            headers: {
              "x-api-key": connection.apiKey,
              "anthropic-version": "2023-06-01",
              "content-type": "application/json",
              ...(cfg.headers || {})
            },
            body: JSON.stringify({
              model: getDefaultModel(connection.provider) || "claude-sonnet-4-20250514",
              max_tokens: 10,
              messages: [{ role: "user", content: "test" }]
            })
          }, effectiveProxy);
          const valid = res.status !== 401 && res.status !== 403;
          return { valid, error: valid ? null : "Invalid API key" };
        }
      case "qoder":
      case "qoder-cn":{
          // A successful PAT-to-job-token exchange proves the personal token.
          const exchangeUrl = connection.provider === "qoder-cn" ?
          "https://openapi.qoder.com.cn/api/v1/jobToken/exchange" :
          "https://openapi.qoder.sh/api/v1/jobToken/exchange";
          const raw = connection.apiKey || "";
          const pat = raw.startsWith("pt-") ? raw : `pt-${raw}`;
          const res = await fetchWithConnectionProxy(
            exchangeUrl,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
                "Cosy-Version": "1.0.1",
                "Cosy-ClientType": "5"
              },
              body: JSON.stringify({ personal_token: pat })
            },
            effectiveProxy
          );
          return { valid: res.ok, error: res.ok ? null : "Invalid Personal Access Token" };
        }
      case "codebuddy-cn": {
        if (connection.authType === "auth_token") {
          // Staged auth_token connections carry the OAuth bearer token in apiKey.
          // Probe the billing endpoint — code:0 means valid, 401/403 means revoked/invalid.
          const billingUrl = PROVIDERS["codebuddy-cn"]?.usage?.url || "https://copilot.tencent.com/v2/billing/meter/get-user-resource";
          const res = await fetchWithConnectionProxy(billingUrl, {
            method: "POST",
            headers: {
              ...(PROVIDERS["codebuddy-cn"]?.headers || {}),
              Authorization: `Bearer ${connection.apiKey}`,
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: "{}",
          }, effectiveProxy);
          if (res.status === 401 || res.status === 403) {
            return { valid: false, error: "Token invalid or revoked" };
          }
          if (res.status === 429 || res.status >= 500) {
            return { valid: false, unavailable: true, error: "Provider unavailable - try again later" };
          }
          if (!res.ok) {
            return { valid: false, error: `API returned ${res.status}` };
          }
          const data = await res.json().catch(() => null);
          if (data && Number.isFinite(data.code) && data.code !== 0) {
            return { valid: false, error: data.msg || "Token rejected by CodeBuddy" };
          }
          return { valid: true, error: null };
        }
        return probeCodeBuddyKey(connection.provider, connection.apiKey,
          (url, options) => fetchWithConnectionProxy(url, options, effectiveProxy));
      }
      case "codebuddy-intl":
        return probeCodeBuddyKey(connection.provider, connection.apiKey,
          (url, options) => fetchWithConnectionProxy(url, options, effectiveProxy));
      default:{
          const result = await probeRegistryProvider(
            connection.provider,
            connection.apiKey,
            (url, options) => fetchWithConnectionProxy(url, options, effectiveProxy),
            connection.providerSpecificData || {},
            { sessionToken: connection.sessionToken }
          );
          if (result) {
            if (isGuardedProbeProxyRefusal(result)) return unverifiedTestResult(UNVERIFIED_PROXY_TEST_ERROR);
            if (!result.blocked && (result.unavailable === true || result.status >= 500)) {
              return { valid: false, unavailable: true, error: result.error || "Provider unavailable - try again later" };
            }
            return {
              valid: result.valid,
              error: result.valid ? null : result.error || "Invalid API key"
            };
          }
          return { valid: false, error: "Provider test not supported" };
        }
    }
  } catch (err) {
    if (isGuardedProbeProxyRefusal(err)) return unverifiedTestResult(UNVERIFIED_PROXY_TEST_ERROR);
    return { valid: false, error: err.message };
  }
}

/**
 * Test a single connection by ID, update DB, and return result.
 * An unverified result (no request reached a verdict) is returned without writing the row.
 */
export async function testSingleConnection(id) {
  const connection = await getProviderConnectionById(id);
  if (!connection) return { valid: false, error: "Connection not found", latencyMs: 0, testedAt: new Date().toISOString() };
  if (connection.provider === "devin-cli-agentic") {
    return { valid: false, skipped: true, error: "Verify the local Devin CLI with a model request", latencyMs: 0, testedAt: new Date().toISOString() };
  }
  if (isConversationProbeProvider(connection.provider)) {
    if (connection.provider === "yuanbao-web" && !buildYuanbaoCookie(connection.apiKey).hasToken) {
      return { valid: false, error: "Paste a Yuanbao cookie containing hy_user and hy_token", latencyMs: 0, testedAt: new Date().toISOString() };
    }
    if (connection.provider === "copilot-web") {
      const check = checkCopilotWebCredential(connection.apiKey || connection.providerSpecificData?.cookie);
      if (check.expired) return { valid: false, error: check.error, latencyMs: 0, testedAt: new Date().toISOString() };
    }
    if (connection.provider === "poe-web" && !parsePoeCookie(connection.apiKey)) {
      return { valid: false, error: "Paste the p-b cookie value or a Cookie header with exactly one p-b from poe.com", latencyMs: 0, testedAt: new Date().toISOString() };
    }
    if (connection.provider === "v0-vercel-web" && !v0SessionCookie({ apiKey: connection.apiKey })) {
      return { valid: false, error: "Paste the __vercel_session cookie value or a Cookie header with exactly one __vercel_session from v0.dev", latencyMs: 0, testedAt: new Date().toISOString() };
    }
    if (connection.provider === "zenmux-free" && !extractZenmuxCtoken(connection.apiKey)) {
      return { valid: false, error: "Invalid ZenMux cookie - paste the full zenmux.ai Cookie header including ctoken", latencyMs: 0, testedAt: new Date().toISOString() };
    }
    return { valid: false, skipped: true, error: skippedWebSessionError(connection.provider), latencyMs: 0, testedAt: new Date().toISOString() };
  }

  const effectiveProxy = await resolveConnectionProxyConfig(connection.providerSpecificData || {});

  if (effectiveProxy.connectionProxyEnabled && effectiveProxy.connectionProxyUrl && !effectiveProxy.vercelRelayUrl) {
    const proxyResult = await testProxyUrl({ proxyUrl: effectiveProxy.connectionProxyUrl, testUrl: (await getSettings()).proxyTestUrl });
    if (!proxyResult.ok) {
      const proxyError = sanitizeErrorMessage(
        proxyResult.error || `Proxy test failed with status ${proxyResult.status}`
      );
      await updateProviderConnection(id, {
        testStatus: "error",
        lastError: proxyError,
        lastErrorAt: new Date().toISOString()
      });
      return { valid: false, error: proxyError, latencyMs: 0, testedAt: new Date().toISOString() };
    }
  }

  const start = Date.now();
  let result;

  if (connection.authType === "apikey" || connection.authType === "cookie" || connection.authType === "auth_token") {
    result = await testApiKeyConnection(connection, effectiveProxy);
  } else {
    result = await testOAuthConnection(connection, effectiveProxy);
  }

  const latencyMs = Date.now() - start;
  const resultError = result.valid ?
  null :
  sanitizeErrorMessage(result.error || "Connection validation failed");

  // An unverified probe (no request reached a verdict) says nothing about the stored credential either.
  if (result.unverified === true && !result.newTokens) {
    return { valid: false, skipped: true, unverified: true, error: resultError, refreshed: false, latencyMs, testedAt: new Date().toISOString() };
  }
  // A provider outage says nothing about the stored credential or prior status.
  if (result.unavailable === true && !result.newTokens) {
    return { valid: false, unavailable: true, error: resultError, refreshed: !!result.refreshed, latencyMs, testedAt: new Date().toISOString() };
  }

  // A failed probe must not discard a refresh token already rotated upstream.
  const updateData = result.unavailable ? {} : {
    testStatus: result.skipped ? "unknown" : result.valid ? "active" : "error",
    lastError: resultError,
    lastErrorAt: result.valid ? null : new Date().toISOString()
  };

  if (result.refreshed && result.newTokens) {
    if (result.newTokens.accessToken) updateData.accessToken = result.newTokens.accessToken;
    if (result.newTokens.refreshToken) updateData.refreshToken = result.newTokens.refreshToken;
    if (result.newTokens.idToken) updateData.idToken = result.newTokens.idToken;
    if (result.newTokens.lastRefreshAt) updateData.lastRefreshAt = result.newTokens.lastRefreshAt;
    if (result.newTokens.expiresIn) updateData.expiresIn = result.newTokens.expiresIn;
    if (result.newTokens.expiresIn) {
      updateData.expiresAt = new Date(Date.now() + result.newTokens.expiresIn * 1000).toISOString();
    } else if (result.newTokens.expiresAt) {
      updateData.expiresAt = result.newTokens.expiresAt;
    }
    if (result.newTokens.providerSpecificData) {
      updateData.providerSpecificData = {
        ...(connection.providerSpecificData || {}),
        ...result.newTokens.providerSpecificData
      };
    }
  }

  await updateProviderConnection(id, updateData);

  return { valid: result.valid, ...(result.skipped ? { skipped: true } : null), ...(result.unavailable ? { unavailable: true } : null), error: resultError, refreshed: !!result.refreshed, latencyMs, testedAt: new Date().toISOString() };
}
