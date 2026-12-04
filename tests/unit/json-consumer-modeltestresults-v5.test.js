// @vitest-environment happy-dom
// Behavioural regression for the model test result JSON transport.
//
// The module under test is src/shared/utils/modelTestResults.js. Its two same-origin
// JSON calls (the persisted-status read and the fire-and-forget upsert) run through the
// shared api helper, so this suite pins the request shapes and the failure semantics the
// dashboard depends on: a best-effort read that never throws, a status branch that never
// reads an error body, and a persistence call that stays silent.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ModelsCard from "@/app/(dashboard)/dashboard/providers/components/ModelsCard.js";
import { loadModelTestResults, persistModelTestResults } from "@/shared/utils/modelTestResults.js";

vi.mock("@/shared/constants/models", async (load) => ({ ...await load(), getModelsByProviderId: () => [], getModelKind: (model) => model.type }));
vi.mock("@/shared/constants/providers", async (load) => ({ ...await load(), getProviderAlias: (provider) => provider, getProviderModelsFetcher: () => null }));

const RESULTS = "/api/models/test-results";
const ALIAS = "/api/models/alias";
const PROVIDERS = "/api/providers";
const CUSTOM = "/api/models/custom";
const PROBE = "/api/models/test";

/** A response whose body is parsed like a real one; `json` is a spy so body reads can be asserted. */
const reply = (status, text) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "Server Said No",
  json: vi.fn(() => Promise.resolve().then(() => JSON.parse(text))),
});
const json = (status, body) => reply(status, JSON.stringify(body));
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};
const customModels = (...ids) => ids.map((id) => ({ id, providerAlias: "alias", type: "embedding" }));

let host;
let root;
let fetchMock;
/** Server fixture: the card's list reads plus the persisted statuses it can restore. */
let server;
/** Per "METHOD url" overrides, so one flow can answer differently from the rest. */
let overrides;

