// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const route = vi.hoisted(() => ({ id: "openrouter" }));
vi.mock("next/navigation", () => ({ useParams: () => route, useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }));
vi.mock("@/shared/constants/models", async (importOriginal) => ({
  ...await importOriginal(),
  getModelsByProviderId: () => [{ id: "shared-model", name: "Shared" }],
}));
import ProviderDetailPage from "../../src/app/(dashboard)/dashboard/providers/[id]/page.js";

const response = (data) => ({ ok: true, json: async () => data });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};

let host, root, pending, commits;
const flush = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); }); };
const render = async (id) => {
  route.id = id;
  await act(async () => { root.render(React.createElement(React.Profiler, {
    id: "provider", onRender: () => commits.push({
      text: host.textContent,
      proPlans: [...host.querySelectorAll("span")].filter((node) => node.textContent === "Pro").length,
      filter: host.querySelector('[aria-label="Filter connections"]')?.value,
      rows: [...host.querySelectorAll('[aria-label^="Select "]')].map((node) => node.getAttribute("aria-label")),
    }),
  }, React.createElement(ProviderDetailPage))); });
  await flush();
};
const click = async (button) => {
  expect(button).toBeTruthy();
  await act(async () => { button.click(); });
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  pending = deferred();
  commits = [];
  vi.stubGlobal("fetch", vi.fn((url, options) => {
    const path = String(url);
    if (path.includes("/models?refresh=1") || (path === "/api/models/test" && options?.method === "POST")) return pending.promise;
    if (path === "/api/providers") return Promise.resolve(response({ connections: ["openrouter", "siliconflow"].map((provider) => ({ id: provider, provider, name: provider, authType: "apikey", isActive: true })) }));
    if (path === "/api/provider-nodes") return Promise.resolve(response({ nodes: [] }));
    if (path.startsWith("/api/proxy-pools")) return Promise.resolve(response({ proxyPools: [] }));
    if (path.startsWith("/api/models/auto-sync")) return Promise.resolve(response({ providers: {} }));
    if (path.startsWith("/api/models/custom")) return Promise.resolve(response({ models: [] }));
    if (path.startsWith("/api/models/alias")) return Promise.resolve(response({ aliases: {} }));
    if (path.startsWith("/api/models/disabled") || path.startsWith("/api/models/enabled")) return Promise.resolve(response({ ids: [] }));
    return Promise.resolve(response({}));
  }));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });


it("isolates sibling identities through modal use, provider switches and freshness cleanup", async () => {
  // Keep React/tooltip scheduling real; control only the provenance clock.
  vi.useFakeTimers({ toFake: ["Date"] });
  const now = Date.parse("2026-11-08T00:00:00Z");
  vi.setSystemTime(now);
  const errors = vi.spyOn(console, "error");
  const timers = vi.spyOn(globalThis, "setTimeout");
  const cleared = vi.spyOn(globalThis, "clearTimeout");
  const previous = fetch.getMockImplementation();
  fetch.mockImplementation((url, options) => {
    const path = String(url);
    if (path.startsWith("/api/models/auto-sync?provider=")) {
      const id = new URL(path, "http://localhost").searchParams.get("provider");
      return Promise.resolve(response({ intervalHours: 2, providers: { [id]: {
        eligible: true, enabled: true, syncedAt: new Date(now - 3600000).toISOString(),
        models: [{ id: "shared-model", name: id + " catalog" }], newModelIds: [], removedModelIds: [],
      } } }));
    }
    if (path.startsWith("/api/providers/") && path.endsWith("/models")) {
      return Promise.resolve(response({ models: [{ id: "shared-model", name: route.id + " live" }] }));
    }
    if (path.startsWith("/api/models/enabled?providerAlias=openrouter")) {
      return Promise.resolve(response({ ids: ["shared-model"] }));
    }
    return previous(url, options);
  });
  const button = (label) => [...host.querySelectorAll("button")].find((node) => node.textContent.includes(label));
  const freshness = () => host.querySelector('dl[aria-label="Model list provenance"]').textContent;
  const freshnessTimer = () => {
    const index = timers.mock.calls.findLastIndex(([, delay]) => delay === 3600000);
    expect(index).toBeGreaterThanOrEqual(0);
    return { callback: timers.mock.calls[index][0], id: timers.mock.results[index].value };
  };
  try {
    await render("openrouter");
    expect(host.textContent).toContain("openrouter catalog");
    expect(freshness()).toContain("Within the configured sync interval.");
    const oldTimer = freshnessTimer();
    await click(host.querySelector('[aria-label="Select openrouter"]'));
    await click(button("Visible models"));
    await flush();
    expect(document.querySelector('[aria-label="Search visible models"]')).toBeTruthy();
    expect(document.body.textContent).toContain("openrouter live");
    expect(document.body.textContent).toContain("1 of 1 selected");
    expect(host.textContent).toContain("1 selected");

    await render("siliconflow");
    expect(cleared).toHaveBeenCalledWith(oldTimer.id);
    expect(document.querySelector('[aria-label="Search visible models"]')).toBeNull();
    expect(host.textContent).not.toContain("1 selected");
    expect(host.querySelector('[aria-label="Select siliconflow"]')).toBeTruthy();
    expect(host.textContent).toContain("siliconflow catalog");
    expect(host.textContent).not.toContain("openrouter catalog");
    await click(button("Visible models"));
    await flush();
    expect(document.body.textContent).toContain("siliconflow live");
    expect(document.body.textContent).toContain("Nothing selected");
    const liveTimer = freshnessTimer();
    const calls = fetch.mock.calls.length;
    vi.setSystemTime(now + 3600000);
    await act(async () => { liveTimer.callback(); });
    expect(freshness()).toContain("STALE.");
    expect(fetch).toHaveBeenCalledTimes(calls);
    expect(cleared).toHaveBeenCalledWith(liveTimer.id);

    vi.setSystemTime(now);
    await render("openrouter");
    expect(document.querySelector('[aria-label="Search visible models"]')).toBeNull();
    expect(host.textContent).toContain("openrouter catalog");
    expect(freshness()).toContain("Within the configured sync interval.");
    const lastTimer = freshnessTimer();
    await act(async () => { root.unmount(); });
    root = createRoot(host);
    expect(cleared).toHaveBeenCalledWith(lastTimer.id);
    expect(host.textContent).toBe("");
    expect(errors.mock.calls.filter((args) => /same key|duplicate.*key/i.test(args.join(" ")))).toEqual([]);
    expect(fetch.mock.calls.some(([, options]) => options?.method && options.method !== "GET")).toBe(false);
  } finally {
    timers.mockRestore();
    cleared.mockRestore();
    errors.mockRestore();
    vi.useRealTimers();
  }
});
