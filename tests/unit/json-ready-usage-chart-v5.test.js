// @vitest-environment happy-dom
/** Review usage chart read: the mounted chart over the real api client and a synthetic fetch. */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// happy-dom has no layout, so recharts is replaced; the interval list is the chart's own markup.
vi.mock("recharts", () => ({
  AreaChart: () => null,
  Area: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  ResponsiveContainer: ({ children }) => React.createElement("div", null, children),
}));

import ReviewUsageChart from "../../src/shared/ui/v5/usage/ReviewUsageChart.jsx";

const chartUrl = (period) => `/api/usage/chart?period=${encodeURIComponent(period)}&tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`;
const first = [{ label: "Oct 7", tokens: 2400, cost: 0.15 }];
const second = [{ label: "Oct 8", tokens: 3600, cost: 0.23 }];
const ok = (rows) => new Response(JSON.stringify(rows), { status: 200 });
const NOT_ARRAY = "Usage chart response must be an array";
const httpLabel = (status) => `Usage chart request failed: ${status}`;

let host;
let root;
let errors;

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const flush = () => act(async () => { await new Promise((done) => setTimeout(done, 20)); });
const render = async (props) => {
  await act(async () => { root.render(React.createElement(ReviewUsageChart, props)); });
  await flush();
};
const settle = async (finish) => {
  await act(async () => { finish(); });
  await flush();
};
const stubFetch = (impl) => {
  const fetchMock = vi.fn(impl);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? null;
const statusText = () => host.querySelector('[role="status"]')?.textContent ?? null;
const totals = () => host.querySelector('[aria-label="Usage totals per interval"]')?.textContent ?? null;
const retry = () => [...host.querySelectorAll("button")].find((node) => node.textContent.includes("Retry chart"));

/** The chart swallows its errors, so their labels are observed where they are constructed. */
function recordErrors() {
  const RealError = globalThis.Error;
  const messages = [];
  // A plain function, because React also calls Error() without `new`.
  function RecordingError(...args) {
    const error = new RealError(...args);
    messages.push(error.message);
    return error;
  }
  RecordingError.prototype = RealError.prototype;
  Object.setPrototypeOf(RecordingError, RealError);
  vi.stubGlobal("Error", RecordingError);
  return messages;
}

const expectFailure = () => {
  expect(alertText()).toContain("Unable to load usage chart.");
  expect(statusText()).toBeNull();
  expect(totals()).toBeNull();
  expect(host.textContent).not.toContain("No data for this period");
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  errors = recordErrors();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("ReviewUsageChart chart read", () => {
  it("sends one bare abortable GET and renders the intervals after loading", async () => {
    const response = deferred();
    const fetchMock = stubFetch(() => response.promise);
    await render({ period: "a b&c" });

    expect(statusText()).toBe("Loading…");
    expect(fetchMock.mock.calls).toEqual([[chartUrl("a b&c"), { signal: expect.any(AbortSignal) }]]);
    expect(Object.keys(fetchMock.mock.calls[0][1])).toEqual(["signal"]);

    await settle(() => response.resolve(ok(first)));

    expect(totals()).toContain("2.4K tokens, $0.1500");
    expect(statusText()).toBeNull();
    expect(alertText()).toBeNull();
  });

  it("shows the empty state for an empty array", async () => {
    stubFetch(async () => ok([]));
    await render({});

    expect(host.textContent).toContain("No data for this period");
    expect(alertText()).toBeNull();
  });

  it.each([400, 401, 500, 503])("fails a %i with its status label without reading the body", async (status) => {
    const json = vi.fn(() => new Promise(() => {}));
    stubFetch(async () => ({ ok: false, status, statusText: "Upstream detail", json }));
    await render({});

    expectFailure();
    expect(json).not.toHaveBeenCalled();
    expect(errors).toContain(httpLabel(status));
    expect(host.textContent).not.toContain("Upstream detail");
  });

  it.each([
    ["malformed JSON", () => new Response("{not json", { status: 200 })],
    ["an empty 200", () => new Response("", { status: 200 })],
    ["a 204", () => new Response(null, { status: 204 })],
    ["a 205", () => new Response(null, { status: 205 })],
  ])("propagates the parse failure of %s", async (_name, respond) => {
    stubFetch(async () => respond());
    await render({});

    expectFailure();
    // A tolerant parse would yield null and reach the array check instead.
    expect(errors).not.toContain(NOT_ARRAY);
    expect(errors.filter((message) => message.startsWith("Usage chart request failed"))).toEqual([]);
  });

  it.each([204, 205])("parses the body of a %i like any other success", async (status) => {
    const json = vi.fn(async () => first);
    stubFetch(async () => ({ ok: true, status, json }));
    await render({});

    expect(json).toHaveBeenCalledTimes(1);
    expect(totals()).toContain("2.4K tokens");
    expect(alertText()).toBeNull();
  });

  it.each(["null", "{}", '{"error":"nope"}', '"rows"', "0"])("rejects the non-array body %s", async (body) => {
    stubFetch(async () => new Response(body, { status: 200 }));
    await render({});

    expectFailure();
    expect(errors).toContain(NOT_ARRAY);
  });

  it("shows the failure for a transport error without relabelling it as HTTP", async () => {
    stubFetch(async () => { throw new TypeError("network down"); });
    await render({});

    expectFailure();
    expect(errors.filter((message) => message.startsWith("Usage chart request failed"))).toEqual([]);
  });

  it("raises no alert for a transport AbortError on a live request", async () => {
    stubFetch(async () => { throw new DOMException("aborted", "AbortError"); });
    await render({});

    expect(alertText()).toBeNull();
    expect(statusText()).toBeNull();
    expect(host.textContent).toContain("No data for this period");
  });

  it("stays loading while a success body is pending", async () => {
    const body = deferred();
    stubFetch(async () => ({ ok: true, status: 200, json: () => body.promise }));
    await render({});

    expect(statusText()).toBe("Loading…");
    expect(alertText()).toBeNull();

    await settle(() => body.resolve(first));
    expect(totals()).toContain("2.4K tokens");
    expect(statusText()).toBeNull();
  });

  it("keeps the loaded data through refresh, failure and retry", async () => {
    const pending = [];
    const fetchMock = stubFetch(() => {
      pending.push(deferred());
      return pending.at(-1).promise;
    });
    await render({ refreshKey: 1 });
    await settle(() => pending[0].resolve(ok(first)));

    await render({ refreshKey: 2 });
    expect(statusText()).toBe("Updating usage chart…");
    expect(totals()).toContain("2.4K tokens");

    await settle(() => pending[1].resolve(new Response("{}", { status: 502 })));
    expect(alertText()).toContain("Showing the last loaded chart data.");
    expect(totals()).toContain("2.4K tokens");
    expect(statusText()).toBeNull();

    await settle(() => retry().click());
    expect(alertText()).toBeNull();
    expect(statusText()).toBe("Updating usage chart…");

    await settle(() => pending[2].resolve(ok(second)));
    expect(totals()).toContain("3.6K tokens, $0.2300");
    expect(totals()).not.toContain("2.4K");
    expect(statusText()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  const lateOutcomes = [
    ["success", (late) => late.resolve(ok(first))],
    ["HTTP rejection", (late) => late.resolve(new Response("{}", { status: 500 }))],
    ["parse failure", (late) => late.resolve(new Response("{not json", { status: 200 }))],
    ["transport error", (late) => late.reject(new TypeError("network down"))],
  ];

  it.each(lateOutcomes)("ignores a superseded request's late %s", async (_name, finish) => {
    const late = deferred();
    const current = deferred();
    const fetchMock = stubFetch((url) => (url === chartUrl("7d") ? late.promise : current.promise));
    await render({ period: "7d" });
    await render({ period: "30d" });
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    expect(fetchMock.mock.calls[1][1].signal.aborted).toBe(false);

    await settle(() => finish(late));
    expect(statusText()).toBe("Loading…");
    expect(alertText()).toBeNull();
    expect(totals()).toBeNull();

    await settle(() => current.resolve(ok(second)));
    expect(totals()).toContain("3.6K tokens");
    expect(alertText()).toBeNull();
  });

  it("does not read the body of a response that arrives after its request was superseded", async () => {
    const late = deferred();
    const json = vi.fn(async () => first);
    stubFetch((url) => (url === chartUrl("7d") ? late.promise : Promise.resolve(ok(second))));
    await render({ period: "7d" });
    await render({ period: "30d" });

    await settle(() => late.resolve({ ok: true, status: 200, json }));

    expect(json).not.toHaveBeenCalled();
    expect(totals()).toContain("3.6K tokens");
  });

  it.each([
    ["array", (body) => body.resolve(first)],
    ["parse failure", (body) => body.reject(new SyntaxError("bad body"))],
  ])("ignores a pending body that settles as %s after a newer response", async (_name, finish) => {
    const body = deferred();
    stubFetch(async (url) => (url === chartUrl("7d") ? { ok: true, status: 200, json: () => body.promise } : ok(second)));
    await render({ period: "7d" });
    await render({ period: "30d" });

    await settle(() => finish(body));

    expect(totals()).toContain("3.6K tokens");
    expect(totals()).not.toContain("2.4K");
    expect(alertText()).toBeNull();
    expect(statusText()).toBeNull();
  });

  it("aborts the pending read on unmount", async () => {
    const response = deferred();
    const json = vi.fn(async () => first);
    const fetchMock = stubFetch(() => response.promise);
    await render({});

    await act(async () => root.unmount());
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);

    await settle(() => response.resolve({ ok: true, status: 200, json }));
    expect(json).not.toHaveBeenCalled();
  });
});
