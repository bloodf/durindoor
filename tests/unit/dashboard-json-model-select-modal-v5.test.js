// @vitest-environment happy-dom
/** Mounted production ModelSelectModal with the real shared JSON client and settings store; fetch is an inert mock. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import ModelSelectModal from "@/shared/components/ModelSelectModal.js";

// Both hooks own their own reads; stubbing them leaves only the modal's requests on the wire.
vi.mock("@/shared/hooks/useModelCaps", () => ({ useModelCaps: () => ({ getCaps: () => ({}) }) }));
vi.mock("@/shared/hooks/useOrcaRouterCatalog", () => ({ useOrcaRouterCatalog: () => ({ models: [], degraded: false }) }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const COMPAT = "openai-compatible-chat-fx";
const KEY = "sk-fixture-secret-key";
const LEAK = "server-body-secret";
const AUTO_SYNC = "/api/models/auto-sync";
const COMBOS = "/api/combos";
const NODES = "/api/provider-nodes";
const CUSTOM = "/api/models/custom";
const DISABLED = "/api/models/disabled";
const COMPAT_MODELS = "/api/providers/compat-1/models";
const CLAUDE_MODELS = "/api/providers/claude-1/models";
const PLAN_MODELS = "/api/providers/plan%201/models";

const anthropic = { id: "anthropic-1", provider: "anthropic" };
const compat = { id: "compat-1", provider: COMPAT, providerSpecificData: { prefix: "fx" } };
const claude = { id: "claude-1", provider: "claude" };
const plan = { id: "plan 1", provider: "chatgpt-plan", name: "Plan account" };

const reply = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: vi.fn(async () => body) });
// A real Response rejects json() on an empty body, so empty 204/205 replies are modelled this way too.
const unreadable = (status = 200) => ({ ok: status >= 200 && status < 300, status, json: vi.fn(async () => { throw new SyntaxError("bad JSON"); }) });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};

let root, host, fetchMock, routes, props, logs;

const render = (next = {}) => {
  props = { ...props, ...next };
  return act(async () => root.render(React.createElement(ModelSelectModal, props)));
};
const reopen = async () => {
  await render({ isOpen: false });
  await render({ isOpen: true });
};
const text = () => document.body.textContent;
const calls = (url) => fetchMock.mock.calls.filter(([called]) => called === url);
// Other providers list the same model names, so provider-specific assertions stay inside one section.
const section = (name) => document.querySelector(`section[aria-label="${name}"]`)?.textContent ?? "";
const logged = (level, label) => logs[level].mock.calls.filter(([first]) => first === label);
const button = (label) => [...document.body.querySelectorAll("button")].find((node) => node.textContent.trim() === label);
const change = (selector, value, type) => act(async () => {
  const node = document.querySelector(selector);
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), "value").set.call(node, value);
  node.dispatchEvent(new window.Event(type, { bubbles: true }));
});

beforeEach(() => {
  document.documentElement.dataset.ui = "v5";
  routes = {
    "/api/settings": () => reply({}),
    [COMBOS]: () => reply({ combos: [{ id: "one", name: "fixture-combo" }] }),
    [NODES]: () => reply({ nodes: [{ id: COMPAT, name: "Fixture Node", prefix: "fx" }] }),
    [CUSTOM]: () => reply({ models: [{ id: "house-model", name: "House Model", providerAlias: "anthropic" }] }),
    [DISABLED]: () => reply({ disabled: { anthropic: ["claude-opus-5-5"] } }),
    [AUTO_SYNC]: () => reply({ providers: {} }),
    [COMPAT_MODELS]: () => reply({ models: [{ id: "remote-compat", name: "Remote Compat" }] }),
    [CLAUDE_MODELS]: () => reply({ models: [{ id: "account-claude", name: "Account Claude" }] }),
  };
  fetchMock = vi.fn(async (url, init) => {
    if (!routes[url]) throw new Error(`Unexpected fetch: ${url}`);
    return routes[url](init);
  });
  vi.stubGlobal("fetch", fetchMock);
  logs = Object.fromEntries(["log", "warn", "error"].map((level) => [level, vi.spyOn(console, level).mockImplementation(() => {})]));
  props = { isOpen: true, onClose: vi.fn(), onSelect: vi.fn(), activeProviders: [anthropic, compat, claude] };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  // Neither the typed key nor a server error body reaches the console on any path.
  const output = Object.values(logs).flatMap((spy) => spy.mock.calls.flat().map((arg) => `${arg} ${arg?.stack} ${JSON.stringify(arg)}`)).join("\n");
  expect(output).not.toContain(KEY);
  expect(output).not.toContain(LEAK);
  document.body.innerHTML = "";
  delete document.documentElement.dataset.ui;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("catalog reads", () => {
  it("sends bare same-origin reads and renders what they return", async () => {
    await render();
    for (const url of [COMBOS, NODES, CUSTOM, DISABLED, COMPAT_MODELS, CLAUDE_MODELS]) expect(calls(url)).toEqual([[url]]);
    expect(calls(AUTO_SYNC)).toEqual([[AUTO_SYNC, { cache: "no-store" }]]);
    for (const shown of ["fixture-combo", "Fixture Node", "House Model", "Remote Compat", "Account Claude", "Claude Sonnet 5.5"]) expect(text()).toContain(shown);
    expect(section("Anthropic")).not.toContain("Claude Opus 5.5");
    expect(logs.error).not.toHaveBeenCalled();
  });

  const reads = [
    [COMBOS, "Error fetching combos:", "Failed to fetch combos: 500", "fixture-combo"],
    [NODES, "Error fetching provider nodes:", "Failed to fetch provider nodes: 500", "Fixture Node"],
    [CUSTOM, "Error fetching custom models:", "Failed to fetch custom models: 500", "House Model"],
    [DISABLED, "Error fetching disabled models:", "Failed to fetch disabled models: 500", null],
  ];

  it.each(reads)("labels an HTTP failure of %s without reading its body", async (url, label, message, hidden) => {
    const failure = reply({ error: LEAK }, 500);
    routes[url] = () => failure;
    await render();
    expect(failure.json).not.toHaveBeenCalled();
    expect(logged("error", label).map(([, error]) => error.message)).toEqual([message]);
    if (hidden) expect(text()).not.toContain(hidden);
    else expect(section("Anthropic")).toContain("Claude Opus 5.5");
  });

  it.each(reads)("rejects unusable success bodies of %s instead of reading them as empty", async (url, label) => {
    const bad = [unreadable(), unreadable(204), unreadable(205), reply(null)];
    routes[url] = () => bad[calls(url).length - 1];
    await render();
    for (let attempt = 1; attempt < bad.length; attempt++) await reopen();
    for (const response of bad) expect(response.json).toHaveBeenCalledTimes(1);
    expect(logged("error", label).map(([, error]) => error.name)).toEqual(["SyntaxError", "SyntaxError", "SyntaxError", "TypeError"]);
  });

  it("keeps the network error of a failed read", async () => {
    const offline = new TypeError("offline");
    routes[COMBOS] = () => Promise.reject(offline);
    await render();
    expect(logged("error", "Error fetching combos:")).toEqual([["Error fetching combos:", offline]]);
  });

  it("shows loading, then the provider-node failure, and recovers on reopen", async () => {
    const first = deferred();
    routes[NODES] = () => first.promise;
    await render();
    expect(text()).toContain("Loading models");
    await act(async () => first.resolve(reply({ error: LEAK }, 503)));
    expect(document.querySelector('[role="alert"]').textContent).toBe("Provider details could not load. Reopen to retry.");
    expect(text()).not.toContain("Loading models");
    routes[NODES] = () => reply({ nodes: [{ id: COMPAT, name: "Recovered Node", prefix: "fx" }] });
    await reopen();
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(text()).toContain("Recovered Node");
  });
});

describe("per-connection model reads", () => {
  const sources = [
    [COMPAT_MODELS, COMPAT, "models", "Remote Compat"],
    [CLAUDE_MODELS, "claude", "live models", "Account Claude"],
  ];

  it.each(sources)("logs only the status of an HTTP failure from %s", async (url, providerId, noun, hidden) => {
    const failure = reply({ error: LEAK }, 502);
    routes[url] = () => failure;
    await render();
    expect(failure.json).not.toHaveBeenCalled();
    expect(logged("log", `Failed to fetch ${noun} for ${providerId}:`)).toEqual([[`Failed to fetch ${noun} for ${providerId}:`, 502]]);
    expect(logs.error).not.toHaveBeenCalled();
    expect(text()).not.toContain(hidden);
  });

  it.each(sources)("reports unreadable and JSON null replies from %s as errors", async (url, providerId, noun, hidden) => {
    const bad = [unreadable(), unreadable(204), reply(null)];
    routes[url] = () => bad[calls(url).length - 1];
    await render();
    for (let attempt = 1; attempt < bad.length; attempt++) await render({ activeProviders: [...props.activeProviders] });
    expect(logged("error", `Error fetching ${noun} for ${providerId}:`).map(([, error]) => error.name)).toEqual(["SyntaxError", "SyntaxError", "TypeError"]);
    expect(text()).not.toContain(hidden);
  });
});

describe("auto-synced lists", () => {
  const synced = () => reply({ providers: { anthropic: { models: [{ id: "synced-only", name: "Synced Only" }] } } });

  it.each([
    ["malformed", () => unreadable()],
    ["empty 204", () => unreadable(204)],
    ["network failure", () => Promise.reject(new TypeError("offline"))],
  ])("keeps the previous list after a %s", async (_name, bad) => {
    routes[AUTO_SYNC] = synced;
    await render();
    expect(text()).toContain("Synced Only");
    routes[AUTO_SYNC] = bad;
    await reopen();
    expect(text()).toContain("Synced Only");
  });

  it.each([
    ["HTTP failure", () => reply({ providers: { anthropic: { models: [{ id: "from-error", name: "From Error" }] } } }, 500)],
    ["JSON null", () => reply(null)],
  ])("falls back to the registry after a %s", async (_name, bad) => {
    routes[AUTO_SYNC] = synced;
    await render();
    const response = bad();
    routes[AUTO_SYNC] = () => response;
    await reopen();
    expect(response.json).toHaveBeenCalledTimes(response.ok ? 1 : 0);
    expect(text()).not.toContain("Synced Only");
    expect(text()).not.toContain("From Error");
    expect(section("Anthropic")).toContain("Claude Sonnet 5.5");
  });
});

describe("hide-paid visible catalog", () => {
  const CATALOG = "/api/v1/models";
  const LABEL = "Error fetching visible model ids:";
  beforeEach(() => {
    routes["/api/settings"] = () => reply({ hidePaidModels: true });
  });

  it("shows only catalogued ids, read with just an abort signal", async () => {
    routes[CATALOG] = () => reply({ data: [{ id: "anthropic/claude-sonnet-5-5" }] });
    await render();
    expect(calls(CATALOG)).toEqual([[CATALOG, { signal: expect.any(AbortSignal) }]]);
    expect(text()).toContain("Claude Sonnet 5.5");
    expect(text()).not.toContain("House Model");
    expect(text()).not.toContain("fixture-combo");
  });

  it.each([
    ["malformed", () => unreadable(), "bad JSON"],
    ["empty 204", () => unreadable(204), "bad JSON"],
    ["empty 205", () => unreadable(205), "bad JSON"],
    ["HTTP error", () => reply({ error: LEAK, data: [{ id: "anthropic/claude-sonnet-5-5" }] }, 503), "models 503"],
    ["JSON null", () => reply(null), null],
  ])("stays closed on a %s catalog and recovers on reopen", async (_name, bad, message) => {
    const response = bad();
    routes[CATALOG] = () => response;
    await render();
    expect(response.json).toHaveBeenCalledTimes(response.ok ? 1 : 0);
    expect(text()).not.toContain("Claude Sonnet 5.5");
    expect(text()).not.toContain("fixture-combo");
    expect(logged("error", LABEL).map(([, error]) => error.message)).toEqual(message ? [message] : []);
    routes[CATALOG] = () => reply({ data: [{ id: "anthropic/claude-sonnet-5-5" }] });
    await reopen();
    expect(text()).toContain("Claude Sonnet 5.5");
  });

  it.each([
    ["rejects", (pending) => pending.reject(new DOMException("aborted", "AbortError"))],
    ["resolves late", (pending, late) => pending.resolve(late)],
  ])("cancels on close and stays quiet when the aborted read %s", async (_name, settle) => {
    const pending = deferred();
    const late = reply({ data: [{ id: "anthropic/claude-sonnet-5-5" }] });
    routes[CATALOG] = () => pending.promise;
    await render();
    const [[, { signal }]] = calls(CATALOG);
    expect(signal.aborted).toBe(false);
    await render({ isOpen: false });
    expect(signal.aborted).toBe(true);
    await act(async () => settle(pending, late));
    expect(late.json).not.toHaveBeenCalled();
    expect(logged("error", LABEL)).toEqual([]);
  });
});

describe("plan models with a typed key", () => {
  const FAILED = "Could not load models. Check the key and connection scope.";
  const planReply = () => reply({ models: [{ id: "plan-only", name: "Plan Only" }] });
  const keyInput = () => document.querySelector("#plan-key");
  const submit = async () => {
    await change("#plan-connection", plan.id, "change");
    await change("#plan-key", KEY, "input");
    await act(async () => { button("Load plan models").click(); });
  };
  beforeEach(() => {
    props.activeProviders = [plan];
  });

  it("sends the key only as the authorization header and clears it after loading", async () => {
    const pending = deferred();
    routes[PLAN_MODELS] = () => pending.promise;
    await render();
    expect(calls(PLAN_MODELS)).toEqual([]);
    await submit();
    expect(calls(PLAN_MODELS)).toEqual([[PLAN_MODELS, { headers: { Authorization: `Bearer ${KEY}` }, cache: "no-store" }]]);
    expect(text()).toContain("Loading models…");
    await act(async () => pending.resolve(planReply()));
    expect(text()).toContain("Models loaded for the selected connection.");
    expect(text()).toContain("Plan Only");
    expect(keyInput().value).toBe("");
  });

  it.each([
    ["HTTP error", () => reply({ error: LEAK, models: [{ id: "from-error", name: "From Error" }] }, 401)],
    ["malformed", () => unreadable()],
    ["empty 204", () => unreadable(204)],
    ["empty 205", () => unreadable(205)],
    ["JSON null", () => reply(null)],
    ["network failure", () => Promise.reject(new TypeError("offline"))],
  ])("drops loaded models, reports a %s without its body, and allows a retry", async (_name, bad) => {
    routes[PLAN_MODELS] = planReply;
    await render();
    await submit();
    routes[PLAN_MODELS] = bad;
    await submit();
    expect(text()).toContain(FAILED);
    expect(text()).not.toContain("Plan Only");
    expect(text()).not.toContain("From Error");
    expect(text()).not.toContain(LEAK);
    expect(keyInput().value).toBe("");
    routes[PLAN_MODELS] = planReply;
    await submit();
    expect(text()).toContain("Plan Only");
  });

  it.each([
    ["success", planReply],
    ["failure", () => reply({ error: LEAK }, 500)],
  ])("ignores a stale %s after the connection changes", async (_name, late) => {
    const pending = deferred();
    routes[PLAN_MODELS] = () => pending.promise;
    await render();
    await submit();
    await change("#plan-connection", "", "change");
    await act(async () => pending.resolve(late()));
    expect(text()).not.toContain("Plan Only");
    expect(text()).not.toContain("Models loaded for the selected connection.");
    expect(text()).not.toContain(FAILED);
  });
});

describe("picker session and selection", () => {
  const search = (value) => change('[aria-label="Search models"]', value, "input");
  const filter = (value) => change('[aria-label="Filter provider"]', value, "change");

  it("matches provider names, published IDs and trimmed combo names without losing the controlled selection", async () => {
    const onDeselect = vi.fn();
    await render({ closeOnSelect: false, onDeselect, addedModelValues: ["fixture-combo"], selectedModel: "fx/remote-compat" });
    await search("  FIXTURE NODE ");
    expect(section("Fixture Node")).toContain("Remote Compat");
    await search("fx/remote-compat");
    const row = document.querySelector('[aria-label="Remote Compat (fx/remote-compat)"]');
    expect(row.getAttribute("aria-pressed")).toBe("false");
    await act(async () => row.click());
    expect(props.onSelect).toHaveBeenCalledWith(expect.objectContaining({ value: "fx/remote-compat", id: "remote-compat" }));
    await search(" fixture-combo ");
    expect(button("fixture-combo").getAttribute("aria-pressed")).toBe("true");
    await act(async () => button("fixture-combo").click());
    expect(onDeselect).toHaveBeenCalledWith({ id: "fixture-combo", name: "fixture-combo", value: "fixture-combo" });
    expect(props.onClose).not.toHaveBeenCalled();
    await filter("combos");
    await reopen();
    expect(document.querySelector('[aria-label="Search models"]').value).toBe("");
    expect(document.querySelector('[aria-label="Filter provider"]').value).toBe("all");
    expect(section("Fixture Node")).toContain("Remote Compat");
  });

  it("ignores late node and combo reads from a dismissed session", async () => {
    const nodes = deferred(), combos = deferred();
    const defaults = { ...routes };
    routes[NODES] = () => nodes.promise;
    routes[COMBOS] = () => combos.promise;
    await render();
    routes = defaults;
    await reopen();
    await act(async () => {
      nodes.resolve(reply({ nodes: [] }));
      combos.resolve(reply({ combos: [] }));
    });
    expect(section("Fixture Node")).toContain("Remote Compat");
    expect(section("Combos")).toContain("fixture-combo");
  });

  it("deduplicates active reads, skips inactive accounts and drops old results immediately on account changes", async () => {
    const activeProviders = [{ ...compat, id: "off", isActive: false }, compat, compat, claude, { ...claude, id: "gone", isActive: false }];
    await render({ activeProviders });
    await render({ activeProviders: [...activeProviders], selectedModel: "fx/remote-compat" });
    expect(calls(COMPAT_MODELS)).toHaveLength(1);
    expect(calls(CLAUDE_MODELS)).toHaveLength(1);
    expect(calls("/api/providers/off/models")).toHaveLength(0);
    expect(calls("/api/providers/gone/models")).toHaveLength(0);
    expect(document.querySelector('[aria-label="Remote Compat (fx/remote-compat)"]').getAttribute("aria-pressed")).toBe("true");
    const pending = deferred();
    routes["/api/providers/new/models"] = () => pending.promise;
    await render({ activeProviders: [{ ...compat, id: "new" }] });
    expect(text()).not.toContain("Remote Compat");
    await act(async () => pending.resolve(reply({ models: [{ id: "new-model", name: "New Model" }] })));
    expect(section("Fixture Node")).toContain("New Model");
  });

  it("keeps a manually loaded plan when automatic discovery finishes later", async () => {
    const pending = deferred();
    routes[COMPAT_MODELS] = () => pending.promise;
    routes[PLAN_MODELS] = () => reply({ models: [{ id: "private-plan", name: "Private Plan" }] });
    await render({ activeProviders: [plan, compat] });
    await change("#plan-connection", plan.id, "change");
    await change("#plan-key", KEY, "input");
    await act(async () => button("Load plan models").click());
    await act(async () => pending.resolve(reply({ models: [] })));
    expect(text()).toContain("Private Plan");
  });
});
