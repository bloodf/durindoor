// @vitest-environment happy-dom
/** Review API key limits card: the mounted v5 card over a mocked fetch and the real api client (#2305). */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReviewApiKeyLimitsCard from "../../src/shared/ui/v5/usage/ReviewApiKeyLimitsCard.jsx";
import { KEY_USAGE_POLL_MS } from "../../src/app/(dashboard)/dashboard/endpoint/endpointConstants.js";

const KEYS = "/api/keys";
const USAGE = "/api/keys/usage";
const LOAD_ERROR = "Unable to load API key limits.";
const STALE_NOTICE = "Showing the last loaded key limits.";

let host;
let root;
let fetchMock;

/** A real Response, so body reads and status handling are the transport's own. */
function respond(body, status = 200) {
  const response = new Response(status === 204 || status === 205 ? null : body, { status });
  vi.spyOn(response, "json");
  return response;
}
const keys = (name) => () => respond(JSON.stringify({ keys: [{ id: "k", name }] }));
const usage = (used) => () => respond(JSON.stringify({ usage: { k: { rpm: { used, limit: 100 }, tpm: null, limits: [{ field: "dailyTokenLimit", label: "Tokens / day", used: 6000, limit: 100000 }] } } }));
const offline = () => Promise.reject(new TypeError("Failed to fetch"));
const aborted = () => Promise.reject(new DOMException("Aborted", "AbortError"));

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
  await act(async () => { root.render(React.createElement(ReviewApiKeyLimitsCard)); });
  await flush();
};
const poll = async () => {
  await act(async () => { vi.advanceTimersByTime(KEY_USAGE_POLL_MS); });
  await flush();
};
const retry = async () => {
  const button = [...host.querySelectorAll("button")].find((node) => node.textContent.includes("Retry key limits"));
  expect(button).toBeTruthy();
  await act(async () => { button.click(); });
  await flush();
};
const resolveWith = async (pending, build) => {
  await act(async () => { pending.resolve(build()); });
  await flush();
};
const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? null;
const statusText = () => host.querySelector('[role="status"]')?.textContent ?? null;
const rows = () => [...host.querySelectorAll("tbody tr")];
const rowText = (index, cell) => rows()[index]?.children[cell]?.textContent ?? null;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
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
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([KEYS, USAGE]);
  for (const [, init] of fetchMock.mock.calls) {
    // A same-origin read sends no request headers and no body, and never caches.
    expect(init.cache).toBe("no-store");
    expect(init.headers).toBeUndefined();
    expect(init.method).toBeUndefined();
    expect(init.body).toBeUndefined();
    expect(init.signal).toBeInstanceOf(AbortSignal);
  }
  expect(statusText()).toBe("Loading API key limits…");
  await resolveWith(keysPending, keys("Primary"));
  expect(statusText()).toBe("Loading API key limits…");
  await resolveWith(usagePending, usage(19));
  expect(statusText()).toBeNull();
  expect(alertText()).toBeNull();
  expect(rows()).toHaveLength(2);
  expect(rowText(0, 0)).toBe("Requests / minute");
  expect(rowText(0, 1)).toBe("19 / 100");
  expect(rowText(0, 2)).toBe("81");
  expect(rowText(1, 0)).toBe("Tokens / day");
});

it("renders nothing when the key list is empty", async () => {
  serve(() => respond(JSON.stringify({ keys: [] })), usage(19));
  await mount();
  expect(host.innerHTML).toBe("");
  expect(alertText()).toBeNull();
});

it("keeps the last loaded limits when a later refresh fails with an HTTP status", async () => {
  serve(keys("Primary"), usage(19));
  await mount();
  expect(rows()).toHaveLength(2);
  const replies = serve(() => respond(JSON.stringify({ error: "secret detail" }), 503), usage(77));
  await poll();
  expect(alertText()).toContain(LOAD_ERROR);
  expect(alertText()).toContain(STALE_NOTICE);
  expect(host.textContent).toContain("Primary");
  expect(host.textContent).not.toContain("secret detail");
  expect(rows()).toHaveLength(2);
  expect(rowText(0, 1)).toBe("19 / 100");
  // The failing status is handled explicitly: its body is never read.
  expect(replies[0].json).not.toHaveBeenCalled();
});

it("reports the refresh while it is pending and drops it again when it fails", async () => {
  serve(keys("Primary"), usage(19));
  await mount();
  serve(() => new Promise(() => {}), () => new Promise(() => {}));
  await poll();
  expect(statusText()).toBe("Updating API key limits…");
  expect(alertText()).toBeNull();
});

const badKeys = [
  // Each case states how the mocked body must end: a strict parse failure, a
  // parsed null, or a parsed object. A tolerant parse would swallow all three.
  ["a malformed body", () => respond("{"), "rejects"],
  ["a JSON null body", () => respond("null"), "null"],
  ["a body without a keys array", () => respond("{}"), "object"],
  ["a keys payload that is not an array", () => respond(JSON.stringify({ keys: {} })), "object"],
  ["an empty 204", () => respond(null, 204), "rejects"],
  ["an empty 205", () => respond(null, 205), "rejects"],
];

