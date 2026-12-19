// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/shared/ui/components/Card.jsx", () => ({
  Card: ({ children }) => React.createElement("section", null, children),
  CardHeader: ({ title }) => React.createElement("h2", null, title),
  CardContent: ({ children }) => React.createElement("div", null, children),
}));
vi.mock("@/shared/ui/components/Button.jsx", () => ({ default: ({ children, loading: _loading, ...props }) => React.createElement("button", props, children) }));
vi.mock("@/shared/ui/components/Drawer.jsx", () => ({ default: ({ open, children, title }) => open ? React.createElement("aside", null, React.createElement("h2", null, title), children) : null }));
vi.mock("@/shared/ui/components/Pagination.jsx", () => ({ default: ({ page, rowsPerPage, onRowsPerPageChange, onPage }) => React.createElement(React.Fragment, null,
  React.createElement("output", null, page + "/" + rowsPerPage),
  React.createElement("button", { onClick: () => onRowsPerPageChange("all") }, "All rows"),
  React.createElement("button", { onClick: () => onPage(2) }, "Next page"),
) }));
vi.mock("@/shared/ui/components/Select.jsx", () => ({ default: ({ options, value, onChange }) => React.createElement("select", {
  value, "data-options": JSON.stringify(options), onChange: (event) => onChange(event.target.value),
}, options.map(({ value, label }) => React.createElement("option", { key: value, value }, label))) }));
vi.mock("@/shared/ui/components/Badge.jsx", () => ({ Badge: ({ children }) => React.createElement("span", null, children) }));
vi.mock("@/shared/utils/cn", () => ({ cn: (...classes) => classes.filter(Boolean).join(" ") }));
vi.mock("@/shared/constants/providers", () => ({ AI_PROVIDERS: {}, getProviderByAlias: () => null }));

import RequestDetailsTab from "@/app/(dashboard)/dashboard/usage/components/RequestDetailsTab.js";

const detail = {
  id: "request-1",
  timestamp: "2026-09-01T00:00:00.000Z",
  provider: "openai",
  model: "gpt-test",
  status: "success",
  latency: { ttft: 10, total: 20 },
  tokens: { prompt_tokens: 2, completion_tokens: 3 },
  request: { redacted: true, version: 1, present: true, type: "object", bytes: 111 },
  providerRequest: { redacted: true, version: 1, present: true, type: "object", bytes: 222 },
  providerResponse: { redacted: true, version: 1, present: true, type: "object", bytes: 333 },
  response: { redacted: true, version: 1, present: true, type: "object", bytes: 444 },
};

function mockSettingsResponse(enableObservability) {
  return (url) => {
    if (String(url) === "/api/settings") {
      return Promise.resolve({ ok: true, json: async () => ({ enableObservability }) });
    }
    if (String(url).startsWith("/api/usage/request-details")) {
      return Promise.resolve({ ok: true, json: async () => ({ details: [], pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 } }) });
    }
    if (String(url) === "/api/usage/providers") {
      return Promise.resolve({ ok: true, json: async () => ({ providers: [{ id: "openai", name: "OpenAI" }] }) });
    }
    return Promise.resolve({ ok: true, json: async () => ({ nodes: [] }) });
  };
}

const BAD_BODIES = [
  ["malformed 200", () => new Response("{not json", { status: 200 }), SyntaxError],
  ["empty 204", () => new Response(null, { status: 204 }), SyntaxError],
  ["empty 205", () => new Response(null, { status: 205 }), SyntaxError],
  ["literal null", () => new Response("null", { status: 200 }), TypeError],
];

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status });

const detailsPage = (models, pagination = {}) => jsonResponse({
  details: models.map((model) => ({ ...detail, id: model, model })),
  pagination: { page: 1, totalItems: models.length, totalPages: 1, ...pagination },
});

