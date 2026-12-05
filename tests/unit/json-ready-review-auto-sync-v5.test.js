// @vitest-environment happy-dom
/**
 * Mounted production ReviewAutoSyncCard reading and syncing through the real shared JSON client.
 * Only fetch is synthetic; the client, the settings store and the card all run unmocked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import ReviewAutoSyncCard from "@/shared/ui/v5/providers/ReviewAutoSyncCard.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const SYNC_URL = "/api/models/auto-sync";
const STATUS_URL = `${SYNC_URL}?provider=openai`;
const UNAVAILABLE = "Model sync status is unavailable.";
const KEPT = " The previous model list is kept.";
const ready = { eligible: true, enabled: true, models: [{ id: "gpt" }], newModelIds: [], removedModelIds: [] };

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};

/** A reply whose every body accessor is recorded; `body` supplies what json() would produce. */
function reply(status, body = () => new Promise(() => {}), statusText = "") {
  const reads = [];
  const read = (name) => () => { reads.push(name); return body(); };
  return {
    reads,
    response: {
      ok: status >= 200 && status < 300,
      status,
      statusText,
      json: read("json"),
      text: read("text"),
      arrayBuffer: read("arrayBuffer"),
      blob: read("blob"),
      formData: read("formData"),
      clone: read("clone"),
      get body() { reads.push("body"); return null; },
    },
  };
}
const json = (value, status = 200) => reply(status, async () => value);
const statusReply = (provider = ready, id = "openai") => json({ intervalHours: 6, providers: { [id]: provider } });
const parseFailure = async () => { throw new SyntaxError("bad JSON"); };

let root, container, fetchMock, onModelsChange, onStatus, onSync;

const render = (props = {}) => act(async () => root.render(React.createElement(ReviewAutoSyncCard, {
  providerId: "openai", hasConnection: true, onModelsChange, ...props,
})));
const alert = () => container.querySelector('[role="alert"]')?.textContent ?? null;
const message = () => container.querySelector(".v5-provider-sync-message")?.textContent ?? null;
const toggle = () => container.querySelector('[role="switch"]');
const button = (label) => [...container.querySelectorAll("button")].find((node) => node.textContent.endsWith(label));
const click = (node) => act(async () => node.click());
const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
const reads = () => fetchMock.mock.calls.filter(([url, init]) => url.startsWith(SYNC_URL) && init?.method !== "POST");
const sync = () => click(button("Sync now"));

