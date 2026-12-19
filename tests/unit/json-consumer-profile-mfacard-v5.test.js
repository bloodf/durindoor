// @vitest-environment happy-dom
/**
 * Mounts the real MfaCard over a mocked transport and pins its JSON contract:
 * the request shapes, HTTP versus parse versus network failures, null and empty
 * bodies, the loading cleanup and the enrollment state machine.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";

const MfaCard = (await import("@/app/(dashboard)/dashboard/profile/MfaCard.jsx")).default;

const SETUP_URL = "/api/auth/mfa/setup";
const ENABLE_URL = "/api/auth/mfa/enable";
const DISABLE_URL = "/api/auth/mfa/disable";
const GENERIC_ERROR = "An error occurred. Please try again.";
const SETUP_FAILED = "Failed to start setup";
const PASSWORD = "correct horse";
const SECRET = "JBSWY3DPEHPK3PXP";
const QR = "data:image/png;base64,ZmFrZQ==";
const BACKUP_CODES = ["alpha-one", "beta-two"];

const json = (body, status = 200) => Response.json(body, { status });
const raw = (body, status = 200) => new Response(body, { status });

let host, root, onChanged, transport;

const text = () => document.body.textContent;
const alertText = () => document.querySelector('[role="alert"]')?.textContent ?? "";
const cardButton = (label) => [...host.querySelectorAll("button")].find((el) => el.textContent.includes(label));
const modalButton = (label) => [...(document.querySelector("dialog")?.querySelectorAll("button") ?? [])]
  .find((el) => el.textContent.includes(label));
const passwordField = () => document.querySelector('input[type="password"]');
const codeField = () => [...document.querySelectorAll("input")].find((el) => el.type === "text");
const click = async (element, label) => {
  expect(element, label).toBeTruthy();
  await act(async () => { element.click(); });
};
const fill = async (input, value) => {
  expect(input, "input").toBeTruthy();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const submit = async () => {
  const form = document.querySelector("form");
  expect(form, "form").toBeTruthy();
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
};
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  onChanged = vi.fn();
  transport = vi.fn();
  vi.stubGlobal("fetch", transport);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const render = async (props = {}) => {
  await act(async () => root.render(h(MfaCard, {
    mfaEnabled: false, mfaBackupCodesRemaining: 0, onChanged, ...props,
  })));
};

/** Opens the enrollment wizard and confirms the current password. */
const beginSetup = async () => {
  await click(cardButton("Enable two-factor"), "Enable two-factor");
  await fill(passwordField(), PASSWORD);
  await submit();
};

