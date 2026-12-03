// /v1/fal/jobs/{id}: a fal HTTP-WebSocket session opened by /v1/fal/run
// (`X-Fal-Session-Id`). POST { input } sends one follow-up invocation through
// the session's own `send` (validated there; 409 while an invocation is
// pending, 410 after close); its reply arrives on the run route's event
// stream. DELETE closes the session. Only the owner that opened a session
// (resolveResourceOwner, as for Files/Batches) can reach it, plus the operator;
// any other caller gets 404, and only the owner sees 410 after close.
import { corsHeaders } from "@/lib/http/cors.js";
import { getFalSession } from "@/lib/fal/sessions.js";
import { admit } from "@/sse/services/admission.js";
import { resolveResourceOwner } from "@/sse/services/resourceOwnership.js";
import { enforceApiKeyModelPolicy } from "@/sse/services/apiKeyPolicy.js";
import { readBoundedRequest } from "@/sse/utils/readBoundedRequest.js";
import { withHttpRequestCorrelation, withRequestCorrelation } from "@/sse/utils/requestCorrelation.js";
import { isRecord } from "@/shared/utils/typeChecks.js";
import { HTTP_STATUS } from "open-sse/config/runtimeConfig.js";
import { FAL_HTTP_WEBSOCKET_LIMITS, FAL_HTTP_WEBSOCKET_PROVIDER_ID } from "open-sse/services/providerParity/native-fal-http-websocket/index.js";
import { FalRealtimeError } from "open-sse/services/providerParity/native-fal-realtime/schema.js";
import { errorResponse } from "open-sse/utils/error.js";

export const runtime = "nodejs";

/** The input cap plus envelope room. */
const MAX_REQUEST_BYTES = FAL_HTTP_WEBSOCKET_LIMITS.maxInputBytes + 64 * 1024;

async function session(request, params) {
  const { apiKey, auth, error } = await admit(request, { kind: "fal" });
  if (error) return { error };
  const ownership = await resolveResourceOwner(request, auth);
  if (!ownership.authorized) return { error: errorResponse(HTTP_STATUS.UNAUTHORIZED, "Invalid API key") };
  const { id } = await params;
  const found = getFalSession(id, ownership);
  if (!found) return { error: errorResponse(HTTP_STATUS.NOT_FOUND, "Fal session not found") };
  if (found.ended || found.connection.closed) return { error: errorResponse(HTTP_STATUS.GONE, "Fal WebSocket session has ended or expired") };
  return { apiKey, connection: found.connection };
}

async function POSTHandler(request, { params }) {
  const { error, apiKey, connection } = await session(request, params);
  if (error) return error;
  const bounded = await readBoundedRequest(request, MAX_REQUEST_BYTES);
  if (!bounded) return errorResponse(HTTP_STATUS.PAYLOAD_TOO_LARGE, "Fal HTTP WebSocket input is too large");
  let body;
  try {
    body = await bounded.json();
  } catch {
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid JSON body");
  }
  if (!isRecord(body)) return errorResponse(HTTP_STATUS.BAD_REQUEST, "fal job body must be a JSON object");
  const policyError = await enforceApiKeyModelPolicy(request, `${FAL_HTTP_WEBSOCKET_PROVIDER_ID}/${connection.endpoint}`, apiKey);
  if (policyError) return policyError;
  try {
    connection.send(body.input);
  } catch (sendError) {
    if (sendError instanceof FalRealtimeError && Number.isInteger(sendError.status)) return errorResponse(sendError.status, sendError.message);
    return errorResponse(HTTP_STATUS.BAD_GATEWAY, "Fal WebSocket send failed");
  }
  return Response.json({ accepted: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
}

async function DELETEHandler(request, { params }) {
  const { error, connection } = await session(request, params);
  if (error) return error;
  connection.close();
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

async function OPTIONSHandler() {
  return new Response(null, { headers: { ...corsHeaders(["POST", "DELETE", "OPTIONS"]) } });
}

export const POST = withHttpRequestCorrelation(POSTHandler);
export const DELETE = withHttpRequestCorrelation(DELETEHandler);
export const OPTIONS = withRequestCorrelation(OPTIONSHandler);
