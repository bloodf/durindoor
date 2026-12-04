// @vitest-environment happy-dom
/** V5 combo form: the model alias read, mounted over a mocked fetch and the real api client. */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The picker is the only consumer of the loaded aliases, so record what the form hands it.
const picker = vi.hoisted(() => ({ aliases: undefined }));
vi.mock("../../src/shared/ui/v5/combos/ReviewModelSelectModal.jsx", () => ({
  default: ({ modelAliases }) => {
    picker.aliases = modelAliases;
    return null;
  },
}));

import ReviewComboFormModal from "../../src/shared/ui/v5/combos/ReviewComboFormModal.jsx";

const ALIAS_URL = "/api/models/alias";
const LOG_LABEL = "Error fetching modal data:";
const loaded = { fast: "openai/gpt-4o" };
const combo = { id: "c1", name: "route", models: ["openai/gpt-4o"] };

let host;
let root;
let fetchMock;
let consoleError;

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status });
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
const render = async (props) => {
  await act(async () => {
    root.render(React.createElement(ReviewComboFormModal, { isOpen: true, combo, activeProviders: [], onClose() {}, onSave() {}, ...props }));
  });
  await flush();
};
const reopen = async () => {
  await render({ isOpen: false });
  await render();
};
// Load good aliases first so a later failed read can prove it leaves them alone.
const openThenReopenWith = async (next) => {
  fetchMock.mockResolvedValueOnce(jsonResponse({ aliases: loaded })).mockImplementationOnce(next);
  await render();
  expect(picker.aliases).toEqual(loaded);
  await reopen();
  expect(fetchMock).toHaveBeenCalledTimes(2);
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  picker.aliases = undefined;
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("V5 combo form model alias read", () => {
  it("sends one bare same-origin GET when open, and none while closed", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ aliases: loaded }));
    await render({ isOpen: false });
    expect(fetchMock).not.toHaveBeenCalled();

    await render();
    expect(fetchMock.mock.calls).toEqual([[ALIAS_URL]]);
    expect(picker.aliases).toEqual(loaded);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it.each([
    ["a missing aliases field", {}],
    ["null aliases", { aliases: null }],
  ])("replaces the aliases with an empty map for %s", async (_label, body) => {
    await openThenReopenWith(async () => jsonResponse(body));
    expect(picker.aliases).toEqual({});
    expect(consoleError).not.toHaveBeenCalled();
  });

  it.each([401, 403, 500])("keeps the aliases and stays silent on HTTP %i without reading the body", async (status) => {
    const json = vi.fn(async () => ({ error: "Failed to fetch aliases", aliases: { wrong: "x/y" } }));
    await openThenReopenWith(async () => ({ ok: false, status, statusText: "Denied", json }));
    expect(json).not.toHaveBeenCalled();
    expect(picker.aliases).toEqual(loaded);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it.each([
    ["malformed JSON", () => new Response("<html>", { status: 200 }), "SyntaxError"],
    ["an empty 200 body", () => new Response("", { status: 200 }), "SyntaxError"],
    ["a 204 response", () => new Response(null, { status: 204 }), "SyntaxError"],
    ["a 205 response", () => new Response(null, { status: 205 }), "SyntaxError"],
    ["a JSON null body", () => jsonResponse(null), "TypeError"],
  ])("logs and keeps the aliases for %s", async (_label, response, errorName) => {
    await openThenReopenWith(async () => response());
    expect(consoleError.mock.calls).toEqual([[LOG_LABEL, expect.objectContaining({ name: errorName })]]);
    expect(picker.aliases).toEqual(loaded);
  });

  it.each([
    ["a network failure", new TypeError("Failed to fetch")],
    ["an abort", new DOMException("The operation was aborted.", "AbortError")],
  ])("logs the original error for %s and retries on the next open", async (_label, failure) => {
    fetchMock.mockRejectedValueOnce(failure).mockResolvedValueOnce(jsonResponse({ aliases: loaded }));
    await render();
    expect(consoleError.mock.calls).toEqual([[LOG_LABEL, failure]]);
    expect(consoleError.mock.calls[0][1]).toBe(failure);
    expect(picker.aliases).toEqual({});

    await reopen();
    expect(picker.aliases).toEqual(loaded);
    expect(consoleError).toHaveBeenCalledTimes(1);
  });

  it("leaves the form able to save after a failed alias read", async () => {
    const onSave = vi.fn(async () => ({ ok: true }));
    fetchMock.mockResolvedValue(new Response("<html>", { status: 200 }));
    await render({ onSave });

    const save = [...document.querySelectorAll("button")].find((node) => node.textContent.trim() === "Save");
    expect(save.disabled).toBe(false);
    await act(async () => save.click());
    await flush();
    expect(onSave).toHaveBeenCalledWith({ name: "route", models: combo.models, capabilities: {}, members: [{ id: "openai/gpt-4o", weight: 1 }] });
  });
});
