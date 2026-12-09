import { buildJamaiBaseProjectHeaders } from "open-sse/providers/registry/jamaibase.js";
import { isRecord, isString } from "open-sse/utils/typeChecks.js";
import { cerebriumBaseUrl } from "open-sse/config/cerebrium.js";
import { getDefaultModel, PROVIDER_ID_TO_ALIAS } from "open-sse/config/providerModels.js";
import { PROVIDERS } from "open-sse/config/providers.js";
import { normalizeAccountIdPlaceholder } from "open-sse/executors/default.js";
import { openaiToCommandCodeRequest } from "open-sse/translator/request/openai-to-commandcode.js";
import { assertOutboundUrlAllowed, getProviderValidationGuard, guardedProbeFetch, OutboundUrlGuardError } from "open-sse/utils/outboundUrlGuard.js";
import { isAuthFailureStatus } from "open-sse/utils/authFailureStatuses.js";
import { buildNextAuthSessionCookie, extractKimiJwt, kimiWebOrigin, KIMI_WEB_DISCOVERY_HEADERS } from "@/lib/providers/webCookieAuth.js";
import { ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { BEDROCK_CREDENTIAL_MODE } from "open-sse/config/bedrock.js";
import { BedrockExecutor, statusFromError as bedrockErrorStatus } from "open-sse/executors/bedrock.js";
import { detectBedrockCredentialMode } from "open-sse/shared/awsCredentials.js";
import { validateClaudeWebSession } from "open-sse/executors/claude-web.js";
import { validateGeminiWebSession } from "open-sse/executors/gemini-web.js";
import { validateMaxaiSession } from "open-sse/executors/maxai.js";
import { validateLmarenaSession } from "open-sse/executors/lmarena.js";
import { validateNotionWebSession } from "open-sse/executors/notion-web.js";
import { validateTencentAIStudioSession } from "open-sse/executors/tencent-aistudio-web.js";
import { validateTinyCmsSession } from "open-sse/executors/tinycms-web.js";
import { validateInnerAiWebSession } from "open-sse/executors/inner-ai-web.js";
import { validateVeniceWebSession } from "open-sse/executors/venice-web.js";
import { deepSeekUserToken } from "open-sse/executors/deepseek-web.js";
import { ANTHROPIC_VALIDATION_MODEL } from "@/shared/constants/anthropicValidation";
import { isPromptQlSessionError, promptQlSessionRequest, readPromptQlCredentials, readPromptQlExchange } from "open-sse/executors/promptql.js";
import { CursorApiExecutor, isCursorApiKey } from "open-sse/executors/cursor-api.js";
import { validateDevinDesktopSession } from "open-sse/executors/devin-desktop.js";
import { validateFreebuffToken } from "open-sse/executors/freebuff.js";
import { readQwenCloudModelCatalog, resolveQwenCloudModelsUrl } from "open-sse/config/qwenCloud.js";
import { runWithAppTlsRuntime } from "@/sse/services/tlsRuntime.js";

const temporaryFailure = (status = null) => ({ valid: false, unavailable: true, status, error: status === null ? "Provider unavailable - network request failed" : "Provider unavailable - try again later" });

const CHAT_PROBE_ACCEPT_STATUSES = new Set([400, 422, 429]);

// Chat formats whose registry `validateUrl` does not actually reject a bad
// key. See the comment above the validateUrl branch in
// buildRegistryProviderProbe for why "ollama" is here.
const VALIDATE_URL_UNVERIFIED_FORMATS = new Set(["ollama"]);

// Specialty validators run BEFORE the generic registry probe for providers
// whose registry entry has no chat transport (`transport: null`) and so cannot
// be probed through buildRegistryProviderProbe. Keyed by provider id.
const SPECIALTY_VALIDATORS = {
  // Devin cloud-agent (Cognition) — GET /v1/sessions with Bearer auth
  // (docs.devin.ai/api-reference/sessions/list-sessions). Distinct from the
  // "devin-cli" LLM provider (ACP stdio), which has its own executor.
  // Ported from OmniRoute #6894 (diegosouzapw#6142, parity with `jules`).
  devin: validateDevinCloudAgentProvider,
  bedrock: validateBedrockSignedProvider,
  dify: validateDifyProvider,
  "chatgpt-web": validateChatgptWebSession,
  // Same NextAuth session exchange as chatgpt-web; the Codex lanes share its cookie.
  "chatgpt-web-codex": validateChatgptWebSession,
  // Read-only GETs: neither creates a conversation or sends the cookie to a chat endpoint.
  "claude-web": validateClaudeWebSession,
  "gemini-web": validateGeminiWebSession,
  maxai: ({ apiKey, fetcher, providerSpecificData }) => validateMaxaiSession({ apiKey, providerSpecificData }, fetcher),
  // Arena's session check is the one specialty validator that can run on the
  // browser-TLS client (it is `validateLmarenaSession`'s default transport), so
  // it initializes a TLS client outside any executor scope. Bind it to the app
  // TLS runtime (#2255/#2314) exactly as the chat boundary does: the scope
  // supplies the app data-dir callback and no proxy options of its own, leaving
  // routing to the caller's transport.
  lmarena: ({ apiKey, fetcher, providerSpecificData }) =>
    runWithAppTlsRuntime(null, () => validateLmarenaSession({ apiKey, providerSpecificData }, fetcher)),
  // Read-only checks: workspace and model list, the user info GET, and the signed-challenge GET.
  // None of them reaches a chat endpoint, so no conversation is created on the account.
  "notion-web": ({ apiKey, fetcher, providerSpecificData }) => validateNotionWebSession({ apiKey, providerSpecificData, fetcher }),
  "tencent-aistudio-web": ({ apiKey, fetcher }) => validateTencentAIStudioSession({ apiKey, fetcher }),
  "tinycms-web": ({ apiKey, fetcher, providerSpecificData }) => validateTinyCmsSession({ apiKey, providerSpecificData, fetcher }),
  // #2034 (1127): Inner.ai Web reads the profile and model catalog; Venice Web makes one Clerk
  // client GET and mints no token. Neither reaches a chat endpoint.
  "inner-ai-web": ({ apiKey, fetcher }) => validateInnerAiWebSession({ apiKey, fetcher: (url, init) => fetcher(url, init) }),
  "venice-web": ({ apiKey, fetcher }) => validateVeniceWebSession({ apiKey, fetcher: (url, init) => fetcher(url, init) }),
  // Opt-in session providers (#2034). Each check is the provider's own cheap probe, never a chat
  // request, and runs on the connection's proxy-aware transport.
  // Cursor API: a Cursor key is only a bearer for the exchange, so the exchange is the check. A
  // throwaway executor keeps this probe out of the shared per-key session cache.
  "cursor-api": validateCursorApiKey,
  // Devin Desktop: minting a user JWT from the session token (GetUserJwt).
  "devin-desktop": ({ apiKey, fetcher }) => validateDevinDesktopSession({ apiKey, fetcher: (url, init) => fetcher(url, init) }),
  // Freebuff: the session probe; the generic registry probe would POST a chat body.
  freebuff: async ({ apiKey, fetcher }) => {
    const result = await validateFreebuffToken({ apiKey }, { fetch: (url, init) => fetcher(url, init) });
    if (result.valid) return { valid: true, status: 200 };
    return { valid: false, status: null, error: result.error, ...(result.unavailable ? { unavailable: true } : null) };
  },
};

async function validateCursorApiKey({ apiKey, fetcher }) {
  if (!isCursorApiKey(apiKey)) {
    return { valid: false, status: null, error: "Cursor API keys start with crsr_ or grok_" };
  }
  try {
    await new CursorApiExecutor({ fetchImpl: (url, init) => fetcher(url, init) }).resolveSession(apiKey);
    return { valid: true, status: 200 };
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 502;
    if (status === 401 || status === 403) return { valid: false, status, error: "Invalid API key" };
    return { valid: false, status, unavailable: status === 429 || status >= 500, error: "Cursor API key exchange failed" };
  }
}

const CHATGPT_SESSION_URL = "https://chatgpt.com/api/auth/session";
const CHATGPT_WEB_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36";

/**
 * ChatGPT Web — exchange the NextAuth session cookie for an access token at
 * chatgpt.com/api/auth/session, the same call the web app makes. A logged-in
 * session answers 200 with `accessToken`; an expired or incomplete one (e.g. a
 * missing `.1` chunk) answers 200 with `{}`. Chunked cookies are sent as
 * separate `__Secure-next-auth.session-token.N` cookies, never concatenated.
 */
export async function validateChatgptWebSession({ apiKey, fetcher = fetch }) {
  const cookie = buildNextAuthSessionCookie(apiKey);
  if (!cookie) {
    return { valid: false, status: null, error: "No __Secure-next-auth.session-token cookie found in the pasted value" };
  }
  let response;
  try {
    response = await guardedProbeFetch(
      CHATGPT_SESSION_URL,
      {
        method: "GET",
        headers: { Accept: "application/json", "User-Agent": CHATGPT_WEB_USER_AGENT, Cookie: cookie },
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
      },
      getProviderValidationGuard(),
      fetcher,
    );
  } catch (err) {
    if (err instanceof OutboundUrlGuardError) {
      return { valid: false, status: null, blocked: true, error: err.message };
    }
    return { valid: false, status: null, unavailable: true, error: "Provider unavailable - network request failed" };
  }
  if (!response.ok) {
    return { valid: false, status: response.status, error: `chatgpt.com rejected the session cookie (HTTP ${response.status})` };
  }
  const data = await response.json().catch(() => null);
  if (data?.accessToken) return { valid: true, status: response.status };
  return {
    valid: false,
    status: response.status,
    error: "Session expired or incomplete - paste every __Secure-next-auth.session-token chunk (.0, .1, ...)",
  };
}

/**
 * Devin cloud-agent (Cognition) — list one session with Bearer auth; a 2xx
 * proves the service-user token is accepted, 401/403 rejects it. Uses the
 * SSRF-guarded fetch helper with `redirect: "manual"` so a 3xx cannot bypass the
 * guard (#6542), preserving `blocked: true` for guard rejections while ordinary
 * network errors remain unavailable. The optional `fetcher` override lets callers
 * (health monitor, connection tests) inject a proxy-aware transport.
 */
export async function validateDevinCloudAgentProvider({ apiKey, fetcher = fetch }) {
  const url = "https://api.devin.ai/v1/sessions?limit=1";
  let response;
  try {
    response = await guardedProbeFetch(
      url,
      { method: "GET", headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(8000) },
      getProviderValidationGuard(),
      fetcher,
    );
  } catch (err) {
    if (err instanceof OutboundUrlGuardError) {
      return { valid: false, status: null, blocked: true, error: err.message };
    }
    return { valid: false, status: null, unavailable: true, error: "Provider unavailable - network request failed" };
  }
  if (isAuthFailureStatus(response.status)) {
    return { valid: false, status: response.status, error: "Invalid API key" };
  }
  if (response.ok) return { valid: true, status: response.status };
  return { valid: false, status: response.status, error: `Provider validation failed (HTTP ${response.status ?? "unknown"})` };
}
/** Validate Dify app key and its published app metadata without invoking the app. */
export async function validateDifyProvider({ apiKey, fetcher = fetch }) {
  const guard = getProviderValidationGuard();
  const headers = { Authorization: `Bearer ${apiKey}` };
  const urls = ["https://api.dify.ai/v1/info", "https://api.dify.ai/v1/parameters"];
  let responses;
  try {
    responses = await Promise.all(urls.map((url) => guardedProbeFetch(url, {
      method: "GET",
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    }, guard, fetcher)));
  } catch (err) {
    if (err instanceof OutboundUrlGuardError) return { valid: false, status: null, blocked: true, error: err.message };
    return { valid: false, status: null, unavailable: true, error: "Provider unavailable - network request failed" };
  }
  const failed = responses.find((response) => !response.ok);
  if (!failed) return { valid: true, status: 200 };
  if (isAuthFailureStatus(failed.status)) return { valid: false, status: failed.status, error: "Invalid API key" };
  return { valid: false, status: failed.status, error: `Dify app validation failed (HTTP ${failed.status})` };
}


/**
 * Bedrock with static AWS keys or a local AWS profile. The generic probe would send `apiKey` as a
 * bearer token, and in these modes that is the IAM secret access key (or nothing, for a profile).
 * Instead this signs a Converse call with an empty message list through the same client the
 * executor builds: AWS checks the signature before the body, so a ValidationException proves the
 * credentials work without running any inference. Returns null for a Bedrock API key connection
 * so it keeps the generic bearer probe.
 *
 * The SDK client does not route through the connection proxy; neither does the executor.
 */
export async function validateBedrockSignedProvider({ apiKey, providerSpecificData, sessionToken, clientFactory = null }) {
  const credentials = { apiKey, sessionToken, providerSpecificData };
  if (detectBedrockCredentialMode(credentials) === BEDROCK_CREDENTIAL_MODE.API_KEY) return null;
  try {
    const client = new BedrockExecutor(clientFactory).createClient(credentials);
    await client.send(
      new ConverseCommand({ modelId: getDefaultModel("bedrock"), messages: [] }),
      { abortSignal: AbortSignal.timeout(10000) },
    );
    return { valid: true, status: 200 };
  } catch (error) {
    const status = bedrockErrorStatus(error);
    // AccessDeniedException comes after AWS accepted the signature: the key is real and IAM
    // denies this model (not enabled, or a policy scoped to other models). Bad keys, bad
    // signatures and expired tokens arrive as other 403 names.
    if (error?.name === "AccessDeniedException") return { valid: true, status };
    if (isAuthFailureStatus(status)) {
      // Our own configuration errors (e.g. a temporary key with no session token) say what to fix
      // and never contain key material; everything else stays generic.
      const message = error?.name === "InvalidCredentials" ? error.message : "Invalid AWS credentials";
      return { valid: false, status, error: message };
    }
    if (CHAT_PROBE_ACCEPT_STATUSES.has(status)) return { valid: true, status };
    return { valid: false, status, error: getChatProbeError(status) };
  }
}

function getChatProbeError(status) {
  if (isAuthFailureStatus(status)) return "Invalid API key";
  if (status === 404) return "Provider validation endpoint not found";
  if (status >= 500) return "Provider unavailable - try again later";
  return `Provider validation failed (HTTP ${status ?? "unknown"})`;
}

function appendUrlSuffix(url, suffix) {
  if (!suffix) return url;
  if (url.includes("?") && suffix.startsWith("?")) return `${url}&${suffix.slice(1)}`;
  return `${url}${suffix}`;
}

export function buildProviderProbeHeaders(cfg, apiKey) {
  const headers = {
    "Content-Type": "application/json",
    ...(cfg.headers || {}),
  };
  const auth = cfg.auth || {};
  const headerName = auth.header || (cfg.authHeader === "x-api-key" ? "X-API-Key" : "Authorization");
  const scheme = auth.scheme || (cfg.authHeader === "x-api-key" ? "raw" : "bearer");

  if (!apiKey) return headers;

  if (scheme === "raw") headers[headerName] = apiKey;
  else headers[headerName] = `${scheme[0].toUpperCase()}${scheme.slice(1)} ${apiKey}`;

  for (const spec of auth.extraHeaders || []) {
    if (spec?.from === "apiKey" && apiKey) headers[spec.header] = apiKey;
  }

  return headers;
}

export function buildRegistryProviderProbe(provider, apiKey, providerSpecificData = {}) {
  // Auth06 must add a schema-aware authenticated usage validator with a caller
  // signal and an 8s deadline. The shared HTTP-status hook cannot verify GapGPT:
  // HTML and JSON error envelopes can return 200. Null means unavailable.
  if (provider === "gapgpt") return null;
  // The International chat endpoint requires a full streamed request. A generic
  // malformed chat probe can return 400 before checking the key, so it cannot
  // establish credential validity.
  if (provider === "codebuddy-intl") return null;
  if (provider === "cerebrium") {
    const base = cerebriumBaseUrl(providerSpecificData?.baseUrl);
    if (!base || !apiKey) return null;
    return { url: `${base}/models`, options: { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(8000) }, accepts: "standard" };
  }
  const cfg = PROVIDERS[provider];
  if (!cfg?.baseUrl) return null;

  // Registries with a `{accountId}` URL placeholder (e.g. Snowflake) need the
  // saved connection's providerSpecificData resolved into the probe URL —
  // mirrors DefaultExecutor.buildUrl's runtime resolution.
  const baseUrl = cfg.baseUrl.includes("{accountId}")
    ? cfg.baseUrl.replace("{accountId}", normalizeAccountIdPlaceholder(provider, providerSpecificData?.accountId))
    : cfg.baseUrl;

  if (provider === "promptql") {
    const { cookie, projectId } = readPromptQlCredentials({ apiKey, providerSpecificData });
    return { url: cfg.validateUrl, options: promptQlSessionRequest(cookie, projectId, AbortSignal.timeout(8000)), accepts: "promptql-session", projectId };
  }
  const headers = buildProviderProbeHeaders(cfg, apiKey);
  if (provider === "jamaibase") Object.assign(headers, buildJamaiBaseProjectHeaders(providerSpecificData?.projectId));
  if (cfg.noAuth && !apiKey) return { url: cfg.validateUrl || baseUrl, options: { headers }, accepts: "always" };

  // These public catalogs cannot validate keys. Use their read-only account
  // contracts; never replace authentication with a paid chat fallback.
  if (provider === "synap" || provider === "infron") {
    return {
      url: cfg.validateUrl,
      options: {
        headers: provider === "infron" ? { Authorization: apiKey } : headers,
        signal: AbortSignal.timeout(8000),
      },
      accepts: provider === "synap" ? "synap-entry" : "infron-balance",
    };
  }

  // NLP Cloud has no documented key-only probe; a successful chatbot request
  // verifies the key, while payload and quota errors are not proof of validity.
  if (provider === "nlpcloud") {
    return {
      url: `${baseUrl}/chatdolphin/chatbot`,
      options: { method: "POST", headers, body: JSON.stringify({ input: "Hello" }), signal: AbortSignal.timeout(10000) },
      accepts: "ok",
    };
  }

  if (cfg.format === "claude") {
    return {
      url: appendUrlSuffix(baseUrl, cfg.urlSuffix),
      options: {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: getDefaultModel(provider) || ANTHROPIC_VALIDATION_MODEL,
          max_tokens: 1,
          messages: [{ role: "user", content: "test" }],
        }),
        signal: AbortSignal.timeout(10000),
      },
      accepts: "non-auth-failure",
    };
  }

  if (cfg.format === "commandcode") {
    const alias = PROVIDER_ID_TO_ALIAS[provider] ?? provider;
    const model = cfg.validationModelId || getDefaultModel(alias) || "command-code";
    return {
      url: baseUrl,
      options: {
        method: "POST",
        headers: {
          ...headers,
          "x-session-id": crypto.randomUUID(),
          "Authorization": headers.Authorization || `Bearer ${apiKey}`,
        },
        body: JSON.stringify(
          openaiToCommandCodeRequest(model, {
            messages: [{ role: "user", content: "ping" }],
            max_tokens: 1,
            stream: false,
          }, false)
        ),
        signal: AbortSignal.timeout(10000),
      },
      accepts: "chat-auth",
    };
  }

  // Qwen Cloud (qwc) keys belong to one of two DashScope regions. The probe
  // reads the region of the connection being validated and asks that region's
  // own model-list endpoint, which is authenticated and not billable. The
  // origin is fixed by the region (open-sse/config/qwenCloud.js), so the key
  // cannot be sent to an arbitrary host. Inference is never used to verify a
  // key, so this probe has no chat fallback.
  //
  // Ported from OmniRoute #21443, head 1ef0cc746eb9933c255d9efc53de4dfb124457a0
  // (MIT): src/shared/constants/alibabaProviderRegions.ts (the regional
  // /models URL) and src/app/api/providers/[id]/models/discovery/providerModelsConfig.ts
  // (Bearer auth on the /compatible-mode/v1/models endpoint).
  if (provider === "qwen-cloud") {
    return {
      url: resolveQwenCloudModelsUrl({ providerSpecificData }),
      options: { headers, signal: AbortSignal.timeout(8000) },
      accepts: "qwen-catalog",
    };
  }

  // A registry-declared validateUrl is a dedicated key-check endpoint (the same
  // lookup providers/validate/route.js performs), independent of the chat
  // transport format. Honor it before the openai-only gate below so formats
  // like "openai-responses" (e.g. perplexity-agent) get a working connection
  // test instead of falling through to "Provider test not supported". The
  // chat-body fallback only makes sense for the plain openai format.
  //
  // Exception: VALIDATE_URL_UNVERIFIED_FORMATS. A format's validateUrl is only
  // safe to trust with accepts: "ok" if that endpoint actually rejects a bad
  // key. Ollama's `validateUrl` (https://ollama.com/api/tags) is a public model
  // listing that returns 200 with no Authorization header and with a bad
  // bearer, so honoring it here would mark any bad Ollama Cloud key "valid"
  // (fail-open). Formats in this set fall through to the pre-existing
  // format-specific probes below (or `null`, unprobed) instead.
  if (cfg.validateUrl && !VALIDATE_URL_UNVERIFIED_FORMATS.has(cfg.format)) {
    const probe = {
      url: cfg.validateUrl,
      options: { headers, signal: AbortSignal.timeout(8000) },
      accepts: "ok",
    };
    if (cfg.format === "openai" && cfg.quirks?.validationChatFallback !== false) {
      probe.fallback = {
        url: baseUrl,
        options: {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: getDefaultModel(provider) || "test",
            messages: [{ role: "user", content: "ping" }],
            max_tokens: 1,
          }),
          signal: AbortSignal.timeout(10000),
        },
      };
    }
    return probe;
  }

  if (cfg.format !== "openai") return null;

  // Kimi Web (www.kimi.com) is a token-authed Connect-RPC provider. The user
  // pastes the localStorage token JSON (or a legacy Cookie header); only the
  // extracted access token reaches the wire — never the raw blob. Probe the
  // same models endpoint the dashboard discovery route uses: it answers 200
  // without auth, but 401 for a bad Bearer, so a valid token yields 200.
  if (provider === "kimi-web") {
    const jwt = extractKimiJwt(apiKey);
    if (!jwt) return null;
    const origin = kimiWebOrigin(apiKey);
    return {
      url: `${origin}/apiv2/kimi.gateway.config.v1.ConfigService/GetAvailableModels`,
      options: {
        method: "POST",
        headers: {
          ...KIMI_WEB_DISCOVERY_HEADERS,
          Origin: origin,
          Referer: `${origin}/`,
          Authorization: `Bearer ${jwt}`,
        },
        body: "{}",
        signal: AbortSignal.timeout(8000),
      },
      accepts: "ok",
    };
  }

  if (cfg.probeUsesBaseUrl) {
    const alias = PROVIDER_ID_TO_ALIAS[provider] ?? provider;
    return {
      url: baseUrl,
      options: {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: getDefaultModel(alias) || "test",
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 1,
        }),
        signal: AbortSignal.timeout(10000),
      },
      accepts: "chat-auth",
    };
  }
  return {
    url: baseUrl.replace(/\/chat\/completions$/, "/models").replace(/\/chatbot$/, "/models"),
    options: { headers, signal: AbortSignal.timeout(8000) },
    fallback: {
      url: baseUrl,
      options: {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: getDefaultModel(provider) || "test",
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 1,
        }),
        signal: AbortSignal.timeout(10000),
      },
    },
    accepts: "ok",
  };
}

