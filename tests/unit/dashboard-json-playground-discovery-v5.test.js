// @vitest-environment happy-dom
/**
 * Mounts the real usePlaygroundDiscovery hook over a mocked fetch and pins its JSON contract:
 * request shapes, status-agnostic provider list, null versus unreadable bodies, best-effort
 * model reads, retry and cancellation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { StrictMode, act, createElement as h, useState } from "react";
import { createRoot } from "react-dom/client";

const grouping = vi.hoisted(() => ({ calls: 0 }));
// Counts how often discovery assembles a result; the real grouping still runs.
vi.mock("@/app/(dashboard)/dashboard/playground/playgroundHelpers", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    groupModelsByProvider: (...args) => {
      grouping.calls += 1;
      return real.groupModelsByProvider(...args);
    }
  };
});

const { usePlaygroundDiscovery } = await import("@/app/(dashboard)/dashboard/playground/usePlaygroundDiscovery.js");

const NO_PROVIDERS = "No providers connected yet.";
const NO_MODELS = "Providers connected but no models available.";
const LOAD_FAILED = "Failed to load providers/models.";

// Compatible nodes have no static models, so every row comes from the live read.
const alpha = { id: "alpha", provider: "openai-compatible-alpha", name: "Alpha" };
const beta = { id: "beta", provider: "openai-compatible-beta", name: "Beta" };
const modelsUrl = (connection) => `/api/providers/${connection.id}/models`;

const json = (body, status = 200) => Response.json(body, { status });
const raw = (body, status = 200) => new Response(body, { status });
const unreadable = [
  ["malformed 200", () => raw("<html>")],
  ["empty 200", () => raw("")],
  ["204", () => raw(null, 204)],
  ["205", () => raw(null, 205)],
  ["malformed 500", () => raw("<html>", 500)]
];

/** Route each URL to its responder; unknown URLs fail the test through the hook's error path. */
const serve = (routes) => fetch.mockImplementation(async (url, init) => {
  if (!routes[url]) throw new Error(`unexpected ${url}`);
  return routes[url](init);
});

/** A reply that stays pending until released and rejects when the request is aborted. */
const held = () => {
  let release;
  const reply = ({ signal }) => new Promise((resolve, reject) => {
    release = resolve;
    signal.addEventListener("abort", () => reject(signal.reason));
  });
  return { reply, release: (value) => release(value) };
};

let root, host, state, updates;

function Harness() {
  const [groups, setGroups] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("stale");
  const [setters] = useState(() => [
    [setGroups, "groups"],
    [setLoading, "loading"],
    [setError, "error"]
  ].map(([set, name]) => (value) => {
    updates.push([name, value]);
    set(value);
  }));
  state = { groups, loading, error, ...usePlaygroundDiscovery(...setters) };
  return null;
}

const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 0)); });
const render = async (element = h(Harness)) => {
  await act(async () => root.render(element));
  await settle();
};
const unmount = () => act(async () => root.unmount());
const remount = async () => {
  await unmount();
  root = createRoot(host);
  await render();
};
const modelIds = () => state.groups.flatMap((group) => group.models.map((model) => model.id));

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  grouping.calls = 0;
  updates = [];
  state = undefined;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(async () => {
  await unmount();
  host.remove();
  vi.unstubAllGlobals();
});

describe("successful discovery", () => {
  it("sends bare abortable GETs and publishes the live models", async () => {
    serve({
      "/api/providers": () => json({ connections: [alpha, { ...beta, isActive: false }] }),
      [modelsUrl(alpha)]: () => json({ models: [{ id: "m1" }] })
    });
    await render();

    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/api/providers", modelsUrl(alpha)]);
    for (const [, init] of fetch.mock.calls) {
      expect(Object.keys(init).sort()).toEqual(["cache", "signal"]);
      expect(init.cache).toBe("no-store");
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }
    expect(modelIds()).toEqual(["openai-compatible-alpha/m1"]);
    expect(state.error).toBe("");
    expect(state.loading).toBe(false);
  });

  it("does not request models for a connection that cannot discover them", async () => {
    serve({ "/api/providers": () => json({ connections: [{ ...alpha, canDiscoverModels: false }] }) });
    await render();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(state.groups).toEqual([]);
    expect(state.error).toBe(NO_MODELS);
  });
});

