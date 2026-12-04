// @vitest-environment happy-dom
/** V5 combo model picker: its JSON reads, driven through the mounted modal over a mocked fetch and the real api client and settings store. */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The capability hook reads some of the same URLs; it is a separate module, so keep it out of the transport log.
vi.mock("@/shared/hooks/useModelCaps", () => ({ useModelCaps: () => ({ getCaps: () => ({}) }) }));

import ReviewModelSelectModal from "../../src/shared/ui/v5/combos/ReviewModelSelectModal.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const NODE = "openai-compatible-chat-test";
const PROVIDERS = [
  { id: "acct", provider: "openai", isActive: true },
  { id: "node-conn", provider: NODE, isActive: true },
];
const COMBOS = "/api/combos";
const NODES = "/api/provider-nodes";
const CUSTOM = "/api/models/custom";
const LIVE = "/api/providers/node-conn/models";
const DISABLED = "/api/models/disabled";
const SYNC = "/api/models/auto-sync";
const SETTINGS = "/api/settings";
const CATALOG = "/api/v1/models";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const defaults = () => ({
  [COMBOS]: () => json({ combos: [{ name: "saved-route" }] }),
  [NODES]: () => json({ nodes: [{ id: NODE, name: "Lab Node", prefix: "lab" }] }),
  [CUSTOM]: () => json({ models: [{ providerAlias: NODE, id: "hand-added", name: "Hand Added" }] }),
  [LIVE]: () => json({ models: [{ id: "live-one", name: "Live One" }] }),
  [DISABLED]: () => json({ disabled: { openai: ["gpt-4o"] } }),
  [SYNC]: () => json({ providers: {} }),
  [SETTINGS]: () => json({ hidePaidModels: false }),
});

let host, root, routes, transport, errors, logs;

