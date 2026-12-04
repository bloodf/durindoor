// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { within } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import McpMarketplaceModal from "../../src/shared/components/McpMarketplaceModal.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const REGISTRY = "/api/cli-tools/cowork-mcp-registry";
const TOOLS = "/api/cli-tools/cowork-mcp-tools";
const EMPTY = "No servers match filter";
const LOADING = "Loading registry…";
const PROBING = "Probing server for tools…";
const server = { slug: "fs", name: "fs", title: "Local FS", url: "https://example.com/mcp/fs", transport: "http", oauth: false, toolCount: 1, toolNames: ["advertised"] };
const registry = { servers: [server] };

const response = (status, body) => ({ ok: status >= 200 && status < 300, status, statusText: "", json: vi.fn(async () => body) });
// Parses a real body text, so malformed and empty bodies reject exactly as fetch's would.
const raw = (status, text) => ({ ok: status >= 200 && status < 300, status, statusText: "", json: vi.fn(async () => JSON.parse(text)) });
const thrownBy = (run) => { try { run(); } catch (error) { return error.message; } return null; };
const parseMessage = (text) => thrownBy(() => JSON.parse(text));
const nullRead = (property) => thrownBy(() => { const data = null; return data[property]; });
const deferred = () => { let resolve; const promise = new Promise((res) => { resolve = res; }); return { promise, resolve }; };
const rejections = [
  ["a malformed success body", () => raw(200, "<html>"), parseMessage("<html>")],
  ["a malformed error body", () => raw(502, "<html>"), parseMessage("<html>")],
  ["an empty 200", () => raw(200, ""), parseMessage("")],
  ["an empty 204", () => raw(204, ""), parseMessage("")],
  ["an empty 205", () => raw(205, ""), parseMessage("")],
  ["a network failure", () => new TypeError("offline"), "offline"],
  ["an abort", () => new DOMException("The operation was aborted.", "AbortError"), "The operation was aborted."],
];

let container, root, routes, fetchMock, showModal, onAdd;
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const text = () => document.body.textContent;
const button = (name) => within(document.body).getByRole("button", { name: new RegExp(`${name}$`) });
const press = async (name) => { await act(async () => { button(name).click(); }); await flush(); };
const calls = (url) => fetchMock.mock.calls.filter(([target]) => target === url);
const alertText = () => document.querySelector('[role="alert"]')?.textContent ?? null;

async function mount() {
  await act(async () => {
    root.render(React.createElement(McpMarketplaceModal, { isOpen: true, onClose: () => {}, onAdd }));
  });
  await flush();
}

async function confirmedTools() {
  await press("Confirm add");
  return onAdd.mock.lastCall[0].toolNames;
}

beforeEach(() => {
  document.documentElement.dataset.ui = "v5";
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function show() {
    this.setAttribute("open", "");
  });
  onAdd = vi.fn();
  // Each route is a queue; its last entry repeats.
  routes = { [REGISTRY]: [response(200, registry)], [TOOLS]: [response(200, { tools: [{ name: "read" }] })] };
  fetchMock = vi.fn(async (url) => {
    const queue = routes[url];
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (next instanceof Error || next instanceof DOMException) throw next;
    return next;
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  delete document.documentElement.dataset.ui;
  showModal.mockRestore();
  vi.unstubAllGlobals();
});

describe("MCP marketplace registry read", () => {
  it("sends a bare GET and stays loading until the body arrives", async () => {
    const pending = deferred();
    routes[REGISTRY] = [pending.promise];
    await mount();
    expect(text()).toContain(LOADING);
    await act(async () => { pending.resolve(response(200, registry)); });
    await flush();
    expect(text()).not.toContain(LOADING);
    expect(text()).toContain("Local FS");
    expect(calls(REGISTRY)).toEqual([[REGISTRY]]);
  });

  it("lists the servers of an HTTP failure that carries no error field", async () => {
    routes[REGISTRY] = [response(500, registry)];
    await mount();
    expect(text()).toContain("Local FS");
    expect(alertText()).toBeNull();
  });

  it.each([
    ["an HTTP error body", () => response(500, { error: "registry offline", servers: [] }), "registry offline"],
    ["an error field on success", () => response(200, { error: "registry offline" }), "registry offline"],
    ["a literal null success body", () => response(200, null), nullRead("error")],
    ["a literal null error body", () => response(500, null), nullRead("error")],
    ...rejections,
  ])("reports %s, ends loading and retries", async (_label, reply, message) => {
    routes[REGISTRY] = [reply(), response(200, registry)];
    await mount();
    expect(alertText()).toContain(message);
    expect(text()).not.toContain(LOADING);
    expect(text()).toContain(EMPTY);
    await press("Retry");
    expect(alertText()).toBeNull();
    expect(text()).toContain("Local FS");
    expect(calls(REGISTRY)).toEqual([[REGISTRY], [REGISTRY]]);
  });
});

describe("MCP marketplace tool probe", () => {
  it("posts only the server URL as JSON and confirms the probed tools", async () => {
    const pending = deferred();
    routes[TOOLS] = [pending.promise];
    await mount();
    await press("Add");
    expect(text()).toContain(PROBING);
    await act(async () => { pending.resolve(response(200, { tools: [{ name: "read" }] })); });
    await flush();
    expect(text()).not.toContain(PROBING);
    expect(calls(TOOLS)).toEqual([[TOOLS, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: server.url }) }]]);
    expect(await confirmedTools()).toEqual(["read"]);
  });

  it.each([200, 401])("shows the OAuth notice from a %i body", async (status) => {
    routes[TOOLS] = [response(status, { requiresAuth: true, tools: [], error: "unauthorized" })];
    await mount();
    await press("Add");
    expect(text()).toContain("OAuth required");
    expect(alertText()).toBeNull();
    expect(await confirmedTools()).toEqual(["advertised"]);
  });

  it.each([400, 500])("renders the error of a %i body and keeps the advertised tools", async (status) => {
    routes[TOOLS] = [response(status, { error: "URL not allowed" })];
    await mount();
    await press("Add");
    expect(alertText()).toContain("Probe failed: URL not allowed");
    expect(await confirmedTools()).toEqual(["advertised"]);
  });

  it.each([
    ["a literal null success body", () => response(200, null), nullRead("tools")],
    ["a literal null error body", () => response(500, null), nullRead("tools")],
    ...rejections,
  ])("reports %s, ends probing and selects no tools", async (_label, reply, message) => {
    routes[TOOLS] = [reply()];
    await mount();
    await press("Add");
    expect(alertText()).toContain(`Probe failed: ${message}`);
    expect(text()).not.toContain(PROBING);
    expect(await confirmedTools()).toEqual([]);
  });
});
