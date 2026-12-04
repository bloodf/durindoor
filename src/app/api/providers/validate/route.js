import { probeCodeBuddyKey } from "open-sse/executors/codebuddy-auth.js";
import { proxyAwareFetch } from "open-sse/utils/proxyFetch.js";
import { resolveConnectionProxyConfig } from "@/lib/network/connectionProxy";
import { fetchOpenCodeServerModels } from "open-sse/services/opencodeServer.js";
import { validateT3Session } from "open-sse/executors/t3-chat-web.js";
import { NextResponse } from "next/server";
import { probeAssemblyAiKey } from "open-sse/services/assemblyai.js";
import { resolveSearchBaseUrl } from "open-sse/handlers/search/baseUrl.js";
import { getProviderConnectionById, getProviderNodeById } from "@/lib/localDb";
import { isOpenAICompatibleProvider, isAnthropicCompatibleProvider, isCustomEmbeddingProvider, isSystemoneCompatibleProvider, AI_PROVIDERS } from "@/shared/constants/providers";
import { getDefaultModel } from "open-sse/config/providerModels.js";
import { resolveOllamaLocalHost, resolveXiaomiTokenplanBaseUrl, PROVIDERS } from "open-sse/config/providers.js";
import { normalizeAccountIdPlaceholder } from "open-sse/executors/default.js";
import { openaiToCommandCodeRequest } from "open-sse/translator/request/openai-to-commandcode.js";
import { buildYuanbaoCookie } from "open-sse/executors/yuanbao-web.js";
import { parsePoeCookie } from "open-sse/executors/poe-web.js";
import { v0SessionCookie } from "open-sse/executors/v0-vercel-web.js";
import { extractZenmuxCtoken } from "open-sse/executors/zenmux-free.js";
import { checkCopilotWebCredential } from "open-sse/executors/copilot-web.js";
import { isConversationProbeProvider, skippedWebSessionError } from "@/lib/providers/conversationProbe.js";
import { normalizeProviderId } from "@/lib/providerNormalization";
import { resolveConnectionParams } from "open-sse/executors/copilot-m365-connection.js";
import { probeRegistryProvider } from "@/app/api/providers/providerProbe.js";
import { observeValidationResponse, refineValidationResult, traceValidation } from "@/lib/providers/validationRejection.js";
import { buildPerplexitySessionCookie } from "@/lib/providers/webCookieAuth.js";
import { guardedProbeFetch, assertOutboundUrlAllowed, OutboundUrlGuardError } from "open-sse/utils/outboundUrlGuard.js";
import { validateVertexSaKey, classifyVertexCredential, VERTEX_CREDENTIAL } from "open-sse/services/tokenRefresh.js";
import { OPENCODE_GO_USAGE_URL, classifyOpenCodeGoValidation } from "open-sse/services/usage/opencode-go.js";
import { isString, isObject } from "../../../../shared/utils/typeChecks.js";
import { isOperatorRequest } from "@/dashboardGuard";
import { registryAllowsKeylessCredential } from "@/lib/providers/validation/registryCredentials.js";
import { checkBedrockProfileInput } from "open-sse/shared/awsCredentials.js";
import { LAYA_HEALTH_PATH, resolveLayaHost } from "open-sse/config/laya.js";
import { JEV_ENDPOINT_PATH } from "open-sse/config/jev.js";
import { readBoundedResponseText } from "open-sse/utils/error.js";
import { ANTHROPIC_VALIDATION_MODEL } from "@/shared/constants/anthropicValidation";
import { isByteplusKeyAccepted } from "@/lib/providers/byteplusKeyProbe.js";
import { renderHourAuthorization } from "open-sse/services/renderhour/media.js";
import { adobeFireflyCredentialFields, createAdobeTokenCache, resolveAdobeFireflyAuth } from "open-sse/services/adobeFireflyApi/auth.js";

const CLIENT_VALIDATION_ERROR = "URL validation failed";

const PROVIDER_VALIDATION_TIMEOUT_MS = 10_000;

/**
 * Run one provider-validation probe with a hard deadline while retaining a
 * caller-owned cancellation signal and the selected transport (including the
 * SSRF-guarded transport for caller-controlled URLs).
 */
export function fetchValidationProbe(url, options = {}, transport = fetch) {
  const timeoutSignal = AbortSignal.timeout(PROVIDER_VALIDATION_TIMEOUT_MS);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;
  return Promise.resolve(transport(url, { ...options, signal })).then(observeValidationResponse);
}

function guardBlockedResponse(err) {
  if (err) console.log("Provider URL blocked by SSRF guard:", err?.message, "url=", err?.url);
  return NextResponse.json(
    { valid: false, error: CLIENT_VALIDATION_ERROR, blocked: true },
    { status: 403 }
  );
}

