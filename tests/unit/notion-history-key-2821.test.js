/**
 * The Notion Web thread cache must key an unlabelled conversation by its whole
 * structured history, inside the caller's scope (#2821). Every fixture is
 * synthetic and the physical transport is mocked: nothing reaches Notion.
 */
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => ({ ...(await importOriginal()), proxyAwareFetch: fetchMock }));

import { NotionWebExecutor } from "../../open-sse/executors/notion-web.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PREFIX = "synthetic shared prefix ".repeat(8).slice(0, 100);
const executor = new NotionWebExecutor();
const user = (content) => ({ role: "user", content });
const cookieFor = ({ userCookie = "notion_user_id=user-a", space = "space-a" } = {}) => `token_v2=synthetic-token; space_id=${space}; ${userCookie}`;

// The thread cache is module-global, so every test gets its own connection.
let scope;
let sequence = 0;

beforeEach(() => {
  sequence += 1;
  scope = { apiKeyId: "key-a", connectionId: `connection-${sequence}` };
  fetchMock.mockImplementation(async (url) => String(url).endsWith("/getAvailableModels") ?
    new Response(JSON.stringify({ models: [{ model: "synthetic-model" }] })) :
    new Response('{"value":{"text":"synthetic answer"}}\n'));
});
afterEach(() => {
  vi.restoreAllMocks();
  fetchMock.mockReset();
});

/** Run one completion and return the inference payload that reached the transport. */
async function send(messages, { cookie = cookieFor(), apiKeyId = scope.apiKeyId, connectionId = scope.connectionId, label, headerLabel } = {}) {
  const result = await executor.execute({
    model: "notion-web/synthetic-model",
    body: { model: "notion-web/synthetic-model", messages, ...(label ? { notion_thread_id: label } : null) },
    credentials: { apiKey: cookie, connectionId },
    apiKeyId,
    ...(headerLabel ? { clientHeaders: { "x-notion-thread-id": headerLabel } } : null),
  });
  expect(result.response.status).toBe(200);
  const [, init] = fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/runInferenceTranscript")).at(-1);
  const payload = JSON.parse(init.body);
  expect(payload.threadId).toMatch(UUID);
  expect(result.response.headers.get("x-notion-thread-id")).toBe(payload.threadId);
  return payload;
}

function expectNewThread(next, previous) {
  expect(next.threadId).not.toBe(previous.threadId);
  expect(next).toMatchObject({ createThread: true, isPartialTranscript: false });
}

function expectContinued(next, previous) {
  expect(next.threadId).toBe(previous.threadId);
  expect(next).toMatchObject({ createThread: false, isPartialTranscript: true });
}

describe("Notion Web implicit thread key", () => {
  it("starts a new thread for two prompts that share their first 100 characters", async () => {
    expect(PREFIX).toHaveLength(100);
    const first = await send([user(`${PREFIX} first suffix`)]);
    const second = await send([user(`${PREFIX} second suffix`)]);
    expectNewThread(first, { threadId: "none" });
    expectNewThread(second, first);
  });

  it("continues the thread for an exactly equal full history", async () => {
    const history = [{ role: "system", content: "rules" }, user(`${PREFIX} question`), { role: "assistant", content: "reply" }, user([{ type: "text", text: "follow up" }])];
    const first = await send(history);
    expectContinued(await send(structuredClone(history)), first);
  });

  const base = [{ role: "system", content: "rules" }, user("question"), { role: "assistant", content: "reply" }, user([{ type: "text", text: "detail" }])];
  const replaced = (index, message) => base.map((original, position) => position === index ? message : original);

  it.each([
    ["system message", base, replaced(0, { role: "system", content: "other rules" })],
    ["assistant message", base, replaced(2, { role: "assistant", content: "other reply" })],
    ["structured content", base, replaced(3, user([{ type: "text", text: "other detail" }]))],
    ["role", base, replaced(2, { role: "system", content: "reply" })],
    ["tool call", base, replaced(2, { role: "assistant", content: "reply", tool_calls: [{ id: "call-1", type: "function", function: { name: "lookup", arguments: "{}" } }] })],
    ["appended turn", base, [...base, { role: "assistant", content: "more" }]],
    ["message boundary", [user("one"), user("two")], [user("one|two")]],
  ])("starts a new thread when only the %s differs", async (_name, history, changed) => {
    const first = await send(history);
    expectNewThread(await send(changed), first);
  });

  it("keeps no message text or cookie in the cache key", async () => {
    const set = vi.spyOn(Map.prototype, "set");
    const { threadId } = await send([{ role: "system", content: "private-system-marker" }, user("private-prompt-marker")]);
    const keys = set.mock.calls.filter(([, value]) => value === threadId).map(([key]) => key);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/:history:[0-9a-f]{64}$/);
    expect(keys[0]).not.toMatch(/private-|synthetic-token/);
  });
});

