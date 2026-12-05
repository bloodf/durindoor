// @vitest-environment happy-dom
/**
 * UpdatePanel's manual shutdown over the shared JSON client (#2305).
 *
 * The real panel and the real client run over a synthetic fetch: no updater or shutdown route is
 * ever contacted. Only the shutdown POST uses the client. It stays bare and fire-and-forget, so no
 * reply body is read and no outcome changes the stopped surface. The update POST (response `Date`
 * header), the external-port status poll and the status-only readiness probe stay on raw fetch.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A pass-through spy: every call still runs the real client implementation.
vi.mock("@/shared/utils/api", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, post: vi.fn(actual.post) };
});

import { post } from "@/shared/utils/api";
import UpdatePanel from "../../src/shared/components/UpdatePanel.js";
import { UPDATER_CONFIG } from "../../src/shared/constants/config";
import { getUpdaterStatusUrl } from "../../src/shared/utils/updaterStatus.js";

const UPDATE_URL = "/api/version/update";
const SHUTDOWN_URL = "/api/version/shutdown";
const INSTALL_CMD = "npm i -g durindoor@1.1.0";
const STOPPED = "Server stopped. Paste the command into a terminal to install.";
const SECONDS = UPDATER_CONFIG.shutdownCountdownSec;
const COUNTDOWN_MS = SECONDS * 1000;
const POLL_MS = UPDATER_CONFIG.statusPollIntervalMs;
const BARE_POST = [SHUTDOWN_URL, { method: "POST" }];
const CLIENT_CALL = [SHUTDOWN_URL, undefined, { defaultHeaders: false, skipSuccessBody: true, skipErrorBody: true }];
const statusUrl = () => getUpdaterStatusUrl(UPDATER_CONFIG.statusPort, window.location.origin);
const readyUrl = () => `${window.location.origin}/api/version`;

let host;
let root;
let onReload;
let onClose;
let fetchMock;
let unhandled;
const onUnhandled = (reason) => unhandled.push(reason);

/** A real Response whose body readers are observed. */
function observed(body, status = 200, headers) {
  const response = new Response(body, { status, headers });
  const readers = ["json", "text", "arrayBuffer", "blob", "formData", "clone"].map((name) => vi.spyOn(response, name));
  return {
    response,
    expectUnread() {
      for (const reader of readers) expect(reader).not.toHaveBeenCalled();
      expect(response.bodyUsed).toBe(false);
    },
  };
}
const answer = (body, status, headers) => () => {
  const reply = observed(body, status, headers);
  return { result: Promise.resolve(reply.response), check: reply.expectUnread };
};
/** A body that never produces data, so any read would stay pending; pulls show that none started. */
const unfinished = (status) => () => {
  const pull = vi.fn(() => new Promise(() => {}));
  const reply = observed(new ReadableStream({ pull }, { highWaterMark: 0 }), status);
  return {
    result: Promise.resolve(reply.response),
    check() {
      reply.expectUnread();
      expect(pull).not.toHaveBeenCalled();
    },
  };
};
const failure = (error) => () => ({ result: Promise.reject(error), check: () => {} });

/** Serves queued replies per URL; an Error entry rejects, and an empty queue fails the request. */
function serve(queues) {
  fetchMock.mockImplementation(async (url) => {
    const next = queues[url]?.shift();
    if (!next) throw new Error(`unexpected request: ${url}`);
    if (next instanceof Error) throw next;
    return next;
  });
}
const callsTo = (url) => fetchMock.mock.calls.filter(([target]) => target === url);

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

const advance = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
// setImmediate stays real, so Node gets a turn to report an unhandled rejection.
const settle = () => act(async () => { await new Promise((resolve) => setImmediate(resolve)); });
const button = (name) => [...host.querySelectorAll("button")].find((node) => node.textContent.includes(name));
const click = async (name) => { await act(async () => { button(name).click(); }); await advance(); };
const liveStatus = () => host.querySelector('[role="status"]').textContent;
const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? null;

