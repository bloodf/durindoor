// @vitest-environment happy-dom
/**
 * Behavioral contract for the update panel's dashboard HTTP calls (#2305).
 * The manual shutdown stays a bare fire-and-forget raw fetch whose reply is never read (parity with
 * 0b27c4d28); the update POST stays on raw fetch because it reads the response `Date` header, as do
 * the status poll and readiness probe.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import UpdatePanel from "../../src/shared/components/UpdatePanel.js";
import { UPDATER_CONFIG } from "../../src/shared/constants/config";
import { getUpdaterStatusUrl } from "../../src/shared/utils/updaterStatus.js";

const UPDATE_URL = "/api/version/update";
const SHUTDOWN_URL = "/api/version/shutdown";
const INSTALL_CMD = "npm i -g durindoor@1.1.0";
const SERVER_DATE = "Fri, 04 Dec 2026 12:00:00 GMT";
const SERVER_TIME = Date.parse(SERVER_DATE);
const COUNTDOWN_MS = UPDATER_CONFIG.shutdownCountdownSec * 1000;
const POLL_MS = UPDATER_CONFIG.statusPollIntervalMs;
const statusUrl = () => getUpdaterStatusUrl(UPDATER_CONFIG.statusPort, window.location.origin);
const readyUrl = () => `${window.location.origin}/api/version`;

/** A real Response, with `json` spied so tests can tell whether the body was read. */
function reply(body, status = 200, headers) {
  const response = new Response(body, { status, headers });
  vi.spyOn(response, "json");
  return response;
}
const jsonReply = (value, status = 200, headers) => reply(JSON.stringify(value), status, headers);

let host;
let root;
let onReload;

