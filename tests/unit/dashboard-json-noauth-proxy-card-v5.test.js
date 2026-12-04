// @vitest-environment happy-dom
// #2305: the proxy pools read in NoAuthProxyCard, driven through the mounted card over a stubbed fetch.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { within } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NoAuthProxyCard from "../../src/shared/components/NoAuthProxyCard.js";
import useSettingsStore from "@/store/settingsStore";

const POOLS_URL = "/api/proxy-pools?isActive=true";
const SETTINGS_URL = "/api/settings";
const NEEDS_TWO = "Need at least 2 active proxy pools for rotation.";
const POOLS = [{ id: "p1", name: "Pool One" }, { id: "p2", name: "Pool Two" }];

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

let host, root, fetchMock, settings, pools, patchResponse;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  useSettingsStore.setState({ settings: null, lastFetched: 0, error: null, loading: false });
  settings = { providerStrategies: { A: { rotateStrategy: "random" }, B: { proxyPoolId: "p2" } } };
  pools = () => json({ proxyPools: POOLS });
  patchResponse = (body) => json({ ...settings, ...body });
  fetchMock = vi.fn(async (url, options) => {
    if (url === POOLS_URL) return pools();
    if (url === SETTINGS_URL) {
      return options?.method === "PATCH" ? patchResponse(JSON.parse(options.body)) : json(settings);
    }
    throw new Error(`unexpected request: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const mount = async (providerId) => {
  await act(async () => { root.render(React.createElement(NoAuthProxyCard, { providerId })); });
  await flush();
};
const select = (name) => within(host).getByRole("combobox", { name });
const poolSelect = () => select("Proxy Pool");
const strategySelect = () => select("Rotation Strategy");
const calls = (url) => fetchMock.mock.calls.filter(([called]) => called === url);
const choose = async (trigger, label) => {
  await act(async () => { trigger.click(); });
  const option = within(document.body).getAllByRole("option")
    .find((item) => item.textContent.includes(label));
  await act(async () => { option.click(); });
};

describe("NoAuthProxyCard proxy pools read", () => {
  it("sends the same bare no-store read, before settings, and applies both", async () => {
    await mount("B");

    // No method, headers, body or signal were added to the request.
    expect(fetchMock.mock.calls[0]).toStrictEqual([POOLS_URL, { cache: "no-store" }]);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([POOLS_URL, SETTINGS_URL]);
    expect(poolSelect().textContent).toContain("Pool Two");
    expect(host.textContent).not.toContain(NEEDS_TWO);
  });

  it.each([401, 403, 404, 500])("applies saved settings with no pools on status %i, body unread", async (status) => {
    const read = vi.fn(async () => ({ proxyPools: POOLS }));
    pools = () => ({ ok: false, status, statusText: "Rejected", json: read });

    await mount("A");

    expect(read).not.toHaveBeenCalled();
    expect(strategySelect().textContent).toContain("Random");
    expect(host.textContent).toContain(NEEDS_TWO);
    expect(calls(POOLS_URL)).toHaveLength(1);
  });

  it.each([
    ["an object without proxyPools", {}],
    ["a null proxyPools field", { proxyPools: null }],
  ])("treats %s as an empty list and still applies settings", async (_label, body) => {
    pools = () => json(body);

    await mount("A");

    expect(strategySelect().textContent).toContain("Random");
    expect(host.textContent).toContain(NEEDS_TWO);
  });

  it.each([
    ["malformed JSON", () => new Response("<html>login</html>", { status: 200 })],
    ["truncated JSON", () => new Response('{"proxyPools":[', { status: 200 })],
    ["an empty body", () => new Response("", { status: 200 })],
    ["status 204", () => new Response(null, { status: 204 })],
    ["status 205", () => new Response(null, { status: 205 })],
    ["JSON null", () => json(null)],
    ["a transport failure", () => Promise.reject(new TypeError("fetch failed"))],
    ["an aborted request", () => Promise.reject(new DOMException("aborted", "AbortError"))],
  ])("applies nothing on %s, and reads again on the next load", async (_label, respond) => {
    pools = respond;

    await mount("A");

    // Settings answered with a saved strategy, but the failed load must not apply it.
    expect(calls(SETTINGS_URL)).toHaveLength(1);
    expect(strategySelect().textContent).toContain("None (single pool)");
    expect(host.textContent).toContain(NEEDS_TWO);

    pools = () => json({ proxyPools: POOLS });
    await mount("B");

    expect(calls(POOLS_URL)).toHaveLength(2);
    expect(poolSelect().textContent).toContain("Pool Two");
  });

  it("ignores a response that arrives after the provider changed", async () => {
    const stale = deferred();
    pools = () => stale.promise;
    await mount("A");

    pools = () => json({ proxyPools: POOLS });
    await mount("B");
    expect(poolSelect().textContent).toContain("Pool Two");

    await act(async () => { stale.resolve(json({ proxyPools: [] })); });
    await flush();

    expect(poolSelect().textContent).toContain("Pool Two");
    expect(strategySelect().textContent).toContain("None (single pool)");
    expect(host.textContent).not.toContain(NEEDS_TWO);
  });
});

describe("NoAuthProxyCard settings save", () => {
  it("releases the controls after a failed save and saves on retry without rereading pools", async () => {
    settings = { providerStrategies: { other: { proxyPoolId: "p1" } } };
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const pending = deferred();
    patchResponse = () => pending.promise.then(() => Promise.reject(new TypeError("fetch failed")));
    await mount("A");

    await choose(poolSelect(), "Pool One");
    await flush();
    expect(poolSelect().disabled).toBe(true);
    expect(strategySelect().disabled).toBe(true);

    await act(async () => { pending.resolve(); });
    await flush();
    expect(poolSelect().disabled).toBe(false);
    expect(strategySelect().disabled).toBe(false);
    expect(within(host).queryByText("Saved")).toBeNull();
    expect(log).toHaveBeenCalledWith("Save proxy config error:", expect.any(Error));

    patchResponse = (body) => json({ ...settings, ...body });
    await choose(poolSelect(), "Pool Two");
    await flush();

    expect(within(host).getByText("Saved")).toBeTruthy();
    const patches = calls(SETTINGS_URL).filter(([, options]) => options?.method === "PATCH");
    expect(JSON.parse(patches.at(-1)[1].body)).toEqual({
      providerStrategies: { other: { proxyPoolId: "p1" }, A: { proxyPoolId: "p2" } },
    });
    expect(calls(POOLS_URL)).toHaveLength(1);
  });
});
