import { assertCodexLoginMode } from "@/lib/oauth/providerParity/codex/index.js";
import { normalizeKimiDeviceId } from "@/lib/oauth/providerParity/kimi/index.js";
import { assertMinimaxCodeWebAction } from "@/lib/oauth/providerParity/minimax-code/web.js";
import {
  assertGrokSignInMode,
  mapGrokImportedToken,
  parseGrokAuthJsonPaste } from
"@/lib/oauth/providerParity/xai-grok-cli/index.js";
import { isHosted } from "@/shared/utils/deploymentMode";
import "open-sse/utils/proxyFetch.js";

import { ORCAROUTER_ID } from "open-sse/providers/orcarouterCatalog.js";
import { normalizeGheUrl } from "open-sse/config/gheCopilot.js";
import { sanitizeErrorMessage } from "open-sse/utils/error.js";
import { NextResponse } from "next/server";

import {
  exchangeAndSaveAuthorizationCode,
  saveOAuthConnection,
  withOAuthProxyMetadata } from
"@/lib/oauth/flowCompletion.js";
import {
  cancelOAuthFlow,
  beginOAuthFlowIntent,
  claimOAuthFlow,
  consumeOAuthFlow,
  createOAuthFlow,
  getOAuthFlow,
  isOAuthFlowClaimActive,
  settleOAuthFlowClaim } from
"@/lib/oauth/flowStore.js";
import {
  extractCodexAccountInfo,
  generateAuthData,
  getProvider,
  pollForToken,
  requestDeviceCode } from
"@/lib/oauth/providers.js";
import { resolveOAuthProxySelection } from "@/lib/oauth/proxySelection.js";
import { codexWorkspaceFromMeta } from "@/lib/oauth/codexWorkspace.js";
import { GROK_BROWSER_REDIRECT_URI, defaultOAuthRedirectUri } from "@/lib/oauth/redirectUri.js";
import { ensureOutboundProxyInitialized } from "@/lib/network/initOutboundProxy";
import {
  clearCodexSession,
  clearXaiSession,
  getCodexSessionStatus,
  getXaiSessionStatus,
  registerCodexSession,
  registerXaiSession,
  startCodexProxy,
  startXaiProxy,
  stopCodexProxy,
  stopXaiProxy } from
"@/lib/oauth/utils/server";
import { createProviderConnection } from "@/lib/localDb";
import { isFunction, isNumber, isObject, isString } from "../../../../../shared/utils/typeChecks.js";
import { timingSafeCompare } from "../../../../../shared/utils/timingSafeCompare.js";

const NO_PKCE_DEVICE_PROVIDERS = new Set([
"github",
"kiro",
"kimi-coding",
"kimi-ai",
"kilocode",
"codebuddy-cn",
"qoder",
"qoder-cn",
"grok-cli",
"ghe-copilot",
"amazon-q",
"muse-code",
// WorkBuddy and Freebuff sign in with their own login state, not a PKCE pair.
"workbuddy",
"freebuff",
// Codex device flow: auth.openai.com issues the PKCE pair together with the
// device authorization code, so the client never sends a challenge of its own.
// Upstream provenance: router-for-me/CLIProxyAPI `sdk/auth/codex_device.go`
// at 6faa8d20b2673404cff70a2f2d9537ae0d0e684d.
"codex"]
);

// Device providers whose poll needs the private extraData stored with the flow.
const EXTRA_DATA_POLL_PROVIDERS = new Set([
"kiro",
"amazon-q",
"ghe-copilot",
"kimi-coding",
"kimi-ai",
// The Codex device poll needs the user code next to the device handle.
"codex"
]);

const NO_PKCE_POLL_PROVIDERS = new Set([
"github",
"muse-code",
"workbuddy",
"freebuff",
"kilocode",
"codebuddy-cn"]
);

const PUBLIC_DEVICE_FIELDS = [
"user_code",
"verification_uri",
"verification_uri_complete",
"verification_url",
"verification_url_complete",
"expires_in",
"interval"];

const fixedProxyOperations = new Map();
const SAFE_GET_META_KEYS = new Set(["baseUrl", "clientId"]);
const OAUTH_ERROR_STATUS = Object.freeze({
  OAUTH_VALIDATION_FAILED: 400,
  OAUTH_STATE_MISMATCH: 400,
  OAUTH_FLOW_CONFLICT: 409,
  OAUTH_SESSION_GONE: 410,
  // The dashboard closed the request: nginx-style "client closed request".
  OAUTH_CANCELLED: 499,
  OAUTH_UPSTREAM_FAILURE: 502
});

const CODEX_FINGERPRINT_MODES = new Set(["off", "device", "session", "full"]);

