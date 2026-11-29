import { afterEach, expect, it, vi } from "vitest";
import { ChatGptWebHttpExecutor, __resetChatGptWebCachesForTesting } from "../../open-sse/executors/chatgpt-web-http.js";
import { __setTlsFetchOverrideForTesting } from "../../open-sse/services/chatgptTlsClient.js";
import { getChatGptImage, __resetChatGptImageCacheForTesting } from "../../open-sse/services/chatgptImageCache.js";

const RAW = ["file-abcdefghijklmnop_-12", "file_000000001234567890abcdef12345678"];
const CDN = "https://files.oaiusercontent.com/output?sig=private-query";
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const reply = (value, type = "application/json", status = 200) => ({ status, headers: new Headers({ "content-type": type }), text: typeof value === "string" ? value : JSON.stringify(value), body: null });
const isImageDownload = call => call.byteResponse && new Headers(call.headers).get("accept")?.startsWith("image/");
const message = (parts, role = "tool") => ({ id: "image-final", author: { role }, metadata: { image_gen_task_id: "task" }, content: { content_type: "multimodal_text", parts }, status: "finished_successfully" });

afterEach(() => { __setTlsFetchOverrideForTesting(null); __resetChatGptWebCachesForTesting(); __resetChatGptImageCacheForTesting(); vi.unstubAllGlobals(); });

// Same closed TLS override interface as the existing #7357 fake provider.
async function run({ parts = [], role = "assistant", document, binary, signal, initialMessage, binaryError, repeat = false } = {}) {
  __resetChatGptWebCachesForTesting();
  const calls = [];
  const logs = [];
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("direct fetch forbidden"); }));
  vi.stubGlobal("WebSocket", class { constructor() { queueMicrotask(() => this.onclose?.()); } close() {} });
  __setTlsFetchOverrideForTesting(async (url, opts) => {
    const u = String(url); calls.push({ url: u, ...opts });
    if (u === "https://chatgpt.com/" || u === "https://chatgpt.com") return reply("<html data-build='test'></html>", "text/html");
    if (u.includes("/api/auth/session")) return reply({ accessToken: "test-bearer", expires: new Date(Date.now() + 3600000).toISOString(), user: { id: "test" } });
    if (u.includes("/sentinel/chat-requirements")) return reply({ token: "test", proofofwork: { required: false } });
    if (u.endsWith("/backend-api/f/conversation") || u.endsWith("/backend-api/conversation")) {
      const m = initialMessage ?? { ...message(parts, role), metadata: document ? { image_gen_task_id: "task" } : {} };
      return reply(`data: ${JSON.stringify({ conversation_id: "conv-5324", message: m })}\n\n${repeat ? `data: ${JSON.stringify({ conversation_id: "conv-5324", message: m })}\n\n` : ""}data: [DONE]\n\n`, "text/event-stream");
    }
    if (u.includes("/celsius/ws/user")) return reply({}, "application/json", 404);
    if (u.endsWith("/backend-api/conversation/conv-5324")) return reply(document ?? {});
    if (/\/files\/[^/]+\/download$/.test(u)) return reply({ download_url: `https://chatgpt.com/backend-api/estuary/content?id=${u.split("/files/")[1].split("/")[0]}` });
    if (u.includes("/register-websocket")) return reply({}, "application/json", 404);
    if (opts.byteResponse) {
      if (binaryError) throw new Error("private-query test-bearer session-secret");
      return binary ? binary(u, opts) : reply(`data:image/png;base64,${PNG.toString("base64")}`, "image/png");
    }
    throw new Error("unexpected closed fixture request");
  });
  const result = await new ChatGptWebHttpExecutor().execute({ model: "gpt-5.5", body: { messages: [{ role: "user", content: "generate an image of a kitten" }] }, stream: false, credentials: { apiKey: "session-secret" }, apiKeyId: "owner-api-key", connectionId: "owner-connection", proxyOptions: { enabled: true, url: "http://selected-proxy:8080", strictProxy: true }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(500)]) : AbortSignal.timeout(500), log: { warn: (...args) => logs.push(args.join(" ")), debug: (...args) => logs.push(args.join(" ")) } });
  const json = await result.response.json();
  const ids = [...String(json.choices?.[0]?.message?.content ?? "").matchAll(/\/v1\/chatgpt-web\/image\/([a-f0-9]+)/g)].map(m => m[1]);
  expect(calls.filter(c => c.method === "POST" && /\/conversation$/.test(c.url))).toHaveLength(1);
  expect(globalThis.fetch).not.toHaveBeenCalled();
  expect(calls.every(c => c.proxyUrl === "http://selected-proxy:8080")).toBe(true);
  return { json, ids, calls, logs };
}

