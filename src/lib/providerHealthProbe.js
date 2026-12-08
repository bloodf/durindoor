/**
 * Pure, side-effect-free health probe for a single provider connection.
 *
 * Used by the health monitor (background polling). Unlike
 * `testSingleConnection` (`src/app/api/providers/[id]/test/testUtils.js`), this
 * NEVER writes `testStatus`/`lastError` to the DB — a polling monitor must not
 * mutate connection state on every tick.
 *
 * Covers every connection kind the user can configure:
 *   - registry providers (OpenAI/Claude/commandcode/etc.) via `probeRegistryProvider`
 *   - custom OpenAI-compatible (`openai-compatible-*`) → `${baseUrl}/models`
 *   - custom Anthropic-compatible (`anthropic-compatible-*`) → normalized base URL + `/v1/messages`
 *   - local OpenAI-compatible (lm-studio, vllm, …) → `${baseUrl}/models`
 *
 * Every probe is:
 *   - SSRF-guarded via `assertOutboundUrlAllowed` / `guardedProbeFetch` (O-B #191)
 *   - proxy-aware via the saved connection proxy / proxy pool
 *     (`resolveConnectionProxyConfig` + `proxyAwareFetch`), so a provider only
 *     reachable through its configured proxy is not falsely reported down.
 *
 * Strict routing fails closed. Routing is resolved before any provider branch
 * runs, and an injected `proxyConfig` is held to the same rules:
 *   - `strictProxy` with no proxy or relay route (a missing, inactive, URL-less
 *     or unreadable strict binding) returns `blocked` and sends nothing, even
 *     with an injected fetcher;
 *   - `strictProxy` with a route sends only through that route, never an ambient
 *     proxy (a `NO_PROXY` match sends nothing). This includes the OpenCode Server
 *     catalog probe, which is otherwise direct;
 *   - signed AWS probes are `blocked` under `strictProxy`, because the SDK
 *     client cannot be routed.
 * Unbound, direct and non-strict routing are unaffected by these rules.
 *
 * Returns a normalized `{ valid, status, blocked?, error? }`. 401/403 are NOT
 * `valid` but the caller classifies them as `degraded` (reachable, bad creds)
 * rather than `down`.
 */
import { fetchOpenCodeServerModels } from "open-sse/services/opencodeServer.js";
import { PROVIDERS, resolveOllamaLocalHost } from "open-sse/config/providers.js";
import { resolveApiBase as resolveOrcaRouterApiBase, isAllowedOrcaOrigin } from "open-sse/providers/orcarouterCatalog.js";
import REGISTRY from "open-sse/providers/registry/index.js";
import {
  guardedProbeFetch,
  assertOutboundUrlAllowed,
  getProviderValidationGuard,
  OutboundUrlGuardError,
} from "open-sse/utils/outboundUrlGuard.js";
import { sanitizeErrorMessage } from "open-sse/utils/error.js";
import { AUTH_FAILURE_STATUSES, isAuthFailureStatus } from "open-sse/utils/authFailureStatuses.js";
import {
  isOpenAICompatibleProvider,
  isAnthropicCompatibleProvider,
} from "@/shared/constants/providers";
import { resolveConnectionProxyConfig } from "@/lib/network/connectionProxy";
import { BEDROCK_CREDENTIAL_MODE } from "open-sse/config/bedrock.js";
import { detectBedrockCredentialMode } from "open-sse/shared/awsCredentials.js";
import { ANTHROPIC_VALIDATION_MODEL } from "@/shared/constants/anthropicValidation";

const PROBE_TIMEOUT_MS = 5000;
const REGISTRY_BY_ID = new Map(REGISTRY.map((e) => [e.id, e]));
const isRegistryNoAuth = (providerId) => REGISTRY_BY_ID.get(providerId)?.noAuth === true;
const hasProxyRoute = (proxy) => Boolean(
  proxy?.vercelRelayUrl ||
  proxy?.connectionProxyEnabled && proxy?.connectionProxyUrl
);
// Fixed messages only: pool ids, proxy URLs and relay secrets never reach callers.
const blockedRoute = (error = "Required proxy route is unavailable") =>
  ({ valid: false, status: null, blocked: true, error });
