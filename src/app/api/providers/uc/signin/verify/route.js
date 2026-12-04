import { failureResponse, guardDashboardRequest, json, readJsonBody, saveFailedResponse, saveUcConnection, ucSignInController } from "../../ucSignIn.js";

export const dynamic = "force-dynamic";

/**
 * POST /api/providers/uc/signin/verify — { flowId, code }
 * On success the `uc` connection of that account is created or updated with
 * the harvested metadata, and the answer is the connection id only.
 */
export async function POST(request) {
  const denied = await guardDashboardRequest(request);
  if (denied) return denied;
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const result = await ucSignInController().verify(body.body, { signal: request.signal });
  if (!result.ok) return failureResponse(result);
  const saved = await saveUcConnection(result.providerSpecificData);
  if (!saved.ok) return saved.kind === "save_failed" ? saveFailedResponse() : failureResponse(saved);
  return json({ connectionId: saved.connectionId });
}