it.each(RAW)("resolves raw image-context id %s through public HTTP executor", async id => {
  const result = await run({ document: { mapping: { output: { message: message([`Generated ${id}`]) } } }, initialMessage: message([]) });
  expect(result.ids).toHaveLength(1);
  expect(getChatGptImage(result.ids[0]).bytes).toEqual(PNG);
  expect(getChatGptImage(result.ids[0]).context).toEqual({ conversationId: "conv-5324", parentMessageId: "image-final", owner: { apiKeyId: "owner-api-key", connectionId: "owner-connection" } });
  expect(result.calls.some(c => c.url.includes(`/files/${id}/download`))).toBe(true);
});

it("downloads attachment-only URLs from the conversation document without file lookup", async () => {
  const result = await run({ document: { attachments: [{ download_url: CDN }] }, initialMessage: message([]) });
  expect(result.ids).toHaveLength(1);
  expect(getChatGptImage(result.ids[0]).bytes).toEqual(PNG);
  expect(result.calls.some(c => /\/files\//.test(c.url))).toBe(false);
  const binary = result.calls.find(isImageDownload);
  for (const name of ["authorization", "cookie", "chatgpt-account-id", "oai-device-id", "oai-session-id"]) expect(new Headers(binary.headers).has(name), `${name} on ${new URL(binary.url).hostname}`).toBe(false);
});

it("deduplicates multiple raw and direct assets across repeated output", async () => {
  const parts = [RAW.join(" "), { download_url: CDN }, { download_url: CDN }];
  const result = await run({ initialMessage: message(parts), repeat: true });
  expect(result.ids).toHaveLength(3);
  expect(result.calls.filter(isImageDownload)).toHaveLength(3);
  expect(new Headers(result.calls.find(c => isImageDownload(c) && c.url.startsWith("https://chatgpt.com")).headers).get("authorization")).toBe("Bearer test-bearer");
});

it.each(["file_upload", "file_upload_123", ...RAW])("ignores placeholder/user echo %s", async id => {
  const result = await run({ parts: [id, { content_type: "image_asset_pointer", asset_pointer: `file-service://${id}` }], role: "user" });
  expect(result.ids).toEqual([]);
  expect(result.calls.some(c => isImageDownload(c) || /\/files\//.test(c.url))).toBe(false);
});

it.each(["http://chatgpt.com/x", "https://127.0.0.1/x", "https://foreign.example/x", "https://chatgpt.com.evil.example/x", "https://user:pass@chatgpt.com/x", "https://chatgpt.com:8443/x", "not a URL"])("rejects unsafe direct URL %s", async url => {
  const result = await run({ initialMessage: message([{ download_url: url }]) });
  expect(result.ids).toEqual([]);
  expect(result.calls.some(isImageDownload)).toBe(false);
});

it.each(["forbidden", "nonimage", "oversize", "redirect", "network", "cancel"])("fails honestly on %s without replay or secrets", async kind => {
  const controller = new AbortController();
  const result = await run({ initialMessage: message([{ download_url: CDN }]), signal: controller.signal, binaryError: kind === "network", binary: () => {
    if (kind === "cancel") controller.abort();
    if (kind === "redirect") return { ...reply("", "text/plain", 302), headers: new Headers({ location: "https://foreign.example/private?sig=private-query" }) };
    if (kind === "forbidden") return reply("private-query test-bearer", "text/html", 403);
    if (kind === "nonimage") return reply("<html>not image</html>", "text/html");
    if (kind === "oversize") return reply(`data:image/png;base64,${Buffer.alloc(8 * 1024 * 1024 + 1).toString("base64")}`, "image/png");
    return reply(`data:image/png;base64,${PNG.toString("base64")}`, "image/png");
  } });
  expect(result.ids).toEqual([]);
  expect(result.json.x_image_resolution_failed).toBe(true);
  expect(result.json.usage?.completion_tokens ?? 0).toBe(0);
  expect(result.calls.filter(isImageDownload)).toHaveLength(1);
  expect(result.calls.some(c => c.url.includes("foreign.example"))).toBe(false);
  expect(result.logs.join(" ")).not.toMatch(/private-query|test-bearer|session-secret/);
});

it.each(RAW)("ignores an id merely echoed in ordinary assistant text: %s", async id => {
  const m = { ...message([id], "assistant"), metadata: {}, content: { content_type: "text", parts: [id] } };
  const result = await run({ initialMessage: m });
  expect(result.ids).toEqual([]);
  expect(result.calls.some(isImageDownload)).toBe(false);
  expect(result.calls.some(c => /\/files\//.test(c.url))).toBe(false);
});

it("does not download upload placeholders from image tool text or parts", async () => {
  const result = await run({ initialMessage: message(["file_upload file_upload_123", { content_type: "image_asset_pointer", asset_pointer: "file-service://file_upload_123" }]) });
  expect(result.ids).toEqual([]);
  expect(result.calls.some(isImageDownload)).toBe(false);
  expect(result.calls.some(c => /\/files\//.test(c.url))).toBe(false);
});