function codexFingerprintMode(input) {
  return CODEX_FINGERPRINT_MODES.has(input?.codexFingerprintMode) ?
  input.codexFingerprintMode :
  "session";
}

class OAuthRouteError extends Error {
  constructor(code, message, cause = null) {
    super(message, cause ? { cause } : undefined);
    this.name = "OAuthRouteError";
    this.code = code;
  }
}

function oauthRouteError(code, message, cause = null) {
  return new OAuthRouteError(code, message, cause);
}

function enforceSignInAction(provider, action) {
  if (provider === "minimax-code") {
    try {
      assertMinimaxCodeWebAction(action);
    } catch (error) {
      throw oauthRouteError("OAUTH_VALIDATION_FAILED", error.message, error);
    }
  }
  if (provider !== "grok-cli") return;
  const mode = action === "authorize" || action === "exchange" ? "browser" :
    action === "device-code" || action === "poll" ? "device" :
    action === "import-token" ? "import" :
    null;
  if (!mode) return;
  try {
    assertGrokSignInMode(mode);
  } catch (error) {
    throw oauthRouteError("OAUTH_VALIDATION_FAILED", error.message, error);
  }
}

function requireOAuthProvider(provider) {
  try {
    return getProvider(provider);
  } catch (error) {
    throw oauthRouteError(
      "OAUTH_VALIDATION_FAILED",
      "Unsupported OAuth provider",
      error
    );
  }
}

async function callOAuthUpstream(operation) {
  try {
    return await operation();
  } catch (error) {
    if (isString(error?.code) && error.code.startsWith("OAUTH_")) throw error;
    throw oauthRouteError(
      "OAUTH_UPSTREAM_FAILURE",
      error?.message || "OAuth provider request failed",
      error
    );
  }
}

function createBoundOAuthFlow(options) {
  try {
    return createOAuthFlow(options);
  } catch (error) {
    if (/superseded|already exists/i.test(error?.message || "")) {
      throw oauthRouteError(
        "OAUTH_FLOW_CONFLICT",
        error.message,
        error
      );
    }
    throw error;
  }
}

function claimBoundOAuthFlow({ flowId, state = null, provider, kind }) {
  const current = getOAuthFlow({ flowId, provider });
  if (!current) {
    const unscoped = getOAuthFlow({ flowId });
    if (unscoped && unscoped.provider !== provider) {
      throw oauthRouteError(
        "OAUTH_VALIDATION_FAILED",
        "OAuth provider did not match this flow"
      );
    }
    throw oauthRouteError(
      "OAUTH_SESSION_GONE",
      "OAuth session expired, was cancelled, or was already used"
    );
  }
  if (state && !timingSafeCompare(current.state, state)) {
    throw oauthRouteError(
      "OAUTH_STATE_MISMATCH",
      "OAuth state did not match this flow"
    );
  }
  if (current.kind !== kind) {
    throw oauthRouteError(
      "OAUTH_VALIDATION_FAILED",
      "OAuth flow type did not match this operation"
    );
  }
  if (current.status !== "active") {
    throw oauthRouteError(
      "OAUTH_FLOW_CONFLICT",
      "OAuth flow is already being processed"
    );
  }

  const claim = claimOAuthFlow({ flowId, state: state || undefined, provider });
  if (claim) return claim;

  const remaining = getOAuthFlow({ flowId, provider });
  throw oauthRouteError(
    remaining ? "OAUTH_FLOW_CONFLICT" : "OAUTH_SESSION_GONE",
    remaining ?
    "OAuth flow is already being processed" :
    "OAuth session expired, was cancelled, or was already used"
  );
}

function normalizeOAuthCompletionError(error) {
  if (error?.code) return error;
  if (/cancelled or superseded before commit/i.test(error?.message || "")) {
    return oauthRouteError("OAUTH_SESSION_GONE", error.message, error);
  }
  return error;
}

async function withFixedProxyOperation(provider, operation) {
  const previous = fixedProxyOperations.get(provider) || Promise.resolve();
  const current = previous.catch(() => {}).then(operation);
  fixedProxyOperations.set(provider, current);
  try {
    return await current;
  } finally {
    if (fixedProxyOperations.get(provider) === current) {
      fixedProxyOperations.delete(provider);
    }
  }
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object || {}, key);
}

/**
 * Whether a provider exposes a device-code sign-in path.
 *
 * A provider is device-only (`flowType: "device_code"`) or dual: its primary
 * flow is something else and the device handlers live under `deviceFlow`
 * (Codex keeps browser PKCE as its primary flow and adds the device flow
 * alongside it).
 */
function providerSupportsDeviceCode(providerData) {
  return providerData?.flowType === "device_code" || Boolean(providerData?.deviceFlow);
}

