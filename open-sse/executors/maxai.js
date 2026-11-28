import crypto from "node:crypto";
import { readBodyWithTimeout } from "../utils/bodyTimeout.js";
import { MAX_PROVIDER_BODY_BYTES, RESPONSE_BODY_TIMEOUT_MS } from "../config/runtimeConfig.js";
import { BaseExecutor } from "./base.js";
import { createExecutorSender, requestAbortError, withBillableDispatch } from "./sendRequest.js";
import { isQuotaDispatchUnavailable } from "../services/quota/dispatch.js";
import { proxyAwareFetch } from "../utils/proxyFetch.js";
import { isFunction, isObject, isString } from "../../src/shared/utils/typeChecks.js";
import { resolveMaxaiCredential } from "./maxaiCredentials.js";
import { accessTokenExpiry, renewMaxaiSession } from "../services/providerParity/native-maxai-session/index.js";

// Same code as MINIMAX_CODE_OUTCOME_UNKNOWN (minimax-code.js), which singleModel/postProcess.js
// treats as terminal: the send may have been accepted, so it is never replayed.
const OUTCOME_UNKNOWN = "upstream_outcome_unknown";
const UNKNOWN_MESSAGE = "MaxAI did not confirm whether it processed the request. It was not retried; check the conversation before sending it again.";
const outcomeUnknown = (status = 502) => {
  const response = Response.json({ error: { message: UNKNOWN_MESSAGE, type: "provider_error", code: OUTCOME_UNKNOWN } }, { status });
  // Server-only provenance survives caller cancellation before the error body is read.
  response[Symbol.for("durindoor.maxaiOutcomeUnknown")] = true;
  return response;
};
// Connection failures raised before the request could reach the vendor.
const UNSENT_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT", "ERR_PROXY_CONNECTION_FAILED"]);
/** True only when the thrown transport error proves the request never left. */
function isUnsentError(error) {
  for (let current = error, depth = 0; depth < 4 && current; depth += 1, current = current.cause) {
    if (isString(current.code) && UNSENT_CODES.has(current.code)) return true;
  }
  return false;
}

const BASE = "https://api.maxai.me";
const PATH = "/gpt/cwc/chat";
const CONFIG_URL = `${BASE}/models/get_config`;
const WEB_APP = "https://www.maxai.co/app/";
let cachedSigningConstants = null;
const fail = (status, message) => Response.json({ error: { message, type: status === 401 || status === 403 ? "authentication_error" : "provider_error" } }, { status });
/**
 * The selected connection's account tuple. See maxaiCredentials.js: a stored cookie
 * header with access_token supplies all three members; otherwise only a complete
 * providerSpecificData tuple is used. Never mixes sources.
 */