const usesSignedAwsAuth = (connection) =>
  REGISTRY_BY_ID.get(connection.provider)?.credentialForm === "aws" &&
  detectBedrockCredentialMode(connection) !== BEDROCK_CREDENTIAL_MODE.API_KEY;

/**
 * Guard provider targets before dispatch. Direct probes use the DNS-pinned
 * guard; saved proxies and relays resolve the provider at their egress hop.
 */
async function proxyAware(url, options, effectiveProxy, fetcher) {
  const opts = { ...options, redirect: "manual" };
  const hasConfiguredProxy = hasProxyRoute(effectiveProxy);
  // A strict binding is the only egress, so a NO_PROXY exclusion must not hand
  // the request to an ambient proxy.
  const route = {
    ...effectiveProxy,
    strictProxy: true,
    ...(effectiveProxy?.strictProxy === true ? { disableEnvProxy: true } : null),
  };
  // Proxy egress resolves the provider host; the direct DNS-pinning dispatcher
  // cannot be combined with it. URL policy still applies before dispatch, and
  // strict proxy routing prevents an unguarded direct fallback.
  if (hasConfiguredProxy && (!fetcher || fetcher === fetch)) {
    const { proxyAwareFetch } = await import("open-sse/utils/proxyFetch.js");
    assertOutboundUrlAllowed(url);
    // Registry probes arrive with a direct DNS dispatcher already attached.
    // This branch never falls back to direct networking. Strict saved routes
    // also forbid ambient proxies; non-strict configs may use an env proxy
    // when connectionNoProxy excludes the saved route. Direct/injected paths
    // keep DNS pinning.
    delete opts.dispatcher;
    try {
      return await proxyAwareFetch(url, opts, route);
    } catch (error) {
      if (error instanceof OutboundUrlGuardError) throw error;
      throw new OutboundUrlGuardError("Configured proxy probe failed", {
        code: "OUTBOUND_URL_GUARD_BLOCKED", url: String(url),
      });
    }
  }
  // Caller-injected fetchers retain the guarded dispatcher, including when a
  // proxy is configured, so they cannot silently replace the egress guard.
  let routedFetcher = fetcher ?? fetch;
  if (hasConfiguredProxy) {
    const { proxyAwareFetch } = await import("open-sse/utils/proxyFetch.js");
    routedFetcher = (target, init) => proxyAwareFetch(target, init, route);
  }
  return guardedProbeFetch(url, opts, getProviderValidationGuard(), routedFetcher);
}

function withTimeout(options) {
  return { ...options, signal: options.signal ?? AbortSignal.timeout(PROBE_TIMEOUT_MS) };
}

async function probeOpenAICompatible(connection, effectiveProxy, fetcher) {
  const baseUrl = connection.providerSpecificData?.baseUrl;
  if (!baseUrl) return { valid: false, status: null, unconfigured: true, error: "Missing base URL" };
  const url = `${String(baseUrl).replace(/\/$/, "")}/models`;
  try {
    assertOutboundUrlAllowed(url);
    const headers = connection.apiKey ? { Authorization: `Bearer ${connection.apiKey}` } : {};
    const res = await proxyAware(url, withTimeout({ headers }), effectiveProxy, fetcher);
    if (res.ok) return { valid: true, status: res.status };
    if (isAuthFailureStatus(res.status)) return { valid: false, status: res.status, error: "Invalid API key" };
    return { valid: false, status: res.status, error: `HTTP ${res.status}` };
  } catch (err) {
    if (err instanceof OutboundUrlGuardError) return { valid: false, status: null, blocked: true, error: err.message };
    return { valid: false, status: null, error: err.message };
  }
}