beforeEach(() => {
  routes = defaults();
  transport = vi.fn(async (url, options) => {
    if (!routes[url]) throw new Error(`unexpected ${url}`);
    return routes[url](options);
  });
  vi.stubGlobal("fetch", transport);
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
  logs = vi.spyOn(console, "log").mockImplementation(() => {});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
async function render(isOpen = true) {
  await act(async () => root.render(React.createElement(ReviewModelSelectModal, {
    isOpen, onClose() {}, onSelect() {}, activeProviders: PROVIDERS,
  })));
  await flush();
}
async function reopen() { await render(false); await render(true); }

const values = () => [...document.querySelectorAll(".v5-model-picker-row")].map((row) => row.getAttribute("title"));
const section = (name) => document.querySelector(`section[aria-label="${name}"]`);
// The "no models yet" row of a compatible node; its title is a hint, so find it by accessible name.
const placeholder = () => document.querySelector(`.v5-model-picker-row[aria-label="${NODE}/model-id"]`);
const status = () => document.querySelector(".v5-model-picker-results")?.textContent;
const callsTo = (url) => transport.mock.calls.filter(([called]) => called === url);
const logged = () => errors.mock.calls.filter(([label]) => String(label).startsWith("Error fetching"))
  .map(([label, error]) => [label, error?.message, error?.name]);
const unread = (status) => {
  const response = new Response("{", { status });
  const read = vi.spyOn(response, "json");
  return { response, read };
};

describe("V5 model picker JSON reads", () => {
  it("sends bare reads and renders every successful payload", async () => {
    await render();
    for (const url of [COMBOS, NODES, CUSTOM, LIVE, DISABLED]) expect(callsTo(url)).toStrictEqual([[url]]);
    expect(callsTo(SYNC)).toStrictEqual([[SYNC, { cache: "no-store" }]]);
    expect(callsTo(CATALOG)).toHaveLength(0);
    expect(section("Combos").textContent).toContain("saved-route");
    expect(section("Lab Node")).toBeTruthy();
    expect(values()).toEqual(expect.arrayContaining(["lab/hand-added", "lab/live-one"]));
    expect(values()).not.toContain("openai/gpt-4o");
    expect(status()).not.toContain("Loading provider details");
    expect(logged()).toEqual([]);
  });

  it("decides on HTTP status without reading error bodies, then retries on reopen", async () => {
    const failures = Object.fromEntries([COMBOS, NODES, CUSTOM, LIVE, DISABLED].map((url, i) => [url, unread(500 + i)]));
    for (const [url, { response }] of Object.entries(failures)) routes[url] = () => response;
    await render();
    for (const { read } of Object.values(failures)) expect(read).not.toHaveBeenCalled();
    expect(logged()).toEqual(expect.arrayContaining([
      ["Error fetching combos:", "Failed to fetch combos: 500", "Error"],
      ["Error fetching provider nodes:", "Failed to fetch provider nodes: 501", "Error"],
      ["Error fetching custom models:", "Failed to fetch custom models: 502", "Error"],
      ["Error fetching disabled models:", "Failed to fetch disabled models: 504", "Error"],
    ]));
    expect(logged()).toHaveLength(4);
    expect(logs).toHaveBeenCalledWith(`Failed to fetch models for ${NODE}:`, 503);
    expect(document.body.textContent).toContain("Some provider details could not load.");
    expect(status()).not.toContain("Loading provider details");
    expect(section("Combos")).toBeNull();
    expect(values()).toContain("openai/gpt-4o");
    expect(placeholder()).toBeTruthy();

    routes = defaults();
    await reopen();
    expect(document.body.textContent).not.toContain("Some provider details could not load.");
    expect(section("Combos").textContent).toContain("saved-route");
    expect(values()).toContain("lab/live-one");
  });

  it.each([
    ["malformed", () => new Response("{"), "SyntaxError"],
    ["null", () => json(null), "TypeError"],
    ["empty 204", () => new Response(null, { status: 204 }), "SyntaxError"],
    ["empty 205", () => new Response(null, { status: 205 }), "SyntaxError"],
    ["network", () => Promise.reject(new TypeError("offline")), "TypeError"],
  ])("never treats a %s response as an empty success", async (_kind, reply, name) => {
    for (const url of [COMBOS, NODES, CUSTOM, LIVE, DISABLED]) routes[url] = reply;
    await render();
    expect(logged().map(([label, , type]) => [label, type]).sort()).toEqual([
      ["Error fetching combos:", name],
      ["Error fetching custom models:", name],
      ["Error fetching disabled models:", name],
      [`Error fetching models for ${NODE}:`, name],
      ["Error fetching provider nodes:", name],
    ].sort());
    expect(document.body.textContent).toContain("Some provider details could not load.");
    expect(status()).not.toContain("Loading provider details");
    expect(placeholder()).toBeTruthy();
  });

  it("keeps synced lists on network or parse failure and clears them on HTTP failure", async () => {
    const synced = () => json({ providers: { openai: { models: [{ id: "synced-only", name: "Synced Only" }] } } });
    routes[SYNC] = synced;
    await render();
    expect(values()).toContain("openai/synced-only");

    for (const reply of [() => new Response("{"), () => new Response(null, { status: 204 }), () => Promise.reject(new TypeError("offline"))]) {
      routes[SYNC] = reply;
      await reopen();
      expect(values()).toContain("openai/synced-only");
    }

    const { response, read } = unread(500);
    routes[SYNC] = () => response;
    await reopen();
    expect(read).not.toHaveBeenCalled();
    expect(values()).not.toContain("openai/synced-only");
  });
});

describe("V5 model picker hide-paid catalog", () => {
  beforeEach(() => { routes[SETTINGS] = () => json({ hidePaidModels: true }); });

  it("shows only the ids a valid catalog returns", async () => {
    routes[CATALOG] = () => json({ data: [{ id: "lab/live-one" }, { id: "saved-route" }] });
    await render();
    expect(callsTo(CATALOG)).toStrictEqual([[CATALOG, { signal: expect.any(AbortSignal) }]]);
    expect(values().sort()).toEqual(["lab/live-one", "saved-route"]);
  });

  it.each([
    ["HTTP failure", () => unread(503).response, "models 503"],
    ["malformed body", () => new Response("{"), null],
    ["empty body", () => new Response(null, { status: 204 }), null],
    ["null body", () => json(null), undefined],
  ])("stays fail-closed after a %s", async (_kind, reply, message) => {
    routes[CATALOG] = reply;
    await render();
    expect(values()).toEqual([]);
    const reports = errors.mock.calls.filter(([label]) => label === "Error fetching visible model ids:");
    // A valid JSON null is a silent non-array payload, not a transport error.
    expect(reports).toHaveLength(message === undefined ? 0 : 1);
    if (message) expect(reports[0][1].message).toBe(message);
    else if (message === null) expect(reports[0][1].name).toBe("SyntaxError");
  });

  it("aborts a pending catalog read on close without reporting or applying it", async () => {
    let release, signal;
    routes[CATALOG] = (options) => {
      signal = options.signal;
      return new Promise((resolve) => { release = resolve; });
    };
    await render();
    expect(signal.aborted).toBe(false);
    await render(false);
    expect(signal.aborted).toBe(true);
    const late = json({ data: [{ id: "lab/live-one" }] });
    const read = vi.spyOn(late, "json");
    await act(async () => release(late));
    await flush();
    expect(read).not.toHaveBeenCalled();
    expect(logged()).toEqual([]);
  });
});
