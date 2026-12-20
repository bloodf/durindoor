// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useHeaderSearchStore } from "../../src/store/headerSearchStore.js";
import ProvidersPage from "../../src/app/(dashboard)/dashboard/providers/page.js";

const ok = (data) => ({ ok: true, json: async () => data });
let host, root;
const flush = () => new Promise((resolve) => setTimeout(resolve, 30));
const render = async () => { await act(async () => { root.render(React.createElement(ProvidersPage)); await flush(); }); };
const click = async (element) => { expect(element).toBeTruthy(); await act(async () => { element.click(); await flush(); }); };
const button = (text) => [...host.querySelectorAll("button")].find((node) => node.textContent.includes(text));

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.ui = "v5";
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); document.documentElement.removeAttribute("data-ui"); vi.unstubAllGlobals(); });

describe("providers", () => {
  it("searches unconfigured prefixes automatically, respects a chosen status and leaves LAN discovery idle", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      if (url === "/api/providers") return ok({ connections: [{ id: "a", provider: "openrouter", authType: "apikey", isActive: true }] });
      if (url === "/api/provider-nodes") return ok({ nodes: [
        { id: "openai-compatible-cloud", name: "Cloud endpoint", prefix: "custom-prefix", type: "openai-compatible" },
      ] });
      if (url === "/api/models/availability") return ok({ models: [] });
      return ok({});
    }));
    await render();
    const lan = host.querySelector('details[aria-label="LAN discovery"]');
    expect(lan.open).toBe(false);
    await click(lan.querySelector("summary"));
    expect(host.textContent).not.toContain("Cloud endpoint");
    expect(host.textContent).toContain("1 configured · Untested");
    expect(host.querySelector('a [role="switch"]')).toBeNull();

    const search = async (query) => act(async () => useHeaderSearchStore.getState().setQuery(query));
    await search("custom-prefix");
    expect(host.textContent).toContain("Cloud endpoint");
    await search("");
    expect(host.textContent).not.toContain("Cloud endpoint");
    await search("custom-prefix");
    await click(host.querySelector('[aria-label="Provider status"]'));
    await click([...document.querySelectorAll('[role="option"]')].find((option) => option.textContent.includes("Active only")));
    expect(host.textContent).not.toContain("Cloud endpoint");
    expect(host.textContent).toContain("No providers match");
    await click(button("Show all providers"));
    expect(host.textContent).toContain("Cloud endpoint");
    expect(useHeaderSearchStore.getState().query).toBe("");
    expect(fetch.mock.calls.some(([url, options]) => String(url).includes("discover") || options?.method === "POST")).toBe(false);
  });

  it("offers whole batches only for active groups outside narrowed results", async () => {
    const connections = [
      { id: "a", provider: "qwen", authType: "apikey", isActive: true },
      { id: "b", provider: "kiro", authType: "api_key", isActive: true },
      { id: "c", provider: "openai", authType: "apikey", isActive: false },
    ];
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      if (url === "/api/providers") return ok({ connections });
      if (url === "/api/provider-nodes") return ok({ nodes: [] });
      return ok({});
    }));
    await render();
    expect(button("Test all OAuth connections")).toBeTruthy();
    expect(button("Test all Free provider connections")).toBeTruthy();
    expect(button("Test all API Key connections")).toBeUndefined();
    await act(async () => useHeaderSearchStore.getState().setQuery("kiro"));
    expect(host.textContent).toContain("Kiro");
    expect(button("Test all")).toBeUndefined();
    await act(async () => useHeaderSearchStore.getState().setQuery(""));
    await click(host.querySelector('[aria-label="Provider status"]'));
    await click([...document.querySelectorAll('[role="option"]')].find((option) => option.textContent.includes("Deactivated")));
    expect(host.textContent).toContain("OpenAI");
    expect(button("Test all")).toBeUndefined();
    expect(fetch.mock.calls.some(([url]) => url === "/api/providers/test-batch")).toBe(false);
  });

  it("keeps the API key batch reachable for a custom key alone", async () => {
    const provider = "openai-compatible-cloud";
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      if (url === "/api/providers") return ok({ connections: [{ id: "a", provider, authType: "apikey", isActive: true }] });
      if (url === "/api/provider-nodes") return ok({ nodes: [{ id: provider, name: "Cloud", type: "openai-compatible" }] });
      return ok({});
    }));
    await render();
    await click(button("Test all API Key connections"));
    const requests = fetch.mock.calls.filter(([url]) => url === "/api/providers/test-batch");
    expect(requests).toHaveLength(1);
    expect(JSON.parse(requests[0][1].body)).toEqual({ mode: "apikey", providerId: null });
  });

  it("shows a load failure and retries the same requests", async () => {
    let fail = true;
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      if (fail && url === "/api/providers") return { ok: false, status: 503, json: async () => ({}) };
      if (url === "/api/providers") return ok({ connections: [] });
      if (url === "/api/provider-nodes") return ok({ nodes: [] });
      return ok({});
    }));
    await render(); expect(host.querySelector('[role="alert"]')?.textContent).toContain("could not be loaded");
    fail = false; await click(button("Retry"));
    expect(host.textContent).toContain("Providers");
    expect(fetch.mock.calls.filter(([url]) => url === "/api/providers")).toHaveLength(2);
  });
  it("names switches and retains rejected connection state", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url, options) => {
      if (options?.method) return { ok: false, status: 503, json: async () => ({}) };
      if (url === "/api/providers") return ok({ connections: [{ id: "a", provider: "openrouter", authType: "apikey", isActive: true }] });
      if (url === "/api/provider-nodes") return ok({ nodes: [] });
      return ok({});
    }));
    await render();
    const toggle = host.querySelector('[role="switch"][aria-label="Disable OpenRouter"]');
    expect(toggle).toBeTruthy(); expect(toggle.tabIndex).toBe(0);
    await click(toggle);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("previous state is retained");
    expect(button("Retry")).toBeTruthy(); expect(toggle.getAttribute("aria-checked")).toBe("true");
  });
  it("isolates overlapping provider saves and retries only accounts that failed", async () => {
    const custom = "openai-compatible-cloud";
    const rows = ["a", "b", "c"].map((id) => ({
      id, provider: id === "c" ? custom : "openrouter", authType: "apikey", isActive: true,
    }));
    const writes = [];
    let completeFirstVerification;
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url, options) => {
      if (options?.method === "PUT") {
        const id = url.split("/").at(-1);
        writes.push(id);
        if (id === "b" && writes.length === 2) return { ok: false, status: 503, json: async () => ({}) };
        rows.find((row) => row.id === id).isActive = false;
        return ok({});
      }
      if (url === "/api/providers") {
        const snapshot = ok({ connections: rows.map((row) => ({ ...row })) });
        if (++reads === 2) return new Promise((resolve) => { completeFirstVerification = () => resolve(snapshot); });
        return snapshot;
      }
      if (url === "/api/provider-nodes") return ok({ nodes: [{ id: custom, name: "Cloud endpoint", type: "openai-compatible" }] });
      if (url === "/api/models/availability") return ok({ models: [] });
      return ok({});
    }));
    await render();
    await click(host.querySelector('[aria-label="Disable OpenRouter"]'));
    await click(host.querySelector('[aria-label="Disable Cloud endpoint"]'));
    await act(async () => { completeFirstVerification(); await flush(); });
    expect(host.querySelector('[aria-label="Disable Cloud endpoint"]')).toBeNull();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("1 of 2");
    await click(button("Retry"));
    expect(writes).toEqual(["a", "b", "c", "b"]);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it("shows loading, then an empty filter result", async () => {
    let finish;
    vi.stubGlobal("fetch", vi.fn((url) => url === "/api/providers" ? new Promise((resolve) => { finish = resolve; }) : Promise.resolve(ok(url === "/api/provider-nodes" ? { nodes: [] } : {}))));
    await act(async () => { root.render(React.createElement(ProvidersPage)); await flush(); });
    expect(host.textContent).not.toContain("Manage provider connections");
    await act(async () => { finish(ok({ connections: [] })); await flush(); });
    expect(host.textContent).toContain("No custom providers");
    expect(button("Test all")).toBeUndefined();
  });
  it("blocks duplicate writes while pending and preserves the request body", async () => {
    let finish;
    vi.stubGlobal("fetch", vi.fn((url, options) => {
      if (options?.method === "PUT") return new Promise((resolve) => { finish = resolve; });
      return Promise.resolve(ok(url === "/api/providers" ? { connections: [{ id: "a", provider: "openrouter", authType: "apikey", isActive: true }] } : url === "/api/provider-nodes" ? { nodes: [] } : {}));
    }));
    await render();
    const toggle = host.querySelector('[role="switch"][aria-label="Disable OpenRouter"]');
    await click(toggle); expect(toggle.disabled).toBe(true);
    await click(toggle);
    const writes = fetch.mock.calls.filter(([, options]) => options?.method === "PUT");
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toBe("/api/providers/a");
    expect(JSON.parse(writes[0][1].body)).toEqual({ isActive: false });
    await act(async () => { finish({ ok: false, status: 503, json: async () => ({}) }); await flush(); });
    expect(toggle.disabled).toBe(false);
  });
  it.each(["malformed", "network"])("offers retry after %s response", async (failure) => {
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      if (url === "/api/providers") {
        if (failure === "network") throw new Error("offline");
        return ok({});
      }
      return ok(url === "/api/provider-nodes" ? { nodes: [] } : {});
    }));
    await render(); expect(host.querySelector('[role="alert"]')).toBeTruthy(); expect(button("Retry")).toBeTruthy();
  });

});

describe("API-key card account counting", () => {
  // openai renders in the API keys group, openrouter in the free-tier group.
  const cases = [["openai", "OpenAI"], ["openrouter", "OpenRouter"]]
    .flatMap(([provider, name]) => ["oauth", "access_token", "auth_token", "api_key"].map((authType) => [provider, authType, name]));
  it.each(cases)("counts and toggles a %s %s account on its key card", async (provider, authType, name) => {
    vi.stubGlobal("fetch", vi.fn(async (url, options) => {
      if (options?.method) return ok({});
      if (url === "/api/providers") return ok({ connections: [{ id: "a", provider, authType, isActive: true, testStatus: "active" }] });
      if (url === "/api/provider-nodes") return ok({ nodes: [] });
      return ok({});
    }));
    await render();
    const toggle = host.querySelector(`[role="switch"][aria-label="Disable ${name}"]`);
    expect(toggle).toBeTruthy();
    expect(host.textContent).toContain("1 Connected");
    await click(toggle);
    expect(fetch.mock.calls.filter(([, options]) => options?.method === "PUT").map(([url]) => url)).toEqual(["/api/providers/a"]);
  });
});
