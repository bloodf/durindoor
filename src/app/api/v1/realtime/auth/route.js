import { corsHeaders } from "@/lib/http/cors.js";
import { resolveClientApiKey } from "@/sse/services/auth.js";
import { getSettings } from "@/lib/localDb";
import { isLocalRequest } from "@/dashboardGuard";
import { REALTIME_HOST_HEADER } from "@/shared/utils/wsHandshake.js";

/**
 * Auth bridge for the `/v1/realtime` WebSocket endpoint.
 *
 * The realtime socket is owned by `custom-server.js` running under plain Node,
 * where the `@/` and `open-sse/` import aliases do not resolve — so it cannot
 * import `src/sse/services/auth.js` directly. This tiny Next-owned route reuses
 * the EXACT auth primitives the HTTP chat path uses and answers a loopback
 * probe from the server wrapper:
 *
 *   - 200 { ok: true }            → key admitted (or not required)
 *   - 401 { error: { message } }  → missing (when required) / invalid / expired
 *   - 403 { error: { message } }  → browser context refused (see below)
 *
 * `/v1/models` is NOT used as the probe because it does not consult
 * `requireApiKey` or validate the key at all.
 */
export async function GET(request) {
  const settings = await getSettings();
  const local = isLocalRequest(request);
  const { auth } = await resolveClientApiKey(request, {
    required: settings.requireApiKey === true || !local,
  });
  if (auth.ok) {
    // Credential-free local admission (#2812) must be justified by the ORIGINAL
    // browser context, not by the loopback bridge's own. The socket is replayed
    // over 127.0.0.1, so the reconstructed request carries no Origin and a
    // loopback Host by construction — reading that missing context as authority
    // would admit a page on a foreign origin to the local, keyless gateway
    // that the HTTP path refuses (see dashboardGuard's public-LLM rule).
    //
    // The upgrade handler therefore carries the browser's `Origin` and `Host`
    // with the probe. This route judges THAT context:
    //
    //   - a present Origin must be loopback (a foreign, malformed or `null`
    //     Origin is a browser page the operator did not authorize);
    //   - the Host the browser addressed must be loopback as well, so a DNS
    //     rebinding whose context would otherwise disappear at the bridge
    //     cannot slip in under a loopback Origin;
    //   - an absent Origin stays allowed (curl, the CLI and SDKs send none) and
    //     a loopback Origin keeps working across port and scheme differences;
    //   - an explicit valid credential is decisive and keeps its existing
    //     cross-origin access.
    //
    // A remote peer is never credential-free (`required` above), so the remote
    // key rule is unchanged.
    if (local && !hasExplicitCredential(auth)) {
      const denial = browserContextDenial(request);
      if (denial) {
        return Response.json(
          { ok: false, error: { message: denial, type: "invalid_request_error", code: "cross_origin_denied" } },
          { status: 403, headers: { ...corsHeaders(["GET", "OPTIONS"]) } }
        );
      }
    }
    return Response.json({ ok: true, operator: auth.operator === true }, { headers: { ...corsHeaders(["GET", "OPTIONS"]) } });
  }
  const message = auth.reason === "missing" ? "Missing API key" : "Invalid API key";
  return Response.json(
    { ok: false, error: { message, type: "invalid_request_error", code: "invalid_api_key" } },
    { status: 401, headers: { ...corsHeaders(["GET", "OPTIONS"]) } }
  );
}

/**
 * True when the caller proved itself with an explicit credential: a valid
 * machine-bound CLI token (operator) or a valid stored API key. An unknown
 * placeholder key stays credential-free — it is the local-mode compatibility
 * case and inherits the browser-context rule.
 */
function hasExplicitCredential(auth) {
  return auth?.operator === true || Boolean(auth?.apiKeyId);
}

/**
 * The reason a credential-free local admission is refused, or null when the
 * carried browser context is local.
 *
 * @param {Request} request
 * @returns {string|null}
 */
function browserContextDenial(request) {
  const origin = request.headers.get("origin");
  if (origin && !isLoopbackOrigin(origin)) {
    return "Cross-origin request without credentials denied";
  }
  // The carried Host is the address the browser dialed and always wins for
  // bridge traffic. The fallback covers a request that did not come from the
  // upgrade handler: it then sees the Host it addressed the bridge with,
  // which is the loopback address for a local caller.
  const host = request.headers.get(REALTIME_HOST_HEADER) || request.headers.get("host");
  if (!host || !isLoopbackHostname(host)) {
    return "Loopback Host required for credential-free local access";
  }
  return null;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

/**
 * True for a loopback hostname. Mirrors `isLoopbackHostname` in
 * src/dashboardGuard.js: IPv6 brackets and the IPv4-mapped `::ffff:` prefix
 * are unwrapped, and a `host:port` pair keeps only its host part.
 */
function isLoopbackHostname(value) {
  if (!value) return false;
  let name = String(value).trim().toLowerCase();
  if (name.startsWith("[")) {
    const end = name.indexOf("]");
    if (end === -1) return false;
    name = name.slice(1, end);
  } else if (name.indexOf(":") !== -1 && name.indexOf(":") === name.lastIndexOf(":")) {
    name = name.slice(0, name.indexOf(":"));
  }
  if (name.startsWith("::ffff:")) name = name.slice(7);
  return LOOPBACK_HOSTS.has(name);
}

/**
 * True for a loopback Origin. Port and scheme are ignored (https://localhost
 * and http://localhost:20129 are the same machine). An unparsable Origin —
 * including the literal `null` a sandboxed frame sends — is NOT loopback.
 */
function isLoopbackOrigin(origin) {
  try {
    return isLoopbackHostname(new URL(origin).hostname);
  } catch {
    return false;
  }
}

export async function OPTIONS() {
  return new Response(null, {
    headers: {
      ...corsHeaders(["GET", "OPTIONS"]),
    },
  });
}
