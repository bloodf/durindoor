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
vi.mock("@/shared/ui/components/Pagination.jsx", () => ({ default: ({ onRowsPerPageChange }) => React.createElement("button", { onClick: () => onRowsPerPageChange("all") }, "All rows") }));
vi.mock("@/shared/ui/components/Select.jsx", () => ({ default: () => null }));
vi.mock("@/shared/ui/components/Input.jsx", () => ({ default: () => null }));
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

  it("derives tok/s (excluding TTFT) and cache-hit % from existing latency/token columns", async () => {
    const cachedDetail = {
      ...detail,
      id: "request-2",
      latency: { ttft: 10, total: 20 },
      tokens: { prompt_tokens: 100, completion_tokens: 3, cached_tokens: 25 },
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
