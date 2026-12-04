import crypto from "node:crypto";
import { BaseExecutor } from "./base.js";
import { abortable, createExecutorSender, requestAbortError, withBillableDispatch } from "./sendRequest.js";
import { tlsFetchLMArena } from "../services/lmarenaTlsClient.js";
import { runWithTlsProxyOptions } from "../services/tlsClientBase.js";
import { isString } from "../../src/shared/utils/typeChecks.js";
import { lmarenaChatRefusalResponse, resolveLmarenaChatModel } from "../services/providerParity/native-lmarena-chat-catalog/resolver.js";

const URL = "https://arena.ai/nextjs-api/stream/create-evaluation";
function cookieOf(c) { return c?.cookie || c?.apiKey || c?.providerSpecificData?.cookie || ""; }
const error = (status, message) => Response.json({ error: { message, type: status === 401 || status === 403 ? "authentication_error" : "provider_error" } }, { status });
export async function validateLmarenaSession(credentials, fetcher = tlsFetchLMArena) {
  const cookie = cookieOf(credentials); if (!cookie) return { valid: false, status: null, error: "Arena session cookie is required" };
  const result = await fetcher(URL, { method: "GET", headers: { Cookie: cookie, Accept: "application/json" }, redirect: "manual", stream: false });
  const status = result.status;
  if ((status >= 300 && status < 400) || status === 401 || status === 403) return { valid: false, status, error: "Arena session expired" };
  // A 405 from the live endpoint confirms the host and route; authenticated
  // chat calls remain the definitive session check because Arena has no whoami API.
  if (status === 405 || (status >= 200 && status < 300)) return { valid: true, status };
  return { valid: false, status, error: `Arena validation failed (HTTP ${status})` };
}
function prompt(messages) { return (messages || []).map((m) => `${m.role || "user"}: ${isString(m.content) ? m.content : JSON.stringify(m.content || "")}`).join("\n"); }
function upstreamBody(arenaModelId, messages, body) { const request = { id: crypto.randomUUID(), mode: "direct-battle", modelAId: arenaModelId, userMessageId: crypto.randomUUID(), modelAMessageId: crypto.randomUUID(), userMessage: { content: prompt(messages), experimental_attachments: [], metadata: {} }, modality: "chat" }; const recaptcha = body?.providerSpecificData?.recaptchaV3Token; if (isString(recaptcha) && recaptcha) request.recaptchaV3Token = recaptcha; return request; }
function openAIStream(source, model) {
  if (!source) return null; const reader = source.getReader(); const decoder = new TextDecoder();
  return new ReadableStream({ async pull(controller) { const { value, done } = await reader.read(); if (done) { controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n")); controller.close(); return; } const raw = decoder.decode(value, { stream: true }); for (const line of raw.split(/\r?\n/)) { const d = line.replace(/^data:\s*/, ""); if (!d || d === "[DONE]") continue; let content, usage; try { const parsed = JSON.parse(d); content = parsed.text ?? parsed.delta?.text ?? parsed.content ?? parsed.message?.content; usage = parsed.usage; } catch { content = d; } const chunk = usage ? { id: "lmarena", object: "chat.completion.chunk", model, choices: [], usage } : { id: "lmarena", object: "chat.completion.chunk", model, choices: [{ index: 0, delta: { content: isString(content) ? content : "" }, finish_reason: null }] }; if (isString(content) && content || usage) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`)); } }, cancel(reason) { return reader.cancel(reason); } });
}
export class LmarenaExecutor extends BaseExecutor {
  constructor(config = {}) { super("lmarena", { baseUrl: URL, ...config }); }
  buildUrl() { return URL; }
  async execute(input) {
    if (input.signal?.aborted) throw requestAbortError(input.signal.reason);
    const sender = createExecutorSender(this, input, { observePatchedFetch: false });
    // The TLS client resolves its proxy from this scope, not from the send.
    return runWithTlsProxyOptions(input.proxyOptions, () =>
      withBillableDispatch(sender, (billed) => this.runChat(input, sender, billed)));
  }

  async runChat(input, sender, billed) {
    const { model, body, stream, credentials, signal } = input;
    // Resolve the Arena UUID before the cookie is read; a refused name is never sent.
    const resolved = resolveLmarenaChatModel(model);
    if (!resolved.ok) return { response: lmarenaChatRefusalResponse(resolved), url: URL, headers: {}, transformedBody: null };
    const cookie = cookieOf(credentials);
    if (!cookie) return { response: error(401, "Arena session cookie is missing"), url: URL, headers: {}, transformedBody: null };
    const headers = { "Content-Type": "application/json", Accept: "text/event-stream", Origin: "https://arena.ai", Referer: "https://arena.ai/", Cookie: cookie };
    const request = { method: "POST", headers, body: JSON.stringify(upstreamBody(resolved.arenaModelId, body?.messages, credentials)), stream: !!stream, sameOriginRedirects: true };
    // The browser-TLS client is the transport. A streamed call answers at the first
    // bytes. A buffered call answers with the whole reply, which the client's own
    // timeout bounds, so the send itself stands in for response headers.
    const sent = billed(await sender.sendRequest(URL, { signal }, input.proxyOptions, {
      transport: stream ?
        (options) => tlsFetchLMArena(URL, { ...request, signal: options.signal }) :
        () => ({ reply: tlsFetchLMArena(URL, { ...request, signal }) })
    }));
    const result = stream ? sent : await abortable(sent.reply, signal);
    if (result.status >= 400) return { response: error(result.status, result.text || `Arena returned HTTP ${result.status}`), url: URL, headers, transformedBody: body };
    const upstream = new Response(result.text || "", { status: result.status, headers: { "content-type": "text/event-stream" } });
    if (stream) return { response: new Response(openAIStream(result.body || result.response?.body || upstream.body, model), { status: 200, headers: { "content-type": "text/event-stream" } }), url: URL, headers, transformedBody: body };
    const text = result.text || await upstream.text(); let usage;
    const answer = text.split(/\r?\n/).map((line) => line.replace(/^data:\s*/, "")).filter(Boolean).map((line) => { try { const x = JSON.parse(line); if (x.usage) usage = x.usage; return x.text ?? x.delta?.text ?? x.content ?? ""; } catch { return ""; } }).join("");
    const completion = { id: "lmarena", object: "chat.completion", model, choices: [{ index: 0, message: { role: "assistant", content: answer }, finish_reason: "stop" }] };
    if (usage) completion.usage = usage;
    return { response: Response.json(completion), url: URL, headers, transformedBody: body };
  }
}
export { URL as LMARENA_CHAT_URL };
