// @vitest-environment happy-dom
/**
 * Rendered JSON behavior of the passkey management card: which requests it
 * sends, which payload shapes it accepts, and what the operator is told when
 * a response is rejected, unreadable, empty or null. The card and the shared
 * JSON client are real; only the HTTP transport is mocked.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByLabelText, getByRole, queryByText } from "@testing-library/dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import PasskeysCard, { passkeyCeremony } from "@/app/(dashboard)/dashboard/profile/PasskeysCard.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const CREDENTIAL = {
  id: "key/1", name: "Laptop", rpId: "example.test", deviceType: "multiDevice",
  backedUp: true, createdAt: "2026-01-01T00:00:00Z", lastUsedAt: null,
};
const CREDENTIAL_URL = "/api/auth/passkey/credentials/key%2F1";
const LIST_URL = "/api/auth/passkey/credentials";
const inventory = (overrides = {}) => ({
  passkeys: [CREDENTIAL], passkeyMode: "on", effectivePasskeyMode: "on",
  passkeyModeReason: null, maxPasskeys: 20, ...overrides,
});

/** One fake response; `json` is a spy so unread bodies stay observable. */
const reply = (body, status = 200) => ({
  ok: status >= 200 && status < 300, status, statusText: "",
  json: vi.fn(async () => body),
});
const unreadable = (status = 200, message = "Unexpected token '<', \"<html>\"... is not valid JSON") => ({
  ok: status >= 200 && status < 300, status, statusText: "",
  json: vi.fn(async () => { throw new SyntaxError(message); }),
});
const offline = () => Promise.reject(new TypeError("Failed to fetch"));

let host, root, handlers, startRegistration;
beforeEach(() => {
  handlers = {};
  vi.stubGlobal("fetch", vi.fn((url, init) => {
    const method = init?.method || "GET";
    const handler = handlers[`${method} ${url}`];
    if (!handler) return Promise.reject(new Error(`Unexpected request ${method} ${url}`));
    return Promise.resolve(handler(init));
  }));
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
  window.PublicKeyCredential = class {};
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  startRegistration = vi.spyOn(passkeyCeremony, "startRegistration");
  startRegistration.mockReset();
  startRegistration.mockResolvedValue({ id: "registered" });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const answer = (key, builder) => { handlers[key] = builder; };
const flush = () => act(async () => {
  for (let tick = 0; tick < 40; tick += 1) await Promise.resolve();
});
const mount = async () => { await act(async () => root.render(React.createElement(PasskeysCard))); await flush(); };
const click = async (name) => {
  await act(async () => { fireEvent.click(getByRole(document.body, "button", { name })); });
  await flush();
};
const fill = async (label, value) => {
  await act(async () => { fireEvent.change(getByLabelText(document.body, label, { exact: false }), { target: { value } }); });
};
const requests = (url, method) => fetch.mock.calls.filter(
  ([target, init]) => target === url && (init?.method || "GET") === method,
);
const alertText = () => document.querySelector('[role="alert"]')?.textContent ?? "";

it("reads the credential list with a bare GET and no JSON content type", async () => {
  answer(`GET ${LIST_URL}`, () => reply(inventory()));
  await mount();
  await click("Manage passkeys");

  const [read] = requests(LIST_URL, "GET");
  expect(read[0]).toBe(LIST_URL);
  expect(read[1].method).toBe("GET");
  expect(read[1].body).toBeUndefined();
  expect(read[1].headers).toBeUndefined();
  expect(document.body.textContent).toContain("Laptop");
  expect(document.body.textContent).toContain("1 / 20 passkeys");
  expect(document.body.textContent).toContain("Effective mode: on");
});

it.each([
  ["a malformed body", () => unreadable(200), "is not valid JSON"],
  ["an empty 204", () => unreadable(204, "Unexpected end of JSON input"), "Unexpected end of JSON input"],
  ["a JSON null body", () => reply(null), "Cannot read properties of null"],
  ["a network failure", () => offline(), "Failed to fetch"],
])("keeps %s from looking like an empty credential list", async (_name, build, message) => {
  answer(`GET ${LIST_URL}`, build);
  await mount();
  await click("Manage passkeys");

  expect(document.body.textContent).toContain(message);
  expect(queryByText(document.body, /No passkeys yet/)).toBeNull();
  // The pending state is released so the operator can retry the read.
  expect(getByRole(document.body, "button", { name: "Retry" })).toBeTruthy();
});

it("sends the rename and removal writes with the shared JSON shapes", async () => {
  answer(`GET ${LIST_URL}`, () => reply(inventory()));
  answer(`PATCH ${CREDENTIAL_URL}`, () => reply({ success: true, passkey: { ...CREDENTIAL, name: "Office" } }));
  answer(`DELETE ${CREDENTIAL_URL}`, () => reply({ success: true }));
  await mount();
  await click("Manage passkeys");

  await click("Rename Laptop");
  await fill("Passkey name", "Office");
  await click("Confirm");
  const [rename] = requests(CREDENTIAL_URL, "PATCH");
  expect(rename[1].method).toBe("PATCH");
  expect(rename[1].headers).toEqual({ "Content-Type": "application/json" });
  expect(JSON.parse(rename[1].body)).toEqual({ name: "Office" });

  await click("Remove Laptop");
  await click("Confirm");
  const [removal] = requests(CREDENTIAL_URL, "DELETE");
  expect(removal[1].method).toBe("DELETE");
  // The removal carries no payload, so it sends no JSON content type either.
  expect(removal[1].body).toBeUndefined();
  expect(removal[1].headers).toBeUndefined();
});

it("sends the mode change and the registration ceremony through the JSON client", async () => {
  answer(`GET ${LIST_URL}`, () => reply(inventory()));
  answer("PATCH /api/settings", () => reply({ success: true }));
  answer("POST /api/auth/passkey/register/options", () => reply({ challenge: "raw" }));
  answer("POST /api/auth/passkey/register/verify", () => reply({ success: true, passkey: CREDENTIAL }));
  await mount();
  await click("Manage passkeys");

  await click("Set mode only");
  await fill("Current password", "pw");
  await fill("Authentication or backup code", "654321");
  await click("Confirm");
  const [mode] = requests("/api/settings", "PATCH");
  expect(mode[1].headers).toEqual({ "Content-Type": "application/json" });
  expect(JSON.parse(mode[1].body)).toEqual({ passkeyMode: "only", currentPassword: "pw", mfaCode: "654321" });

  await click("Add passkey");
  await fill("Passkey name", "Desk");
  await fill("Current password", "secret");
  await fill("Authentication or backup code", "123456");
  await click("Confirm");
  expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: { challenge: "raw" } });
  const [options] = requests("/api/auth/passkey/register/options", "POST");
  expect(options[1].headers).toEqual({ "Content-Type": "application/json" });
  expect(JSON.parse(options[1].body)).toEqual({ currentPassword: "secret", mfaCode: "123456" });
  const [verification] = requests("/api/auth/passkey/register/verify", "POST");
  expect(verification[1].headers).toEqual({ "Content-Type": "application/json" });
  expect(JSON.parse(verification[1].body)).toEqual({ response: { id: "registered" }, name: "Desk" });
});

