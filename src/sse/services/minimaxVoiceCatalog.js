import { proxyAwareFetch } from "open-sse/utils/proxyFetch.js";
import { resolveCredentialProxyOptions } from "open-sse/services/oauthCredentialManager.js";
import { sanitizeErrorMessageWithSecrets } from "open-sse/utils/error.js";
import { isRecord, isString } from "../../shared/utils/typeChecks.js";
import { assertMinimaxVoiceEpoch, filterMinimaxVoiceCatalog } from "./minimaxVoicePolicy.js";

/**
 * MiniMax voice catalog loader (#2814), shared by the dashboard picker
 * (`/api/media-providers/tts/minimax/voices`) and the public list
 * (`/v1/audio/voices?provider=minimax|minimax-cn`).
 *
 * The loader resolves no identity. Each caller admits its own principal and
 * passes the result:
 * - Dashboard: the management guard admits the request; operator authority
 *   (dashboard session, CLI token, open local dashboard) or a header admin key
 *   is `allowAllOwners` and the route alone may set `allowUnrecordedCatalog`
 *   so vendor-console voices without an owner record are listed.
 * - Public: the stored key the gateway accepted is the owner. Every stored key,
 *   admin included, sees system voices plus only its own recorded voices; the
 *   CLI sees recorded voices of any current owner. The public list never sets
 *   `allowUnrecordedCatalog`.
 *
 * `credentials` is the projected credential of the connection the caller
 * selected for its principal; `connectionId` must equal
 * `credentials.connectionId`. A pin selects credentials only and never grants
 * ownership. `billingEpoch` is the epoch stamped at admission; it is fenced
 * before the upstream dispatch and again after every await before returning.
 *
 * The upstream origin is fixed per provider; the read uses the selected
 * credential, its proxy, the caller's signal and `redirect: "error"`. Errors
 * never carry credentials, proxy URLs or raw upstream bodies.
 */

const MINIMAX_VOICE_ENDPOINTS = Object.freeze({
  minimax: "https://api.minimax.io/v1/get_voice",
  "minimax-cn": "https://api.minimaxi.com/v1/get_voice"
});

const VOICE_GROUPS = [
{ key: "system_voice", label: "System" },
{ key: "voice_cloning", label: "Cloned" },
{ key: "voice_generation", label: "Generated" },
{ key: "music_generation", label: "Music" }];

/** Catalog failure with an HTTP-safe `.status` and a redacted message. */
export class MinimaxVoiceCatalogError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "MinimaxVoiceCatalogError";
    this.status = status;
  }
}

export function isMinimaxVoiceCatalogError(error) {
  return error instanceof MinimaxVoiceCatalogError;
}

const misuse = () => new MinimaxVoiceCatalogError(500, "MiniMax voice catalog misconfigured");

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

function assertInputs({ provider, credentials, connectionId, owner }) {
  if (!Object.hasOwn(MINIMAX_VOICE_ENDPOINTS, provider)) throw misuse();
  if (!isRecord(credentials) || !isString(credentials.apiKey) || !credentials.apiKey) throw misuse();
  if (!isString(connectionId) || !connectionId || credentials.connectionId !== connectionId) throw misuse();
  if (!isRecord(owner) || owner.authorized !== true || !isString(owner.ownerId) || !owner.ownerId) throw misuse();
}

/**
 * Read, validate, filter and normalize the selected account's voice catalog.
 *
 * @param {{
 *   provider: "minimax"|"minimax-cn", credentials: object, connectionId: string,
 *   owner: { authorized: true, ownerId: string, allowAllOwners?: boolean },
 *   billingEpoch: string|number|null, signal?: AbortSignal,
 *   voiceType?: string, lang?: string|null, allowUnrecordedCatalog?: boolean,
 * }} options
 * @returns {Promise<{ languages: object[], byLang: object } | { voices: object[] }>}
 *   `{ voices }` when `lang` is set, else the grouped catalog.
 * @throws {MinimaxVoiceCatalogError|import("./minimaxVoicePolicy.js").MinimaxVoicePolicyError}
 */
export async function loadMinimaxVoiceCatalog({
  provider, credentials, connectionId, owner, billingEpoch, signal,
  voiceType = "all", lang = null, allowUnrecordedCatalog = false
}) {
  assertInputs({ provider, credentials, connectionId, owner });
  const { apiKey, providerSpecificData = {} } = credentials;
  const secrets = [apiKey, providerSpecificData.connectionProxyUrl, providerSpecificData.vercelRelayUrl];
  await assertMinimaxVoiceEpoch({ billingEpoch, signal });

  let rawText;
  let res;
  try {
    res = await proxyAwareFetch(MINIMAX_VOICE_ENDPOINTS[provider], {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ voice_type: voiceType }),
      signal,
      redirect: "error"
    }, resolveCredentialProxyOptions(credentials));
    rawText = await res.text();
  } catch (err) {
    if (signal?.aborted) throw new MinimaxVoiceCatalogError(499, "Request aborted");
    // Transport errors can quote credentials or proxy URLs: log redacted, answer fixed.
    console.error(`[MiniMaxVoices] ${sanitizeErrorMessageWithSecrets(err?.message || "unknown error", secrets)}`);
    throw new MinimaxVoiceCatalogError(502, "Failed to fetch MiniMax voices");
  }
  await assertMinimaxVoiceEpoch({ billingEpoch, signal });

  let data = null;
  try {data = JSON.parse(rawText);} catch {data = null;}

  const baseResp = data?.base_resp || data?.baseResp || {};
  const statusCode = Number(baseResp.status_code ?? baseResp.statusCode ?? 0);
  const rawStatusMessage = baseResp.status_msg || baseResp.statusMsg || data?.message;
  const statusMessage = rawStatusMessage ? sanitizeErrorMessageWithSecrets(rawStatusMessage, secrets) : "";

  if (!res.ok) throw new MinimaxVoiceCatalogError(502, `MiniMax API ${res.status}: ${statusMessage || "Failed"}`);
  if (statusCode !== 0) throw new MinimaxVoiceCatalogError(502, statusMessage || "MiniMax voice API error");

  // Filter before normalizing so no hidden entry reaches the response shape.
  const visible = await filterMinimaxVoiceCatalog(data, {
    provider,
    connectionId,
    owner,
    billingEpoch,
    signal,
    allowUnrecordedCatalog: allowUnrecordedCatalog === true
  });
  const normalized = normalizeMiniMaxVoices(visible);
  await assertMinimaxVoiceEpoch({ billingEpoch, signal });
  if (lang) return { voices: normalized.byLang[lang]?.voices || [] };
  return normalized;
}
