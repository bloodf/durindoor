// @vitest-environment happy-dom
/**
 * Console Log "Clear": the real viewer, real log transport and real shared API client
 * over a synthetic fetch and EventSource. Nothing in the app is mocked.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ConsoleLogClient from "@/app/(dashboard)/dashboard/console-log/ConsoleLogClient.js";

const URL_PATH = "/api/translator/console-logs";
const ETAG = 'W/"console-7"';
const LINES = ["[17:48:00] [BOOT] first retained line", "[17:48:01] [TIER] second retained line"];
const failureText = (detail) => `Console logs were not cleared: ${detail}. Try Clear again.`;

let host;
let root;
let fetchMock;
let deleteReplies;
let source;

class FakeEventSource {
  constructor() { source = this; }
  close() {}
}

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const clearButton = () => [...host.querySelectorAll("button")].find((node) => node.textContent.trim().endsWith("Clear"));
const confirmClear = () => [...document.querySelectorAll("dialog button")].find((node) => node.textContent.trim() === "Clear all logs");
const clickClear = async () => {
  await act(async () => clearButton().click());
  await act(async () => confirmClear().click());
  await flush();
};
const rows = () => [...host.querySelectorAll("[data-console-row]")].map((row) => row.textContent);
const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? null;
const emit = (message) => act(async () => { source.onmessage({ data: JSON.stringify(message) }); });
const deleteCalls = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE");

/** A real Response whose body readers are observed. */
function observed(response) {
  const readers = ["json", "text", "arrayBuffer", "blob", "formData", "clone"].map((name) => vi.spyOn(response, name));
  return {
    response,
    expectUnread() {
      for (const reader of readers) expect(reader).not.toHaveBeenCalled();
      expect(response.bodyUsed).toBe(false);
    },
  };
}
const answer = (status, body, init = {}) => observed(new Response(body, { status, ...init }));
// A body that never produces data: any read would leave the clear pending.
const unfinished = (status) => answer(status, new ReadableStream({}));

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

/**
 * Drops the stream so the real transport polls once, and returns the headers of that read.
 * They carry the cached ETag unless a successful clear invalidated it.
 */
async function headersOfNextPoll() {
  const before = fetchMock.mock.calls.length;
  await act(async () => { source.onerror(); });
  await flush();
  const [url, init] = fetchMock.mock.calls[before];
  expect(url).toBe(URL_PATH);
  expect(init.cache).toBe("no-store");
  return init.headers;
}

function expectIdle() {
  expect(clearButton().disabled).toBe(false);
}

async function expectRetained(detail) {
  expect(alertText()).toBe(detail === null ? null : failureText(detail));
  expect(rows()).toHaveLength(2);
  expect(rows()[0]).toContain("first retained line");
  expect(rows()[1]).toContain("second retained line");
  expectIdle();
  expect(await headersOfNextPoll()).toEqual({ "If-None-Match": ETAG });
}

beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  source = null;
  deleteReplies = [];
  fetchMock = vi.fn(async (_url, init) => {
    if (init?.method === "DELETE") return deleteReplies.shift()();
    if (init?.headers?.["If-None-Match"] === ETAG) return new Response(null, { status: 304 });
    return new Response(JSON.stringify({ success: true, logs: LINES }), { status: 200, headers: { ETag: ETAG } });
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", FakeEventSource);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root.render(React.createElement(ConsoleLogClient)); });
  await flush();
  expect(rows()).toHaveLength(2);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Console Log clear through the shared client", () => {
  it("sends one bare DELETE with no headers, body or signal", async () => {
    deleteReplies.push(() => answer(200, JSON.stringify({ success: true })).response);

    await clickClear();

    expect(deleteCalls()).toStrictEqual([[URL_PATH, { method: "DELETE" }]]);
  });

  it.each([
    ["a JSON body", () => answer(200, JSON.stringify({ success: true }))],
    ["a success:false body", () => answer(200, JSON.stringify({ success: false, error: "ignored" }))],
    ["a malformed body", () => answer(200, "not json{")],
    ["a null body", () => answer(200, "null")],
    ["an empty body", () => answer(200, "")],
    ["204", () => answer(204, null)],
    ["an unfinished body", () => unfinished(200)],
  ])("drops rows and the cached ETag on success with %s, without reading it", async (_name, make) => {
    const reply = make();
    deleteReplies.push(() => reply.response);

    await clickClear();

    expect(rows()).toHaveLength(0);
    expect(host.textContent).toContain("No console logs yet.");
    expect(alertText()).toBeNull();
    expectIdle();
    reply.expectUnread();
    expect(await headersOfNextPoll()).toBeUndefined();
  });

  it.each([
    [400, () => answer(400, JSON.stringify({ error: "server detail" }), { statusText: "Bad Request" })],
    [401, () => answer(401, "")],
    [304, () => answer(304, null)],
    [500, () => answer(500, "<html>", { statusText: "Internal Server Error" })],
    [503, () => answer(503, "null")],
    [502, () => unfinished(502)],
  ])("keeps rows and reports the exact status on HTTP %i, without reading the body", async (status, make) => {
    const reply = make();
    deleteReplies.push(() => reply.response);

    await clickClear();

    reply.expectUnread();
    await expectRetained(`HTTP ${status}`);
  });

  it.each([
    ["a transport failure", new TypeError("network down")],
    ["an abort", new DOMException("The operation was aborted.", "AbortError")],
    ["a parse failure", new SyntaxError("bad frame")],
  ])("keeps rows and reports the original message of %s", async (_name, failure) => {
    deleteReplies.push(() => Promise.reject(failure));

    await clickClear();

    await expectRetained(failure.message);
  });

  it.each([[null], [undefined]])("still releases the button when the transport rejects with %s", async (reason) => {
    deleteReplies.push(() => Promise.reject(reason));
    await clickClear();
    await expectRetained("Request failed");
  });

  it("keeps new lines received after a stream clear even if DELETE resolves later", async () => {
    const pending = deferred();
    deleteReplies.push(() => pending.promise);
    await clickClear();
    await emit({ type: "clear" });
    await emit({ type: "line", line: "[17:48:02] arrived after the server cleared the buffer" });
    await act(async () => pending.resolve(unfinished(200).response));
    await flush();
    expect(rows()).toEqual([expect.stringContaining("arrived after the server cleared the buffer")]);
    expectIdle();
  });

  it("ignores a second click while pending and drops rows only once headers succeed", async () => {
    const pending = deferred();
    deleteReplies.push(() => pending.promise);

    await act(async () => clearButton().click());
    expect(deleteCalls()).toHaveLength(0);
    // Both clicks land before React re-renders the disabled button, so only the guard stops the second.
    await act(async () => { confirmClear().click(); confirmClear().click(); });

    expect(deleteCalls()).toHaveLength(1);
    expect(clearButton().disabled).toBe(true);
    await emit({ type: "line", line: "[17:48:02] arrived while clearing" });
    expect(rows()).toHaveLength(3);
    expect(alertText()).toBeNull();

    await act(async () => { pending.resolve(unfinished(200).response); });
    await flush();

    expect(deleteCalls()).toHaveLength(1);
    expect(rows()).toHaveLength(0);
    expect(alertText()).toBeNull();
    expectIdle();
  });

  it("clears the old error as soon as a retry starts and accepts the retry", async () => {
    const retry = deferred();
    deleteReplies.push(() => unfinished(500).response, () => retry.promise);

    await clickClear();
    expect(alertText()).toBe(failureText("HTTP 500"));
    expectIdle();

    await clickClear();
    expect(alertText()).toBeNull();
    expect(clearButton().disabled).toBe(true);
    expect(rows()).toHaveLength(2);

    await act(async () => { retry.resolve(unfinished(200).response); });
    await flush();

    expect(deleteCalls()).toHaveLength(2);
    expect(rows()).toHaveLength(0);
    expect(alertText()).toBeNull();
    expectIdle();
  });
});