it("raises the module's own message when a rejection carries no error text", async () => {
  answer(`GET ${LIST_URL}`, () => reply(inventory()));
  answer("PATCH /api/settings", () => reply({}, 500));
  await mount();
  await click("Manage passkeys");

  await click("Set mode only");
  await fill("Current password", "pw");
  await click("Confirm");
  expect(alertText()).toContain("Passkey request failed. Please retry.");
  expect(document.body.textContent).not.toContain("Request failed (500)");
});

it("reads the reauthentication and rate-limit hints from the rejected payload", async () => {
  answer(`GET ${LIST_URL}`, () => reply(inventory()));
  answer("PATCH /api/settings", () => reply(
    { error: "Confirm MFA", code: "REAUTH_REQUIRED", fields: ["passkeyMode"], mfaRequired: true }, 401,
  ));
  await mount();
  await click("Manage passkeys");

  await click("Set mode only");
  await fill("Current password", "pw");
  await click("Confirm");
  expect(getByLabelText(document.body, "Authentication or backup code", { exact: false }).required).toBe(true);

  await fill("Authentication or backup code", "backup");
  answer("PATCH /api/settings", () => reply({ error: "Locked", retryAfter: 20 }, 429));
  await click("Confirm");
  expect(document.body.textContent).toContain("Retry in 20s");
  expect(getByRole(document.body, "button", { name: "Confirm" }).disabled).toBe(true);
});

it("keeps the listed credentials when a rename is rejected", async () => {
  answer(`GET ${LIST_URL}`, () => reply(inventory()));
  answer(`PATCH ${CREDENTIAL_URL}`, () => reply({ error: "Last remote passkey is protected" }, 409));
  await mount();
  await click("Manage passkeys");

  await click("Rename Laptop");
  await fill("Passkey name", "Office");
  await click("Confirm");
  expect(alertText()).toContain("Last remote passkey is protected");
  expect(document.body.textContent).toContain("Laptop");
});

it("cancels the ceremony without sending a verification request", async () => {
  answer(`GET ${LIST_URL}`, () => reply(inventory()));
  answer("POST /api/auth/passkey/register/options", () => reply({ challenge: "raw" }));
  startRegistration.mockRejectedValueOnce(Object.assign(new Error("cancelled"), { name: "NotAllowedError" }));
  await mount();
  await click("Manage passkeys");

  await click("Add passkey");
  await fill("Current password", "pw");
  await click("Confirm");
  expect(document.body.textContent).toContain("cancelled or timed out");
  expect(requests("/api/auth/passkey/register/verify", "POST")).toHaveLength(0);
});

it("clears the reauthentication secrets once the write is done", async () => {
  answer(`GET ${LIST_URL}`, () => reply(inventory()));
  answer("POST /api/auth/passkey/register/options", () => reply({ challenge: "raw" }));
  answer("POST /api/auth/passkey/register/verify", () => reply({ success: true, passkey: CREDENTIAL }));
  await mount();
  await click("Manage passkeys");

  await click("Add passkey");
  await fill("Current password", "secret");
  await fill("Authentication or backup code", "123456");
  await click("Confirm");
  expect(document.body.textContent).toContain("Passkeys updated.");

  await click("Add passkey");
  expect(getByLabelText(document.body, "Current password", { exact: false }).value).toBe("");
  expect(getByLabelText(document.body, "Authentication or backup code", { exact: false }).value).toBe("");
});
