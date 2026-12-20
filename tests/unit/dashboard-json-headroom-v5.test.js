// @vitest-environment happy-dom
// Mounted HeadroomClient over a mocked transport; the page, settings store and API client are real.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HeadroomClient from "../../src/app/(dashboard)/dashboard/headroom/HeadroomClient.js";
import useSettingsStore from "@/store/settingsStore";

vi.mock("recharts", () => Object.fromEntries(["AreaChart", "Area", "XAxis", "YAxis", "CartesianGrid", "Tooltip", "ResponsiveContainer"].map((name) => [name, () => null])));

const SETTINGS_URL = "/api/settings";
const STATUS_URL = "/api/headroom/status";
const STATS_URL = "/api/headroom/stats";
const BANNER = "Headroom data could not be loaded.";
const PREVIOUS_STATS = "Showing previous metrics.";

const RUNNING = { installed: true, running: true };
const STOPPED = { installed: true, running: false };
const stats = (requests) => ({ windows: { last7d: { requests }, all: { requests } }, recent: [], timeline: [] });
const diagnosticBody = { ok: false, diagnostic: { code: "NOT_INSTALLED", summary: "Headroom is not installed here", detail: "Install it first", fixes: [] } };

const reply = (body, status = 200) => {
  const response = { ok: status >= 200 && status < 300, status, statusText: "", json: vi.fn(async () => body) };
  return response;
};
// Real Responses, so empty and malformed bodies fail to parse as they do in a browser.
const empty = (status) => () => new Response(null, { status });
const malformed = (status = 200) => () => new Response("<html>oops", { status });
const offline = () => new TypeError("offline");
const BROKEN = [
  ["malformed JSON", malformed()],
  ["a malformed error body", malformed(502)],
  ["an empty 204", empty(204)],
  ["an empty 205", empty(205)],
  ["a network failure", offline],
];
const deferred = () => {
  let resolve;
  return { promise: new Promise((done) => { resolve = done; }), resolve };
};