async function probeAnthropicCompatible(connection, effectiveProxy, fetcher) {
  let baseUrl = connection.providerSpecificData?.baseUrl;
  if (!baseUrl) return { valid: false, status: null, unconfigured: true, error: "Missing base URL" };
  baseUrl = String(baseUrl).replace(/\/$/, "");
  if (baseUrl.endsWith("/messages")) baseUrl = baseUrl.slice(0, -9);
  if (baseUrl.endsWith("/v1")) baseUrl = baseUrl.slice(0, -3);
  const url = `${baseUrl}/v1/messages`;
  const model = connection.defaultModel || ANTHROPIC_VALIDATION_MODEL;
  // Keyless LAN nodes get no x-api-key or Authorization header at all.
  const headers = { "anthropic-version": "2023-06-01", "content-type": "application/json" };
  if (connection.apiKey) {
    headers["x-api-key"] = connection.apiKey;
    headers.Authorization = `Bearer ${connection.apiKey}`;
  }
  try {
    assertOutboundUrlAllowed(url);
    const res = await proxyAware(
      url,
      withTimeout({
        method: "POST",
        headers,
        body: JSON.stringify({ model, max_tokens: 1, messages: [{ role: "user", content: "ping" }] }),
      }),
      effectiveProxy,
      fetcher
    );
    // Anthropic chat probes: 2xx plus the known "key accepted, request
    // rejected" statuses (400/422/429) confirm reachability. 401/403 = bad key
    // (degraded). 5xx (including 529 overloaded) = outage (down).
    if (res.ok || [400, 422, 429].includes(res.status)) {
      return { valid: true, status: res.status, error: null };
    }
    if (isAuthFailureStatus(res.status)) {
      return { valid: false, status: res.status, error: "Invalid API key" };
    }
    return { valid: false, status: res.status, error: `HTTP ${res.status}` };
  } catch (err) {
    if (err instanceof OutboundUrlGuardError) return { valid: false, status: null, blocked: true, error: err.message };
    return { valid: false, status: null, error: err.message };
  }
}

const LOCAL_OPENAI_COMPATIBLE_PROVIDERS = new Set([
  "9router", "ollama-local", "lm-studio", "vllm", "lemonade", "llamafile", "llama-cpp", "mlx",
  "triton", "docker-model-runner", "xinference", "oobabooga",
]);

async function probeLocalOpenAI(connection, effectiveProxy, fetcher) {
  const cfg = PROVIDERS[connection.provider];
  const raw = connection.providerSpecificData?.baseUrl || connection.baseUrl || cfg?.baseUrl;
  if (!raw && connection.provider !== "ollama-local") return null; // fall through to registry probe
  let url;
  try {
    const base = connection.provider === "ollama-local" ? resolveOllamaLocalHost({ ...connection, providerSpecificData: { ...connection.providerSpecificData, baseUrl: raw } }) : String(raw).replace(/\/chat\/completions\/?$/, "").replace(/\/+$/, "");
    url = `${base}${connection.provider === "ollama-local" ? "/api/tags" : "/models"}`;
  } catch (err) {
    return { valid: false, status: null, error: err.message };
  }
  try {
    assertOutboundUrlAllowed(url);
    const headers = connection.apiKey ? { Authorization: `Bearer ${connection.apiKey}` } : {};
    const res = await proxyAware(url, withTimeout({ headers }), effectiveProxy, fetcher);
    if (res.ok) return { valid: true, status: res.status };
    if (isAuthFailureStatus(res.status)) return { valid: false, status: res.status, error: "Invalid API key" };
    return { valid: false, status: res.status, error: `HTTP ${res.status}` };
  } catch (err) {
    if (err instanceof OutboundUrlGuardError) return { valid: false, status: null, blocked: true, error: err.message };
    return { valid: false, status: null, error: err.message };
  }
}

function httpProbeTarget(connection) {
  // A real provider-host URL for a registry noAuth transport. We NEVER use
  // `modelsFetcher.url` — that points at a catalog host (e.g. models.dev),
  // not the provider, so an outage there would read as healthy. Probe the
  // provider's own HTTP host only. Non-HTTP schemes (auggie://cli/stdio) have
  // no network target → caller marks them unconfigured.
  const entry = REGISTRY_BY_ID.get(connection.provider);
  const cfg = PROVIDERS[connection.provider];
  const candidates = [
    entry?.validateUrl,
    cfg?.validateUrl,
    connection.providerSpecificData?.baseUrl,
    cfg?.baseUrl,
  ].filter(Boolean).map(String);
  for (const c of candidates) {
    if (/^https?:\/\//i.test(c)) {
      // Probe the origin — chat-only baseUrls (…/openai/chat) would 404/405 on
      // the path, but the origin answers and proves reachability.
      try {
        return new URL(c).origin;
      } catch {
        return c;
      }
    }
  }
  return null;
}

