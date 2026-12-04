// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByLabelText, getByRole } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EditConnectionModal from "../../src/shared/components/EditConnectionModal.js";

// The real modal and shared API client run; only the transport and unrelated motion art are replaced.
vi.mock("@/shared/ui/v5/motion/MotionIcon.jsx", () => ({ default: () => null }));

const TEST_URL = "/api/providers/c1/test";
const VALIDATE_URL = "/api/providers/validate";
const KEY = "sk-new-secret-value";
let host, root, reply, onSave, responses;

/** A real Response, so empty and malformed bodies reject exactly as in the browser. */
function wire(text, status = 200) {
  const response = new Response([204, 205].includes(status) ? null : text, { status });
  vi.spyOn(response, "json");
  responses.push(response);
  return response;
}
const json = (value, status) => wire(JSON.stringify(value), status);

const row = (extra = {}) => ({ id: "c1", provider: "wafer", authType: "apikey", name: "Test", priority: 1, providerSpecificData: {}, ...extra });
const render = (connection = row()) => act(async () => root.render(React.createElement(EditConnectionModal, {
  isOpen: true, connection, proxyPools: [], onSave, onClose: vi.fn(),
})));
const button = (name) => getByRole(document.body, "button", { name: new RegExp(`${name}$`) });
const click = (name) => act(async () => { fireEvent.click(button(name)); });
const enterKey = () => act(async () => {
  fireEvent.change(getByLabelText(document.body, "API Key", { exact: true }), { target: { value: KEY } });
});
const text = () => document.body.textContent;
/** Exact badge text, so "Valid" cannot be satisfied by "Invalid" or helper copy. */
const badge = (label) => [...document.querySelectorAll("span")].some((node) => node.textContent === label);

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.ui = "legacy";
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  responses = []; reply = null; onSave = vi.fn(async () => {});
  vi.stubGlobal("fetch", vi.fn(async (url, init) => reply(url, init)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete document.documentElement.dataset.ui;
  vi.unstubAllGlobals();
});

const unreadable = [
  ["a network failure", () => { throw new TypeError("raw transport detail"); }],
  ["an abort", () => { throw new DOMException("raw abort detail", "AbortError"); }],
  ["a malformed success body", () => wire("<html>raw detail</html>")],
  ["a malformed error body", () => wire("<html>raw detail</html>", 502)],
  ["an empty body", () => wire("")],
  ["an empty error body", () => wire("", 500)],
  ["a 204", () => wire("", 204)],
  ["a 205", () => wire("", 205)],
];

describe("Test Connection", () => {
  it("posts with no body and no headers", async () => {
    reply = () => json({ valid: true });
    await render();
    await click("Test Connection");
    expect(fetch.mock.calls).toEqual([[TEST_URL, { method: "POST" }]]);
    expect(badge("Valid")).toBe(true);
  });

  it.each([
    ["success", { valid: true }, 200, "Valid"],
    ["rejected credential", { valid: false, error: "raw detail" }, 200, "Failed"],
    ["skipped", { valid: false, skipped: true }, 200, "Skipped"],
    ["unavailable", { valid: false, unavailable: true, error: "Try again later" }, 200, "Unavailable"],
    ["unavailable on an HTTP error", { valid: false, unavailable: true, error: "Try again later" }, 503, "Unavailable"],
    ["skipped on an HTTP error", { skipped: true }, 409, "Skipped"],
    ["not found", { error: "Connection not found" }, 404, "Failed"],
    ["server error", { error: "Test failed" }, 500, "Failed"],
    ["JSON null", null, 200, "Failed"],
    ["JSON null on an HTTP error", null, 500, "Failed"],
  ])("renders the parsed body: %s", async (_name, body, status, label) => {
    reply = () => json(body, status);
    await render();
    await click("Test Connection");
    expect(badge(label)).toBe(true);
    if (label === "Unavailable") expect(text()).toContain("Try again later");
    expect(text()).not.toContain("raw detail");
    expect(text()).not.toContain("Connection not found");
  });

  it.each(unreadable)("reports Failed for %s without leaking it", async (_name, respond) => {
    reply = respond;
    await render();
    await click("Test Connection");
    expect(badge("Failed")).toBe(true);
    expect(badge("Valid")).toBe(false);
    expect(text()).not.toContain("raw");
    expect(button("Test Connection").disabled).toBe(false);
    // Every received response, 204/205 included, had its body read rather than defaulted.
    for (const response of responses) expect(response.json).toHaveBeenCalledOnce();
  });

  it("holds loading while pending, then clears the old result and message on retry", async () => {
    let finish;
    reply = () => json({ unavailable: true, error: "Try again later" }, 503);
    await render();
    await click("Test Connection");
    expect(text()).toContain("Try again later");
    reply = () => new Promise((resolve) => { finish = resolve; });
    await click("Test Connection");
    expect(button("Test Connection").disabled).toBe(true);
    expect(badge("Unavailable")).toBe(false);
    expect(text()).not.toContain("Try again later");
    await act(async () => finish(json({ valid: true })));
    expect(button("Test Connection").disabled).toBe(false);
    expect(badge("Valid")).toBe(true);
  });
});

