import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import "./registerAll.js";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

// Exercise the public handler and its real selection, translation and stream hold.
// Only the provider transport is synthetic. Both credentials and the DB are disposable.
const root = fs.mkdtempSync(path.join(os.tmpdir(), "ttft-accounts-"));
const oldEnv = { ...process.env };
process.env.DATA_DIR = path.join(root, "data");
process.env.HOME = path.join(root, "home");
process.env.DURINDOOR_DATABASE_ENGINE = "sqlite";
process.env.STREAM_FIRST_CHUNK_TIMEOUT_MS = "50";
process.env.STREAM_EARLY_EOF_PEEK_MS = "10";
process.env.SSE_KEEPALIVE_MS = "0";
delete global._dbAdapter;
vi.resetModules();
const db = await import("../../src/lib/db/index.js");
const { handleChat } = await import("../../src/sse/handlers/chat.js");
const { __setOriginalFetchForTesting } = await import("../../open-sse/utils/proxyFetch.js");
const encoder = new TextEncoder();
const frame = 'data: {"id":"fixture","object":"chat.completion.chunk","model":"gpt-4o-mini","choices":[{"index":0,"delta":{"content":"account B"},"finish_reason":null}]}\n\n';
const done = 'data: [DONE]\n\n';
let adapter;
let restoreFetch;
let calls;
let cancellations;
let aborts;
let signalFirst;
let firstCall;
let mode;

function request(signal) {
  return handleChat(new Request("http://gateway.invalid/v1/chat/completions", {
    method: "POST", signal, headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "openai/gpt-4o-mini", stream: true, messages: [{ role: "user", content: "hello" }] }),
  }));
}