/** Serves queued replies per URL; an Error entry rejects, and an empty queue fails the request. */
function stubFetch(queues) {
  const mock = vi.fn(async (url) => {
    const next = queues[url]?.shift();
    if (!next) throw new Error(`unexpected request: ${url}`);
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}
const callsTo = (mock, url) => mock.mock.calls.filter(([target]) => target === url);

const advance = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const button = (name) => [...host.querySelectorAll("button")].find((node) => node.textContent.includes(name));
const click = async (name) => { await act(async () => { button(name).click(); }); await advance(); };
const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? null;
const progress = () => host.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow") ?? null;

async function render() {
  await act(async () => {
    root.render(React.createElement(UpdatePanel, {
      currentVersion: "1.0.0", latestVersion: "1.1.0", installCmd: INSTALL_CMD, onClose: () => {}, onReload,
    }));
  });
}
async function startShutdown() {
  await render();
  await click("Prefer manual install instead?");
  await click("Copy & Shutdown");
}
async function startUpdate() {
  await render();
  await click("Update & Restart");
}

beforeEach(() => {
  vi.useFakeTimers();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  onReload = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("manual shutdown", () => {
  it("posts once as a bare raw POST with no headers or body, only after the countdown", async () => {
    const shutdownReply = jsonReply({ success: true });
    const fetchMock = stubFetch({ [SHUTDOWN_URL]: [shutdownReply] });
    await startShutdown();
    await advance(COUNTDOWN_MS - 1);
    expect(fetchMock).not.toHaveBeenCalled();

    await advance(1);
    expect(fetchMock.mock.calls).toStrictEqual([[SHUTDOWN_URL, { method: "POST" }]]);
    expect(shutdownReply.json).not.toHaveBeenCalled();
    expect(shutdownReply.bodyUsed).toBe(false);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(`${INSTALL_CMD} && ${UPDATER_CONFIG.npmPackageName}`);
    expect(button("Reload Page")).toBeDefined();

    await advance(COUNTDOWN_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a 500 with a JSON error", () => jsonReply({ success: false, message: "Shutdown blocked" }, 500)],
    ["a non-JSON 502", () => reply("<html>bad gateway</html>", 502)],
    ["a malformed 200", () => reply("{oops")],
    ["an empty 204", () => reply(null, 204)],
    ["a network failure", () => new TypeError("Failed to fetch")],
    ["an aborted request", () => new DOMException("aborted", "AbortError")],
  ])("ends on the stopped surface without feedback or retry after %s", async (_label, next) => {
    const fetchMock = stubFetch({ [SHUTDOWN_URL]: [next()] });
    await startShutdown();
    await advance(COUNTDOWN_MS);
    expect(button("Reload Page")).toBeDefined();
    expect(host.textContent).toContain("Server stopped. Paste the command into a terminal to install.");
    expect(alertText()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not wait for the reply before showing the stopped surface", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    await startShutdown();
    await advance(COUNTDOWN_MS);
    expect(button("Reload Page")).toBeDefined();
  });

  it("never reads a reply whose body never settles and shows the stopped surface immediately", async () => {
    let pulls = 0;
    // highWaterMark 0: the stream is pulled only when something actually reads the body.
    const neverEnding = new ReadableStream(
      { pull: () => { pulls += 1; return new Promise(() => {}); } },
      { highWaterMark: 0 },
    );
    const shutdownReply = reply(neverEnding, 200, { "Content-Type": "application/json" });
    vi.spyOn(shutdownReply, "text");
    vi.spyOn(shutdownReply, "arrayBuffer");
    const fetchMock = stubFetch({ [SHUTDOWN_URL]: [shutdownReply] });
    await startShutdown();
    await advance(COUNTDOWN_MS);

    expect(button("Reload Page")).toBeDefined();
    expect(host.textContent).toContain("Server stopped. Paste the command into a terminal to install.");
    expect(host.querySelector('[role="status"]').textContent).toBe("Server stopped");
    expect(fetchMock.mock.calls).toStrictEqual([[SHUTDOWN_URL, { method: "POST" }]]);
    expect(shutdownReply.json).not.toHaveBeenCalled();
    expect(shutdownReply.text).not.toHaveBeenCalled();
    expect(shutdownReply.arrayBuffer).not.toHaveBeenCalled();
    expect(shutdownReply.bodyUsed).toBe(false);
    expect(pulls).toBe(0);

    await advance(COUNTDOWN_MS * 2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(pulls).toBe(0);
  });

  it("swallows a rejected shutdown without an unhandled rejection or a second send", async () => {
    const unhandled = [];
    const onUnhandled = (reason) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      const fetchMock = stubFetch({ [SHUTDOWN_URL]: [new TypeError("Failed to fetch")] });
      await startShutdown();
      await advance(COUNTDOWN_MS);
      expect(button("Reload Page")).toBeDefined();
      expect(alertText()).toBeNull();
      await advance(COUNTDOWN_MS);
      expect(fetchMock.mock.calls).toStrictEqual([[SHUTDOWN_URL, { method: "POST" }]]);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("sends nothing when the panel unmounts during the countdown", async () => {
    const fetchMock = stubFetch({});
    await startShutdown();
    await act(async () => root.unmount());
    await advance(COUNTDOWN_MS);
    expect(fetchMock).not.toHaveBeenCalled();
    root = createRoot(host);
  });
});

describe("automatic update", () => {
  it("fences stale status with the update response Date header and reloads only once ready", async () => {
    const ready = [reply("starting", 503), reply("not json")];
    const fetchMock = stubFetch({
      [UPDATE_URL]: [jsonReply({ success: true }, 200, { Date: SERVER_DATE })],
      [statusUrl()]: [
        jsonReply({ done: true, success: true, phase: "done", startedAt: SERVER_TIME - 60_000 }),
        jsonReply({ done: true, success: true, phase: "done", startedAt: SERVER_TIME }),
      ],
      [readyUrl()]: [...ready],
    });
    await startUpdate();
    expect(callsTo(fetchMock, UPDATE_URL)).toStrictEqual([[UPDATE_URL, { method: "POST" }]]);
    expect(host.textContent).not.toContain("Install succeeded");

    await advance(POLL_MS);
    expect(host.textContent).toContain("Install succeeded");
    expect(onReload).not.toHaveBeenCalled();

    await advance(2000);
    expect(onReload).toHaveBeenCalledOnce();
    expect(ready.map((response) => response.json.mock.calls.length)).toEqual([0, 0]);
  });

  it.each([
    ["its JSON message", () => jsonReply({ message: "Disabled" }, 403), "Disabled"],
    ["the status code when the body is malformed", () => reply("<html>", 502), "Auto-update unavailable (502)"],
  ])("fails a rejected update to manual install with %s", async (_label, next, message) => {
    const fetchMock = stubFetch({ [UPDATE_URL]: [next()] });
    await startUpdate();
    await advance(POLL_MS);
    expect(alertText()).toBe(message);
    expect(button("Copy & Shutdown")).toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the update connection drops", () => new TypeError("Failed to fetch")],
    ["the update reply is malformed", () => reply("{oops")],
  ])("keeps polling through unreadable status replies when %s", async (_label, next) => {
    const fetchMock = stubFetch({
      [UPDATE_URL]: [next()],
      [statusUrl()]: [reply("{oops"), jsonReply({ phase: "installing", attempt: 1, maxRetries: 2 })],
    });
    await startUpdate();
    expect(progress()).toBe("5");
    expect(alertText()).toBeNull();

    await advance(POLL_MS);
    expect(progress()).toBe("60");
    expect(callsTo(fetchMock, statusUrl())[0]).toStrictEqual([statusUrl(), { cache: "no-store" }]);
  });

  it("surfaces the updater's own error and stops polling", async () => {
    const fetchMock = stubFetch({
      [UPDATE_URL]: [jsonReply({ success: true })],
      [statusUrl()]: [jsonReply({ phase: "error", error: "EACCES: install failed" })],
    });
    await startUpdate();
    await advance(POLL_MS * 3);
    expect(alertText()).toBe("EACCES: install failed");
    expect(callsTo(fetchMock, statusUrl())).toHaveLength(1);
  });
});