const callsTo = (url, method) => fetchMock.mock.calls.filter(([target, init]) => target.split("?")[0] === url && (init?.method || "GET") === method);

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  server = { connections: [{ id: "c1", provider: "p" }], models: customModels("a", "b"), results: {} };
  overrides = {};
  fetchMock = vi.fn(async (url, init) => {
    const key = `${init?.method || "GET"} ${url.split("?")[0]}`;
    if (overrides[key]) return overrides[key](url, init);
    if (key === `GET ${ALIAS}`) return json(200, { aliases: {} });
    if (key === `GET ${PROVIDERS}`) return json(200, { connections: server.connections });
    if (key === `GET ${CUSTOM}`) return json(200, { models: server.models });
    if (key === `GET ${RESULTS}`) return json(200, { results: server.results });
    if (key === `POST ${PROBE}`) return json(200, { ok: true });
    if (key === `POST ${RESULTS}`) return json(200, { success: true });
    throw new Error(`Unexpected fixture request: ${key}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

describe("persisted model test result reads", () => {
  it("reads the stored statuses with a bare uncached GET and scopes them to the connection", async () => {
    server.results = {
      "c1|alias/a": { state: "ok", error: null, testedAt: "T" },
      "c2|alias/a": { state: "error", error: "boom", testedAt: "T" },
    };

    const stored = await loadModelTestResults("c1");

    expect(fetchMock.mock.calls).toEqual([[RESULTS, { cache: "no-store" }]]);
    expect(stored).toEqual({ "alias/a": { state: "ok", error: null, testedAt: "T" } });
  });

  it("falls back to the default connection when no connection is given", async () => {
    server.results = {
      "auto|alias/a": { state: "ok", error: null, testedAt: "T" },
      "c1|alias/a": { state: "error", error: "boom", testedAt: "T" },
    };

    await expect(loadModelTestResults(undefined)).resolves.toEqual({
      "alias/a": { state: "ok", error: null, testedAt: "T" },
    });
  });

  it("keeps the empty map for a rejected status and never reads the error body", async () => {
    const response = json(500, { error: "backend down" });
    overrides[`GET ${RESULTS}`] = () => response;

    await expect(loadModelTestResults("c1")).resolves.toEqual({});
    expect(response.json).not.toHaveBeenCalled();
  });

  it("keeps the empty map for an unreadable success body", async () => {
    const response = reply(200, "<html>");
    overrides[`GET ${RESULTS}`] = () => response;

    await expect(loadModelTestResults("c1")).resolves.toEqual({});
    expect(response.json).toHaveBeenCalledTimes(1);
  });

  it("keeps the empty map for an empty success body", async () => {
    const response = reply(200, "");
    overrides[`GET ${RESULTS}`] = () => response;

    await expect(loadModelTestResults("c1")).resolves.toEqual({});
    expect(response.json).toHaveBeenCalledTimes(1);
  });

  it.each([["a 204 reply", 204], ["a 205 reply", 205]])("keeps the empty map for %s and never parses a body", async (_name, status) => {
    const response = reply(status, "");
    overrides[`GET ${RESULTS}`] = () => response;

    await expect(loadModelTestResults("c1")).resolves.toEqual({});
    expect(response.json).not.toHaveBeenCalled();
  });

  it("keeps the empty map for a JSON null body instead of storing nothing as a result", async () => {
    const response = json(200, null);
    overrides[`GET ${RESULTS}`] = () => response;

    await expect(loadModelTestResults("c1")).resolves.toEqual({});
  });

  it("keeps the empty map when the transport fails", async () => {
    overrides[`GET ${RESULTS}`] = () => Promise.reject(new TypeError("Failed to fetch"));

    await expect(loadModelTestResults("c1")).resolves.toEqual({});
  });
});

describe("model test result persistence", () => {
  it("posts the batch as JSON and does not wait for the reply", () => {
    const results = { "c1|alias/a": { state: "ok", error: null } };

    persistModelTestResults(results);

    expect(fetchMock.mock.calls).toEqual([[RESULTS, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ results }),
    }]]);
  });

  it.each([
    ["an empty batch", {}],
    ["a missing batch", undefined],
    ["a null batch", null],
    ["a non-object batch", "nope"],
    ["an array batch", []],
  ])("never sends %s", (_name, results) => {
    persistModelTestResults(results);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stays silent when the status is rejected or the transport fails", async () => {
    overrides[`POST ${RESULTS}`] = () => json(500, { error: "invalid result key" });
    persistModelTestResults({ "c1|alias/a": { state: "ok", error: null } });
    overrides[`POST ${RESULTS}`] = () => Promise.reject(new TypeError("Failed to fetch"));
    persistModelTestResults({ "c1|alias/b": { state: "error", error: "boom" } });

    // A rejected persistence must stay silent: no unhandled rejection reaches the run.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    expect(callsTo(RESULTS, "POST")).toHaveLength(2);
  });
});

describe("models card status flow", () => {
  const mount = () => act(async () => root.render(React.createElement(ModelsCard, { providerId: "p", providerAliasOverride: "alias", kindFilter: "embedding" })));
  const byLabel = (label) => host.querySelector(`[aria-label="${label}"]`);
  const click = (node) => act(async () => node.click());
  const rowStatus = (id) => byLabel(`Select ${id}`).closest("div.group").querySelector('[role="status"]').textContent;
  /** Lets queued requests, their state updates and the effects they trigger settle. */
  const settle = async () => {
    for (let round = 0; round < 4; round += 1) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    }
  };
  const selectAccount = async (id) => {
    const select = byLabel("Probe account");
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
    await act(async () => {
      setter.call(select, id);
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };

  it("restores the persisted status of the active connection", async () => {
    server.results = {
      "c1|alias/a": { state: "ok", error: null, testedAt: "T" },
      "c1|alias/b": { state: "error", error: "boom", testedAt: "T" },
    };

    await mount();
    await settle();

    expect(rowStatus("a")).toBe("Passed");
    expect(rowStatus("b")).toBe("Failed");
  });

  it("persists the probe outcome of the tested model", async () => {
    await mount();
    await settle();

    await click(byLabel("Test a"));

    expect(callsTo(RESULTS, "POST")).toEqual([[RESULTS, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ results: { "c1|alias/a": { state: "ok", error: null } } }),
    }]]);
  });

  it("drops a read that settles after the connection changed", async () => {
    server.connections = [{ id: "c1", provider: "p" }, { id: "c2", provider: "p" }];
    const late = deferred();
    const queue = [
      json(200, { results: {} }),
      late.promise,
      json(200, { results: { "c2|alias/a": { state: "ok", error: null, testedAt: "T" } } }),
    ];
    overrides[`GET ${RESULTS}`] = () => queue.shift();

    await mount();
    await settle();
    await selectAccount("c2");
    await settle();

    expect(rowStatus("a")).toBe("Passed");

    // The read of the previous connection settles late and must not restore its status.
    await act(async () => late.resolve(json(200, { results: { "c1|alias/a": { state: "error", error: "boom", testedAt: "T" } } })));
    await settle();

    expect(rowStatus("a")).toBe("Passed");
  });
});
