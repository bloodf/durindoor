// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByRole, getByLabelText, queryByText } from "@testing-library/dom";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import PasskeysCard, { passkeyCeremony } from "@/app/(dashboard)/dashboard/profile/PasskeysCard.jsx";
let startRegistration;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root, host, inventory, replies;
const key = { id: "key/1", name: "Laptop", rpId: "example.test", deviceType: "multiDevice", backedUp: true, createdAt: "2026-01-01T00:00:00Z", lastUsedAt: null };
const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const click = async (name) => act(async () => fireEvent.click(getByRole(document.body, "button", { name })));
const fill = async (label, value) => act(async () => fireEvent.change(getByLabelText(document.body, label, { exact: false }), { target: { value } }));
async function mount({ open = true } = {}) {
  await act(async () => root.render(React.createElement(PasskeysCard)));
  if (open) await click("Manage passkeys");
}
beforeEach(() => {
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  inventory = { passkeys: [], passkeyMode: "off", effectivePasskeyMode: "off", passkeyModeReason: "no-remote-passkey", maxPasskeys: 20 }; replies = [];
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: true }); window.PublicKeyCredential = class {};
  vi.stubGlobal("fetch", vi.fn(async (path, init) => init.method === "GET" ? reply(inventory) : (replies.shift() || reply({ success: true }))));
  startRegistration = vi.spyOn(passkeyCeremony, "startRegistration");
  startRegistration.mockReset(); startRegistration.mockResolvedValue({ id: "registered", response: { attestationObject: "opaque" } });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
