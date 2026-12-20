// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let traceId = "trace-a";
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: traceId }),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import TimelineDetailPage from "@/app/(dashboard)/dashboard/timeline/[id]/page.js";

const row = (model) => ({ trace: { status: "ok", model, total_ms: 5 }, events: [] });
const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status });

/** A non-OK response whose body must stay unread. */
function failedResponse(status) {
  return { ok: false, status, statusText: "Upstream status text", json: vi.fn(async () => ({ error: "server body detail" })) };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe("trace detail JSON read", () => {
  let container;
  let root;
  let traceResponse;
  let fetchMock;

  beforeEach(() => {
    traceId = "trace-a";
    traceResponse = async () => jsonResponse(row("fixture-model"));
    fetchMock = vi.fn(async (url) => (url === "/api/providers" ? jsonResponse({ connections: [] }) : traceResponse(url)));
    vi.stubGlobal("fetch", fetchMock);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Render, then let the fetch and body-parsing chain settle. */
  const render = () => act(async () => {
    root.render(React.createElement(TimelineDetailPage));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const settle = (step) => act(async () => {
    step();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const alertText = () => container.querySelector('[role="alert"]')?.textContent ?? null;
  const loaded = () => container.textContent.includes("Trace summary");
  const loading = () => !loaded() && alertText() === null && container.innerHTML !== "";

  it("sends the same bare, uncached, id-encoded request and renders the trace", async () => {
    traceId = "a/b ?c";
    await render();

    const call = fetchMock.mock.calls.find(([url]) => url !== "/api/providers");
    expect(call).toStrictEqual(["/api/timeline/a%2Fb%20%3Fc", { cache: "no-store" }]);
    expect(container.textContent).toContain("fixture-model");
    expect(alertText()).toBeNull();
  });

  it("stays in the loading state until the response arrives", async () => {
    const pending = deferred();
    traceResponse = () => pending.promise;
    await render();
    expect(loading()).toBe(true);

    await settle(() => pending.resolve(jsonResponse(row("late-model"))));
    expect(container.textContent).toContain("late-model");
  });

  it.each([
    [404, "Trace not found"],
    [401, "Failed to load trace"],
    [403, "Failed to load trace"],
    [500, "Failed to load trace"],
  ])("labels HTTP %s by status without reading or showing its body", async (status, label) => {
    const response = failedResponse(status);
    traceResponse = async () => response;
    await render();

    expect(alertText()).toBe(label);
    expect(response.json).not.toHaveBeenCalled();
    expect(loaded()).toBe(false);
  });

  it.each([
    ["malformed 200", () => new Response("{not json", { status: 200 })],
    ["empty 200", () => new Response("", { status: 200 })],
    ["empty 204", () => new Response(null, { status: 204 })],
    ["empty 205", () => new Response(null, { status: 205 })],
  ])("reports the parse error for a %s body instead of inventing a trace", async (_name, make) => {
    const expected = await make().json().then(() => null, (error) => error.message);
    expect(expected).toBeTruthy();
    traceResponse = async () => make();
    await render();

    expect(alertText()).toBe(expected);
    expect(loaded()).toBe(false);
  });

  it("keeps a valid JSON null distinct from an empty or malformed body", async () => {
    traceResponse = async () => jsonResponse(null);
    await render();
    expect(loading()).toBe(false);
    expect(alertText()).toBe("Trace response is incomplete.");
    traceResponse = async () => jsonResponse(row("recovered"));
    await settle(() => [...container.querySelectorAll("button")].find((item) => item.textContent.includes("Retry trace")).click());
    expect(loaded()).toBe(true);
    expect(container.textContent).toContain("recovered");
  });

  it.each([
    [new TypeError("Network unreachable"), "Network unreachable"],
    [new DOMException("The operation was aborted.", "AbortError"), "The operation was aborted."],
    [new Error(""), "Failed to load trace"],
  ])("surfaces a rejected request (%s) rather than swallowing it", async (error, label) => {
    traceResponse = async () => { throw error; };
    await render();

    expect(alertText()).toBe(label);
  });

  it("clears the preceding trace while navigating and folds large event payloads", async () => {
    await render();
    traceId = "trace-b";
    const second = deferred();
    traceResponse = () => second.promise;
    await render();
    expect(loading()).toBe(true);
    expect(container.textContent).not.toContain("fixture-model");
    await settle(() => second.resolve(jsonResponse({
      ...row("second"),
      events: [{ seq: 1, type: "route", summary: "Selected provider", payload: { selected: "provider" } }],
    })));
    expect(container.textContent).toContain("Selected provider");
    const details = container.querySelector("details");
    expect(details.open).toBe(false);
    await settle(() => details.querySelector("summary").click());
    expect(details.open).toBe(true);
    expect(details.textContent).toContain('"selected": "provider"');
  });

  it("updates a running trace automatically and stops once complete", async () => {
    vi.useFakeTimers();
    let reads = 0;
    traceResponse = async () => jsonResponse({ trace: { id: traceId, status: ++reads === 1 ? "running" : "ok", model: "progress" }, events: [] });
    try {
      await act(async () => root.render(React.createElement(TimelineDetailPage)));
      expect(reads).toBe(1);
      await act(async () => vi.advanceTimersByTimeAsync(5000));
      expect(reads).toBe(2);
      await act(async () => vi.advanceTimersByTimeAsync(10000));
      expect(reads).toBe(2);
    } finally { vi.useRealTimers(); }
  });

  it.each([
    ["success", (first) => first.resolve(jsonResponse(row("stale-model")))],
    ["HTTP failure", (first) => first.resolve(failedResponse(404))],
    ["rejection", (first) => first.reject(new Error("stale failure"))],
  ])("ignores a stale %s after the trace id changes", async (_name, finishFirst) => {
    const first = deferred();
    traceResponse = (url) => (url.endsWith("/trace-a") ? first.promise : Promise.resolve(jsonResponse(row("current-model"))));
    await render();
    traceId = "trace-b";
    await render();
    expect(container.textContent).toContain("current-model");

    await settle(() => finishFirst(first));
    expect(container.textContent).toContain("current-model");
    expect(container.textContent).not.toContain("stale-model");
    expect(alertText()).toBeNull();
  });
});
