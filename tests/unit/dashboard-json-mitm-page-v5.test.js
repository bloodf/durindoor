// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MitmPageClient from "@/app/(dashboard)/dashboard/mitm/MitmPageClient.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PROVIDERS = "/api/providers";
const KEYS = "/api/keys";
const ALIASES = "/api/models/alias";
const SETTINGS = "/api/settings";

/**
 * The MITM cards only display what this page passes down. Stubbing them keeps
 * the assertions on the page's own reads, and the stubs count renders so a test
 * can tell "the read failed and the state was left alone" apart from "the read
 * was masked into an empty default": both look empty on screen.
 */
vi.mock("@/app/(dashboard)/dashboard/cli-tools/components", async () => {
  const React = await import("react");
  const renders = { server: 0, tool: 0 };
  globalThis.__mitmStubRenders = renders;
  const ServerCard = ({ apiKeys, cloudEnabled }) => {
    renders.server += 1;
    return React.createElement("div", {
      "data-testid": "mitm-server-card",
      "data-cloud-enabled": String(cloudEnabled),
      "data-api-keys": JSON.stringify(apiKeys),
    });
  };
  const ToolCard = ({ tool, apiKeys, activeProviders, hasActiveProviders, modelAliases }) => {
    renders.tool += 1;
    return React.createElement("div", {
      "data-testid": `mitm-tool-${tool.id}`,
      "data-api-keys": JSON.stringify(apiKeys),
      "data-active-providers": JSON.stringify(activeProviders.map((connection) => connection.provider)),
      "data-has-active-providers": String(hasActiveProviders),
      "data-model-aliases": JSON.stringify(modelAliases),
    });
  };
  return { MitmServerCard: ServerCard, MitmToolCard: ToolCard };
});

/** The part of a Response the shared client consumes; `json` parses like a real body. */
const reply = (status, text, statusText = "Server Said No") => {
  const parsed = { json: 0 };
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    parsed,
    json: () => { parsed.json += 1; return Promise.resolve().then(() => JSON.parse(text)); },
  };
};
const json = (status, body) => reply(status, JSON.stringify(body));

let host;
let root;
let routes;
let fetchMock;

