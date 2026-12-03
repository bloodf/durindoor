// POST /v1/fal/run: one fal.ai HTTP-over-WebSocket session
// (wss://ws.fal.run/{endpoint_id}) answered as text/event-stream. The
// registration change of open-sse/services/providerParity/native-fal-http-websocket:
// the client key authenticates as on the other /v1 routes, the selected fal-ai
// connection's key stays server-side (upgrade header only), its proxy is
// resolved for https://ws.fal.run (a relay is refused with 409), the endpoint
// id and the first input are validated before any socket opens, and the
// session is closed by the request's abort signal. Follow-up inputs go through
// /v1/fal/jobs/{id} with the `x-fal-session-id` this route returns.
//
// Body: { transport?: "http-websocket", endpoint_id, openapi, input }
// `openapi` is the endpoint's OpenAPI document; its direct HTTP input schema
// validates `input`. The socket URL is built from the canonical endpoint id
// only, never from the document.
import { corsHeaders } from "@/lib/http/cors.js";
import { createFalSessionAccounting } from "@/lib/fal/accounting.js";
import { falSessionCapacity, registerFalSession, removeFalSession } from "@/lib/fal/sessions.js";
import { admit } from "@/sse/services/admission.js";
import { resolveResourceOwner } from "@/sse/services/resourceOwnership.js";
import { enforceApiKeyModelPolicy, recordAcceptedJobUsage } from "@/sse/services/apiKeyPolicy.js";
import { getProviderCredentialsWithQuotaPreflight } from "@/sse/services/auth.js";
import { readBoundedRequest } from "@/sse/utils/readBoundedRequest.js";
import { getRequestId, withHttpRequestCorrelation, withRequestCorrelation } from "@/sse/utils/requestCorrelation.js";
import * as log from "@/sse/utils/logger.js";
import { isRecord, isString } from "@/shared/utils/typeChecks.js";
import { HTTP_STATUS, PROVIDER_BODY_TIMEOUT_MS } from "open-sse/config/runtimeConfig.js";
import { resolveCredentialProxyOptions } from "open-sse/services/oauthCredentialManager.js";
import {
  FAL_HTTP_WEBSOCKET_LIMITS,
  FAL_HTTP_WEBSOCKET_PROVIDER_ID,
  FAL_HTTP_WEBSOCKET_PROXY_ORIGIN,
  FAL_HTTP_WEBSOCKET_TRANSPORT,
  canonicalFalEndpoint,
  compileFalHttpWebsocketInput,
  connectFalHttpWebsocket,
} from "open-sse/services/providerParity/native-fal-http-websocket/index.js";
import { FalRealtimeError } from "open-sse/services/providerParity/native-fal-realtime/schema.js";
import { errorResponse } from "open-sse/utils/error.js";
import { resolveProxyForRequest } from "open-sse/utils/proxyFetch.js";

export const runtime = "nodejs";

const PATHNAME = "/v1/fal/run";
const CONFLICT = 409;
/** The input cap plus room for the endpoint's OpenAPI document. */
export const FAL_RUN_MAX_REQUEST_BYTES = FAL_HTTP_WEBSOCKET_LIMITS.maxInputBytes + 8 * 1024 * 1024;

/** A fixed-message error answer for a module error; anything else is 502. */
function falError(error) {
  if (error instanceof FalRealtimeError && Number.isInteger(error.status)) return errorResponse(error.status, error.message);
  return errorResponse(HTTP_STATUS.BAD_GATEWAY, "Fal WebSocket connection failed");
}

/** HTTP(S) proxy for https://ws.fal.run, or a 409/503 answer. */
function falProxy(credentials) {
  let route;
  try {
    route = resolveProxyForRequest(FAL_HTTP_WEBSOCKET_PROXY_ORIGIN, resolveCredentialProxyOptions(credentials));
  } catch {
    return { error: errorResponse(CONFLICT, "This proxy transport does not support Fal WebSockets") };
  }
  if (route.source === "relay") return { error: errorResponse(CONFLICT, "This proxy transport does not support Fal WebSockets") };
  if (route.strict && !route.proxyUrl) return { error: errorResponse(CONFLICT, "Fal WebSocket proxy required but unavailable") };
  return { proxyUrl: route.proxyUrl || null };
}