describe("provider list read", () => {
  it("renders the connections of a parsed non-OK payload", async () => {
    serve({
      "/api/providers": () => json({ error: "degraded", connections: [alpha] }, 503),
      [modelsUrl(alpha)]: () => json({ data: [{ id: "m1" }] })
    });
    await render();

    expect(modelIds()).toEqual(["openai-compatible-alpha/m1"]);
    expect(state.error).toBe("");
  });

  it.each([...unreadable, ["HTTP error without connections", () => json({ error: "nope" }, 401)]])(
    "reports no providers for %s",
    async (_name, reply) => {
      serve({ "/api/providers": reply });
      await render();

      expect(state.groups).toEqual([]);
      expect(state.error).toBe(NO_PROVIDERS);
      expect(state.loading).toBe(false);
    }
  );

  it.each([200, 500])("keeps a literal JSON null (%i) a failure, not an empty provider list", async (status) => {
    serve({ "/api/providers": () => json(null, status) });
    await render();

    expect(state.groups).toEqual([]);
    expect(state.error).toContain("null");
    expect(state.error).not.toBe(NO_PROVIDERS);
    expect(state.loading).toBe(false);
  });

  it.each([
    [new TypeError("fetch failed at /home/user/secret.js"), "fetch failed at"],
    [new TypeError(""), LOAD_FAILED]
  ])("sanitizes a network failure and recovers on the next mount", async (failure, message) => {
    fetch.mockRejectedValueOnce(failure);
    await render();
    expect(state.error).toBe(message);
    expect(state.groups).toEqual([]);
    expect(state.loading).toBe(false);

    serve({
      "/api/providers": () => json({ connections: [alpha] }),
      [modelsUrl(alpha)]: () => json([{ id: "m1" }])
    });
    await remount();
    expect(state.error).toBe("");
    expect(modelIds()).toEqual(["openai-compatible-alpha/m1"]);
  });
});

describe("per-provider model reads", () => {
  it("flags failed live discovery even with only static models, then clears on a valid empty read", async () => {
    const builtin = { id: "builtin", provider: "codex" };
    serve({
      "/api/providers": () => json({ connections: [builtin, beta] }),
      [modelsUrl(builtin)]: () => json({ error: "unavailable" }, 503),
      [modelsUrl(beta)]: () => json([])
    });
    await render();
    const fallback = modelIds();
    expect(fallback.length).toBeGreaterThan(0);
    expect(state.partial).toBe(true);
    expect(state.error).toBe("");
    expect(state.setup).toBe("");

    serve({
      "/api/providers": () => json({ connections: [builtin, beta] }),
      [modelsUrl(builtin)]: () => json([]),
      [modelsUrl(beta)]: () => json([])
    });
    await act(async () => state.retry());
    await settle();
    expect(modelIds()).toEqual(fallback);
    expect(state.partial).toBe(false);
  });

  it.each([
    ...unreadable,
    ["HTTP error carrying models", () => json({ models: [{ id: "ghost" }] }, 500)],
    ["literal null", () => json(null)],
    ["network failure", () => Promise.reject(new TypeError("fetch failed"))]
  ])("drops only the provider answering with %s", async (_name, reply) => {
    serve({
      "/api/providers": () => json({ connections: [alpha, beta] }),
      [modelsUrl(alpha)]: reply,
      [modelsUrl(beta)]: () => json({ results: [{ id: "m2" }] })
    });
    await render();

    expect(modelIds()).toEqual(["openai-compatible-beta/m2"]);
    expect(state.error).toBe("");
    expect(state.loading).toBe(false);
  });
});

describe("cancellation", () => {
  const mounted = [["loading", true], ["error", ""]];

  it("aborts a pending provider list without further updates", async () => {
    const pending = held();
    serve({ "/api/providers": pending.reply });
    await render();
    expect(state.loading).toBe(true);

    await unmount();
    await settle();
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    expect(updates).toEqual(mounted);
  });

  it.each([
    ["rejects", () => held()],
    ["ignores the signal and answers late", () => {
      let release;
      return { reply: () => new Promise((resolve) => { release = resolve; }), release: (value) => release(value) };
    }]
  ])("never turns an aborted model read that %s into a result", async (_name, makePending) => {
    const pending = makePending();
    serve({ "/api/providers": () => json({ connections: [alpha] }), [modelsUrl(alpha)]: pending.reply });
    await render();

    await unmount();
    pending.release(json({ models: [{ id: "late" }] }));
    await settle();
    expect(grouping.calls).toBe(0);
    expect(updates).toEqual(mounted);
  });

  it("stops before the model reads when aborted while the list body is being read", async () => {
    let finishBody;
    serve({
      "/api/providers": () => ({ ok: true, status: 200, json: () => new Promise((resolve) => { finishBody = resolve; }) })
    });
    await render();

    await unmount();
    finishBody({ connections: [alpha] });
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(updates).toEqual(mounted);
  });

  it("publishes only the live effect under StrictMode", async () => {
    serve({
      "/api/providers": () => json({ connections: [alpha] }),
      [modelsUrl(alpha)]: () => json({ models: [{ id: "m1" }] })
    });
    await render(h(StrictMode, null, h(Harness)));

    const lists = fetch.mock.calls.filter(([url]) => url === "/api/providers");
    expect(lists.map(([, init]) => init.signal.aborted)).toEqual([true, false]);
    expect(updates.filter(([name]) => name === "groups")).toHaveLength(1);
    expect(modelIds()).toEqual(["openai-compatible-alpha/m1"]);
    expect(state.loading).toBe(false);
  });
});
