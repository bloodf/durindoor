// @vitest-environment happy-dom
/** API key limits card: the mounted card over a mocked fetch and the real api client (#2305). */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ApiKeyLimitsCard from "../../src/app/(dashboard)/dashboard/keys/components/ApiKeyLimitsCard.js";
import { KeyLimitsModal, KeyUsageSummary } from "../../src/app/(dashboard)/dashboard/endpoint/components/ApiKeyLimits.js";
import { KEY_USAGE_POLL_MS } from "../../src/app/(dashboard)/dashboard/endpoint/endpointConstants.js";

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

const realTimeout = globalThis.setTimeout;
const flush = () => act(async () => { await new Promise((resolve) => realTimeout(resolve, 20)); });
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
  document.documentElement.dataset.ui = "v5";
  // Only the poll timeout is faked; response bodies and flushes use real timers.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete document.documentElement.dataset.ui;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("issues two bare no-store reads together and stays loading until both finish", async () => {
  const keysPending = deferred();
  const usagePending = deferred();
  serve(() => keysPending.promise, () => usagePending.promise);
  await mount();
  const signal = fetchMock.mock.calls[0][1].signal;
  expect(signal).toBeInstanceOf(AbortSignal);
  expect(signal.aborted).toBe(false);
  expect(fetchMock.mock.calls).toStrictEqual([[KEYS, { cache: "no-store", signal }], [USAGE, { cache: "no-store", signal }]]);
  expect(loading()).not.toBeNull();
  await resolveWith(keysPending, keys("Primary"));
  expect(loading()).not.toBeNull();
  await resolveWith(usagePending, usage(19));
  expect(loading()).toBeNull();
  shows("Primary", 19);
});

it("pauses while hidden, refreshes on resume and serializes slow reads", async () => {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  const visibility = async (value) => {
    hidden.mockReturnValue(value);
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await flush();
  };
  const slow = deferred();
  serve(keys("Primary"), () => slow.promise);
  await mount();
  await poll();
  expect(fetchMock).not.toHaveBeenCalled();
  await visibility(false);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await poll();
  await visibility(true);
  await visibility(false);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await resolveWith(slow, usage(19));
  shows("Primary", 19);
  await visibility(true);
  await poll();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  serve(keys("Current"), usage(42));
  await visibility(false);
  expect(fetchMock).toHaveBeenCalledTimes(4);
  shows("Current", 42);
});

it("cancels a slow initial pair on revision and ignores its late response", async () => {
  const slow = deferred();
  serve(keys("Stale"), () => slow.promise);
  await mount();
  await poll();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  serve(keys("Current"), usage(42));
  await act(async () => root.render(React.createElement(ApiKeyLimitsCard, { revision: 1 })));
  await flush();
  expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
  expect(fetchMock).toHaveBeenCalledTimes(4);
  shows("Current", 42);
  await resolveWith(slow, usage(99));
  shows("Current", 42);
  expect(alertText()).toBeNull();
});

