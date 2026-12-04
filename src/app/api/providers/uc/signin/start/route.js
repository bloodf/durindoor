import { failureResponse, guardDashboardRequest, json, readJsonBody, ucSignInController } from "../../ucSignIn.js";

export const dynamic = "force-dynamic";

/**
 * POST /api/providers/uc/signin/start — { email, consent: true }
 * Answers { flowId, state, expiresAt, attemptsLeft }. The pending sign-in
 * state never leaves the controller; the caller holds only the flow id.
 */
export async function POST(request) {
  const denied = await guardDashboardRequest(request);
  if (denied) return denied;
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const result = await ucSignInController().start(body.body, { signal: request.signal });
  if (!result.ok) return failureResponse(result);
  return json({ flowId: result.flowId, state: result.state, expiresAt: result.expiresAt, attemptsLeft: result.attemptsLeft });
}