describe("Notion Web explicit thread label", () => {
  it("continues one thread across histories, from the header or the body", async () => {
    const first = await send([user("opening")], { label: "stable-label" });
    expectContinued(await send([user("another turn")], { label: "stable-label" }), first);
    expectContinued(await send([user("third turn")], { headerLabel: "stable-label" }), first);
    expect(first.threadId).not.toBe("stable-label");
    expectNewThread(await send([user("opening")], { label: "other-label" }), first);
  });

  it("cannot name the thread of an unlabelled history", async () => {
    const history = [user("hello")];
    const implicit = await send(history);
    const digest = createHash("sha256").update(JSON.stringify(history)).digest("hex");
    for (const label of ["hello", digest, `history:${digest}`]) {
      expectNewThread(await send([user("labelled")], { label }), implicit);
    }
    expectContinued(await send(history), implicit);
  });
});

describe.each([["an unlabelled history", undefined], ["an explicit label", "shared-label"]])("Notion Web thread scope for %s", (_name, label) => {
  const history = [user("same question")];

  it.each([
    ["API key", () => ({ apiKeyId: "key-b" })],
    ["connection", () => ({ connectionId: `${scope.connectionId}-other` })],
    ["Notion user", () => ({ cookie: cookieFor({ userCookie: "notion_user_id=user-b" }) })],
    ["space", () => ({ cookie: cookieFor({ space: "space-b" }) })],
  ])("is isolated by %s", async (_dimension, other) => {
    const first = await send(history, { label });
    expectNewThread(await send(history, { label, ...other() }), first);
    expectContinued(await send(history, { label }), first);
  });

  it("is isolated between users named only by the user_id cookie", async () => {
    const as = (id) => ({ label, cookie: cookieFor({ userCookie: `user_id=${id}` }) });
    const first = await send(history, as("user-a"));
    expectNewThread(await send(history, as("user-b")), first);
    expectContinued(await send(history, as("user-a")), first);
  });

  it.each([["API key", { apiKeyId: null }], ["connection", { connectionId: null }]])("never reuses a thread when the %s id is missing", async (_dimension, missing) => {
    const first = await send(history, { label, ...missing });
    expectNewThread(await send(history, { label, ...missing }), first);
  });
});

describe.each([["an unlabelled history", undefined], ["an explicit label", "shared-label"]])("Notion Web unknown principal for %s", (_name, label) => {
  const history = [user("same question")];
  const anonymous = (token) => `token_v2=${token}; space_id=space-a`;

  it("accepts a token_v2 + space_id-only cookie but never reuses a thread", async () => {
    const first = await send(history, { label, cookie: anonymous("synthetic-token") });
    const second = await send(history, { label, cookie: anonymous("synthetic-token") });
    expectNewThread(first, { threadId: "none" });
    expectNewThread(second, first);
    expect(first.transcript[1].value).toEqual({ spaceId: "space-a", userId: "" });
  });

  it("never reuses a thread after the cookie is replaced on the same key, connection and space", async () => {
    const first = await send(history, { label, cookie: anonymous("synthetic-token-old") });
    const replaced = await send(history, { label, cookie: anonymous("synthetic-token-new") });
    expectNewThread(replaced, first);
    expectNewThread(await send(history, { label, cookie: anonymous("synthetic-token-old") }), replaced);
  });

  it("keeps nothing in the thread cache", async () => {
    const set = vi.spyOn(Map.prototype, "set");
    const { threadId } = await send(history, { label, cookie: anonymous("synthetic-token") });
    expect(set.mock.calls.filter(([, value]) => value === threadId)).toHaveLength(0);
  });
});