export async function probeRegistryProvider(provider, apiKey, fetcher = fetch, providerSpecificData = {}, { sessionToken } = {}) {
  // The token may be an imported localStorage value or the site's JSON wrapper; the probe sends the bare token.
  if (provider === "deepseek-web") apiKey = deepSeekUserToken({ apiKey, providerSpecificData }) || apiKey;
  const specialty = SPECIALTY_VALIDATORS[provider];
  // A specialty validator returning null hands the connection back to the generic probe.
  const specialtyResult = specialty ? await specialty({ apiKey, fetcher, providerSpecificData, sessionToken }) : null;
  if (specialtyResult) {
    if (!specialtyResult.blocked && (specialtyResult.status >= 500 || specialtyResult.unavailable === true)) return temporaryFailure(specialtyResult.status);
    return specialtyResult;
  }
  const probe = buildRegistryProviderProbe(provider, apiKey, providerSpecificData);
  if (!probe) return null;
  if (probe.accepts === "always") return { valid: true, status: 200 };
  if (probe.accepts === "promptql-session" && !probe.options.headers.cookie) {
    return { valid: false, status: 401, error: "Missing PromptQL playground session cookie" };
  }

  // SSRF guard (#6542): provider validation hits a caller-controllable baseUrl
  // (e.g. OpenAI-compatible `${baseUrl}/models` + the chat fallback). Validate
  // BOTH URLs before any socket opens, and forbid 3xx redirects so a provider
  // cannot redirect the probe to cloud-metadata past the initial-URL check.
  const guard = getProviderValidationGuard();
  try {
    assertOutboundUrlAllowed(probe.url, guard);
    if (probe.fallback?.url) assertOutboundUrlAllowed(probe.fallback.url, guard);
  } catch (err) {
    return {
      valid: false,
      status: null,
      error: err?.message || "Provider URL blocked by SSRF guard",
      blocked: true,
    };
  }
  const noRedirect = { redirect: "manual" };
  probe.options = { ...probe.options, ...noRedirect };
  if (probe.fallback?.options) probe.fallback.options = { ...probe.fallback.options, ...noRedirect };

  const blockedResult = (err) => ({
    valid: false,
    status: null,
    error: err?.message || "Provider URL blocked by SSRF guard",
    blocked: true,
  });
  let res;
  try {
    res = await guardedProbeFetch(probe.url, probe.options, guard, fetcher);
  } catch (err) {
    if (err instanceof OutboundUrlGuardError) return blockedResult(err);
    if (probe.accepts === "chat-auth") {
      return {
        valid: false,
        status: null,
        unavailable: true,
        error: "Provider unavailable - network request failed",
      };
    }
    if (!probe.fallback) return temporaryFailure();
  }
  if (probe.accepts === "synap-entry") {
    // Synap's protected /v1/ root has no operation: authenticated requests
    // return 404; missing/invalid Bearer credentials return 401. This special
    // contract never makes a generic provider's 404 count as authenticated.
    if (res.status === 404) {
      // A broken HTTP relay can return its own 404. Require the same route to
      // challenge an unauthenticated control request before trusting this one.
      try {
        const control = await guardedProbeFetch(probe.url, { ...probe.options, headers: {} }, guard, fetcher);
        return control.status === 401 ? { valid: true, status: res.status } : temporaryFailure(502);
      } catch (err) {
        return err instanceof OutboundUrlGuardError ? blockedResult(err) : temporaryFailure();
      }
    }
    if (isAuthFailureStatus(res.status)) return { valid: false, status: res.status, error: "Invalid API key" };
    return temporaryFailure(res.status);
  }
  if (probe.accepts === "infron-balance") {
    // Only the fixed balance endpoint uses raw Authorization. Chat and model
    // discovery retain Bearer. A public HTML/error 200 is not account proof.
    if (isAuthFailureStatus(res.status)) return { valid: false, status: res.status, error: "Invalid API key" };
    if (!res.ok) return temporaryFailure(res.status);
    try {
      const balance = await res.json();
      if (isRecord(balance) && isString(balance.account_name) && balance.account_name.length > 0 && Number.isFinite(balance.credit_balance)) {
        return { valid: true, status: res.status };
      }
    } catch { /* An unreadable response cannot authenticate the account. */ }
    return temporaryFailure(502);
  }
  if (probe.accepts === "qwen-catalog") {
    if (isAuthFailureStatus(res.status)) {
      return { valid: false, status: res.status, error: getChatProbeError(res.status) };
    }
    if (!res.ok) return temporaryFailure(res.status);
    try {
      await readQwenCloudModelCatalog(res, probe.options.signal);
      return { valid: true, status: res.status };
    } catch {
      return temporaryFailure(502);
    }
  }
  if (probe.accepts === "promptql-session") {
    if (isPromptQlSessionError(res.status) || res.status === 400) {
      return { valid: false, status: 401, error: "PromptQL session expired or invalid. Re-import your playground session." };
    }
    if (res.ok) {
      try { await readPromptQlExchange(res, probe.projectId); }
      catch { return { valid: false, status: 401, error: "PromptQL session did not resolve playground credentials." }; }
    }
  }
  if (probe.accepts === "non-auth-failure") {
    if (res.status >= 500) return temporaryFailure(res.status);
    // A minimal validation request can be rejected for its payload while still
    // proving the credential reached the provider; only auth failures disprove it.
    if (res.ok || CHAT_PROBE_ACCEPT_STATUSES.has(res.status)) return { valid: true, status: res.status };
    return { valid: false, status: res.status };
  }
  if (probe.accepts === "chat-auth") {
    if (res.status >= 500) return temporaryFailure(res.status);
    const valid = Boolean(res?.ok || CHAT_PROBE_ACCEPT_STATUSES.has(res?.status));
    if (valid) return { valid: true, status: res?.status };
    return { valid: false, status: res?.status, error: getChatProbeError(res?.status) };
  }
  // Credit-service outages and throttling do not disprove an Inferbase account key.
  if (provider === "inferbase" && !res.ok && !isAuthFailureStatus(res.status)) {
    return temporaryFailure(res.status);
  }
  if (res && (res.ok || !probe.fallback || isAuthFailureStatus(res.status))) {
    if (res.status >= 500) return temporaryFailure(res.status);
    const result = { valid: res.ok, status: res.status };
    if (!res.ok) result.error = getChatProbeError(res.status);
    return result;
  }

  try {
    const fallbackRes = await guardedProbeFetch(probe.fallback.url, probe.fallback.options, guard, fetcher);
    if (fallbackRes.status >= 500) return temporaryFailure(fallbackRes.status);
    // HTTP 400/422/429 from a minimal chat probe confirms provider reachability.
    if (fallbackRes.ok || CHAT_PROBE_ACCEPT_STATUSES.has(fallbackRes.status)) return { valid: true, status: fallbackRes.status };
    return { valid: false, status: fallbackRes.status, error: getChatProbeError(fallbackRes.status) };
  } catch (err) {
    if (err instanceof OutboundUrlGuardError) return blockedResult(err);
    // Preserve TimeoutError/AbortError messages for connection-test callers.
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      return { valid: false, error: err.message };
    }
    return temporaryFailure();
  }
}