function proxySelectionInput(source) {
  const selection = {};
  if (hasOwn(source, "proxyMode")) selection.proxyMode = source.proxyMode;
  if (hasOwn(source, "proxyPoolId")) selection.proxyPoolId = source.proxyPoolId;
  return selection;
}

function searchProxySelection(searchParams) {
  const selection = {};
  if (searchParams.has("proxyMode")) selection.proxyMode = searchParams.get("proxyMode");
  if (searchParams.has("proxyPoolId")) selection.proxyPoolId = searchParams.get("proxyPoolId");
  return selection;
}

function publicConnection(connection, includeIdentity = true) {
  return {
    id: connection.id,
    provider: connection.provider,
    ...(includeIdentity ?
    { email: connection.email, displayName: connection.displayName } : null)

  };
}

function publicDeviceData(deviceData, flow) {
  const response = { flowId: flow.flowId, expiresAt: flow.expiresAt };
  for (const key of PUBLIC_DEVICE_FIELDS) {
    if (deviceData?.[key] !== undefined) response[key] = deviceData[key];
  }
  return response;
}

function internalDeviceData(deviceData) {
  const values = Object.fromEntries(
    Object.entries(deviceData || {}).filter(([key]) => key.startsWith("_"))
  );
  return Object.keys(values).length ? values : null;
}

function oauthErrorResponse(error, operation) {
  const message = sanitizeErrorMessage(error?.message || "OAuth request failed");
  console.error(`[OAuth] ${operation} failed: ${message}`);
  const status = OAUTH_ERROR_STATUS[error?.code] || (
  isString(error?.code) && error.code.startsWith("OAUTH_PROXY_") ? 400 : 500);
  return NextResponse.json({ error: message }, { status });
}

async function beginAuthorization(provider, input) {
  if (provider === "codex") assertCodexLoginMode(input.loginMode ?? "browser");
  const providerData = requireOAuthProvider(provider);
  if (provider === "devin-cli" && !providerData.supportsBrowserPkce) {
    throw oauthRouteError("OAUTH_VALIDATION_FAILED", "Devin CLI requires the import-token action");
  }
  const intent = beginOAuthFlowIntent(provider, input.ownerId);
  // Anthropic only accepts its own registered redirect for the Claude OAuth
  // client, so a caller that omits one must not fall back to the generic
  // dashboard callback. The value is stored in the flow payload, so the token
  // exchange reuses the same redirect_uri.
  let redirectUri = input.redirectUri || input.redirect_uri ||
  defaultOAuthRedirectUri(provider) ||
  "http://localhost:8080/callback";
  let meta = provider === "openference" ?
  { clientId: process.env.OPENFERENCE_OAUTH_CLIENT_ID?.trim() || "" } :
  input.meta && isObject(input.meta) ? input.meta : undefined;
  if (provider === "grok-cli") {
    redirectUri = GROK_BROWSER_REDIRECT_URI;
    if (isObject(meta)) {
      meta = { ...meta };
    } else {
      meta = {};
    }
    meta.signInMode = "browser";
  }
  const workspaceId = provider === "codex" ? codexWorkspaceFromMeta(meta) : "";
  if (workspaceId) meta = { ...meta, allowed_workspace_id: workspaceId };
  const resolvedProxy = await resolveOAuthProxySelection(proxySelectionInput(input));
  const authData = await generateAuthData(
    provider,
    redirectUri,
    meta,
    resolvedProxy.proxyOptions
  );

  // Reconnect flow: when the client supplies a target connection id, carry it
  // in the bound flow payload so completion replaces that row instead of
  // creating a duplicate. Validated as a bounded string; the completion path
  // re-checks provider + authType before committing.
  const reconnectConnectionId =
  isString(input.connectionId) && input.connectionId.length > 0 && input.connectionId.length <= 128 ?
  input.connectionId :
  undefined;

  const flow = createBoundOAuthFlow({
    provider,
    state: authData.state,
    kind: "authorization",
    payload: {
      codeVerifier: authData.codeVerifier,
      // A provider may report the redirect it needs (Devin Desktop's fixed
      // loopback, Zed's native-app port); the exchange must reuse that value.
      redirectUri: authData.redirectUri || redirectUri,
      meta: authData.meta ? { ...meta, ...authData.meta } : meta,
      proxySelection: resolvedProxy.selection,
      ...(provider === "codex" ? { codexFingerprintMode: codexFingerprintMode(input) } : null),
      ...(workspaceId ? { codexWorkspaceId: workspaceId } : null),
      ...(reconnectConnectionId ? { connectionId: reconnectConnectionId } : null)
    },
    intent
  });

  return {
    authUrl: authData.authUrl,
    state: authData.state,
    flowId: flow.flowId,
    expiresAt: flow.expiresAt,
    flowType: authData.flowType,
    fixedPort: authData.fixedPort,
    callbackPath: authData.callbackPath
  };
}

