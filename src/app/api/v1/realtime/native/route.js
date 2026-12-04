import { corsHeaders } from "@/lib/http/cors.js";
import { getSettings } from "@/lib/localDb";
import { enforceApiKeyModelPolicy } from "@/sse/services/apiKeyPolicy";
import { isNativeTerminalUsageEvent, nativeUsageAdmission, nativeUsageFromValue, recordNativeUsage } from "@/sse/services/nativeUsage.js";
import { getProviderCredentialsWithQuotaPreflight, resolveClientApiKey } from "@/sse/services/auth";
import { getModelInfo } from "@/sse/services/model";
import { getModelQuotaFamily, getModelUpstreamId, PROVIDER_ID_TO_ALIAS } from "open-sse/config/providerModels";
import REGISTRY from "open-sse/providers/registry/index.js";
import { verifyControlProof, verifyRealtimeOperatorProof } from "../../../../../mitm/controlProof.js";
import handoff from "open-sse/handlers/nativeRealtimeHandoff.cjs";
import { NATIVE_WEBSOCKETS } from "@/sse/handlers/nativeProviderConfig.js";
import { resolveWebSocketProxyRoute } from "open-sse/utils/proxyFetch.js";
import { isString } from "@/shared/utils/typeChecks.js";
import { isLocalRequest } from "@/dashboardGuard";
import { resolveResourceOwner } from "@/sse/services/resourceOwnership.js";
import { authorizeMinimaxVoices, collectMinimaxVoiceIds } from "@/sse/services/minimaxVoicePolicy.js";

const PATHNAME = "/api/v1/realtime/native";
const LOCAL_PATHS = { realtime: "/v1/realtime", realtimeTranslation: "/v1/realtime/translations", realtimeTranscription: "/v1/realtime", live: "/v1/live/sessions" };

function response(status, body = null) {
  return new Response(body, { status, headers: { "Cache-Control": "no-store" } });
}
function controlRequestVerified(request) {
  const port = request.headers.get("x-9r-owner-port");
  return /^\d{1,5}$/.test(port || "") && verifyControlProof({ method: "POST", pathname: PATHNAME, remotePort: Number(port), proof: request.headers.get("x-9r-owner-proof") });
}
const MINIMAX_PROVIDERS = new Set(["minimax", "minimax-cn"]);

/**
 * Canonical owner for MiniMax native WebSocket voice references (#2814).
 *
 * A verified realtime operator proof is the only path to operator authority
 * (`ownerId: "operator"`, `allowAllOwners: true`). Otherwise the owner is the
 * admitted API-key principal, exactly as `resolveResourceOwner` derives it for
 * Files/Batches and the native HTTP proxy. A stored key without an id never
 * becomes the operator or `local`; it has no owner and fails closed.
 */
async function minimaxVoiceOwner(authRequest, auth, operator) {
  if (operator) return Object.freeze({ authorized: true, ownerId: "operator", allowAllOwners: true });
  if (!auth?.ok || auth.operator || (auth.stored && !auth.apiKeyId)) return null;
  const owner = await resolveResourceOwner(authRequest, auth);
  return owner?.authorized === true && isString(owner.ownerId) && owner.ownerId
    ? Object.freeze({ authorized: true, ownerId: owner.ownerId, allowAllOwners: owner.allowAllOwners === true })
    : null;
}

function clientRequest(request) {
  const key = request.headers.get("x-9r-realtime-client-key");
  return new Request("http://127.0.0.1/v1/realtime", { headers: key ? { Authorization: `Bearer ${key}` } : undefined });
}

