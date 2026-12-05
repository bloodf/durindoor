// @vitest-environment happy-dom
/**
 * Health cache invalidation: the Refresh action busts the provider health
 * cache through the real shared JSON client over a synthetic fetch. Pins that
 * a stalled success body and a stalled error body both release the forced read
 * immediately, that a transport failure still does, that no unused body is
 * read on any status, and that the cache-bust request headers stay unchanged.
 */
import React, { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HealthPage from "../../src/app/(dashboard)/dashboard/health/page.js";

const PROVIDERS = "/api/health/providers";
const FORCED = "/api/health/providers?force=1";
const HEADROOM = "/api/headroom/status";

const SNAPSHOT = {
  summary: { total: 1, healthy: 1, degraded: 0, down: 0, blocked: 0, unconfigured: 0 },
  providers: [{ id: "conn-1", name: "Fresh connection", provider: "openai", state: "healthy" }],
  timestamp: "2026-12-05T00:00:00.000Z",
};

/** The part of a Response the client may consume. */
const json = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "Server Said No",
  json: vi.fn(async () => body),
});

/** A body that never settles: reading it would hold the refresh back. */
const stalled = (status) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "Server Said No",
  json: vi.fn(() => new Promise(() => {})),
});

let host;
let root;
let fetchMock;
let bust;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  bust = () => json({}, 204);
  fetchMock = vi.fn(async (url, init = {}) => {
    if ((init?.method ?? "GET") === "DELETE") return bust();
    if (url === HEADROOM) return json({ running: true });
    if (url === PROVIDERS || url === FORCED) return json(SNAPSHOT);
    throw new TypeError(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const mount = async () => {
  await act(async () => root.render(createElement(HealthPage)));
  await settle();
};
const refreshButton = () => [...host.querySelectorAll("button")].find((el) => el.textContent.includes("Refresh"));
const clickRefresh = async () => {
  const button = refreshButton();
  expect(button).toBeTruthy();
  await act(async () => button.click());
  await settle();
};
/** Every request the page made, as [url, method]. */
const calls = () => fetchMock.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"]);
const bustCall = () => fetchMock.mock.calls.find(([, init]) => init?.method === "DELETE");
const alerts = () => [...host.querySelectorAll('[role="alert"]')].map((el) => el.textContent);

describe("health cache invalidation", () => {
  it("busts the cache and then forces a fresh read", async () => {
    await mount();
    await clickRefresh();
    expect(calls()).toEqual([
      [PROVIDERS, "GET"],
      [HEADROOM, "GET"],
      [PROVIDERS, "DELETE"],
      [FORCED, "GET"],
      [HEADROOM, "GET"],
    ]);
    expect(host.textContent).toContain("Fresh connection");
    expect(alerts()).toEqual([]);
  });

  it("keeps the cache-bust request headers unchanged", async () => {
    await mount();
    await clickRefresh();
    const [url, init] = bustCall();
    expect(url).toBe(PROVIDERS);
    expect(init).toEqual({ method: "DELETE" });
    expect(init.headers).toBeUndefined();
  });

  it("refreshes without reading a stalled success body", async () => {
    const body = stalled(200);
    bust = () => body;
    await mount();
    await clickRefresh();
    expect(body.json).not.toHaveBeenCalled();
    expect(calls()).toContainEqual([FORCED, "GET"]);
    expect(refreshButton().getAttribute("aria-busy")).toBeNull();
  });

  it("refreshes without reading a stalled error body", async () => {
    const body = stalled(503);
    bust = () => body;
    await mount();
    await clickRefresh();
    expect(body.json).not.toHaveBeenCalled();
    expect(calls()).toContainEqual([FORCED, "GET"]);
    expect(refreshButton().getAttribute("aria-busy")).toBeNull();
    expect(alerts()).toEqual([]);
  });

  it("refreshes after a transport failure", async () => {
    bust = () => Promise.reject(new TypeError("Failed to fetch"));
    await mount();
    await clickRefresh();
    expect(calls()).toContainEqual([FORCED, "GET"]);
    expect(refreshButton().getAttribute("aria-busy")).toBeNull();
    expect(alerts()).toEqual([]);
  });
});