beforeEach(() => {
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  onModelsChange = vi.fn();
  onStatus = () => statusReply().response;
  onSync = () => json({ results: [{ status: "synced", modelCount: 3 }] }).response;
  fetchMock = vi.fn(async (url, init) => (init?.method === "POST" ? onSync(url, init) : onStatus(url, init)));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("status GET", () => {
  it("sends a bare no-store read with an abort signal and publishes the validated status", async () => {
    onStatus = () => statusReply(ready, "open ai/x").response;
    await render({ providerId: "open ai/x" });
    expect(fetchMock.mock.calls).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${SYNC_URL}?provider=open%20ai%2Fx`);
    expect(Object.keys(init).sort()).toEqual(["cache", "signal"]);
    expect(init.cache).toBe("no-store");
    expect(init.signal.aborted).toBe(false);
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    expect(container.textContent).toContain("Every 6 hours");
    expect(onModelsChange.mock.calls).toEqual([[ready.models]]);
  });

  it.each([
    ["a never-settling body", 503, undefined],
    ["a server error body", 500, async () => ({ error: "database exploded" })],
    ["a malformed body", 401, parseFailure],
  ])("shows the fixed label on HTTP rejection without reading %s", async (_name, status, body) => {
    const rejected = reply(status, body, "Server Said No");
    onStatus = () => rejected.response;
    await render();
    expect(alert()).toBe(UNAVAILABLE);
    expect(rejected.reads).toEqual([]);
    expect(toggle()).toBeNull();
    expect(button("Sync now").disabled).toBe(true);
    expect(onModelsChange).not.toHaveBeenCalled();
  });

  it.each([200, 204, 205])("surfaces the original parse error of an unparsable %s reply", async (status) => {
    const broken = reply(status, parseFailure);
    onStatus = () => broken.response;
    await render();
    expect(alert()).toBe("bad JSON");
    expect(broken.reads).toEqual(["json"]);
    expect(onModelsChange).not.toHaveBeenCalled();
  });

  it.each([
    ["JSON null", null],
    ["no providers", {}],
    ["another provider only", { providers: { google: ready } }],
    ["a string eligible flag", { providers: { openai: { ...ready, eligible: "true" } } }],
    ["a missing enabled flag", { providers: { openai: { eligible: true } } }],
  ])("rejects %s instead of weakening validation", async (_name, data) => {
    onStatus = () => json(data).response;
    await render();
    expect(alert()).toBe(UNAVAILABLE);
    expect(toggle()).toBeNull();
    expect(onModelsChange).not.toHaveBeenCalled();
  });

  it("keeps transport messages, falls back on an empty one, and recovers on retry", async () => {
    onStatus = () => { throw new TypeError("Failed to fetch"); };
    await render();
    expect(alert()).toBe("Failed to fetch");
    onStatus = () => { throw new TypeError(""); };
    await click(button("Retry status"));
    expect(alert()).toBe(UNAVAILABLE);
    onStatus = () => statusReply().response;
    await click(button("Retry status"));
    expect(alert()).toBeNull();
    expect(toggle()).not.toBeNull();
  });

  it("stays loading while an OK body is pending, then ignores it after a provider change", async () => {
    const body = deferred();
    const old = reply(200, () => body.promise);
    onStatus = (url) => (url === STATUS_URL ? old.response : statusReply({ ...ready, models: [{ id: "gemini" }] }, "google").response);
    await render();
    expect(old.reads).toEqual(["json"]);
    expect(container.textContent).toContain("Loading model sync status");
    await render({ providerId: "google" });
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    await act(async () => body.resolve({ providers: { openai: { ...ready, enabled: false } } }));
    expect(onModelsChange.mock.calls).toEqual([[[{ id: "gemini" }]]]);
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    expect(alert()).toBeNull();
  });

  it.each([
    ["rejection", (gate) => gate.resolve(reply(503).response)],
    ["transport failure", (gate) => gate.reject(new TypeError("Failed to fetch"))],
  ])("ignores a stale %s from the previous provider", async (_name, settle) => {
    const gate = deferred();
    onStatus = (url) => (url === STATUS_URL ? gate.promise : statusReply(ready, "google").response);
    await render();
    await render({ providerId: "google" });
    await act(async () => settle(gate));
    expect(alert()).toBeNull();
    expect(toggle()).not.toBeNull();
    expect(onModelsChange).toHaveBeenCalledTimes(1);
  });

  it("aborts on unmount and publishes nothing from a late body", async () => {
    const body = deferred();
    onStatus = () => reply(200, () => body.promise).response;
    await render();
    await act(async () => root.unmount());
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    await act(async () => body.resolve({ providers: { openai: ready } }));
    expect(onModelsChange).not.toHaveBeenCalled();
    root = createRoot(container);
  });

  it.each([
    [{ ...ready, enabled: false }, true],
    [ready, false],
  ])("keeps Sync now disabled unless enabled and connected", async (provider, hasConnection) => {
    onStatus = () => statusReply(provider).response;
    await render({ hasConnection });
    expect(button("Sync now").disabled).toBe(true);
  });
});

describe("sync POST", () => {
  it("sends the unchanged request, reports the count and reloads while keeping the message", async () => {
    await render();
    await sync();
    expect(posts()).toStrictEqual([[SYNC_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "openai" }),
    }]]);
    expect(message()).toBe("Synced 3 models.");
    expect(reads()).toHaveLength(2);
    expect(onModelsChange).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["a skipped result", () => json({ results: [{ status: "skipped" }] })],
    ["no results", () => json({})],
    ["a malformed body", () => reply(200, parseFailure)],
    ["an unparsable 204", () => reply(204, parseFailure)],
    ["an unparsable 205", () => reply(205, parseFailure)],
  ])("treats %s as nothing to sync", async (_name, make) => {
    const answer = make();
    onSync = () => answer.response;
    await render();
    await sync();
    expect(message()).toBe("Nothing to sync.");
    expect(answer.reads).toEqual(["json"]);
    expect(reads()).toHaveLength(2);
  });

  it.each([
    ["OK failed result", 200, async () => ({ results: [{ status: "failed" }] }), "Sync failed."],
    ["OK result error", 200, async () => ({ results: [{ error: "quota" }] }), "quota"],
    ["data error over result error", 200, async () => ({ error: "outer", results: [{ error: "inner" }] }), "outer"],
    ["HTTP data error", 400, async () => ({ error: "Provider has no list-models API" }), "Provider has no list-models API"],
    ["HTTP result error", 500, async () => ({ results: [{ error: "upstream down" }] }), "upstream down"],
    ["HTTP rejection with a synced result", 500, async () => ({ results: [{ status: "synced", modelCount: 9 }] }), "Sync failed."],
    ["HTTP data error with only data", 503, async () => ({ error: "Provider offline" }), "Provider offline"],
    ["malformed HTTP body", 502, parseFailure, "Sync failed."],
    ["failed HTTP body read", 502, async () => { throw new TypeError("terminated"); }, "Sync failed."],
    ["empty HTTP object", 500, async () => ({}), "Sync failed."],
  ])("keeps the previous list on %s", async (_name, status, body, text) => {
    const answer = reply(status, body, "Ignored Status Text");
    onSync = () => answer.response;
    await render();
    await sync();
    expect(alert()).toBe(`${text}${KEPT}`);
    expect(answer.reads).toEqual(["json"]);
    expect(reads()).toHaveLength(1);
    expect(onModelsChange).toHaveBeenCalledTimes(1);
  });

  it.each([200, 500])("preserves the property-access failure for a JSON null %s body", async (status) => {
    onSync = () => json(null, status).response;
    await render();
    await sync();
    expect(alert()).toBe(`Cannot read properties of null (reading 'results')${KEPT}`);
    expect(reads()).toHaveLength(1);
  });

  it.each([
    new TypeError("Failed to fetch"),
    new DOMException("This operation was aborted", "AbortError"),
  ])("reports a transport failure with its own message: $name", async (failure) => {
    onSync = () => { throw failure; };
    await render();
    await sync();
    expect(alert()).toBe(`${failure.message}${KEPT}`);
    expect(reads()).toHaveLength(1);
  });

  it("locks the controls while the body is pending", async () => {
    const body = deferred();
    onSync = () => reply(200, () => body.promise).response;
    await render();
    await sync();
    expect(message()).toBe("Syncing models…");
    expect(button("Syncing…").disabled).toBe(true);
    expect(toggle().disabled).toBe(true);
    await click(button("Syncing…"));
    expect(posts()).toHaveLength(1);
    expect(reads()).toHaveLength(1);
    await act(async () => body.resolve({ results: [{ status: "synced", modelCount: 2 }] }));
    expect(message()).toBe("Synced 2 models.");
    expect(toggle().disabled).toBe(false);
  });

  it("replaces the success message when the follow-up reload is rejected", async () => {
    await render();
    onStatus = () => reply(503).response;
    await sync();
    expect(alert()).toBe(UNAVAILABLE);
    expect(onModelsChange).toHaveBeenCalledTimes(1);
  });

  it.each(["unmount", "provider change"])("drops a late sync reply after %s", async (leave) => {
    const body = deferred();
    onSync = () => reply(500, () => body.promise).response;
    onStatus = (url) => statusReply(ready, url === STATUS_URL ? "openai" : "google").response;
    await render();
    await sync();
    if (leave === "unmount") await act(async () => root.unmount());
    else await render({ providerId: "google" });
    const before = reads().length;
    await act(async () => body.resolve({ error: "late" }));
    expect(reads()).toHaveLength(before);
    expect(container.textContent).not.toContain("late");
    if (leave === "unmount") root = createRoot(container);
  });
});
