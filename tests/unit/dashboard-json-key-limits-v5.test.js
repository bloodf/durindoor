// @vitest-environment happy-dom
/** API key limits card: the mounted card over a mocked fetch and the real api client (#2305). */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ApiKeyLimitsCard from "../../src/app/(dashboard)/dashboard/keys/components/ApiKeyLimitsCard.js";
import { KEY_USAGE_POLL_MS } from "../../src/app/(dashboard)/dashboard/endpoint/endpointConstants.js";

const mode = vi.hoisted(() => ({ v5: true }));
vi.mock("@/shared/ui/v5/production/uiVersion.js", () => ({ useUiV5: () => mode.v5 }));

const KEYS = "/api/keys";
const USAGE = "/api/keys/usage";
const REFRESH_ERROR = "Unable to refresh API key limits. Showing the last loaded data.";
const LOAD_ERROR = "Unable to load API key limits.";

let host;
let root;
let fetchMock;

function respond(body, status = 200) {
  const response = new Response(status === 204 || status === 205 ? null : body, { status });
  vi.spyOn(response, "json");
  return response;
}
const keys = (name) => () => respond(JSON.stringify({ keys: [{ id: "k", name }] }));
const usage = (used) => () => respond(JSON.stringify({ usage: { k: { rpm: { used, limit: 100 }, tpm: null, limits: [] } } }));
const offline = () => Promise.reject(new TypeError("Failed to fetch"));

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

