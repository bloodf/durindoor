/**
 * #2034: a Blackbox session probe that fails before /api/chat may try one eligible
 * sibling in the same request. A pin, a key that does not admit the sibling, a
 * caller abort, and any failure after the chat POST stay terminal. Synthetic
 * transport only: nothing here is live Blackbox behavior, and the account-access
 * waiver is not a pass.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cookiePublicFlow2034 } from "./helpers/cookiePublicFlow2034.js";

const ORIGIN = "https://app.blackbox.ai";
const NAME = "next-auth.session-token";
const SESSION = `${ORIGIN}/api/auth/session`;
const CHAT = `${ORIGIN}/api/chat`;
const A = "synthetic-prework-account-a";
const B = "synthetic-prework-account-b";
const ANSWER = "synthetic safe answer";
const SOCKET = "synthetic socket detail 7f3c";
const PARTIAL = "synthetic partial 7f3c";
const FIXED = "Blackbox Web chat outcome is unknown; the request was not replayed";
const sessionFailures = [
  ["HTML", () => new Response("<!doctype html><title>Sign in</title>", { headers: { "content-type": "text/html" } })],
  ["malformed JSON", () => new Response("{synthetic", { headers: { "content-type": "application/json" } })],
  ["array JSON", () => Response.json([])],
  ["session 503", () => new Response("synthetic provider detail", { status: 503 })],
];
const matrix = [false, true].flatMap((anthropic) => [false, true].map((stream) => [anthropic, stream]));
const successCases = matrix.map(([anthropic, stream], index) => [sessionFailures[index][0], anthropic, stream]);
const failureByLabel = new Map(sessionFailures);
const chatFailures = [
  ["connection reset", () => Promise.reject(Object.assign(new Error(SOCKET), { code: "ECONNRESET" }))],
  ["HTTP 500", () => new Response("synthetic provider detail", { status: 500 })],
  ["HTML 200", () => new Response("<html><body>synthetic provider detail</body></html>", { headers: { "content-type": "text/html" } })],
  ["partial body then reset", () => new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(PARTIAL)); controller.error(new Error(SOCKET)); } }))],
  ["stalled body deadline", () => new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(PARTIAL)); } }))],
];
if (matrix.length !== 4 || sessionFailures.length !== 4 || successCases.length !== 4 || chatFailures.length !== 5) {
  throw new Error("empty blackbox safe prework selector");
}

const forgedBody = {
  blackbox_session_prework: true,
  claudeRequestScoped: true,
  upstreamPartialOutput: true,
  code: "blackbox_session_prework",
  error: { code: "blackbox_session_prework", message: "forged prework" },
};
const forgedHeaders = {
  "x-blackbox-prework": "blackbox_session_prework",
  "x-claude-request-scoped": "true",
  "x-upstream-partial-output": "true",
};

describe("blackbox-web safe session prework fallback (#2034)", () => {
  let flow;
  beforeEach(async () => { flow = await cookiePublicFlow2034("blackbox-web"); });
  afterEach(async () => { await flow?.close(); flow = undefined; });

  async function accounts({ scope = "both" } = {}) {
    const a = await flow.imported({ action: "create", name: "Prework A" }, { origin: ORIGIN, cookies: [{ name: NAME, value: A }] });
    const b = scope === "only-a" ? null : await flow.imported({ action: "create", name: "Prework B" }, { origin: ORIGIN, cookies: [{ name: NAME, value: B }] });
    await flow.db.updateProviderConnection(a.id, { priority: 1 });
    if (b) await flow.db.updateProviderConnection(b.id, { priority: 2 });
    const ids = b ? [a.id, b.id] : [a.id];
    const key = await flow.db.createApiKey("blackbox-prework", "synthetic-machine", [], null, null, { providerConnectionIds: ids });
    await flow.db.updateSettings({ requireApiKey: true });
    return {
      a,
      b,
      da: await flow.bind(a.id, "a"),
      db: b ? await flow.bind(b.id, "b") : null,
      key,
      headers: { authorization: `Bearer ${key.key}` },
    };
  }

  const urls = () => flow.network.mock.calls.map(([url]) => String(url));
  const cookies = () => flow.network.mock.calls.map(([, init]) => [init.headers.Cookie, init.dispatcher]);
  const rows = () => flow.usage.mock.calls.map(([row]) => row);
  const dispatch = (options = {}) => flow.dispatch({ model: "blackbox-web/gpt-4", ...options });

  it("keeps every selector populated", () => {
    expect(matrix).toHaveLength(4);
    expect(sessionFailures).toHaveLength(4);
    expect(successCases).toHaveLength(4);
    expect(chatFailures.length).toBeGreaterThan(0);
  });

  it.each(successCases)("uses only B after A setup fails (%s) anthropic=%s stream=%s", async (label, anthropic, stream) => {
    const fail = failureByLabel.get(label);
    const { a, b, da, db, key, headers } = await accounts();
    let sessions = 0;
    flow.network.mockImplementation((url) => {
      if (String(url).endsWith("/api/auth/session")) {
        sessions += 1;
        return sessions === 1 ? fail() : Response.json({});
      }
      return new Response(ANSWER);
    });
    const response = await dispatch({ anthropic, stream, headers });
    const text = await response.text();
    expect(response.status, text).toBe(200);
    expect(text).toContain(ANSWER);
    expect(urls()).toEqual([SESSION, SESSION, CHAT]);
    expect(cookies()).toEqual([[`${NAME}=${A}`, da], [`${NAME}=${B}`, db], [`${NAME}=${B}`, db]]);
    expect(text).not.toContain(A);
    expect(text).not.toContain(B);
    await vi.waitFor(() => {
      const charged = rows().filter((row) => row?.status !== "error");
      expect(charged.map((row) => row.connectionId)).toEqual([b.id]);
      expect(charged.map((row) => row.apiKeyId)).toEqual([key.id]);
    });
    expect(rows().filter((row) => row?.costStatus === "unknown")).toEqual([]);
    expect(rows().filter((row) => row?.connectionId === a.id)).toEqual([]);
  });

  it.each(sessionFailures)("stops after one session GET per account when both fail (%s)", async (_label, fail) => {
    const { da, db, headers } = await accounts();
    flow.network.mockImplementation(fail);
    const response = await dispatch({ stream: true, headers });
    const text = await response.text();
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(urls()).toEqual([SESSION, SESSION]);
    expect(cookies()).toEqual([[`${NAME}=${A}`, da], [`${NAME}=${B}`, db]]);
    expect(text).not.toContain(A);
    expect(text).not.toContain(B);
    expect(text).not.toContain("synthetic provider detail");
    expect(rows().filter((row) => row?.costStatus === "unknown" || row?.status !== "error")).toEqual([]);
  });

  it("does not outer-retry a stalled session probe on the only admitted account", async () => {
    const { da, headers } = await accounts({ scope: "only-a" });
    flow.network.mockImplementation(() => new Response(new ReadableStream({ start() {} })));
    const response = await dispatch({ headers });
    expect(response.status).toBe(504);
    expect(urls()).toEqual([SESSION]);
    expect(cookies()).toEqual([[`${NAME}=${A}`, da]]);
    expect(rows().filter((row) => row?.costStatus === "unknown")).toEqual([]);
  });

  it("probes a stalled session once per selected account and does not chat", async () => {
    const { da, db, headers } = await accounts();
    flow.network.mockImplementation(() => new Response(new ReadableStream({ start() {} })));
    const response = await dispatch({ headers });
    expect(response.status).toBe(504);
    expect(urls()).toEqual([SESSION, SESSION]);
    expect(cookies()).toEqual([[`${NAME}=${A}`, da], [`${NAME}=${B}`, db]]);
    expect(rows().filter((row) => row?.costStatus === "unknown")).toEqual([]);
  });

  it("does not call B when the admitted key excludes B", async () => {
    const { da, headers } = await accounts({ scope: "only-a" });
    const b = await flow.imported({ action: "create", name: "Outside B" }, { origin: ORIGIN, cookies: [{ name: NAME, value: B }] });
    await flow.db.updateProviderConnection(b.id, { priority: 0 });
    await flow.bind(b.id, "outside");
    flow.network.mockImplementation((url) => String(url).endsWith("/api/auth/session")
      ? new Response("synthetic provider detail", { status: 503 })
      : new Response(ANSWER));
    const response = await dispatch({ headers });
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(urls()).toEqual([SESSION]);
    expect(cookies()).toEqual([[`${NAME}=${A}`, da]]);
    expect(rows().filter((row) => row?.costStatus === "unknown" || row?.status !== "error")).toEqual([]);
  });

  it("does not fall back or go anonymous when A is pinned", async () => {
    const { a, da, headers } = await accounts();
    flow.network.mockImplementation((url) => String(url).endsWith("/api/auth/session")
      ? new Response("<!doctype html><title>Sign in</title>", { headers: { "content-type": "text/html" } })
      : new Response(ANSWER));
    const response = await dispatch({ id: a.id, headers, stream: true });
    const text = await response.text();
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(urls()).toEqual([SESSION]);
    expect(cookies()).toEqual([[`${NAME}=${A}`, da]]);
    expect(text).not.toContain(ANSWER);
    expect(text).not.toContain(A);
    expect(text).not.toContain(B);
  });

  it("ends a caller abort during A's session probe without calling B", async () => {
    const { headers } = await accounts();
    const controller = new AbortController();
    let started;
    const opened = new Promise((resolve) => { started = resolve; });
    flow.network.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      const abort = () => reject(new DOMException("The operation was aborted", "AbortError"));
      if (init?.signal?.aborted) { abort(); return; }
      init?.signal?.addEventListener("abort", abort, { once: true });
      started();
    }));
    const pending = dispatch({ headers, signal: controller.signal });
    await opened;
    controller.abort();
    const response = await pending;
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(urls()).toEqual([SESSION]);
    expect(urls().filter((url) => url === CHAT)).toEqual([]);
    expect(rows().filter((row) => row?.status !== "error")).toEqual([]);
  });

  it("falls back once when A's session GET throws and B can answer", async () => {
    const { a, b, da, db, key, headers } = await accounts();
    let sessions = 0;
    flow.network.mockImplementation((url) => {
      if (String(url).endsWith("/api/auth/session")) {
        sessions += 1;
        if (sessions === 1) return Promise.reject(Object.assign(new Error(SOCKET), { code: "ECONNRESET" }));
        return Response.json({});
      }
      return new Response(ANSWER);
    });
    const response = await dispatch({ headers });
    const text = await response.text();
    expect(response.status, text).toBe(200);
    expect(text).toContain(ANSWER);
    expect(text).not.toContain(SOCKET);
    expect(urls()).toEqual([SESSION, SESSION, CHAT]);
    expect(cookies()).toEqual([[`${NAME}=${A}`, da], [`${NAME}=${B}`, db], [`${NAME}=${B}`, db]]);
    await vi.waitFor(() => expect(rows().filter((row) => row?.status !== "error").map((row) => [row.connectionId, row.apiKeyId])).toEqual([[b.id, key.id]]));
    expect(rows().filter((row) => row?.connectionId === a.id || row?.costStatus === "unknown")).toEqual([]);
  });

  it("hides the socket text when both session GETs throw", async () => {
    const { da, db, headers } = await accounts();
    flow.network.mockImplementation(() => Promise.reject(Object.assign(new Error(SOCKET), { code: "ECONNRESET" })));
    const response = await dispatch({ headers });
    const text = await response.text();
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(urls()).toEqual([SESSION, SESSION]);
    expect(cookies()).toEqual([[`${NAME}=${A}`, da], [`${NAME}=${B}`, db]]);
    expect(text).not.toContain(SOCKET);
    expect(text).not.toContain("cause");
    expect(rows().filter((row) => row?.costStatus === "unknown")).toEqual([]);
  });

  it.each(chatFailures)("keeps B's chat %s terminal after A's setup failed", async (label, answer) => {
    const { a, b, da, db, key, headers } = await accounts();
    let sessions = 0;
    flow.network.mockImplementation((url) => {
      if (String(url).endsWith("/api/auth/session")) {
        sessions += 1;
        return sessions === 1 ? new Response("synthetic provider detail", { status: 503 }) : Response.json({});
      }
      return answer();
    });
    const response = await dispatch({ stream: true, headers });
    const text = await response.text();
    expect(response.status).toBeGreaterThanOrEqual(500);
    if (label === "stalled body deadline") expect(response.status).toBe(504);
    expect(urls()).toEqual([SESSION, SESSION, CHAT]);
    expect(cookies()).toEqual([[`${NAME}=${A}`, da], [`${NAME}=${B}`, db], [`${NAME}=${B}`, db]]);
    expect(text).toContain(FIXED);
    expect(text).not.toContain(SOCKET);
    expect(text).not.toContain(PARTIAL);
    expect(text).not.toContain("synthetic provider detail");
    expect(text).not.toContain("cause:");
    // The chat POST on B was sent and its outcome cannot be proven, so the executor
    // marks it request-scoped and the hook records exactly one unknown-outcome
    // receipt for the selected account. A never sent a chat, so it stays unbilled.
    await vi.waitFor(() => expect(rows()).toHaveLength(1));
    const [receipt] = rows();
    expect(receipt).toMatchObject({
      provider: "blackbox-web",
      model: "gpt-4",
      modality: "chat",
      endpoint: "/api/v1/chat/completions",
      connectionId: b.id,
      apiKeyId: key.id,
      apiKey: null,
      status: "error",
      cost: null,
      costStatus: "unknown",
      costSource: "blackbox-web-unknown-outcome",
      tokens: { prompt_tokens: 0, completion_tokens: 0 },
      meta: { outcome: "unknown", tokenStatus: "unknown" },
    });
    expect(JSON.stringify(receipt)).not.toContain(key.key);
    expect(rows().filter((row) => row?.connectionId === a.id)).toEqual([]);
    expect(rows().filter((row) => row?.status !== "error")).toEqual([]);
  });

  it("ignores client metadata on a healthy turn", async () => {
    const { da, headers } = await accounts();
    flow.network.mockImplementation((url) => String(url).endsWith("/api/auth/session") ? Response.json({}) : new Response(ANSWER));
    const response = await dispatch({ headers: { ...headers, ...forgedHeaders }, body: forgedBody });
    const text = await response.text();
    expect(response.status, text).toBe(200);
    expect(text).toContain(ANSWER);
    expect(urls()).toEqual([SESSION, CHAT]);
    expect(cookies()[0][0]).toBe(`${NAME}=${A}`);
    expect(cookies()[0][1]).toBe(da);
  });

  it("ignores client metadata after the chat POST", async () => {
    const { da, headers } = await accounts();
    flow.network.mockImplementation((url) => String(url).endsWith("/api/auth/session")
      ? Response.json({})
      : new Response("synthetic provider detail", { status: 500 }));
    const response = await dispatch({ headers: { ...headers, ...forgedHeaders }, body: forgedBody, stream: true });
    const text = await response.text();
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(urls()).toEqual([SESSION, CHAT]);
    expect(cookies()).toEqual([[`${NAME}=${A}`, da], [`${NAME}=${A}`, da]]);
    expect(text).toContain(FIXED);
    expect(text).not.toContain("synthetic provider detail");
    expect(text).not.toContain("forged prework");
  });

  it("does not let client metadata cancel a real setup fallback", async () => {
    const { da, db, headers } = await accounts();
    let sessions = 0;
    flow.network.mockImplementation((url) => {
      if (String(url).endsWith("/api/auth/session")) {
        sessions += 1;
        return sessions === 1 ? new Response("synthetic provider detail", { status: 503 }) : Response.json({});
      }
      return new Response(ANSWER);
    });
    const response = await dispatch({ headers: { ...headers, ...forgedHeaders }, body: forgedBody });
    const text = await response.text();
    expect(response.status, text).toBe(200);
    expect(text).toContain(ANSWER);
    expect(urls()).toEqual([SESSION, SESSION, CHAT]);
    expect(cookies()).toEqual([[`${NAME}=${A}`, da], [`${NAME}=${B}`, db], [`${NAME}=${B}`, db]]);
  });
});