const cookieValues = (credentials) => resolveMaxaiCredential(credentials);
async function signingConstants(credentials, fetcher) {
  const saved = credentials?.providerSpecificData?.maxaiSigningConstants;
  if (saved?.hmacKey && saved?.aesKey && saved?.appVersion && saved?.ctxKey) return saved;
  if (cachedSigningConstants) return cachedSigningConstants;
  try {
    const page = await fetcher(WEB_APP, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    if (!page.ok) return null;
    const html = await page.text();
    const paths = [...new Set([...html.matchAll(/\/_next\/static\/chunks\/[A-Za-z0-9/_-]+\.js/g)].map((match) => match[0]))];
    const appPath = paths.find((path) => /\/pages\/_app-[a-z0-9]+\.js$/i.test(path));
    if (!appPath) return null;
    const appResponse = await fetcher(`https://www.maxai.co${appPath}`, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    if (!appResponse.ok) return null;
    const app = await appResponse.text();
    const literal = (name) => {
      const variable = app.match(new RegExp(`${name}\\s*:\\s*function\\s*\\(\\)\\s*\\{\\s*return\\s+([A-Za-z_$][\\w$]*)\\s*\\}`))?.[1];
      return variable ? app.match(new RegExp(`\\b${variable}\\s*=\\s*"([^"]+)"`))?.[1] : null;
    };
    let ctxKey = null;
    for (const path of paths.filter((candidate) => /\/chunks\/[A-Za-z0-9]+-[a-z0-9]+\.js$/i.test(candidate)).slice(0, 80)) {
      const response = await fetcher(`https://www.maxai.co${path}`, { signal: AbortSignal.timeout(8000), redirect: "manual" });
      if (!response.ok) continue;
      const source = await response.text();
      if (!/nj\)\("[0-9a-f]+"\)/.test(source)) continue;
      ctxKey = source.match(/"([0-9a-f]{40})"\s*:\s*\{\s*a\s*:/)?.[1];
      if (ctxKey) break;
    }
    const values = { hmacKey: literal("Mn"), aesKey: literal("Rl"), appVersion: app.match(/"(webpage_\d+\.\d+\.\d+)"/)?.[1], ctxKey };
    if (!/^[0-9a-f]{40,}$/.test(values.hmacKey || "") || !/^[0-9a-f]{40,}$/.test(values.aesKey || "") || !values.appVersion || !values.ctxKey) return null;
    cachedSigningConstants = values;
    return values;
  } catch { return null; }
}
async function signedHeaders(path, credentials, auth, fetcher = proxyAwareFetch) {
  if (!auth?.ok) return null;
  const c = await signingConstants(credentials, fetcher);
  if (!c?.hmacKey || !c?.aesKey || !c?.appVersion || !c?.ctxKey) return null;
  const t = Date.now();
  const proof = crypto.createHmac("sha1", `${t}:${c.hmacKey}`).update(`${c.appVersion}:${t}:${path}:${auth.userId}`).digest("hex");
  const p = crypto.createHash("sm3").update(`${t}:${proof}:${c.hmacKey}`).digest("hex");
  const payload = { "X-Client-Domain": "maxai.co", "X-Client-Path": "https://www.maxai.co/app/", "X-Random": String(100000 + Math.floor(Math.random() * 900000)), t, p, d: auth.deviceId, [c.ctxKey]: { a: "" } };
  const salt = crypto.randomBytes(8);
  const magic = Buffer.from("Salted__");
  let derived = Buffer.alloc(0), block = Buffer.alloc(0);
  while (derived.length < 48) { block = crypto.createHash("md5").update(Buffer.concat([block, Buffer.from(c.aesKey), salt])).digest(); derived = Buffer.concat([derived, block]); }
  const cipher = crypto.createCipheriv("aes-256-cbc", derived.subarray(0, 32), derived.subarray(32, 48));
  const sealed = Buffer.concat([cipher.update(JSON.stringify(payload)), cipher.final()]);
  return { Authorization: `Bearer ${auth.token}`, "X-Authorization": Buffer.concat([magic, salt, sealed]).toString("base64"), "X-App-Version": c.appVersion, "X-Browser-Name": "Firefox", "X-Browser-Version": "150.0", "X-Browser-Major": "150", "X-App-Env": "MaxAI-Browser-Extension", "X-Client-Domain": "maxai.co", "X-Client-Path": "https://www.maxai.co/app/", "X-Random": payload["X-Random"], "Content-Type": "application/json", Accept: "text/event-stream" };
}
/**
 * A session-imported row (#2034) stores its bare access token as the credential, beside the
 * device and user IDs; the probe passes only `apiKey`, so a bare value also stands for the
 * plain-family access token. A Cookie header still resolves from the header alone.
 */
const probeCredentials = (credentials) => (isString(credentials?.apiKey) && credentials.apiKey && !/[=;]/.test(credentials.apiKey) && credentials.accessToken === undefined &&
  !credentials.providerSpecificData?.accessToken ? { ...credentials, accessToken: credentials.apiKey } : credentials);
export async function validateMaxaiSession(credentials, fetcher = proxyAwareFetch) {
  const auth = cookieValues(probeCredentials(credentials));
  if (!auth.ok) return { valid: false, status: null, error: auth.reason === "conflict" ? "MaxAI credentials name more than one account; reconnect the browser session" : "MaxAI access token, device ID and user ID are required" };
  const headers = await signedHeaders("/models/get_config", credentials, auth, fetcher);
  if (!headers) return { valid: false, status: null, error: "MaxAI signing constants are unavailable; reconnect the browser session" };
  const response = await fetcher(CONFIG_URL, { method: "GET", headers, redirect: "manual", signal: AbortSignal.timeout(8000) });
  const result = { valid: response.ok, status: response.status };
  if (!response.ok) result.error = (response.status >= 300 && response.status < 400) || response.status === 401 || response.status === 403 ? "MaxAI session expired" : `MaxAI validation failed (HTTP ${response.status})`;
  return result;
}
function openaiRequest(body, model) {
  const turns = (body.messages || []).map((m) => `${m.role}: ${isString(m.content) ? m.content : JSON.stringify(m.content ?? "")}`).join("\n");
  return { chat_mode: "pro_chat", conversation_id: crypto.randomUUID(), chat_history: [], message_content: [{ type: "text", text: turns }], chrome_extension_version: "webpage", model_name: model, prompt_id: "chat", prompt_name: "chat", prompt_inputs: { RELATED_QUESTION_CNT: "5", AI_RESPONSE_LANGUAGE: "English" }, doc_list: [], event_source: "web", streaming: true, prompt_type: "freestyle", feature_name: "immersive_chat", source_type: "NA", platform_feature: "web_app" };
}
/** Decode complete SSE lines across transport chunks (#2034).
 * Pinned OmniRoute 4265bb2 `buildStream`/`collectNonStream` read only `data:` lines, skip
 * non-JSON keepalives and non-text frames (e.g. `next_action`), and treat EOF as completion
 * without requiring `[DONE]` or a finish reason. A nonempty text body ending at EOF is
 * therefore source-valid success. An empty body, a vendor error frame, or an unreadable body
 * is uncertain accepted work. Fixed diagnostics only; no socket/body text escapes.
 */
function asOpenAIStream(response, model) {
  if (!response.body) return outcomeUnknown();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let pending = "", finished = false, output = false;
  const chunk = (choices, usage) => `data: ${JSON.stringify({ id: "maxai", object: "chat.completion.chunk", model, choices, ...usage && { usage } })}\n\n`;
  const line = (raw) => {
    const field = raw.trim();
    if (!field.startsWith("data:")) return "";
    const data = field.slice(5).trim();
    if (!data || data === "[DONE]") return "";
    let d;
    try { d = JSON.parse(data); } catch { return ""; }
    if (d === null || !isObject(d)) return "";
    if (d.error) throw new Error("Unconfirmed MaxAI response");
    const content = d.choices?.[0]?.delta?.content ?? d.delta ?? d.text ?? d.content;
    const finish = d.choices?.[0]?.finish_reason;
    if (finish) finished = true;
    if (isString(content)) { output ||= content.length > 0; return chunk([{ index: 0, delta: { content }, finish_reason: finish || null }], d.usage); }
    if (finish) return chunk([{ index: 0, delta: {}, finish_reason: finish }], d.usage);
    if (d.usage) return chunk([], d.usage);
    return "";
  };
  const stream = new ReadableStream({
    async pull(controller) {
      try {
        const { value, done } = await reader.read();
        pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
        const lines = pending.split(/\r?\n/);
        pending = done ? "" : lines.pop();
        let text = lines.map(line).join("");
        if (done) {
          if (!output) throw new Error("Unconfirmed MaxAI response");
          // The pinned source closes every completed body with a stop chunk and [DONE].
          if (!finished) text += chunk([{ index: 0, delta: {}, finish_reason: "stop" }]);
          text += "data: [DONE]\n\n";
        }
        if (text) controller.enqueue(encoder.encode(text));
        if (done) controller.close();
      } catch {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: { message: UNKNOWN_MESSAGE, type: "provider_error", code: OUTCOME_UNKNOWN } })}\n\n`));
        controller.close();
        void reader.cancel().catch(() => {});
      }
    },
    cancel(reason) { return reader.cancel(reason); }
  });
  return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream", "cache-control": "no-cache" } });
}
// Renewal before the chat send (#2034). OmniRoute (MIT) refresh.ts, blob
// a9c3d922cc64264dea63046cf63135ddb71bd2d7 at 4265bb2/b15b2ee6, renews 3600 seconds ahead.
const RENEW_MARGIN_SECONDS = 3600;
const ENV_PROXY_KEYS = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"];
/**
 * The selected route in the renewal helper's terms, or null when it cannot be reproduced exactly:
 * a relay, a no-proxy list, a failed strict pool, or a route that may fall back to an environment
 * proxy. A null route never renews, so renewal never leaves by another egress.
 */
function renewalRoute(proxyOptions) {
  const options = isObject(proxyOptions) ? proxyOptions : {};
  if (options.vercelRelayUrl || options.connectionNoProxy) return null;
  if (options.connectionProxyEnabled === true) return isString(options.connectionProxyUrl) && options.connectionProxyUrl ? { connectionProxyEnabled: true, connectionProxyUrl: options.connectionProxyUrl } : null;
  if (options.strictProxy === true) return null;
  if (options.disableEnvProxy !== true && ENV_PROXY_KEYS.some((key) => process.env[key])) return null;
  return {};
}
/** Only a session-imported row renews: plain-family tuple, top-level access and refresh token. */
function renewableSnapshot(credentials, auth) {
  const data = isObject(credentials?.providerSpecificData) ? credentials.providerSpecificData : {};
  if (auth.source !== "providerSpecificData" || credentials?.accessToken !== auth.token) return null;
  if (["maxaiAccessToken", "maxaiDeviceId", "maxaiUserId"].some((key) => data[key])) return null;
  if (!isString(credentials.refreshToken) || !credentials.refreshToken) return null;
  return { accessToken: auth.token, refreshToken: credentials.refreshToken, deviceId: auth.deviceId, userId: auth.userId };
}
/**
 * Renew the selected account's session before its billable send when the access JWT's own expiry
 * is within the source margin. The renewed token is used only after the compare-and-swap through
 * `onCredentialsRefreshed` confirms the row is unchanged. An unknown expiry never renews.
 * @returns {Promise<{ auth: object } | { response: Response }>}
 */
async function renewBeforeDispatch(input, auth, setup) {
  const { credentials, signal } = input;
  const previous = renewableSnapshot(credentials, auth);
  const exp = previous ? accessTokenExpiry(auth.token) : undefined;
  const now = Math.floor(Date.now() / 1000);
  if (exp === undefined || exp - now > RENEW_MARGIN_SECONDS) return { auth };
  const unrenewed = () => (exp <= now ? { response: fail(401, "MaxAI session expired and could not be renewed; import a new session") } : { auth });
  const route = renewalRoute(input.proxyOptions);
  if (!isFunction(input.onCredentialsRefreshed) || !route) return unrenewed();
  const constants = await signingConstants(credentials, setup);
  if (signal?.aborted) throw requestAbortError(signal.reason);
  if (!constants) return unrenewed();
  const renewed = await renewMaxaiSession({ credentials: { accessToken: previous.accessToken, refreshToken: previous.refreshToken, providerSpecificData: { deviceId: previous.deviceId, userId: previous.userId } }, proxyOptions: route, constants, signal });
  if (signal?.aborted) throw requestAbortError(signal.reason);
  if (!renewed.ok) return unrenewed();
  let saved = false;
  try {
    saved = (await input.onCredentialsRefreshed({ maxaiSession: { previous, renewed: { accessToken: renewed.accessToken, refreshToken: renewed.refreshToken, deviceId: renewed.deviceId, userId: renewed.userId, expiresAt: renewed.expiresAt } } })) === true;
  } catch { saved = false; }
  if (signal?.aborted) throw requestAbortError(signal.reason);
  // A reconnect, delete, disable or proxy change won the race: the renewed token belongs to a row
  // that no longer exists as selected, so nothing is sent with either token.
  if (!saved) return { response: fail(409, "MaxAI connection changed while its session was renewed; send the request again") };
  return { auth: { ...auth, token: renewed.accessToken } };
}
export class MaxaiExecutor extends BaseExecutor {
  constructor(config = {}) { super("maxai", { baseUrl: BASE + PATH, ...config }); }
  buildUrl() { return BASE + PATH; }
  /** Carry the outcome-unknown code of a reset chat send to the account layer; other answers parse as before. */
  parseError(response, bodyText) {
    const parsed = super.parseError(response, bodyText);
    try {
      const error = JSON.parse(bodyText)?.error;
      if (error?.code !== OUTCOME_UNKNOWN || !isString(error.message)) return parsed;
      return { ...parsed, message: error.message, errorBody: { error: { type: error.type, code: error.code, message: error.message } } };
    } catch {
      return parsed;
    }
  }
  async execute(input) {
    if (input.signal?.aborted) throw requestAbortError(input.signal.reason);
    const sender = createExecutorSender(this, input, { observePatchedFetch: false });
    return withBillableDispatch(sender, (billed) => this.runChat(input, sender, billed));
  }

  async runChat(input, sender, billed) {
    const { model, body, stream, credentials, signal, proxyOptions = null } = input;
    // Loading the signing constants is not charged; only the chat send is quota-bearing.
    const setup = (url, init) => sender.sendRequest(url, { ...init, signal: signal ? AbortSignal.any([signal, init.signal]) : init.signal }, proxyOptions, { quotaBearing: false });
    // Refuse an incomplete or mixed account tuple before any send, setup loads included.
    const selected = cookieValues(credentials);
    if (!selected.ok) return { response: fail(401, "MaxAI session is missing or expired"), url: this.buildUrl(), headers: {}, transformedBody: null };
    const renewal = await renewBeforeDispatch(input, selected, setup);
    if (renewal.response) return { response: renewal.response, url: this.buildUrl(), headers: {}, transformedBody: null };
    const { auth } = renewal;
    const headers = await signedHeaders(PATH, credentials, auth, setup);
    // The constants loader swallows errors, an abort included.
    if (signal?.aborted) throw requestAbortError(signal.reason);
    if (!headers) return { response: fail(401, "MaxAI session is missing or expired"), url: this.buildUrl(), headers: {}, transformedBody: null };
    let upstream;
    try { upstream = billed(await sender.sendRequest(this.buildUrl(), { method: "POST", headers, body: JSON.stringify(openaiRequest(body || {}, model)), redirect: "manual", signal }, proxyOptions)); }
    catch (error) {
      if (isQuotaDispatchUnavailable(error)) throw error;
      const message = "MaxAI request failed: network error";
      // The chat POST may have reached MaxAI before the connection failed. Only a connection
      // proven never to have been sent stays an ordinary failure; otherwise the outcome is
      // unknown and singleModel/postProcess.js never replays it.
      const response = isUnsentError(error) ? fail(502, message) : outcomeUnknown();
      return { response, url: this.buildUrl(), headers, transformedBody: body };
    }
    if (upstream.status === 418 || (upstream.status >= 300 && upstream.status < 400)) return { response: fail(401, "MaxAI session expired"), url: this.buildUrl(), headers, transformedBody: body };
    if (upstream.status === 401 || upstream.status === 403) return { response: fail(upstream.status, "MaxAI session expired or rejected"), url: this.buildUrl(), headers, transformedBody: body };
    // No source guarantee establishes that a billable POST 5xx did no work, including 503.
    if (upstream.status >= 500) return { response: outcomeUnknown(upstream.status), url: this.buildUrl(), headers, transformedBody: body };
    if (!upstream.ok) return { response: fail(upstream.status, upstream.status === 429 ? "MaxAI quota or rate limit reached" : "MaxAI request rejected"), url: this.buildUrl(), headers, transformedBody: body };
    const response = stream ? asOpenAIStream(upstream, model) : await collectMaxai(upstream, model, signal);
    return { response, url: this.buildUrl(), headers, transformedBody: body };
  }
}
async function collectMaxai(response, model, signal) {
  try {
    // The same validated SSE decoder serves buffered and streamed callers. A bounded
    // read also covers accepted HTTP 200 responses whose body never arrives.
    const decoded = asOpenAIStream(response, model);
    if (!decoded.ok) return decoded;
    const text = await readBodyWithTimeout(decoded, { signal, timeoutMs: RESPONSE_BODY_TIMEOUT_MS, maxBytes: MAX_PROVIDER_BODY_BYTES });
    const fragments = []; let usage;
    for (const line of text.split(/\r?\n/)) {
      const data = line.replace(/^data:\s*/, "");
      if (!data || data === "[DONE]") continue;
      const d = JSON.parse(data);
      if (d.error) return outcomeUnknown();
      if (d.usage) usage = d.usage;
      const value = d.choices?.[0]?.delta?.content;
      if (isString(value)) fragments.push(value);
    }
    const result = { id: "maxai", object: "chat.completion", model, choices: [{ index: 0, message: { role: "assistant", content: fragments.join("") }, finish_reason: "stop" }] };
    if (usage) result.usage = usage;
    return Response.json(result);
  } catch { return outcomeUnknown(); }
}
export { CONFIG_URL as MAXAI_CONFIG_URL };