describe("MFA enrollment JSON flow", () => {
  it("sends the documented setup and enable requests and shows the one-time backup codes", async () => {
    transport
      .mockResolvedValueOnce(json({ secret: SECRET, qrCodeDataUri: QR }))
      .mockResolvedValueOnce(json({ success: true, backupCodes: BACKUP_CODES }));
    await render();
    await beginSetup();

    expect(transport.mock.calls[0]).toEqual([SETUP_URL, {
      headers: { "Content-Type": "application/json" },
      method: "POST",
      body: JSON.stringify({ password: PASSWORD }),
    }]);
    expect(document.querySelector('img[alt="Authenticator QR code"]')?.getAttribute("src")).toBe(QR);
    expect(text()).toContain(SECRET);

    await fill(codeField(), "123456");
    await submit();
    expect(transport.mock.calls[1]).toEqual([ENABLE_URL, {
      headers: { "Content-Type": "application/json" },
      method: "POST",
      body: JSON.stringify({ password: PASSWORD, secret: SECRET, code: "123456" }),
    }]);
    expect(text()).toContain("Save these backup codes now.");
    expect(text()).toContain("alpha-one");
    expect(text()).toContain("beta-two");
    expect(onChanged).toHaveBeenCalledWith({ mfaEnabled: true, mfaBackupCodesRemaining: 2 });
  });

  it.each(["x", "1234567", "12345", "１２３４５６", "123-456", "   "])(
    "blocks malformed setup input locally (case %#)",
    async (value) => {
      transport.mockResolvedValueOnce(json({ secret: SECRET }));
      await render();
      await beginSetup();
      expect(modalButton("Verify and enable").disabled).toBe(true);
      expect(alertText()).toBe("");

      await fill(codeField(), value);
      expect(codeField().value).toBe(value);
      expect(modalButton("Verify and enable").disabled).toBe(true);
      expect(alertText()).toBe("Enter exactly 6 digits (0–9).");
      await submit();
      expect(transport.mock.calls.length).toBe(1);
      expect(onChanged).not.toHaveBeenCalled();
    },
  );

  it("keeps spaces and leading zeros on correction and displays the enable API error", async () => {
    transport
      .mockResolvedValueOnce(json({ secret: SECRET }))
      .mockResolvedValueOnce(json({ error: "Code expired" }, 400));
    await render();
    await beginSetup();
    await fill(codeField(), "1234567");
    const pasted = " 001 234 ";
    await fill(codeField(), pasted);
    expect(alertText()).toBe("");
    expect(modalButton("Verify and enable").disabled).toBe(false);
    await submit();
    expect(JSON.parse(transport.mock.calls[1][1].body).code).toBe(pasted);
    expect(alertText()).toBe("Code expired");
    await fill(codeField(), "123456");
    expect(alertText()).toBe("");
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it("renders the server error for a rejected setup and keeps the wizard on the password step", async () => {
    transport.mockResolvedValueOnce(json({ error: "Invalid password" }, 401));
    await render();
    await beginSetup();

    expect(alertText()).toBe("Invalid password");
    expect(text()).toContain("Confirm your password to generate a new authenticator secret.");
    expect(document.querySelector('img[alt="Authenticator QR code"]')).toBeNull();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("falls back to the fixed label when the error body carries no message", async () => {
    transport.mockResolvedValueOnce(json({}, 500));
    await render();
    await beginSetup();

    expect(alertText()).toBe(SETUP_FAILED);
    expect(text()).toContain("Confirm your password to generate a new authenticator secret.");
  });

  it("treats a null error body as an error instead of a failed enrollment", async () => {
    transport.mockResolvedValueOnce(json(null, 400));
    await render();
    await beginSetup();

    expect(alertText()).toBe(GENERIC_ERROR);
    expect(alertText()).not.toBe(SETUP_FAILED);
    expect(document.querySelector('img[alt="Authenticator QR code"]')).toBeNull();
  });

  it.each([
    ["malformed", () => raw("not json")],
    ["empty", () => raw("")],
    ["null", () => json(null)],
    ["204", () => raw(null, 204)],
    ["205", () => raw(null, 205)],
  ])("rejects a %s setup body without fabricating an enrollment", async (_label, response) => {
    transport.mockResolvedValueOnce(response());
    await render();
    await beginSetup();

    expect(alertText()).toBe(GENERIC_ERROR);
    expect(text()).toContain("Confirm your password to generate a new authenticator secret.");
    expect(document.querySelector('img[alt="Authenticator QR code"]')).toBeNull();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("reports a transport failure as a transport failure", async () => {
    transport.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await render();
    await beginSetup();

    expect(alertText()).toBe(GENERIC_ERROR);
    expect(text()).toContain("Confirm your password to generate a new authenticator secret.");
  });

  it("clears the loading state after a failed request and allows a retry", async () => {
    const pending = deferred();
    transport
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(json({ secret: SECRET, qrCodeDataUri: QR }));
    await render();
    await click(cardButton("Enable two-factor"), "Enable two-factor");
    await fill(passwordField(), PASSWORD);
    await submit();
    expect(modalButton("Continue").disabled).toBe(true);

    await act(async () => pending.resolve(json({ error: "Invalid password" }, 401)));
    expect(alertText()).toBe("Invalid password");
    expect(modalButton("Continue").disabled).toBe(false);

    await submit();
    expect(text()).toContain("Scan this QR code with your authenticator app");
    expect(document.querySelector('img[alt="Authenticator QR code"]')?.getAttribute("src")).toBe(QR);
  });
});

describe("MFA disable JSON flow", () => {
  it("sends the documented disable request and closes the wizard", async () => {
    transport.mockResolvedValueOnce(json({ success: true }));
    await render({ mfaEnabled: true, mfaBackupCodesRemaining: 3 });
    await click(cardButton("Disable two-factor"), "Disable two-factor");
    await fill(passwordField(), PASSWORD);
    await fill(codeField(), "654321");
    await submit();

    expect(transport.mock.calls[0]).toEqual([DISABLE_URL, {
      headers: { "Content-Type": "application/json" },
      method: "POST",
      body: JSON.stringify({ password: PASSWORD, code: "654321" }),
    }]);
    expect(onChanged).toHaveBeenCalledWith({ mfaEnabled: false, mfaBackupCodesRemaining: 0 });
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("keeps the wizard open and the retry detail when the second factor is refused", async () => {
    transport.mockResolvedValueOnce(json({ error: "Invalid code. 2 attempt(s) left before lockout.", remainingBeforeLock: 2 }, 401));
    await render({ mfaEnabled: true, mfaBackupCodesRemaining: 3 });
    await click(cardButton("Disable two-factor"), "Disable two-factor");
    await fill(passwordField(), PASSWORD);
    await fill(codeField(), "000000");
    await submit();

    expect(alertText()).toBe("Invalid code. 2 attempt(s) left before lockout.");
    expect(document.querySelector("dialog")).toBeTruthy();
    expect(modalButton("Disable two-factor").disabled).toBe(false);
    expect(onChanged).not.toHaveBeenCalled();
  });
});
