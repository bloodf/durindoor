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
          if (mode === "raw-byte") c.enqueue(encoder.encode(": upstream-comment\n\n"));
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
  it("returns one initial error when both accounts reach TTFT without bytes", async () => {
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

  // This control pins exact replay and successful cleanup. No timeout may
  // abort an already completed A.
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

  // The caller aborts after the early-EOF window, while the TTFT hold is pending.
  it("returns a local abort before committing headers and never selects B", async () => {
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

  it("holds a header-only account until TTFT, then retries B before exposing bytes", async () => {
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

  // Formerly pinned the bug: A's header-only 200 was exposed and the client got
  // A's error/DONE at the deadline. Now nothing from A is ever committed.
  it("keeps a header-only account uncommitted through TTFT and drops its terminal", async () => {
    let settled = false;
    const pending = request().then((response) => { settled = true; return response; });
    await firstCall;
    await flush();
    await vi.advanceTimersByTimeAsync(10);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(39);
    expect(settled).toBe(false);
    expect(calls).toEqual(["fixture-A"]);
    expect(aborts).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    const response = await pending;
    expect(response.status).toBe(200);
    expect(aborts).toEqual(["fixture-A"]);
    expect(calls).toEqual(["fixture-A", "fixture-B"]);
    const received = await response.text();
    expect(received).not.toContain("stream_error");
    expect(received.match(/\[DONE\]/g)).toHaveLength(1);
    const events = received.trim().split("\n\n");
    expect(events).toHaveLength(2);
    expect(JSON.parse(events[0].slice(6)).choices[0].delta.content).toBe("account B");
    expect(events[1]).toBe("data: [DONE]");
    // A TTFT failover only excludes A for this request; it writes no cooldown.
    for (const id of ["A", "B"]) {
      const stored = await db.getProviderConnectionById(id);
      expect(stored["modelLock_gpt-4o-mini"]).toBeFalsy();
      expect(stored.modelLock___all).toBeFalsy();
    }
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toEqual(["fixture-A", "fixture-B"]);
    expect(aborts).toEqual(["fixture-A"]);
  });

  // A raw non-content byte is upstream activity: it disarms TTFT for good, the
  // held response commits after the early-EOF window, and no sibling starts.
  it("commits after a raw non-content byte and never fails over at TTFT", async () => {
    mode = "raw-byte";
    let settled = false;
    const pending = request().then((response) => { settled = true; return response; });
    await firstCall;
    await flush();
    await vi.advanceTimersByTimeAsync(10);
    const response = await pending;
    expect(settled).toBe(true);
    expect(response.status).toBe(200);
    const reader = response.body.getReader();
    // The consumed raw byte is replayed to the client unchanged and in order.
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toBe(": upstream-comment\n\n");
    let readSettled = false;
    const read = reader.read().finally(() => { readSettled = true; });
    await vi.advanceTimersByTimeAsync(100);
    await flush();
    // No TTFT error terminal: the stall watchdog owns the stream after the byte.
    expect(readSettled).toBe(false);
    expect(calls).toEqual(["fixture-A"]);
    expect(aborts).toEqual([]);
    await reader.cancel();
    await read.catch(() => {});
    await flush();
    // Client cancel releases the upstream request; no sibling starts.
    expect(aborts).toEqual(["fixture-A"]);
    expect(calls).toEqual(["fixture-A"]);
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

  // Formerly cancelled an already committed 200. A caller abort inside the
  // early-EOF window now ends the request locally before any commit.
  it("returns 499 for a caller abort inside the early-EOF window and never selects B", async () => {
    const abort = new AbortController();
    const pending = request(abort.signal);
    await firstCall;
    await flush();
    await vi.advanceTimersByTimeAsync(5);
    abort.abort();
    const response = await pending;
    expect(response.status).toBe(499);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toHaveProperty("error");
    await flush();
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toEqual(["fixture-A"]);
    expect(aborts).toEqual(["fixture-A"]);
    const stored = await db.getProviderConnectionById("A");
    expect(stored["modelLock_gpt-4o-mini"]).toBeFalsy();
    expect(stored.modelLock___all).toBeFalsy();
  });
});
