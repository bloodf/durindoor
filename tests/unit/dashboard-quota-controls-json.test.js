// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import QuotaThresholds from "../../src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaThresholds.js";
import { useAutoPing } from "../../src/app/(dashboard)/dashboard/usage/components/ProviderLimits/useAutoPing.js";

const settings = vi.hoisted(() => vi.fn());
vi.mock("@/store/settingsStore", () => ({ requestSettings: settings }));
// The real queue runs; this only records the rollback error, which the hook never renders.
const rollbacks = vi.hoisted(() => vi.fn());
vi.mock("@/shared/utils/latestIntentQueue", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    createLatestIntentQueue: (handlers) => actual.createLatestIntentQueue({
      ...handlers,
      onRollback: (...args) => { rollbacks(...args); handlers.onRollback(...args); }
    })
  };
});
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root, container, fetchMock;
const response = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: vi.fn().mockImplementation(() => body instanceof Error ? Promise.reject(body) : Promise.resolve(body)) });
const deferred = () => { let resolve, reject; const promise = new Promise((res, rej) => { resolve = res; reject = rej; }); return { promise, resolve, reject }; };

beforeEach(() => {
  container = document.createElement("div"); document.body.append(container);
  root = createRoot(container);
  fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
  settings.mockReset(); rollbacks.mockReset();
});
afterEach(async () => { await act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

describe("quota controls", () => {
  const connection = { id: "a/b ?", provider: "claude", quotaWindows: [{ key: "daily", percent: 10, effectivePercent: 10 }] };
  async function mountQuota(onSaved) { await act(() => root.render(React.createElement(QuotaThresholds, { connection, onSaved }))); }
  async function submit(value) {
    const input = container.querySelector("input"); input.value = value;
    await act(async () => { container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  }
  it("sends encoded PUT payload and invokes the callback even for an unparseable success body", async () => {
    const onSaved = vi.fn(); fetchMock.mockResolvedValue(response(new SyntaxError("bad JSON")));
    await mountQuota(onSaved); await submit("0");
    expect(fetchMock).toHaveBeenCalledWith("/api/providers/a%2Fb%20%3F/quota-threshold", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dimensionKey: "daily", percent: null }) });
    expect(onSaved).toHaveBeenCalledOnce(); expect(container.querySelector('[role="alert"]')).toBeNull();
  });
  it("shows the fixed HTTP error and preserves callback failures", async () => {
    const onSaved = vi.fn().mockRejectedValue(new Error("refresh failed"));
    fetchMock.mockResolvedValueOnce(response(new SyntaxError("bad error"), 503)).mockResolvedValueOnce(response({}));
    await mountQuota(onSaved); await submit("25");
    expect(container.querySelector('[role="alert"]').textContent).toBe("Could not save quota buffer.");
    expect(onSaved).not.toHaveBeenCalled();
    await submit("25"); expect(container.querySelector('[role="alert"]').textContent).toBe("refresh failed");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ dimensionKey: "daily", percent: 25 });
  });
  it("hydrates, serializes rapid intents, confirms server values and rolls back failures", async () => {
    const visibility = vi.fn(); let hook;
    settings.mockResolvedValue({ ok: true, json: async () => ({ claudeAutoPing: { connections: { "a/b": false } }, quotaVisibility: { claude: true } }) });
    function Harness() { hook = useAutoPing(visibility); return null; }
    await act(async () => { root.render(React.createElement(Harness)); });
    expect(settings).toHaveBeenCalledWith({ cache: "no-store" }); expect(visibility).toHaveBeenCalledWith({ claude: true });
    const first = deferred(); fetchMock.mockReturnValueOnce(first.promise).mockResolvedValueOnce(response({ enabled: false })).mockResolvedValueOnce(response(new SyntaxError("bad")));
    let pending;
    await act(async () => { pending = hook.toggleAutoPing("a/b", "claude", true); await hook.toggleAutoPing("a/b", "claude", false); });
    expect(hook.autoPingMaps.claude["a/b"]).toBe(false); expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => { first.resolve(response({ enabled: true })); await pending; });
    expect(fetchMock).toHaveBeenCalledTimes(2); expect(hook.autoPingMaps.claude["a/b"]).toBe(false);
    expect(fetchMock.mock.calls[0]).toEqual(["/api/providers/a%2Fb/auto-ping", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: true }) }]);
    await act(async () => { await hook.toggleAutoPing("a/b", "claude", true); });
    expect(hook.autoPingMaps.claude["a/b"]).toBe(false);
    fetchMock.mockResolvedValueOnce(response({}, 429));
    await act(async () => { await hook.toggleAutoPing("a/b", "claude", true); });
    expect(hook.autoPingMaps.claude["a/b"]).toBe(false);
  });
});

