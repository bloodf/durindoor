import { readBodyWithTimeout } from "../utils/bodyTimeout.js";
import { MAX_PROVIDER_BODY_BYTES, RESPONSE_BODY_TIMEOUT_MS } from "../config/runtimeConfig.js";
import { createHash } from "node:crypto";
import { isString } from "../../src/shared/utils/typeChecks.js";
import { promptqlCookieProfile } from "../providers/registry/promptql.js";
import { BaseExecutor } from "./base.js";
import { cancelDiscardedResponse, createExecutorSender, isRefusedRedirect, unpatchedGlobalFetch, withBillableDispatch } from "./sendRequest.js";
import { settleProviderAttemptDispatch } from "../services/providerAttemptContext.js";
import { isQuotaDispatchUnavailable } from "../services/quota/dispatch.js";

const GQL = "https://data.prompt.ql.app/promptql/playground-v2-hge/v1/graphql";
const { origin: ORIGIN, validationProbe: { url: REFRESH } } = promptqlCookieProfile;
const MODEL_QUERY = `query FetchLlmConfigs { llm_config(where: {deleted_at: {_is_null: true}}, order_by: {display_label: asc}) { id display_label model_reference model_id } }`;
const START = `mutation StartThreadRoomless($message: String!, $projectId: String!, $timezone: String!, $uploads: [UserUploadInput!], $agentResponseConfig: String) { start_thread(message: $message, projectId: $projectId, timezone: $timezone, roomless: true, uploads: $uploads, agentResponseConfig: $agentResponseConfig) { thread_id thread_events { thread_event_id } } }`;
const START_MODEL = `mutation StartThreadWithModel($message: String!, $projectId: String!, $timezone: String!, $llmConfigId: String!, $uploads: [UserUploadInput!], $agentResponseConfig: String) { start_thread(message: $message, projectId: $projectId, timezone: $timezone, llmConfigId: $llmConfigId, roomless: true, uploads: $uploads, agentResponseConfig: $agentResponseConfig) { thread_id thread_events { thread_event_id } } }`;
const SEND = `mutation SendThreadMessage($message: String!, $timezone: String!, $threadId: String!, $uploads: [UserUploadInput!], $agentResponseConfig: String) { send_thread_message(threadId: $threadId, timezone: $timezone, message: $message, uploads: $uploads, agentResponseConfig: $agentResponseConfig) { thread_event_id } }`;
const EVENTS = `query QueryThreadEvents($thread_id: uuid!, $after_event_id: bigint!) { thread_events(where: {thread_id: {_eq: $thread_id}, thread_event_id: {_gt: $after_event_id}}, order_by: {thread_event_id: asc}) { thread_event_id event_data } }`;

const SESSION_COOKIE = /(?:^|;\s*)next-auth\.session-token=([^;]+)/;
const normalizeToken = (value) => isString(value) ? value.replace(/^Bearer\s+/i, "").trim() : "";
const projectClaim = (payload) => payload["https://promptql.hasura.io"]?.["x-hasura-project-id"];
function jwtPayload(token) {
  try { return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()) || {}; }
  catch { return {}; }
}

export function promptQlSessionRequest(cookie, projectId, signal) {
  return {
    method: "POST",
    headers: {
      accept: "*/*",
      origin: ORIGIN,
      referer: `${ORIGIN}/`,
      cookie,
      ...(projectId ? { "x-hasura-project-id": projectId } : null),
    },
    redirect: "manual",
    signal,
  };
}

export function isPromptQlSessionError(status) {
  return (status >= 300 && status < 400) || status === 401 || status === 403;
}

const sessionError = (message = "PromptQL session expired or invalid. Re-import your playground session.") =>
  Object.assign(new Error(message), { status: 401 });

const readBody = (response, signal) => readBodyWithTimeout(response, { signal, maxBytes: MAX_PROVIDER_BODY_BYTES, timeoutMs: RESPONSE_BODY_TIMEOUT_MS });

