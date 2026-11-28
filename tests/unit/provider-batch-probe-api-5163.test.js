import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { POST } from "../../src/app/api/models/test/batch/route.js";
import { GET as readResults, POST as writeResults } from "../../src/app/api/models/test-results/route.js";
import { createSqlJsAdapter } from "../../src/lib/db/adapters/sqljsAdapter.js";
import { probeOutcome } from "../../src/lib/providers/conversationProbe.js";

const fixture = vi.hoisted(() => ({ operator: vi.fn(), adapter: null }));
vi.mock("@/dashboardGuard", () => ({ isOperatorRequest: fixture.operator }));
vi.mock("@/shared/utils/machineId", () => ({ getConsistentMachineId: async () => "fixture-internal-token" }));
// Real repository SQL runs against a disposable database, never the app driver.
vi.mock("@/lib/db/driver.js", () => ({ getAdapter: async () => fixture.adapter }));

let dir, file, fetchMock;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const request = (body, signal) => new Request("http://fixture.invalid/api/models/test/batch", {
  method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" }, signal,
});
const events = async (response) => (await response.text()).split("\n").filter((line) => line.startsWith("data: ")).map((line) => JSON.parse(line.slice(6)));
const embedding = () => json({ data: [{ embedding: [0.1, 0.2] }] });
const roster = (count) => Array.from({ length: count }, (_, i) => ({ model: `openai/org/model-${i}`, kind: "embedding" }));
const tick = () => new Promise((resolve) => setImmediate(resolve));

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-batch-probe-5163-")); file = path.join(dir, "fixture.sqlite");
  fixture.adapter = await createSqlJsAdapter(file);
  fixture.adapter.exec("CREATE TABLE kv(scope TEXT NOT NULL, key TEXT NOT NULL, value TEXT, PRIMARY KEY(scope,key))");
});
afterAll(async () => { await fixture.adapter.close(); fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => {
  fixture.operator.mockReset().mockResolvedValue(true);
  fixture.adapter.run("DELETE FROM kv");
  fetchMock = vi.fn(async () => embedding()); vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  null, [], {}, { models: [] }, { models: roster(201) }, { models: [null] },
  { models: [{ model: "" }] }, { models: [{ model: "openai/a", kind: {} }] },
  { models: [{ model: "openai/a", kind: "unknown" }] },
  { models: [{ model: " openai/a" }] }, { models: [{ model: "x".repeat(513) }] },
  { models: [{ model: "openai/a" }, { model: "openai/a" }] },
  { models: roster(1), connectionId: "" }, { models: roster(1), connectionId: 7 },
  { models: [roster(1)[0], { model: 7 }] },
])("rejects the whole malformed roster before outbound: %j", async (body) => {
  expect((await POST(request(body))).status).toBe(400); expect(fetchMock).not.toHaveBeenCalled();
});
it("rejects malformed JSON before outbound", async () => {
  const response = await POST(new Request("http://fixture.invalid", { method: "POST", body: "{" }));
  expect(response.status).toBe(400); expect(fetchMock).not.toHaveBeenCalled();
});
it("requires an operator to pin credentials, while leaving the default route unpinned", async () => {
  fixture.operator.mockResolvedValue(false);
  expect((await POST(request({ models: roster(2), connectionId: "account-b" }))).status).toBe(403);
  expect(fetchMock).not.toHaveBeenCalled();
  await events(await POST(request({ models: roster(1) })));
  expect(fetchMock.mock.calls[0][1].headers["x-connection-id"]).toBeUndefined();
});

it("pins canonical identity for mixed results and reads saved states from a reopened private DB", async () => {
  fetchMock.mockImplementation(async (_url, init) => {
    const model = JSON.parse(init.body).model;
    if (model.endsWith("bad")) return json({ error: { message: "fixture unsupported model" } }, 422);
    return embedding();
  });
  const models = [{ model: "openai/org/good", kind: "embedding" }, { model: "openai/org/bad", kind: "embedding" }];
  const result = await events(await POST(request({ models, connectionId: " account-b " })));
  expect(result.map((entry) => entry.model || "done")).toEqual(["openai/org/good", "openai/org/bad", "done"]);
  expect(result.map((entry) => entry.ok)).toEqual([true, false, undefined]);
  for (const [url, init] of fetchMock.mock.calls) {
    expect(url).toMatch(/\/api\/v1\/embeddings$/);
    expect(init.headers).toEqual({ "Content-Type": "application/json", "x-9r-cli-token": "fixture-internal-token", "x-connection-id": "account-b" });
    expect(JSON.parse(init.body)).toEqual({ model: models[fetchMock.mock.calls.findIndex((call) => call[1] === init)].model, input: "test" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  }
  const results = Object.fromEntries(result.filter((entry) => entry.model).map((entry) => [
    `account-b|${entry.model}`, { state: probeOutcome(entry), error: entry.error },
  ]));
  expect((await writeResults(request({ results }))).status).toBe(200);
  await fixture.adapter.close(); fixture.adapter = await createSqlJsAdapter(file);
  const saved = (await (await readResults()).json()).results;
  expect(saved["account-b|openai/org/good"]).toEqual({ state: "ok", error: null, testedAt: expect.any(String) });
  expect(saved["account-b|openai/org/bad"]).toEqual({ state: "error", error: "HTTP 422: fixture unsupported model", testedAt: expect.any(String) });
  expect(saved["account-a|openai/org/good"]).toBeUndefined();
});

it("keeps at most ten outbound probes active after a single warmup", async () => {
  const pending = []; let active = 0, maximum = 0;
  fetchMock.mockImplementation((_url, init) => {
    if (JSON.parse(init.body).model.endsWith("model-0")) return Promise.resolve(embedding());
    active++; maximum = Math.max(maximum, active);
    return new Promise((resolve) => pending.push(() => { active--; resolve(embedding()); }));
  });
  const response = await POST(request({ models: roster(24), connectionId: "account-a" }));
  const finished = events(response);
  await tick(); expect(fetchMock).toHaveBeenCalledTimes(11); expect(active).toBe(10);
  while (fetchMock.mock.calls.length < 24 || active) {
    pending.splice(0).forEach((resolve) => resolve()); await tick();
  }
  const result = await finished;
  expect(maximum).toBe(10); expect(result).toHaveLength(25); expect(result.at(-1)).toEqual({ done: true });
  expect(new Set(result.filter((entry) => entry.model).map((entry) => entry.model)).size).toBe(24);
});

it("skips remaining probes after a provider-level failure without pretending they failed", async () => {
  fetchMock.mockResolvedValue(json({ error: "fixture denied" }, 401));
  const result = await events(await POST(request({ models: roster(3) })));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(result.slice(1, 3).map(probeOutcome)).toEqual(["skipped", "skipped"]);
});

it.each(["request", "reader"])("aborts in-flight transport on %s cancellation and launches no next batch", async (mode) => {
  let pendingSignal;
  fetchMock.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
    pendingSignal = init.signal;
    init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
  }));
  const abort = new AbortController();
  const response = await POST(request({ models: roster(24) }, abort.signal));
  await tick(); expect(pendingSignal.aborted).toBe(false);
  if (mode === "request") {
    abort.abort(); expect(await response.text()).toBe("");
  } else await response.body.cancel();
  await tick(); expect(pendingSignal.aborted).toBe(true); expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("retains typed transport failures and allows a later successful request", async () => {
  fetchMock.mockRejectedValueOnce(new TypeError("fixture disconnected"));
  const failed = await events(await POST(request({ models: roster(1) })));
  expect(failed[0]).toMatchObject({ model: "openai/org/model-0", ok: false, status: 502, error: "Connection failed" });
  const retry = await events(await POST(request({ models: roster(1) })));
  expect(retry[0]).toMatchObject({ model: "openai/org/model-0", ok: true });
});

it("accepts the existing 200-item boundary without widening it", async () => {
  const result = await events(await POST(request({ models: roster(200), connectionId: "account-a" })));
  expect(fetchMock).toHaveBeenCalledTimes(200);
  expect(result).toHaveLength(201);
  expect(result.at(-1)).toEqual({ done: true });
});