async function beginDeviceCode(provider, input) {
  if (provider === "codex") assertCodexLoginMode(input.loginMode ?? "device");
  const providerData = requireOAuthProvider(provider);
  if (!providerSupportsDeviceCode(providerData)) {
    throw oauthRouteError(
      "OAUTH_VALIDATION_FAILED",
      "Provider does not support device code flow"
    );
  }
  const intent = beginOAuthFlowIntent(provider, input.ownerId);

  const resolvedProxy = await resolveOAuthProxySelection(proxySelectionInput(input));
  const authData = await generateAuthData(provider, null, undefined, resolvedProxy.proxyOptions);
  let deviceOptions;
  if (provider === "kiro" || provider === "amazon-q") {
    deviceOptions = {
      ...(input.startUrl ? { startUrl: input.startUrl } : null),
      ...(input.region ? { region: input.region } : null),
      ...(input.authMethod ? { authMethod: input.authMethod } : null)
    };
  } else if (provider === "ghe-copilot") {
    const gheUrl = normalizeGheUrl(input.gheUrl);
    if (!gheUrl) {
      throw oauthRouteError(
        "OAUTH_VALIDATION_FAILED",
        "A valid https GitHub Enterprise URL is required"
      );
    }
    deviceOptions = { gheUrl };
  } else if (provider === "minimax-code") {
    // The account region picks the host that issues the device code.
    deviceOptions = input.region ? { region: input.region } : undefined;
  } else if (provider === "kimi-coding" || provider === "kimi-ai") {
    if (isString(input.deviceId) && input.deviceId.trim()) {
      const deviceId = normalizeKimiDeviceId(input.deviceId);
      if (!deviceId) throw oauthRouteError("OAUTH_VALIDATION_FAILED", "Invalid Kimi device id");
      deviceOptions = { deviceId };
    }
  }
  const deviceData = await callOAuthUpstream(() => requestDeviceCode(
    provider,
    NO_PKCE_DEVICE_PROVIDERS.has(provider) ? undefined : authData.codeChallenge,
    deviceOptions,
    resolvedProxy.proxyOptions
  )
  );
  if (!deviceData?.device_code) {
    throw oauthRouteError(
      "OAUTH_UPSTREAM_FAILURE",
      "OAuth provider returned an invalid device response"
    );
  }

  const flow = createBoundOAuthFlow({
    provider,
    kind: "device",
    ttlMs: Number(deviceData?.expires_in) * 1000,
    payload: {
      deviceCode: deviceData?.device_code,
      codeVerifier: deviceData?.codeVerifier || authData.codeVerifier,
      extraData: internalDeviceData(deviceData),
      proxySelection: resolvedProxy.selection,
      ...(provider === "codex" ? { codexFingerprintMode: codexFingerprintMode(input) } : null)
    },
    intent
  });
  return publicDeviceData(deviceData, flow);
}

async function completeAccessToken(provider, code, resolvedProxy, flowClaim) {
  if (flowClaim?.payload?.codexWorkspaceId) {
    throw oauthRouteError("OAUTH_VALIDATION_FAILED", "A selected Codex workspace requires an authorization code");
  }
  const info = extractCodexAccountInfo(code);
  let directPayload = {};
  try {
    const encoded = code.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = encoded + "=".repeat((4 - encoded.length % 4) % 4);
    directPayload = JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
  } catch {

    // Token parsing is best-effort; the opaque token can still be imported.
  }
  const providerSpecificData = withOAuthProxyMetadata(
    {
      authMethod: "access_token",
      ...(provider === "codex" ? { codexFingerprintMode: flowClaim?.payload?.codexFingerprintMode || "session" } : null),
      ...(info.chatgptAccountId || directPayload.account_id ?
      { chatgptAccountId: info.chatgptAccountId || directPayload.account_id } : null),

      ...(info.chatgptPlanType || directPayload.plan_type ?
      { chatgptPlanType: info.chatgptPlanType || directPayload.plan_type } : null)

    },
    resolvedProxy
  );
  return createProviderConnection({
    provider,
    authType: "access_token",
    accessToken: code,
    email: info.email || directPayload.email || null,
    providerSpecificData,
    testStatus: "active"
  }, {
    shouldCommit: () => isOAuthFlowClaimActive(flowClaim)
  });
}

