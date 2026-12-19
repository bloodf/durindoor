// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByLabelText, getByRole, queryByRole } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LoginPage, { passkeyCeremony } from "../../src/app/login/page.js";
import { post } from "../../src/shared/utils/api.js";

// Pass-through spy: the real helper runs, only its calls are recorded.
vi.mock("../../src/shared/utils/api.js", async (original) => {
  const actual = await original();
  return { ...actual, post: vi.fn(actual.post) };
});
vi.mock("@/shared/ui/login/durinDoorBackdrop.js", () => ({ startDurinDoorBackdrop: () => ({ destroy() {} }) }));

const FALLBACK = "Passkey sign-in failed. Please try again.";
const GENERIC = "An error occurred. Please try again.";
const PASSKEY = "Sign in with a passkey";
const STATUS = { hasPassword: true, passwordAvailable: true, passkeyAvailable: true, passkeyMode: "on" };

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const raw = (body, status = 200) => new Response(body, { status });
const parseMessage = async (body) => (await raw(body).json().then(() => null, (e) => e)).message;
const text = () => document.body.textContent;
const button = (name) => getByRole(document.body, "button", { name });
const click = (name) => act(async () => fireEvent.click(button(name)));
const fill = (label, value) => act(async () => fireEvent.change(getByLabelText(document.body, label, { exact: false }), { target: { value } }));

let root, host, replies, assign, ceremony, statusReply;
const mount = () => act(async () => root.render(React.createElement(LoginPage)));

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  replies = [];
  statusReply = async () => json(STATUS);
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
  window.PublicKeyCredential = class {};
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (String(url).endsWith("/api/auth/status")) return statusReply(url, init);
    const next = replies.shift();
    if (next instanceof Error) throw next;
    return next;
  }));
  assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
  ceremony = vi.spyOn(passkeyCeremony, "startAuthentication").mockResolvedValue({ id: "synthetic" });
  vi.mocked(post).mockClear();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("passkey JSON transport", () => {
  it("sends both steps through the shared helper with the original request shape", async () => {
    await mount();
    replies.push(json({ challenge: "synthetic" }), json({ success: true }));
    await click(PASSKEY);

    const init = (body) => ({ signal: expect.any(AbortSignal), method: "POST", headers: { "Content-Type": "application/json" }, body });
    expect(fetch.mock.calls.slice(1)).toEqual([
      ["/api/auth/passkey/login/options", init("{}")],
      ["/api/auth/passkey/login/verify", init('{"response":{"id":"synthetic"}}')],
    ]);
    expect(vi.mocked(post).mock.calls.map(([url]) => url)).toEqual([
      "/api/auth/passkey/login/options",
      "/api/auth/passkey/login/verify",
    ]);
    expect(ceremony).toHaveBeenCalledWith({ optionsJSON: { challenge: "synthetic" } });
    expect(assign).toHaveBeenCalledWith("/dashboard");
  });

  it.each([
    ["malformed success", "<html>", 200],
    ["malformed rejection", "<html>", 502],
    ["empty success", "", 200],
    ["empty rejection", "", 500],
    ["204", null, 204],
    ["205", null, 205],
  ])("rejects a %s options body with the parse error, then allows a retry", async (_name, body, status) => {
    const message = await parseMessage(body);
    await mount();
    replies.push(raw(body, status));
    await click(PASSKEY);

    expect(message).toBeTruthy();
    expect(text()).toContain(message);
    expect(ceremony).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    expect(button(PASSKEY).disabled).toBe(false);

    replies.push(json({ challenge: "retry" }), json({ success: true }));
    await click(PASSKEY);
    expect(assign).toHaveBeenCalledWith("/dashboard");
  });

  it("never turns a malformed verify body into success", async () => {
    await mount();
    replies.push(json({ challenge: "synthetic" }), raw("{", 200));
    await click(PASSKEY);

    expect(text()).toContain(await parseMessage("{"));
    expect(assign).not.toHaveBeenCalled();
  });

  it.each([
    [200, "mfaRequired"],
    [400, "retryAfter"],
  ])("keeps a literal null body (HTTP %i) distinct from an empty object", async (status, property) => {
    await mount();
    replies.push(json({ challenge: "synthetic" }), json(null, status));
    await click(PASSKEY);

    expect(text()).toContain(`reading '${property}'`);
    expect(assign).not.toHaveBeenCalled();
  });

  it("uses the server error, else the fixed label, and surfaces network failures", async () => {
    await mount();
    replies.push(json({ error: "Challenge expired" }, 400));
    await click(PASSKEY);
    expect(text()).toContain("Challenge expired");

    replies.push(json({}, 500));
    await click(PASSKEY);
    expect(text()).toContain(FALLBACK);

    replies.push(new TypeError("synthetic network failure"));
    await click(PASSKEY);
    expect(text()).toContain("synthetic network failure");

    replies.push(new DOMException("synthetic abort", "AbortError"));
    await click(PASSKEY);
    expect(text()).toContain("synthetic abort");
    expect(assign).not.toHaveBeenCalled();
    expect(ceremony).not.toHaveBeenCalled();
  });

  it("honors retryAfter from a rate-limited response", async () => {
    await mount();
    replies.push(json({ error: "Too many attempts", retryAfter: 30 }, 429));
    await click(PASSKEY);

    expect(text()).toContain("Too many attempts");
    expect(host.querySelector("button[disabled]")).not.toBeNull();
  });
});

