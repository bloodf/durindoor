// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByRole } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ModelsCard from "@/app/(dashboard)/dashboard/providers/components/ModelsCard.js";
import { getProviderModelsFetcher } from "@/shared/constants/providers";
import { fetchSuggestedModels } from "@/shared/utils/providerModelsFetcher";
import { persistModelTestResults } from "@/shared/utils/modelTestResults.js";

vi.mock("@/shared/constants/models", async (load) => ({ ...await load(), getModelsByProviderId: () => [], getModelKind: (model) => model.type }));
vi.mock("@/shared/constants/providers", async (load) => ({ ...await load(), getProviderAlias: (provider) => provider, getProviderModelsFetcher: vi.fn(() => null) }));
vi.mock("@/shared/utils/providerModelsFetcher", () => ({ fetchSuggestedModels: vi.fn() }));
vi.mock("@/shared/utils/modelTestResults.js", async (load) => ({ ...await load(), loadModelTestResults: async () => ({}), persistModelTestResults: vi.fn() }));

const ALIAS = "/api/models/alias";
const PROVIDERS = "/api/providers";
const CUSTOM = "/api/models/custom";
const PROBE = "/api/models/test";
const BATCH = "/api/models/test/batch";

/** The part of a Response both flows may consume; `text` is parsed like a real body. */
const reply = (status, text) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "Server Said No",
  json: () => Promise.resolve().then(() => JSON.parse(text)),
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
/** Server fixture: the current list reads, plus one-off overrides per "METHOD url". */
let server;
let overrides;

const callsTo = (url, method) => fetchMock.mock.calls.filter(([target, init]) => target.split("?")[0] === url && (init?.method || "GET") === method);

beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  server = { connections: [{ id: "c1", provider: "p" }], models: customModels("a", "b") };
  overrides = {};
  fetchMock = vi.fn(async (url, init) => {
    const key = `${init?.method || "GET"} ${url.split("?")[0]}`;
    if (overrides[key]) return overrides[key](url, init);
    if (key === `GET ${ALIAS}`) return json(200, { aliases: {} });
    if (key === `GET ${PROVIDERS}`) return json(200, { connections: server.connections });
    if (key === `GET ${CUSTOM}`) return json(200, { models: server.models });
    if (key === `DELETE ${CUSTOM}`) return json(200, { success: true });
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

const mount = () => act(async () => root.render(React.createElement(ModelsCard, { providerId: "p", providerAliasOverride: "alias", kindFilter: "embedding" })));
const byLabel = (label) => host.querySelector(`[aria-label="${label}"]`);
const click = (node) => act(async () => node.click());
const button = (text) => [...host.querySelectorAll("button")].find((node) => node.textContent.includes(text));
const rows = () => [...host.querySelectorAll("code")].map((node) => node.textContent.replace("alias/", ""));
const accounts = () => [...byLabel("Probe account").options].map((option) => option.value);
const rowStatus = (id) => byLabel(`Select ${id}`).closest("div.group").querySelector('[role="status"]').textContent;
const probeError = () => host.querySelector('[role="status"]').textContent;
/** Any acknowledged custom-model mutation triggers the card's three-read refresh. */
const refresh = (id = "a") => click(byLabel(`Remove custom model ${id}`));

describe("models card list reads", () => {
  it("starts one catalog read on a Strict Mode mount and avoids testing a disabled account", async () => {
    server.connections[0].isActive = false;
    await act(async () => root.render(React.createElement(React.StrictMode, null,
      React.createElement(ModelsCard, { providerId: "p", providerAliasOverride: "alias", kindFilter: "embedding" }))));
    for (const endpoint of [ALIAS, PROVIDERS, CUSTOM]) expect(callsTo(endpoint, "GET")).toHaveLength(1);
    expect(byLabel("Test a")).toBeNull();
    expect(byLabel("Copy a").title).toBe("Copy a");
    expect(byLabel("Remove custom model a").title).toBe("Remove custom model a");
    expect(rows()).toEqual(["a", "b"]);
  });

  it("keeps a rejected custom ID in the dialog, blocks duplicate saves and closes after retry", async () => {
    await mount();
    const pending = deferred();
    overrides[`POST ${CUSTOM}`] = () => pending.promise;
    await click(button("Add Model"));
    const modal = getByRole(document.body, "dialog");
    const input = getByRole(modal, "textbox");
    const add = getByRole(modal, "button", { name: "Add" });
    await act(async () => fireEvent.input(input, { target: { value: " custom/model-1 " } }));
    await act(async () => { add.click(); add.click(); });
    expect(callsTo(CUSTOM, "POST")).toHaveLength(1);
    expect(JSON.parse(callsTo(CUSTOM, "POST")[0][1].body)).toEqual({
      providerAlias: "alias", id: "custom/model-1", type: "embedding",
    });
    expect(input.disabled).toBe(true);
    await act(async () => pending.resolve(json(500, { error: "Unavailable" })));
    expect(getByRole(modal, "alert").textContent).toContain("Could not add");
    expect(input.value).toBe(" custom/model-1 ");
    expect(add.disabled).toBe(false);
    expect(callsTo(CUSTOM, "GET")).toHaveLength(1);
    overrides[`POST ${CUSTOM}`] = () => reply(204, "");
    server.models = customModels("a", "b", "custom/model-1");
    await click(add);
    expect(document.body.contains(modal)).toBe(false);
    expect(rows()).toContain("custom/model-1");
    expect(callsTo(CUSTOM, "POST")).toHaveLength(2);
  });

  it("keeps a failed removal actionable without repeating it while pending", async () => {
    await mount();
    const pending = deferred();
    overrides[`DELETE ${CUSTOM}`] = () => pending.promise;
    const remove = byLabel("Remove custom model a");
    await act(async () => { remove.click(); remove.click(); });
    expect(callsTo(CUSTOM, "DELETE")).toHaveLength(1);
    expect(remove.disabled).toBe(true);
    expect(rowStatus("a")).toBe("Removing…");
    await act(async () => pending.resolve(json(500, {})));
    expect(getByRole(host, "alert").textContent).toContain("Could not remove a");
    expect(remove.disabled).toBe(false);
    expect(rows()).toEqual(["a", "b"]);
  });

  it("sends bare reads, keeping no-store only where the card asked for it", async () => {
    await mount();
    expect(fetchMock.mock.calls).toEqual([[ALIAS], [PROVIDERS, { cache: "no-store" }], [CUSTOM, { cache: "no-store" }]]);
    expect(rows()).toEqual(["a", "b"]);
    expect(accounts()).toEqual(["c1"]);
  });

  it.each([
    [CUSTOM, { models: {} }, "custom models", ["a", "b"], ["c2"]],
    [CUSTOM, { models: [null, ...customModels("partial")] }, "custom models", ["a", "b"], ["c2"]],
    [PROVIDERS, { connections: "invalid" }, "accounts", ["new"], ["c1"]],
    [PROVIDERS, { connections: [{ id: "bad", provider: "p", name: {} }, null] }, "accounts", ["new"], ["c1"]],
    [ALIAS, { aliases: [] }, "aliases", ["new"], ["c2"]],
    [ALIAS, { aliases: { broken: {} } }, "aliases", ["new"], ["c2"]],
  ])("keeps confirmed rows for malformed %s data and retries independently (%j)", async (url, body, label, models, connections) => {
    await mount();
    server = { connections: [{ id: "c2", provider: "p" }], models: customModels("new") };
    overrides[`GET ${url}`] = () => json(200, body);
    await refresh();
    expect(rows()).toEqual(models);
    expect(accounts()).toEqual(connections);
    expect(host.querySelector('[role="alert"]').textContent).toContain(label);
    delete overrides[`GET ${url}`];
    await click(button("Retry"));
    expect(rows()).toEqual(["new"]);
    expect(accounts()).toEqual(["c2"]);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it("renders only usable in-scope rows on a mixed first load", async () => {
    server.models = [null, ...customModels("ok", {}, " "), { ...customModels("bad")[0], name: {} },
      { id: "other", providerAlias: "other", type: "embedding" }];
    server.connections.push(null, { provider: "p", id: {} }, { provider: "p", id: "bad", isActive: "false" },
      { provider: "other", id: "other" });
    await mount();
    expect(rows()).toEqual(["ok"]);
    expect(accounts()).toEqual(["c1"]);
    expect(host.querySelector('[role="alert"]').textContent).toContain("accounts, custom models");
  });

  it.each([
    [{}, []],
    [[null, { id: {} }, { id: "bad", name: {} }, { id: "a" }, { id: "suggested" }], ["suggested"]],
  ])("filters invalid and already added suggestions from %j", async (data, expected) => {
    getProviderModelsFetcher.mockReturnValueOnce({ type: "embedding" });
    fetchSuggestedModels.mockResolvedValueOnce(data);
    await mount();
    const heading = [...host.querySelectorAll("p")].find((node) => node.textContent.includes("Suggested models"));
    expect([...(heading?.parentElement.querySelectorAll("button") ?? [])].map((node) => node.textContent)).toEqual(expected);
    expect(rows()).toEqual(["a", "b"]);
  });

  const unreadable = [
    ["malformed success body", () => reply(200, "<html>")],
    ["empty success body", () => reply(200, "")],
    ["204 reply", () => reply(204, "")],
    ["205 reply", () => reply(205, "")],
    ["malformed error body", () => reply(502, "<html>")],
    ["network failure", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["abort", () => Promise.reject(new DOMException("The operation was aborted.", "AbortError"))],
  ];

  describe.each([ALIAS, PROVIDERS, CUSTOM])("%s", (url) => {
    it.each(unreadable)("keeps every loaded list after a %s and recovers on the next refresh", async (_name, broken) => {
      await mount();
      server = { connections: [{ id: "c2", provider: "p" }], models: customModels("b", "c") };
      overrides[`GET ${url}`] = broken;
      await refresh();
      expect(rows()).toEqual(["a", "b"]);
      expect(accounts()).toEqual(["c1"]);
      expect(console.log).toHaveBeenCalledWith("ModelsCard fetch error:", expect.any(Error));

      delete overrides[`GET ${url}`];
      await refresh();
      expect(rows()).toEqual(["b", "c"]);
      expect(accounts()).toEqual(["c2"]);
    });
  });

  // JSON null parses, so the reads before it in apply order still land.
  it.each([
    [ALIAS, ["a", "b"], ["c1"]],
    [PROVIDERS, ["a", "b"], ["c1"]],
    [CUSTOM, ["a", "b"], ["c2"]],
  ])("treats JSON null from %s as an error, not as an empty list", async (url, expectedRows, expectedAccounts) => {
    await mount();
    server = { connections: [{ id: "c2", provider: "p" }], models: customModels("b", "c") };
    overrides[`GET ${url}`] = () => json(200, null);
    await refresh();
    expect(rows()).toEqual(expectedRows);
    expect(accounts()).toEqual(expectedAccounts);
    expect(console.log).toHaveBeenCalledWith("ModelsCard fetch error:", expect.any(TypeError));
  });

  it.each([
    [PROVIDERS, ["b", "c"], ["c1"]],
    [CUSTOM, ["a", "b"], ["c2"]],
  ])("skips only %s when it answers a readable HTTP error", async (url, expectedRows, expectedAccounts) => {
    await mount();
    server = { connections: [{ id: "c2", provider: "p" }], models: customModels("b", "c") };
    overrides[`GET ${url}`] = () => json(500, { error: "backend down" });
    await refresh();
    expect(rows()).toEqual(expectedRows);
    expect(accounts()).toEqual(expectedAccounts);
    expect(console.log).not.toHaveBeenCalledWith("ModelsCard fetch error:", expect.anything());
  });

  it("ignores an older refresh that settles after a newer one", async () => {
    await mount();
    const late = deferred();
    overrides[`GET ${CUSTOM}`] = () => late.promise;
    await refresh("a");
    delete overrides[`GET ${CUSTOM}`];
    server.models = customModels("newer");
    await refresh("b");
    await act(async () => late.resolve(json(200, { models: customModels("older") })));
    expect(rows()).toEqual(["newer"]);
  });

  it.each([
    ["HTTP error", () => json(500, { error: "nope" }), 1],
    ["network failure", () => Promise.reject(new TypeError("Failed to fetch")), 1],
    ["204 reply", () => reply(204, ""), 2],
    ["unreadable success body", () => reply(200, "<html>"), 2],
  ])("refreshes after a delete %s only when it was acknowledged", async (_name, answer, reads) => {
    await mount();
    overrides[`DELETE ${CUSTOM}`] = answer;
    await refresh();
    expect(callsTo(CUSTOM, "GET")).toHaveLength(reads);
  });
});

describe("models card single probe", () => {
  const probe = async (answer) => {
    overrides[`POST ${PROBE}`] = answer;
    await click(byLabel("Test a"));
  };

  it("posts JSON once and stays busy until the reply arrives", async () => {
    await mount();
    const pending = deferred();
    await probe(() => pending.promise);
    expect(callsTo(PROBE, "POST")).toEqual([[PROBE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "alias/a", kind: "embedding", connectionId: "c1" }),
    }]]);
    expect(byLabel("Testing a").disabled).toBe(true);
    await act(async () => pending.resolve(json(200, { ok: true })));
    expect(byLabel("Test a").disabled).toBe(false);
    expect(rowStatus("a")).toBe("Passed");
  });

  it.each([
    ["success reporting a skip", () => json(200, { skipped: true }), "Skipped", ""],
    ["HTTP error payload", () => json(429, { error: "limited" }), "Failed", "alias/a (c1): limited"],
    ["HTTP error payload that is bare false", () => json(500, false), "Failed", "alias/a (c1): Model not reachable"],
  ])("renders a %s from the parsed body", async (_name, answer, status, message) => {
    await mount();
    await probe(answer);
    expect(rowStatus("a")).toBe(status);
    expect(probeError()).toBe(message);
    expect(persistModelTestResults).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["malformed success body", () => reply(200, "<html>")],
    ["empty success body", () => reply(200, "")],
    ["204 reply", () => reply(204, "")],
    ["205 reply", () => reply(205, "")],
    ["JSON null success body", () => json(200, null)],
    ["malformed error body", () => reply(502, "<html>")],
    ["empty error body", () => reply(502, "")],
    ["JSON null error body", () => json(500, null)],
    ["network failure", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["abort", () => Promise.reject(new DOMException("The operation was aborted.", "AbortError"))],
  ])("reports a %s as a network error without persisting it, then retries", async (_name, answer) => {
    await mount();
    await probe(answer);
    expect(rowStatus("a")).toBe("Failed");
    expect(probeError()).toBe("alias/a (c1): Network error");
    expect(persistModelTestResults).not.toHaveBeenCalled();
    expect(byLabel("Test a").disabled).toBe(false);

    await probe(() => json(200, { ok: true }));
    expect(rowStatus("a")).toBe("Passed");
    expect(probeError()).toBe("");
  });
});

describe("models card batch probe", () => {
  const runBatch = async (answer) => {
    overrides[`POST ${BATCH}`] = answer;
    await click(byLabel("Select a"));
    await click(button("Test Selected"));
  };
  const alert = () => host.querySelector('[role="alert"]')?.textContent ?? null;

  it.each([
    ["JSON error body", () => json(403, { error: "operator session required" }), "operator session required"],
    ["malformed error body", () => reply(502, "<html>"), "Request failed (502). Retry selected models."],
    ["JSON null error body", () => json(500, null), "Request failed (500). Retry selected models."],
  ])("shows a rejected batch with a %s and clears the busy rows", async (_name, answer, message) => {
    await mount();
    await runBatch(answer);
    expect(alert()).toBe(message);
    expect(rowStatus("a")).toBe("Not tested");
    expect(button("Test Selected").disabled).toBe(false);
  });

  it("reads the event stream from the raw response", async () => {
    await mount();
    const body = new Response('data: {"model":"alias/a","ok":true}\n\ndata: {"done":true}\n\n').body;
    const json = vi.fn();
    await runBatch(() => ({ ok: true, status: 200, body, json }));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(rowStatus("a")).toBe("Passed");
    expect(alert()).toBeNull();
    expect(json).not.toHaveBeenCalled();
  });

  it("aborts the request on Cancel without raising an error", async () => {
    await mount();
    await runBatch((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
    }));
    await click(button("Cancel"));
    expect(callsTo(BATCH, "POST")[0][1].signal.aborted).toBe(true);
    expect(alert()).toBeNull();
    expect(host.textContent).toContain("Cancelled 0 of 1 models.");
    expect(rowStatus("a")).toBe("Not tested");
  });
});