async function completeAuthorization(provider, input, signal = null) {
  const code = isString(input.code) ? input.code.trim() : "";
  const state = isString(input.state) ? input.state.trim() : "";
  const flowId = isString(input.flowId) ? input.flowId.trim() : "";
  if (!code || !state || !flowId) {
    throw oauthRouteError("OAUTH_VALIDATION_FAILED", "Missing required fields");
  }

  const claim = claimBoundOAuthFlow({ flowId, state, provider, kind: "authorization" });
  try {
    // Only Codex supports pasting an access token in the code field.
    if (provider === "codex" && code.startsWith("eyJ") && code.includes(".")) {
      const resolvedProxy = await resolveOAuthProxySelection(claim.payload.proxySelection);
      // Await before finally consumes the claim so the DB's shouldCommit guard
      // remains active through the actual write.
      return await completeAccessToken(provider, code, resolvedProxy, claim);
    }
    const { connection } = await exchangeAndSaveAuthorizationCode(provider, code, state, claim, signal);
    return connection;
  } catch (error) {
    throw normalizeOAuthCompletionError(error);
  } finally {
    consumeOAuthFlow(claim);
  }
}

async function pollDeviceCode(provider, input) {
  const flowId = isString(input.flowId) ? input.flowId.trim() : "";
  if (!flowId) {
    throw oauthRouteError("OAUTH_VALIDATION_FAILED", "Missing OAuth flow ID");
  }
  const claim = claimBoundOAuthFlow({ flowId, provider, kind: "device" });

  let pending = false;
  try {
    const resolvedProxy = await resolveOAuthProxySelection(claim.payload.proxySelection);
    const { deviceCode, codeVerifier, extraData } = claim.payload;
    if (!deviceCode) {
      throw oauthRouteError(
        "OAUTH_VALIDATION_FAILED",
        "OAuth device session is invalid"
      );
    }

    let result;
    if (NO_PKCE_POLL_PROVIDERS.has(provider)) {
      result = await callOAuthUpstream(() =>
      pollForToken(provider, deviceCode, null, null, resolvedProxy.proxyOptions));
    } else if (EXTRA_DATA_POLL_PROVIDERS.has(provider)) {
      result = await callOAuthUpstream(() =>
      pollForToken(provider, deviceCode, null, extraData, resolvedProxy.proxyOptions));
    } else if (provider === "qoder" || provider === "qoder-cn") {
      if (!codeVerifier) {
        throw oauthRouteError(
          "OAUTH_VALIDATION_FAILED",
          "OAuth device session is missing its verifier"
        );
      }
      result = await callOAuthUpstream(() =>
      pollForToken(provider, deviceCode, codeVerifier, extraData, resolvedProxy.proxyOptions));
    } else {
      if (!codeVerifier) {
        throw oauthRouteError(
          "OAUTH_VALIDATION_FAILED",
          "OAuth device session is missing its verifier"
        );
      }
      result = await callOAuthUpstream(() =>
      pollForToken(provider, deviceCode, codeVerifier, null, resolvedProxy.proxyOptions));
    }

    if (result.success) {
      // The device path saves through saveOAuthConnection directly, so the
      // Codex fingerprint mode chosen at device start has to be stamped here
      // the way the browser path stamps it in exchangeAndSaveAuthorizationCode.
      if (provider === "codex" && claim.payload?.codexFingerprintMode) {
        result.tokens.providerSpecificData = {
          ...(result.tokens.providerSpecificData || {}),
          codexFingerprintMode: claim.payload.codexFingerprintMode
        };
      }
      const connection = await saveOAuthConnection(
        provider,
        result.tokens,
        resolvedProxy,
        {},
        claim
      );
      return { success: true, connection: publicConnection(connection, false) };
    }

    pending = Boolean(
      result.pending ||
      result.error === "authorization_pending" ||
      result.error === "slow_down"
    );
    return {
      success: false,
      error: result.error,
      errorDescription: sanitizeErrorMessage(result.errorDescription || result.error || "Authorization pending"),
      pending
    };
  } catch (error) {
    throw normalizeOAuthCompletionError(error);
  } finally {
    settleOAuthFlowClaim(claim, { pending });
  }
}

