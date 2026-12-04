// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import ReviewUsageChart from "../../src/shared/ui/v5/usage/ReviewUsageChart.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/**
 * V5 usage chart JSON transport contract (#2305).
 *
 * The chart owns one same-origin JSON read. These cases mount the real
 * component and drive the shared JSON client through a mocked transport, so
 * the assertions cover what the chart does with a parsed body, a rejected
 * body, an HTTP failure and a cancelled read.
 */

const CHART_BODY = [
  { date: "2026-10-07", label: "Oct 7", tokens: 2400, cost: 0.15 },
  { date: "2026-10-08", label: "Oct 8", tokens: 3600, cost: 0.23 },
];

/** Response stand-in exposing only the members the shared JSON client reads. */
const jsonResponse = (body, { ok = true, status = 200, statusText = "" } = {}) => ({
  ok,
  status,
  statusText,
  json: vi.fn(async () => body),
});

/** A body the client cannot parse, the way an empty or broken payload behaves. */
const unreadableResponse = ({ ok = true, status = 200, statusText = "" } = {}) => ({
  ok,
  status,
  statusText,
  json: vi.fn(async () => { throw new SyntaxError("Unexpected end of JSON input"); }),
});

let container;
let root;
let mounted = false;

/** Flush the pending fetch/parse microtasks plus one macrotask turn. */
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

const render = async (element) => {
  await act(async () => {
    root.render(element);
    await flush();
  });
};

const clickRetry = async (label = "Retry chart") => {
  const button = [...container.querySelectorAll("button")].find((node) => {
    const text = node.cloneNode(true);
    text.querySelectorAll('[aria-hidden="true"]').forEach((child) => child.remove());
    return node.getAttribute("aria-label") === label || text.textContent.trim() === label;
  });
  expect(button, label).toBeTruthy();
  await act(async () => {
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();
  });
};

const totals = () => container.querySelector('[aria-label="Usage totals per interval"]');
const alertBox = () => container.querySelector('[role="alert"]');
const statusBox = () => container.querySelector('[role="status"]');

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  mounted = true;
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  if (mounted) act(() => root.unmount());
  mounted = false;
  container.remove();
  vi.unstubAllGlobals();
});

describe("v5 usage chart JSON transport", () => {
  it("reads the chart as one bare same-origin JSON GET and renders its intervals", async () => {
    fetch.mockResolvedValue(jsonResponse(CHART_BODY));
    await render(React.createElement(ReviewUsageChart, { period: "60d" }));

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(String(url)).toBe(`/api/usage/chart?period=60d&tz=${encodeURIComponent(timezone)}`);
    // A read stays a bare GET: no JSON Content-Type, no method, no body.
    expect(init.headers).toBeUndefined();
    expect(init.method).toBeUndefined();
    expect(init.body).toBeUndefined();
    expect(init.signal.aborted).toBe(false);

    expect(totals().textContent).toContain("2.4K tokens, $0.1500");
    expect(totals().textContent).toContain("3.6K tokens, $0.2300");
    expect(alertBox()).toBeNull();
    expect(statusBox()).toBeNull();
  });

  it("treats a malformed body as a chart failure and retries the same period", async () => {
    const broken = unreadableResponse();
    fetch.mockResolvedValueOnce(broken);
    await render(React.createElement(ReviewUsageChart, { period: "60d" }));

    expect(broken.json).toHaveBeenCalledTimes(1);
    expect(alertBox().textContent).toContain("Unable to load usage chart.");
    expect(container.textContent).not.toContain("No data for this period");
    expect(totals()).toBeNull();
    expect(statusBox()).toBeNull();

    fetch.mockResolvedValueOnce(jsonResponse(CHART_BODY));
    await clickRetry("Retry chart");

    expect(alertBox()).toBeNull();
    expect(totals().textContent).toContain("2.4K tokens, $0.1500");
    expect(String(fetch.mock.calls[1][0])).toContain("period=60d&tz=");
  });

  it("keeps a valid JSON null body a failure while an empty array stays an empty chart", async () => {
    const nullBody = jsonResponse(null);
    fetch.mockResolvedValueOnce(nullBody);
    await render(React.createElement(ReviewUsageChart, { period: "60d" }));

    expect(nullBody.json).toHaveBeenCalledTimes(1);
    expect(alertBox().textContent).toContain("Unable to load usage chart.");
    expect(container.textContent).not.toContain("No data for this period");
    expect(totals()).toBeNull();

    fetch.mockResolvedValueOnce(jsonResponse([]));
    await render(React.createElement(ReviewUsageChart, { period: "90d" }));

    expect(alertBox()).toBeNull();
    expect(container.textContent).toContain("No data for this period");
    expect(totals()).toBeNull();
  });

  it("reports an HTTP failure without reading or rendering the error body", async () => {
    const failure = jsonResponse({ error: "usage chart exploded" }, { ok: false, status: 503, statusText: "Service Unavailable" });
    fetch.mockResolvedValue(failure);
    await render(React.createElement(ReviewUsageChart, { period: "60d" }));

    expect(failure.json).not.toHaveBeenCalled();
    expect(alertBox().textContent).toContain("Unable to load usage chart.");
    expect(container.textContent).not.toContain("usage chart exploded");
    expect(container.textContent).not.toContain("Service Unavailable");
    expect(totals()).toBeNull();
  });

  it("treats a transport failure as a chart failure instead of an empty chart", async () => {
    fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    await render(React.createElement(ReviewUsageChart, { period: "60d" }));

    expect(alertBox().textContent).toContain("Unable to load usage chart.");
    expect(container.textContent).not.toContain("No data for this period");
    expect(totals()).toBeNull();
  });

  it("cancels the in-flight read on a period change and never commits the stale response", async () => {
    const pending = [];
    fetch.mockImplementation((url, init) => new Promise((resolve) => { pending.push({ url, init, resolve }); }));
    await render(React.createElement(ReviewUsageChart, { period: "60d" }));

    expect(pending).toHaveLength(1);
    expect(pending[0].init.signal.aborted).toBe(false);

    await render(React.createElement(ReviewUsageChart, { period: "90d" }));

    expect(pending).toHaveLength(2);
    expect(pending[0].init.signal.aborted).toBe(true);
    expect(pending[1].init.signal.aborted).toBe(false);

    await act(async () => { pending[0].resolve(jsonResponse(CHART_BODY)); await flush(); });

    expect(alertBox()).toBeNull();
    expect(totals()).toBeNull();

    await act(async () => {
      pending[1].resolve(jsonResponse([{ date: "2026-10-09", label: "Oct 9", tokens: 1000, cost: 0.5 }]));
      await flush();
    });

    expect(alertBox()).toBeNull();
    expect(totals().textContent).toContain("1.0K tokens, $0.5000");
  });

  it("aborts the in-flight read when the chart unmounts", async () => {
    const pending = [];
    fetch.mockImplementation((url, init) => new Promise((resolve) => { pending.push({ init, resolve }); }));
    await render(React.createElement(ReviewUsageChart, { period: "60d" }));

    expect(pending).toHaveLength(1);
    await act(async () => { root.unmount(); await flush(); });
    mounted = false;

    expect(pending[0].init.signal.aborted).toBe(true);
    await act(async () => { pending[0].resolve(jsonResponse(CHART_BODY)); await flush(); });
    expect(container.innerHTML).toBe("");
  });
});
