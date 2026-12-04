// @vitest-environment happy-dom
// Mounted useModelCaps hook over a mocked transport; the hook, the shared JSON
// client and the capability index are real. Nothing here reaches the network.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useModelCaps } from "../../src/shared/hooks/useModelCaps.js";

const MODELS_URL = "/api/models";
const CUSTOM_URL = "/api/models/custom";
const COMBOS_URL = "/api/combos";
const NODES_URL = "/api/provider-nodes";

// A provider the static catalog does not know, so only the server payloads can
// set its capabilities.
const PROVIDER = "testprov";
const NODE_ID = "node-1";
const MODEL = "model-x";
const CUSTOM_MODEL = "model-y";
const COMBO = "combo-a";

const MODELS_PAYLOAD = {
  models: [{ fullModel: `${PROVIDER}/${MODEL}`, model: MODEL, caps: { vision: true } }],
};
// The override is stored under the node id and published under its prefix.
const CUSTOM_PAYLOAD = {
  models: [{ id: CUSTOM_MODEL, providerAlias: NODE_ID, capabilities: { vision: true, tools: false } }],
};
const COMBOS_PAYLOAD = {
  combos: [{ name: COMBO, models: [`${PROVIDER}/${CUSTOM_MODEL}`] }],
};
const NODES_PAYLOAD = {
  nodes: [{ id: NODE_ID, prefix: PROVIDER }],
};

// Real Responses, so empty and malformed bodies fail to parse as they do in a browser.
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const empty = (status) => new Response(null, { status });
const malformed = (status = 200) => new Response("<html>oops", { status });
const offline = () => new TypeError("Failed to fetch");
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

const probe = { getCaps: null };

function CapsProbe({ enabled }) {
  const { getCaps } = useModelCaps(enabled);
  React.useEffect(() => { probe.getCaps = getCaps; });
  return null;
}

let host, root, fetchMock, queues, defaults;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  probe.getCaps = null;
  queues = { [MODELS_URL]: [], [CUSTOM_URL]: [], [COMBOS_URL]: [], [NODES_URL]: [] };
  defaults = {
    [MODELS_URL]: () => reply(MODELS_PAYLOAD),
    [CUSTOM_URL]: () => reply(CUSTOM_PAYLOAD),
    [COMBOS_URL]: () => reply(COMBOS_PAYLOAD),
    [NODES_URL]: () => reply(NODES_PAYLOAD),
  };
  fetchMock = vi.fn(async (url) => {
    if (!(url in queues)) throw new Error(`Unexpected request: ${url}`);
    const next = queues[url].length ? queues[url].shift() : defaults[url]();
    const value = await next;
    if (value instanceof Error) throw value;
    return value;
  });
  vi.stubGlobal("fetch", fetchMock);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
async function render(enabled = true) {
  await act(async () => { root.render(React.createElement(CapsProbe, { enabled })); });
  await settle();
}
const caps = (key) => probe.getCaps(key);
const calls = (url) => fetchMock.mock.calls.filter(([target]) => target === url);