describe("auto-ping write policy", () => {
  let hook;
  const init = (enabled) => ({ method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled }) });
  const hydrated = { claudeAutoPing: { connections: { c1: true } }, codexAutoPing: { connections: { x1: false } } };
  async function mountHook({ ok = true, body = hydrated } = {}) {
    const visibility = vi.fn();
    const json = vi.fn().mockResolvedValue(body);
    settings.mockResolvedValue({ ok, json });
    function Harness() { hook = useAutoPing(visibility); return null; }
    await act(async () => { root.render(React.createElement(Harness)); });
    return { visibility, json };
  }
  async function toggle(id, provider, on) { await act(async () => { await hook.toggleAutoPing(id, provider, on); }); }

  it("sends only the encoded PATCH, with no other fetch options or settings writes", async () => {
    await mountHook();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ enabled: true })));
    await toggle("a/b ?#%", "codex", true);
    expect(fetchMock.mock.calls).toEqual([["/api/providers/a%2Fb%20%3F%23%25/auto-ping", init(true)]]);
    expect(hook.autoPingMaps.codex["a/b ?#%"]).toBe(true);
    expect(settings.mock.calls).toEqual([[{ cache: "no-store" }]]);
    expect(rollbacks).not.toHaveBeenCalled();
  });

  it("ignores unknown providers", async () => {
    await mountHook();
    await toggle("c1", "gemini", true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not read a failed settings body and starts with empty maps", async () => {
    const { visibility, json } = await mountHook({ ok: false });
    expect(json).not.toHaveBeenCalled();
    expect(hook.autoPingMaps).toEqual({ claude: {}, codex: {} });
    expect(visibility).toHaveBeenCalledWith({});
  });

  it.each([null, {}, { enabled: "true" }])("accepts success JSON %j as a confirmed off value", async (body) => {
    await mountHook();
    fetchMock.mockResolvedValue(new Response(JSON.stringify(body)));
    await toggle("x1", "codex", true);
    expect(hook.autoPingMaps.codex.x1).toBe(false);
    expect(rollbacks).not.toHaveBeenCalled();
  });

  it.each([
    ["empty 200", () => new Response("")],
    ["non-JSON 200", () => new Response("<html>")],
    ["empty 204", () => new Response(null, { status: 204 })],
    ["empty 205", () => new Response(null, { status: 205 })]
  ])("rolls back to the hydrated value on %s", async (_name, make) => {
    await mountHook();
    fetchMock.mockResolvedValue(make());
    await toggle("c1", "claude", false);
    expect(hook.autoPingMaps.claude.c1).toBe(true);
    expect(rollbacks).toHaveBeenCalledOnce();
    expect(rollbacks.mock.calls[0][3]).toBeInstanceOf(SyntaxError);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each([204, 205])("parses a %i body and keeps the original parse error", async (status) => {
    await mountHook();
    const failure = new SyntaxError("empty");
    const empty = response(failure, status);
    fetchMock.mockResolvedValue(empty);
    await toggle("c1", "claude", false);
    expect(empty.json).toHaveBeenCalledOnce();
    expect(rollbacks.mock.calls[0][3]).toBe(failure);
  });

  it.each([
    ["JSON error body", () => new Response(JSON.stringify({ error: "server text" }), { status: 400 }), 400],
    ["JSON null body", () => new Response("null", { status: 401, statusText: "Unauthorized" }), 401],
    ["non-JSON body", () => new Response("<html>", { status: 502, statusText: "Bad Gateway" }), 502],
    ["empty body", () => new Response(null, { status: 500 }), 500]
  ])("keeps the fixed status label and rolls back on a %s, without retrying", async (_name, make, status) => {
    await mountHook();
    fetchMock.mockResolvedValue(make());
    await toggle("c1", "claude", false);
    expect(rollbacks.mock.calls[0][3].message).toBe(`Auto-ping update failed (${status})`);
    expect(hook.autoPingMaps.claude.c1).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("passes a network failure through unchanged and rolls back", async () => {
    await mountHook();
    const failure = new TypeError("offline");
    fetchMock.mockRejectedValue(failure);
    await toggle("c1", "claude", false);
    expect(rollbacks.mock.calls[0][3]).toBe(failure);
    expect(hook.autoPingMaps.claude.c1).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("serializes per key, skips rollback for a superseded failure and rolls back to the last confirmed value", async () => {
    await mountHook();
    const first = deferred(), other = deferred(), second = deferred();
    fetchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(other.promise).mockReturnValueOnce(second.promise);
    let claude, codex;
    await act(async () => {
      claude = hook.toggleAutoPing("c1", "claude", false);
      codex = hook.toggleAutoPing("x1", "codex", true);
      await hook.toggleAutoPing("c1", "claude", true);
      await hook.toggleAutoPing("c1", "claude", false);
    });
    expect(fetchMock.mock.calls).toEqual([["/api/providers/c1/auto-ping", init(false)], ["/api/providers/x1/auto-ping", init(true)]]);
    expect(hook.autoPingMaps).toEqual({ claude: { c1: false }, codex: { x1: true } });

    await act(async () => { first.resolve(new Response("{}", { status: 503 })); });
    expect(rollbacks).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2]).toEqual(["/api/providers/c1/auto-ping", init(false)]);

    await act(async () => {
      other.resolve(new Response(JSON.stringify({ enabled: true })));
      second.resolve(new Response(JSON.stringify({ enabled: false })));
      await Promise.all([claude, codex]);
    });
    expect(hook.autoPingMaps).toEqual({ claude: { c1: false }, codex: { x1: true } });

    fetchMock.mockResolvedValue(new Response("", { status: 500 }));
    await toggle("c1", "claude", true);
    await toggle("x1", "codex", false);
    expect(hook.autoPingMaps).toEqual({ claude: { c1: false }, codex: { x1: true } });
  });
});
