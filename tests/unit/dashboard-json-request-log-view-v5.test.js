// @vitest-environment happy-dom
/**
 * Behavioral contract for the request log view's dashboard JSON read (#2305),
 * exercised through the mounted component with a mocked transport.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import RequestLogger from "../../src/shared/components/RequestLogger.js";
import api from "../../src/shared/utils/api.js";

const URL_PATH = "/api/usage/request-logs";
const LABEL = "Failed to load request logs.";
const POLL_MS = 3000;
const line = (model, status = "200 OK") => `01-01-2026 10:00:00 | ${model} | openai | main | 12 | 34 | ${status}`;

/** A real Response, with `json` spied so tests can tell whether the body was read. */
function reply(body, status = 200) {
  const response = new Response(body, { status });
  vi.spyOn(response, "json");
  return response;
}
const jsonReply = (value, status = 200) => reply(JSON.stringify(value), status);

let host;
let root;
let consoleError;
let uncaught;

const advance = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? null;
const busy = () => host.querySelector("table").getAttribute("aria-busy") === "true";
const models = () => [...host.querySelectorAll("tbody tr th + td")].map((cell) => cell.textContent);

/** Serves queued replies; an Error entry rejects like a failed fetch, a promise stays pending. */
function stubFetch(...queue) {
  const mock = vi.fn(async () => {
    const next = queue.shift();
    if (!next) throw new Error("unexpected request");
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

async function render(props) {
  await act(async () => { root.render(React.createElement(RequestLogger, props)); });
  await advance();
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  uncaught = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host, { onUncaughtError: uncaught });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("successful read", () => {
  it("uses the shared client while sending a bare one-argument fetch", async () => {
    const get = vi.spyOn(api, "get");
    const fetchMock = stubFetch(jsonReply([line("gpt-a"), "too | short", line("gpt-b", "FAILED 500")]));
    await render();
    expect(get.mock.calls).toEqual([[URL_PATH, {
      defaultHeaders: false, skipErrorBody: true, strictJson: true, parseEmptyJson: true,
    }]]);
    expect(fetchMock.mock.calls).toEqual([[URL_PATH]]);
    expect(models()).toEqual(["gpt-a", "gpt-b"]);
    expect(alertText()).toBeNull();
    expect(busy()).toBe(false);
  });

  it("stays busy until the first reply arrives", async () => {
    const pending = deferred();
    stubFetch(pending.promise);
    await render();
    expect(busy()).toBe(true);
    pending.resolve(jsonReply([line("gpt-a")]));
    await advance();
    expect(busy()).toBe(false);
    expect(models()).toEqual(["gpt-a"]);
  });
});

describe("failed read", () => {
  it.each([401, 403, 500])("shows the fixed label on HTTP %s without reading or logging the body", async (code) => {
    const rejected = jsonReply({ error: "secret upstream detail" }, code);
    stubFetch(rejected);
    await render();
    expect(rejected.json).not.toHaveBeenCalled();
    expect(alertText()).toBe(LABEL);
    expect(host.textContent).not.toContain("secret upstream detail");
    expect(consoleError).not.toHaveBeenCalled();
    expect(busy()).toBe(false);
  });

  it.each([
    ["a network failure", () => new TypeError("Failed to fetch")],
    ["an aborted fetch", () => new DOMException("aborted", "AbortError")],
    ["malformed JSON", () => reply("<html>")],
    ["an empty 200", () => reply("")],
    ["a 204", () => reply(null, 204)],
    ["a 205", () => reply(null, 205)],
  ])("shows the fixed label and logs %s", async (_label, make) => {
    stubFetch(make());
    await render();
    expect(alertText()).toBe(LABEL);
    expect(consoleError.mock.calls).toEqual([["Failed to fetch logs:", expect.anything()]]);
    expect(busy()).toBe(false);
    expect(uncaught).not.toHaveBeenCalled();
  });

  it("does not mask a JSON null body as an empty log list", async () => {
    stubFetch(reply("null"));
    await render();
    expect(uncaught).not.toHaveBeenCalled();
    expect(alertText()).toBe(LABEL);
    expect(consoleError.mock.calls).toEqual([["Failed to fetch logs:", expect.any(TypeError)]]);
    expect(host.textContent).toContain("Logs unavailable");
    expect(host.textContent).not.toContain("No data to display");
  });
});

describe("polling and retry", () => {
  it("keeps shown rows through a failed poll and clears the label on the next success", async () => {
    const pending = deferred();
    const fetchMock = stubFetch(
      jsonReply([line("gpt-a")]),
      jsonReply({ error: "nope" }, 500),
      reply("{"),
      pending.promise,
    );
    await render();
    for (let poll = 0; poll < 2; poll += 1) {
      await advance(POLL_MS);
      expect(alertText()).toBe(LABEL);
      expect(models()).toEqual(["gpt-a"]);
      expect(busy()).toBe(false);
    }
    await advance(POLL_MS);
    expect(busy()).toBe(false);
    pending.resolve(jsonReply([line("gpt-b")]));
    await advance();
    expect(alertText()).toBeNull();
    expect(models()).toEqual(["gpt-b"]);
    expect(fetchMock.mock.calls).toEqual(Array(4).fill([URL_PATH]));
  });

  it("recovers from a failed first load on the next poll", async () => {
    stubFetch(new TypeError("Failed to fetch"), jsonReply([line("gpt-a")]));
    await render();
    expect(alertText()).toBe(LABEL);
    await advance(POLL_MS);
    expect(alertText()).toBeNull();
    expect(models()).toEqual(["gpt-a"]);
  });

  it("reads again with the loading state when resetNonce changes", async () => {
    const pending = deferred();
    const fetchMock = stubFetch(jsonReply([]), pending.promise);
    await render({ resetNonce: 0 });
    expect(busy()).toBe(false);
    await render({ resetNonce: 1 });
    expect(busy()).toBe(true);
    pending.resolve(jsonReply([line("gpt-a")]));
    await advance();
    expect(busy()).toBe(false);
    expect(models()).toEqual(["gpt-a"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("never restores deleted rows if the first read after reset fails", async () => {
    const next = deferred();
    stubFetch(jsonReply([line("removed")]), next.promise, jsonReply([line("fresh")]));
    await render({ resetNonce: 0 });
    expect(models()).toEqual(["removed"]);
    await render({ resetNonce: 1 });
    expect(host.textContent).not.toContain("removed");
    next.resolve(jsonReply({}, 503));
    await advance();
    expect(alertText()).toBe(LABEL);
    expect(host.textContent).not.toContain("removed");
    await advance(POLL_MS);
    expect(models()).toEqual(["fresh"]);
  });

  it("ignores an earlier poll that resolves after a reset and prevents overlapping polls", async () => {
    const previous = deferred();
    const fetchMock = stubFetch(jsonReply([line("first")]), previous.promise, jsonReply([line("current")]));
    await render({ resetNonce: 0 });
    await advance(POLL_MS * 3);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await render({ resetNonce: 1 });
    previous.resolve(jsonReply([line("removed")]));
    await advance();
    expect(models()).toEqual(["current"]);
    expect(alertText()).toBeNull();
  });

  it("keeps All rows selected as a live feed grows", async () => {
    const many = Array.from({ length: 26 }, (_, index) => line(`row-${index}`));
    stubFetch(jsonReply(many.slice(0, 5)), jsonReply(many));
    await render();
    const trigger = host.querySelector('[aria-label="Logs per page"]');
    expect(trigger.textContent).toContain("20 rows");
    await act(async () => trigger.click());
    const all = [...document.querySelectorAll('[role="option"]')].find((item) => item.textContent.includes("All rows"));
    await act(async () => all.click());
    await advance(POLL_MS);
    expect(trigger.textContent).toContain("All rows");
    expect(models()).toHaveLength(26);
  });

  it("keeps the latest valid rows after a malformed poll and supports manual retry while paused", async () => {
    stubFetch(jsonReply([line("first")]), jsonReply({ error: "sensitive detail" }), jsonReply([line("next")]));
    await render();
    await advance(POLL_MS);
    expect(models()).toEqual(["first"]);
    expect(alertText()).toBe(LABEL);
    expect(host.textContent).not.toContain("sensitive detail");
    await act(async () => host.querySelector('[role="switch"]').click());
    await act(async () => host.querySelector('[aria-label="Refresh request logs"]').click());
    expect(models()).toEqual(["next"]);
    expect(alertText()).toBeNull();
  });

  it("stops polling when auto refresh is switched off", async () => {
    const fetchMock = stubFetch(jsonReply([]));
    await render();
    await act(async () => { host.querySelector('[role="switch"]').click(); });
    await advance(POLL_MS * 3);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("stops polling after unmount", async () => {
    const fetchMock = stubFetch(jsonReply([]));
    await render();
    await act(async () => root.unmount());
    await advance(POLL_MS * 3);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
