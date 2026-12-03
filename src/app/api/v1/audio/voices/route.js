import { corsHeaders } from "@/lib/http/cors.js";
import { listTtsVoices } from "@/lib/ttsVoices.js";
import { getApiKeyById, getApiKeyProviderConnectionIds, getProviderConnections, getSettings } from "@/lib/localDb";
import { isLocalRequest } from "@/dashboardGuard";
import { projectProviderCredentials, resolveClientApiKey } from "@/sse/services/auth.js";
import { resolveResourceOwner } from "@/sse/services/resourceOwnership.js";
import { isMinimaxVoicePolicyError } from "@/sse/services/minimaxVoicePolicy.js";
import { isMinimaxVoiceCatalogError, loadMinimaxVoiceCatalog } from "@/sse/services/minimaxVoiceCatalog.js";
import { withRequestCorrelation, withHttpRequestCorrelation } from "@/sse/utils/requestCorrelation.js";
import { AI_PROVIDERS } from "@/shared/constants/providers";
import { UPDATER_CONFIG } from "@/shared/constants/config";

// The internal list call targets this server, never an origin taken from the request.
const serverOrigin = () => `http://127.0.0.1:${process.env.PORT || UPDATER_CONFIG.appPort}`;
// x-connection-id is the caller's account pin; it is not a credential.
const FORWARDED_HEADERS = ["authorization", "x-api-key", "x-goog-api-key", "x-9r-cli-token", "x-connection-id"];

