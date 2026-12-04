// POST /v1/fal/realtime: one native fal realtime session
// (wss://fal.run/{endpoint_id}{x-fal-realtime path}, MessagePack frames)
// answered as text/event-stream. The registration change of
// open-sse/services/providerParity/native-fal-realtime: the client key
// authenticates as on the other /v1 routes, the selected fal-ai connection's
// key stays server-side (upgrade header only), its proxy is resolved for
// https://fal.run (a relay is refused with 409), the endpoint id, realtime
// path, input schema and first input are validated before any socket opens,
// and the session is closed by the request's abort signal. Follow-up inputs go
// through /v1/fal/jobs/{id} with the `x-fal-session-id` this route returns;
// they are validated by the session's own `send`.
//
// Body: { transport?: "realtime", endpoint_id, openapi?, input }
// `openapi` is the endpoint's OpenAPI document; its `x-fal-realtime` path and
// input_schema select and validate the session. Without one, only the
// documented endpoint (fal-ai/fast-lcm-diffusion, bundled schema) is served.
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
import { isRecord } from "@/shared/utils/typeChecks.js";
import { HTTP_STATUS } from "open-sse/config/runtimeConfig.js";
import { resolveCredentialProxyOptions } from "open-sse/services/oauthCredentialManager.js";
import {
  FAL_REALTIME_LIMITS,
  FAL_REALTIME_PROVIDER_ID,
  FAL_REALTIME_PROXY_ORIGIN,
  FAL_REALTIME_TRANSPORT,
  FalRealtimeError,
  compileFalRealtimeInput,
} from "open-sse/services/providerParity/native-fal-realtime/index.js";
import { canonicalFalEndpoint, connectFalRealtimeCanonical } from "open-sse/services/providerParity/native-fal-http-websocket/index.js";
import { errorResponse } from "open-sse/utils/error.js";
import { resolveProxyForRequest } from "open-sse/utils/proxyFetch.js";

export const runtime = "nodejs";

const PATHNAME = "/v1/fal/realtime";
const CONFLICT = 409;
/** The input cap plus room for the endpoint's OpenAPI document. */
export const FAL_REALTIME_MAX_REQUEST_BYTES = FAL_REALTIME_LIMITS.maxInputBytes + 8 * 1024 * 1024;

/** A fixed-message error answer for a module error; anything else is 502. */
function falError(error) {
  if (error instanceof FalRealtimeError && Number.isInteger(error.status)) return errorResponse(error.status, error.message);
  return errorResponse(HTTP_STATUS.BAD_GATEWAY, "Fal WebSocket connection failed");
}

/** HTTP(S) proxy for https://fal.run, or a 409 answer. */
function falProxy(credentials) {
  let route;
  try {
    route = resolveProxyForRequest(FAL_REALTIME_PROXY_ORIGIN, resolveCredentialProxyOptions(credentials));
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

  const bounded = await readBoundedRequest(request, FAL_REALTIME_MAX_REQUEST_BYTES);
  if (!bounded) return errorResponse(HTTP_STATUS.PAYLOAD_TOO_LARGE, `fal realtime request body exceeds ${FAL_REALTIME_MAX_REQUEST_BYTES} bytes`);
  let body;
  try {
    body = await bounded.json();
  } catch {
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid JSON body");
  }
  if (!isRecord(body)) return errorResponse(HTTP_STATUS.BAD_REQUEST, "fal realtime body must be a JSON object");
  const transport = body.transport ?? FAL_REALTIME_TRANSPORT;
  if (transport !== FAL_REALTIME_TRANSPORT) return errorResponse(HTTP_STATUS.BAD_REQUEST, "Unsupported fal transport");
  if (body.openapi !== undefined && !isRecord(body.openapi)) return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid fal endpoint OpenAPI document");
  if (!isRecord(body.input)) return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid fal input: a realtime message must be an object");

  // Endpoint id, realtime path, schema and first input are checked before any key use or socket.
  // Legacy aliases (`flux-2-pro`, `flux/dev`) resolve to the same canonical id as /v1/fal/run.
  let endpoint;
  let definition;
  try {
    endpoint = canonicalFalEndpoint(body.endpoint_id);
    definition = { endpoint_id: endpoint, openapi: body.openapi ?? {} };
    compileFalRealtimeInput(definition)(body.input);
  } catch (error) {
    return falError(error);
  }
  log.request("POST", `${PATHNAME} | ${FAL_REALTIME_PROVIDER_ID}/${endpoint}`);

  const policyError = await enforceApiKeyModelPolicy(request, `${FAL_REALTIME_PROVIDER_ID}/${endpoint}`, apiKey);
  if (policyError) return policyError;
  if (!falSessionCapacity()) return errorResponse(HTTP_STATUS.RATE_LIMITED, "Too many open fal sessions");

  const pinned = request.headers.get("x-connection-id") || null;
  const credentials = await getProviderCredentialsWithQuotaPreflight(FAL_REALTIME_PROVIDER_ID, null, endpoint, {
    apiKeyId: auth.apiKeyId,
    preferredConnectionId: pinned,
    strictConnectionId: pinned,
  });
  if (credentials?.providerDisabled) return errorResponse(HTTP_STATUS.FORBIDDEN, `Provider '${FAL_REALTIME_PROVIDER_ID}' is disabled. Enable it in Settings > Providers.`);
  if (credentials?.allRateLimited) return errorResponse(HTTP_STATUS.SERVICE_UNAVAILABLE, "fal-ai accounts are unavailable");
  if (!credentials?.connectionId) return errorResponse(HTTP_STATUS.BAD_REQUEST, `No credentials for provider: ${FAL_REALTIME_PROVIDER_ID}`);
  const proxy = falProxy(credentials);
  if (proxy.error) return proxy.error;

  // One dispatched realtime session; SUBMISSION_UNKNOWN is uncertain and billable, never retried.
  const accounting = createFalSessionAccounting({
    recordDispatched: (usage) => recordAcceptedJobUsage(apiKey, { ...usage, meta: { ...usage.meta, transport: FAL_REALTIME_TRANSPORT } }),
    usage: {
      provider: FAL_REALTIME_PROVIDER_ID,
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
    connection = await connectFalRealtimeCanonical({
      definition,
      credentials: { apiKey: credentials.apiKey, accessToken: credentials.accessToken },
      signal: request.signal,
      proxyUrl: proxy.proxyUrl,
      onClose: () => {
        if (sessionId) removeFalSession(sessionId);
      },
    });
  } catch (error) {
    return falError(error);
  }
  // The job route reads `endpoint` for its model policy check.
  const session = {
    endpoint,
    path: connection.path,
    send: (input) => connection.send(input),
    close: () => connection.close(),
    get closed() { return connection.closed; },
  };
  sessionId = registerFalSession({ connection: session, ownerId: ownership.ownerId });
  if (!sessionId) {
    connection.close();
    return errorResponse(HTTP_STATUS.RATE_LIMITED, "Too many open fal sessions");
  }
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