/** Read only a chat-capable token from the bounded session exchange response. */
export async function readPromptQlExchange(response, expectedProjectId, signal) {
  const raw = (await readBody(response, signal)).trim();
  let result;
  try { result = JSON.parse(raw); } catch { result = raw; }
  const token = normalizeToken(isString(result) ? result : result?.token || result?.accessToken || result?.access_token || result?.jwt);
  const claims = jwtPayload(token);
  const hasuraProjectId = projectClaim(claims);
  const claimedProjectId = hasuraProjectId || claims.projectId || claims.project_id;
  if (!(hasuraProjectId || claims.iss === "enrich-token" || claims.aud === "promptql.hasura.io") ||
      (expectedProjectId && claimedProjectId && expectedProjectId !== claimedProjectId) ||
      (claims.exp && claims.exp * 1000 <= Date.now())) {
    throw sessionError("PromptQL did not return a usable playground enrich-token. Re-import your session or provide its enrich-token.");
  }
  const projectId = expectedProjectId || claimedProjectId;
  if (!projectId) throw sessionError("PromptQL session did not resolve a playground project ID.");
  return { token, projectId };
}

export function readPromptQlCredentials(credentials) {
  const ps = credentials?.providerSpecificData || {};
  const apiKey = isString(credentials?.apiKey) ? credentials.apiKey : "";
  const session = apiKey.match(SESSION_COOKIE);
  const cookie = session ? apiKey : String(ps.cookie || ps.sessionCookie || "");
  const sessionHash = cookie ? createHash("sha256").update(cookie).digest("hex") : "";
  // Replacing the imported cookie invalidates the cached project and encrypted token.
  const cached = Boolean(sessionHash && ps.promptqlSessionHash === sessionHash);
  const token = normalizeToken((cached ? credentials.accessToken : "") || ps.token || ps.jwt || (session || apiKey.includes("=") ? "" : apiKey));
  const claims = jwtPayload(token);
  const sessionClaims = jwtPayload(cookie.match(SESSION_COOKIE)?.[1] || "");
  const projectId = String(ps.projectId || ps.project_id || projectClaim(claims) ||
    (cached ? ps.promptqlSessionProjectId : "") || projectClaim(sessionClaims) ||
    sessionClaims.projectId || sessionClaims.project_id || "").trim();
  return { token, projectId, cookie, sessionHash };
}