async function flush() {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

beforeAll(async () => {
  await db.initDb();
  adapter = await import("../../src/lib/db/driver.js").then((m) => m.getAdapter());
  const now = new Date().toISOString();
  for (const [id, priority] of [["A", 1], ["B", 2]]) {
    adapter.run(`INSERT INTO providerConnections(id, provider, authType, name, priority, isActive, data, createdAt, updatedAt)
      VALUES(?, 'openai', 'apikey', ?, ?, 1, ?, ?, ?)`,
    [id, id, priority, JSON.stringify({ apiKey: `fixture-${id}` }), now, now]);
  }
  await db.updateSettings({ requireApiKey: false, fallbackStrategy: "fill-first", pxpipeEnabled: false,
    rtkEnabled: false, headroomEnabled: false, compressionEnabled: false, customPromptEnabled: false,
    cavemanEnabled: false, ponytailEnabled: false });
});

beforeEach(() => {
  for (const id of ["A", "B"]) adapter.run(
    "UPDATE providerConnections SET data = ?, isActive = 1 WHERE id = ?",
    [JSON.stringify({ apiKey: `fixture-${id}` }), id],
  );
  calls = []; cancellations = []; aborts = []; mode = "silent";
  firstCall = new Promise((resolve) => { signalFirst = resolve; });
  const transport = async (url, init) => {
    expect(String(url)).toBe("https://api.openai.com/v1/chat/completions");
    const headers = new Headers(init.headers);
    const account = headers.get("authorization")?.replace(/^Bearer /i, "");
    calls.push(account);
    if (calls.length === 1 || mode === "both-silent") {
      if (calls.length === 1) {
        vi.useFakeTimers();
        signalFirst();
      }
      let controller;
      const body = new ReadableStream({
        start(c) {
          controller = c;
          if (mode === "first-byte" || mode === "complete") c.enqueue(encoder.encode(frame));
          if (mode === "complete") { c.enqueue(encoder.encode(done)); c.close(); }
          if (mode === "eof") c.close();
        },
        cancel() { cancellations.push(account); },
      });
      init.signal?.addEventListener("abort", () => {
        aborts.push(account);
        try { controller.error(new DOMException("aborted", "AbortError")); } catch { /* already closed */ }
      }, { once: true });
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    }
    return new Response(frame + done, { headers: { "content-type": "text/event-stream" } });
  };
  vi.stubGlobal("fetch", transport);
  restoreFetch = __setOriginalFetchForTesting(transport);
});

afterEach(async () => {
  restoreFetch?.();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

afterAll(async () => {
  await disposeLoadedRequestDetailsRepo();
  await global._dbAdapter?.instance?.close?.();
  delete global._dbAdapter;
  for (const key of ["DATA_DIR", "HOME", "DURINDOOR_DATABASE_ENGINE", "STREAM_FIRST_CHUNK_TIMEOUT_MS", "STREAM_EARLY_EOF_PEEK_MS", "SSE_KEEPALIVE_MS"]) {
    if (oldEnv[key] === undefined) delete process.env[key]; else process.env[key] = oldEnv[key];
  }
  fs.rmSync(root, { recursive: true, force: true });
});

describe("pre-client TTFT account fallback", () => {
  it.fails("returns one initial error when both accounts reach TTFT without bytes", async () => {
    mode = "both-silent";
    const abort = new AbortController();
    const pending = request(abort.signal);
    try {
      await firstCall;
      await flush();
      await vi.advanceTimersByTimeAsync(50);
      expect(calls).toEqual(["fixture-A", "fixture-B"]);
      await vi.advanceTimersByTimeAsync(50);
      const response = await pending;
      expect(response.status).toBe(408);
      expect(response.headers.get("content-type")).toContain("application/json");
      expect(await response.json()).toHaveProperty("error");
      expect(aborts).toEqual(["fixture-A", "fixture-B"]);
      await vi.advanceTimersByTimeAsync(100);
      expect(calls).toEqual(["fixture-A", "fixture-B"]);
      expect(aborts).toEqual(["fixture-A", "fixture-B"]);
    } finally { abort.abort(); await flush(); }
  });

  // This control pins exact replay and successful cleanup independently of the
  // pending precommit repair. No timeout may abort an already completed A.
  it("keeps a completed first account and clears its watchdogs", async () => {
    mode = "complete";
    const pending = request();
    await firstCall;
    await flush();
    const response = await pending;
    expect(response.status).toBe(200);
    const events = (await response.text()).trim().split("\n\n");
    expect(events).toHaveLength(2);
    expect(JSON.parse(events[0].slice(6)).choices[0].delta.content).toBe("account B");
    expect(events[1]).toBe("data: [DONE]");
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toEqual(["fixture-A"]);
    expect(aborts).toEqual([]);
    expect(cancellations).toEqual([]);
  });

  // Keep the missing precommit behavior explicit until the isolated runtime
  // gate can execute the repair. An expected failure is not acceptance evidence.
  it.fails("returns a local abort before committing headers and never selects B", async () => {
    const abort = new AbortController();
    const pending = request(abort.signal);
    await firstCall;
    await flush();
    await vi.advanceTimersByTimeAsync(10);
    abort.abort();
    const response = await pending;
    await response.body?.cancel().catch(() => {});
    await flush();
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toEqual(["fixture-A"]);
    expect(aborts).toEqual(["fixture-A"]);
    const stored = await db.getProviderConnectionById("A");
    expect(stored["modelLock_gpt-4o-mini"]).toBeFalsy();
    expect(stored.modelLock___all).toBeFalsy();
    expect(response.status).toBe(499);
  });

  it.fails("holds a header-only account until TTFT, then retries B before exposing bytes", async () => {
    const abort = new AbortController();
    let settled = false;
    const pending = request(abort.signal).then((response) => { settled = true; return response; });
    try {
      await firstCall;
      await flush();
      await vi.advanceTimersByTimeAsync(49);
      expect(settled).toBe(false);
      expect(calls).toEqual(["fixture-A"]);
      await vi.advanceTimersByTimeAsync(1);
      const response = await pending;
      expect(response.status).toBe(200);
      expect(calls).toEqual(["fixture-A", "fixture-B"]);
      const events = (await response.text()).trim().split("\n\n");
      expect(JSON.parse(events[0].slice(6)).choices[0].delta.content).toBe("account B");
      expect(events[1]).toBe("data: [DONE]");
      expect(aborts).toEqual(["fixture-A"]);
    } finally { abort.abort(); await flush(); }
  });

  it("observes the exposed header-only stream through the TTFT deadline", async () => {
    const pending = request();
    await firstCall;
    await flush();
    await vi.advanceTimersByTimeAsync(10);
    const response = await pending;
    expect(response.status).toBe(200);
    const reader = response.body.getReader();
    const read = reader.read();
    await vi.advanceTimersByTimeAsync(40);
    const result = await read;
    expect(result.done).toBe(false);
    expect(new TextDecoder().decode(result.value)).toBe(
      'data: {"error":{"type":"stream_error","message":"upstream_stream_incomplete","code":"stream_disconnected"}}\n\ndata: [DONE]\n\n',
    );
    expect((await reader.read()).done).toBe(true);
    expect(calls).toEqual(["fixture-A"]);
    expect(aborts).toEqual(["fixture-A"]);
  });

  it("does not retry a stream after its first content byte", async () => {
    mode = "first-byte";
    const pending = request();
    await firstCall;
    await flush();
    await vi.advanceTimersByTimeAsync(50);
    const response = await pending;
    expect(response.status).toBe(200);
    const reader = response.body.getReader();
    const received = new TextDecoder().decode((await reader.read()).value);
    expect(JSON.parse(received.slice(6)).choices[0].delta.content).toBe("account B");
    expect(calls).toEqual(["fixture-A"]);
    expect(aborts).toEqual([]);
    await reader.cancel();
  });

  it("retries a zero-byte EOF inside the early-EOF hold", async () => {
    mode = "eof";
    const pending = request();
    await firstCall;
    await flush();
    const response = await pending;
    expect(response.status).toBe(200);
    const received = await response.text();
    const [event, terminal] = received.trim().split("\n\n");
    expect(JSON.parse(event.slice(6)).choices[0].delta.content).toBe("account B");
    expect(terminal).toBe("data: [DONE]");
    expect(calls).toEqual(["fixture-A", "fixture-B"]);
  });

  it("releases the pending upstream stream when the client cancels before TTFT", async () => {
    const abort = new AbortController();
    const pending = request(abort.signal);
    await firstCall;
    await flush();
    await vi.advanceTimersByTimeAsync(10);
    const response = await pending;
    expect(response.status).toBe(200);
    abort.abort();
    await response.body.cancel().catch(() => {});
    await flush();
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toEqual(["fixture-A"]);
    expect(aborts).toEqual(["fixture-A"]);
  });
});