let host, root, fetchMock, queues, defaults;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.ui = "v5";
  useSettingsStore.getState().invalidate();
  queues = { [SETTINGS_URL]: [], [STATUS_URL]: [], [STATS_URL]: [] };
  defaults = {
    [SETTINGS_URL]: () => reply({ headroomEnabled: true, headroomCompressUserMessages: false }),
    [STATUS_URL]: () => reply(RUNNING),
    [STATS_URL]: () => reply(stats(111)),
  };
  fetchMock = vi.fn(async (url) => {
    if (!(url in queues)) throw new Error(`Unexpected request: ${url}`);
    const next = queues[url].length ? queues[url].shift() : defaults[url]();
    const value = await next;
    if (value instanceof Error) throw value;
    return value;
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "log").mockImplementation(() => {});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.documentElement.removeAttribute("data-ui");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
async function mount() {
  await act(async () => root.render(React.createElement(HeadroomClient)));
  await settle();
}
const buttons = (name) => [...host.querySelectorAll("button")].filter((node) => node.textContent.includes(name));
const click = async (name) => {
  const node = buttons(name)[0];
  expect(node).toBeTruthy();
  await act(async () => node.click());
  await settle();
};
const text = () => host.textContent;
const enabledToggle = () => host.querySelectorAll('[role="switch"]')[0];
const calls = (url) => fetchMock.mock.calls.filter(([target]) => target === url);
// A StatCard is a label row followed by the value.
const shows = (label, value) => {
  const heading = [...host.querySelectorAll("span.uppercase")].find((node) => node.textContent === label);
  expect(heading.parentElement.nextElementSibling.textContent).toBe(value);
};
const expectNothingLoaded = () => {
  shows("Status", text().includes(BANNER) ? "—" : "Loading…");
  shows("Total requests", "—");
  expect(enabledToggle().getAttribute("aria-checked")).toBe("false");
};

describe("HeadroomClient initial load", () => {
  it("keeps the compact period picker, desktop control and summary in sync", async () => {
    const payload = stats(111);
    payload.windows.all.requests = 555;
    queues[STATS_URL].push(reply(payload));
    await mount();
    const picker = host.querySelector('[role="combobox"][aria-label="Summary period"]');
    expect(picker.textContent).toContain("7 days");
    await act(async () => picker.click());
    const options = [...document.querySelectorAll('[role="listbox"][aria-label="Summary period"] [role="option"]')];
    expect(options.map((option) => option.firstElementChild.textContent)).toEqual([
      "Today", "Yesterday", "7 days", "30 days", "All time",
    ]);
    await act(async () => options[4].click());
    shows("Total requests", "555");
    expect(host.querySelector('[role="tab"][aria-selected="true"]').textContent).toBe("All time");
  });

  it("keeps the request shapes and renders all three payloads", async () => {
    const pending = deferred();
    queues[STATS_URL].push(pending.promise);
    await mount();
    expectNothingLoaded();

    await act(async () => pending.resolve(reply(stats(111))));
    await settle();
    shows("Status", "Running");
    shows("Total requests", "111");
    expect(enabledToggle().getAttribute("aria-checked")).toBe("true");
    expect(calls(STATUS_URL)).toStrictEqual([[STATUS_URL, { headers: { "Cache-Control": "no-store" } }]]);
    expect(calls(STATS_URL)).toStrictEqual([[STATS_URL]]);
    expect(text()).not.toContain(BANNER);
  });

  it.each([STATUS_URL, STATS_URL])("rejects an HTTP failure from %s without reading its body, then retries", async (url) => {
    const failed = reply(diagnosticBody, 500);
    queues[url].push(failed);
    await mount();
    expect(text()).toContain(BANNER);
    expect(failed.json).not.toHaveBeenCalled();
    expect(text()).not.toContain("Headroom is not installed here");
    expectNothingLoaded();

    await click("Retry");
    expect(text()).not.toContain(BANNER);
    shows("Status", "Running");
    shows("Total requests", "111");
    expect(enabledToggle().getAttribute("aria-checked")).toBe("true");
    expect(calls(SETTINGS_URL)).toHaveLength(2);
  });

  describe.each([STATUS_URL, STATS_URL])("%s", (url) => {
    it.each(BROKEN)("applies nothing after %s", async (_label, make) => {
      queues[url].push(make());
      await mount();
      expect(text()).toContain(BANNER);
      expect(text()).not.toContain(PREVIOUS_STATS);
      expectNothingLoaded();
    });
  });

  it("keeps a JSON null body distinct from a failed read", async () => {
    queues[STATUS_URL].push(reply(null));
    queues[STATS_URL].push(reply(null));
    await mount();
    expect(text()).not.toContain(BANNER);
    shows("Status", "—");
    expect(enabledToggle().getAttribute("aria-checked")).toBe("true");
  });
});

describe("HeadroomClient refresh", () => {
  const next = () => {
    queues[STATUS_URL].push(reply(STOPPED));
    queues[STATS_URL].push(reply(stats(222)));
  };
  const expectUnchanged = () => {
    shows("Status", "Running");
    shows("Total requests", "111");
  };

  it("keeps the request shapes and leaves settings to the initial load", async () => {
    await mount();
    next();
    await click("Refresh");
    shows("Status", "Stopped");
    shows("Total requests", "222");
    expect(calls(STATUS_URL).at(-1)).toStrictEqual([STATUS_URL, { headers: { "Cache-Control": "no-store" } }]);
    expect(calls(STATS_URL).at(-1)).toStrictEqual([STATS_URL]);
    expect(calls(SETTINGS_URL)).toHaveLength(1);
  });

  it("applies the status before the stats body has been read", async () => {
    await mount();
    const body = deferred();
    queues[STATUS_URL].push(reply(STOPPED));
    queues[STATS_URL].push({ ok: true, status: 200, json: () => body.promise });
    await click("Refresh");
    shows("Status", "Stopped");
    shows("Total requests", "111");

    await act(async () => body.resolve(stats(222)));
    await settle();
    shows("Total requests", "222");
  });

  it.each(BROKEN)("applies nothing when the status read ends in %s", async (_label, make) => {
    await mount();
    queues[STATUS_URL].push(make());
    queues[STATS_URL].push(reply(stats(222)));
    await click("Refresh");
    expect(text()).toContain(BANNER);
    expectUnchanged();

    next();
    await click("Retry");
    expect(text()).not.toContain(BANNER);
    shows("Total requests", "222");
  });

  it.each([["malformed JSON", malformed()], ["an empty 204", empty(204)], ["an empty 205", empty(205)]])(
    "keeps the fresh status and the old stats after %s from stats",
    async (_label, make) => {
      await mount();
      queues[STATUS_URL].push(reply(STOPPED));
      queues[STATS_URL].push(make());
      await click("Refresh");
      expect(text()).toContain(BANNER);
      shows("Status", "Stopped");
      shows("Total requests", "111");
      expect(host.querySelector('[role="alert"]').textContent).toContain(PREVIOUS_STATS);

      next();
      await click("Retry");
      shows("Total requests", "222");
      expect(text()).not.toContain(BANNER);
      expect(text()).not.toContain(PREVIOUS_STATS);
    },
  );

  it.each([null, {}])("does not label missing metrics as previous after loading %j", async (payload) => {
    queues[STATS_URL].push(reply(payload));
    await mount();
    queues[STATUS_URL].push(reply(STOPPED));
    queues[STATS_URL].push(malformed()());
    await click("Refresh");
    shows("Status", "Stopped");
    shows("Total requests", "—");
    expect(text()).toContain(BANNER);
    expect(text()).not.toContain(PREVIOUS_STATS);
  });

  it.each([["a network failure", offline], ["an HTTP failure", () => reply({ error: "nope" }, 500)]])(
    "applies nothing when the stats request ends in %s",
    async (_label, make) => {
      await mount();
      queues[STATUS_URL].push(reply(STOPPED));
      queues[STATS_URL].push(make());
      await click("Refresh");
      expect(text()).toContain(BANNER);
      expectUnchanged();
    },
  );
});

it("locks both preferences after a failed read and recovers through the toolbar refresh", async () => {
  queues[SETTINGS_URL].push(reply({}, 503));
  await mount();
  expect(text()).toContain(BANNER);
  expect(host.querySelector('a[href="/dashboard/token-saver/settings"]')).not.toBeNull();
  const toggles = [...host.querySelectorAll('[role="switch"]')];
  expect(toggles.map((toggle) => toggle.disabled)).toEqual([true, true]);
  await act(async () => toggles[1].click());
  expect(calls(SETTINGS_URL)).toHaveLength(1);
  await click("Refresh");
  expect(calls(SETTINGS_URL)).toHaveLength(2);
  expect(enabledToggle().getAttribute("aria-checked")).toBe("true");
  expect(toggles.map((toggle) => toggle.disabled)).toEqual([false, false]);
  expect(text()).not.toContain(BANNER);
  expect(host.querySelector('[aria-label="Tokens saved per day chart"]')).toBeNull();
});
