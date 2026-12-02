/**
 * #2820: the Z.ai Web session token travels only in the Authorization header,
 * never in the completion request URL. Real executor and shared sender; only the
 * physical transport is mocked. Every token and proof here is synthetic, so this
 * says nothing about what the live chat.z.ai service accepts.
 */
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const wire = vi.hoisted(() => ({ calls: [], reply: null }));
vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => ({
  ...(await importOriginal()),
  proxyAwareFetch: vi.fn(async (url, init, proxy) => {
    wire.calls.push({ url: String(url), init, proxy });
    if (init.signal.aborted) throw init.signal.reason;
    return wire.reply(String(url), init);
  }),
}));
vi.mock("@/lib/network/connectionProxy", () => ({ resolveConnectionProxyConfig: vi.fn(async () => ({})) }));
vi.mock("@/lib/usageDb.js", () => ({ trackPendingRequest: vi.fn(), finishActiveSession: vi.fn(), appendRequestLog: vi.fn(async () => {}), saveRequestDetail: vi.fn(async () => {}), saveRequestUsage: vi.fn(async () => {}) }));

import { ZaiWebExecutor } from "../../open-sse/executors/zai-web.js";

const ORIGIN = "https://chat.z.ai";
const NOW = Date.UTC(2026, 0, 2, 3, 4, 5, 678);
const USER_ID = "synthetic-user-2820";
const TOKEN_PARTS = ["syntheticheader2820", Buffer.from(JSON.stringify({ id: USER_ID })).toString("base64url"), "syntheticsignature2820"];
const TOKEN = TOKEN_PARTS.join(".");
const PROOF = "synthetic-proof-2820";
const PROMPT = "synthetic prompt";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const sse = (text = `data: ${JSON.stringify({ data: { phase: "thinking", delta_content: "reason" } })}\n\ndata: ${JSON.stringify({ data: { phase: "answer", delta_content: "hello" } })}\n\ndata: [DONE]\n\n`) => new Response(text, { headers: { "content-type": "text/event-stream" } });
const answerWith = (completion) => (url, init) => (url === `${ORIGIN}/api/v1/chats/new` ? Response.json({ id: "synthetic-chat" }) : completion(url, init));
const messages = [{ role: "user", content: PROMPT }];
const run = (extra = {}) => new ZaiWebExecutor().execute({
  model: "glm-5.3",
  stream: false,
  credentials: { connectionId: "synthetic-2820", providerSpecificData: { token: TOKEN } },
  body: { messages, captcha_verify_param: PROOF },
  ...extra,
});

/** Fails if the text, raw or percent/form-decoded, carries the token, one of its segments, or a bearer scheme. */
const expectNoCredential = (value) => {
  const raw = String(value);
  for (const text of [raw, decodeURIComponent(raw.replace(/\+/g, " "))]) {
    for (const secret of [TOKEN, ...TOKEN_PARTS]) expect(text).not.toContain(secret);
    expect(text).not.toMatch(/bearer\s+(?!\[REDACTED\])/i);
  }
};

/** Every physical URL and non-Authorization header is credential-free; Authorization stays intact. */
const expectHeaderOnlyCredential = () => {
  for (const call of wire.calls) {
    expectNoCredential(call.url);
    const url = new URL(call.url);
    expect(url.searchParams.has("token")).toBe(false);
    expect([url.username, url.password, url.hash]).toEqual(["", "", ""]);
    const { Authorization, ...others } = call.init.headers;
    expect(Authorization).toBe(`Bearer ${TOKEN}`);
    expect(others.Referer).toBe(`${ORIGIN}/`);
    expectNoCredential(JSON.stringify(others));
    expectNoCredential(call.init.body);
    expect(call.init.redirect).toBe("manual");
  }
};

/** The executor result that callers log or persist. */
const expectCleanResult = async (result) => {
  expect(result.url.startsWith(`${ORIGIN}/api/`)).toBe(true);
  expect(result.url).not.toContain("?");
  expectNoCredential(JSON.stringify({ url: result.url, headers: result.headers, transformedBody: result.transformedBody }));
  expect(JSON.stringify(result.transformedBody)).not.toContain(PROOF);
  expectNoCredential(result.response.url);
  expectNoCredential(JSON.stringify([...result.response.headers]));
  expectNoCredential(await result.response.clone().text());
};

const paths = () => wire.calls.map((call) => new URL(call.url).pathname);
const ONE_COMPLETION = ["/api/v1/chats/new", "/api/v2/chat/completions"];