/** Inert transport: every route returns a fresh Response unless a test overrides it. */
function stubRoutes({ nodes, providers, details } = {}) {
  const settings = mockSettingsResponse(true);
  const fetchMock = vi.fn(async (url, options) => {
    if (url === "/api/provider-nodes") return nodes ? nodes() : jsonResponse({ nodes: [] });
    if (url === "/api/usage/providers") return providers ? providers() : jsonResponse({ providers: [] });
    if (url.startsWith("/api/usage/request-details")) return details ? details(url, options) : detailsPage([]);
    return settings(url, options);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const callsTo = (fetchMock, prefix) => fetchMock.mock.calls.filter(([url]) => url.startsWith(prefix));
const pageOf = (url) => Number(new URL(url, "http://localhost").searchParams.get("page"));

/** The provider-name cache is module state, so cache assertions need an unused module instance. */
async function loadFreshTab() {
  vi.resetModules();
  return (await import("@/app/(dashboard)/dashboard/usage/components/RequestDetailsTab.js")).default;
}

describe("Request Details metadata-only UI", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("explains all four redacted stages and offers no raw payload copy or view path", async () => {
    globalThis.fetch = vi.fn(async (url) => ({
      ok: true,
      json: async () => String(url).startsWith("/api/usage/request-details")
        ? { details: [detail], pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 } }
        : String(url) === "/api/usage/providers"
          ? { providers: [{ id: "openai", name: "OpenAI" }] }
          : { nodes: [] },
    }));

    await act(async () => {
      root.render(React.createElement(RequestDetailsTab));
      await Promise.resolve();
      await Promise.resolve();
    });
    const detailButton = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Detail");
    await act(async () => detailButton.click());

    const drawerTitle = container.querySelector("aside h2");
    expect(drawerTitle.textContent).toBe("Request details");
    expect(drawerTitle.querySelector('[data-i18n-skip="true"]')).not.toBeNull();
    expect(container.textContent).toContain("Payloads intentionally redacted");
    for (const label of ["Client request", "Provider request", "Provider response", "Client response"]) {
      expect(container.textContent).toContain(label);
    }
    for (const bytes of ["111 bytes", "222 bytes", "333 bytes", "444 bytes"]) {
      expect(container.textContent).toContain(bytes);
    }
    // Copy all is allowed (it composes the already-redacted metadata row) —
    // a raw payload copy/view path is what must never exist.
    expect(container.textContent).not.toMatch(/Provider Response \(Raw\)|Client Request \(Input\)|No data available/);
  });

  it("copy all composes the redacted detail row, never raw payload bytes", async () => {
    globalThis.fetch = vi.fn(async (url) => ({
      ok: true,
      json: async () => String(url).startsWith("/api/usage/request-details")
        ? { details: [detail], pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 } }
        : String(url) === "/api/usage/providers"
          ? { providers: [{ id: "openai", name: "OpenAI" }] }
          : { nodes: [] },
    }));
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    await act(async () => {
      root.render(React.createElement(RequestDetailsTab));
      await Promise.resolve();
      await Promise.resolve();
    });
    const detailButton = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Detail");
    await act(async () => detailButton.click());

    const copyAllButton = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Copy all");
    expect(copyAllButton).toBeDefined();
    await act(async () => { copyAllButton.click(); });

    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = JSON.parse(writeText.mock.calls[0][0]);
    expect(copied.id).toBe("request-1");
    expect(copied.request).toEqual(detail.request);
    expect(container.textContent).toContain("Copied");
  });

  it.each([{ cached_tokens: 25 }, { prompt_tokens_details: { cached_tokens: 25 } }])(
    "derives tok/s (excluding TTFT) and cache-hit % from %j", async (cached) => {
    const cachedDetail = {
      ...detail,
      id: "request-2",
      latency: { ttft: 10, total: 20 },
      tokens: { prompt_tokens: 100, completion_tokens: 3, ...cached },
    };
    globalThis.fetch = vi.fn(async (url) => ({
      ok: true,
      json: async () => String(url).startsWith("/api/usage/request-details")
        ? { details: [cachedDetail], pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 } }
        : String(url) === "/api/usage/providers"
          ? { providers: [{ id: "openai", name: "OpenAI" }] }
          : { nodes: [] },
    }));

    await act(async () => {
      root.render(React.createElement(RequestDetailsTab));
      await Promise.resolve();
      await Promise.resolve();
    });

    // completion_tokens 3 / ((20-10)ms / 1000) = 300 tok/s.
    expect(container.textContent).toContain("300.0");
    // cached 25 / prompt 100 = 25%.
    expect(container.textContent).toContain("25%");

    const detailButton = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Detail");
    await act(async () => detailButton.click());
    expect(container.textContent).toContain("300.0 tok/s");
  });

  it("shows the received HTTP status without logging a second error", async () => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    const json = vi.fn();
    const fallback = mockSettingsResponse(true);
    vi.stubGlobal("fetch", vi.fn((url) => String(url).startsWith("/api/usage/request-details")
      ? Promise.resolve({ ok: false, status: 500, json })
      : fallback(url)));

    await act(async () => root.render(React.createElement(RequestDetailsTab)));

    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Request details failed: 500");
    expect(json).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it.each([
    ["transport", new TypeError("Network connection lost"), (error) => Promise.reject(error)],
    ["empty 204 JSON parse", new SyntaxError("Unexpected end of JSON input"), (error) => Promise.resolve({
      ok: true, status: 204, json: async () => { throw error; },
    })],
    ["JSON parse", new SyntaxError("Invalid JSON"), (error) => Promise.resolve({
      ok: true,
      json: async () => { throw error; },
    })],
  ])("keeps diagnostics for unexpected %s failures", async (_kind, error, fail) => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    const fallback = mockSettingsResponse(true);
    vi.stubGlobal("fetch", vi.fn((url) => String(url).startsWith("/api/usage/request-details")
      ? fail(error)
      : fallback(url)));

    await act(async () => root.render(React.createElement(RequestDetailsTab)));

    expect(container.querySelector('[role="alert"]')?.textContent).toBe(error.message);
    expect(logError).toHaveBeenCalledExactlyOnceWith("Failed to fetch request details:", error);
  });

  it("fetches all pages with the original signal and bare GET options", async () => {
    const fallback = mockSettingsResponse(true);
    const fetchMock = vi.fn((url, options) => {
      if (!String(url).startsWith("/api/usage/request-details")) return fallback(url, options);
      const params = new URL(String(url), "http://localhost").searchParams;
      const page = Number(params.get("page"));
      return Promise.resolve({ ok: true, json: async () => ({
        details: [{ ...detail, id: `request-${page}`, model: `model-${page}` }],
        pagination: { page, totalItems: 2, totalPages: 2 },
      }) });
    });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(React.createElement(RequestDetailsTab)));
    await act(async () => Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "All rows").click());
    expect(container.textContent).toContain("model-1");
    expect(container.textContent).toContain("model-2");
    const calls = fetchMock.mock.calls.filter(([url]) => String(url).includes("pageSize=100"));
    expect(calls.map(([url]) => new URL(String(url), "http://localhost").searchParams.get("page"))).toEqual(["1", "2"]);
    expect(Object.keys(calls[0][1])).toEqual(["signal"]);
    expect(calls[0][1].signal).toBe(calls[1][1].signal);
  });

  it("aborts an obsolete request and ignores its late result", async () => {
    const fallback = mockSettingsResponse(true);
    let finishFirst;
    const calls = [];
    vi.stubGlobal("fetch", vi.fn((url, options) => {
      if (!String(url).startsWith("/api/usage/request-details")) return fallback(url, options);
      calls.push(options.signal);
      if (calls.length === 1) return new Promise((resolve) => { finishFirst = resolve; });
      return Promise.resolve({ ok: true, json: async () => ({ details: [{ ...detail, model: "new-model" }], pagination: { page: 1, totalItems: 1, totalPages: 1 } }) });
    }));
    await act(async () => root.render(React.createElement(RequestDetailsTab, { resetNonce: 0 })));
    await act(async () => root.render(React.createElement(RequestDetailsTab, { resetNonce: 1 })));
    expect(calls[0].aborted).toBe(true);
    await act(async () => finishFirst({ ok: true, json: async () => ({ details: [{ ...detail, model: "stale-model" }] }) }));
    expect(container.textContent).toContain("new-model");
    expect(container.textContent).not.toContain("stale-model");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  const mount = (Component = RequestDetailsTab, props = {}) => act(async () => root.render(React.createElement(Component, props)));
  const remount = async (Component) => {
    act(() => root.unmount());
    root = createRoot(container);
    await mount(Component);
  };
  const settle = (assertion) => act(() => vi.waitFor(assertion));
  const clickButton = (label) => act(async () => Array.from(container.querySelectorAll("button")).find((button) => button.textContent === label).click());
  const alertText = () => container.querySelector('[role="alert"]')?.textContent;

  it("offers Refresh without an empty table after a failed read and recovers on retry", async () => {
    const details = vi.fn()
      .mockImplementationOnce(() => jsonResponse({}, 503))
      .mockImplementationOnce(() => detailsPage(["recovered"]));
    stubRoutes({ details });
    await mount();
    expect(alertText()).toBe("Request details failed: 503");
    expect(container.querySelector("table")).toBeNull();
    expect(container.textContent).not.toContain("No request details found");

    await clickButton("Refresh");
    expect(details.mock.calls.map(([url]) => pageOf(url))).toEqual([1, 1]);
    expect(alertText()).toBeUndefined();
    expect(container.querySelector("table").textContent).toContain("recovered");
    expect(container.querySelector("output").textContent).toBe("1/20");
  });

  it("keeps a single editable date range across disclosure changes and refreshes", async () => {
    const fetchMock = stubRoutes({
      details: (url) => url.includes("endDate=") ? jsonResponse({}, 503) : detailsPage(["model"]),
    });
    await mount();
    const toggle = container.querySelector("button[aria-controls]");
    const panel = document.getElementById(toggle.getAttribute("aria-controls"));
    const dates = container.querySelectorAll('input[type="datetime-local"]');
    expect(dates).toHaveLength(2);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(panel.classList.contains("hidden")).toBe(true);
    expect(panel.classList.contains("sm:contents")).toBe(true);
    expect(container.textContent).not.toContain("Clear filters");
    const reads = () => callsTo(fetchMock, "/api/usage/request-details");
    const params = () => new URL(reads().at(-1)[0], "http://localhost").searchParams;
    const edit = (input, value) => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await clickButton("Date range");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(panel.classList.contains("hidden")).toBe(false);
    expect(reads()).toHaveLength(1);
    await edit(dates[0], "2026-09-01T09:30");
    expect(toggle.textContent).toBe("Date range active");
    await edit(dates[1], "2026-09-02T11:15");
    await clickButton("Date range active");
    expect(panel.classList.contains("hidden")).toBe(true);
    expect(alertText()).toBe("Request details failed: 503");
    expect(panel.querySelector('[role="alert"]')).toBeNull();
    await clickButton("Refresh");
    expect(reads()).toHaveLength(4);
    expect(params().get("startDate")).toBe("2026-09-01T09:30");
    expect(params().get("endDate")).toBe("2026-09-02T11:15");
    await clickButton("Date range active");
    expect(panel.querySelector("input")).toBe(dates[0]);
    expect(dates[0].value).toBe("2026-09-01T09:30");
    await edit(dates[0], "2026-09-01T10:00");
    expect(params().get("startDate")).toBe("2026-09-01T10:00");
    await clickButton("Date range active");
    await clickButton("Clear filters");
    expect(params().has("startDate")).toBe(false);
    expect(params().has("endDate")).toBe(false);
    expect(Array.from(dates, (input) => input.value)).toEqual(["", ""]);
    expect(toggle.textContent).toBe("Date range");
    expect(container.textContent).not.toContain("Clear filters");
    expect(alertText()).toBeUndefined();
  });

  it("starts a new filter on page one and removes unmatched rows even on failure", async () => {
    const fetchMock = stubRoutes({
      providers: () => jsonResponse({ providers: [{ id: "openai", name: "OpenAI" }] }),
      details: (url) => url.includes("provider=")
        ? jsonResponse({}, 503)
        : detailsPage(["previous-model"], { page: pageOf(url), totalPages: 2 }),
    });
    await mount();
    await clickButton("Next page");
    const select = container.querySelector("select");
    await act(async () => {
      select.value = "openai";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const urls = callsTo(fetchMock, "/api/usage/request-details").map(([url]) => url);
    expect(urls.map(pageOf)).toEqual([1, 2, 1]);
    expect(urls.at(-1)).toContain("provider=openai");
    expect(alertText()).toBe("Request details failed: 503");
    expect(container.textContent).not.toContain("previous-model");
  });

  it("keeps the last successful page label when the requested page is invalid", async () => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = stubRoutes({ details: (url) =>
      detailsPage([pageOf(url) === 1 ? "original" : "wrong-page"], { page: 1, totalPages: 2 }) });
    await mount();
    await clickButton("Next page");
    expect(alertText()).toBe("Invalid request details response");
    expect(container.textContent).toContain("original");
    expect(container.textContent).not.toContain("wrong-page");
    expect(container.querySelector("output").textContent).toBe("1/20");
    expect(callsTo(fetchMock, "/api/usage/request-details").map(([url]) => pageOf(url))).toEqual([1, 2]);
    expect(logError).toHaveBeenCalledExactlyOnceWith("Failed to fetch request details:", expect.any(TypeError));
  });

  it("discards a late page after changing the controlled provider filter", async () => {
    let finish;
    const fetchMock = stubRoutes({
      providers: () => jsonResponse({ providers: [{ id: "openai", name: "OpenAI" }] }),
      details: (url) => {
        if (pageOf(url) === 2) return new Promise((resolve) => { finish = resolve; });
        return detailsPage([url.includes("provider=") ? "filtered" : "original"], { totalPages: 2 });
      },
    });
    await mount();
    await clickButton("Next page");
    expect(container.textContent).not.toContain("original");
    const select = container.querySelector("select");
    await act(async () => {
      select.value = "openai";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => finish(detailsPage(["obsolete"], { page: 2, totalPages: 2 })));
    expect(select.value).toBe("openai");
    expect(container.textContent).toContain("filtered");
    expect(container.textContent).not.toContain("obsolete");
    expect(container.querySelector("output").textContent).toBe("1/20");
    expect(alertText()).toBeUndefined();
    expect(callsTo(fetchMock, "/api/usage/request-details").map(([url]) => pageOf(url))).toEqual([1, 2, 1]);
  });

  it.each([
    ["missing rows", {}],
    ["non-array rows", { details: {} }],
    ["null row", { details: [null] }],
    ["obsolete JSON type", { details: [{ ...detail, request: { ...detail.request, type: "json" } }] }],
    ["unversioned metadata", { details: [{ ...detail, response: { present: false, type: "none" } }] }],
    ["unexpected payload", { details: [{ ...detail, request: { ...detail.request, secret: "private" } }] }],
    ["invalid page count", { details: [detail], pagination: { totalPages: -1 } }],
  ])("rejects %s before exposing a detail", async (_label, body) => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    stubRoutes({ details: () => jsonResponse(body) });
    await mount();
    expect(alertText()).toBe("Invalid request details response");
    expect(container.textContent).not.toContain(detail.model);
    expect(logError).toHaveBeenCalledExactlyOnceWith("Failed to fetch request details:", expect.any(TypeError));
  });

  it("mounts the redacted JSON fields only while their tree is expanded", async () => {
    stubRoutes({ details: () => detailsPage(["first"]) });
    await mount();
    await clickButton("Detail");
    const tree = Array.from(container.querySelectorAll("details")).find((node) => node.textContent.includes("Raw detail"));
    expect(tree.textContent).not.toContain("providerRequest");
    await act(async () => {
      tree.open = true;
      tree.dispatchEvent(new Event("toggle"));
    });
    expect(tree.textContent).toContain("providerRequest");
    expect(tree.textContent).not.toContain("redacted:");
  });

  it("cancels manual refresh on unmount", async () => {
    const fetchMock = stubRoutes({ details: vi.fn()
      .mockResolvedValueOnce(detailsPage(["first"]))
      .mockImplementation(() => new Promise(() => {})) });
    await mount();
    await clickButton("Refresh");
    const calls = callsTo(fetchMock, "/api/usage/request-details");
    expect(calls).toHaveLength(2);
    const { signal } = calls[1][1];
    expect(signal.aborted).toBe(false);
    await act(async () => root.render(null));
    expect(signal.aborted).toBe(true);
  });

  it("clears the inspector on reset and ignores late copy feedback for the previous row", async () => {
    let finish;
    const writeText = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    stubRoutes({ details: vi.fn().mockResolvedValueOnce(detailsPage(["first"])).mockResolvedValueOnce(detailsPage(["second"])) });
    await mount();
    await clickButton("Detail");
    await clickButton("Copy all");
    await mount(RequestDetailsTab, { resetNonce: 1 });
    expect(container.querySelector("aside")).toBeNull();
    await clickButton("Detail");
    await act(async () => finish());
    expect(container.querySelector("aside").textContent).toContain("second");
    expect(container.textContent).not.toContain("Copied");
  });

  it("sends bare metadata reads and signal-only page reads", async () => {
    const fetchMock = stubRoutes();
    await mount(await loadFreshTab());
    await settle(() => expect(callsTo(fetchMock, "/api/provider-nodes")).toHaveLength(1));

    expect(callsTo(fetchMock, "/api/provider-nodes")).toEqual([["/api/provider-nodes"]]);
    expect(callsTo(fetchMock, "/api/usage/providers")).toEqual([["/api/usage/providers"]]);
    const [[url, options]] = callsTo(fetchMock, "/api/usage/request-details");
    expect(url).toBe("/api/usage/request-details?page=1&pageSize=20");
    expect(Object.keys(options)).toEqual(["signal"]);
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it.each(BAD_BODIES)("rejects a request page on a %s response", async (_kind, respond, ErrorType) => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    stubRoutes({ details: respond });
    await mount();

    await settle(() => expect(logError).toHaveBeenCalledExactlyOnceWith("Failed to fetch request details:", expect.any(ErrorType)));
    expect(alertText()).toBe(logError.mock.calls[0][1].message);
  });

  it.each([401, 404, 503])("rejects HTTP %i before reading the page body", async (status) => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    const json = vi.fn(async () => ({ error: "server detail" }));
    stubRoutes({ details: () => ({ ok: false, status, statusText: "Nope", json }) });
    await mount();

    await settle(() => expect(alertText()).toBe(`Request details failed: ${status}`));
    expect(json).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("accepts JSON metadata from HTTP error statuses and caches the node names", async () => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = stubRoutes({
      nodes: () => jsonResponse({ nodes: [{ id: "node-1", name: "Private node" }] }, 500),
      providers: () => jsonResponse({ providers: [{ id: "node-1", name: "Listed provider" }] }, 403),
      details: () => jsonResponse({ details: [{ ...detail, provider: "node-1" }] }),
    });
    const Tab = await loadFreshTab();
    await mount(Tab);

    await settle(() => expect(container.textContent).toContain("Private node"));
    expect(JSON.parse(container.querySelector("select").dataset.options)).toContainEqual({ value: "node-1", label: "Listed provider" });
    await remount(Tab);
    await settle(() => expect(container.textContent).toContain("Private node"));
    expect(callsTo(fetchMock, "/api/usage/providers")).toHaveLength(2);
    expect(callsTo(fetchMock, "/api/provider-nodes")).toHaveLength(1);
    expect(logError).not.toHaveBeenCalled();
  });

  it("treats an HTTP error body without nodes as an empty, cached node list", async () => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = stubRoutes({
      nodes: () => jsonResponse({ error: "denied" }, 401),
      providers: () => jsonResponse({ error: "denied" }, 401),
    });
    const Tab = await loadFreshTab();
    await mount(Tab);
    await settle(() => expect(callsTo(fetchMock, "/api/provider-nodes")).toHaveLength(1));
    await remount(Tab);
    await settle(() => expect(callsTo(fetchMock, "/api/usage/providers")).toHaveLength(2));

    expect(callsTo(fetchMock, "/api/provider-nodes")).toHaveLength(1);
    expect(logError).not.toHaveBeenCalled();
  });

  const BAD_METADATA = [
    ...BAD_BODIES,
    ["literal null 500", () => new Response("null", { status: 500 }), TypeError],
    ["non-JSON 502", () => new Response("<html>", { status: 502 }), SyntaxError],
    ["empty 500", () => new Response("", { status: 500 }), SyntaxError],
    ["network", () => Promise.reject(new TypeError("offline")), TypeError],
  ];

  it.each(BAD_METADATA)("fails provider metadata on a %s response without reading nodes", async (_kind, respond, ErrorType) => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = stubRoutes({ providers: respond });
    await mount(await loadFreshTab());

    await settle(() => expect(logError).toHaveBeenCalledExactlyOnceWith("Failed to fetch providers:", expect.any(ErrorType)));
    expect(callsTo(fetchMock, "/api/provider-nodes")).toHaveLength(0);
  });

  it.each(BAD_METADATA)("does not cache provider nodes after a %s response", async (_kind, respond, ErrorType) => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = stubRoutes({ nodes: respond });
    const Tab = await loadFreshTab();
    await mount(Tab);
    await settle(() => expect(logError).toHaveBeenCalledExactlyOnceWith("Failed to fetch providers:", expect.any(ErrorType)));
    await remount(Tab);

    await settle(() => expect(callsTo(fetchMock, "/api/provider-nodes")).toHaveLength(2));
  });

  it("requests all-mode chunks one at a time and stops at an empty chunk", async () => {
    let finishSecond;
    const fetchMock = stubRoutes({ details: (url) => {
      if (url.includes("pageSize=20")) return detailsPage(["initial-model"]);
      if (pageOf(url) === 2) return new Promise((resolve) => { finishSecond = resolve; });
      return detailsPage(pageOf(url) === 1 ? ["chunk-1"] : [], { page: pageOf(url), totalItems: 5, totalPages: 5 });
    } });
    await mount();
    await settle(() => expect(container.textContent).toContain("initial-model"));
    await clickButton("All rows");
    const allPages = () => callsTo(fetchMock, "/api/usage/request-details").filter(([url]) => url.includes("pageSize=100")).map(([url]) => pageOf(url));
    await settle(() => expect(finishSecond).toBeDefined());
    expect(allPages()).toEqual([1, 2]);
    await act(async () => finishSecond(detailsPage(["chunk-2"], { page: 2, totalItems: 5, totalPages: 5 })));

    await settle(() => expect(container.textContent).toContain("chunk-2"));
    expect(container.textContent).toContain("chunk-1");
    expect(allPages()).toEqual([1, 2, 3]);
  });

  it("keeps the previous rows when a later chunk fails by status", async () => {
    const json = vi.fn();
    stubRoutes({ details: (url) => {
      if (url.includes("pageSize=20")) return detailsPage(["initial-model"]);
      if (pageOf(url) === 2) return { ok: false, status: 503, json };
      return detailsPage(["chunk-1"], { totalItems: 2, totalPages: 2 });
    } });
    await mount();
    await settle(() => expect(container.textContent).toContain("initial-model"));
    await clickButton("All rows");

    await settle(() => expect(alertText()).toBe("Request details failed: 503"));
    expect(container.textContent).toContain("initial-model");
    expect(container.textContent).not.toContain("chunk-1");
    expect(container.querySelector("output").textContent).toBe("1/20");
    expect(json).not.toHaveBeenCalled();
  });

  it.each([
    ["rows", (finish) => finish.resolve(detailsPage(["stale-model"], { totalItems: 3, totalPages: 3 }))],
    ["HTTP failure", (finish) => finish.resolve({ ok: false, status: 500, json: vi.fn() })],
    ["abort rejection", (finish) => finish.reject(new DOMException("Aborted", "AbortError"))],
  ])("ignores late %s from an aborted chunk and ends its loop", async (_kind, complete) => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    const finish = {};
    let obsoleteSignal;
    const fetchMock = stubRoutes({ details: (url, { signal }) => {
      if (url.includes("pageSize=20")) return detailsPage(["initial-model"]);
      if (pageOf(url) === 2 && !obsoleteSignal) {
        obsoleteSignal = signal;
        return new Promise((resolve, reject) => Object.assign(finish, { resolve, reject }));
      }
      return detailsPage([`new-chunk-${pageOf(url)}`], { page: pageOf(url), totalItems: 2, totalPages: 2 });
    } });
    await mount();
    await settle(() => expect(container.textContent).toContain("initial-model"));
    await clickButton("All rows");
    await settle(() => expect(obsoleteSignal).toBeDefined());
    await mount(RequestDetailsTab, { resetNonce: 1 });
    await settle(() => expect(container.textContent).toContain("new-chunk-2"));
    expect(obsoleteSignal.aborted).toBe(true);
    await act(async () => complete(finish));

    expect(container.textContent).not.toContain("stale-model");
    expect(alertText()).toBeUndefined();
    expect(logError).not.toHaveBeenCalled();
    expect(callsTo(fetchMock, "/api/usage/request-details").some(([url]) => pageOf(url) === 3)).toBe(false);
  });

  it("renders the observability callout with a settings link when observability is disabled", async () => {
    globalThis.fetch = vi.fn(mockSettingsResponse(false));

    await act(async () => {
      root.render(React.createElement(RequestDetailsTab));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const callout = Array.from(container.querySelectorAll("p")).find(
      (element) => element.textContent === "Request details logging is turned off",
    );
    expect(callout).toBeDefined();
    expect(container.textContent).toContain("Enable Observability in Settings to start recording every request here.");
    const link = container.querySelector("a[href=\"/dashboard/profile\"]");
    expect(link).not.toBeNull();
    const accessibleName = Array.from(link.childNodes)
      .filter((node) => node.nodeType !== 1 || node.getAttribute("aria-hidden") !== "true")
      .map((node) => node.textContent)
      .join("")
      .trim();
    expect(accessibleName).toBe("Open Settings");
  });

  it("renders the ordinary empty state when observability is enabled", async () => {
    globalThis.fetch = vi.fn(mockSettingsResponse(true));

    await act(async () => {
      root.render(React.createElement(RequestDetailsTab));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelector("[data-observability-callout=\"off\"]")).toBeNull();
    expect(container.textContent).toContain("No request details found");
  });
});
