import { canAccessManagementApi, hasValidCliToken, isOperatorRequest, originPresentAndSame } from "@/dashboardGuard";
import { requireSameOrigin } from "@/lib/auth/requireSameOrigin.js";
import { canModifySecurityCriticalSettings } from "@/lib/settings/settingsPatchAuth";
import { EntraSettingsError, getEntraSettings, updateEntraSettings } from "@/lib/entra/settings.js";
import { readBoundedRequest } from "@/sse/utils/readBoundedRequest.js";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 65536;
const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Three gates are required: management access, an operator principal, and an
 * explicit dashboard session JWT or machine-bound CLI token
 * (`canModifySecurityCriticalSettings`). An API key, admin-scoped or not, is
 * never an operator, and `requireLogin: false` grants nothing here: a
 * credential-free loopback caller passes the first two gates but not the third.
 * A foreign Origin is refused without the CLI token. Writes also require an
 * Origin to be present (browsers always send one; same-origin GETs do not).
 * The principal re-provision route applies the same three gates.
 */
async function authorize(request, { write = false } = {}) {
  const denied = await requireSameOrigin(request, { allowCliToken: hasValidCliToken, isSameOrigin: originPresentAndSame });
  const missing = write && !request.headers.get("origin") && !(await hasValidCliToken(request));
  if (denied || missing) return reply({ error: "Cross-origin request denied" }, 403);
  if (!(await canAccessManagementApi(request)) || !(await isOperatorRequest(request)) ||
    !(await canModifySecurityCriticalSettings(request))) {
    return reply({ error: "Unauthorized" }, 401);
  }
  return null;
}

/** Return only the public Entra inference configuration. */
export async function GET(request) {
  try {
    const denied = await authorize(request);
    if (denied) return denied;
    return reply(await getEntraSettings());
  } catch {
    return reply({ error: "Entra settings unavailable" }, 503);
  }
}

/** Replace the Entra inference configuration from a bounded JSON body. */
export async function PUT(request) {
  try {
    const denied = await authorize(request, { write: true });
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
    return reply(await updateEntraSettings(body));
  } catch (error) {
    if (error instanceof EntraSettingsError) return reply({ error: error.message, fields: error.fields }, 400);
    return reply({ error: "Entra settings unavailable" }, 503);
  }
}
