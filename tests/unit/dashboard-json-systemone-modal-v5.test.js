// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AddSystemoneCompatibleModal from "@/shared/components/AddSystemoneCompatibleModal.js";
import api from "@/shared/utils/api.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const NODE = { id: "systemone-one", name: "Local System One", prefix: "systemone-local", baseUrl: "http://localhost:3000/v1" };
const MODEL = { id: "systemone-embed", name: "System One Embed" };
const VALIDATE_URL = "/api/provider-nodes/validate";
const REGISTER_URL = "/api/models/custom";

/** A reply whose body is parsed like a real one: `text` is the raw payload. */
const reply = (status, text, statusText = "") => ({
  ok: status >= 200 && status < 300,
  status,
  statusText,
  json: vi.fn(() => Promise.resolve().then(() => JSON.parse(text))),
});
const json = (status, body, statusText = "") => reply(status, JSON.stringify(body), statusText);
/** A reply whose body never arrives: reading it would stall the flow forever. */
const hanging = (status) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "",
  json: vi.fn(() => new Promise(() => {})),
  text: vi.fn(() => new Promise(() => {})),
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 25));

let host;
let root;
let fetchMock;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function () { this.setAttribute("open", ""); });
  vi.spyOn(HTMLDialogElement.prototype, "close").mockImplementation(function () { this.removeAttribute("open"); });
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

const mount = (props = {}) => act(async () => root.render(React.createElement(AddSystemoneCompatibleModal, { isOpen: true, onClose: vi.fn(), ...props })));
const field = (placeholder) => document.querySelector(`input[placeholder="${placeholder}"]`);
const button = (label) => [...document.querySelectorAll("button")].find((node) => node.textContent.replace(/\s+/g, " ").trim().endsWith(label));
const alertText = () => document.querySelector('[role="alert"]')?.textContent;
const statusText = () => document.querySelector('[role="status"]')?.textContent;
const nodeForm = () => document.querySelector("#systemone-node-form");