function applyConfiguredAuthHeader(headers, cfg, apiKey) {
  const auth = cfg?.auth;
  if (auth?.combined && auth.header) {
    headers[auth.header] = auth.scheme === "bearer" ? `Bearer ${apiKey}` : apiKey;
    return headers;
  }
  if (cfg?.authHeader === "x-api-key") {
    headers["X-API-Key"] = apiKey;
  } else if (cfg?.authHeader === "key") {
    headers.key = apiKey;
  } else {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

export async function probeNoAuthLocalProvider(baseUrl, apiKey = undefined) {
  const normalized = String(baseUrl || "").
  replace(/\/$/, "").
  replace(/\/api\/chat$/, "");
  if (!normalized) return { valid: false, error: "Base URL required for no-auth provider" };
  try {
    const res = await fetchValidationProbe(`${normalized}/models`, {
      ...(apiKey ? { headers: { Authorization: `Bearer ${apiKey}` } } : null),
    }, guardedProbeFetch);
    return { valid: res.ok, error: res.ok ? null : "Endpoint unreachable or rejected" };
  } catch (err) {
    console.log("probeNoAuthLocalProvider error:", err);
    if (err instanceof OutboundUrlGuardError) return { valid: false, error: CLIENT_VALIDATION_ERROR, blocked: true };
    return { valid: false, error: CLIENT_VALIDATION_ERROR };
  }
}

// Probe a webSearch/webFetch provider using its searchConfig/fetchConfig.
// Returns true if API key is accepted (status !== 401 && !== 403).
async function probeWebProvider(provider, apiKey, providerSpecificData = {}) {
  const p = AI_PROVIDERS[provider];
  if (!p) return null;
  // Skip if provider has dual-purpose (LLM + search), let LLM validate handle it
  const kinds = p.serviceKinds || ["llm"];
  const isWebOnly = kinds.every((k) => k === "webSearch" || k === "webFetch");
  if (!isWebOnly) return null;
  const cfg = p.searchConfig || p.fetchConfig;
  if (!cfg) return null;
  if (cfg.authType === "none") return true; // no-auth (e.g. searxng)

  let url = cfg.baseUrl;
  let transport = fetch;
  const headers = { "Content-Type": "application/json" };
  let body;

  // Apply auth based on authHeader
  switch (cfg.authHeader) {
    case "bearer":headers["Authorization"] = `Bearer ${apiKey}`;break;
    case "x-api-key":headers["x-api-key"] = apiKey;break;
    case "x-subscription-token":headers["x-subscription-token"] = apiKey;break;
    case "key":{
        const cx = providerSpecificData?.cx || providerSpecificData?.searchEngineId || body?.cx || body?.searchEngineId;
        // Probe the destination the search handler calls: a base URL saved on the connection wins,
        // behind the same public-only guard.
        const { baseUrl, source } = resolveSearchBaseUrl(cfg, { providerSpecificData });
        if (source === "operator") {
          url = baseUrl;
          transport = (target, init) => guardedProbeFetch(target, init, "public-only");
        }
        url += `?key=${encodeURIComponent(apiKey)}&q=ping&cx=${encodeURIComponent(cx || "test")}`;
        break;
      }
    case "api_key":url += `?api_key=${encodeURIComponent(apiKey)}&q=ping&engine=google`;break; // searchapi
  }

  // Minimal body for POST endpoints; GET sends nothing
  if (cfg.method === "POST") {
    body = JSON.stringify({ query: "ping", q: "ping", url: "https://example.com" });
  }

  const options = { method: cfg.method, headers, body };
  if (cfg.preventRedirects) options.redirect = "error";
  const res = await fetchValidationProbe(url, options, transport);
  return res.ok || provider === "parallel" && res.status === 422;
}

// Media configuration describes inference, never credential verification. Only
// documented authenticated read checks may run here; unsupported checks fail open
// for storage, without claiming the credential was verified.
async function probeMediaProvider(provider, apiKey, signal) {
  const p = AI_PROVIDERS[provider];
  if (!p) return null;
  const mediaKinds = new Set(["tts", "embedding", "stt", "image", "video", "music", "imageToText"]);
  if (!(p.serviceKinds || ["llm"]).every((kind) => mediaKinds.has(kind))) return null;
  // AssemblyAI already has a provider-specific read-only check below.
  if (provider === "assemblyai") return null;
  // Authenticated account reads, documented in each provider's API reference.
  const checks = {
    deapi: ["https://api.deapi.ai/api/v2/key", { Authorization: `Bearer ${apiKey}` }],
    deepgram: ["https://api.deepgram.com/v1/projects", { Authorization: `Token ${apiKey}` }],
    elevenlabs: ["https://api.elevenlabs.io/v1/user", { "xi-api-key": apiKey }],
    // Soniox: the source validateSonioxProvider read (GET the transcription list).
    soniox: ["https://api.soniox.com/v1/transcriptions", { Authorization: `Bearer ${apiKey}` }],
  };
  const check = checks[provider];
  if (!check) {
    return { valid: false, skipped: true, error: null,
      note: "Credential verification is unsupported. You can save this key unverified; no media request was submitted." };
  }

  // Sources: docs.deapi.ai/api/v2/keys/get-current-key (both roles),
  // developers.deepgram.com/reference/manage/projects/list,
  // elevenlabs.io/docs/api-reference/user/get and api-reference/authentication,
  // soniox.com/docs/stt/api-reference/transcriptions/get_transcriptions (401/403 -> invalid key).
  // Do not use a public catalog, balance requiring ADMIN, or an inference URL.
  try {
    const res = await fetchValidationProbe(check[0], {
      method: "GET",
      headers: { ...check[1], Accept: "application/json" },
      redirect: "manual",
      signal,
    });
    // The identity body is unnecessary and may contain private account details.
    void res.body?.cancel().catch(() => {});
    if (res.ok) return { valid: true, error: null };
    if (res.status === 401 || res.status === 403) return { valid: false, error: "Invalid API key" };
    return { valid: false, unavailable: true, error: "Credential check unavailable - try again later" };
  } catch {
    return { valid: false, unavailable: true, error: "Credential check unavailable - try again later" };
  }
}

async function exchangeGigaChatApiKey(apiKey) {
  const cfg = PROVIDERS.gigachat;
  const res = await fetchValidationProbe(cfg.tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      Authorization: `Basic ${apiKey}`,
      RqUID: crypto.randomUUID()
    },
    body: new URLSearchParams({ scope: cfg.tokenScope || "GIGACHAT_API_PERS" }),
  });

  if (!res.ok) return null;
  const token = await res.json().catch(() => null);
  return token?.access_token || null;
}

