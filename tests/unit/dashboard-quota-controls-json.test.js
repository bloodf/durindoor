// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import QuotaThresholds from "../../src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaThresholds.js";
import { useAutoPing } from "../../src/app/(dashboard)/dashboard/usage/components/ProviderLimits/useAutoPing.js";

const settings = vi.hoisted(() => vi.fn());
vi.mock("@/store/settingsStore", () => ({ requestSettings: settings }));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root, container, fetchMock;
const response = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: vi.fn().mockImplementation(() => body instanceof Error ? Promise.reject(body) : Promise.resolve(body)) });
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };

beforeEach(() => {
  container = document.createElement("div"); document.body.append(container);
  root = createRoot(container);
  fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
  settings.mockReset();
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