/** Answer both reads; each argument builds a fresh response (or promise) per call. */
function serve(keysRead, usageRead) {
  const replies = [];
  fetchMock.mockImplementation((url) => {
    const reply = (url === KEYS ? keysRead : usageRead)();
    replies.push(reply);
    return Promise.resolve(reply);
  });
  return replies;
}

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const mount = async () => {
  await act(async () => { root.render(React.createElement(ApiKeyLimitsCard)); });
  await flush();
};
const poll = async () => {
  await act(async () => { vi.advanceTimersByTime(KEY_USAGE_POLL_MS); });
  await flush();
};
const retry = async () => {
  const button = [...host.querySelectorAll("button")].find((node) => node.textContent.includes("Retry limits"));
  await act(async () => { button.click(); });
  await flush();
};
const resolveWith = async (pending, build) => {
  await act(async () => { pending.resolve(build()); });
  await flush();
};
const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? null;
const loading = () => host.querySelector('[role="status"]');
const shows = (name, used) => {
  expect(host.textContent).toContain(name);
  expect(host.textContent).toContain(`${used} / 100`);
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  mode.v5 = true;
  // Only the poll interval is faked; response bodies and flushes use real timers.
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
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

it("issues two bare no-store reads together and stays loading until both finish", async () => {
  const keysPending = deferred();
  const usagePending = deferred();
  serve(() => keysPending.promise, () => usagePending.promise);
  await mount();
  expect(fetchMock.mock.calls).toStrictEqual([[KEYS, { cache: "no-store" }], [USAGE, { cache: "no-store" }]]);
  expect(loading()).not.toBeNull();
  await resolveWith(keysPending, keys("Primary"));
  expect(loading()).not.toBeNull();
  await resolveWith(usagePending, usage(19));
  expect(loading()).toBeNull();
  shows("Primary", 19);
});

it("treats missing payload fields as empty results", async () => {
  serve(keys("Primary"), () => respond("{}"));
  await mount();
  expect(host.textContent).toContain("No limits set.");
  serve(() => respond("{}"), usage(19));
  await poll();
  expect(host.innerHTML).toBe("");
  expect(alertText()).toBeNull();
});

const failures = [
  ["an HTTP error with a JSON body", () => respond(JSON.stringify({ error: "secret detail" }), 503)],
  ["malformed JSON", () => respond("{")],
  ["a JSON null body", () => respond("null")],
  ["an empty 204", () => respond(null, 204)],
  ["an empty 205", () => respond(null, 205)],
  ["a network failure", offline],
  ["an aborted request", () => Promise.reject(new DOMException("Aborted", "AbortError"))],
];
const reads = [["keys", KEYS], ["usage", USAGE]];
const cases = reads.flatMap(([read, url]) => failures.map(([label, fail]) => [read, label, url, fail]));

it.each(cases)("v5 keeps the last data when the %s read gets %s, then retries", async (_read, _label, url, fail) => {
  serve(keys("Primary"), usage(19));
  await mount();
  const replies = url === KEYS ? serve(fail, usage(77)) : serve(keys("Renamed"), fail);
  await poll();
  expect(alertText()).toContain(REFRESH_ERROR);
  expect(host.textContent).not.toContain("secret detail");
  expect(host.textContent).not.toContain("Renamed");
  shows("Primary", 19);
  for (const reply of replies) {
    if (reply instanceof Response && !reply.ok) expect(reply.json).not.toHaveBeenCalled();
  }
  serve(keys("Recovered"), usage(42));
  await retry();
  expect(alertText()).toBeNull();
  shows("Recovered", 42);
});

it("v5 reports a failed first load and recovers through Retry", async () => {
  serve(() => respond("{"), usage(19));
  await mount();
  expect(loading()).toBeNull();
  expect(alertText()).toBe(LOAD_ERROR);
  serve(keys("Primary"), usage(19));
  await retry();
  expect(alertText()).toBeNull();
  shows("Primary", 19);
});

describe.each(reads)("while the other read is pending, a failed %s read", (_read, url) => {
  const servePending = (fail) => {
    const pending = deferred();
    const waiting = () => pending.promise;
    if (url === KEYS) serve(fail, waiting);
    else serve(waiting, fail);
    return pending;
  };
  const other = url === KEYS ? usage(19) : keys("Primary");

  it.each([
    ["malformed body", () => respond("{")],
    ["HTTP status", () => respond("{}", 500)],
  ])("with a %s waits for the other response", async (_label, fail) => {
    const pending = servePending(fail);
    await mount();
    expect(loading()).not.toBeNull();
    expect(alertText()).toBeNull();
    await resolveWith(pending, other);
    expect(alertText()).toBe(LOAD_ERROR);
  });

  it("with a network error ends the refresh at once", async () => {
    servePending(offline);
    await mount();
    expect(loading()).toBeNull();
    expect(alertText()).toBe(LOAD_ERROR);
  });
});

describe("legacy UI", () => {
  beforeEach(() => { mode.v5 = false; });

  it("applies whichever read succeeded after an HTTP failure, without reading the error body", async () => {
    serve(keys("Primary"), usage(19));
    await mount();
    let replies = serve(() => respond("not json", 500), usage(55));
    await poll();
    shows("Primary", 55);
    expect(replies[0].json).not.toHaveBeenCalled();
    replies = serve(keys("Renamed"), () => respond("not json", 401));
    await poll();
    shows("Renamed", 55);
    expect(replies[1].json).not.toHaveBeenCalled();
    expect(alertText()).toBeNull();
  });

  it.each(cases.filter(([, label]) => label !== "an HTTP error with a JSON body"))(
    "applies neither read when the %s read gets %s",
    async (_read, _label, url, fail) => {
      serve(keys("Primary"), usage(19));
      await mount();
      if (url === KEYS) serve(fail, usage(77));
      else serve(keys("Renamed"), fail);
      await poll();
      expect(host.textContent).not.toContain("Renamed");
      expect(alertText()).toBeNull();
      shows("Primary", 19);
    },
  );

  it("lets a network error win over the other read's HTTP failure", async () => {
    serve(keys("Primary"), usage(19));
    await mount();
    serve(() => respond("{}", 500), offline);
    await poll();
    shows("Primary", 19);
  });

  it("renders nothing when the first load fails", async () => {
    serve(offline, offline);
    await mount();
    expect(host.innerHTML).toBe("");
  });
});

it("ignores a superseded refresh and stops polling on unmount", async () => {
  serve(keys("Primary"), usage(19));
  await mount();
  serve(offline, offline);
  await poll();
  const slowKeys = deferred();
  const slowUsage = deferred();
  serve(() => slowKeys.promise, () => slowUsage.promise);
  await poll();
  serve(keys("Current"), usage(42));
  await retry();
  shows("Current", 42);
  await resolveWith(slowKeys, keys("Stale"));
  await resolveWith(slowUsage, usage(99));
  expect(host.textContent).not.toContain("Stale");
  shows("Current", 42);

  await act(async () => root.unmount());
  const calls = fetchMock.mock.calls.length;
  vi.advanceTimersByTime(KEY_USAGE_POLL_MS * 3);
  expect(fetchMock).toHaveBeenCalledTimes(calls);
  root = createRoot(host);
});