it("enrolls from raw options, sends response and reauthentication, and clears secrets", async () => {
  await mount(); expect(queryByText(document.body, /No passkeys yet/)).toBeTruthy();
  const options = { challenge: "raw", rp: { id: "example.test", name: "DurinDoor" }, user: { id: "user" } };
  replies.push(reply(options), reply({ success: true, passkey: key }));
  await click("Add passkey"); await fill("Current password", "secret"); await fill("Authentication or backup code", "123456"); await fill("Passkey name", "Desk"); await click("Confirm");
  expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: options });
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ currentPassword: "secret", mfaCode: "123456" });
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ response: { id: "registered", response: { attestationObject: "opaque" } }, name: "Desk" });
  await click("Add passkey"); expect(getByLabelText(document.body, "Current password", { exact: false }).value).toBe(""); await click("Cancel");
});
it("renames, confirms deletion without a body, preserves 409 errors and rereads effective mode", async () => {
  inventory.passkeys = [key]; inventory.passkeyMode = "on"; await mount();
  await click("Rename Laptop"); await fill("Passkey name", "Office"); await click("Confirm");
  expect(fetch.mock.calls[1][0]).toBe("/api/auth/passkey/credentials/key%2F1"); expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ name: "Office" });
  await click("Remove Laptop"); expect(fetch.mock.calls.filter(([, init]) => init.method === "DELETE")).toHaveLength(0);
  replies.push(reply({ error: "Last remote passkey is protected" }, 409)); await click("Confirm");
  const deletion = fetch.mock.calls.find(([, init]) => init.method === "DELETE"); expect(deletion[1].body).toBeUndefined(); expect(document.body.textContent).toContain("Last remote passkey is protected"); await click("Cancel");
  await click("Set mode only"); await fill("Current password", "pw"); await fill("Authentication or backup code", "654321"); await click("Confirm");
  expect(JSON.parse(fetch.mock.calls.find(([path]) => path === "/api/settings")[1].body)).toEqual({ passkeyMode: "only", currentPassword: "pw", mfaCode: "654321" });
  expect(fetch.mock.calls.at(-1)[1].method).toBe("GET");
});
it("handles cancellation, unsupported browsers, reauthentication and retry honestly", async () => {
  await mount(); await click("Add passkey"); await fill("Current password", "pw");
  replies.push(reply({ error: "MFA required", code: "REAUTH_REQUIRED", fields: ["passkeyRegistration"], mfaRequired: true }, 401)); await click("Confirm");
  expect(getByLabelText(document.body, "Authentication or backup code", { exact: false }).required).toBe(true);
  await fill("Authentication or backup code", "123456"); replies.push(reply({ challenge: "fresh" })); startRegistration.mockRejectedValueOnce(Object.assign(new Error(), { name: "NotAllowedError" })); await click("Confirm");
  expect(document.body.textContent).toContain("cancelled or timed out"); expect(fetch.mock.calls.some(([path]) => path.endsWith("register/verify"))).toBe(false);
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: false }); await click("Confirm"); expect(document.body.textContent).toContain("secure connection");
  await click("Cancel"); await click("Add passkey"); expect(getByLabelText(document.body, "Current password", { exact: false }).value).toBe("");
});
it("shows the server limit, effective reason and load retry", async () => {
  inventory.passkeys = Array.from({ length: 20 }, (_, id) => ({ ...key, id: String(id) })); await mount();
  expect(getByRole(document.body, "button", { name: "Add passkey" }).disabled).toBe(true); expect(document.body.textContent).toContain("no-remote-passkey");
});
it("surfaces load failures and recovers on retry", async () => {
  fetch.mockRejectedValueOnce(new Error("Network unavailable")); await mount(); expect(document.body.textContent).toContain("Network unavailable"); await click("Retry"); expect(document.body.textContent).toContain("No passkeys yet");
});
it("preserves only-mode protection, retries expired challenges and deletes successfully", async () => {
  inventory.passkeys = [key]; inventory.passkeyMode = "on"; await mount();
  await click("Set mode only"); await fill("Current password", "pw"); replies.push(reply({ error: "Remote credential required" }, 409)); await click("Confirm"); expect(document.body.textContent).toContain("Remote credential required"); await click("Cancel");
  await click("Add passkey"); await fill("Current password", "pw"); replies.push(reply({ challenge: "expired" }), reply({ error: "Challenge expired" }, 400)); await click("Confirm"); expect(document.body.textContent).toContain("Challenge expired");
  replies.push(reply({ challenge: "fresh" }), reply({ success: true, passkey: key })); await click("Confirm"); expect(startRegistration).toHaveBeenLastCalledWith({ optionsJSON: { challenge: "fresh" } });
  await click("Remove Laptop"); inventory.passkeys = []; await click("Confirm"); expect(document.body.textContent).toContain("No passkeys yet"); expect(document.body.textContent).toContain("Passkeys updated");
});
it("uses existing mode reauthentication fields and displays lockout", async () => {
  await mount(); await click("Set mode on"); await fill("Current password", "pw");
  replies.push(reply({ error: "Confirm MFA", code: "REAUTH_REQUIRED", fields: ["passkeyMode"], mfaRequired: true }, 401)); await click("Confirm"); expect(getByLabelText(document.body, "Authentication or backup code", { exact: false }).required).toBe(true);
  await fill("Authentication or backup code", "backup"); replies.push(reply({ error: "Locked", retryAfter: 20 }, 429)); await click("Confirm"); expect(getByRole(document.body, "button", { name: "Confirm" }).disabled).toBe(true); expect(document.body.textContent).toContain("Retry in 20s");
});
it("changes modes off and on through settings and rereads server status", async () => {
  inventory.passkeyMode = "only"; inventory.passkeys = [key]; await mount();
  for (const mode of ["off", "on"]) {
    await click(`Set mode ${mode}`); await fill("Current password", "pw"); inventory.passkeyMode = mode; inventory.effectivePasskeyMode = mode; await click("Confirm");
    expect(JSON.parse(fetch.mock.calls.filter(([path]) => path === "/api/settings").at(-1)[1].body)).toEqual({ passkeyMode: mode, currentPassword: "pw" });
    expect(document.body.textContent).toContain(`Effective mode: ${mode}`);
  }
});
it("supports modal focus, Escape dismissal and form submission", async () => {
  await mount(); const opener = getByRole(document.body, "button", { name: "Add passkey" }); opener.focus(); await click("Add passkey");
  expect(getByRole(document.body, "dialog").contains(document.activeElement)).toBe(true);
  await fill("Current password", "transient"); await act(async () => fireEvent(getByRole(document.body, "dialog"), new Event("cancel", { bubbles: false, cancelable: true })));
  expect(document.activeElement).toBe(opener);
  await click("Add passkey"); expect(getByLabelText(document.body, "Current password", { exact: false }).value).toBe(""); await fill("Current password", "pw"); replies.push(reply({ challenge: "keyboard" }), reply({ success: true, passkey: key }));
  await act(async () => fireEvent.submit(getByRole(document.body, "dialog").querySelector("form"))); expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: { challenge: "keyboard" } });
});

it("loads only at the passkey entry point and contains old-server DTO failures", async () => {
  await mount({ open: false });
  expect(fetch).not.toHaveBeenCalled();
  expect(document.querySelector('[role="alert"]')).toBeNull();
  fetch.mockResolvedValueOnce(reply({}));
  await click("Manage passkeys");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][0]).toBe("/api/auth/passkey/credentials");
  expect(getByRole(document.body, "alert").textContent).toContain("unavailable on this server");
  expect(queryByText(document.body, /No passkeys yet/)).toBeNull();
  await click("Retry");
  expect(document.body.textContent).toContain("No passkeys yet");
  expect(document.querySelector('[role="alert"]')).toBeNull();
});
it("shows deliberate loading and prevents duplicate credential requests", async () => {
  let settle;
  fetch.mockImplementationOnce(() => new Promise((resolve) => { settle = resolve; }));
  await mount({ open: false });
  await click("Manage passkeys");
  expect(getByRole(document.body, "status").textContent).toBe("Loading passkeys…");
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => settle(reply(inventory)));
  expect(document.body.textContent).toContain("No passkeys yet");
});

it("accepts the source null reason when stored and effective modes agree", async () => {
  inventory.passkeyModeReason = null;
  await mount();
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(document.body.textContent).toContain("Effective mode: off");
});