async function startFixedPortProxy(provider, input) {
  if (!["codex", "xai"].includes(provider)) {
    throw oauthRouteError(
      "OAUTH_VALIDATION_FAILED",
      "Proxy only supported for codex/xai"
    );
  }
  const appPort = Number(input.appPort ?? input.app_port);
  if (!Number.isInteger(appPort) || appPort < 1 || appPort > 65535) {
    throw oauthRouteError("OAUTH_VALIDATION_FAILED", "Missing or invalid app port");
  }

  return withFixedProxyOperation(provider, async () => {
    const selector = {
      flowId: isString(input.flowId) ? input.flowId.trim() : undefined,
      state: isString(input.state) ? input.state.trim() : undefined,
      provider
    };
    let flow = getOAuthFlow(selector);
    if (!flow && selector.flowId) {
      const flowById = getOAuthFlow({ flowId: selector.flowId, provider });
      if (flowById && selector.state && !timingSafeCompare(flowById.state, selector.state)) {
        throw oauthRouteError("OAUTH_STATE_MISMATCH", "OAuth state did not match this flow");
      }
    }
    if (!flow || flow.kind !== "authorization" || !flow.state) {
      throw oauthRouteError(
        flow && flow.kind !== "authorization" ?
        "OAUTH_VALIDATION_FAILED" :
        "OAUTH_SESSION_GONE",
        flow && flow.kind !== "authorization" ?
        "OAuth flow type did not match this operation" :
        "OAuth session expired or was cancelled"
      );
    }

    const stop = provider === "xai" ? stopXaiProxy : stopCodexProxy;
    const start = provider === "xai" ? startXaiProxy : startCodexProxy;
    const register = provider === "xai" ? registerXaiSession : registerCodexSession;
    await stop();
    flow = getOAuthFlow(selector);
    if (!flow || flow.kind !== "authorization") {
      throw oauthRouteError(
        "OAUTH_SESSION_GONE",
        "OAuth session was superseded before callback server startup"
      );
    }
    const result = await start(appPort);
    if (!result.success && result.reason === "port_busy") {
      throw oauthRouteError(
        "OAUTH_FLOW_CONFLICT",
        "OAuth callback port is already in use"
      );
    }
    const serverSide = result.success ?
    register({ state: flow.state, flowId: flow.flowId }) :
    false;
    if (result.success && !serverSide) await stop();
    return { ...result, serverSide, state: flow.state, flowId: flow.flowId };
  });
}

async function fixedPortStatus(provider, input) {
  if (!["codex", "xai"].includes(provider)) {
    throw oauthRouteError(
      "OAUTH_VALIDATION_FAILED",
      "Poll only supported for codex/xai"
    );
  }
  const requestedFlowId = isString(input.flowId) ? input.flowId.trim() : "";
  if (!requestedFlowId) {
    throw oauthRouteError("OAUTH_VALIDATION_FAILED", "Missing OAuth flow ID");
  }
  const flow = getOAuthFlow({
    flowId: requestedFlowId,
    state: isString(input.state) ? input.state.trim() : undefined,
    provider
  });
  if (!flow) {
    const flowById = getOAuthFlow({ flowId: requestedFlowId, provider });
    const requestedState = isString(input.state) ? input.state.trim() : "";
    if (flowById && requestedState && !timingSafeCompare(flowById.state, requestedState)) {
      throw oauthRouteError("OAUTH_STATE_MISMATCH", "OAuth state did not match this flow");
    }
  }
  const state = flow?.state || (isString(input.state) ? input.state.trim() : "");
  if (!state) {
    throw oauthRouteError("OAUTH_VALIDATION_FAILED", "Missing OAuth state");
  }
  const status = provider === "xai" ? getXaiSessionStatus(state) : getCodexSessionStatus(state);
  if (!status || status.flowId !== requestedFlowId) return { status: "unknown" };
  const response = {
    status: status.status,
    ...(status.connectionId ? { connectionId: status.connectionId } : null),
    ...(status.email ? { email: status.email } : null),
    ...(status.error ? { error: sanitizeErrorMessage(status.error) } : null)
  };
  if (status.status === "done" || status.status === "error") {
    if (provider === "xai") clearXaiSession(state);else
    clearCodexSession(state);
  }
  return response;
}

async function stopFixedPortProxy(provider, input) {
  if (!["codex", "xai"].includes(provider)) {
    throw oauthRouteError(
      "OAUTH_VALIDATION_FAILED",
      "Proxy only supported for codex/xai"
    );
  }
  return withFixedProxyOperation(provider, async () => {
    const selector = {
      flowId: isString(input.flowId) ? input.flowId.trim() : undefined,
      state: isString(input.state) ? input.state.trim() : undefined,
      provider
    };
    const flow = getOAuthFlow(selector);
    const state = flow?.state || selector.state;
    const session = state ?
    provider === "xai" ? getXaiSessionStatus(state) : getCodexSessionStatus(state) :
    null;
    const ownsSession = Boolean(selector.flowId && session?.flowId === selector.flowId);
    if (!ownsSession) return { success: true, stopped: false };
    if (flow) cancelOAuthFlow({ flowId: flow.flowId, provider });
    if (state) {
      if (provider === "xai") clearXaiSession(state);else
      clearCodexSession(state);
    }
    if (provider === "xai") await stopXaiProxy();else
    await stopCodexProxy();
    return { success: true, stopped: true };
  });
}