let logged;
beforeEach(() => {
  wire.calls = [];
  wire.reply = answerWith(() => sse());
  logged = ["debug", "info", "log", "warn", "error"].map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("unexpected global fetch"); }));
});
afterEach(() => {
  for (const spy of logged) for (const args of spy.mock.calls) expectNoCredential(args.map((arg) => String(arg?.stack ?? JSON.stringify(arg))).join(" ").replace(/%/g, "%25"));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Z.ai Web completion URL carries no session token (#2820)", () => {
  it("keeps the fingerprint query, signature, headers and payload while the token stays in Authorization", async () => {
    const result = await run();
    expect(paths()).toEqual(ONE_COMPLETION);
    expectHeaderOnlyCredential();

    const completion = wire.calls[1];
    const url = new URL(completion.url);
    expect(url.origin).toBe(ORIGIN);
    const query = Object.fromEntries(url.searchParams);
    const { requestId, user_agent: userAgent, ...fingerprint } = query;
    expect(requestId).toMatch(UUID);
    expect(userAgent).toBe(completion.init.headers["User-Agent"]);
    expect(fingerprint).toEqual({
      timestamp: String(NOW), user_id: USER_ID, version: "0.0.1", platform: "web", language: "en-US", languages: "en-US,en", timezone: "UTC", cookie_enabled: "true",
      screen_width: "1280", screen_height: "800", screen_resolution: "1280x800", viewport_height: "800", viewport_width: "1280", viewport_size: "1280x800", color_depth: "24", pixel_ratio: "1",
      current_url: `${ORIGIN}/`, pathname: "/", host: "chat.z.ai", hostname: "chat.z.ai", protocol: "https:", title: "Z.ai - Advanced AI Chatbot", timezone_offset: "0",
      local_time: new Date(NOW).toISOString(), utc_time: new Date(NOW).toUTCString(), signature_timestamp: String(NOW),
    });
    expect([...url.searchParams.keys()]).toHaveLength(Object.keys(query).length);

    const key = createHmac("sha256", "key-@@@@)))()((9))-xxxx&&&%%%%%").update(String(Math.floor(NOW / 300000))).digest("hex");
    const signed = `requestId,${requestId},timestamp,${NOW},user_id,${USER_ID}|${Buffer.from(PROMPT).toString("base64")}|${NOW}`;
    expect(completion.init.method).toBe("POST");
    expect(completion.init.headers).toMatchObject({
      "Content-Type": "application/json", Accept: "text/event-stream", Origin: ORIGIN, "X-FE-Version": "prod-fe-1.1.92",
      "X-Signature": createHmac("sha256", key).update(signed).digest("hex"),
    });

    const chat = JSON.parse(wire.calls[0].init.body);
    const payload = JSON.parse(completion.init.body);
    expect(payload).toEqual({
      captcha_verify_param: PROOF, stream: true, model: "glm-5.3", messages, signature_prompt: PROMPT, params: {}, extra: {},
      features: { preview_mode: true, enable_thinking: true }, variables: {}, chat_id: "synthetic-chat", id: expect.stringMatching(UUID),
      current_user_message_id: chat.chat.history.currentId, current_user_message_parent_id: null, background_tasks: { title_generation: true, tags_generation: true },
    });

    expect(result.response.status).toBe(200);
    expect(result.claudeRequestScoped).toBe(false);
    expect(result.headers).toEqual({ Authorization: "Bearer [REDACTED]" });
    expect(result.url).toBe(`${ORIGIN}/api/v2/chat/completions`);
    expect((await result.response.clone().json()).choices[0]).toEqual({ index: 0, message: { role: "assistant", content: "hello", reasoning_content: "reason" }, finish_reason: "stop" });
    await expectCleanResult(result);
  });

  it("returns the same buffered SSE terminals for a streaming caller", async () => {
    const result = await run({ stream: true });
    expect(result.response.status).toBe(200);
    const text = await result.response.clone().text();
    expect(text).toContain('"reasoning_content":"reason"');
    expect(text).toContain('"content":"hello"');
    expect(text).toContain('"finish_reason":"stop"');
    expect(text.endsWith("data: [DONE]\n\n")).toBe(true);
    expect(paths()).toEqual(ONE_COMPLETION);
    expectHeaderOnlyCredential();
    await expectCleanResult(result);
  });

  it.each([
    ["an expired session", 401, () => new Response("expired", { status: 401 })],
    ["an exhausted quota", 429, () => new Response("quota", { status: 429 })],
    ["an upstream failure", 500, () => new Response("broken", { status: 500 })],
    ["a redirect", 401, () => new Response(null, { status: 307, headers: { location: "https://other.invalid" } })],
    ["a transport error quoting the request", 502, (url, init) => { throw new Error(`socket closed ${url} ${init.headers.Authorization}`); }],
    ["a truncated stream", 502, () => sse('data: {"data":{"delta_content":"partial"}}\n\n')],
    ["a non-stream reply", 502, () => Response.json({ detail: "accepted" })],
  ])("sends one completion and no replay after %s", async (_name, status, completion) => {
    wire.reply = answerWith(completion);
    const result = await run();
    expect(result.response.status).toBe(status);
    expect(result.claudeRequestScoped).toBe(true);
    expect(paths()).toEqual(ONE_COMPLETION);
    expectHeaderOnlyCredential();
    await expectCleanResult(result);
  });

  it("leaves a setup failure open to fallback without sending a completion", async () => {
    wire.reply = (url, init) => { throw new Error(`socket closed ${url} ${init.headers.Authorization}`); };
    const result = await run();
    expect(result.response.status).toBe(502);
    expect(result.claudeRequestScoped).toBe(false);
    expect(paths()).toEqual(["/api/v1/chats/new"]);
    expectHeaderOnlyCredential();
    await expectCleanResult(result);
  });

  it("honors a caller abort after the completion was accepted, without replay", async () => {
    const controller = new AbortController();
    wire.reply = answerWith(() => new Response(new ReadableStream({ start() { queueMicrotask(() => controller.abort()); } }), { headers: { "content-type": "text/event-stream" } }));
    const error = await run({ signal: controller.signal }).then(() => null, (reason) => reason);
    expect(error?.name).toBe("AbortError");
    expectNoCredential(String(error.stack ?? error.message));
    expect(paths()).toEqual(ONE_COMPLETION);
    expectHeaderOnlyCredential();
  });
});
