import { canAccessManagementApi, hasValidCliToken, isOperatorRequest, originPresentAndSame } from "@/dashboardGuard";
import { requireSameOrigin } from "@/lib/auth/requireSameOrigin.js";
import { canModifySecurityCriticalSettings } from "@/lib/settings/settingsPatchAuth";
import { GUID, parseEntraConfig } from "@/lib/entra/config.js";
import { getEntraSettings } from "@/lib/entra/settings.js";
import { EntraPolicyError } from "@/lib/entra/policyProjection.js";
import { reprovisionEntraPrincipal } from "@/lib/db/repos/entraPrincipalsRepo.js";
import { readBoundedRequest } from "@/sse/utils/readBoundedRequest.js";
import { isRecord, isString } from "@/shared/utils/typeChecks.js";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 4096;
const CODE = /^ENTRA_[A-Z_]{1,64}$/;
const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const isGuid = (value) => isString(value) && value.length === 36 && GUID.test(value);

/**
 * Same gates as `/api/auth/entra-settings`: same Origin (present, since this
 * is a write), management access, an operator principal, and an explicit
 * dashboard session JWT or CLI token. `requireLogin: false` grants nothing.
 */
async function authorize(request) {
  const denied = await requireSameOrigin(request, { allowCliToken: hasValidCliToken, isSameOrigin: originPresentAndSame });
  const missing = !request.headers.get("origin") && !(await hasValidCliToken(request));
  if (denied || missing) return reply({ error: "Cross-origin request denied" }, 403);
  if (!(await canAccessManagementApi(request)) || !(await isOperatorRequest(request)) ||
    !(await canModifySecurityCriticalSettings(request))) {
    return reply({ error: "Unauthorized" }, 401);
  }
  return null;
}

/**
 * Re-provision one Entra principal's per-person key in place (#1113) from the
 * template its last signed groups select under the current, valid, enabled
 * configuration. Body: exactly `{ tid, oid }` (GUIDs). The key's id, sentinel,
 * active flag, usage and history are untouched, and expiry only moves earlier.
 * A missing binding or deleted per-person key is refused, never recreated.
 * The response carries only `apiKeyId`; refusals carry a fixed `ENTRA_*` code.
 */
export async function POST(request) {
  try {
    const denied = await authorize(request);
    if (denied) return denied;
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
      return reply({ error: "Content-Type must be application/json" }, 415);
    }
    const bounded = await readBoundedRequest(request, MAX_BODY_BYTES);
    if (!bounded) return reply({ error: "Request body is too large" }, 413);
    let body;
    try {
      body = await bounded.json();
    } catch {
      return reply({ error: "Request body must be valid JSON" }, 400);
    }
    if (!isRecord(body) || Object.keys(body).length !== 2 || !isGuid(body.tid) || !isGuid(body.oid)) {
      return reply({ error: "Body must be exactly { tid, oid } with GUID values", fields: ["tid", "oid"] }, 400);
    }
    // A settings read failure is a 503 below, not a configuration refusal.
    const entra = parseEntraConfig(await getEntraSettings());
    if (entra.state !== "enabled") {
      return reply({ error: "Entra inference must be enabled with a valid configuration", code: "ENTRA_CONFIG_UNAVAILABLE" }, 409);
    }
    const { apiKeyId } = await reprovisionEntraPrincipal({ tid: body.tid, oid: body.oid }, { config: entra.config, now: Date.now() });
    return reply({ apiKeyId });
  } catch (error) {
    if (error instanceof EntraPolicyError && error.status !== 503) {
      return reply({ error: "Re-provision refused", code: CODE.test(error.code) ? error.code : "ENTRA_REPROVISION_DENIED" }, 409);
    }
    return reply({ error: "Entra re-provision unavailable" }, 503);
  }
}
