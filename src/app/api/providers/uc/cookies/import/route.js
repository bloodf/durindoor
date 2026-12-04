import {
  failureResponse,
  guardDashboardRequest,
  json,
  markUcConnectionReauth,
  readJsonBody,
  runUcCookieImport,
  saveFailedResponse,
  saveUcConnection,
} from "../../ucSignIn.js";

export const dynamic = "force-dynamic";

/**
 * POST /api/providers/uc/cookies/import — { consent: true, fields }
 * Verifies a session the operator signed in to themselves with one mint, then
 * saves the canonical metadata on that account's connection.
 */
export async function POST(request) {
  const denied = await guardDashboardRequest(request);
  if (denied) return denied;
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const result = await runUcCookieImport({ consent: body.body.consent, fields: body.body.fields }, { signal: request.signal });
  if (!result.ok) {
    // The pasted credential named an account whose session is dead: mark the
    // stored connection of that account as needing a new sign-in.
    if (result.kind === "reauth") await markUcConnectionReauth(body.body.fields);
    return failureResponse(result);
  }
  const saved = await saveUcConnection(result.providerSpecificData);
  if (!saved.ok) return saved.kind === "save_failed" ? saveFailedResponse() : failureResponse(saved);
  return json({ connectionId: saved.connectionId });
}
