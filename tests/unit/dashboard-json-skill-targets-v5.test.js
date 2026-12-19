// @vitest-environment happy-dom
/** Skills copy targets: the real hook and reveal flow over a mocked fetch and the real api client. */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const endpoints = vi.hoisted(() => ({ value: { endpoints: [], loading: false } }));
vi.mock("@/app/(dashboard)/dashboard/endpoint/useEndpointTargets", () => ({ useEndpointTargets: () => endpoints.value }));

import SkillsPage from "@/app/(dashboard)/dashboard/skills/page.js";
import { revealKeySecret, useSkillTargets } from "../../src/app/(dashboard)/dashboard/skills/useSkillTargets.js";

const ok = (body, status = 200) => new Response(body, { status });
const refused = (status) => ({
  ok: false,
  status,
  statusText: "Refused",
  json: vi.fn(async () => ({ error: "secret detail", key: "sk-must-not-leak", keys: [{ id: "leak" }] })),
});
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

let host;
let root;
let state;
let rejections;
let priorListeners;
const capture = (error) => { rejections.push(error); };

const record = (value) => { state = value; };

function Probe({ onRender }) {
  onRender(useSkillTargets());
  return null;
}

async function mount(fetchImpl) {
  const fetchMock = vi.fn(fetchImpl);
  vi.stubGlobal("fetch", fetchMock);
  await act(async () => { root.render(React.createElement(Probe, { onRender: record })); });
  await flush();
  return fetchMock;
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  endpoints.value = { endpoints: [], loading: false };
  state = undefined;
  rejections = [];
  // Detect any rejection escaping the fire-and-forget effect.
  priorListeners = process.listeners("unhandledRejection");
  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", capture);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  process.removeListener("unhandledRejection", capture);
  for (const listener of priorListeners) process.on("unhandledRejection", listener);
  vi.unstubAllGlobals();
});

