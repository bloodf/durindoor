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
    await type(field("Discovery only"), "sk-fixture-key");
    await click("Check");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(VALIDATE_URL);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      type: "systemone-compatible",
      baseUrl: "http://localhost:3000/v1",
      apiKey: "sk-fixture-key",
    });
    expect(statusText()).toBe("Found 1 model. Save to choose which to register.");
    // Registration stays unavailable until the endpoint and its prefix are saved.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(button(MODEL.name)).toBeUndefined();
    // The key stays in the password field and is never rendered back.
    expect(field("Discovery only").type).toBe("password");
    expect(document.body.textContent).not.toContain("sk-fixture-key");
  });

  it("reuses only the matching discovery after creation without registering automatically", async () => {
    const onCreated = vi.fn();
    const onClose = vi.fn();
    fetchMock.mockResolvedValueOnce(json(200, { valid: true, models: [null, { id: 5 }, MODEL, MODEL] }))
      .mockResolvedValueOnce(json(201, { node: NODE }))
      .mockResolvedValueOnce(hanging(201));
    await mount({ onCreated, onClose });
    await type(field("Local System One"), NODE.name);
    await type(field("systemone-local"), NODE.prefix);
    await type(field("Discovery only"), "fixture");
    await click("Check");
    await submit();
    expect(onCreated).toHaveBeenCalledWith(NODE, { chooseModels: true });
    expect(field("Discovery only")).toBeNull();
    expect(button("Save")).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1].body).not.toContain("fixture");
    await click(MODEL.name);
    const [url, init] = fetchMock.mock.calls[2];
    expect(url).toBe(REGISTER_URL);
    expect(JSON.parse(init.body)).toEqual({ providerAlias: NODE.prefix, ...MODEL, type: "systemone" });
    expect(statusText()).toBe(`Registered ${MODEL.id}.`);
    expect(button(MODEL.name)).toBeUndefined();
    await click("Done");
    expect(onClose).toHaveBeenCalledTimes(1);
    await mount({ isOpen: false });
    await mount();
    expect(field("Discovery only").value).toBe("");
    expect(button("Save")).toBeTruthy();
  });

  it("does not offer discovered models against a different returned URL", async () => {
    const onCreated = vi.fn();
    const other = { ...NODE, baseUrl: "https://other.example/v1" };
    fetchMock.mockResolvedValueOnce(json(200, { valid: true, models: [MODEL] }))
      .mockResolvedValueOnce(json(201, { node: other }));
    await mount({ onCreated });
    await type(field("Local System One"), NODE.name);
    await type(field("systemone-local"), NODE.prefix);
    await click("Check");
    await submit();
    expect(onCreated).toHaveBeenCalledWith(other);
    expect(button(MODEL.name)).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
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

describe("System One modal request ownership", () => {
  function deferReply() {
    let resolve;
    fetchMock.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    return (response) => act(async () => { resolve(response); await flush(); });
  }

  it("discards stale checks without clearing a newer check and invalidates results on key edits", async () => {
    await mount({ node: NODE });
    const first = deferReply();
    await click("Check");
    await type(field(NODE.baseUrl), "https://other.example/v1");
    expect(statusText()).toBeUndefined();
    const second = deferReply();
    await click("Check");
    await first(json(200, { valid: true, models: ["stale"] }));
    expect(button("stale")).toBeUndefined();
    expect(button("Check").disabled).toBe(true);
    expect(statusText()).toBe("Checking endpoint…");
    await second(json(200, { valid: true, models: [MODEL] }));
    expect(button(MODEL.name)).toBeTruthy();
    await type(field("Discovery only"), "fixture");
    expect(button(MODEL.name)).toBeUndefined();
    expect(statusText()).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps dirty fields across refreshes and adopts changed saved fields without rechecking", async () => {
    await mount({ node: NODE });
    await type(field(NODE.name), "Draft");
    await type(field("Discovery only"), "fixture");
    await discoverModels();
    await mount({ node: { ...NODE } });
    expect(button(MODEL.name)).toBeTruthy();
    expect(field("Discovery only").value).toBe("fixture");
    await mount({ node: { ...NODE, name: "Remote", baseUrl: "https://updated.example/v1" } });
    expect(field(NODE.name).value).toBe("Draft");
    expect(field(NODE.baseUrl).value).toBe("https://updated.example/v1");
    expect(field("Discovery only").value).toBe("");
    expect(button(MODEL.name)).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps a pending registration from removing a newly discovered model after a URL edit", async () => {
    await discoverModels();
    const settle = deferReply();
    await click(MODEL.name);
    expect(statusText()).toContain(MODEL.id);
    await submit();
    await type(field(NODE.baseUrl), "https://other.example/v1");
    fetchMock.mockResolvedValueOnce(json(200, { valid: true, models: [MODEL] }));
    await click("Check");
    expect(button(MODEL.name).disabled).toBe(true);
    await click(MODEL.name);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await settle(hanging(201));
    expect(button(MODEL.name).disabled).toBe(false);
    expect(statusText()).toBe("Choose discovered native model IDs to register.");
  });

  it("ignores a delayed registration error body after changing targets", async () => {
    await discoverModels();
    let resolveBody;
    fetchMock.mockResolvedValueOnce({
      ok: false, status: 400, json: () => new Promise((resolve) => { resolveBody = resolve; }),
    });
    await click(MODEL.name);
    await mount({ node: { ...NODE, id: "other", name: "Other" } });
    await act(async () => { resolveBody({ error: "Old failure" }); });
    expect(field(NODE.name).value).toBe("Other");
    expect(alertText()).toBeUndefined();
    expect(statusText()).toBeUndefined();
    expect(button("Save").disabled).toBe(false);
  });

  it("blocks duplicate writes across reopen and ignores the old save callback", async () => {
    const onSaved = vi.fn();
    const settle = deferReply();
    await mount({ node: NODE, onSaved });
    await act(async () => {
      for (let i = 0; i < 2; i++) nodeForm().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await mount({ node: NODE, isOpen: false, onSaved });
    await mount({ node: NODE, onSaved });
    await submit();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await type(field(NODE.name), "New draft");
    await settle(json(200, { node: NODE }));
    expect(onSaved).not.toHaveBeenCalled();
    expect(field(NODE.name).value).toBe("New draft");
    expect(button("Save").disabled).toBe(false);
  });

  it("keeps another target busy when the previous save fails", async () => {
    const first = deferReply();
    await mount({ node: NODE });
    await submit();
    await mount({ node: { ...NODE, id: "other" } });
    const second = deferReply();
    await submit();
    await first(json(500, { error: "Old failure" }));
    expect(alertText()).toBeUndefined();
    expect(button("Save").disabled).toBe(true);
    await second(json(500, { error: "Current failure" }));
    expect(alertText()).toBe("Current failure");
    expect(button("Save").disabled).toBe(false);
  });
});