async function probeRegistryNoAuth(connection, effectiveProxy, fetcher) {
  // Real reachability check for registry noAuth transports. The generic
  // `probeRegistryProvider` returns `{valid:true}` for `accepts:"always"`
  // (mimo-free, pollinations, …) WITHOUT any network I/O — that would make the
  // monitor report "up" for providers that are actually down. Probe the
  // provider host directly, guarded + proxy-aware.
  const url = httpProbeTarget(connection);
  if (!url) {
    // Local CLI / stdio transport with no HTTP endpoint: nothing to probe over
    // the network. Surface an explicit unconfigured signal — the monitor maps
    // it to "unconfigured", NOT healthy.
    return { valid: false, status: null, unconfigured: true, error: "no HTTP transport to probe" };
  }
  try {
    assertOutboundUrlAllowed(url);
    const headers = connection.apiKey ? { Authorization: `Bearer ${connection.apiKey}` } : {};
    // Any HTTP response from the host proves reachability — including 404/405
    // on the origin. Only network failure / timeout / 5xx / SSRF-block = down.
    const res = await proxyAware(url, withTimeout({ method: "GET", headers }), effectiveProxy, fetcher);
    if (res.status >= 500) return { valid: false, status: res.status, error: `HTTP ${res.status}` };
    return { valid: true, status: res.status };
  } catch (err) {
    if (err instanceof OutboundUrlGuardError) return { valid: false, status: null, blocked: true, error: err.message };
    return { valid: false, status: null, error: err.message };
  }
}

async function probeRegistry(connection, fetcher, effectiveProxy) {
  const { probeRegistryProvider } = await import("@/lib/providerProbe.js");
  return probeRegistryProvider(
    connection.provider,
    connection.apiKey,
    (url, opts) => proxyAware(url, { ...opts, redirect: "manual" }, effectiveProxy, fetcher ?? fetch),
    connection.providerSpecificData || {},
    { sessionToken: connection.sessionToken }
  );
}

/**
 * Probe one connection. Never throws. No DB writes.
 *
 * @param {object} connection  row from getProviderConnections()
 * @param {{ fetcher?: typeof fetch, proxyConfig?: object }} [opts]
 * @returns {Promise<{valid:boolean,status:number|null,blocked?:boolean,error:string|null}>}
 */
