// @vitest-environment happy-dom
// Mounted AddCustomEmbeddingModal over a mocked transport; the modal and the shared API client are real.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByLabelText, getByRole } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AddCustomEmbeddingModal from "../../src/shared/components/AddCustomEmbeddingModal.js";

const NODES = "/api/provider-nodes";
const VALIDATE = "/api/provider-nodes/validate";
const NODE = { id: "node-1", name: "Voyage", prefix: "voyage", baseUrl: "http://embed.test/v1" };
const SAVE_LOG = "Error saving custom embedding node:";
const JSON_HEADERS = { "Content-Type": "application/json" };

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
// A real Response, so an empty body fails to parse exactly as it does in a browser.
const empty = (status) => new Response(null, { status });
const malformed = (status = 200) => new Response("<html>oops", { status });
const deferred = () => {
  let resolve;
  return { promise: new Promise((done) => { resolve = done; }), resolve };
};

let root, host, replies, fetchMock, log, showModal;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  replies = [];
  fetchMock = vi.fn(async (url) => {
    if (!replies.length) throw new Error(`Unexpected request: ${url}`);
    const next = replies.shift();
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal("fetch", fetchMock);
  log = vi.spyOn(console, "log").mockImplementation(() => {});
  showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function show() {
    this.setAttribute("open", "");
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  showModal.mockRestore();
  log.mockRestore();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
async function mount(props = {}) {
  await act(async () => root.render(React.createElement(AddCustomEmbeddingModal, { isOpen: true, onClose: vi.fn(), ...props })));
  await settle();
}
const field = (label) => getByLabelText(document.body, label, { exact: false, selector: "input" });
const type = (label, value) => act(async () => fireEvent.change(field(label), { target: { value } }));
const button = (name) => getByRole(document.body, "button", { name: new RegExp(`${name}$`), hidden: true });
const click = async (name) => { await act(async () => fireEvent.click(button(name))); await settle(); };
const text = () => document.body.textContent;
const saveLogs = () => log.mock.calls.filter(([label]) => label === SAVE_LOG);

describe.each([
  {
    mode: "create",
    action: "Create",
    url: NODES,
    method: "POST",
    payload: { name: "Voyage", prefix: "voyage", baseUrl: "http://embed.test/v1", type: "custom-embedding" },
    callback: "onCreated",
  },
  {
    mode: "edit",
    action: "Save",
    url: `${NODES}/node-1`,
    method: "PUT",
    payload: { name: "Voyage", prefix: "voyage", baseUrl: "http://embed.test/v1" },
    callback: "onSaved",
  },
])("AddCustomEmbeddingModal $mode", ({ mode, action, url, method, payload, callback }) => {
  async function open(handlers) {
    await mount({ ...handlers, node: mode === "edit" ? NODE : undefined });
    if (mode === "create") {
      await type("Name", payload.name);
      await type("Prefix", payload.prefix);
      await type("Base URL", payload.baseUrl);
    }
  }

  it("preserves the request, shows progress and reports the saved node", async () => {
    const handler = vi.fn();
    await open({ [callback]: handler });
    const pending = deferred();
    replies.push(pending.promise);

    await click(action);
    expect(button(action).disabled).toBe(true);
    expect(fetchMock.mock.calls).toEqual([[url, { method, headers: JSON_HEADERS, body: JSON.stringify(payload) }]]);

    await act(async () => pending.resolve(reply({ node: NODE })));
    await settle();
    expect(handler).toHaveBeenCalledExactlyOnceWith(NODE);
    expect(button(action).disabled).toBe(false);
    expect(saveLogs()).toEqual([]);
  });

  it.each([
    ["an HTTP error object", () => reply({ error: "Prefix already in use" }, 409)],
    ["a JSON null rejection", () => reply(null, 500)],
  ])("stays silent for %s and allows a retry", async (_label, make) => {
    const handler = vi.fn();
    await open({ [callback]: handler });
    replies.push(make());
    await click(action);
    expect(handler).not.toHaveBeenCalled();
    expect(saveLogs()).toEqual([]);
    expect(button(action).disabled).toBe(false);

    replies.push(reply({ node: NODE }));
    await click(action);
    expect(handler).toHaveBeenCalledExactlyOnceWith(NODE);
  });

  it.each([
    ["malformed success", () => malformed(), SyntaxError],
    ["malformed failure", () => malformed(502), SyntaxError],
    ["bodyless 204", () => empty(204), SyntaxError],
    ["bodyless 205", () => empty(205), SyntaxError],
    ["JSON null success", () => reply(null), TypeError],
    ["network failure", () => new TypeError("offline"), TypeError],
  ])("logs a %s without reporting a save", async (_label, make, errorType) => {
    const handler = vi.fn();
    await open({ [callback]: handler });
    replies.push(make());
    await click(action);
    expect(handler).not.toHaveBeenCalled();
    expect(saveLogs()).toHaveLength(1);
    expect(saveLogs()[0][1]).toBeInstanceOf(errorType);
    expect(button(action).disabled).toBe(false);
  });
});

describe("AddCustomEmbeddingModal endpoint check", () => {
  async function open() {
    await mount();
    await type("API Key", "sk-check");
    await type("Model ID", "  voyage-3  ");
  }

  it("preserves the request, shows progress and renders the dimensions", async () => {
    await open();
    const pending = deferred();
    replies.push(pending.promise);

    await click("Check");
    expect(button("Check").disabled).toBe(true);
    expect(fetchMock.mock.calls).toEqual([[VALIDATE, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ baseUrl: "https://api.openai.com/v1", apiKey: "sk-check", type: "custom-embedding", modelId: "voyage-3" }),
    }]]);

    await act(async () => pending.resolve(reply({ valid: true, dimensions: 1024 })));
    await settle();
    expect(text()).toContain("1024 dims");
    expect(button("Check").disabled).toBe(false);
  });

  it.each([200, 401])("renders the server's rejection body from a %i", async (status) => {
    await open();
    replies.push(reply({ valid: false, error: "Key rejected" }, status));
    await click("Check");
    expect(text()).toContain("Key rejected");
    expect(text()).not.toContain("Network error");
  });

  it.each([200, 500])("renders no result for a JSON null body (%i)", async (status) => {
    await open();
    replies.push(reply({ valid: false, error: "Previous" }), reply(null, status));
    await click("Check");
    await click("Check");
    expect(text()).not.toContain("Previous");
    expect(text()).not.toContain("Network error");
    expect(text()).not.toContain("Invalid");
  });

  it.each([
    ["malformed success", () => malformed()],
    ["malformed failure", () => malformed(502)],
    ["bodyless 204", () => empty(204)],
    ["bodyless 205", () => empty(205)],
    ["network failure", () => new TypeError("offline")],
  ])("shows the fixed label for a %s and allows a retry", async (_label, make) => {
    await open();
    replies.push(make());
    await click("Check");
    expect(text()).toContain("Network error");
    expect(button("Check").disabled).toBe(false);

    replies.push(reply({ valid: true }));
    await click("Check");
    expect(text()).toContain("Valid");
    expect(text()).not.toContain("Network error");
  });
});
