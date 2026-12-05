// @vitest-environment happy-dom
/**
 * Cowork "+ Combo" create flow on the shared JSON client. The real card and the real
 * `@/shared/utils/api` run here; only `fetch` (and unrelated child components) are synthetic.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { within } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const modals = vi.hoisted(() => ({ combo: null }));
vi.mock("@/shared/components", () => ({
  ComboFormModal: (props) => { modals.combo = props; return null; },
  ManualConfigModal: () => null,
  McpMarketplaceModal: () => null,
  ModelSelectModal: () => null,
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("../../src/app/(dashboard)/dashboard/cli-tools/components/BaseUrlSelect.js", () => ({ default: () => null }));
vi.mock("../../src/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect.js", () => ({ default: () => null }));

import CoworkToolCard from "../../src/app/(dashboard)/dashboard/cli-tools/components/CoworkToolCard.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const COMBOS = "/api/combos";
const NAME = "claude-new";
const CREATED = `Combo "${NAME}" created and added.`;
const FAILED = "Failed to create combo";
const installed = {
  installed: true,
  has9Router: true,
  cowork: { baseUrl: "https://gate.example/v1", models: ["claude-a"], plugins: [], localPlugins: [], customPlugins: [] },
  defaultPlugins: [],
  localStdioPlugins: [],
};

// `json()` parses real body text, so malformed and empty bodies reject exactly as fetch's would.
const reply = (status, text, statusText = "") => ({
  ok: status >= 200 && status < 300,
  status,
  statusText,
  json: vi.fn(async () => JSON.parse(text)),
});
const json = (status, body, statusText) => reply(status, JSON.stringify(body), statusText);
const thrownBy = (run) => { try { run(); } catch (error) { return error.message; } return null; };
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

let container, root, comboReplies, fetchMock;
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const comboCalls = () => fetchMock.mock.calls.filter(([url]) => url === COMBOS);
const chips = () => within(container)
  .queryAllByRole("button", { name: /^Remove model / })
  .map((node) => node.getAttribute("aria-label").replace("Remove model ", ""));
const shown = (message) => within(container).queryByText(message);

async function mount() {
  await act(async () => {
    root.render(React.createElement(CoworkToolCard, {
      tool: { name: "Claude Cowork", image: "/cowork.png", description: "desktop" },
      isExpanded: true,
      onToggle: () => {},
      apiKeys: [],
      activeProviders: [],
      hasActiveProviders: true,
    }));
  });
  await flush();
  await act(async () => { within(container).getByRole("button", { name: "+ Combo" }).click(); });
  expect(modals.combo.isOpen).toBe(true);
}

/** Start a save without waiting for it; `done` reports whether the handler has returned. */
async function save(name = NAME) {
  const state = { done: false, value: "unset" };
  await act(async () => {
    state.promise = modals.combo.onSave({ name, models: ["a/b"], capabilities: ["vision"] })
      .then((value) => { state.done = true; state.value = value; });
  });
  await flush();
  return state;
}

const expectCreated = (state) => {
  expect(state.done).toBe(true);
  expect(state.value).toBeUndefined();
  expect(shown(CREATED)).toBeTruthy();
  expect(chips()).toEqual(["claude-a", NAME]);
  expect(modals.combo.isOpen).toBe(false);
};

const expectRejected = (state, message) => {
  expect(state.done).toBe(true);
  expect(state.value).toBeUndefined();
  expect(shown(message)).toBeTruthy();
  expect(shown(CREATED)).toBeNull();
  expect(chips()).toEqual(["claude-a"]);
  expect(modals.combo.isOpen).toBe(true);
};

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  comboReplies = [];
  fetchMock = vi.fn(async (url) => {
    if (url === "/api/models/alias") return json(200, { aliases: {} });
    if (url === "/api/cli-tools/cowork-settings") return json(200, installed);
    const next = comboReplies.shift();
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

describe("Cowork combo request", () => {
  it("sends one POST with the JSON header and only name and models", async () => {
    comboReplies = [json(201, { id: "1" })];
    await mount();
    await save();
    expect(comboCalls()).toEqual([[COMBOS, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: NAME, models: ["a/b"] }),
    }]]);
  });
});

