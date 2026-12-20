// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let currentSearchParams = new URLSearchParams();
const replace = vi.fn();
const push = vi.fn();

vi.mock("next/navigation", () => ({
  useSearchParams: () => currentSearchParams,
  useRouter: () => ({ replace, push }),
}));

import TimelinePage from "@/app/(dashboard)/dashboard/timeline/page.js";

const trace = (id, model) => ({
  id,
  started_at: "2026-09-05T12:00:00.000Z",
  status: "ok",
  provider: "codex",
  model,
  connection_id: "fixture-connection",
  event_count: 1,
  fallback_count: 0,
  total_ms: 10,
});

const pageBody = (traces, pagination = {}) => ({
  traces,
  pagination: { page: 1, pageSize: 20, totalItems: traces.length, totalPages: 1, ...pagination },
});

const json = (body, init = {}) => new Response(JSON.stringify(body), init);
const raw = (body, init = {}) => new Response(body, init);
const pathOf = (url) => String(url).split("?")[0];

let routes;
let fetchMock;
let container;
let root;

const timelineCalls = () => fetchMock.mock.calls.filter(([url]) => pathOf(url) === "/api/timeline");
const alertText = () => container?.querySelector('[role="alert"]')?.textContent ?? "";
const busy = () => container?.querySelector("table")?.getAttribute("aria-busy") ?? null;

/** Drain the microtask queue and one macrotask turn so every effect settles. */
const flush = async () => {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
};

const mount = async () => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => { root.render(React.createElement(TimelinePage)); });
  await flush();
};