async function render() {
  await act(async () => {
    root.render(React.createElement(UpdatePanel, {
      currentVersion: "1.0.0", latestVersion: "1.1.0", installCmd: INSTALL_CMD, onClose, onReload,
    }));
  });
}
async function startCountdown() {
  await render();
  await click("Prefer manual install instead?");
  await click("Copy & Shutdown");
}

function expectStopped() {
  expect(liveStatus()).toBe("Server stopped");
  expect(host.textContent).toContain(STOPPED);
  expect(button("Reload Page")).toBeDefined();
  expect(button("Copy & Shutdown")).toBeUndefined();
  expect(host.querySelector('[aria-label="Close update panel"]')).toBeNull();
  expect(alertText()).toBeNull();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.mocked(post).mockClear();
  fetchMock = vi.fn(async (url) => { throw new Error(`unexpected request: ${url}`); });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  unhandled = [];
  process.on("unhandledRejection", onUnhandled);
  onReload = vi.fn();
  onClose = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  process.off("unhandledRejection", onUnhandled);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("manual shutdown through the shared client", () => {
  it("sends one bare POST only when the countdown ends, and keeps the countdown states", async () => {
    const reply = answer(JSON.stringify({ success: true }))();
    fetchMock.mockReturnValue(reply.result);
    await startCountdown();

    for (let left = SECONDS; left > 0; left -= 1) {
      expect(liveStatus()).toBe(`Server stops in ${left} seconds`);
      expect(button("Cancel").disabled).toBe(true);
      expect(post).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
      await advance(1000);
    }

    expect(vi.mocked(post).mock.calls).toStrictEqual([CLIENT_CALL]);
    expect(fetchMock.mock.calls).toStrictEqual([BARE_POST]);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(`${INSTALL_CMD} && ${UPDATER_CONFIG.npmPackageName}`);
    expectStopped();
    reply.check();

    await advance(COUNTDOWN_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await click("Reload Page");
    expect(onReload).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("reaches the transport synchronously in the final tick, before the stopped surface", async () => {
    let surfaceAtSend;
    fetchMock.mockImplementation(() => {
      surfaceAtSend = host.textContent;
      return new Promise(() => {});
    });
    await startCountdown();
    await advance(COUNTDOWN_MS - 1000);

    act(() => {
      vi.advanceTimersByTime(1000);
      // No microtask has run since the timer fired.
      expect(fetchMock.mock.calls).toStrictEqual([BARE_POST]);
    });

    expect(surfaceAtSend).not.toContain(STOPPED);
    expectStopped();
  });

  it.each([
    ["a JSON success", answer(JSON.stringify({ success: true }))],
    ["a 200 carrying an error field", answer(JSON.stringify({ error: "ignored" }))],
    ["a malformed 200", answer("{oops")],
    ["a JSON null 200", answer("null")],
    ["an empty 200", answer("")],
    ["a 204", answer(null, 204)],
    ["a 205", answer(null, 205)],
    ["a 401 with an empty body", answer("", 401)],
    ["a 403 with a JSON error", answer(JSON.stringify({ error: "forbidden" }), 403)],
    ["a 500 with a server message", answer(JSON.stringify({ success: false, message: "Shutdown blocked" }), 500)],
    ["a non-JSON 502", answer("<html>bad gateway</html>", 502)],
    ["a JSON null 503", answer("null", 503)],
    ["an unfinished 200 body", unfinished(200)],
    ["an unfinished 500 body", unfinished(500)],
    ["a network failure", failure(new TypeError("Failed to fetch"))],
    ["an aborted request", failure(new DOMException("aborted", "AbortError"))],
  ])("ends on the same stopped surface, unread and unretried, after %s", async (_label, make) => {
    let reply;
    fetchMock.mockImplementation(() => {
      reply = make();
      return reply.result;
    });
    await startCountdown();
    await advance(COUNTDOWN_MS);
    await settle();

    expectStopped();
    reply.check();
    await advance(COUNTDOWN_MS * 2);
    expect(fetchMock.mock.calls).toStrictEqual([BARE_POST]);
    expect(unhandled).toEqual([]);
  });

  it.each([
    ["resolves", (pending) => pending.resolve(new Response("{oops", { status: 500 }))],
    ["rejects", (pending) => pending.reject(new TypeError("Failed to fetch"))],
  ])("does not wait for a pending reply, and ignores it when it later %s", async (_label, finish) => {
    const pending = deferred();
    fetchMock.mockReturnValue(pending.promise);
    await startCountdown();
    await advance(COUNTDOWN_MS);
    expectStopped();
    const surface = host.innerHTML;

    await act(async () => { finish(pending); });
    await settle();

    expect(host.innerHTML).toBe(surface);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(unhandled).toEqual([]);
  });

  it("still shuts down when the clipboard is blocked", async () => {
    navigator.clipboard.writeText.mockRejectedValue(new DOMException("blocked", "NotAllowedError"));
    serve({ [SHUTDOWN_URL]: [new Response(null, { status: 204 })] });
    await startCountdown();
    await advance(COUNTDOWN_MS);
    expectStopped();
    expect(fetchMock.mock.calls).toStrictEqual([BARE_POST]);
  });

  it("queues a single shutdown when the button is pressed again during the countdown", async () => {
    serve({ [SHUTDOWN_URL]: [new Response(null, { status: 204 })] });
    await startCountdown();
    expect(button("Copied").disabled).toBe(true);
    await click("Copied");
    await advance(COUNTDOWN_MS * 3);
    expect(fetchMock.mock.calls).toStrictEqual([BARE_POST]);
  });

  it("sends nothing when the panel unmounts during the countdown", async () => {
    await startCountdown();
    await advance(COUNTDOWN_MS - 1);
    await act(async () => root.unmount());
    await advance(COUNTDOWN_MS);
    expect(post).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    root = createRoot(host);
  });
});

describe("calls that stay on raw fetch", () => {
  it("keeps the update POST, status poll and readiness probe off the client", async () => {
    const serverTime = Date.parse("Fri, 04 Dec 2026 12:00:00 GMT");
    const done = (startedAt) => Response.json({ done: true, success: true, phase: "done", startedAt });
    const update = Response.json({ success: true }, { headers: { Date: new Date(serverTime).toUTCString() } });
    const ready = unfinished(200)();
    serve({
      [UPDATE_URL]: [update],
      [statusUrl()]: [done(serverTime - 60_000), done(serverTime)],
      [readyUrl()]: [await ready.result],
    });
    await render();
    await click("Update & Restart");
    // The first status predates the update response's Date header, so it is ignored.
    expect(host.textContent).not.toContain("Install succeeded");
    expect(onReload).not.toHaveBeenCalled();

    await advance(POLL_MS);

    expect(onReload).toHaveBeenCalledOnce();
    ready.check();
    expect(fetchMock.mock.calls).toStrictEqual([
      [UPDATE_URL, { method: "POST" }],
      [statusUrl(), { cache: "no-store" }],
      [statusUrl(), { cache: "no-store" }],
      [readyUrl(), { cache: "no-store" }],
    ]);
    expect(post).not.toHaveBeenCalled();
  });

  it("shuts down from the manual fallback of a rejected update without losing its reason", async () => {
    serve({
      [UPDATE_URL]: [Response.json({ message: "Disabled" }, { status: 403 })],
      [SHUTDOWN_URL]: [Response.json({ error: "Unauthorized" }, { status: 401 })],
    });
    await render();
    await click("Update & Restart");
    expect(alertText()).toBe("Disabled");

    await click("Copy & Shutdown");
    await advance(COUNTDOWN_MS);

    expect(alertText()).toBe("Disabled");
    expect(host.textContent).toContain(STOPPED);
    expect(callsTo(SHUTDOWN_URL)).toStrictEqual([BARE_POST]);
    expect(vi.mocked(post).mock.calls).toStrictEqual([CLIENT_CALL]);
  });
});