describe("Cowork combo success", () => {
  it.each([
    ["a JSON body", () => json(201, { id: "1" })],
    ["a literal null body", () => json(200, null)],
    ["a body carrying an error field", () => json(200, { error: "ignored" })],
    ["a malformed body", () => reply(201, "<html>")],
    ["an empty 204", () => reply(204, "")],
    ["an empty 205", () => reply(205, "")],
  ])("adds the model and closes the modal without reading %s", async (_label, make) => {
    const response = make();
    comboReplies = [response];
    await mount();
    expectCreated(await save());
    expect(response.json).not.toHaveBeenCalled();
  });

  it("does not wait for a body that never settles", async () => {
    const response = { ok: true, status: 201, statusText: "", json: vi.fn(() => new Promise(() => {})) };
    comboReplies = [response];
    await mount();
    expectCreated(await save());
    expect(response.json).not.toHaveBeenCalled();
  });

  it("does not duplicate a model that is already selected", async () => {
    comboReplies = [json(201, {})];
    await mount();
    await save("claude-a");
    expect(chips()).toEqual(["claude-a"]);
    expect(shown('Combo "claude-a" created and added.')).toBeTruthy();
    expect(modals.combo.isOpen).toBe(false);
  });

  it("changes nothing until the response headers arrive", async () => {
    const pending = deferred();
    comboReplies = [pending.promise];
    await mount();
    const state = await save();
    expect(state.done).toBe(false);
    expect(chips()).toEqual(["claude-a"]);
    expect(shown(CREATED)).toBeNull();
    expect(modals.combo.isOpen).toBe(true);
    await act(async () => { pending.resolve(json(201, {})); await state.promise; });
    expectCreated(state);
  });

  it("appends to the selection captured when the save started", async () => {
    const pending = deferred();
    comboReplies = [pending.promise];
    await mount();
    const state = await save();
    await act(async () => { within(container).getByRole("button", { name: "Remove model claude-a" }).click(); });
    expect(chips()).toEqual([]);
    await act(async () => { pending.resolve(json(201, {})); await state.promise; });
    expectCreated(state);
  });
});

describe("Cowork combo failure", () => {
  const nullAccess = thrownBy(() => { const data = null; return data.error; });
  const parseError = (text) => thrownBy(() => JSON.parse(text));

  it.each([
    ["a server error", () => json(409, { error: "Combo exists" }, "Conflict"), "Combo exists"],
    ["an error body without a message", () => json(500, {}, "Internal Server Error"), FAILED],
    ["an empty error message", () => json(400, { error: "" }, "Bad Request"), FAILED],
    ["a primitive JSON error body", () => json(500, "boom"), FAILED],
    ["a literal null error body", () => json(500, null, "Internal Server Error"), nullAccess],
    ["a malformed error body", () => reply(502, "<html>", "Bad Gateway"), parseError("<html>")],
    ["an empty error body", () => reply(500, "", "Internal Server Error"), parseError("")],
    ["a network failure", () => new TypeError("offline"), "offline"],
    ["an aborted request", () => new DOMException("The request was aborted.", "AbortError"), "The request was aborted."],
  ])("reports %s, keeps the selection and modal, and allows a retry", async (_label, make, message) => {
    comboReplies = [make(), json(201, {})];
    await mount();
    expectRejected(await save(), message);
    expectCreated(await save());
    expect(shown(message)).toBeNull();
    expect(comboCalls()).toHaveLength(2);
  });

  it("waits for a pending error body before reporting it", async () => {
    const body = deferred();
    comboReplies = [{ ok: false, status: 409, statusText: "Conflict", json: vi.fn(() => body.promise) }];
    await mount();
    const state = await save();
    expect(state.done).toBe(false);
    expect(shown("Conflict")).toBeNull();
    expect(shown(FAILED)).toBeNull();
    await act(async () => { body.resolve({ error: "Combo exists" }); await state.promise; });
    expectRejected(state, "Combo exists");
  });

  it("reports an abort raised while the error body is being read", async () => {
    const body = deferred();
    comboReplies = [{ ok: false, status: 500, statusText: "", json: vi.fn(() => body.promise) }];
    await mount();
    const state = await save();
    await act(async () => {
      body.reject(new DOMException("Body read aborted.", "AbortError"));
      await state.promise;
    });
    expectRejected(state, "Body read aborted.");
    expect(shown(FAILED)).toBeNull();
  });
});
