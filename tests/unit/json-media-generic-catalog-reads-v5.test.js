// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { within } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/shared/utils/api";
import { GenericExampleCard } from "@/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/GenericExampleCard.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Synthetic provider with no static models: every listed model comes from a read.
const PROVIDER = "synth a&b";
const TUNNEL = "/api/tunnel/status";
const CLIENT = "/api/providers/client";
const SYNC = "/api/models/auto-sync?provider=synth%20a%26b";
const CUSTOM = "/api/models/custom";
const TUNNEL_URL = "https://tunnel.example.test";

const STATUS_BLIND = { defaultHeaders: false, strictJson: true, parseEmptyJson: true };
const OK_ONLY = { cache: "no-store", defaultHeaders: false, strictSuccessJson: true, parseEmptyJson: true, skipErrorBody: true };

/** The part of a Response the shared client may consume; `text` is parsed like a real body. */
const reply = (status, text) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "Synthetic",
  json: vi.fn(() => Promise.resolve().then(() => JSON.parse(text))),
});
const json = (status, body) => reply(status, JSON.stringify(body));

const custom = (id, extra = { kind: "image" }) => ({ id, name: id, providerAlias: PROVIDER, ...extra });
const synced = (...models) => ({ providers: { [PROVIDER]: { eligible: true, models } } });
const connections = { connections: [
  { id: "conn-live", provider: PROVIDER, name: "Live Account" },
  { id: "conn-off", provider: PROVIDER, name: "Disabled Account", isActive: false },
  { id: "conn-other", provider: "elsewhere", name: "Foreign Account" },
] };

/** Bodies that carry nothing usable for any of the four reads. */
const UNUSABLE = [
  ["malformed success body", 200, "<html>"],
  ["malformed rejection body", 502, "<html>"],
  ["JSON null success body", 200, "null"],
  ["JSON null rejection body", 500, "null"],
  ["empty 204 reply", 204, ""],
  ["empty 205 reply", 205, ""],
];

let host;
let root;
let routes;
let fetchMock;
let get;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  routes = {
    [TUNNEL]: () => json(200, {}),
    [CLIENT]: () => json(200, { connections: [] }),
    [SYNC]: () => json(200, {}),
    [CUSTOM]: () => json(200, { models: [] }),
  };
  fetchMock = vi.fn(async (url) => {
    if (!routes[url]) throw new Error(`Unexpected request: ${url}`);
    return routes[url]();
  });
  vi.stubGlobal("fetch", fetchMock);
  // Pass-through spy: the real shared client still runs.
  get = vi.spyOn(api, "get");
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const render = (props = {}) => act(async () => root.render(React.createElement(GenericExampleCard, { providerId: PROVIDER, kind: "image", ...props })));
const view = () => within(host);
const example = () => view().getByRole("region", { name: "Request example" }).textContent;
const tunnelButton = () => view().queryByRole("button", { name: /Local/ });
const connectionSelect = () => view().queryByRole("combobox", { name: "Connection" });
const modelSelect = () => view().queryByRole("combobox", { name: "Model" });
const callsTo = (url) => fetchMock.mock.calls.filter(([requested]) => requested === url);
const dispatch = (type) => act(async () => window.dispatchEvent(new Event(type)));
const options = async (name) => {
  await act(async () => view().getByRole("combobox", { name }).click());
  // The selected option carries a "check" icon ligature after its label.
  return within(document.body).getAllByRole("option").map((node) => node.textContent.replace(/check$/, ""));
};
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

