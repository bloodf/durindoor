// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "openrouter" }), useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }) }));
vi.mock("motion/react", async (original) => ({ ...await original(), useReducedMotion: () => true }));
import { useNotificationStore } from "../../src/store/notificationStore.js";
import ProviderDetailPage from "../../src/app/(dashboard)/dashboard/providers/[id]/page.js";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root; let host;
afterEach(async () => { if (root) await act(async () => root.unmount()); host?.remove(); delete document.documentElement.dataset.ui; vi.unstubAllGlobals(); });
async function flush() { for (let i = 0; i < 6; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); }
describe("provider detail request preservation", () => {
  it("retries unavailable connections and protects existing strategy overrides after failed settings reads or writes", async () => {
    let state = "connections-unavailable";
    const patches = [];
    const saved = { openrouter: { fallbackStrategy: "cache-affinity" }, codex: { fallbackStrategy: "earliest-reset" } };
    const response = (data, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 503, json: async () => data });
    vi.stubGlobal("fetch", vi.fn((url, options = {}) => {
      if (url === "/api/providers") {
        if (state === "connections-unavailable") return response({}, false);
        return response({ connections: [{ id: "c1", provider: "openrouter", name: "work", authType: "apikey", isActive: true }] });
      }
      if (url === "/api/provider-nodes") return response({ nodes: [] });
      if (url.startsWith("/api/proxy-pools")) return response({ proxyPools: [] });
      if (url.startsWith("/api/models/")) return response({ ids: [], aliases: {}, models: [] });
      if (url !== "/api/settings") return response({});
      if (options.method === "PATCH") {
        patches.push(JSON.parse(options.body));
        return response({}, state !== "patch-failure");
      }
      if (state === "malformed") return response({ providerStrategies: [] });
      return response({ providerStrategies: saved }, state !== "read-failure");
    }));
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => root.render(React.createElement(ProviderDetailPage)));
    await flush();
    const warning = [...host.querySelectorAll('[role="alert"]')].find((el) => el.textContent.includes("connections could not be loaded"));
    expect(warning).toBeTruthy();
    expect(host.textContent).not.toContain("No connections yet");
    state = "loaded";
    await act(async () => warning.querySelector("button").click());
    await flush();
    expect(host.querySelector('[aria-label="Disable work"]')).toBeTruthy();
    const roundRobin = host.querySelector('[aria-label="Toggle round robin"]');
    const affinity = host.querySelector('[aria-label="Toggle cache affinity"]');
    const routing = roundRobin.closest("details");
    expect(routing.open).toBe(false);
    await act(async () => routing.querySelector("summary").click());
    expect(affinity.getAttribute("aria-checked")).toBe("true");
    for (const failure of ["read-failure", "malformed", "patch-failure"]) {
      state = failure;
      await act(async () => roundRobin.click());
      await flush();
      expect(affinity.getAttribute("aria-checked")).toBe("true");
      expect(roundRobin.getAttribute("aria-checked")).toBe("false");
      expect(useNotificationStore.getState().notifications.at(-1)?.message).toContain("last confirmed value");
    }
    expect(patches).toEqual([{ providerStrategies: { ...saved, openrouter: { fallbackStrategy: "round-robin", stickyRoundRobinLimit: 1 } } }]);
    useNotificationStore.getState().clearAll();
  });

  it("preserves initial reads and connection and strategy writes", async () => {
    document.documentElement.dataset.ui = "v5";
    const calls = [];
    vi.stubGlobal("fetch", vi.fn((url, options = {}) => {
      const path = String(url);
      calls.push({ url: path, method: options.method || "GET", body: options.body ? JSON.parse(options.body) : undefined });
      let data = {};
      if (path === "/api/providers") data = { connections: [{ id: "c1", provider: "openrouter", name: "main", authType: "apikey", isActive: true }] };
      if (path === "/api/provider-nodes") data = { nodes: [] };
      if (path.startsWith("/api/proxy-pools")) data = { proxyPools: [] };
      if (path.startsWith("/api/models/")) data = { ids: [], aliases: {}, models: [], providers: { openrouter: { eligible: false } } };
      if (path === "/api/providers/c1") data = { connection: { id: "c1", provider: "openrouter", name: "main", authType: "apikey", isActive: false } };
      return Promise.resolve({ ok: true, status: 200, json: async () => data });
    }));
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    await act(async () => root.render(React.createElement(ProviderDetailPage))); await flush();
    const visibilityUrl = "/api/provider-models?provider=openrouter";
    expect(calls.filter(({ url }) => url === visibilityUrl)).toEqual([
      { url: visibilityUrl, method: "GET", body: undefined },
    ]);
    // The mounted visibility effect may run on either side of auto-sync.
    // Preserve the exact pre-existing request order independently of that effect.
    expect(calls.filter(({ url }) => url !== visibilityUrl).map(({ url, method }) => [method, url])).toEqual([
      ["GET", "/api/models"], ["GET", "/api/models/custom"], ["GET", "/api/combos"],
      ["GET", "/api/provider-nodes"], ["GET", "/api/providers"], ["GET", "/api/provider-nodes"],
      ["GET", "/api/proxy-pools?isActive=true"], ["GET", "/api/settings"], ["GET", "/api/models/alias"],
      ["GET", "/api/models/custom"], ["GET", "/api/models/disabled?providerAlias=openrouter"],
      ["GET", "/api/models/enabled?providerAlias=openrouter"], ["GET", "/api/providers/openrouter/readiness"],
      ["GET", "/api/providers/openrouter/routing"], ["GET", "/api/models/auto-sync?provider=openrouter"],
    ]);
    const connectionToggle = host.querySelector('[aria-label="Disable main"]'); expect(connectionToggle).toBeTruthy();
    await act(async () => connectionToggle.click()); await flush();
    const strategyToggle = host.querySelector('[aria-label="Toggle round robin"]'); expect(strategyToggle).toBeTruthy();
    await act(async () => strategyToggle.click()); await flush();
    expect(calls.filter((call) => call.method !== "GET")).toEqual([
      { url: "/api/providers/c1", method: "PUT", body: { isActive: false } },
      { url: "/api/settings", method: "PATCH", body: { providerStrategies: { openrouter: { fallbackStrategy: "round-robin", stickyRoundRobinLimit: 1 } } } },
    ]);
  });
});
