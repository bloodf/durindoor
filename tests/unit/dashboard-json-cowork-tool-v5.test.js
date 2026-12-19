// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { within } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const modals = vi.hoisted(() => ({ combo: null, manual: null, model: null, key: null }));
vi.mock("@/shared/components", () => ({
  ComboFormModal: (props) => { modals.combo = props; return null; },
  ManualConfigModal: (props) => { modals.manual = props; return null; },
  McpMarketplaceModal: () => null,
  ModelSelectModal: (props) => { modals.model = props; return null; },
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("../../src/app/(dashboard)/dashboard/cli-tools/components/BaseUrlSelect.js", () => ({ default: () => null }));
vi.mock("../../src/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect.js", () => ({
  default: (props) => { modals.key = props; return null; },
}));

import CoworkToolCard from "../../src/app/(dashboard)/dashboard/cli-tools/components/CoworkToolCard.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ENDPOINT = "/api/cli-tools/cowork-settings";
const NOT_DETECTED = "Claude Desktop (Cowork mode) not detected";
const CHECKING = "Checking Claude Cowork...";
const APPLIED = "Settings applied. Quit & reopen Claude Desktop to load.";
const RESET = "Settings reset successfully";
const installed = {
  installed: true,
  has9Router: true,
  cowork: { baseUrl: "https://gate.example/v1", models: ["claude-a"], plugins: [], localPlugins: [], customPlugins: [] },
  defaultPlugins: [],
  localStdioPlugins: [],
};

const response = (status, body) => ({ ok: status >= 200 && status < 300, status, statusText: "", json: vi.fn(async () => body) });
// Parses a real body text, so malformed and empty bodies reject exactly as fetch's would.
const raw = (status, text) => ({ ok: status >= 200 && status < 300, status, statusText: "", json: vi.fn(async () => JSON.parse(text)) });
const parseMessage = (text) => { try { JSON.parse(text); } catch (error) { return error.message; } return null; };
const deferred = () => { let resolve; const promise = new Promise((res) => { resolve = res; }); return { promise, resolve }; };

let container, root, routes, fetchMock;
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const text = () => container.textContent;
const button = (name) => within(container).getByRole("button", { name: new RegExp(`${name}$`) });
const press = async (name) => { await act(async () => { button(name).click(); }); await flush(); };
const calls = (method) => fetchMock.mock.calls.filter(([url, init]) => url === ENDPOINT && init?.method === method);

async function mount(props = {}) {
  await act(async () => {
    root.render(React.createElement(CoworkToolCard, {
      tool: { name: "Claude Cowork", image: "/cowork.png", description: "desktop" },
      isExpanded: true,
      onToggle: () => {},
      apiKeys: [],
      activeProviders: [],
      hasActiveProviders: true,
      ...props,
    }));
  });
  await flush();
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  // Each route is a queue; its last entry repeats.
  routes = { GET: [response(200, installed)] };
  fetchMock = vi.fn(async (url, init) => {
    if (url === "/api/models/alias") return response(200, { aliases: {} });
    const key = url === ENDPOINT ? init?.method ?? "GET" : url;
    const queue = routes[key];
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("Cowork status read", () => {
  it("keeps unreadable settings read-only until a valid response arrives", async () => {
    await mount({ initialStatus: { ...installed, cowork: { ...installed.cowork, plugins: [null] } } });
    expect(text()).toContain("Could not read Cowork settings");
    expect(text()).not.toContain("Apply");
    await press("Retry");
    expect(text()).toContain("claude-a");
    expect(calls("POST")).toEqual([]);
  });

  it("opens the model picker without creating a combo and retains edits across refreshes", async () => {
    await mount({ initialStatus: installed });
    expect([...container.querySelectorAll("details")].map((section) => section.open)).toEqual([false, false]);
    await press("Add model");
    expect(modals.model.isOpen).toBe(true);
    await act(async () => modals.model.onSelect({ value: "test/selected" }));
    await act(async () => modals.model.onDeselect("claude-a"));
    await act(async () => modals.model.onClose());
    await mount({ initialStatus: { ...installed } });
    expect(modals.model.addedModelValues).toEqual(["test/selected"]);
    expect(modals.model.isOpen).toBe(false);
    expect(calls("POST")).toEqual([]);
  });

  it("keeps the selected key and URL parameters out of the manual example", async () => {
    await mount({ initialStatus: { ...installed, cowork: { ...installed.cowork, baseUrl: "https://gate.example/v1?project=private" } } });
    await act(async () => modals.key.onChange("demo-credential"));
    await press("Manual Config");
    const example = modals.manual.configs[0].content;
    expect(example).toContain("<API_KEY_FROM_DASHBOARD>");
    expect(example).toContain("<ENDPOINT_URL>");
    expect(example).not.toContain("demo-credential");
    expect(example).not.toContain("project=private");
    expect(calls("POST")).toEqual([]);
  });

  it("sends a bare GET and clears the loading state once the body arrives", async () => {
    const pending = deferred();
    routes.GET = [pending.promise];
    await mount();
    expect(text()).toContain(CHECKING);
    await act(async () => { pending.resolve(response(200, installed)); });
    await flush();
    expect(text()).not.toContain(CHECKING);
    expect(text()).toContain("claude-a");
    expect(fetchMock.mock.calls.find(([url]) => url === ENDPOINT)).toEqual([ENDPOINT]);
  });

  it("uses the parsed body of an HTTP failure as the status", async () => {
    routes.GET = [response(500, installed)];
    await mount();
    expect(text()).toContain("claude-a");
    expect(text()).not.toContain(NOT_DETECTED);
  });

  it.each([
    ["an error object", () => response(500, { error: "Failed to read cowork settings" })],
    ["a malformed success body", () => raw(200, "<html>")],
    ["a malformed error body", () => raw(502, "<html>")],
    ["an empty 204", () => raw(204, "")],
    ["an empty 205", () => raw(205, "")],
    ["a network failure", () => new TypeError("offline")],
  ])("shows the not-detected warning for %s", async (_label, reply) => {
    routes.GET = [reply()];
    await mount();
    expect(text()).toContain(NOT_DETECTED);
    expect(text()).not.toContain(CHECKING);
  });

  it.each([200, 500])("keeps a literal null body (%i) as no status", async (status) => {
    routes.GET = [response(status, null)];
    await mount();
    expect(text()).not.toContain(CHECKING);
    expect(text()).not.toContain(NOT_DETECTED);
    expect(text()).not.toContain("Apply");
  });
});

describe.each([
  { action: "Apply", method: "POST", success: APPLIED, fallback: "Failed to apply settings" },
  { action: "Reset", method: "DELETE", success: RESET, fallback: "Failed to reset" },
])("Cowork $action", ({ action, method, success, fallback }) => {
  const nullError = (() => { try { const data = null; return data.error; } catch (error) { return error.message; } })();

  it.each([
    ["a server error", () => response(400, { error: "Rejected by server" }), "Rejected by server"],
    ["an error body without a message", () => response(500, {}), fallback],
    ["a null error body", () => response(500, null), nullError],
    ["a malformed error body", () => raw(502, "<html>"), parseMessage("<html>")],
    ["a malformed success body", () => raw(200, "<html>"), parseMessage("<html>")],
    ["an empty 204", () => raw(204, ""), parseMessage("")],
    ["an empty 205", () => raw(205, ""), parseMessage("")],
    ["a network failure", () => new TypeError("offline"), "offline"],
  ])("reports %s, keeps the selection and allows a retry", async (_label, reply, message) => {
    routes[method] = [reply(), response(200, { success: true })];
    await mount();
    await press(action);
    expect(within(container).getByText(message)).toBeTruthy();
    expect(text()).toContain("claude-a");
    expect(button(action).disabled).toBe(false);
    expect(fetchMock.mock.calls.filter(([url, init]) => url === ENDPOINT && !init)).toHaveLength(1);
    await press(action);
    expect(within(container).getByText(success)).toBeTruthy();
    expect(calls(method)).toHaveLength(2);
  });

  it("disables the button while pending, then accepts a null success body and re-reads status", async () => {
    const pending = deferred();
    routes[method] = [pending.promise];
    await mount();
    await press(action);
    expect(button(action).disabled).toBe(true);
    await act(async () => { pending.resolve(response(200, null)); });
    await flush();
    expect(within(container).getByText(success)).toBeTruthy();
    expect(fetchMock.mock.calls.filter(([url, init]) => url === ENDPOINT && !init)).toHaveLength(2);
  });
});

describe("Cowork write requests", () => {
  it("respects an installed configuration with all default plugins disabled", async () => {
    routes.POST = [response(200, { success: true })];
    await mount({ initialStatus: { ...installed, defaultPlugins: [{ name: "docs" }] } });
    await press("Apply");
    expect(JSON.parse(calls("POST")[0][1].body).plugins).toEqual([]);
  });

  it("keeps the apply payload and headers", async () => {
    routes.POST = [response(200, { success: true })];
    await mount();
    await press("Apply");
    expect(calls("POST")[0][1]).toEqual({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        baseUrl: "https://gate.example/v1",
        apiKey: "sk_durindoor",
        models: ["claude-a"],
        plugins: [],
        localPlugins: [],
        customPlugins: [],
      }),
    });
  });

  it("keeps reset a bare DELETE", async () => {
    routes.DELETE = [response(200, { success: true })];
    await mount();
    await press("Reset");
    expect(calls("DELETE")[0][1]).toEqual({ method: "DELETE" });
  });
});

describe("Cowork combo creation", () => {
  const create = async () => {
    await act(async () => { await modals.combo.onSave({ name: "claude-new", models: ["a/b"] }); });
  };

  it("succeeds without reading the created body", async () => {
    const created = raw(201, "<html>");
    routes["/api/combos"] = [created];
    await mount();
    await create();
    expect(within(container).getByText('Combo "claude-new" created and added.')).toBeTruthy();
    expect(within(container).getByRole("button", { name: "Remove model claude-new" })).toBeTruthy();
    expect(created.json).not.toHaveBeenCalled();
  });

  it.each([
    ["a server error", () => response(409, { error: "Combo exists" }), "Combo exists"],
    ["an error body without a message", () => response(500, {}), "Failed to create combo"],
    ["a malformed error body", () => raw(500, "<html>"), parseMessage("<html>")],
  ])("reports %s without adding the model", async (_label, reply, message) => {
    routes["/api/combos"] = [reply()];
    await mount();
    await create();
    expect(within(container).getByText(message)).toBeTruthy();
    expect(within(container).queryByRole("button", { name: "Remove model claude-new" })).toBeNull();
  });
});
