// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import MonitoringStrip from "@/app/(dashboard)/dashboard/endpoint/components/MonitoringStrip.js";
import api from "@/shared/utils/api.js";

const POLL_MS = 10000;
const EMPTY_HEALTH = "No provider activity recorded yet.";
const EMPTY_RECENT = "No request logs yet.";
const snapshot = (name, activeRequests = 3) => ({
  runtime: { activeRequests, memoryRssMB: 256, processUptimeSec: 3720 },
  health: [{ id: name.toLowerCase(), name, requests: 1234, errors: 2, successRate: 99.4 }],
  activity: { recent: [{ provider: name.toLowerCase(), model: "gpt-5", status: "ok" }] },
});

let root;
let host;
let fetchMock;

/** A reply whose body access is observable, so "never read" can be asserted. */
const reply = (body, { status = 200, statusText = "" } = {}) => {
  const response = new Response(body, { status, statusText });
  const json = vi.spyOn(response, "json");
  return { response, json };
};
const ok = (value) => reply(JSON.stringify(value)).response;

const mount = async () => act(async () => root.render(React.createElement(MonitoringStrip)));
const unmount = async () => {
  await act(async () => root.unmount());
  root = null;
};
const poll = async () => act(async () => vi.advanceTimersByTimeAsync(POLL_MS));

/** The error banner text, or null when no banner is shown. */
const banner = () => {
  const icon = [...host.querySelectorAll("span.material-symbols-outlined")].find((node) => node.textContent === "warning");
  return icon ? icon.nextElementSibling.textContent : null;
};

const expectSnapshot = (name) => {
  expect(host.querySelector("tbody").textContent).toContain(name);
  expect(host.textContent).toContain("1,234");
  expect(host.textContent).toContain("99.4%");
  expect(host.textContent).toContain("256 MB");
  expect(host.textContent).toContain("1h 2m");
  expect(host.textContent).toContain("gpt-5");
};

const expectEmpty = () => {
  expect(host.textContent).toContain(EMPTY_HEALTH);
  expect(host.textContent).toContain(EMPTY_RECENT);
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

describe("MonitoringStrip same-origin JSON flow", () => {
  it("reads through the shared client with the same bare no-store request and polls until unmounted", async () => {
    const get = vi.spyOn(api, "get");
    fetchMock.mockImplementation(async () => ok(snapshot("OpenAI")));

    await mount();

    expect(get).toHaveBeenCalledTimes(1);
    // No method, headers or signal are added to the request.
    expect(fetchMock.mock.calls[0]).toStrictEqual(["/api/monitoring", { cache: "no-store" }]);
    expect(banner()).toBeNull();
    expectSnapshot("OpenAI");

    await poll();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await unmount();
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
      .mockResolvedValueOnce(ok(snapshot("OpenAI")))
      .mockResolvedValueOnce(failed.response)
      .mockResolvedValueOnce(ok(snapshot("Anthropic")));

    await mount();
    await poll();

    expect(banner()).toBe(`HTTP ${status}`);
    expect(failed.json).not.toHaveBeenCalled();
    // The last good snapshot stays on screen.
    expectSnapshot("OpenAI");

    await poll();
    expect(banner()).toBeNull();
    expectSnapshot("Anthropic");
  });

  it.each([
    ["a malformed 200", 200, "{not json"],
    ["an empty 200", 200, ""],
    ["an empty 204", 204, null],
    ["an empty 205", 205, null],
  ])("surfaces the parser error for %s reply and keeps the last snapshot", async (_label, status, body) => {
    const bad = reply(body, { status });
    const parseError = new SyntaxError(`Unexpected end of JSON input (${status})`);
    bad.json.mockRejectedValue(parseError);
    fetchMock
      .mockResolvedValueOnce(ok(snapshot("OpenAI")))
      .mockResolvedValueOnce(bad.response)
      .mockResolvedValueOnce(ok(snapshot("Anthropic")));

    await mount();
    await poll();

    expect(bad.json).toHaveBeenCalledTimes(1);
    expect(banner()).toBe(parseError.message);
    expectSnapshot("OpenAI");

    await poll();
    expect(banner()).toBeNull();
    expectSnapshot("Anthropic");
  });

  it("treats a valid JSON null as data, not as an error or a kept snapshot", async () => {
    fetchMock.mockResolvedValueOnce(ok(snapshot("OpenAI"))).mockResolvedValueOnce(ok(null));

    await mount();
    expectSnapshot("OpenAI");
    await poll();

    expect(banner()).toBeNull();
    expectEmpty();
    expect(host.textContent).not.toContain("OpenAI");
  });

  it.each([
    ["a network failure", new TypeError("fetch failed"), "fetch failed"],
    ["an abort", new DOMException("The operation was aborted.", "AbortError"), "The operation was aborted."],
    ["a rejection without a message", {}, "Failed to load activity"],
  ])("reports %s without inventing an empty snapshot, then recovers", async (_label, rejection, message) => {
    fetchMock.mockRejectedValueOnce(rejection).mockResolvedValueOnce(ok(snapshot("OpenAI")));

    await mount();

    expect(banner()).toBe(message);
    expectEmpty();

    await poll();
    expect(banner()).toBeNull();
    expectSnapshot("OpenAI");
  });
});

it("keeps activity visible, folds the lists, and retains an open list across updates", async () => {
  fetchMock.mockResolvedValueOnce(ok(snapshot("OpenAI"))).mockResolvedValueOnce(ok(snapshot("Anthropic")));
  await mount();
  const [providers, requests] = host.querySelectorAll("details");
  expect(providers.open).toBe(false);
  expect(requests.open).toBe(false);
  expect(providers.querySelector("summary").textContent).toContain("2 errors");
  expect(providers.textContent).not.toContain("256 MB");
  providers.open = true;
  await poll();
  expect(providers.open).toBe(true);
  expectSnapshot("Anthropic");
});

it("ignores an older result and stops polling while the tab is hidden", async () => {
  let finish;
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  fetchMock.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce(ok(snapshot("New")))
    .mockResolvedValueOnce(ok(snapshot("Visible")));
  await mount();
  await poll();
  await act(async () => finish(ok(snapshot("Old"))));
  expectSnapshot("New");
  hidden.mockReturnValue(true);
  await poll();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  hidden.mockReturnValue(false);
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  expectSnapshot("Visible");
});