function cancelServerOAuthFlow(provider, input) {
  const flowId = isString(input.flowId) ? input.flowId.trim() : "";
  const state = isString(input.state) ? input.state.trim() : undefined;
  if (!flowId) return { success: true, cancelled: false };
  const flow = getOAuthFlow({ flowId, state, provider });
  return {
    success: true,
    cancelled: flow ? cancelOAuthFlow({ flowId, state, provider }) : false
  };
}

async function completeXaiManualCode(input) {
  const code = isString(input.code) ? input.code.trim() : "";
  const state = isString(input.state) ? input.state.trim() : "";
  const flowId = isString(input.flowId) ? input.flowId.trim() : "";
  if (!code || !state || !flowId) {
    throw oauthRouteError("OAUTH_VALIDATION_FAILED", "Missing required fields");
  }
  const session = state ? getXaiSessionStatus(state) : null;
  if (session?.flowId !== flowId) {
    throw oauthRouteError(
      "OAUTH_SESSION_GONE",
      "xAI OAuth session not found; restart the login flow and paste the code again"
    );
  }
  const claim = claimBoundOAuthFlow({
    flowId,
    state,
    provider: "xai",
    kind: "authorization"
  });
  try {
    const { connection } = await exchangeAndSaveAuthorizationCode("xai", code, state, claim);
    return connection;
  } catch (error) {
    throw normalizeOAuthCompletionError(error);
  } finally {
    consumeOAuthFlow(claim);
    // A new manual attempt may register while the old exchange is in flight.
    // Only the session still owned by this flow may clear and stop the shared
    // fixed-port listener.
    if (getXaiSessionStatus(state)?.flowId === flowId) {
      clearXaiSession(state);
      await stopXaiProxy();
    }
  }
}

async function importGrokCliAccount(body) {
  let parsed;
  try {
    parsed = parseGrokAuthJsonPaste(isString(body.authJson) ? body.authJson : "");
  } catch (error) {
    throw oauthRouteError("OAUTH_VALIDATION_FAILED", error.message, error);
  }
  if (body.preview === true) return { accounts: parsed.accounts };
  let mapped;
  try {
    mapped = mapGrokImportedToken(parsed.doc, isString(body.selectedKey) ? body.selectedKey : "");
  } catch (error) {
    throw oauthRouteError("OAUTH_VALIDATION_FAILED", error.message, error);
  }
  const resolvedProxy = await resolveOAuthProxySelection(proxySelectionInput(body));
  const connection = await createProviderConnection({
    provider: "grok-cli",
    authType: "oauth",
    accessToken: mapped.accessToken,
    refreshToken: mapped.refreshToken,
    email: mapped.email,
    expiresAt: mapped.expiresIn ? new Date(Date.now() + mapped.expiresIn * 1000).toISOString() : null,
    providerSpecificData: withOAuthProxyMetadata(mapped.providerSpecificData, resolvedProxy),
    testStatus: "active"
  });
  return { success: true, connection: publicConnection(connection) };
}

async function importToken(provider, body) {
  const providerData = requireOAuthProvider(provider);
  if (providerData.flowType !== "import_token" || !isFunction(providerData.mapTokens)) {
    throw oauthRouteError(
      "OAUTH_VALIDATION_FAILED",
      `Provider ${provider} does not support import-token`
    );
  }
  const rawToken = body.accessToken ?? body.token ?? body.authJson ?? body;
  let tokenData;
  try {
    // The pasted credential stays the first argument, so the approved import
    // contract is unchanged. The request body is the second argument so a
    // provider can pick up optional identity fields the credential itself does
    // not carry — Trae's userRegion and userTimezone, for example. Both are
    // stored on the connection and never echoed back.
    tokenData = providerData.mapTokens(rawToken, body);
  } catch (error) {
    throw oauthRouteError("OAUTH_VALIDATION_FAILED", "Invalid token payload", error);
  }
  // The credential must be a token string. A non-string payload would be
  // stored as the access token and then sent verbatim in an auth header.
  if (!isString(tokenData?.accessToken) || !tokenData.accessToken.trim()) {
    throw oauthRouteError("OAUTH_VALIDATION_FAILED", "Missing accessToken");
  }
  // Reject invalid and unrepresentable expiry dates before persisting a token.
  if (tokenData.expiresIn != null && (!isNumber(tokenData.expiresIn) || !Number.isFinite(tokenData.expiresIn) || tokenData.expiresIn <= 0 || !Number.isFinite(new Date(Date.now() + tokenData.expiresIn * 1000).getTime()))) {
    throw oauthRouteError("OAUTH_VALIDATION_FAILED", "Invalid expiresIn");
  }
  return createProviderConnection({
    provider,
    authType: "oauth",
    ...tokenData,
    expiresAt: tokenData.expiresIn ?
    new Date(Date.now() + tokenData.expiresIn * 1000).toISOString() :
    null,
    testStatus: "active"
  });
}

