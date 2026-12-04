// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import MonitoringWidget from "@/shared/ui/v5/dashboards/MonitoringWidget.jsx";
import api from "@/shared/utils/api.js";

const POLL_MS = 10000;
const SKELETON = "Loading monitoring status";
const snapshot = (memoryRssMB) => ({
  version: "4.11.0",
  latencyMs: 24,
  runtime: { memoryRssMB, processUptimeSec: 3720 },
  activity: { today: { requests: 3180 } },
  health: [],
});

let root;
let host;
let fetchMock;

/** A real Response whose body access is observable, so "never read" can be asserted. */
const reply = (body, { status = 200, statusText = "" } = {}) => {
  const response = new Response(body, { status, statusText });
  const json = vi.spyOn(response, "json");
  return { response, json };
};
const ok = (value) => reply(JSON.stringify(value)).response;
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};

const mount = async () => act(async () => root.render(React.createElement(MonitoringWidget)));
const unmount = async () => {
  await act(async () => root.unmount());
  root = null;
};
const poll = async () => act(async () => vi.advanceTimersByTimeAsync(POLL_MS));
const refreshButton = () => [...host.querySelectorAll("button")].find((node) => node.textContent.includes("Refresh monitoring"));
const refresh = async () => act(async () => refreshButton().click());
const signalOf = (call) => fetchMock.mock.calls[call][1].signal;

const banner = () => host.querySelector('[role="alert"]')?.textContent ?? null;
const failureText = (message, { stale = false } = {}) =>
  `Failed to load monitoring status: ${message}${stale ? ". Last received measurements remain visible." : ". Refresh to try again."}`;
const skeleton = () => host.querySelector('[role="status"]')?.textContent === SKELETON;
const expectSnapshot = (memoryRssMB) => expect(host.textContent).toContain(`${memoryRssMB} MB`);
const expectNoSnapshot = () => {
  expect(host.textContent).not.toContain(" MB");
  expect(host.textContent).not.toContain("Online");
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  if (root) await unmount();
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("v5 MonitoringWidget same-origin JSON flow", () => {
  it("reads through the shared client with a bare no-store, abortable request and polls until unmounted", async () => {
    const get = vi.spyOn(api, "get");
    fetchMock.mockImplementation(async () => ok(snapshot(146)));

    await mount();

    expect(get).toHaveBeenCalledTimes(1);
    // No method, headers or body are added to the request.
    expect(fetchMock.mock.calls[0]).toStrictEqual(["/api/monitoring", { cache: "no-store", signal: expect.any(AbortSignal) }]);
    expect(banner()).toBeNull();
    expectSnapshot(146);

    await poll();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await unmount();
    expect(signalOf(1).aborted).toBe(true);
    await poll();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    [401, "Unauthorized", JSON.stringify({ error: "secret upstream detail" })],
    [503, "Service Unavailable", "<html>down</html>"],
    [500, "", ""],
  ])("shows only the fixed HTTP %i label without reading the body, then recovers", async (status, statusText, body) => {
    const failed = reply(body, { status, statusText });
    fetchMock
      .mockResolvedValueOnce(ok(snapshot(146)))
      .mockResolvedValueOnce(failed.response)
      .mockResolvedValueOnce(ok(snapshot(198)));

    await mount();
    await refresh();

    expect(banner()).toBe(failureText(`HTTP ${status}`, { stale: true }));
    expect(failed.json).not.toHaveBeenCalled();
    expectSnapshot(146);
    expect(host.textContent).toContain("Snapshot unavailable");
    expect(refreshButton().disabled).toBe(false);

    await refresh();
    expect(banner()).toBeNull();
    expectSnapshot(198);
  });

  it.each([
    ["a malformed 200", 200, "{not json"],
    ["an empty 200", 200, ""],
    ["an empty 204", 204, null],
    ["an empty 205", 205, null],
  ])("surfaces the parser error for %s reply, ends loading and retries", async (_label, status, body) => {
    const bad = reply(body, { status });
    const parseError = new SyntaxError(`Unexpected end of JSON input (${status})`);
    bad.json.mockRejectedValue(parseError);
    fetchMock.mockResolvedValueOnce(bad.response).mockResolvedValueOnce(ok(snapshot(146)));

    await mount();

    expect(bad.json).toHaveBeenCalledTimes(1);
    expect(banner()).toBe(failureText(parseError.message));
    expect(skeleton()).toBe(false);
    expectNoSnapshot();

    await refresh();
    expect(banner()).toBeNull();
    expectSnapshot(146);
  });

  it.each([
    ["JSON null", null],
    ["an empty object", {}],
    ["a snapshot without activity", { runtime: {} }],
    ["a snapshot without runtime", { activity: {} }],
  ])("rejects %s as an invalid snapshot and keeps the last measurements", async (_label, value) => {
    fetchMock.mockResolvedValueOnce(ok(snapshot(146))).mockResolvedValueOnce(ok(value));

    await mount();
    await poll();

    expect(banner()).toBe(failureText("Invalid monitoring snapshot", { stale: true }));
    expectSnapshot(146);
  });

  it.each([
    ["a network failure", new TypeError("fetch failed"), "fetch failed"],
    ["an abort the widget did not request", new DOMException("The operation was aborted.", "AbortError"), "The operation was aborted."],
    ["a rejection without a message", {}, "Failed to load monitoring status"],
  ])("reports %s without inventing a snapshot, then recovers", async (_label, rejection, message) => {
    fetchMock.mockRejectedValueOnce(rejection).mockResolvedValueOnce(ok(snapshot(146)));

    await mount();

    expect(banner()).toBe(failureText(message));
    expectNoSnapshot();

    await poll();
    expect(banner()).toBeNull();
    expectSnapshot(146);
  });

  it.each([
    ["success", (pending) => pending.resolve(ok(snapshot(999)))],
    ["HTTP failure", (pending) => pending.resolve(reply("", { status: 500 }).response)],
    ["network failure", (pending) => pending.reject(new TypeError("fetch failed"))],
  ])("aborts a superseded read and ignores its late %s while the newer one is loading", async (_label, settle) => {
    const first = deferred();
    const second = deferred();
    fetchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    await mount();
    await poll();

    expect(signalOf(0).aborted).toBe(true);
    expect(signalOf(1).aborted).toBe(false);

    await act(async () => settle(first));
    expect(banner()).toBeNull();
    expect(skeleton()).toBe(true);
    expectNoSnapshot();

    await act(async () => second.resolve(ok(snapshot(146))));
    expect(skeleton()).toBe(false);
    expectSnapshot(146);
  });

  it("ignores a body that finishes parsing after a newer read has settled", async () => {
    const stale = reply("{}");
    const body = deferred();
    stale.json.mockReturnValue(body.promise);
    fetchMock.mockResolvedValueOnce(stale.response).mockResolvedValueOnce(ok(snapshot(146)));

    await mount();
    expect(stale.json).toHaveBeenCalledTimes(1);
    await poll();
    expectSnapshot(146);

    await act(async () => body.resolve(snapshot(999)));
    expect(banner()).toBeNull();
    expectSnapshot(146);
    expect(host.textContent).not.toContain("999 MB");
  });

  it("does not read a body that arrives after unmount", async () => {
    const pending = deferred();
    const late = reply(JSON.stringify(snapshot(146)));
    fetchMock.mockReturnValue(pending.promise);

    await mount();
    await unmount();
    expect(signalOf(0).aborted).toBe(true);

    await act(async () => pending.resolve(late.response));
    expect(late.json).not.toHaveBeenCalled();
    expect(host.textContent).toBe("");
  });
});