describe("useSkillTargets key list", () => {
  it("sends one bare GET and exposes only masked fields of active keys after loading", async () => {
    let resolve;
    const fetchMock = await mount(() => new Promise((done) => { resolve = done; }));
    expect(state.loading).toBe(true);
    expect(state.keys).toEqual([]);

    await act(async () => {
      resolve(ok(JSON.stringify({
        keys: [
          { id: "a", name: "Alpha", maskedKey: "sk-••••", key: "sk-raw", isActive: true },
          { id: "b", maskedKey: "sk-••••" },
          { id: "c", name: "Off", maskedKey: "sk-••••", isActive: false },
        ],
      })));
    });
    await flush();

    expect(fetchMock.mock.calls).toEqual([["/api/keys"]]);
    expect(state.loading).toBe(false);
    expect(state.keys).toStrictEqual([
      { id: "a", name: "Alpha", maskedKey: "sk-••••" },
      { id: "b", name: "b", maskedKey: "sk-••••" },
    ]);
    expect(rejections).toEqual([]);
  });

  it("stays loading while endpoints are still loading", async () => {
    endpoints.value = { endpoints: [], loading: true };
    await mount(async () => ok(JSON.stringify({ keys: [] })));
    expect(state.loading).toBe(true);
  });

  it.each([401, 500])("reports a %i response without reading its body", async (status) => {
    const response = refused(status);
    await mount(async () => response);
    expect(response.json).not.toHaveBeenCalled();
    expect(state.keys).toEqual([]);
    expect(state.loading).toBe(false);
    expect(state.keysFailed).toBe(true);
    expect(rejections).toEqual([]);
  });

  it("reports a network failure", async () => {
    await mount(async () => { throw new TypeError("offline"); });
    expect(state.keys).toEqual([]);
    expect(state.loading).toBe(false);
    expect(state.keysFailed).toBe(true);
    expect(rejections).toEqual([]);
  });

  it.each(["null", "{}", '{"keys":"nope"}'])("reports the invalid list shape %s", async (body) => {
    await mount(async () => ok(body));
    expect(state.keys).toEqual([]);
    expect(state.loading).toBe(false);
    expect(state.keysFailed).toBe(true);
    expect(rejections).toEqual([]);
  });

  it.each([
    ["malformed", () => ok("<html>")],
    ["empty", () => ok("")],
    ["204", () => ok(null, 204)],
  ])("handles the %s success body and still clears loading", async (_name, response) => {
    await mount(async () => response());
    expect(rejections).toEqual([]);
    expect(state.keys).toEqual([]);
    expect(state.loading).toBe(false);
    expect(state.keysFailed).toBe(true);
  });

  it.each([
    null, {}, { id: 1, maskedKey: "***" }, { id: " ", maskedKey: "***" },
    { id: "__none__", maskedKey: "***" }, { id: "bad", maskedKey: "sk-raw" },
    { id: "bad", maskedKey: "***", name: {} }, { id: "bad", maskedKey: "***", isActive: "false" },
  ])(
    "fails closed for invalid rows in an otherwise usable list (%j)", async (row) => {
      await mount(async () => ok(JSON.stringify({ keys: [{ id: "a", maskedKey: "***" }, row] })));
      expect(rejections).toEqual([]);
      expect(state.keys).toEqual([]);
      expect(state.loading).toBe(false);
      expect(state.keysFailed).toBe(true);
    },
  );

  it("recovers from a rejected body read with masked options", async () => {
    const fetchMock = await mount(async () => ({
      ok: true, status: 200, json: async () => { throw new TypeError("read failed"); },
    }));
    expect(state.keysFailed).toBe(true);
    const row = { id: "a", name: "Alpha", maskedKey: "***" };
    fetchMock.mockResolvedValueOnce(ok(JSON.stringify({ keys: [{ ...row, key: "sk-raw" }] })));
    await act(async () => state.retryKeys());
    await flush();
    expect(state.keysFailed).toBe(false);
    expect(state.loading).toBe(false);
    expect(state.keys).toStrictEqual([row]);
    expect(rejections).toEqual([]);
  });

  it("retries only the list and distinguishes a valid empty result from failure", async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error("private detail"))
      .mockResolvedValueOnce(ok('{"keys":[]}'));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(React.createElement(SkillsPage)));
    await flush();
    expect(host.textContent).not.toContain("private detail");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Could not load API keys");
    const retry = host.querySelector('button[aria-label="Retry loading API keys"]');
    await act(async () => retry.click());
    await flush();
    expect(fetchMock.mock.calls).toEqual([["/api/keys"], ["/api/keys"]]);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.contains(retry)).toBe(false);
    expect(host.textContent).toContain("No active API keys");
    expect(rejections).toEqual([]);
  });

  it("drops a response that arrives after unmount", async () => {
    let resolve;
    await mount(() => new Promise((done) => { resolve = done; }));
    await act(async () => root.unmount());

    const readActive = vi.fn(() => true);
    const row = { id: "late", get isActive() { return readActive(); } };
    const json = vi.fn(async () => ({ keys: [row] }));
    await act(async () => { resolve({ ok: true, status: 200, json }); });
    await flush();

    expect(json).toHaveBeenCalledTimes(1);
    expect(readActive).not.toHaveBeenCalled();
    root = createRoot(host);
  });
});

describe("revealKeySecret", () => {
  const stub = (impl) => {
    const fetchMock = vi.fn(impl);
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };

  it("sends one bare GET to the reveal route and returns the secret", async () => {
    const fetchMock = stub(async () => ok(JSON.stringify({ key: "sk-revealed" })));
    await expect(revealKeySecret("key-1")).resolves.toBe("sk-revealed");
    expect(fetchMock.mock.calls).toEqual([["/api/keys/key-1/reveal"]]);
  });

  it("does not request anything without a key id", async () => {
    const fetchMock = stub(async () => ok("{}"));
    await expect(revealKeySecret("")).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns null for a refused reveal without reading its body", async () => {
    const response = refused(403);
    stub(async () => response);
    await expect(revealKeySecret("key-1")).resolves.toBeNull();
    expect(response.json).not.toHaveBeenCalled();
  });

  it.each([
    ["malformed", () => ok("<html>")],
    ["empty", () => ok("")],
    ["204", () => ok(null, 204)],
    ["null", () => ok("null")],
    ["non-string key", () => ok('{"key":42}')],
  ])("returns null for the %s success body", async (_name, response) => {
    stub(async () => response());
    await expect(revealKeySecret("key-1")).resolves.toBeNull();
  });

  it("returns null on a network failure and succeeds on the next attempt", async () => {
    const fetchMock = stub(async () => ok(JSON.stringify({ key: "sk-second" })));
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    await expect(revealKeySecret("key-1")).resolves.toBeNull();
    await expect(revealKeySecret("key-1")).resolves.toBe("sk-second");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