/** GET compatibility surface; the dashboard uses POST so secrets stay out of URLs. */
export async function GET(request, { params }) {
  let operation = "GET";
  try {
    await ensureOutboundProxyInitialized();
    const { provider, action } = await params;
    operation = `${provider}/${action}`;
    enforceSignInAction(provider, action);
    const { searchParams } = new URL(request.url);

    if (action === "authorize") {
      const reserved = new Set(["redirect_uri", "proxyMode", "proxyPoolId", "ownerId"]);
      const meta = {};
      searchParams.forEach((value, key) => {
        if (!reserved.has(key) && !SAFE_GET_META_KEYS.has(key)) {
          throw oauthRouteError(
            "OAUTH_VALIDATION_FAILED",
            "OAuth metadata must be submitted in a POST body"
          );
        }
        if (!reserved.has(key)) meta[key] = value;
      });
      return NextResponse.json(await beginAuthorization(provider, {
        redirectUri: searchParams.get("redirect_uri"),
        ownerId: searchParams.get("ownerId"),
        ...searchProxySelection(searchParams),
        ...(Object.keys(meta).length ? { meta } : null)
      }));
    }
    if (action === "device-code") {
      return NextResponse.json(await beginDeviceCode(provider, {
        ...searchProxySelection(searchParams),
        ownerId: searchParams.get("ownerId"),
        startUrl: searchParams.get("start_url"),
        region: searchParams.get("region"),
        authMethod: searchParams.get("auth_method")
      }));
    }
    if (action === "start-proxy" && isHosted()) return NextResponse.json({ error: "Local only" }, { status: 403 });
    if (action === "start-proxy") {
      return NextResponse.json(await startFixedPortProxy(provider, {
        appPort: searchParams.get("app_port"),
        flowId: searchParams.get("flowId"),
        state: searchParams.get("state")
      }));
    }
    if (action === "poll-status") {
      return NextResponse.json(await fixedPortStatus(provider, {
        flowId: searchParams.get("flowId"),
        state: searchParams.get("state")
      }));
    }
    if (action === "stop-proxy") {
      return NextResponse.json(await stopFixedPortProxy(provider, {
        flowId: searchParams.get("flowId"),
        state: searchParams.get("state")
      }));
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (error) {
    return oauthErrorResponse(error, operation);
  }
}

/** POST surface for server-bound authorization and device-code flows. */
export async function POST(request, { params }) {
  let operation = "POST";
  try {
    await ensureOutboundProxyInitialized();
    const { provider, action } = await params;
    operation = `${provider}/${action}`;
    enforceSignInAction(provider, action);
    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid or empty request body" }, { status: 400 });
    }
    if (!body || !isObject(body) || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    if (action === "authorize") {
      return NextResponse.json(await beginAuthorization(provider, body));
    }
    if (action === "device-code") {
      return NextResponse.json(await beginDeviceCode(provider, body));
    }
    if (action === "start-proxy" && isHosted()) return NextResponse.json({ error: "Local only" }, { status: 403 });
    if (action === "start-proxy") {
      return NextResponse.json(await startFixedPortProxy(provider, body));
    }
    if (action === "poll-status") {
      return NextResponse.json(await fixedPortStatus(provider, body));
    }
    if (action === "stop-proxy") {
      return NextResponse.json(await stopFixedPortProxy(provider, body));
    }
    if (action === "cancel") {
      return NextResponse.json(cancelServerOAuthFlow(provider, body));
    }
    if (action === "import-token") {
      if (provider === "grok-cli") return NextResponse.json(await importGrokCliAccount(body));
      const connection = await importToken(provider, body);
      return NextResponse.json({ success: true, connection: publicConnection(connection) });
    }
    if (action === "exchange") {
      const connection = await completeAuthorization(provider, body, request.signal);
      return NextResponse.json({ success: true, connection: publicConnection(connection) });
    }
    if (action === "poll") {
      return NextResponse.json(await pollDeviceCode(provider, body));
    }
    if (action === "manual-code") {
      if (provider !== "xai") {
        return NextResponse.json({ error: "Manual code only supported for xai" }, { status: 400 });
      }
      const connection = await completeXaiManualCode(body);
      return NextResponse.json({ success: true, connection: publicConnection(connection) });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (error) {
    return oauthErrorResponse(error, operation);
  }
}
