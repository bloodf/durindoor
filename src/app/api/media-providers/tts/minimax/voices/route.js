import { NextResponse } from "next/server";
import { sanitizeErrorMessageWithSecrets } from "open-sse/utils/error.js";
import { isAdminScopedKey, isOperatorRequest } from "@/dashboardGuard";
import { readableProviderConnections } from "@/lib/mediaProviderConnections.js";
import { projectProviderCredentials } from "@/sse/services/auth.js";
import { resolveResourceOwner } from "@/sse/services/resourceOwnership.js";
import { isMinimaxVoicePolicyError } from "@/sse/services/minimaxVoicePolicy.js";
import { isMinimaxVoiceCatalogError, loadMinimaxVoiceCatalog } from "@/sse/services/minimaxVoiceCatalog.js";
import { captureRequestBillingEpoch } from "@/sse/utils/requestCorrelation.js";

const OPERATOR_OWNER = Object.freeze({ authorized: true, ownerId: "operator", allowAllOwners: true });

// Existing operator authority (CLI token, dashboard session, open local dashboard)
// and header admin keys see the account catalog; `?key=` never grants the admin scope.
// Everyone else is scoped to the principal that authenticated the request.
async function resolveCatalogOwner(request) {
  if (await isOperatorRequest(request) || await isAdminScopedKey(request)) return OPERATOR_OWNER;
  return resolveResourceOwner(request);
}

/**
 * GET /api/media-providers/tts/minimax/voices[?provider=minimax|minimax-cn&voice_type=all&lang=xx]
 * Returns { languages, byLang } grouped for the shared TTS voice picker.
 *
 * Dashboard catalogue authority (#2814). This management route sits behind the
 * dashboard guard. System voices are listed for every accepted caller. Custom
 * (cloned, generated, music) voices follow the caller's authority:
 * - dashboard operator, CLI token or header admin-scoped key: every account entry,
 *   including voices created in the vendor console that have no owner record
 *   (only this route enables `allowUnrecordedCatalog`);
 * - any other caller: only voices recorded for that owner on the selected
 *   connection in the billing epoch admitted with this request.
 *
 * The public `/v1/audio/voices` list does not call this route for MiniMax; it
 * admits its own key and lists system voices plus that key's own voices.
 *
 * The catalog is read from the first connection the caller may read, or from the
 * `x-connection-id` pin. An unreadable pin fails; it never switches accounts.
 * A pin selects credentials and never grants voice ownership.
 */
export async function GET(request) {
  let secrets = [];
  try {
    const { searchParams } = new URL(request.url);
    const provider = searchParams.get("provider") === "minimax-cn" ? "minimax-cn" : "minimax";
    const voiceType = searchParams.get("voice_type") || "all";
    const langFilter = searchParams.get("lang");
    const { signal } = request;
    // Admission stamp: taken before any lookup and never refreshed.
    const billingEpoch = await captureRequestBillingEpoch(request);

    const owner = await resolveCatalogOwner(request);
    if (!owner.authorized) {
      const error = owner.denialReason === "auth_missing" ? "Missing API key" : "Invalid API key";
      return NextResponse.json({ error }, { status: 401 });
    }

    const pinnedConnectionId = request.headers.get("x-connection-id") || null;
    const connections = await readableProviderConnections(request, provider);
    const connection = pinnedConnectionId
      ? connections.find((entry) => entry.id === pinnedConnectionId)
      : connections[0];
    if (!connection?.apiKey) {
      return NextResponse.json({ error: `No ${provider} connection found` }, { status: 400 });
    }
    const credentials = await projectProviderCredentials(connection);
    const { apiKey, providerSpecificData } = credentials;
    secrets = [apiKey, providerSpecificData.connectionProxyUrl, providerSpecificData.vercelRelayUrl];

    const catalog = await loadMinimaxVoiceCatalog({
      provider,
      credentials,
      connectionId: credentials.connectionId,
      owner,
      billingEpoch,
      signal,
      voiceType,
      lang: langFilter,
      allowUnrecordedCatalog: owner.allowAllOwners === true
    });
    return NextResponse.json(catalog);
  } catch (err) {
    if (isMinimaxVoicePolicyError(err) || isMinimaxVoiceCatalogError(err)) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (request.signal?.aborted) return NextResponse.json({ error: "Request aborted" }, { status: 499 });
    // Store errors can quote credentials or proxy URLs: log redacted, answer fixed.
    console.error(`[MiniMaxVoices] ${sanitizeErrorMessageWithSecrets(err?.message || "unknown error", secrets)}`);
    return NextResponse.json({ error: "Failed to fetch MiniMax voices" }, { status: 502 });
  }
}