// Forward credentials and pin as sent so the internal route applies the same key and account scope.
function forwardedHeaders(request) {
  const headers = new Headers();
  for (const name of FORWARDED_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

// Provider → internal voices API. Edge/local-device share the generic endpoint.
const PROVIDER_API = {
  elevenlabs: (origin) => `${origin}/api/media-providers/tts/elevenlabs/voices`,
  deepgram: (origin) => `${origin}/api/media-providers/tts/deepgram/voices`,
  inworld: (origin) => `${origin}/api/media-providers/tts/inworld/voices`,
  minimax: (origin) => `${origin}/api/media-providers/tts/minimax/voices`,
  "minimax-cn": (origin) => `${origin}/api/media-providers/tts/minimax/voices?provider=minimax-cn`,
  "edge-tts": (origin) => `${origin}/api/media-providers/tts/voices?provider=edge-tts`,
  "local-device": (origin) => `${origin}/api/media-providers/tts/voices?provider=local-device`,
};

const MINIMAX_PROVIDERS = new Set(["minimax", "minimax-cn"]);
const errorBody = (message) => ({ error: { message, type: "server_error" } });

class PublicVoiceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Active connections the accepted principal may read, from that principal only.
 * The CLI and keyless local callers read every account; a stored key reads its
 * provider-account relation (all when it has none), and a header admin key reads
 * every account. Credential precedence is never evaluated again here.
 */
async function admittedConnections(provider, request, apiKey, auth) {
  const connections = await getProviderConnections({ provider, isActive: true });
  if (auth.operator || !auth.stored || !auth.apiKeyId) return connections;
  const record = await getApiKeyById(auth.apiKeyId);
  if (record?.isAdmin === true && apiKey !== new URL(request.url).searchParams.get("key")) return connections;
  const allowed = await getApiKeyProviderConnectionIds(auth.apiKeyId);
  return allowed.length ? connections.filter((connection) => allowed.includes(connection.id)) : connections;
}

/**
 * Public MiniMax list (#2814). Own-only authority: the gateway admits the caller
 * here (no dashboard management call). Every stored key, admin included, sees
 * system voices plus only its own recorded voices; the CLI sees recorded voices
 * of current owners; vendor-console voices without an owner record are never
 * listed (that is dashboard catalogue authority). Unsuccessful auth fails before
 * any account or upstream work. The selected connection comes from the same
 * accepted principal's account scope; an `x-connection-id` pin must be readable
 * and never falls back. The billing epoch admitted with the key is the epoch
 * every fence compares against.
 */
async function listMinimaxVoices(request, provider, lang) {
  const settings = await getSettings();
  const required = settings.requireApiKey === true || !isLocalRequest(request);
  const { apiKey, auth } = await resolveClientApiKey(request, { required });
  if (!auth.ok) throw new PublicVoiceError(401, auth.reason === "missing" ? "Missing API key" : "Invalid API key");
  const owner = await resolveResourceOwner(request, auth);
  if (!owner.authorized) throw new PublicVoiceError(401, "Invalid API key");

  const pinnedConnectionId = request.headers.get("x-connection-id") || null;
  const connections = await admittedConnections(provider, request, apiKey, auth);
  const connection = pinnedConnectionId
    ? connections.find((entry) => entry.id === pinnedConnectionId)
    : connections[0];
  if (!connection?.apiKey) throw new PublicVoiceError(400, `No ${provider} connection found`);
  const credentials = await projectProviderCredentials(connection);
  return loadMinimaxVoiceCatalog({
    provider,
    credentials,
    connectionId: credentials.connectionId,
    owner,
    billingEpoch: auth.billingEpoch,
    signal: request.signal,
    lang,
  });
}

async function OPTIONSHandler() {
  return new Response(null, {
    headers: { ...corsHeaders(["GET", "OPTIONS"]), },
  });
}

// GET /v1/audio/voices?provider={p}[&lang=xx]
// Returns OpenAI-style list with each voice's full model id ready for /v1/audio/speech
// MiniMax reads the catalog directly under the caller's own admission (see
// listMinimaxVoices). Other account-backed providers use the internal list call,
// which carries the caller's credentials, x-connection-id pin and cancellation.
async function GETHandler(request) {
  try {
    const { searchParams } = new URL(request.url);
    const provider = searchParams.get("provider");
    const lang = searchParams.get("lang");

    if (!provider || !PROVIDER_API[provider]) {
      return Response.json(
        { error: { message: `provider must be one of: ${Object.keys(PROVIDER_API).join(", ")}`, type: "invalid_request_error" } },
        { status: 400, headers: { ...corsHeaders(["GET", "OPTIONS"]) } },
      );
    }

    let data;
    if (provider === "edge-tts" || provider === "local-device") {
      data = await listTtsVoices(provider, lang);
    } else if (MINIMAX_PROVIDERS.has(provider)) {
      try {
        data = await listMinimaxVoices(request, provider, lang);
      } catch (err) {
        const known = err instanceof PublicVoiceError || isMinimaxVoicePolicyError(err) || isMinimaxVoiceCatalogError(err);
        const status = known ? err.status : request.signal?.aborted ? 499 : 502;
        const message = known ? err.message : request.signal?.aborted ? "Request aborted" : "Failed to fetch MiniMax voices";
        return Response.json(errorBody(message), { status, headers: { ...corsHeaders(["GET", "OPTIONS"]) } });
      }
    } else {
      const baseUrl = PROVIDER_API[provider](serverOrigin());
      const url = new URL(baseUrl);
      if (lang) url.searchParams.set("lang", lang);
      if (searchParams.get("key")) url.searchParams.set("key", searchParams.get("key"));
      const res = await fetch(url, { cache: "no-store", headers: forwardedHeaders(request), signal: request.signal });
      data = await res.json();
      if (!res.ok || data.error) {
        return Response.json(
          { error: { message: data.error || `Upstream ${res.status}`, type: "server_error" } },
          { status: res.status, headers: { ...corsHeaders(["GET", "OPTIONS"]) } },
        );
      }

    }

    // Internal API shape: { voices } when lang filter, else { byLang, languages }
    const rawVoices = lang
      ? (data.voices || [])
      : Object.values(data.byLang || {}).flatMap((l) => l.voices || []);

    // Use provider alias for /v1/audio/speech model param (matches skill convention e.g. el/, dg/, edge-tts/)
    const alias = AI_PROVIDERS[provider]?.alias || provider;
    const data_out = rawVoices.map((v) => ({
      id: v.id,
      name: v.name,
      lang: v.lang || "",
      gender: v.gender || "",
      model: `${alias}/${v.id}`,
    }));

    return Response.json({ object: "list", data: data_out }, {
      headers: { ...corsHeaders(["GET", "OPTIONS"]) },
    });
  } catch (err) {
    return Response.json(
      { error: { message: err.message || "Failed", type: "server_error" } },
      { status: 502, headers: { ...corsHeaders(["GET", "OPTIONS"]) } },
    );
  }
}
export const OPTIONS = withRequestCorrelation(OPTIONSHandler);
export const GET = withHttpRequestCorrelation(GETHandler);