describe("useModelCaps JSON reads", () => {
  it("reads the four endpoints as bare GETs and applies the whole index", async () => {
    await render();

    // One argument per request: the shared client sends no init and no JSON
    // Content-Type, exactly like the bare fetch this hook used before.
    expect(fetchMock.mock.calls).toStrictEqual([[MODELS_URL], [CUSTOM_URL], [COMBOS_URL], [NODES_URL]]);

    // /api/models: the server caps win over the static catalog default.
    expect(caps(`${PROVIDER}/${MODEL}`).vision).toBe(true);
    expect(caps(MODEL).vision).toBe(true);
    // /api/models/custom: the override is published under the node prefix.
    expect(caps(`${PROVIDER}/${CUSTOM_MODEL}`).vision).toBe(true);
    expect(caps(`${PROVIDER}/${CUSTOM_MODEL}`).tools).toBe(false);
    expect(caps(`${NODE_ID}/${CUSTOM_MODEL}`).tools).toBe(false);
    // /api/combos: the combo derives from the custom member capabilities.
    expect(caps(COMBO).vision).toBe(true);
  });

  it("issues the four reads together", async () => {
    const pending = [MODELS_URL, CUSTOM_URL, COMBOS_URL, NODES_URL].map(() => deferred());
    [MODELS_URL, CUSTOM_URL, COMBOS_URL, NODES_URL].forEach((url, index) => queues[url].push(pending[index].promise));

    await act(async () => { root.render(React.createElement(CapsProbe, { enabled: true })); });
    // Every request is in flight before any of them answers.
    expect(fetchMock.mock.calls).toHaveLength(4);

    await act(async () => { pending.forEach((entry) => entry.resolve(reply({}))); });
    await settle();
  });

  it("ends the load on a primary HTTP failure without reading its body", async () => {
    const failed = reply({ models: [] }, 500);
    const json = vi.spyOn(failed, "json");
    queues[MODELS_URL].push(failed);

    await render();

    expect(json).not.toHaveBeenCalled();
    expect(caps(`${PROVIDER}/${MODEL}`).vision).toBe(false);
    expect(caps(`${PROVIDER}/${CUSTOM_MODEL}`).tools).toBe(true);
  });

  it("keeps the load when an optional read fails with an HTTP error", async () => {
    const failed = reply({ combos: [] }, 503);
    const json = vi.spyOn(failed, "json");
    queues[COMBOS_URL].push(failed);

    await render();

    expect(json).not.toHaveBeenCalled();
    // The other payloads still apply.
    expect(caps(`${PROVIDER}/${MODEL}`).vision).toBe(true);
    expect(caps(`${PROVIDER}/${CUSTOM_MODEL}`).tools).toBe(false);
    // The failed read falls back to the empty shape, so no combo is derived.
    expect(caps(COMBO).vision).toBe(false);
  });

  it.each([
    ["a malformed body", () => malformed()],
    ["an empty 204", () => empty(204)],
    ["an empty 205", () => empty(205)],
    ["a network failure", () => offline()],
  ])("applies nothing when the primary read ends in %s", async (_label, make) => {
    queues[MODELS_URL].push(make());

    await render();

    expect(caps(`${PROVIDER}/${MODEL}`).vision).toBe(false);
    expect(caps(`${PROVIDER}/${CUSTOM_MODEL}`).tools).toBe(true);
  });

  it.each([
    ["a malformed body", () => malformed()],
    ["an empty 204", () => empty(204)],
    ["a network failure", () => offline()],
  ])("applies nothing when an optional read ends in %s", async (_label, make) => {
    queues[CUSTOM_URL].push(make());

    await render();

    expect(caps(`${PROVIDER}/${MODEL}`).vision).toBe(false);
    expect(caps(`${PROVIDER}/${CUSTOM_MODEL}`).tools).toBe(true);
  });

  it("keeps a JSON null primary body distinct from an empty catalog", async () => {
    queues[MODELS_URL].push(reply(null));

    await render();

    // The null body ends the load: it is not masked with an empty default, so
    // the other payloads are not applied either.
    expect(caps(`${PROVIDER}/${MODEL}`).vision).toBe(false);
    expect(caps(`${PROVIDER}/${CUSTOM_MODEL}`).tools).toBe(true);
  });

  it("keeps a JSON null optional body distinct from an empty list", async () => {
    queues[CUSTOM_URL].push(reply(null));

    await render();

    expect(caps(`${PROVIDER}/${MODEL}`).vision).toBe(false);
    expect(caps(`${PROVIDER}/${CUSTOM_MODEL}`).tools).toBe(true);
  });

  it("does not apply a stale response after the hook is disabled", async () => {
    const pending = [MODELS_URL, CUSTOM_URL, COMBOS_URL, NODES_URL].map(() => deferred());
    [MODELS_URL, CUSTOM_URL, COMBOS_URL, NODES_URL].forEach((url, index) => queues[url].push(pending[index].promise));

    await act(async () => { root.render(React.createElement(CapsProbe, { enabled: true })); });
    expect(fetchMock.mock.calls).toHaveLength(4);

    // Disabling the hook tears the load down; the answers arrive afterwards.
    await act(async () => { root.render(React.createElement(CapsProbe, { enabled: false })); });
    await act(async () => {
      pending[0].resolve(reply(MODELS_PAYLOAD));
      pending[1].resolve(reply(CUSTOM_PAYLOAD));
      pending[2].resolve(reply(COMBOS_PAYLOAD));
      pending[3].resolve(reply(NODES_PAYLOAD));
    });
    await settle();

    expect(calls(MODELS_URL)).toHaveLength(1);
    expect(caps(`${PROVIDER}/${MODEL}`).vision).toBe(false);
    expect(caps(`${PROVIDER}/${CUSTOM_MODEL}`).tools).toBe(true);
    expect(caps(COMBO).vision).toBe(false);
  });

  it("makes no request while the hook is disabled", async () => {
    await render(false);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(caps(`${PROVIDER}/${MODEL}`).vision).toBe(false);
  });
});