describe("Check", () => {
  it("posts the draft credential as JSON", async () => {
    reply = () => json({ valid: true });
    await render();
    await enterKey();
    await click("Check");
    const [[url, init]] = fetch.mock.calls;
    expect(url).toBe(VALIDATE_URL);
    expect(Object.keys(init).sort()).toEqual(["body", "headers", "method"]);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    const sent = JSON.parse(init.body);
    expect(sent).toMatchObject({ provider: "wafer", apiKey: KEY, connectionId: "c1" });
    expect(sent).not.toHaveProperty("sessionToken");
    expect(badge("Valid")).toBe(true);
    expect(text()).not.toContain(KEY);
  });

  it.each([
    [{ valid: false, error: "raw detail" }, 200, "Invalid"],
    [{ valid: false, error: "raw detail" }, 400, "Invalid"],
    [{ skipped: true }, 200, "Skipped — unverified"],
    [{ unavailable: true }, 503, "Unavailable"],
    [null, 200, "Invalid"],
    [null, 500, "Invalid"],
  ])("maps %j with status %i", async (body, status, label) => {
    reply = () => json(body, status);
    await render();
    await enterKey();
    await click("Check");
    expect(badge(label)).toBe(true);
    expect(text()).not.toContain("raw detail");
  });

  it.each(unreadable)("reports Invalid for %s and allows a retry", async (_name, respond) => {
    reply = respond;
    await render();
    await enterKey();
    await click("Check");
    expect(badge("Invalid")).toBe(true);
    expect(text()).not.toContain("raw");
    expect(button("Check").disabled).toBe(false);
    reply = () => json({ valid: true });
    await click("Check");
    expect(badge("Valid")).toBe(true);
  });
});

describe("Save with an unchecked key", () => {
  const save = async (connection) => {
    await render(connection);
    await enterKey();
    await click("Save");
  };

  it.each([
    [{ valid: true }, 200, "active"],
    [{ skipped: true }, 200, "unknown"],
    [{ valid: true, skipped: true }, 409, "unknown"],
  ])("records the status from %j (%i)", async (body, status, testStatus) => {
    reply = () => json(body, status);
    await save();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([VALIDATE_URL]);
    expect(fetch.mock.calls[0][1].headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ apiKey: KEY, connectionId: "c1" });
    expect(onSave.mock.calls[0][0]).toMatchObject({ apiKey: KEY, testStatus, lastError: null, lastErrorAt: null });
  });

  it.each([
    ["a rejected key", () => json({ valid: false })],
    ["an HTTP rejection", () => json({ error: "raw detail" }, 401)],
    ["JSON null", () => json(null)],
    ...unreadable,
  ])("saves without claiming a test status after %s", async (_name, respond) => {
    reply = respond;
    await save();
    expect(onSave).toHaveBeenCalledOnce();
    expect(onSave.mock.calls[0][0].apiKey).toBe(KEY);
    expect(onSave.mock.calls[0][0]).not.toHaveProperty("testStatus");
    expect(onSave.mock.calls[0][0]).not.toHaveProperty("lastError");
    expect(badge("Invalid")).toBe(true);
    expect(text()).not.toContain("raw");
    expect(button("Save").disabled).toBe(false);
  });

  it.each([
    ["a rejected key", () => json({ valid: false })],
    ["an HTTP error", () => json({ error: "raw detail" }, 500)],
    ...unreadable,
  ])("keeps a working AWS setup after %s", async (_name, respond) => {
    reply = respond;
    await save(row({ provider: "bedrock", providerSpecificData: { profile: "sso-profile", region: "us-east-1" } }));
    expect(fetch).toHaveBeenCalledOnce();
    expect(onSave).not.toHaveBeenCalled();
    expect(button("Save").disabled).toBe(false);
  });
});