/** How the card's own read ended: the body it parsed, or the parse failure. */
function parsedBody(reply) {
  return reply.json.mock.results[0]?.value;
}

it.each(badKeys)("fails the refresh when the keys read returns %s", async (_label, fail, outcome) => {
  const replies = serve(fail, usage(19));
  await mount();
  expect(alertText()).toContain(LOAD_ERROR);
  expect(statusText()).toBeNull();
  // A body that cannot be read is a parse failure, not an empty result.
  expect(host.textContent).not.toContain("No limits set.");
  const parsed = parsedBody(replies[0]);
  if (outcome === "rejects") await expect(parsed).rejects.toThrow(SyntaxError);
  else if (outcome === "null") await expect(parsed).resolves.toBeNull();
  else await expect(parsed).resolves.toBeTypeOf("object");
});

const badUsage = [
  ["a malformed body", () => respond("{")],
  ["a JSON null body", () => respond("null")],
  ["a usage payload that is an array", () => respond(JSON.stringify({ usage: [] }))],
  ["a usage payload that is null", () => respond(JSON.stringify({ usage: null }))],
  ["an empty 204", () => respond(null, 204)],
];

it.each(badUsage)("fails the refresh when the usage read returns %s", async (_label, fail) => {
  serve(keys("Primary"), fail);
  await mount();
  expect(alertText()).toContain(LOAD_ERROR);
  expect(statusText()).toBeNull();
  expect(host.textContent).not.toContain("No limits set.");
});

it("keeps the status branch explicit: a failing status never reads its body and the healthy read is still parsed", async () => {
  const replies = serve(() => respond(JSON.stringify({ error: "secret detail" }), 503), usage(19));
  await mount();
  expect(alertText()).toContain(LOAD_ERROR);
  expect(host.textContent).not.toContain("secret detail");
  expect(replies[0].json).not.toHaveBeenCalled();
  expect(replies[1].json).toHaveBeenCalled();
  await expect(parsedBody(replies[1])).resolves.toBeTypeOf("object");
});

it("retries a failed refresh and renders the recovered limits", async () => {
  serve(() => respond("{"), usage(19));
  await mount();
  expect(alertText()).toContain(LOAD_ERROR);
  serve(keys("Recovered"), usage(42));
  await retry();
  expect(alertText()).toBeNull();
  expect(statusText()).toBeNull();
  expect(host.textContent).toContain("Recovered");
  expect(rowText(0, 1)).toBe("42 / 100");
});

describe("while the other read is pending", () => {
  it("waits for the other response when a read fails with an HTTP status", async () => {
    const pending = deferred();
    serve(() => respond("{}", 500), () => pending.promise);
    await mount();
    expect(statusText()).toBe("Loading API key limits…");
    expect(alertText()).toBeNull();
    await resolveWith(pending, usage(19));
    expect(alertText()).toContain(LOAD_ERROR);
  });

  it("waits for the other response when a read returns an unreadable body", async () => {
    const pending = deferred();
    serve(() => respond("{"), () => pending.promise);
    await mount();
    expect(statusText()).toBe("Loading API key limits…");
    expect(alertText()).toBeNull();
    await resolveWith(pending, usage(19));
    expect(alertText()).toContain(LOAD_ERROR);
  });

  it("ends the refresh at once when a read fails in transport", async () => {
    serve(offline, () => new Promise(() => {}));
    await mount();
    expect(alertText()).toContain(LOAD_ERROR);
    expect(statusText()).toBeNull();
  });
});

it("treats an aborted request as cancelled, not as a failed refresh", async () => {
  serve(aborted, aborted);
  await mount();
  expect(alertText()).toBeNull();
  expect(statusText()).toBeNull();
});

it("ignores a superseded refresh and aborts it when a newer one starts", async () => {
  const slowKeys = deferred();
  const slowUsage = deferred();
  serve(() => slowKeys.promise, () => slowUsage.promise);
  await mount();
  const staleSignal = fetchMock.mock.calls[0][1].signal;
  expect(staleSignal.aborted).toBe(false);
  serve(keys("Current"), usage(42));
  await poll();
  expect(staleSignal.aborted).toBe(true);
  expect(host.textContent).toContain("Current");
  await resolveWith(slowKeys, keys("Stale"));
  await resolveWith(slowUsage, usage(99));
  expect(host.textContent).not.toContain("Stale");
  expect(host.textContent).toContain("Current");
  expect(rowText(0, 1)).toBe("42 / 100");
});

it("aborts the pending reads and shows no error when it unmounts", async () => {
  serve(() => new Promise(() => {}), () => new Promise(() => {}));
  await mount();
  const signals = fetchMock.mock.calls.map(([, init]) => init.signal);
  expect(signals).toHaveLength(2);
  expect(signals.every((signal) => signal.aborted)).toBe(false);
  await act(async () => root.unmount());
  expect(signals.every((signal) => signal.aborted)).toBe(true);
  expect(alertText()).toBeNull();
});