beforeEach(() => {
  routes = new Map();
  fetchMock = vi.fn(async (url) => {
    const route = routes.get(url);
    if (route === undefined) throw new TypeError(`Failed to fetch: ${url}`);
    if (route instanceof Error) throw route;
    return route;
  });
  vi.stubGlobal("fetch", fetchMock);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  globalThis.__mitmStubRenders.server = 0;
  globalThis.__mitmStubRenders.tool = 0;
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const mount = async () => {
  await act(async () => { root.render(React.createElement(MitmPageClient)); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
};

const serverCard = () => host.querySelector('[data-testid="mitm-server-card"]');
const toolCard = (id) => host.querySelector(`[data-testid="mitm-tool-${id}"]`);
const serverKeys = () => JSON.parse(serverCard().dataset.apiKeys);
const serverCloudEnabled = () => serverCard().dataset.cloudEnabled === "true";
const toolProviders = (id) => JSON.parse(toolCard(id).dataset.activeProviders);
const toolHasActiveProviders = (id) => toolCard(id).dataset.hasActiveProviders === "true";
const toolAliases = (id) => JSON.parse(toolCard(id).dataset.modelAliases);
const renders = () => globalThis.__mitmStubRenders.server;
const requestedUrls = () => fetchMock.mock.calls.map(([url]) => url);

/** Every read fails until a test overrides one, so the page holds its initial state. */
const failAllReads = () => {
  routes.set(PROVIDERS, json(500, { error: "providers down" }));
  routes.set(KEYS, json(500, { error: "keys down" }));
  routes.set(ALIASES, json(500, { error: "aliases down" }));
  routes.set(SETTINGS, json(500, { error: "settings down" }));
};

describe("mitm page reads", () => {
  it("keeps the warning and tools visible when optional lists have invalid shapes", async () => {
    failAllReads();
    routes.set(PROVIDERS, json(200, { connections: {} }));
    routes.set(KEYS, json(200, { keys: "invalid" }));
    await mount();
    expect(host.textContent).toContain("risk account bans");
    expect(toolProviders("antigravity")).toEqual([]);
    expect(serverKeys()).toEqual([]);
  });

  it("keeps valid rows and the warning when optional lists contain malformed entries", async () => {
    failAllReads();
    const invalid = [null, false, "bad", [], {}, { provider: 1, id: 1 }, { provider: " ", id: " " }];
    routes.set(PROVIDERS, json(200, { connections: [...invalid, { provider: "openai-compatible-valid" }] }));
    routes.set(KEYS, json(200, { keys: [...invalid, { id: "valid" }] }));

    await mount();

    expect(host.textContent).toContain("risk account bans");
    expect(toolProviders("antigravity")).toEqual(["openai-compatible-valid"]);
    expect(toolHasActiveProviders("antigravity")).toBe(true);
    expect(serverKeys()).toEqual([{ id: "valid" }]);
    expect(JSON.parse(toolCard("antigravity").dataset.apiKeys)).toEqual(serverKeys());
  });

  it("ignores late optional results from the first StrictMode effect", async () => {
    failAllReads();
    const first = Promise.withResolvers();
    const stale = new Map([
      [PROVIDERS, json(200, { connections: [{ provider: "openai-compatible-old" }] })],
      [KEYS, json(200, { keys: [{ id: "old" }] })],
      [ALIASES, json(200, { aliases: { old: "old" } })],
    ]);
    routes.set(PROVIDERS, json(200, { connections: [{ provider: "openai-compatible-new" }] }));
    routes.set(KEYS, json(200, { keys: [{ id: "new" }] }));
    routes.set(ALIASES, json(200, { aliases: { new: "new" } }));
    fetchMock.mockImplementation(async (url) => {
      if (!stale.has(url)) return routes.get(url);
      const response = stale.get(url);
      stale.delete(url);
      await first.promise;
      return response;
    });

    await act(async () => {
      root.render(React.createElement(React.StrictMode, null, React.createElement(MitmPageClient)));
    });
    expect(serverKeys()).toEqual([{ id: "new" }]);
    await act(async () => { first.resolve(); });

    expect(toolProviders("antigravity")).toEqual(["openai-compatible-new"]);
    expect(serverKeys()).toEqual([{ id: "new" }]);
    expect(toolAliases("antigravity")).toEqual({ new: "new" });
  });

  it("loads providers, keys, aliases and the cloud flag into the page", async () => {
    routes.set(PROVIDERS, json(200, {
      connections: [{ provider: "openai-compatible-node1" }, { provider: "openai-compatible-node2", isActive: false }],
    }));
    routes.set(KEYS, json(200, { keys: [{ id: "key-1", name: "First key" }] }));
    routes.set(ALIASES, json(200, { aliases: { "claude-sonnet-4-6": "house-model" } }));
    routes.set(SETTINGS, json(200, { cloudEnabled: true }));

    await mount();

    expect(toolProviders("antigravity")).toEqual(["openai-compatible-node1"]);
    expect(toolHasActiveProviders("antigravity")).toBe(true);
    expect(serverKeys()).toEqual([{ id: "key-1", name: "First key" }]);
    expect(serverCloudEnabled()).toBe(true);
    expect(toolAliases("antigravity")).toEqual({ "claude-sonnet-4-6": "house-model" });
    // The loaded state reached the page, so the render counter really moves.
    expect(renders()).toBeGreaterThan(1);
  });

  it("keeps the provider and key reads bare, without an injected JSON content type", async () => {
    routes.set(PROVIDERS, json(200, { connections: [] }));
    routes.set(KEYS, json(200, { keys: [] }));
    routes.set(ALIASES, json(200, { aliases: {} }));
    routes.set(SETTINGS, json(200, { cloudEnabled: false }));

    await mount();

    expect(fetchMock.mock.calls.filter(([url]) => url === PROVIDERS)).toEqual([[PROVIDERS]]);
    expect(fetchMock.mock.calls.filter(([url]) => url === KEYS)).toEqual([[KEYS]]);
  });

  it("reads every endpoint once and never retries a failed read", async () => {
    routes.set(PROVIDERS, json(500, { error: "providers down" }));
    routes.set(KEYS, json(200, { keys: [] }));
    routes.set(ALIASES, json(200, { aliases: {} }));
    routes.set(SETTINGS, json(200, { cloudEnabled: false }));

    await mount();

    expect([...requestedUrls()].sort()).toEqual([ALIASES, KEYS, PROVIDERS, SETTINGS].sort());
    expect(new Set(requestedUrls()).size).toBe(requestedUrls().length);
  });

  it("keeps the other reads when one of them fails", async () => {
    routes.set(PROVIDERS, json(500, { error: "providers down" }));
    routes.set(KEYS, json(200, { keys: [{ id: "key-1" }] }));
    routes.set(ALIASES, json(200, { aliases: { "claude-sonnet-4-6": "house-model" } }));
    routes.set(SETTINGS, json(200, { cloudEnabled: true }));

    await mount();

    expect(toolProviders("antigravity")).toEqual([]);
    expect(serverKeys()).toEqual([{ id: "key-1" }]);
    expect(serverCloudEnabled()).toBe(true);
    expect(toolAliases("antigravity")).toEqual({ "claude-sonnet-4-6": "house-model" });
  });

  it.each([PROVIDERS, KEYS])("treats a successful %s body without its list as an empty list", async (url) => {
    failAllReads();
    routes.set(url, json(200, {}));

    await mount();

    expect(toolProviders("antigravity")).toEqual([]);
    expect(serverKeys()).toEqual([]);
    // The empty list was published, so the page did update its state.
    expect(renders()).toBeGreaterThan(1);
  });
});

describe.each([PROVIDERS, KEYS])("mitm page read failures on %s", (url) => {
  // Responses are built per test, so each one starts with an unread body.
  it.each([
    ["network failure", () => new TypeError("Failed to fetch"), null],
    ["aborted request", () => new DOMException("The operation was aborted.", "AbortError"), null],
    ["HTTP failure with a body", () => json(500, { error: "down" }), 0],
    ["malformed success body", () => reply(200, "<html>"), 1],
    ["empty success body", () => reply(200, ""), 1],
    ["empty 204 body", () => reply(204, ""), 1],
    ["empty 205 body", () => reply(205, ""), 1],
    ["JSON null success body", () => reply(200, "null"), 1],
  ])("leaves the page untouched: %s", async (_name, respond, parses) => {
    const response = respond();
    failAllReads();
    routes.set(url, response);

    await mount();

    expect(toolProviders("antigravity")).toEqual([]);
    expect(toolHasActiveProviders("antigravity")).toBe(false);
    expect(serverKeys()).toEqual([]);
    expect(serverCloudEnabled()).toBe(false);
    expect(toolAliases("antigravity")).toEqual({});
    // The failed read published nothing: the page never re-rendered.
    expect(renders()).toBe(1);
    // A successful body is parsed, an HTTP failure is judged on the status alone.
    if (parses !== null) expect(response.parsed.json).toBe(parses);
  });
});