export async function POST(request) {
  if (!controlRequestVerified(request)) return response(404, "Not Found");
  let body;
  try { body = await request.json(); } catch { return response(400, "Bad Request"); }
  const modelString = isString(body?.model) ? body.model : "";
  if (!modelString) return response(400, "Bad Request");

  const authRequest = clientRequest(request);
  const settings = await getSettings();
  const operator = verifyRealtimeOperatorProof({ proof: request.headers.get("x-9r-realtime-operator-proof"), model: modelString, path: body.path, expiresAt: body.operatorExpiresAt });
  const { apiKey, auth } = await resolveClientApiKey(authRequest, { required: settings.requireApiKey === true || !isLocalRequest(request) });
  if (!auth.ok && !operator) return response(401, "Unauthorized");
  // Bind every turn and close callback to admission, never the current generation.
  const billingEpoch = auth.billingEpoch;
  const { provider, model } = await getModelInfo(modelString);
  if (!provider || !model) return response(400, "Bad Request");
  const canonicalIdentity = `${provider}/${model}`;
  const entry = REGISTRY.find((candidate) => candidate.id === provider || candidate.alias === provider);
  if (isString(body.authorizeModel) && body.authorizeModel) {
    const requested = body.authorizeModel.includes("/") ? body.authorizeModel : `${provider}/${body.authorizeModel}`;
    const resolved = await getModelInfo(requested);
    if (resolved.provider !== provider || !resolved.model) return response(403, "Forbidden");
    const denied = operator ? null : await enforceApiKeyModelPolicy(authRequest, `${provider}/${resolved.model}`, apiKey, { limits: false });
    return denied ? response(denied.status, "Forbidden") : response(204);
  }
  const policyFailure = operator ? null : await enforceApiKeyModelPolicy(authRequest, canonicalIdentity, apiKey);
  if (policyFailure) return response(policyFailure.status, "Forbidden");
  if (!operator) {
    const dailyError = await nativeUsageAdmission(apiKey);
    if (dailyError) return dailyError;
  }
  const catalogModel = entry?.models?.find((candidate) => candidate.id === model || candidate.aliases?.includes(model));
  const kind = catalogModel?.kind || catalogModel?.type;
  let protocol = entry?.realtimeConfig?.protocols?.[kind] || (kind === "realtime" ? { ...entry?.realtimeConfig, modelInQuery: true } : null);
  const nativePrefix = `/v1/native/${provider}`;
  const nativeProtocol = isString(body.path) && body.path.startsWith(`${nativePrefix}/`) ?
    NATIVE_WEBSOCKETS[provider]?.[body.path.slice(nativePrefix.length)] : null;
  if (nativeProtocol) {
    if (nativeProtocol.kind !== kind) return response(400, "Bad Request");
    protocol = nativeProtocol;
  } else {
    if (!protocol?.wsUrl) return body.path === "/v1/realtime" && (!kind || kind === "llm") ? response(204) : response(400, "Bad Request");
    if (body.path !== LOCAL_PATHS[kind]) return response(400, "Bad Request");
  }
  // MiniMax native sockets name account-private voices; admit the owner now,
  // before any credential is selected, so an unowned principal never connects.
  const minimaxVoices = Boolean(nativeProtocol) && MINIMAX_PROVIDERS.has(provider);
  const voiceOwner = minimaxVoices ? await minimaxVoiceOwner(authRequest, auth, operator) : null;
  if (minimaxVoices && !voiceOwner) return response(403, "Forbidden");
  const connectionId = isString(body.connectionId) && body.connectionId ? body.connectionId : null;
  if (body.connectionId != null && (!isString(body.connectionId) || !body.connectionId)) return response(400, "Bad Request");

  const providerAlias = PROVIDER_ID_TO_ALIAS[provider] || provider;
  const credentials = await getProviderCredentialsWithQuotaPreflight(provider, null, model, {
    apiKeyId: auth.apiKeyId,
    modelCandidates: [model, getModelUpstreamId(providerAlias, model)],
    quotaFamily: getModelQuotaFamily(providerAlias, model),
    preferredConnectionId: connectionId,
    strictConnectionId: connectionId
  });
  if (credentials?.allRateLimited || credentials?.providerDisabled) return response(503, "Provider unavailable");
  if (connectionId && credentials?.connectionId !== connectionId) return response(403, "Forbidden");
  if (!credentials?.connectionId) return response(503, "Provider unavailable");
  const secret = credentials?.apiKey || credentials?.accessToken;
  if (!secret) return response(503, "Provider unavailable");
  const endpoint = new URL(protocol.wsUrl);
  const upstreamModel = getModelUpstreamId(providerAlias, model);
  if (protocol.queryAuth) endpoint.searchParams.set(protocol.queryAuth, secret);
  if (protocol.modelInQuery === true && !protocol.omitModelIds?.includes(upstreamModel)) endpoint.searchParams.set("model", upstreamModel);
  for (const [name, value] of body.query || []) {
    if (protocol.queryParameters?.includes(name)) endpoint.searchParams.append(name, value);
  }
  let proxy;
  try { proxy = resolveWebSocketProxyRoute(endpoint.toString(), credentials.providerSpecificData); }
  catch { return response(503, "Configured egress does not support native WebSocket transport"); }
  const usageSessionId = crypto.randomUUID();
  const accounting = {
    apiKey, billingEpoch, provider, model, connectionId: credentials.connectionId, endpoint: body.path,
    modality: kind, nativeUnits: {}, cost: null, costStatus: "unknown", costSource: "provider-cost-unavailable",
  };
  const committedResponses = new Set();
  let geminiTurn = 1;
  let geminiObservedUsage = null;
  let geminiSettling = Promise.resolve(true);
  // Gemini reports cumulative turn usage. Commit only at completion or close,
  // preserving all components and invalid values for strict ledger validation.
  const settleGeminiUsage = () => geminiSettling = geminiSettling.then(async () => {
    let allowed = true;
    if (geminiObservedUsage) {
      allowed = await recordNativeUsage({ ...accounting, tokens: geminiObservedUsage,
        usageEventId: `${provider}:${credentials.connectionId}:${usageSessionId}:turn:${geminiTurn}` });
      geminiObservedUsage = null;
      geminiTurn++;
    }
    return allowed;
  });
  const handoffId = handoff.createNativeRealtimeHandoff({
    wsUrl: endpoint.toString(), authorization: protocol.queryAuth ? null : `${entry.realtimeConfig?.authScheme || "Bearer"} ${secret}`,
    queryAuthParameter: protocol.queryAuth || null, sessionType: protocol.sessionType || null,
    transcriptionModel: protocol.sessionType === "transcription" ? upstreamModel : null, binaryAudio: protocol.binaryAudio === true,
    geminiLive: protocol.geminiLive === true, pinnedModel: protocol.geminiLive === true ? upstreamModel : null, proxy,
    onProviderEvent: async (event) => {
      if (protocol.geminiLive) {
        const observed = nativeUsageFromValue(event);
        if (observed) geminiObservedUsage = observed;
        return event?.serverContent?.turnComplete ? settleGeminiUsage() : true;
      }
      if (!isNativeTerminalUsageEvent(event) || !nativeUsageFromValue(event)) return true;
      // Transport/session events are not billable responses. Never use session IDs.
      const responseId = event?.response?.id || event?.response_id ||
        (event?.type === "conversation.item.input_audio_transcription.completed" ? event.item_id : null);
      if (!responseId) throw new TypeError("Native realtime usage requires a billable response ID");
      const usageEventId = `${provider}:${credentials.connectionId}:${responseId}:terminal`;
      if (committedResponses.has(usageEventId)) return true;
      const allowed = await recordNativeUsage({ ...accounting, value: event, usageEventId });
      committedResponses.add(usageEventId);
      return allowed;
    },
    onProviderClose: protocol.geminiLive ? settleGeminiUsage : null,
    ...(minimaxVoices ? minimaxFrameAuthorization({ provider, credentials, owner: voiceOwner, billingEpoch }) : null)
  });
  return Response.json({ handoffId }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * App-side voice authorization for one MiniMax native WebSocket (#2814).
 *
 * The returned callback closes over the SAME admitted canonical owner, the
 * selected provider and credentials (whose `connectionId` is passed explicitly
 * as the policy account), and the immutable primitive `billingEpoch` captured at
 * admission (never the mutable auth object). The relay calls it with the raw
 * outgoing text of every client frame, after model authorization and right
 * before the provider send, and passes its own live cancellation signal; this
 * HTTP control request (and its `Request.signal`) has completed by then.
 * Every frame is epoch-fenced even when it names no `voice_id`, so a retired
 * session can never continue billing. Recorded voices must belong to the owner
 * (or the operator) on this account and epoch; other references must be listed
 * as system voices by the account's catalog, read with the selected secret and
 * egress. Any failure rejects and the relay closes without forwarding.
 *
 * `requireClientFrameAuthorization` tells the relay to fail closed if the
 * callback is ever missing.
 */
function minimaxFrameAuthorization({ provider, credentials, owner, billingEpoch }) {
  const connectionId = credentials.connectionId;
  return {
    requireClientFrameAuthorization: true,
    authorizeClientFrame: async (rawText, { signal } = {}) => {
      if (!isString(rawText)) throw Object.assign(new TypeError("Invalid native voice reference"), { status: 400 });
      const voiceIds = collectMinimaxVoiceIds(rawText);
      await authorizeMinimaxVoices({ provider, connectionId, owner, billingEpoch, credentials, signal, voiceIds });
    }
  };
}

export function OPTIONS() {
  return new Response(null, { headers: corsHeaders(["POST", "OPTIONS"]) });
}