/**
 * The session token to validate AWS static keys with. The edit form never receives the stored
 * token, so when it leaves the field blank and keeps the saved access key id, the stored token is
 * used; otherwise an unchanged temporary (ASIA...) key would always fail the check. Operator only,
 * and only for the same provider and access key id the token was saved with.
 */
async function resolveProbeSessionToken(request, provider, connectionId, sessionToken, providerSpecificData) {
  if (isString(sessionToken) && sessionToken.trim()) return sessionToken;
  if (AI_PROVIDERS[provider]?.credentialForm !== "aws" || !isString(connectionId) || !connectionId) return sessionToken;
  if (!(await isOperatorRequest(request))) return sessionToken;
  const connection = await getProviderConnectionById(connectionId);
  const savedKeyId = connection?.providerSpecificData?.accessKeyId;
  const incomingKeyId = providerSpecificData?.accessKeyId;
  if (connection?.provider !== provider || !isString(savedKeyId) || !isString(incomingKeyId) ||
  !savedKeyId.trim() || savedKeyId.trim() !== incomingKeyId.trim()) {
    return sessionToken;
  }
  return connection.sessionToken || connection.providerSpecificData?.sessionToken || sessionToken;
}

/** Probe auth for compatible nodes: an empty key yields no auth header at all. */
function compatibleNodeAuthHeaders(apiKey, { xApiKey = false } = {}) {
  const headers = {};
  if (!apiKey) return headers;
  headers.Authorization = `Bearer ${apiKey}`;
  if (xApiKey) headers["x-api-key"] = apiKey;
  return headers;
}

// POST /api/providers/validate - Validate API key with provider
export async function POST(request) {
  const { value: response, last } = await traceValidation(() => validateProviderKey(request));
  if (!last || last.status < 400) return response;
  const result = await response.clone().json();
  const refined = refineValidationResult(result, last);
  return refined === result ? response : NextResponse.json(refined, { status: response.status });
}