it.each([
  ["keys body", [], {}],
  ["key entry", { keys: [null] }, {}],
  ["key name", { keys: [{ id: "k", name: {} }] }, {}],
  ["usage body", null, false],
  ["usage map", null, { usage: [] }],
  ["usage entry", null, { usage: { k: null } }],
  ["minute count", null, { usage: { k: { rpm: { used: -1, limit: 10 } } } }],
  ["period list", null, { usage: { k: { limits: {} } } }],
  ["period label", null, { usage: { k: { limits: [{ field: "day", label: {}, used: 1, limit: 2 }] } } }],
  ["reset date", null, { usage: { k: { limits: [{ field: "day", label: "Day", used: 1, limit: 2, resetAt: "bad" }] } } }],
])("keeps the last pair and allows retry for a malformed %s", async (_label, keyBody, usageBody) => {
  serve(keys("Primary"), usage(19));
  await mount();
  serve(keyBody ? () => respond(JSON.stringify(keyBody)) : keys("Renamed"), () => respond(JSON.stringify(usageBody)));
  await poll();
  expect(alertText()).toContain(REFRESH_ERROR);
  shows("Primary", 19);
  serve(keys("Recovered"), usage(42));
  await retry();
  expect(alertText()).toBeNull();
  shows("Recovered", 42);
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
  expect(fetchMock.mock.calls[4][1].signal.aborted).toBe(true);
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

it("treats zero window limits as unlimited in both the row and compact card", async () => {
  const item = { rpm: { used: 0, limit: 0 }, limits: [{ field: "dailyBudget", label: "Daily", used: 0, limit: 0, always: true }] };
  serve(keys("Primary"), () => respond(JSON.stringify({ usage: { k: item } })));
  await act(async () => root.render(React.createElement(React.Fragment, null,
    React.createElement(KeyUsageSummary, { usage: item }),
    React.createElement(ApiKeyLimitsCard, { compact: true }),
  )));
  await flush();
  expect(host.querySelector("details").open).toBe(false);
  expect(host.querySelector("summary").textContent).toContain("0 of 1 configured");
  expect(host.textContent).toContain("no limit");
  expect(host.textContent).not.toMatch(/NaN|Infinity|Exhausted|Limit reached/);
});

it("keeps fractional USD budgets valid in every period and saves them without rounding", async () => {
  const policy = { dailyBudget: 0.0005, weeklyBudget: 0.0025, monthlyBudget: 0.005 };
  const onSave = vi.fn();
  await act(async () => root.render(React.createElement(KeyLimitsModal, {
    apiKey: { id: "k", name: "Primary", policy }, onClose: vi.fn(), onSave,
  })));
  const dialog = document.querySelector("dialog");
  const fields = [...dialog.querySelectorAll('input[type="number"]')].filter((field) => field.value);
  expect(fields.map((field) => Number(field.value))).toEqual(Object.values(policy));
  for (const field of fields) {
    expect(field.step).toBe("any");
    expect(field.validity.stepMismatch).toBe(false);
  }
  const save = [...dialog.querySelectorAll("button")].find((button) => button.textContent.includes("Save"));
  expect(save.disabled).toBe(false);
  await act(async () => save.click());
  expect(onSave).toHaveBeenCalledExactlyOnceWith("k", expect.objectContaining(policy));
});

it("shows sub-cent usage, budget and remaining amounts in the summary and the limits card", async () => {
  const item = { rpm: { used: 0, limit: null }, limits: [{ field: "monthlyBudget", label: "Monthly cost", used: 0.001, limit: 0.005, money: true }] };
  serve(keys("Primary"), () => respond(JSON.stringify({ usage: { k: item } })));
  await act(async () => root.render(React.createElement(React.Fragment, null,
    React.createElement(KeyUsageSummary, { usage: item }),
    React.createElement(ApiKeyLimitsCard),
  )));
  await flush();
  expect(host.textContent.match(/\$0\.0010 \/ \$0\.0050/g)).toHaveLength(2);
  expect(host.textContent).toContain("$0.0040");
});

it("preserves a long, paused key name and its exhausted limit together", async () => {
  const name = "Production" + "X".repeat(80);
  serve(() => respond(JSON.stringify({ keys: [{ id: "k", name, isActive: false }] })), usage(100));
  await mount();
  expect(host.textContent).toContain(name);
  expect(host.textContent).toContain("Paused");
  expect(host.textContent).toContain("Limit reached");
  expect(host.querySelector('[role="region"]').getAttribute("aria-label")).toBe(`API key limits for ${name}`);
});

it("keeps a tiny positive balance distinct from exhaustion and formats request counts as integers", async () => {
  const item = {
    rpm: { used: 1234, limit: 2000 },
    limits: [{ field: "monthlyBudget", label: "Monthly cost", used: 0.00499, limit: 0.005, money: true }],
  };
  serve(keys("Primary"), () => respond(JSON.stringify({ usage: { k: item } })));
  await act(async () => root.render(React.createElement(React.Fragment, null,
    React.createElement(KeyUsageSummary, { usage: item }),
    React.createElement(ApiKeyLimitsCard),
  )));
  await flush();
  expect(host.textContent).toContain("1,234 / 2,000");
  expect(host.textContent.match(/\$0\.00499 \/ \$0\.0050/g)).toHaveLength(2);
  expect(host.textContent).toContain("<100%");
  expect(host.textContent).toContain("<$0.0001");
  expect(host.textContent).not.toContain("Exhausted");

  const region = host.querySelector('[aria-label="API key limits for Primary"]');
  expect(region.classList.contains("@container")).toBe(true);
  const headers = [...region.querySelectorAll("th")].map((header) => header.textContent);
  expect(headers).toEqual(["Limit", "Used", "Remaining", "Usage", "Resets"]);
  const rows = region.querySelectorAll("tbody tr");
  expect(rows).toHaveLength(2);
  const cells = [...rows[1].querySelectorAll("td")];
  expect(cells.map((cell) => cell.querySelector('[aria-hidden="true"]')?.textContent)).toEqual(headers);
  expect(cells.map((cell) => cell.lastElementChild.textContent)).toEqual([
    "Monthly cost", "$0.00499 / $0.0050", "<$0.0001", "<100%", "Rolling 60s",
  ]);
});

it("shows the configured budget exactly even when it is smaller than the usage display threshold", async () => {
  const item = { limits: [{ field: "dailyBudget", label: "Daily cost", used: 0, limit: 0.00001, money: true }] };
  await act(async () => root.render(React.createElement(KeyUsageSummary, { usage: item })));
  expect(host.textContent).toContain("$0.00 / $0.00001");
});

it("a late save for the previous key cannot close an editor opened for another key", async () => {
  const pending = deferred();
  const onClose = vi.fn();
  const onSave = vi.fn(() => pending.promise);
  const show = (id) => act(async () => root.render(React.createElement(KeyLimitsModal, {
    key: id, apiKey: { id, name: id }, onClose, onSave,
  })));
  await show("First");
  const save = [...document.querySelectorAll("dialog button")].find((button) => button.textContent.includes("Save"));
  await act(async () => save.click());
  expect(onSave).toHaveBeenCalledExactlyOnceWith("First", expect.any(Object));
  await show("Second");
  await act(async () => pending.resolve());
  expect(onClose).not.toHaveBeenCalled();
  expect(document.querySelector("dialog").textContent).toContain("Limits for Second");
});

it("opens configured limit periods, folds unused ones and blocks fractional token limits", async () => {
  const onSave = vi.fn();
  await act(async () => root.render(React.createElement(KeyLimitsModal, {
    apiKey: { id: "k", name: "Primary", policy: { monthlyBudget: 25 } }, onClose: vi.fn(), onSave,
  })));
  const dialog = document.querySelector("dialog");
  expect([...dialog.querySelectorAll("details")].map((section) => section.open)).toEqual([true, false, false, true]);
  const input = dialog.querySelector('input[type="number"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "1.5");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const save = [...dialog.querySelectorAll("button")].find((button) => button.textContent.includes("Save"));
  expect(save.disabled).toBe(true);
  expect(dialog.querySelector('[role="alert"]').textContent).toContain("whole numbers");
  expect(onSave).not.toHaveBeenCalled();
});