export async function probeConnectionHealth(connection, opts = {}) {
  const fetcher = opts.fetcher;
  if (!connection) return { valid: false, status: null, error: "no connection" };

  // Routing intent comes first: every branch below can send a credential.
  let effectiveProxy = opts.proxyConfig;
  if (effectiveProxy === undefined) {
    try {
      effectiveProxy = await resolveConnectionProxyConfig(connection.providerSpecificData || {});
    } catch {
      return blockedRoute();
    }
  }
  const strict = effectiveProxy?.strictProxy === true;
  if (strict && !hasProxyRoute(effectiveProxy)) return blockedRoute();
  if (strict && usesSignedAwsAuth(connection)) {
    return blockedRoute("Strict proxy routing is not supported for signed AWS probes");
  }

  if (connection.provider === "opencode-server") {
    // The catalog client has no proxy option, so a strict route replaces its
    // transport. The direct DNS-pinning dispatcher cannot cross a proxy.
    const transport = strict ?
    (url, { dispatcher: _direct, ...init }) => proxyAware(url, init, effectiveProxy, fetcher) :
    fetcher;
    const result = await fetchOpenCodeServerModels(connection, undefined, transport);
    return { valid: !result.error, status: result.status ?? 200, error: result.error ?? null };
  }


  // Match catalog and OAuth origin policy before any health transport can attach credentials.
  if (connection.provider === "orcarouter" && !isAllowedOrcaOrigin(resolveOrcaRouterApiBase(process.env))) {
    return { valid: false, status: null, blocked: true, error: "OrcaRouter remote origins require HTTPS" };
  }

  // Health probes must use the SAME credential the live chat path uses. OAuth
  // connections (claude, codex, gemini-cli, …) store their bearer token in
  // `accessToken`, not `apiKey`; probing with the (absent) apiKey 401s and
  // reports a healthy, actively-serving account as "down". Fall back to the
  // OAuth token so every probe path (which reads `connection.apiKey`) sends the
  // real credential. Never overwrite an existing apiKey.
  if (!connection.apiKey && connection.accessToken) {
    connection = { ...connection, apiKey: connection.accessToken };
  }

  const proxied = !!(effectiveProxy?.connectionProxyEnabled || effectiveProxy?.vercelRelayUrl);
  const safe = (p) => p.catch((err) => ({ valid: false, status: null, error: err?.message || "probe failed" }));

  try {
    // Custom compatible providers — explicit baseUrl probes (proxy-aware + guarded).
    if (isOpenAICompatibleProvider(connection.provider)) {
      return await safe(probeOpenAICompatible(connection, effectiveProxy, fetcher));
    }
    if (isAnthropicCompatibleProvider(connection.provider)) {
      return await safe(probeAnthropicCompatible(connection, effectiveProxy, fetcher));
    }

    // Local OpenAI-compatible providers (lm-studio, vllm, …) — only when a
    // proxy is NOT forcing a specific egress; otherwise the registry probe's
    // own URL selection is more accurate.
    if (!proxied && LOCAL_OPENAI_COMPATIBLE_PROVIDERS.has(connection.provider)) {
      const local = await safe(probeLocalOpenAI(connection, effectiveProxy, fetcher));
      if (local) return local;
    }

    // Registry providers. noAuth transports get an explicit reachability probe
    // so they can never auto-pass via `accepts:"always"`. `noAuth` lives on the
    // registry entry, NOT on PROVIDERS (buildTransport drops registry fields).
    const cfg = PROVIDERS[connection.provider];
    if (isRegistryNoAuth(connection.provider)) {
      const noAuthResult = await safe(probeRegistryNoAuth(connection, effectiveProxy, fetcher));
      if (noAuthResult) return noAuthResult;
    }

    // When a proxy is configured the registry probe can't
    // route through it, so fall back to a guarded `${baseUrl}/models` probe that
    // IS proxy-aware rather than bypassing the saved egress.
    // Signed AWS connections are skipped: their apiKey is an IAM secret access key (or absent, for
    // a profile), and this probe would send it as a bearer token through the proxy.
    if (proxied && !usesSignedAwsAuth(connection) && cfg?.quirks?.validationChatFallback !== false) {
      // OrcaRouter keys only ever go to the configured API base, never to a
      // client-supplied connection baseUrl.
      const baseUrl = connection.provider === "orcarouter" ?
      `${resolveOrcaRouterApiBase(process.env)}/v1` :
      connection.providerSpecificData?.baseUrl || cfg?.validateUrl || cfg?.baseUrl;
      if (baseUrl) {
        const url = String(baseUrl).replace(/\/chat\/completions\/?$/, "").replace(/\/+$/, "");
        const modelsUrl = url.endsWith("/models") ? url : `${url}/models`;
        try {
          assertOutboundUrlAllowed(modelsUrl);
          const headers = connection.apiKey ? { Authorization: `Bearer ${connection.apiKey}` } : {};
          const res = await proxyAware(modelsUrl, withTimeout({ headers }), effectiveProxy, fetcher);
          if (res.ok) return { valid: true, status: res.status };
          if (isAuthFailureStatus(res.status)) return { valid: false, status: res.status, error: "Invalid API key" };
          return { valid: false, status: res.status, error: `HTTP ${res.status}` };
        } catch (err) {
          if (err instanceof OutboundUrlGuardError) return { valid: false, status: null, blocked: true, error: err.message };
          // fall through to registry probe as last resort
        }
      }
    }

    const result = await probeRegistry(connection, fetcher, effectiveProxy);
    if (!result) return { valid: false, status: null, error: "no probe for provider" };
    return result;
  } catch (err) {
    return { valid: false, status: null, error: sanitizeErrorMessage(err?.message || "probe failed") };
  }
}

export { sanitizeErrorMessage, AUTH_FAILURE_STATUSES };