describe("residual raw calls keep their contracts", () => {
  it.each([
    ["non-JSON rejection", () => raw("<html>", 502), "Invalid password", false],
    ["literal null rejection", () => json(null, 401), GENERIC, false],
    ["non-JSON success", () => raw("", 200), null, true],
  ])("password login: %s", async (_name, reply, message, navigates) => {
    await mount();
    await fill("Password", "synthetic");
    replies.push(reply());
    await click("Login");

    if (message) expect(text()).toContain(message);
    expect(assign).toHaveBeenCalledTimes(navigates ? 1 : 0);
  });

  it("MFA keeps the field error for a non-JSON rejection", async () => {
    await mount();
    await fill("Password", "synthetic");
    replies.push(json({ mfaRequired: true }));
    await click("Login");
    await fill("Authentication code", "000000");
    replies.push(raw("<html>", 502));
    await click("Verify");

    expect(text()).toContain("Invalid code");
    expect(assign).not.toHaveBeenCalled();
  });

  it("status applies a body that arrives after the 5s header deadline", async () => {
    vi.useFakeTimers();
    let release, signal;
    statusReply = async (_url, init) => {
      signal = init.signal;
      return { ok: true, status: 200, json: () => new Promise((resolve) => { release = resolve; }) };
    };
    await mount();
    await act(async () => vi.advanceTimersByTimeAsync(6000));

    expect(signal.aborted).toBe(false);
    expect(queryByRole(document.body, "button", { name: PASSKEY })).toBeNull();
    await act(async () => release(STATUS));
    expect(button(PASSKEY)).toBeTruthy();
  });
});

describe("sign-in pending states", () => {
  it("blocks duplicate and competing submits, then focuses the failed field", async () => {
    let resolve;
    replies.push(new Promise((done) => { resolve = done; }));
    await mount();
    await fill("Password", "synthetic");
    const form = host.querySelector("form");
    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(button(PASSKEY).disabled).toBe(true);
    expect(button(PASSKEY).hasAttribute("aria-busy")).toBe(false);
    expect(button("Login").getAttribute("aria-busy")).toBe("true");
    await act(async () => resolve(json({ error: "Try again" }, 401)));
    expect(button("Login").disabled).toBe(false);
    expect(document.activeElement).toBe(host.querySelector("#dashboard-password"));
    expect(host.querySelectorAll('[role="alert"]')).toHaveLength(1);
  });

  it("holds the submit guard during navigation and releases it on page restore", async () => {
    await mount();
    await fill("Password", "synthetic");
    replies.push(json({ success: true }));
    await click("Login");
    await act(async () => fireEvent.submit(host.querySelector("form")));
    expect(assign).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(button("Login").disabled).toBe(true);
    await act(async () => window.dispatchEvent(new Event("pageshow")));
    expect(button("Login").disabled).toBe(false);
  });

  it("does not mark the password invalid after a cancelled passkey", async () => {
    await mount();
    replies.push(json({ challenge: "synthetic" }));
    ceremony.mockRejectedValueOnce(new DOMException("Cancelled", "NotAllowedError"));
    await click(PASSKEY);
    expect(host.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(host.querySelector("#dashboard-password").hasAttribute("aria-invalid")).toBe(false);
    expect(document.activeElement).toBe(button(PASSKEY));
  });

  it("keeps a timed-out successful response body from triggering navigation", async () => {
    const controller = new AbortController();
    await mount();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    await fill("Password", "synthetic");
    replies.push({ ok: true, json: async () => { controller.abort(); throw controller.signal.reason; } });
    await click("Login");
    expect(assign).not.toHaveBeenCalled();
    expect(text()).toContain(GENERIC);
    expect(button("Login").disabled).toBe(false);
  });
});