describe("generic example card catalog reads", () => {
  it("sends the four reads through the shared client with the original wire requests", async () => {
    await render();
    expect(get.mock.calls).toEqual([
      [TUNNEL, STATUS_BLIND],
      [CLIENT, STATUS_BLIND],
      [SYNC, OK_ONLY],
      [CUSTOM, { cache: "no-store", ...STATUS_BLIND }],
    ]);
    expect(fetchMock.mock.calls).toEqual([
      [TUNNEL],
      [CLIENT],
      [SYNC, { cache: "no-store" }],
      [CUSTOM, { cache: "no-store" }],
    ]);
  });

  it.each([200, 401, 500])("consumes tunnel, connection and custom model bodies from a %s reply", async (status) => {
    routes[TUNNEL] = () => json(status, { publicUrl: TUNNEL_URL });
    routes[CLIENT] = () => json(status, connections);
    routes[CUSTOM] = () => json(status, { models: [
      custom("by-kind"),
      custom("by-type", { type: "image" }),
      custom("wrong-kind", { kind: "stt" }),
      { id: "wrong-provider", providerAlias: "elsewhere", kind: "image" },
    ] });
    await render();
    await act(async () => tunnelButton().click());
    expect(view().getByRole("textbox", { name: "Endpoint" }).value).toContain(TUNNEL_URL);
    expect(example()).toContain(`${PROVIDER}/by-kind`);
    expect(await options("Model")).toEqual(["by-kind", "by-type"]);
    await act(async () => view().getByRole("combobox", { name: "Model" }).click());
    expect(await options("Connection")).toEqual(["Auto (by priority)", "Live Account"]);
  });

  it("lists only string image rows from an OK auto-sync reply", async () => {
    routes[SYNC] = () => json(200, synced({ id: "synced-image", kind: "image" }, { id: "synced-audio", kind: "stt" }, { id: 7, kind: "image" }));
    await render();
    expect(await options("Model")).toEqual(["synced-image"]);
  });

  it.each([401, 500])("never reads the body of a %s auto-sync reply", async (status) => {
    const rejected = json(status, synced({ id: "rejected-image", kind: "image" }));
    routes[SYNC] = () => rejected;
    await render();
    expect(rejected.json).not.toHaveBeenCalled();
    expect(modelSelect()).toBeNull();
  });

  it.each(UNUSABLE)("keeps the defaults when every read gets a %s", async (_name, status, text) => {
    const replies = {};
    for (const url of [TUNNEL, CLIENT, SYNC, CUSTOM]) {
      replies[url] = reply(status, text);
      routes[url] = () => replies[url];
    }
    await render();
    for (const url of [TUNNEL, CLIENT, CUSTOM]) expect(replies[url].json).toHaveBeenCalledTimes(1);
    expect(replies[SYNC].json).toHaveBeenCalledTimes(status < 300 ? 1 : 0);
    expect(tunnelButton()).toBeNull();
    expect(connectionSelect()).toBeNull();
    expect(modelSelect()).toBeNull();
    expect(view().getByRole("textbox", { name: "Model" }).value).toBe("");
  });

  it("keeps the defaults when every read fails in transport", async () => {
    for (const url of [TUNNEL, CLIENT, SYNC, CUSTOM]) routes[url] = () => { throw new TypeError("Failed to fetch"); };
    await render();
    expect(tunnelButton()).toBeNull();
    expect(connectionSelect()).toBeNull();
    expect(modelSelect()).toBeNull();
  });

  it.each([
    ...UNUSABLE,
    ["rejection without models", 401, JSON.stringify({ error: "Unauthorized" })],
  ])("clears the custom catalog when a refresh gets a %s", async (_name, status, text) => {
    routes[CUSTOM] = () => json(200, { models: [custom("kept-until-refresh")] });
    await render();
    expect(example()).toContain("kept-until-refresh");
    routes[CUSTOM] = () => reply(status, text);
    await dispatch("customModelChanged");
    expect(modelSelect()).toBeNull();
    expect(example()).not.toContain("kept-until-refresh");
  });

  it("reloads on focus and customModelChanged and ignores superseded replies", async () => {
    const pending = [];
    routes[CUSTOM] = () => {
      const next = deferred();
      pending.push(next);
      return next.promise;
    };
    await render();
    await dispatch("focus");
    await dispatch("customModelChanged");
    expect(callsTo(CUSTOM)).toEqual(Array(3).fill([CUSTOM, { cache: "no-store" }]));
    await act(async () => pending[2].resolve(json(500, { models: [custom("newest")] })));
    await act(async () => pending[0].resolve(json(200, { models: [custom("stale")] })));
    await act(async () => pending[1].resolve(reply(200, "<html>")));
    expect(await options("Model")).toEqual(["newest"]);
  });

  it("drops listeners and late replies from the previous provider and after unmount", async () => {
    const lateSync = deferred();
    const lateCustom = deferred();
    routes[SYNC] = () => lateSync.promise;
    routes[CUSTOM] = () => lateCustom.promise;
    await render();

    routes["/api/models/auto-sync?provider=second"] = () => json(200, {});
    routes[CUSTOM] = () => json(200, { models: [{ id: "second-model", providerAlias: "second", kind: "image" }] });
    await render({ providerId: "second" });
    await act(async () => {
      lateSync.resolve(json(200, synced({ id: "late-synced", kind: "image" })));
      lateCustom.resolve(json(500, { models: [custom("late-custom")] }));
    });
    expect(await options("Model")).toEqual(["second-model"]);

    const before = callsTo(CUSTOM).length;
    await dispatch("focus");
    expect(callsTo(CUSTOM)).toHaveLength(before + 1);

    await act(async () => root.unmount());
    root = null;
    await dispatch("focus");
    await dispatch("customModelChanged");
    expect(callsTo(CUSTOM)).toHaveLength(before + 1);
  });
});

it("keeps a manual vendor ID when the image catalog arrives late", async () => {
  const pending = deferred();
  routes[SYNC] = () => pending.promise;
  await render();
  const model = view().getByRole("textbox", { name: "Model" });
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(model, "vendor/manual");
    model.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => pending.resolve(json(200, synced({ id: "other", kind: "image" }))));
  expect(example()).toContain(PROVIDER + "/vendor/manual");
  expect(example()).toContain("Bearer YOUR_KEY");
  expect(fetchMock).toHaveBeenCalledTimes(4);
});
