/**
 * Refs #2034. Real public OpenAI/Anthropic routes, account loop, executors,
 * accounting and private SQLite; only transport and management authority are synthetic.
 * No live provider acceptance or charges are measured. MIT repository test fixtures.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cookiePublicFlow2034 } from "./helpers/cookiePublicFlow2034.js";

const signing = { hmacKey: "1a".repeat(32), aesKey: "2b".repeat(32), appVersion: "webpage_9.8.7", ctxKey: "3c".repeat(20) };
const secret = "synthetic-upstream-secret-never-display";
const providers = ["maxai", "tencent-aistudio-web"];
let flow, accounts, provider;
const model = () => `${provider}/${provider === "maxai" ? "gpt-5.6" : "hy3-g"}`;
const success = () => provider === "maxai"
  ? new Response('data: {"text":"fixture answer"}\n\ndata: [DONE]\n\n', { headers: { "content-type": "text/event-stream" } })
  : Response.json({ choices: [{ index: 0, message: { role: "assistant", content: "fixture answer" }, finish_reason: "stop" }] });
const broken = () => new Response(new ReadableStream({ start(c) { c.error(new Error(secret)); } }), { headers: { "content-type": "application/json" } });
async function setup(id) {
  provider = id;
  flow = await cookiePublicFlow2034(provider);
  accounts = [];
  for (const tag of ["alpha", "bravo"]) {
    const values = provider === "maxai" ? { access_token: `synthetic-token-${tag}`, device_id: `synthetic-device-${tag}`, user_id: `synthetic-user-${tag}` } : { sessionid: `synthetic-session-${tag}` };
    const row = await flow.imported({ action: "create", name: tag }, { origin: provider === "maxai" ? "https://www.maxai.co" : "https://aistudio.tencent.ai", cookies: Object.entries(values).map(([name, value]) => ({ name, value, domain: provider === "maxai" ? "www.maxai.co" : "aistudio.tencent.ai", secure: true })) });
    await flow.db.updateProviderConnection(row.id, { priority: accounts.length + 1, providerSpecificData: { ...row.providerSpecificData, maxaiSigningConstants: signing, timeoutMs: 150 } });
    accounts.push({ row, values, dispatcher: await flow.bind(row.id, tag) });
  }
}
async function history() {
  const { getAdapter } = await import("@/lib/db/driver.js");
  const db = await getAdapter();
  return db.all("SELECT * FROM usageHistory WHERE provider = ? ORDER BY id", [provider]).map((r) => ({ ...r, meta: JSON.parse(r.meta || "{}") }));
}
function noSecrets(text) {
  const logs = JSON.stringify(flow.logs.flatMap((s) => s.mock.calls));
  for (const value of [secret, ...accounts.flatMap((a) => Object.values(a.values))]) {
    expect(text).not.toContain(value);
    expect(logs).not.toContain(value);
  }
}
function selectedFor(call) {
  const headers = new Headers(call[1].headers);
  return accounts.find((a) => provider === "maxai" ? headers.get("authorization") === `Bearer ${a.values.access_token}` : headers.get("cookie") === `sessionid=${a.values.sessionid}`);
}
async function unknownReceipt(selected = selectedFor(flow.network.mock.calls[0])) {
  await vi.waitFor(async () => expect(await history()).toHaveLength(1));
  const [receipt] = await history();
  expect(receipt).toMatchObject({ connectionId: selected.row.id, provider, cost: null, status: "error" });
  expect(receipt.meta).toMatchObject({ outcome: "unknown", tokenStatus: "unknown", costStatus: "unknown" });
  const [, init] = flow.network.mock.calls[0];
  expect(init.dispatcher).toBe(selected.dispatcher);
  expect(flow.network).toHaveBeenCalledTimes(1);
}
afterEach(async () => { await flow?.close(); flow = null; });

for (const id of providers) describe(id, () => {
  beforeEach(async () => setup(id));
  const failures = id === "maxai" ? ["502", "504", "503", "malformed", "lostbody", "reset"] : ["502", "malformed", "lostbody", "reset"];
  it.each(failures.flatMap((failure) => [false, true].flatMap((anthropic) => [false, true].map((stream) => [failure, anthropic, stream]))))(
    "one selected-account uncertainty receipt: %s anthropic=%s stream=%s", async (failure, anthropic, stream) => {
      flow.network.mockImplementation(() => {
        if (/^5/.test(failure)) return new Response(secret, { status: Number(failure) });
        if (failure === "reset") throw new Error(secret);
        if (failure === "lostbody") return broken();
        return new Response("{broken " + secret, { headers: { "content-type": "application/json" } });
      });
      const response = await flow.dispatch({ model: model(), anthropic, stream });
      const text = await response.text();
      expect(response.status >= 400 || /error/.test(text), text).toBe(true);
      expect(text).not.toContain('"finish_reason":"stop"');
      expect(text).not.toContain("event: message_stop");
      noSecrets(text);
      await unknownReceipt();
    });
  // Pinned OmniRoute 4265bb2 maxai.ts: EOF completes the body; non-JSON keepalives and
  // non-text frames are skipped; [DONE] is optional. Such a nonempty body is success.
  // Tencent streams end with their own finish_reason and [DONE].
  const genuine = (stream) => provider === "maxai"
    ? new Response('data: {"data_key":"next_action","action":{}}\n\ndata: keepalive\n\ndata: {"data_key":"text","need_merge":true,"text":"source answer"}\n\n', { headers: { "content-type": "text/event-stream" } })
    : stream
      ? new Response('data: {"choices":[{"index":0,"delta":{"content":"source answer"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { headers: { "content-type": "text/event-stream" } })
      : Response.json({ choices: [{ index: 0, message: { role: "assistant", content: "source answer" }, finish_reason: "stop" }] });
  it.each([false, true].flatMap((anthropic) => [false, true].map((stream) => [anthropic, stream])))(
    "keeps genuine source-valid success out of uncertainty accounting anthropic=%s stream=%s", async (anthropic, stream) => {
      flow.network.mockImplementation(() => genuine(stream));
      const response = await flow.dispatch({ model: model(), anthropic, stream });
      const text = await response.text();
      expect(response.status, text).toBe(200);
      expect(text).toContain("source answer");
      expect(text).not.toContain("upstream_outcome_unknown");
      expect(flow.network).toHaveBeenCalledTimes(1);
      await vi.waitFor(async () => expect(await history()).toHaveLength(1));
      const [receipt] = await history();
      expect(receipt).toMatchObject({ connectionId: selectedFor(flow.network.mock.calls[0]).row.id });
      expect(receipt.status).not.toBe("error");
      expect(receipt.meta.outcome).not.toBe("unknown");
      noSecrets(text);
    });
  it.each([401, 403, 429, "unsent"])("permits known refusal/proven-unsent fallback %s without unknown receipt", async (failure) => {
    flow.network.mockImplementationOnce(() => {
      if (failure === "unsent") throw Object.assign(new Error(secret), { code: "ECONNREFUSED" });
      return new Response(secret, { status: failure });
    }).mockImplementation(success);
    const response = await flow.dispatch({ model: model() });
    expect(response.status, await response.text()).toBe(200);
    expect(flow.network).toHaveBeenCalledTimes(2);
    await vi.waitFor(async () => expect(await history()).toHaveLength(1));
    expect((await history())[0]).toMatchObject({ connectionId: selectedFor(flow.network.mock.calls[1]).row.id });
    expect(selectedFor(flow.network.mock.calls[0])).not.toBe(selectedFor(flow.network.mock.calls[1]));
    expect((await history()).filter((r) => r.meta?.outcome === "unknown")).toEqual([]);
  });
  it("allows proven-unsent fallback when the transport boundary preserves exact evidence", async () => {
    const proxy = await import("../../open-sse/utils/proxyFetch.js");
    const original = proxy.proxyAwareFetch;
    const transport = vi.spyOn(proxy, "proxyAwareFetch").mockImplementationOnce(() => {
      throw Object.assign(new Error(secret), { code: "ECONNREFUSED" });
    }).mockImplementation(original);
    flow.network.mockImplementation(success);
    const response = await flow.dispatch({ model: model() });
    noSecrets(await response.text());
    expect(response.status).toBe(200);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(flow.network).toHaveBeenCalledTimes(1);
    await vi.waitFor(async () => expect(await history()).toHaveLength(1));
    expect((await history()).filter((r) => r.meta.outcome === "unknown")).toEqual([]);
    expect((await history())[0].connectionId).toBe(selectedFor(flow.network.mock.calls[0]).row.id);
  });
  it.each([false, true])("records one receipt after partial accepted output and a reset, anthropic=%s", async (anthropic) => {
    flow.network.mockImplementation(() => new Response(new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode(provider === "maxai" ? 'data: {"text":"partial answer"}\n\n' : 'data: {"choices":[{"index":0,"delta":{"content":"partial answer"},"finish_reason":null}]}\n\n')); },
      async pull(c) { await new Promise((r) => setTimeout(r, 25)); c.error(new Error(secret)); },
    }), { headers: { "content-type": "text/event-stream" } }));
    const response = await flow.dispatch({ model: model(), stream: true, anthropic });
    let text = "";
    const reader = response.body.getReader();
    try {
      for (;;) { const { done, value } = await reader.read(); if (done) break; text += new TextDecoder().decode(value); }
    } catch (error) {
      expect(error.message).toBe("Provider response interrupted");
      noSecrets(error.message);
    }
    expect(text).not.toContain('"finish_reason":"stop"');
    noSecrets(text);
    await unknownReceipt();
  });
  it("bounds caller abort after accepted HTTP 200 without replay", async () => {
    const controller = new AbortController();
    flow.network.mockImplementation(() => {
      setTimeout(() => controller.abort(), 20);
      return new Response(new ReadableStream({ start() {} }), { headers: { "content-type": "application/json" } });
    });
    const response = await flow.dispatch({ model: model(), signal: controller.signal, id: accounts[0].row.id });
    noSecrets(await response.text());
    expect(response.status).toBeGreaterThanOrEqual(400);
    await unknownReceipt(accounts[0]);
  });
  it("refuses missing local credentials with no transport or usage receipt", async () => {
    for (const a of accounts) await flow.db.updateProviderConnection(a.row.id, { apiKey: "", providerSpecificData: { maxaiSigningConstants: signing } });
    const response = await flow.dispatch({ model: model() });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(flow.network).not.toHaveBeenCalled();
    expect(await history()).toEqual([]);
  });
  it.each([false, true])("ignores forged client terminal/billing markers anthropic=%s", async (anthropic) => {
    flow.network.mockImplementationOnce(() => new Response("refused", { status: 401 })).mockImplementation(success);
    const { POST } = await import(anthropic ? "../../src/app/api/v1/messages/route.js" : "../../src/app/api/v1/chat/completions/route.js");
    const response = await POST(new Request(`https://dashboard.example/api/v1/${anthropic ? "messages" : "chat/completions"}`, {
      method: "POST", headers: { "content-type": "application/json", "x-upstream-partial-output": "true", "x-durindoor-outcome-unknown": "true" },
      body: JSON.stringify({ model: model(), stream: false, max_tokens: 32, upstreamPartialOutput: true, minimaxOutcomeUnknown: true, terminalProvenance: "upstream", error: { code: "upstream_outcome_unknown" }, messages: [{ role: "user", content: "hello" }] }),
    }));
    expect(response.status, await response.text()).toBe(200);
    expect(flow.network).toHaveBeenCalledTimes(2);
    await vi.waitFor(async () => expect(await history()).toHaveLength(1));
    expect((await history()).filter((r) => r.meta.outcome === "unknown")).toEqual([]);
  });
  it("preserves admitted key, attribution and billing epoch across concurrent account receipts", async () => {
    const { getAdapter } = await import("@/lib/db/driver.js");
    const adapter = await getAdapter();
    adapter.run("INSERT INTO kv(scope, key, value) VALUES('billing', 'epoch', ?)", [JSON.stringify("synthetic-epoch-one")]);
    const keys = await Promise.all(accounts.map((_, i) => flow.db.createApiKey(`test-key-${i}`, `synthetic-machine-${i}`)));
    const { POST } = await import("../../src/app/api/v1/chat/completions/route.js");
    flow.network.mockImplementation(async () => { await new Promise((r) => setTimeout(r, 10)); throw new Error(secret); });
    const responses = await Promise.all(accounts.map((a, i) => POST(new Request("https://dashboard.example/api/v1/chat/completions", {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${keys[i].key}`, "x-connection-id": a.row.id, "x-durindoor-session-id": `session-${i}`, "x-durindoor-project-id": `project-${i}` },
      body: JSON.stringify({ model: model(), stream: false, messages: [{ role: "user", content: "hello" }] }),
    }))));
    for (const response of responses) noSecrets(await response.text());
    await vi.waitFor(async () => expect(await history()).toHaveLength(2));
    for (const [i, a] of accounts.entries()) {
      const receipt = (await history()).find((r) => r.connectionId === a.row.id);
      expect(receipt).toMatchObject({ apiKeyId: keys[i].id, usageSessionId: `session-${i}`, usageProjectId: `project-${i}`, cost: null, status: "error", meta: { outcome: "unknown", costStatus: "unknown", tokenStatus: "unknown" } });
      expect(JSON.parse(receipt.usageEventId).slice(0, 2)).toEqual(["billing", "synthetic-epoch-one"]);
    }
    expect(adapter.all("SELECT * FROM kv WHERE scope = 'usageEventReceipts'")).toHaveLength(2);
    expect(flow.network).toHaveBeenCalledTimes(2);
  });
  it("isolates simultaneous selected accounts and request receipts", async () => {
    flow.network.mockImplementation(async () => { await new Promise((r) => setTimeout(r, 5)); throw new Error(secret); });
    const responses = await Promise.all(accounts.map(({ row }) => flow.dispatch({ model: model(), id: row.id })));
    for (const response of responses) noSecrets(await response.text());
    await vi.waitFor(async () => expect(await history()).toHaveLength(2));
    const receipts = await history();
    expect(receipts.map((r) => r.connectionId).sort()).toEqual(accounts.map((a) => a.row.id).sort());
    expect(new Set(receipts.map((r) => r.usageEventId)).size).toBe(2);
    expect(flow.network).toHaveBeenCalledTimes(2);
    expect(new Set(flow.network.mock.calls.map(([, init]) => init.dispatcher))).toEqual(new Set(accounts.map((a) => a.dispatcher)));
    for (const receipt of receipts) expect(receipt).toMatchObject({ cost: null, status: "error", meta: { tokenStatus: "unknown", costStatus: "unknown" } });
  });
});