beforeEach(() => {
  routes = {
    "/api/timeline": () => json(pageBody([trace("t1", "gpt-5-a")])),
    "/api/settings": () => json({ enableProxyTimeline: true }),
    "/api/providers": () => json({ connections: [] }),
  };
  fetchMock = vi.fn(async (url, options) => {
    const handler = routes[pathOf(url)];
    if (!handler) throw new Error(`unexpected request: ${url}`);
    return handler(url, options);
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", class { close() {} });
  currentSearchParams = new URLSearchParams("view=table");
  replace.mockClear();
  push.mockClear();
});

afterEach(async () => {
  if (root) {
    await act(async () => root.unmount());
    root = null;
  }
  container?.remove();
  container = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("timeline dashboard JSON flow", () => {
  it("reads the timeline through the shared JSON client as a bare, abortable no-store GET", async () => {
    await mount();

    const calls = timelineCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe("/api/timeline?page=1&pageSize=20");
    // No method, headers or body: the read stays a bare GET with no default
    // Content-Type, and it still carries the caller's abort signal.
    expect(calls[0][1]).toStrictEqual({ cache: "no-store", signal: expect.any(AbortSignal) });
    expect(container.textContent).toContain("gpt-5-a");
    expect(alertText()).toBe("");
    expect(busy()).toBeNull();
  });

  it("keeps the fixed failure label on an HTTP error and never reads the error body", async () => {
    const failed = raw(JSON.stringify({ error: "secret upstream detail" }), { status: 500, statusText: "Server Error" });
    const body = vi.spyOn(failed, "json");
    routes["/api/timeline"] = () => failed;

    await mount();

    expect(alertText()).toContain("Failed to load timeline");
    expect(alertText()).not.toContain("secret upstream detail");
    expect(alertText()).not.toContain("Server Error");
    expect(body).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("gpt-5-a");
    // The failed load still releases the table.
    expect(busy()).toBeNull();
  });

  it("surfaces the parser's own error for a malformed body instead of an empty default", async () => {
    routes["/api/timeline"] = () => raw("not json");

    await mount();

    expect(alertText()).toMatch(/JSON/i);
    expect(alertText()).not.toContain("Failed to load timeline");
    expect(container.textContent).not.toContain("gpt-5-a");
  });

  it("does not report an empty 204 body as a successful empty timeline", async () => {
    routes["/api/timeline"] = () => raw(null, { status: 204 });

    await mount();

    expect(alertText()).toMatch(/JSON/i);
    expect(container.textContent).not.toContain("gpt-5-a");
    expect(busy()).toBeNull();
  });

  it("keeps a JSON null payload an error in the batched loader instead of an empty page", async () => {
    currentSearchParams = new URLSearchParams("view=table&pageSize=all");
    routes["/api/timeline"] = () => raw("null");

    await mount();

    // The null body is not replaced by an empty default: reading the page
    // fails on the null payload exactly like it did before the migration.
    expect(alertText()).toMatch(/traces/i);
    expect(container.textContent).not.toContain("gpt-5-a");
  });

  it("keeps paging through the server-bounded pages when pageSize=all", async () => {
    currentSearchParams = new URLSearchParams("view=table&pageSize=all");
    routes["/api/timeline"] = (url) => {
      const page = Number(new URLSearchParams(String(url).split("?")[1]).get("page"));
      if (page === 1) return json(pageBody([trace("t1", "model-one")], { pageSize: 100, totalItems: 2 }));
      return json(pageBody([trace("t2", "model-two")], { page: 2, pageSize: 100, totalItems: 2 }));
    };

    await mount();

    expect(timelineCalls().map(([url]) => url)).toEqual([
      "/api/timeline?page=1&pageSize=100",
      "/api/timeline?page=2&pageSize=100",
    ]);
    expect(container.textContent).toContain("model-one");
    expect(container.textContent).toContain("model-two");
    expect(alertText()).toBe("");
  });

  it("cancels the in-flight read on unmount and never reports the abort as an error", async () => {
    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    routes["/api/timeline"] = () => pending;

    await mount();

    const signal = timelineCalls()[0][1].signal;
    expect(signal.aborted).toBe(false);

    await act(async () => { root.unmount(); root = null; });

    expect(signal.aborted).toBe(true);

    // The late answer must not become an error or a fabricated empty result.
    await act(async () => {
      release(json(pageBody([trace("late", "late-model")])));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(alertText()).toBe("");
    expect(container.textContent).not.toContain("late-model");
  });

  it("keeps the newest response when a newer read supersedes an older one", async () => {
    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    let reads = 0;
    routes["/api/timeline"] = () => {
      reads += 1;
      return reads === 1 ? pending : json(pageBody([trace("t2", "newer-model")]));
    };

    await mount();
    expect(container.textContent).not.toContain("newer-model");

    currentSearchParams = new URLSearchParams("view=table&page=2");
    await act(async () => { root.render(React.createElement(TimelinePage)); });
    await flush();

    expect(container.textContent).toContain("newer-model");

    // The superseded read lands late and must be discarded.
    await act(async () => {
      release(json(pageBody([trace("t1", "stale-model")])));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.textContent).toContain("newer-model");
    expect(container.textContent).not.toContain("stale-model");
    expect(alertText()).toBe("");
  });

  it("still reads a minimal Response-like payload through the migrated reader", async () => {
    // The pre-existing suite drives this page with minimal `{ ok, json }`
    // payloads; the migrated reader must keep accepting that shape.
    routes["/api/timeline"] = () => ({ ok: true, json: async () => pageBody([trace("t1", "minimal-model")]) });
    routes["/api/settings"] = () => ({ ok: true, json: async () => ({ enableProxyTimeline: true }) });
    routes["/api/providers"] = () => ({ ok: true, json: async () => ({ connections: [] }) });

    await mount();

    expect(container.textContent).toContain("minimal-model");
    expect(alertText()).toBe("");
  });

  it("keeps the capture flag behind the settings store bridge", async () => {
    routes["/api/timeline"] = () => json(pageBody([]));
    routes["/api/settings"] = () => json({ enableProxyTimeline: false });

    await mount();

    expect(fetchMock.mock.calls.some(([url]) => pathOf(url) === "/api/settings")).toBe(true);
    expect(container.textContent).toContain("Timeline capture is off");
  });
});

it("does not show old results under new filters and can refresh without a route change", async () => {
  await mount();
  expect(container.textContent).toContain("gpt-5-a");
  currentSearchParams = new URLSearchParams("view=table&provider=other");
  routes["/api/timeline"] = () => raw("null");
  await act(async () => root.render(React.createElement(TimelinePage)));
  await flush();
  expect(alertText()).toContain("missing traces");
  expect(container.textContent).not.toContain("gpt-5-a");
  routes["/api/timeline"] = () => json(pageBody([trace("a/b ?", "new-filter-result")]));
  await act(async () => [...container.querySelectorAll("button")].find((node) => node.textContent.includes("Refresh")).click());
  await flush();
  expect(alertText()).toBe("");
  expect(container.querySelector('a[href="/dashboard/timeline/a%2Fb%20%3F"]')).not.toBeNull();
  expect(container.textContent).toContain("new-filter-result");
  expect(replace).not.toHaveBeenCalled();
});

it("opens date-filtered links in the table and clears active filters without losing the view", async () => {
  currentSearchParams = new URLSearchParams("startDate=2026-09-01&provider=codex&page=2");
  await mount();
  expect(timelineCalls()[0][0]).toContain("startDate=2026-09-01");
  await act(async () => [...container.querySelectorAll("button")].find((node) => node.textContent.includes("Clear filters")).click());
  expect(replace).toHaveBeenCalledWith("/dashboard/timeline?view=table");
});

it("keeps the table refresh available while the independent capture flag is pending", async () => {
  let finish;
  routes["/api/settings"] = () => new Promise((resolve) => { finish = resolve; });
  await mount();
  const refresh = [...container.querySelectorAll("button")].find((node) => node.textContent.includes("Refresh"));
  expect(refresh.disabled).toBe(false);
  expect(container.textContent).toContain("gpt-5-a");
  await act(async () => finish(json({ enableProxyTimeline: true })));
});

it("reports the state of the current stream after a change of filter or pause", async () => {
  const sources = [];
  vi.stubGlobal("EventSource", class {
    constructor() { sources.push(this); }
    close = vi.fn();
  });
  await mount();
  const toggle = () => container.querySelector('[aria-label="Live timeline updates"]');
  await act(async () => toggle().click());
  expect(container.textContent).toContain("Connecting to updates");
  await act(async () => sources[0].onopen());
  expect(container.textContent).toContain("Listening for updates");
  currentSearchParams = new URLSearchParams("view=table&provider=fixture");
  await act(async () => root.render(React.createElement(TimelinePage)));
  expect(sources[0].close).toHaveBeenCalledOnce();
  expect(sources[0].onopen).toBeNull();
  expect(container.textContent).toContain("Connecting to updates");
  await act(async () => sources[1].onerror());
  expect(container.textContent).toContain("Reconnecting to updates");
  await act(async () => toggle().click());
  expect(sources[1].close).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("Live updates paused");
});
