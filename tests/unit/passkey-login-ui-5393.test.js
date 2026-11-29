// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByRole, getByLabelText, queryByRole } from "@testing-library/dom";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import LoginPage, { passkeyCeremony } from "@/app/login/page.js";
// Disable only the animated background; login orchestration and controls are real.
vi.mock("@/shared/ui/login/durinDoorBackdrop.js", () => ({ startDurinDoorBackdrop: () => ({ destroy() {} }) }));
let startAuthentication;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root, host, status, replies;
const reply = (body, code = 200) => ({ ok: code < 400, status: code, json: async () => body });
const click = async (name) => act(async () => fireEvent.click(getByRole(document.body, "button", { name })));
const fill = async (label, value) => act(async () => fireEvent.change(getByLabelText(document.body, label, { exact: false }), { target: { value } }));
async function mount() { await act(async () => root.render(React.createElement(LoginPage))); }
beforeEach(() => {
  host = document.createElement("div"); document.body.append(host); root = createRoot(host); window.localStorage.clear();
  status = { hasPassword: true, passwordAvailable: true, passkeyAvailable: true, passkeyMode: "on", passkeyLogin: false, passwordLoginAllowed: true, oidcAvailable: true, oidcConfigured: true, oidcLoginLabel: "Company SSO" }; replies = [];
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: true }); window.PublicKeyCredential = class {};
  vi.stubGlobal("fetch", vi.fn(async (path) => String(path).endsWith("/status") ? reply(status) : replies.shift()));
  startAuthentication = vi.spyOn(passkeyCeremony, "startAuthentication");
  startAuthentication.mockReset(); startAuthentication.mockResolvedValue({ id: "credential", response: { authenticatorData: "opaque" } });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
it("sends raw options and response and continues through the existing MFA API", async () => {
  await mount(); const options = { challenge: "raw", allowCredentials: [] };
  replies.push(reply(options), reply({ success: false, mfaRequired: true, mustChangePassword: false }));
  await click("Sign in with a passkey"); expect(startAuthentication).toHaveBeenCalledWith({ optionsJSON: options });
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({}); expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ response: { id: "credential", response: { authenticatorData: "opaque" } } });
  expect(getByLabelText(document.body, "Authentication code", { exact: false })).toBeTruthy(); expect(queryByRole(document.body, "button", { name: "Login" })).toBeNull();
  await fill("Authentication code", "backup-code"); replies.push(reply({ error: "Pending window expired" }, 401)); await click("Verify");
  expect(fetch.mock.calls.at(-1)[0]).toBe("/api/auth/mfa/verify"); expect(JSON.parse(fetch.mock.calls.at(-1)[1].body)).toEqual({ code: "backup-code" });
  expect(getByRole(document.body, "button", { name: "Login" })).toBeTruthy();
});
it("preserves password and SSO controls on old servers and honors admission", async () => {
  delete status.passkeyAvailable; delete status.passkeyMode; delete status.passwordLoginAllowed; await mount();
  expect(getByRole(document.body, "button", { name: "Login" })).toBeTruthy(); expect(getByRole(document.body, "button", { name: "Company SSO" })).toBeTruthy(); expect(queryByRole(document.body, "button", { name: /passkey/ })).toBeNull();
  await fill("Password", "password"); replies.push(reply({ mfaRequired: true })); await click("Login"); expect(JSON.parse(fetch.mock.calls.at(-1)[1].body)).toEqual({ password: "password" }); expect(getByLabelText(document.body, "Authentication code", { exact: false })).toBeTruthy();
});
it("hides password when disallowed while retaining SSO and passkeys", async () => {
  status.passwordLoginAllowed = false; await mount(); expect(queryByRole(document.body, "button", { name: "Login" })).toBeNull(); expect(getByRole(document.body, "button", { name: "Company SSO" })).toBeTruthy(); expect(getByRole(document.body, "button", { name: /passkey/ })).toBeTruthy();
});
it("handles unsupported contexts and cancellation without verification, then retries", async () => {
  await mount(); Object.defineProperty(window, "isSecureContext", { configurable: true, value: false }); await click("Sign in with a passkey"); expect(document.body.textContent).toContain("secure connection"); expect(fetch).toHaveBeenCalledTimes(1);
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: true }); replies.push(reply({ challenge: "first" })); startAuthentication.mockRejectedValueOnce(Object.assign(new Error(), { name: "NotAllowedError" })); await click("Sign in with a passkey"); expect(document.body.textContent).toContain("cancelled or timed out"); expect(fetch).toHaveBeenCalledTimes(2);
  replies.push(reply({ challenge: "second" }), reply({ error: "Challenge expired" }, 400)); await click("Sign in with a passkey"); expect(document.body.textContent).toContain("Challenge expired"); expect(startAuthentication).toHaveBeenCalledTimes(2);
});
it("displays server lockout and disables retries", async () => {
  await mount(); replies.push(reply({ error: "Too many attempts", retryAfter: 30 }, 429)); await click("Sign in with a passkey"); expect(document.body.textContent).toContain("Too many attempts"); expect(document.body.querySelector("button[disabled]").disabled).toBe(true);
});
it("redirects only after server success and preserves safe-next", async () => {
  const assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
  window.history.replaceState(null, "", "/login?next=https://evil.test");
  await mount(); replies.push(reply({ challenge: "first" }), reply({ success: false, mfaRequired: true })); await click("Sign in with a passkey"); expect(assign).not.toHaveBeenCalled();
  await fill("Authentication code", "123456"); replies.push(reply({ success: true, method: "totp", backupCodesRemaining: 4 })); await click("Verify"); expect(assign).toHaveBeenCalledWith("/dashboard");
  assign.mockRestore(); window.history.replaceState(null, "", "/login");
});
it("accepts direct server-confirmed passkey success", async () => {
  const assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
  await mount(); replies.push(reply({ challenge: "raw" }), reply({ success: true })); await click("Sign in with a passkey"); expect(assign).toHaveBeenCalledWith("/dashboard"); assign.mockRestore();
});