async function POSTHandler(request) {
  const { apiKey, auth, error: admissionError } = await admit(request, { kind: "fal" });
  if (admissionError) return admissionError;
  const ownership = await resolveResourceOwner(request, auth);
  if (!ownership.authorized) return errorResponse(HTTP_STATUS.UNAUTHORIZED, "Invalid API key");

  const bounded = await readBoundedRequest(request, FAL_RUN_MAX_REQUEST_BYTES);
  if (!bounded) return errorResponse(HTTP_STATUS.PAYLOAD_TOO_LARGE, `fal run request body exceeds ${FAL_RUN_MAX_REQUEST_BYTES} bytes`);
  let body;
  try {
    body = await bounded.json();
  } catch {
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid JSON body");
  }
  if (!isRecord(body)) return errorResponse(HTTP_STATUS.BAD_REQUEST, "fal run body must be a JSON object");
  const transport = body.transport ?? FAL_HTTP_WEBSOCKET_TRANSPORT;
  if (transport !== FAL_HTTP_WEBSOCKET_TRANSPORT) return errorResponse(HTTP_STATUS.BAD_REQUEST, "Unsupported fal transport");
  if (!isRecord(body.openapi)) return errorResponse(HTTP_STATUS.BAD_REQUEST, "Missing fal endpoint OpenAPI document");
  if (!isRecord(body.input)) return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid fal input: an HTTP input must be an object");

  // Endpoint id, schema and first input are checked before any key use or socket.
  let endpoint;
  let definition;
  try {
    endpoint = canonicalFalEndpoint(body.endpoint_id);
    definition = { endpoint_id: endpoint, openapi: body.openapi };
    compileFalHttpWebsocketInput(definition)(body.input);
  } catch (error) {
    return falError(error);
  }
  log.request("POST", `${PATHNAME} | ${FAL_HTTP_WEBSOCKET_PROVIDER_ID}/${endpoint}`);

  const policyError = await enforceApiKeyModelPolicy(request, `${FAL_HTTP_WEBSOCKET_PROVIDER_ID}/${endpoint}`, apiKey);
  if (policyError) return policyError;
  if (!falSessionCapacity()) return errorResponse(HTTP_STATUS.RATE_LIMITED, "Too many open fal sessions");

  const pinned = request.headers.get("x-connection-id") || null;
  const credentials = await getProviderCredentialsWithQuotaPreflight(FAL_HTTP_WEBSOCKET_PROVIDER_ID, null, endpoint, {
    apiKeyId: auth.apiKeyId,
    preferredConnectionId: pinned,
    strictConnectionId: pinned,
  });
  if (credentials?.providerDisabled) return errorResponse(HTTP_STATUS.FORBIDDEN, `Provider '${FAL_HTTP_WEBSOCKET_PROVIDER_ID}' is disabled. Enable it in Settings > Providers.`);
  if (credentials?.allRateLimited) return errorResponse(HTTP_STATUS.SERVICE_UNAVAILABLE, "fal-ai accounts are unavailable");
  if (!credentials?.connectionId) return errorResponse(HTTP_STATUS.BAD_REQUEST, `No credentials for provider: ${FAL_HTTP_WEBSOCKET_PROVIDER_ID}`);
  const proxy = falProxy(credentials);
  if (proxy.error) return proxy.error;

  const accounting = createFalSessionAccounting({
    recordDispatched: (usage) => recordAcceptedJobUsage(apiKey, usage),
    usage: {
      provider: FAL_HTTP_WEBSOCKET_PROVIDER_ID,
      model: endpoint,
      connectionId: credentials.connectionId,
      endpoint: PATHNAME,
      usageEventId: `${getRequestId(request)}:${PATHNAME}`,
      billingEpoch: auth.billingEpoch,
      apiKeyId: auth.apiKeyId ?? null,
    },
    logger: log,
  });

  let sessionId = null;
  let connection;
  try {
    connection = await connectFalHttpWebsocket({
      definition,
      credentials: { apiKey: credentials.apiKey, accessToken: credentials.accessToken },
      signal: request.signal,
      proxyUrl: proxy.proxyUrl,
      limits: { invocationTimeoutMs: PROVIDER_BODY_TIMEOUT_MS },
      onClose: (uncertain) => {
        accounting.closed(uncertain);
        if (sessionId) removeFalSession(sessionId);
      },
    });
  } catch (error) {
    return falError(error);
  }
  sessionId = registerFalSession({ connection, ownerId: ownership.ownerId });
  if (!sessionId) {
    connection.close();
    return errorResponse(HTTP_STATUS.RATE_LIMITED, "Too many open fal sessions");
  }
  // onClose may have run before registration (sessionId was still null), so
  // no exit path may leave a closed connection holding a session slot.
  if (connection.closed) removeFalSession(sessionId);
  try {
    connection.send(body.input);
  } catch (error) {
    connection.close();
    removeFalSession(sessionId);
    return falError(error);
  }
  await accounting.dispatched();

  const output = connection.output.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      accounting.observe(chunk);
      controller.enqueue(chunk);
    },
  }));
  return new Response(output, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      "X-Fal-Session-Id": sessionId,
      "x-9router-connection-id": String(credentials.connectionId),
      "Access-Control-Expose-Headers": "X-Fal-Session-Id, x-9router-connection-id",
    },
  });
}

async function OPTIONSHandler() {
  return new Response(null, { headers: { ...corsHeaders(["POST", "OPTIONS"]) } });
}

export const POST = withHttpRequestCorrelation(POSTHandler);
export const OPTIONS = withRequestCorrelation(OPTIONSHandler);