async function validateProviderKey(request) {
  try {
    const body = await request.json();
    const provider = normalizeProviderId(body.provider);
    const { apiKey, sessionToken, providerSpecificData } = body;

    if (provider === "adobe-firefly-web") {
      return NextResponse.json({ valid: false, skipped: true, outcome: "needs_operator", note: "Browser sign-in and mapping validation require the operator; no browser was opened" });
    }

    // Adobe Firefly Services, in either credential mode. Client-secret mode mints
    // one IMS token with the documented token request; the token is not kept and
    // nothing is generated. A supplied access token is checked locally only
    // (client ID, token shape, consumer-app refusal, expiry): IMS is never called
    // for it and no read-only Firefly check is documented, so it is reported as
    // skipped rather than verified.
    if (provider === "adobe-firefly-api") {
      let fields;
      try {
        fields = adobeFireflyCredentialFields({
          credentialMode: body.credentialMode,
          apiKey,
          accessToken: body.accessToken,
          expiresAt: body.expiresAt,
          clientId: providerSpecificData?.clientId,
        });
      } catch (error) {
        return NextResponse.json({ valid: false, error: error?.message || "Invalid Adobe Firefly Services credential" });
      }
      if (fields.mode === "access_token") {
        return NextResponse.json({ valid: true, skipped: true, error: null, note: "Access token checked locally; Adobe is not contacted until the first job" });
      }
      try {
        await resolveAdobeFireflyAuth({ apiKey: fields.apiKey, providerSpecificData }, { cache: createAdobeTokenCache(), signal: request.signal });
        return NextResponse.json({ valid: true, error: null });
      } catch (error) {
        return NextResponse.json({ valid: false, error: error?.message || "Adobe IMS refused the credential" });
      }
    }

    if (provider === "codebuddy-cn" || provider === "codebuddy-intl") {
      try {
        const proxy = await resolveConnectionProxyConfig(providerSpecificData || {});
        return NextResponse.json(await probeCodeBuddyKey(provider, apiKey,
          (url, options) => proxyAwareFetch(url, options, proxy)));
      } catch {
        return NextResponse.json({ valid: false, error: "CodeBuddy config request failed." });
      }
    }

    const providerInfo = AI_PROVIDERS[provider] || {};
    const isNoAuth = providerInfo.noAuth === true;
    if (provider === "devin-cli-agentic") {
      if (apiKey) return NextResponse.json({ valid: false, error: "Sign in to Devin CLI outside DurinDoor" }, { status: 400 });
      return NextResponse.json({ valid: false, skipped: true, error: "Verify the local Devin CLI with a model request" });
    }
    if (providerInfo.credentialForm === "aws") {
      // Validating a profile makes the AWS SDK resolve it as the server user, which can run a
      // credential_process. Same operator-only gate as creating one.
      const awsProfile = checkBedrockProfileInput(providerSpecificData);
      if (awsProfile.error) {
        return NextResponse.json({ error: awsProfile.error }, { status: 400 });
      }
      if (awsProfile.profile && !(await isOperatorRequest(request))) {
        return NextResponse.json({ error: "AWS profile connections can only be set up from the dashboard or CLI" }, { status: 403 });
      }
    }
    // Same exemption as the create route: a provider can name a providerSpecificData field that
    // replaces the API key (Bedrock's `profile`), so validating that setup must not 400.
    const apiKeySubstitute = providerInfo.apiKeyOptionalWith;
    const substituteValue = apiKeySubstitute ? providerSpecificData?.[apiKeySubstitute] : null;
    const hasApiKeySubstitute = isString(substituteValue) && substituteValue.trim() !== "";
    // LAN compatible nodes (#2023) may run without a key; their probes then send no auth header.
    const isKeyOptionalNode = isOpenAICompatibleProvider(provider) || isAnthropicCompatibleProvider(provider) || isCustomEmbeddingProvider(provider);
    // A registry entry that marks the key optional or absent accepts a keyless connection.
    const isRegistryKeyless = registryAllowsKeylessCredential(provider);
    if (!provider || !apiKey && provider !== "ollama-local" && !isNoAuth && !isSystemoneCompatibleProvider(provider) && !isKeyOptionalNode && !isRegistryKeyless && !hasApiKeySubstitute) {
      return NextResponse.json({ error: "Provider and API key required" }, { status: 400 });
    }
    if (provider === "opencode-server") {
      if (!(await isOperatorRequest(request))) {
        return NextResponse.json({ error: "OpenCode Server validation requires an operator" }, { status: 403 });
      }
      const result = await fetchOpenCodeServerModels({ apiKey, providerSpecificData });
      return NextResponse.json({ valid: !result.error, error: result.error ?? null });
    }
    if ((isNoAuth || isRegistryKeyless) && !apiKey) {
      return NextResponse.json({ valid: true, error: null });
    }

    if (provider === "t3-web") {
      return NextResponse.json(await validateT3Session({ apiKey }));
    }

    if (provider === "yuanbao-web" && !buildYuanbaoCookie(apiKey).hasToken) {
      return NextResponse.json({ valid: false, error: "Paste a Yuanbao cookie containing hy_user and hy_token" });
    }

    // Poe Web and v0 Web have no read-only check: refuse a value that can never authenticate, then skip.
    if (provider === "poe-web" && !parsePoeCookie(apiKey)) {
      return NextResponse.json({ valid: false, error: "Paste the p-b cookie value or a Cookie header with exactly one p-b from poe.com" });
    }
    if (provider === "v0-vercel-web" && !v0SessionCookie({ apiKey })) {
      return NextResponse.json({ valid: false, error: "Paste the __vercel_session cookie value or a Cookie header with exactly one __vercel_session from v0.dev" });
    }

    // Skipping chat must not accept a cookie that could never authenticate.
    if (provider === "zenmux-free" && !extractZenmuxCtoken(apiKey)) {
      return NextResponse.json({ valid: false, error: "Invalid ZenMux cookie - paste the full zenmux.ai Cookie header including ctoken" });
    }

    // RenderHour publishes no read-only key check, and a job would bill: check the
    // rh_ format locally, then skip. The account itself is verified by the first job.
    if (provider === "renderhour") {
      try {
        renderHourAuthorization({ apiKey });
      } catch (error) {
        return NextResponse.json({ valid: false, error: error.message });
      }
      return NextResponse.json({ valid: true, skipped: true, error: null, note: "Key format checked; RenderHour has no read-only key check" });
    }

    // Local-only, no request: a JWT access token past its exp is reported as expired. Other
    // pastes stay skipped here and are rejected at dispatch if unusable.
    if (provider === "copilot-web") {
      const check = checkCopilotWebCredential(apiKey || providerSpecificData?.cookie);
      if (check.expired) return NextResponse.json({ valid: false, error: check.error });
    }

    if (isConversationProbeProvider(provider)) {
      return NextResponse.json({ valid: false, skipped: true, error: skippedWebSessionError(provider) });
    }

    let isValid = false;
    let error = null;

    // Validate with each provider
    try {
      if (providerInfo.modelsFetcher?.type === "systemone") {
        const res = await fetchValidationProbe(providerInfo.modelsFetcher.url, {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}` },
          redirect: "error",
          signal: request.signal,
        });
        if (!res.ok) return NextResponse.json({ valid: false, error: `Native model discovery rejected (${res.status})` });
        let payload;
        try {
          payload = JSON.parse(await readBoundedResponseText(res, { signal: request.signal, maxBytes: 1024 * 1024, timeoutMs: 10000, throwOnTimeout: true }));
        } catch {
          return NextResponse.json({ valid: false, error: "Invalid native model catalog" });
        }
        const models = payload?.models;
        const valid = Array.isArray(models) && models.length > 0 && models.every((row) => isString(row?.name) && row.name.trim());
        return NextResponse.json({ valid, error: valid ? null : "Invalid native model catalog", inferenceVerified: false });
      }
      if (isSystemoneCompatibleProvider(provider)) {
        const node = await getProviderNodeById(provider);
        if (!node || node.type !== "systemone-compatible") {
          return NextResponse.json({ error: "System One compatible node not found" }, { status: 404 });
        }
        let res;
        try {
          res = await fetchValidationProbe(`${node.baseUrl.replace(/\/$/, "")}/models`, {
            headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
            redirect: "manual"
          }, guardedProbeFetch);
        } catch (err) {
          if (err instanceof OutboundUrlGuardError) return guardBlockedResponse(err);
          throw err;
        }
        if (res.ok) return NextResponse.json({ valid: false, skipped: true, error: "Model endpoint reachable; credentials not verified" });
        if (res.status === 401 || res.status === 403) return NextResponse.json({ valid: false, error: apiKey ? "Invalid API key" : "API key required" });
        return NextResponse.json({ valid: false, unsupported: true, error: "Model discovery unavailable. Register native model ID manually." });
      }

      if (isOpenAICompatibleProvider(provider)) {
        const node = await getProviderNodeById(provider);
        if (!node) {
          return NextResponse.json({ error: "OpenAI Compatible node not found" }, { status: 404 });
        }
        const modelsUrl = `${node.baseUrl?.replace(/\/$/, "")}/models`;
        let res;
        try {
          res = await fetchValidationProbe(modelsUrl, {
            headers: compatibleNodeAuthHeaders(apiKey)
          }, guardedProbeFetch);
        } catch (err) {
          if (err instanceof OutboundUrlGuardError) return guardBlockedResponse(err);
          throw err;
        }
        isValid = res.ok;
        return NextResponse.json({
          valid: isValid,
          error: isValid ? null : "Invalid API key"
        });
      }

      // Custom Embedding nodes: probe /models (most embedding APIs are OpenAI-compatible)
      if (isCustomEmbeddingProvider(provider)) {
        const node = await getProviderNodeById(provider);
        if (!node) {
          return NextResponse.json({ error: "Custom Embedding node not found" }, { status: 404 });
        }
        const baseUrl = node.baseUrl?.replace(/\/$/, "");
        const modelsUrl = `${baseUrl}/models`;
        const embedUrl = `${baseUrl}/embeddings`;
        // Validate BOTH URLs before any socket opens (#6542): a provider that
        // lacks /models falls through to /embeddings, so both must pass the
        // SSRF guard up front (the guard also forces redirect:"manual").
        try {
          assertOutboundUrlAllowed(modelsUrl);
          assertOutboundUrlAllowed(embedUrl);
        } catch (err) {
          if (err instanceof OutboundUrlGuardError) return guardBlockedResponse(err);
          throw err;
        }
        let modelsRes;
        try {
          modelsRes = await fetchValidationProbe(modelsUrl, {
            headers: compatibleNodeAuthHeaders(apiKey),
            redirect: "manual"
          }, guardedProbeFetch);
        } catch (err) {
          if (err instanceof OutboundUrlGuardError) return guardBlockedResponse(err);
          throw err;
        }
        if (modelsRes.ok) {
          return NextResponse.json({ valid: true });
        }
        // Auth errors are definitive
        if (modelsRes.status === 401 || modelsRes.status === 403) {
          return NextResponse.json({ valid: false, error: "Invalid API key" });
        }
        // Fallback: probe /embeddings with a common test model — many providers lack /models
        let embedRes;
        try {
          embedRes = await fetchValidationProbe(embedUrl, {
            method: "POST",
            headers: { ...compatibleNodeAuthHeaders(apiKey), "Content-Type": "application/json" },
            body: JSON.stringify({ model: "test", input: "ping" }),
            redirect: "manual"
          }, guardedProbeFetch);
        } catch (err) {
          if (err instanceof OutboundUrlGuardError) return guardBlockedResponse(err);
          throw err;
        }
        // 401/403 = bad key; anything else (including 400 "model not found") means key works
        isValid = embedRes.status !== 401 && embedRes.status !== 403;
        return NextResponse.json({
          valid: isValid,
          error: isValid ? null : "Invalid API key"
        });
      }

      if (isAnthropicCompatibleProvider(provider)) {
        const node = await getProviderNodeById(provider);
        if (!node) {
          return NextResponse.json({ error: "Anthropic Compatible node not found" }, { status: 404 });
        }

        let normalizedBase = node.baseUrl?.trim().replace(/\/$/, "") || "";
        if (normalizedBase.endsWith("/messages")) {
          normalizedBase = normalizedBase.slice(0, -9); // remove /messages
        }
        if (normalizedBase.endsWith("/v1")) {
          normalizedBase = normalizedBase.slice(0, -3); // remove /v1
        }

        const messagesUrl = `${normalizedBase}/v1/messages`;
        const model = node.defaultModel || ANTHROPIC_VALIDATION_MODEL;

        let res;
        try {
          res = await fetchValidationProbe(messagesUrl, {
            method: "POST",
            headers: {
              ...compatibleNodeAuthHeaders(apiKey, { xApiKey: true }),
              "anthropic-version": "2023-06-01",
              "content-type": "application/json"
            },
            body: JSON.stringify({
              model,
              max_tokens: 10,
              messages: [{ role: "user", content: "test" }]
            })
          }, guardedProbeFetch);
        } catch (err) {
          if (err instanceof OutboundUrlGuardError) return guardBlockedResponse(err);
          throw err;
        }

        // 400/529 still confirms key accepted; only 401/403 = bad key
        isValid = res.status !== 401 && res.status !== 403;
        return NextResponse.json({
          valid: isValid,
          error: isValid ? null : "Invalid API key"
        });
      }

      if (provider === "cloudflare-ai") {
        const { providerSpecificData } = body;
        const accountId = providerSpecificData?.accountId;
        if (!accountId) {
          return NextResponse.json({ valid: false, error: "Missing Account ID" });
        }
        const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`;
        const cfRes = await fetchValidationProbe(url, {
          method: "POST",
          headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: getDefaultModel("cloudflare-ai"),
            messages: [{ role: "user", content: "test" }],
            max_tokens: 10
          })
        });
        isValid = cfRes.status !== 401 && cfRes.status !== 403 && cfRes.status !== 404;
        return NextResponse.json({
          valid: isValid,
          error: isValid ? null : "Invalid API token or Account ID"
        });
      }

      if (provider === "gigachat") {
        const accessToken = await exchangeGigaChatApiKey(apiKey);
        if (!accessToken) {
          return NextResponse.json({ valid: false, error: "Invalid API key" });
        }
        const res = await fetchValidationProbe(PROVIDERS.gigachat.modelsUrl || "https://gigachat.devices.sberbank.ru/api/v1/models", {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        isValid = res.status !== 401 && res.status !== 403;
        return NextResponse.json({
          valid: isValid,
          error: isValid ? null : "Invalid API key"
        });
      }

      if (provider === "snowflake") {
        const { providerSpecificData } = body;
        let accountId;
        try {
          accountId = normalizeAccountIdPlaceholder("snowflake", providerSpecificData?.accountId);
        } catch (err) {
          console.log("snowflake accountId normalization error:", err?.message);
          return NextResponse.json({ valid: false, error: CLIENT_VALIDATION_ERROR });
        }
        const url = `https://${accountId}.snowflakecomputing.com/api/v2/cortex/v1/chat/completions`;
        const snowflakeRes = await fetchValidationProbe(url, {
          method: "POST",
          headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: getDefaultModel("snowflake") || "llama3.1-70b",
            messages: [{ role: "user", content: "test" }],
            max_tokens: 10
          }),
        });
        isValid = snowflakeRes.status !== 401 && snowflakeRes.status !== 403;
        return NextResponse.json({
          valid: isValid,
          error: isValid ? null : "Invalid API token or Account ID"
        });
      }

      if (provider === "azure") {
        const { providerSpecificData } = body;
        const endpoint = (providerSpecificData?.azureEndpoint || "").replace(/\/$/, "");
        const deployment = providerSpecificData?.deployment || "gpt-4";
        const apiVersion = providerSpecificData?.apiVersion || "2024-10-01-preview";
        const organization = providerSpecificData?.organization;

        const url = `${endpoint}/openai/deployments/${deployment}/chat/completions?api-version=${apiVersion}`;
        const headers = {
          "api-key": apiKey,
          "Content-Type": "application/json"
        };
        if (organization) headers["OpenAI-Organization"] = organization;

        // SSRF guard (#6542): azureEndpoint is fully caller-controllable.
        let azureRes;
        try {
          azureRes = await fetchValidationProbe(url, {
            method: "POST",
            headers,
            body: JSON.stringify({
              messages: [{ role: "user", content: "test" }],
              max_tokens: 10
            })
          }, guardedProbeFetch);
        } catch (err) {
          if (err instanceof OutboundUrlGuardError) return guardBlockedResponse(err);
          throw err;
        }
        isValid = azureRes.status !== 401 && azureRes.status !== 403;
        return NextResponse.json({
          valid: isValid,
          error: isValid ? null : "Invalid API key or Azure configuration"
        });
      }

      // Generic probe for webSearch/webFetch providers (config-driven)
      let webResult;
      try {
        webResult = await probeWebProvider(provider, apiKey, providerSpecificData);
      } catch (err) {
        if (err instanceof OutboundUrlGuardError) return guardBlockedResponse(err);
        throw err;
      }
      if (webResult !== null) {
        return NextResponse.json({
          valid: webResult,
          error: webResult ? null : "Invalid API key"
        });
      }

      // whoami checks the token without running a potentially paid inference task.
      if (provider === "huggingface") {
        const res = await fetchValidationProbe("https://huggingface.co/api/whoami-v2", {
          headers: { Authorization: `Bearer ${apiKey}` },
          redirect: "manual",
          signal: request.signal,
        }).catch(() => null);
        if (!res) return NextResponse.json({ valid: false, unavailable: true, error: "HuggingFace token check unavailable" });
        if (res.ok) return NextResponse.json({ valid: true, error: null });
        if (res.status === 401 || res.status === 403) {
          return NextResponse.json({ valid: false, error: "Invalid API key" });
        }
        return NextResponse.json({ valid: false, unavailable: true, error: "HuggingFace token check unavailable" });
      }

      // Keep provider-specific reads reachable before the media-only fallback.
      if (provider === "fal-ai") {
        const res = await fetchValidationProbe("https://api.fal.ai/v1/models?limit=1", {
          headers: { Authorization: `Key ${apiKey}` },
          redirect: "manual",
          signal: request.signal,
        });
        isValid = res.ok;
        return NextResponse.json({ valid: isValid, error: isValid ? null :
          res.status === 401 || res.status === 403 ? "Invalid API key" :
          `Unable to verify API key (Fal returned ${res.status})` });
      }
      const mediaResult = await probeMediaProvider(provider, apiKey, request.signal);
      if (mediaResult !== null) return NextResponse.json(mediaResult);

      switch (provider) {
        case "openai":
          const openaiRes = await fetchValidationProbe("https://api.openai.com/v1/models", {
            headers: { "Authorization": `Bearer ${apiKey}` }
          });
          isValid = openaiRes.ok;
          break;

        case "vercel-ai-gateway":
          const vercelAiGatewayRes = await fetchValidationProbe("https://ai-gateway.vercel.sh/v1/models", {
            headers: { "Authorization": `Bearer ${apiKey}` }
          });
          isValid = vercelAiGatewayRes.ok;
          break;

        case "anthropic":
          const anthropicRes = await fetchValidationProbe("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: {
              "x-api-key": apiKey,
              "anthropic-version": "2023-06-01",
              "content-type": "application/json"
            },
            body: JSON.stringify({
              model: ANTHROPIC_VALIDATION_MODEL,
              max_tokens: 10,
              messages: [{ role: "user", content: "test" }]
            })
          });
          isValid = anthropicRes.status !== 401;
          break;

        case "gemini":
          const geminiRes = await fetchValidationProbe(`https://generativelanguage.googleapis.com/v1/models?key=${apiKey}`);
          isValid = geminiRes.ok;
          break;

        case "openrouter":
          const openrouterRes = await fetchValidationProbe("https://openrouter.ai/api/v1/models", {
            headers: { "Authorization": `Bearer ${apiKey}` }
          });
          isValid = openrouterRes.ok;
          break;

        case "kimi": {
            const res = await fetchValidationProbe(providerInfo.modelsFetcher.url, {
              method: "GET",
              headers: { Authorization: `Bearer ${apiKey}` },
            });
            isValid = res.ok;
            break;
          }
        case "glm":
        case "glm-cn":
        case "bigmodel":
        case "minimax":
        case "minimax-cn":
        case "alicode-intl":
        case "alicode":
        case "bailian-coding-plan":
        case "agentrouter":{
            // Use baseUrl from PROVIDERS (DRY); separate openai-format vs claude-format flow
            const cfg = PROVIDERS[provider];
            const isOpenAiFormat = provider === "bigmodel" || provider === "glm-cn" || provider === "alicode" || provider === "alicode-intl";

            if (isOpenAiFormat) {
              const testModel = getDefaultModel(provider);
              const res = await fetchValidationProbe(cfg.baseUrl, {
                method: "POST",
                headers: { "Authorization": `Bearer ${apiKey}`, "content-type": "application/json" },
                body: JSON.stringify({ model: testModel, max_tokens: 10, messages: [{ role: "user", content: "test" }] })
              });
              isValid = res.status !== 401 && res.status !== 403;
            } else {
              const testModel = getDefaultModel(provider) || "claude-sonnet-4-20250514";
              const isBearer = provider === "bailian-coding-plan";
              const res = await fetchValidationProbe(cfg.baseUrl, {
                method: "POST",
                headers: {
                  ...(isBearer ? { "Authorization": `Bearer ${apiKey}` } : { "x-api-key": apiKey }),
                  "anthropic-version": "2023-06-01",
                  "content-type": "application/json",
                  ...(cfg.headers || {})
                },
                body: JSON.stringify({ model: testModel, max_tokens: 10, messages: [{ role: "user", content: "test" }] })
              });
              // 400 = model resolution error but auth passed (e.g. agentrouter "no available channel")
              isValid = res.status !== 401 && res.status !== 403;
            }
            break;
          }
        case "volcengine-ark":
        case "byteplus":{
            const res = await fetchValidationProbe(PROVIDERS[provider]?.baseUrl, {
              method: "POST",
              headers: {
                "Authorization": `Bearer ${apiKey}`,
                "content-type": "application/json"
              },
              body: JSON.stringify({
                model: getDefaultModel(provider),
                max_tokens: 10,
                messages: [{ role: "user", content: "test" }]
              })
            });
            isValid = provider === "byteplus" ?
            await isByteplusKeyAccepted(res) :
            res.status !== 401 && res.status !== 403;
            break;
          }

        case "assemblyai":
          return NextResponse.json(await probeAssemblyAiKey(apiKey, fetchValidationProbe));

        case "deepseek":
        case "groq":
        case "xai":
        case "mistral":
        case "perplexity":
        case "together":
        case "fireworks":
        case "cerebras":
        case "cohere":
        case "nebius":
        case "novita":
        case "siliconflow":
        case "hyperbolic":
        case "nan":
        case "paraloncloud":
        case "ollama":
        case "ollama-local":
        case "nanobanana":
        case "chutes":
        case "xiaomi-mimo":
        case "xiaomi-tokenplan":
        case "nvidia":{
            const endpoints = {
              ...Object.fromEntries(
                Object.entries(PROVIDERS).filter(([, t]) => t.validateUrl).map(([id, t]) => [id, t.validateUrl])
              ),
              // dynamic URLs (depend on providerSpecificData) — kept inline
              "ollama-local": `${resolveOllamaLocalHost({ providerSpecificData })}/api/tags`,
              "xiaomi-tokenplan": `${resolveXiaomiTokenplanBaseUrl({ providerSpecificData })}/models`
            };
            const headers = {};
            if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
            const res = await fetchValidationProbe(endpoints[provider], { headers });
            // Ollama tags proves reachability, not bearer-key validity. Keyless
            // self-hosted connections still use reachability as their check.
            if (res.ok && (provider === "ollama" || provider === "ollama-local" && apiKey)) {
              return NextResponse.json({ valid: false, skipped: true, error: "Model endpoint reachable; credentials not verified" });
            }
            // xai returns 400 for bad key, 403 for valid-but-no-credit. Other providers use 401.
            if (provider === "xai") {
              isValid = res.status === 200 || res.status === 403;
            } else if (provider === "xiaomi-tokenplan") {
              // /models returns 403 for valid keys lacking list permission; only 401 means invalid
              isValid = res.status !== 401;
            } else {
              isValid = res.ok;
            }
            break;
          }

        case "laya":{
            // User-run laya-serve: /health proves the host answers. laya-serve
            // answers an empty /v1/systemone body with 400 after the bearer
            // check, so 400 is Laya accepting the key, 401 a wrong or missing
            // key, and anything else a server that is not Laya.
            const host = resolveLayaHost({ providerSpecificData });
            if (!host) {
              error = `Invalid Laya server URL: ${providerSpecificData?.baseUrl}`;
              break;
            }
            const health = await fetchValidationProbe(`${host}${LAYA_HEALTH_PATH}`, {}, guardedProbeFetch).catch(() => null);
            if (!health?.ok) {
              error = `Laya server not reachable at ${host}`;
              break;
            }
            const res = await fetchValidationProbe(`${host}${JEV_ENDPOINT_PATH}`, {
              method: "POST",
              headers: { "Content-Type": "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : null) },
              body: "{}"
            }, guardedProbeFetch);
            isValid = res.status === 400;
            if (res.status === 401) error = "Laya rejected the API key";
            else if (!isValid) error = `${host} does not answer the Laya /v1/systemone protocol`;
            break;
          }

        case "opencode-go":{
            /** Guard the authenticated usage probe and keep transient failures distinct from invalid keys. */
            const res = await fetchValidationProbe(OPENCODE_GO_USAGE_URL, {
              headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
            }, guardedProbeFetch);
            const result = classifyOpenCodeGoValidation(res, await res.text().catch(() => ""));
            isValid = result.valid;
            error = result.error;
            break;
          }

        case "commandcode":
        case "command-code":{
            const cfg = PROVIDERS[provider];
            const modelKey = provider === "command-code" ? "cmd" : "commandcode";
            const model = cfg.validationModelId || getDefaultModel(modelKey);
            const payload = openaiToCommandCodeRequest(model, {
              messages: [{ role: "user", content: "ping" }],
              max_tokens: 10,
              stream: false
            }, false);
            const probeHeaders = {
              "Content-Type": "application/json",
              ...(cfg.headers || {}),
              "x-session-id": crypto.randomUUID(),
              "Authorization": `Bearer ${apiKey}`
            };
            // Per-connection Zero Data Retention opt-in must reach the probe too.
            if (providerSpecificData?.zdrEnabled === true) probeHeaders["x-cmd-zdr"] = "1";
            const res = await fetchValidationProbe(cfg.baseUrl, {
              method: "POST",
              headers: probeHeaders,
              body: JSON.stringify(payload)
            });
            // A schema/rate-limit response proves the key reached Command Code.
            // Missing endpoints, unsupported methods, and upstream failures do
            // not prove either credential validity or a usable integration.
            isValid = res.status >= 200 && res.status < 300 ||
            res.status === 400 ||
            res.status === 422 ||
            res.status === 429;
            break;
          }

        case "deepgram":{
            const res = await fetchValidationProbe("https://api.deepgram.com/v1/projects", {
              headers: { "Authorization": `Token ${apiKey}` }
            });
            isValid = res.ok;
            break;
          }

        case "blackbox":{
            const res = await fetchValidationProbe("https://api.blackbox.ai/chat/completions", {
              method: "POST",
              headers: {
                "Authorization": `Bearer ${apiKey}`,
                "Content-Type": "application/json"
              },
              body: JSON.stringify({
                model: "gpt-4o",
                messages: [{ role: "user", content: "test" }],
                max_tokens: 10
              })
            });
            // Returns 401 for invalid key, 200 for valid, 400 for malformed
            isValid = res.status === 200 || res.status === 400;
            break;
          }

        case "vertex":
        case "vertex-partner":{
            // Raw key: probe global endpoint (always 404 for unknown model, never 401)
            // SA JSON: validate its signing key locally
            // ADC JSON: refreshed on the first request, never probed as a raw key
            const credential = classifyVertexCredential(apiKey);
            if (credential.error) {
              error = credential.error;
              isValid = false;
              break;
            }
            if (credential.kind === VERTEX_CREDENTIAL.SERVICE_ACCOUNT) {
              error = validateVertexSaKey(credential.json);
              isValid = !error;
            } else if (credential.kind === VERTEX_CREDENTIAL.ADC) {
              // An ADC file carries a refresh token and a client secret. Probing it
              // as a raw key would put both in the probe URL, so it is validated by
              // the first request instead.
              error = "Vertex: ADC authorized_user credentials are refreshed on the first request. Set quota_project_id or a project ID on the connection.";
              isValid = false;
            } else {
              const probeRes = await fetchValidationProbe(`https://aiplatform.googleapis.com/v1/publishers/google/models/__probe__:generateContent?key=${encodeURIComponent(apiKey)}`,
              { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
              isValid = probeRes.status !== 401 && probeRes.status !== 403;
            }
            break;
          }

        case "copilot-m365-web":{
            const params = resolveConnectionParams({ apiKey, providerSpecificData });
            isValid = !("error" in params);
            error = isValid ? null : params.error;
            break;
          }

        case "perplexity-web":{
            // Read-only session check: the ask endpoint would create a conversation.
            const res = await fetchValidationProbe("https://www.perplexity.ai/api/auth/session", {
              headers: {
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36",
                Cookie: buildPerplexitySessionCookie(apiKey)
              }
            });
            const data = res.ok ? await res.json().catch(() => null) : null;
            isValid = !!data?.user;
            if (!isValid) error = "Invalid session cookie — re-paste your current Perplexity session cookies or legacy __Secure-next-auth.session-token from perplexity.ai";
            break;
          }


        default:{
            // Generic registry probe covers OpenAI-compatible and Claude-format providers.
            const probeSessionToken = await resolveProbeSessionToken(request, provider, body.connectionId, sessionToken, providerSpecificData);
            const registryResult = await probeRegistryProvider(provider, apiKey, fetchValidationProbe, providerSpecificData || {}, { sessionToken: probeSessionToken });
            if (!registryResult) {
              return NextResponse.json({ error: "Provider validation not supported" }, { status: 400 });
            }
            // Preserve explicit network uncertainty (status null) and upstream outages.
            if (registryResult.unavailable === true || registryResult.status >= 500) {
              return NextResponse.json({ valid: false, unavailable: true, error: registryResult.error || "Provider unavailable - try again later" });
            }
            isValid = registryResult.valid;
            if (!isValid && registryResult.error) error = registryResult.error;
            break;
          }
      }
    } catch (err) {
      console.log("provider validation probe error:", err?.message);
      error = CLIENT_VALIDATION_ERROR;
      isValid = false;
    }

    return NextResponse.json({
      valid: isValid,
      error: isValid ? null : error || "Invalid API key"
    });
  } catch (error) {
    console.log("Error validating API key:", error);
    return NextResponse.json({ error: "Validation failed" }, { status: 500 });
  }
}
