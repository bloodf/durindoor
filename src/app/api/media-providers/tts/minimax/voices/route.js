import { NextResponse } from "next/server";
import { proxyAwareFetch } from "open-sse/utils/proxyFetch.js";
import { resolveCredentialProxyOptions } from "open-sse/services/oauthCredentialManager.js";
import { sanitizeErrorMessageWithSecrets } from "open-sse/utils/error.js";
import { isAdminScopedKey, isOperatorRequest } from "@/dashboardGuard";
import { readableProviderConnections } from "@/lib/mediaProviderConnections.js";
import { projectProviderCredentials } from "@/sse/services/auth.js";
import { resolveResourceOwner } from "@/sse/services/resourceOwnership.js";
import { assertMinimaxVoiceEpoch, filterMinimaxVoiceCatalog, isMinimaxVoicePolicyError } from "@/sse/services/minimaxVoicePolicy.js";
import { captureRequestBillingEpoch } from "@/sse/utils/requestCorrelation.js";
import { isString } from "../../../../../../shared/utils/typeChecks.js";

const MINIMAX_VOICE_ENDPOINTS = {
  minimax: "https://api.minimax.io/v1/get_voice",
  "minimax-cn": "https://api.minimaxi.com/v1/get_voice"
};

const VOICE_GROUPS = [
{ key: "system_voice", label: "System" },
{ key: "voice_cloning", label: "Cloned" },
{ key: "voice_generation", label: "Generated" },
{ key: "music_generation", label: "Music" }];


function inferLanguage(voiceId) {
  const value = isString(voiceId) ? voiceId.trim() : "";
  if (!value.includes("_")) return "Custom";
  return value.split("_")[0] || "Custom";
}

function addVoice(byLang, code, voice) {
  if (!byLang[code]) byLang[code] = { code, name: code, voices: [] };
  if (byLang[code].voices.some((v) => v.id === voice.id)) return;
  byLang[code].voices.push(voice);
}

function normalizeMiniMaxVoices(data) {
  const byLang = {};

  for (const group of VOICE_GROUPS) {
    const voices = Array.isArray(data?.[group.key]) ? data[group.key] : [];
    for (const item of voices) {
      const voiceId = item?.voice_id || item?.voiceId;
      if (!voiceId) continue;

      const voiceName = item?.voice_name || item?.voiceName || voiceId;
      const lang = group.key === "system_voice" ? inferLanguage(voiceId) : "Custom";
      addVoice(byLang, lang, {
        id: voiceId,
        name: group.key === "system_voice" ? voiceName : `${voiceName} · ${group.label}`,
        lang,
        category: group.key
      });
    }
  }

  const languages = Object.values(byLang).sort((a, b) => {
    if (a.code === "Custom") return 1;
    if (b.code === "Custom") return -1;
    return a.name.localeCompare(b.name);
  });

  for (const lang of languages) {
    lang.voices.sort((a, b) => a.name.localeCompare(b.name));
  }

  return { languages, byLang };
}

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
 * System voices are listed for every accepted caller. Custom (cloned, generated,
 * music) voices follow the caller's authority (#2814):
 * - dashboard operator, CLI token or header admin-scoped key: every account entry,
 *   including voices created in the vendor console that have no owner record;
 * - any other caller: only voices recorded for that owner on the selected
 *   connection in the billing epoch admitted with this request.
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
    await assertMinimaxVoiceEpoch({ billingEpoch, signal });

    const res = await proxyAwareFetch(MINIMAX_VOICE_ENDPOINTS[provider], {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ voice_type: voiceType }),
      signal,
      redirect: "error"
    }, resolveCredentialProxyOptions(credentials));

    const rawText = await res.text();
    let data = null;
    try {data = JSON.parse(rawText);} catch {data = null;}

    const baseResp = data?.base_resp || data?.baseResp || {};
    const statusCode = Number(baseResp.status_code ?? baseResp.statusCode ?? 0);
    const rawStatusMessage = baseResp.status_msg || baseResp.statusMsg || data?.message;
    const statusMessage = rawStatusMessage ? sanitizeErrorMessageWithSecrets(rawStatusMessage, secrets) : "";

    if (!res.ok) {
      return NextResponse.json({ error: `MiniMax API ${res.status}: ${statusMessage || "Failed"}` }, { status: 502 });
    }
    if (statusCode !== 0) {
      return NextResponse.json({ error: statusMessage || "MiniMax voice API error" }, { status: 502 });
    }

    // Filter before normalizing so no hidden entry reaches the response shape.
    const visible = await filterMinimaxVoiceCatalog(data, {
      provider,
      connectionId: credentials.connectionId,
      owner,
      billingEpoch,
      signal,
      allowUnrecordedCatalog: owner.allowAllOwners
    });
    const normalized = normalizeMiniMaxVoices(visible);
    if (langFilter) {
      return NextResponse.json({ voices: normalized.byLang[langFilter]?.voices || [] });
    }

    return NextResponse.json(normalized);
  } catch (err) {
    if (isMinimaxVoicePolicyError(err)) return NextResponse.json({ error: err.message }, { status: err.status });
    if (request.signal?.aborted) return NextResponse.json({ error: "Request aborted" }, { status: 499 });
    // Transport and store errors can quote credentials or proxy URLs: log redacted, answer fixed.
    console.error(`[MiniMaxVoices] ${sanitizeErrorMessageWithSecrets(err?.message || "unknown error", secrets)}`);
    return NextResponse.json({ error: "Failed to fetch MiniMax voices" }, { status: 502 });
  }
}