function isPlainRecord(value) { return value !== null && Object.getPrototypeOf(value) === Object.prototype; }
function error(status, message, body, uncertain = false) { return { claudeRequestScoped: uncertain, response: new Response(JSON.stringify({ error: { message, type: "upstream_error", code: uncertain ? "upstream_outcome_unknown" : `HTTP_${status}` } }), { status, headers: { "content-type": "application/json" } }), url: GQL, headers: {}, transformedBody: body }; }
function eventText(v) {
  let out = "";
  const walk = (x) => { if (!x) return; if (Array.isArray(x)) return x.forEach(walk); if (!isPlainRecord(x)) { try { walk(JSON.parse(String(x))); } catch {} return; } for (const [k, val] of Object.entries(x)) { if (["text", "content", "message"].includes(k) && val && !isPlainRecord(val) && !Array.isArray(val)) out += String(val); else if (isPlainRecord(val) || Array.isArray(val)) walk(val); } };
  walk(v); return out;
}
function response(content, model, stream) {
  const id = `chatcmpl-pql-${crypto.randomUUID()}`, created = Math.floor(Date.now() / 1000);
  if (!stream) return new Response(JSON.stringify({ id, object: "chat.completion", created, model, choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] }), { headers: { "content-type": "application/json" } });
  const enc = new TextEncoder(), chunks = [{ delta: { role: "assistant" }, finish_reason: null }, { delta: { content }, finish_reason: null }, { delta: {}, finish_reason: "stop" }];
  return new Response(new ReadableStream({ start(c) { for (const part of chunks) c.enqueue(enc.encode(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, ...part }] })}\n\n`)); c.enqueue(enc.encode("data: [DONE]\n\n")); c.close(); } }), { headers: { "content-type": "text/event-stream" } });
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason || new DOMException("Request aborted", "AbortError"));
    const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(timer); signal.removeEventListener("abort", onAbort); reject(signal.reason || new DOMException("Request aborted", "AbortError")); };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export class PromptQlExecutor extends BaseExecutor {
  constructor(deps = {}) { super("promptql", { id: "promptql", baseUrl: GQL }); this.fetch = deps.fetch ?? null; }
  async execute(input) {
    const sender = createExecutorSender(this, input, { observePatchedFetch: false });
    return withBillableDispatch(sender, (billed) => this.runThread(input, sender, billed));
  }

  async runThread(input, sender, billed) {
    const body = input.body || {};
    let { token, projectId, cookie, sessionHash } = readPromptQlCredentials(input.credentials);
    let sessionUpdate;
    const send = (url, init, options = { quotaBearing: false }) =>
      sender.sendRequest(url, { ...init, directFetch: this.fetch ?? unpatchedGlobalFetch() }, input.proxyOptions, options);
    // The mutation that posts the message is the only request that spends quota.
    let message = null;
    let uncertainWork = false;
    const sendMessage = async (url, init) => {
      await settleProviderAttemptDispatch(message, { reason: "fallback" });
      try {
        uncertainWork = true;
        message = billed(await send(url, init, { quotaBearing: true }));
        if (isPromptQlSessionError(message.status) || message.status === 429) uncertainWork = false;
      } catch (error) {
        if (isRefusedRedirect(error) || isQuotaDispatchUnavailable(error)) uncertainWork = false;
        throw isRefusedRedirect(error) ? sessionError() : error;
      }
      return message;
    };
    try {
      const expiresAt = Number(jwtPayload(token).exp) * 1000;
      if (cookie && (!token || !projectId || (expiresAt && expiresAt < Date.now() + 30000))) {
        const refreshed = await send(REFRESH, promptQlSessionRequest(cookie, projectId, input.signal));
        if (isPromptQlSessionError(refreshed.status) || refreshed.status === 400) { cancelDiscardedResponse(refreshed); throw sessionError(); }
        if (!refreshed.ok) { cancelDiscardedResponse(refreshed); throw Object.assign(new Error("PromptQL token exchange failed"), { status: refreshed.status }); }

        ({ token, projectId } = await readPromptQlExchange(refreshed, projectId, input.signal));
        sessionUpdate = { accessToken: token, promptqlSession: { promptqlSessionHash: sessionHash, promptqlSessionProjectId: projectId } };
      }
      const expiry = Number(jwtPayload(token).exp);
      if (!token || (expiry && expiry * 1000 <= Date.now())) throw sessionError();
      if (!projectId) return error(400, "Missing PromptQL projectId", body);
      const headers = { accept: "application/json", "content-type": "application/json", authorization: `Bearer ${token}`, origin: ORIGIN, referer: `${ORIGIN}/` };
      const gql = async (query, variables, operationName, dispatch = send) => {
        const request = { method: "POST", headers, body: JSON.stringify({ query, variables, operationName }), redirect: "manual", signal: input.signal };
        const r = await dispatch(GQL, request);
        if (isPromptQlSessionError(r.status)) { cancelDiscardedResponse(r); throw sessionError(); }
        if (r.status === 429) { cancelDiscardedResponse(r); throw Object.assign(new Error("PromptQL quota or rate limit exceeded"), { status: 429 }); }
        const j = JSON.parse(await readBody(r, input.signal));
        // GraphQL validation rejects this field before resolver execution. A generic
        // error, 5xx or unreadable 200 cannot prove that a message was not accepted.
        const unsupportedModel = operationName === "StartThreadWithModel" &&
          (r.status === 200 || r.status === 400) && !j.data && j.errors?.length &&
          j.errors.every((e) => /^Unknown argument "llmConfigId" on field "(?:Mutation\.)?start_thread"\.?$/.test(e.message || ""));
        if (dispatch === sendMessage && unsupportedModel) uncertainWork = false;
        if (!r.ok || j.errors?.length || !j.data) throw Object.assign(new Error("PromptQL GraphQL request failed"), { status: r.ok ? 502 : r.status, unsupportedModel });
        return j.data;
      };
      const persistSession = async () => {
        if (sessionUpdate && input.onCredentialsRefreshed) {
          try { await input.onCredentialsRefreshed(sessionUpdate); }
          catch { input.log?.warn?.("TOKEN", "Could not save PromptQL playground credentials"); }
        }
      };
      if (input.action === "models") {
        const models = (await gql(MODEL_QUERY, {}, "FetchLlmConfigs")).llm_config || [];
        await persistSession();
        return { models };
      }
      const msgs = Array.isArray(body.messages) ? body.messages : [], last = [...msgs].reverse().find((m) => m.role === "user");
      const text = Array.isArray(last?.content) ? last.content.map((part) => part.text || "").join("\n") : String(last?.content || "");
      if (!text.trim()) return error(400, "No user message found", body);
      const threadId = body.promptql_thread_id || input.clientHeaders?.["x-promptql-thread-id"];
      let thread;
      if (threadId) { await gql(SEND, { message: `<agent_mention /> ${text}`, timezone: "UTC", threadId, uploads: [], agentResponseConfig: "force_respond" }, "SendThreadMessage", sendMessage); thread = threadId; }
      else {
        const variables = { message: `<agent_mention /> ${text}`, projectId, timezone: "UTC", uploads: [], agentResponseConfig: "force_respond" };
        let started;
        const requested = String(input.model || body.model || "").replace(/^(promptql|pql)\//, "").toLowerCase();
        if (requested) {
          try {
            const catalog = await gql(MODEL_QUERY, {}, "FetchLlmConfigs");
            const selected = (catalog.llm_config || []).find((row) => [row.model_reference, row.model_id, row.id, row.display_label].some((name) => String(name || "").toLowerCase() === requested));
            if (selected?.id) started = await gql(START_MODEL, { ...variables, llmConfigId: selected.id }, "StartThreadWithModel", sendMessage);
          } catch (err) {
            if (uncertainWork || (message && !err.unsupportedModel) || err.status === 401 || err.status === 429 || isQuotaDispatchUnavailable(err)) throw err;
            // Catalog setup can choose the default before any message is sent.
            // After a send, only a proven validation refusal permits an alternative.
          }
        }
        if (!started) started = await gql(START, variables, "StartThreadRoomless", sendMessage);
        thread = started.start_thread.thread_id;
      }
      let cursor = "0", answer = "", completed = false;
      for (let i = 0; i < 150; i++) {
        if (input.signal?.aborted) throw input.signal.reason || new DOMException("Request aborted", "AbortError");
        const data = await gql(EVENTS, { thread_id: thread, after_event_id: cursor }, "QueryThreadEvents");
        if (!Array.isArray(data.thread_events)) throw new Error("PromptQL returned invalid events");
        for (const ev of data.thread_events) { cursor = String(ev.thread_event_id); answer = eventText(ev.event_data) || answer; }
        if (answer && /final_response_sent|final_response|AgentMessage/i.test(JSON.stringify(data.thread_events))) { completed = true; break; }
        await sleep(1200, input.signal);
      }
      if (!completed) throw new Error("PromptQL returned no assistant message before timeout");
      await persistSession();
      return { response: response(answer, input.model || body.model || "promptql-default", input.stream ?? body.stream), url: GQL, headers: { "X-PromptQL-Thread-Id": thread }, transformedBody: body };
    } catch (e) {
      if (input.signal?.aborted) {
        if (e?.name === "AbortError") throw e;
        throw new DOMException("Request aborted", "AbortError");
      }
      if (isQuotaDispatchUnavailable(e)) throw e;
      const status = e.status || (/expired|unauthorized|JWT/i.test(e.message) ? 401 : /quota|rate limit|429/i.test(e.message) ? 429 : 502);
      // The trusted request-scoped flag crosses chatCore and stops same-account,
      // sibling and outer transient replay after possibly billable work (#2034).
      const message = uncertainWork ? "PromptQL message outcome is unknown; check the playground before retrying." :
        status === 401 ? "PromptQL session expired or invalid. Re-import your playground session." :
        status === 429 ? "PromptQL quota or rate limit exceeded" : "PromptQL request failed";
      return error(uncertainWork ? 502 : status, message, body, uncertainWork);
    }
  }
}