const type = async (input, value) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const submit = async () => {
  await act(async () => { nodeForm().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  await act(async () => { await flush(); });
};

const click = async (label) => {
  await act(async () => { button(label).click(); });
  await act(async () => { await flush(); });
};

/** Opens the edit dialog and discovers one native model id to register. */
const discoverModels = async () => {
  fetchMock.mockResolvedValueOnce(json(200, { valid: true, models: [{ id: MODEL.id, name: MODEL.name }] }));
  await mount({ node: NODE });
  await click("Check");
  expect(button(MODEL.name)).toBeTruthy();
};

describe("System One modal save", () => {
  it("saves a new node through the shared client and hands the created node over", async () => {
    const onCreated = vi.fn();
    const post = vi.spyOn(api, "post");
    fetchMock.mockResolvedValueOnce(json(200, { node: { id: "systemone-new" } }));

    await mount({ onCreated });
    await type(field("Local System One"), "Local System One");
    await type(field("systemone-local"), "systemone-local");
    await submit();

    expect(post).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/provider-nodes");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
    // The client-only parse options never reach the request.
    expect(init).not.toHaveProperty("jsonParseFallback");
    expect(init).not.toHaveProperty("parseEmptyJson");
    expect(JSON.parse(init.body)).toEqual({
      name: "Local System One",
      prefix: "systemone-local",
      baseUrl: "http://localhost:3000/v1",
      type: "systemone-compatible",
    });
    expect(onCreated).toHaveBeenCalledWith({ id: "systemone-new" });
    expect(alertText()).toBeUndefined();
  });

  it("saves an edited node with PUT and reports the saved node", async () => {
    const onSaved = vi.fn();
    const put = vi.spyOn(api, "put");
    fetchMock.mockResolvedValueOnce(json(200, { node: NODE }));

    await mount({ node: NODE, onSaved });
    await submit();

    expect(put).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/provider-nodes/${NODE.id}`);
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body)).toEqual({ name: NODE.name, prefix: NODE.prefix, baseUrl: NODE.baseUrl });
    expect(onSaved).toHaveBeenCalledWith(NODE);
    expect(alertText()).toBeUndefined();
  });

  it.each([
    ["an error body", json(400, { error: "Prefix already in use" }), "Prefix already in use"],
    ["a body without a message", json(500, {}), "Save failed (500)"],
    ["a malformed body", reply(500, "<html>"), "Save failed (500)"],
    // A body that really is JSON null used to fail on the same property access.
    ["a JSON null body", reply(500, "null"), "Network error while saving node"],
  ])("reports a rejected save with %s and keeps the dialog open", async (_label, response, message) => {
    const onCreated = vi.fn();
    fetchMock.mockResolvedValueOnce(response);

    await mount({ onCreated });
    await submit();

    expect(alertText()).toBe(message);
    expect(onCreated).not.toHaveBeenCalled();
    expect(document.querySelector("dialog")).toBeTruthy();
  });

  it("reports a transport failure as a network error without creating the node", async () => {
    const onCreated = vi.fn();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await mount({ onCreated });
    await submit();

    expect(alertText()).toBe("Network error while saving node");
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("completes an empty 204 save without a node", async () => {
    const onCreated = vi.fn();
    fetchMock.mockResolvedValueOnce(reply(204, ""));

    await mount({ onCreated });
    await submit();

    expect(onCreated).toHaveBeenCalledWith(undefined);
    expect(alertText()).toBeUndefined();
  });

  it("keeps the save button busy until the write settles and allows another attempt", async () => {
    let settle;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { settle = resolve; }));
    const onCreated = vi.fn();

    await mount({ onCreated });
    await type(field("Local System One"), "Local System One");
    await type(field("systemone-local"), "systemone-local");
    expect(button("Save").disabled).toBe(false);

    await act(async () => { nodeForm().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(button("Save").disabled).toBe(true);

    await act(async () => { settle(json(500, { error: "Prefix already in use" })); await flush(); });
    expect(button("Save").disabled).toBe(false);
    expect(alertText()).toBe("Prefix already in use");

    fetchMock.mockResolvedValueOnce(json(200, { node: { id: "systemone-new" } }));
    await submit();
    expect(onCreated).toHaveBeenCalledWith({ id: "systemone-new" });
    expect(alertText()).toBeUndefined();
  });

  it("finishes a pending write after the dialog closed", async () => {
    let settle;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { settle = resolve; }));
    const onCreated = vi.fn();

    await mount({ onCreated });
    await act(async () => { nodeForm().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await act(async () => { root.render(React.createElement(AddSystemoneCompatibleModal, { isOpen: false, onClose: vi.fn(), onCreated })); });
    await act(async () => { settle(json(200, { node: { id: "systemone-new" } })); await flush(); });

    expect(onCreated).toHaveBeenCalledWith({ id: "systemone-new" });
  });
});

describe("System One modal registration", () => {
  it("registers a discovered model and reports the registration", async () => {
    await discoverModels();
    fetchMock.mockResolvedValueOnce(json(200, { ok: true }));

    await click(MODEL.name);

    expect(statusText()).toBe(`Registered ${MODEL.id}.`);
    expect(button(MODEL.name)).toBeUndefined();
    expect(alertText()).toBeUndefined();
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe(REGISTER_URL);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      providerAlias: NODE.prefix,
      id: MODEL.id,
      name: MODEL.name,
      type: "systemone",
    });
  });

  it("treats a conflict as an already registered model", async () => {
    await discoverModels();
    fetchMock.mockResolvedValueOnce(json(409, { error: "already registered" }));

    await click(MODEL.name);

    expect(statusText()).toBe(`${MODEL.id} already registered.`);
    expect(button(MODEL.name)).toBeUndefined();
    expect(alertText()).toBeUndefined();
  });

  it.each([
    ["an error body", json(400, { error: "Model id is reserved" }), "Model id is reserved"],
    ["a body without a message", json(500, {}), `Could not register ${MODEL.id}`],
  ])("reports a rejected registration with %s and keeps the model listed", async (_label, response, message) => {
    await discoverModels();
    fetchMock.mockResolvedValueOnce(response);

    await click(MODEL.name);

    expect(alertText()).toBe(message);
    expect(button(MODEL.name)).toBeTruthy();
  });

  it("reports a transport failure while registering as a network error", async () => {
    await discoverModels();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await click(MODEL.name);

    expect(alertText()).toBe(`Network error while registering ${MODEL.id}`);
    expect(button(MODEL.name)).toBeTruthy();
  });
});

describe("System One modal registration reads only rejected bodies", () => {
  const OTHER = { id: "systemone-chat", name: "System One Chat" };
  const discoverTwo = async () => {
    fetchMock.mockResolvedValueOnce(json(200, { valid: true, models: [MODEL, OTHER] }));
    await mount({ node: NODE });
    await click("Check");
    expect(button(MODEL.name)).toBeTruthy();
    expect(button(OTHER.name)).toBeTruthy();
  };
  const registerCalls = () => fetchMock.mock.calls.filter(([url]) => url === REGISTER_URL);

  it.each([
    [200, `Registered ${MODEL.id}.`],
    [201, `Registered ${MODEL.id}.`],
    [204, `Registered ${MODEL.id}.`],
    [409, `${MODEL.id} already registered.`],
  ])("finishes a %s registration from the status alone without waiting for the body", async (status, message) => {
    await discoverTwo();
    const response = hanging(status);
    fetchMock.mockResolvedValueOnce(response);

    await click(MODEL.name);

    // The registered model leaves the list and the outcome is announced although the body never arrived.
    expect(statusText()).toBe(message);
    expect(button(MODEL.name)).toBeUndefined();
    expect(alertText()).toBeUndefined();
    expect(response.json).not.toHaveBeenCalled();
    expect(response.text).not.toHaveBeenCalled();
    // The busy marker is cleared: the remaining model stays clickable and nothing spins.
    expect(button(OTHER.name).disabled).toBe(false);
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
    // Exactly one registration request, no retry.
    expect(registerCalls()).toHaveLength(1);

    // A fresh check lists the model again with an idle button: the busy id was reset.
    fetchMock.mockResolvedValueOnce(json(200, { valid: true, models: [MODEL, OTHER] }));
    await click("Check");
    expect(button(MODEL.name).disabled).toBe(false);
    expect(registerCalls()).toHaveLength(1);
  });

  it.each([
    ["an error body", json(400, { error: "Model id is reserved" }), "Model id is reserved"],
    ["a body without a message", json(500, {}), `Could not register ${MODEL.id}`],
    ["a malformed body", reply(500, "<html>"), `Could not register ${MODEL.id}`],
    ["an empty body", reply(502, ""), `Could not register ${MODEL.id}`],
    // A body that really is JSON null fails on the same property access the original flow made.
    ["a JSON null body", reply(500, "null"), `Network error while registering ${MODEL.id}`],
  ])("still reads a rejected registration with %s", async (_label, response, message) => {
    await discoverTwo();
    fetchMock.mockResolvedValueOnce(response);

    await click(MODEL.name);

    expect(response.json).toHaveBeenCalledTimes(1);
    expect(alertText()).toBe(message);
    expect(button(MODEL.name).disabled).toBe(false);
    expect(registerCalls()).toHaveLength(1);
  });

  it("refuses to register while the prefix differs from the saved node", async () => {
    await discoverTwo();
    await type(field("systemone-local"), "systemone-renamed");

    expect(document.body.textContent).toContain("Save prefix change before registering models.");
    expect(button(MODEL.name).disabled).toBe(true);
    await act(async () => { button(MODEL.name).click(); await flush(); });
    expect(registerCalls()).toHaveLength(0);
  });
});

describe("System One modal check", () => {
  it("lists the discovered models and keeps the check key out of the dialog", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { valid: true, models: [{ id: MODEL.id, name: MODEL.name }] }));

    await mount({});
    await type(field("Only used for discovery"), "sk-fixture-key");
    await click("Check");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(VALIDATE_URL);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      type: "systemone-compatible",
      baseUrl: "http://localhost:3000/v1",
      apiKey: "sk-fixture-key",
    });
    expect(statusText()).toBe("Choose discovered native model IDs to register.");
    // A node that is not saved yet cannot register: the ids wait for the edit view.
    expect(document.body.textContent).toContain("Save node, reopen Edit, then register discovered model IDs.");
    expect(button(MODEL.name)).toBeUndefined();
    // The key stays in the password field and is never rendered back.
    expect(field("Only used for discovery").type).toBe("password");
    expect(document.body.textContent).not.toContain("sk-fixture-key");
  });

  it("announces a skipped check without an error", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { skipped: true, error: "Check skipped for this provider type" }));

    await mount({});
    await click("Check");

    expect(statusText()).toBe("Check skipped for this provider type");
    expect(alertText()).toBeUndefined();
  });

  it.each([
    ["a successful check without a verdict", json(200, {}), "Check failed (200)"],
    ["a rejected check", json(502, {}), "Check failed (502)"],
    ["a check with a message", json(200, { valid: false, error: "Endpoint rejected credentials" }), "Endpoint rejected credentials"],
  ])("keeps the live status in the label for %s", async (_label, response, message) => {
    fetchMock.mockResolvedValueOnce(response);

    await mount({});
    await click("Check");

    expect(alertText()).toBe(message);
  });

  it("reports a transport failure while checking as a network error", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await mount({});
    await click("Check");

    expect(alertText()).toBe("Network error while checking endpoint");
  });
});
