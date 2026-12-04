import { disabledResponse, failureResponse, guardDashboardRequest, isUcSignInEnabled, json, readJsonBody, ucFailure, ucSignInController } from "../../ucSignIn.js";

export const dynamic = "force-dynamic";

/**
 * POST /api/providers/uc/signin/cancel — { flowId }
 * Ends a pending sign-in. The opt-in is checked here because cancelling must
 * answer `disabled` before it touches any flow state.
 */
export async function POST(request) {
  const denied = await guardDashboardRequest(request);
  if (denied) return denied;
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  if (!isUcSignInEnabled()) return disabledResponse();
  const flowId = body.body.flowId;
  if (!ucSignInController().cancel(flowId)) return failureResponse(ucFailure("unknown_flow"));
  return json({ cancelled: true });
}
