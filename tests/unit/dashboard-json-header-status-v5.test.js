// @vitest-environment happy-dom
/** Dashboard Header auth status read: the mounted Header over a mocked fetch and the real api client. */
import React, { StrictMode, act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));
vi.mock("next/link", () => ({ default: ({ href, children, ...props }) => React.createElement("a", { href, ...props }, children) }));
vi.mock("@/shared/components/HeaderMenu", () => ({
  default: ({ onLogout }) => React.createElement("button", { type: "button", "data-logout": true, onClick: onLogout }, "Logout"),
}));
vi.mock("@/shared/components/HeaderLanguage", () => ({ default: () => null }));
vi.mock("@/shared/components/ThemeToggle", () => ({ default: () => null }));

import Header from "../../src/shared/components/Header.js";

const STATUS_CALL = ["/api/auth/status", { cache: "no-store" }];
const LOGOUT_CALL = ["/api/auth/logout", { method: "POST" }];

let host;
let root;
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
const oidc = (fields) => ({ loginMethod: "OIDC", ...fields });
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const badge = () => [...host.querySelectorAll("span")].find((node) => node.textContent === "OIDC")?.parentElement;
const badgeName = () => badge()?.querySelector("span.truncate")?.textContent;

async function mount(fetchImpl, { strict = false } = {}) {
  const fetchMock = vi.fn(fetchImpl);
  vi.stubGlobal("fetch", fetchMock);
  const header = React.createElement(Header, { showMenuButton: false });
  await act(async () => { root.render(strict ? React.createElement(StrictMode, null, header) : header); });
  await flush();
  return fetchMock;
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.spyOn(console, "error").mockImplementation(() => {});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Header auth status read", () => {
  it.each([
    ["displayName", { displayName: "Ada", oidcName: "other", oidcEmail: "other@example.test" }, "Ada"],
    ["oidcName", { displayName: "", oidcName: "Grace", oidcEmail: "other@example.test" }, "Grace"],
    ["oidcEmail", { oidcName: null, oidcEmail: "ada@example.test" }, "ada@example.test"],
  ])("sends one no-store GET without extra headers and names the OIDC user from %s", async (_field, fields, name) => {
    const fetchMock = await mount(async () => reply(oidc(fields)));

    expect(fetchMock.mock.calls).toEqual([STATUS_CALL]);
    expect(badgeName()).toBe(name);
  });

  it("keeps the badge hidden for a non-OIDC login", async () => {
    await mount(async () => reply({ displayName: "Password user", loginMethod: "Password" }));

    expect(badge()).toBeUndefined();
    expect(host.textContent).not.toContain("Password user");
  });

  it.each([401, 500])("never reads or renders the body of a %i response", async (status) => {
    const json = vi.fn(async () => oidc({ displayName: "leaked", error: "secret upstream detail" }));
    await mount(async () => ({ ok: false, status, statusText: "secret status", json }));

    expect(json).not.toHaveBeenCalled();
    expect(badge()).toBeUndefined();
    expect(host.textContent).not.toMatch(/leaked|secret/);
  });

  it.each([
    ["a network failure", async () => { throw new TypeError("offline"); }],
    ["a malformed body", async () => new Response("<html>nope", { status: 200 })],
    ["an empty body", async () => new Response("", { status: 200 })],
    ["a JSON null body", async () => new Response("null", { status: 200 })],
  ])("stays usable and hides the badge after %s", async (_label, fetchImpl) => {
    await mount(fetchImpl);

    expect(badge()).toBeUndefined();
    expect(host.querySelector("[data-logout]")).toBeTruthy();
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each([204, 205])("still parses a %i response and hides the badge when there is nothing to parse", async (status) => {
    const json = vi.fn(async () => { throw new SyntaxError("Unexpected end of JSON input"); });
    await mount(async () => ({ ok: true, status, statusText: "", json }));

    expect(json).toHaveBeenCalledTimes(1);
    expect(badge()).toBeUndefined();
  });

  it("drops a stale response that resolves after its effect was cleaned up", async () => {
    const pending = [];
    await mount(() => new Promise((resolve) => pending.push(resolve)), { strict: true });
    expect(pending).toHaveLength(2);

    await act(async () => { pending[1](reply(oidc({ displayName: "current" }))); });
    await flush();
    await act(async () => { pending[0](reply(oidc({ displayName: "stale" }))); });
    await flush();

    expect(badgeName()).toBe("current");
  });

  it("does not let a stale failure clear the current identity", async () => {
    const pending = [];
    await mount(() => new Promise((resolve, reject) => pending.push({ resolve, reject })), { strict: true });

    await act(async () => { pending[1].resolve(reply(oidc({ displayName: "current" }))); });
    await flush();
    await act(async () => { pending[0].reject(new TypeError("offline")); });
    await flush();

    expect(badgeName()).toBe("current");
  });
});

describe("Header logout (status-only residual)", () => {
  let assign;

  async function logout(logoutImpl) {
    assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    const fetchMock = await mount(async (url) => (url === LOGOUT_CALL[0] ? logoutImpl() : reply({})));
    await act(async () => { host.querySelector("[data-logout]").click(); });
    await flush();
    expect(fetchMock.mock.calls).toEqual([STATUS_CALL, LOGOUT_CALL]);
  }

  it("redirects on an OK status without waiting on or reading the body", async () => {
    const json = vi.fn(() => new Promise(() => {}));
    await logout(async () => ({ ok: true, status: 200, json }));

    expect(assign.mock.calls).toEqual([["/login"]]);
    expect(json).not.toHaveBeenCalled();
  });

  it("stays on the page for a rejected logout", async () => {
    await logout(async () => reply({ error: "no" }, 500));

    expect(assign).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it("reports a network failure under the fixed label", async () => {
    const failure = new TypeError("offline");
    await logout(async () => { throw failure; });

    expect(assign).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith("Failed to logout:", failure);
  });
});

describe("Header logout controls", () => {
  let assign;

  /**
   * A real response whose body stream never ends: only the headers can settle
   * it, so a client that waits for the body would hang here.
   */
  const stalled = (status = 200) =>
    new Response(new ReadableStream({ start() { /* the stream stays open */ } }), { status });

  async function logout(logoutImpl) {
    assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    const fetchMock = await mount(async (url) => (url === LOGOUT_CALL[0] ? logoutImpl() : reply({})));
    await act(async () => { host.querySelector("[data-logout]").click(); });
    await flush();
    expect(fetchMock.mock.calls).toEqual([STATUS_CALL, LOGOUT_CALL]);
    return fetchMock;
  }

  it("sends a bodyless, header-free POST", async () => {
    const fetchMock = await logout(async () => stalled(200));

    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("/api/auth/logout");
    expect(init).toEqual({ method: "POST" });
    expect(init.body).toBeUndefined();
    expect(init.headers).toBeUndefined();
  });

  it("redirects without waiting on a success body that never ends", async () => {
    await logout(async () => stalled(200));

    expect(assign.mock.calls).toEqual([["/login"]]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("never reads the body of a rejected logout and stays silent", async () => {
    const json = vi.fn(() => new Promise(() => {}));
    await logout(async () => ({ ok: false, status: 500, statusText: "Server Error", json }));

    expect(json).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each([401, 403, 500])("treats a %i logout answer as a silent HTTP failure", async (status) => {
    await logout(async () => stalled(status));

    expect(assign).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it("keeps the base path in the login redirect", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "/gateway");
    await logout(async () => stalled(200));

    expect(assign.mock.calls).toEqual([["/gateway/login"]]);
  });

  it("reports a transport failure that carries no numeric HTTP status", async () => {
    const failure = Object.assign(new TypeError("network down"), { status: "ECONNRESET" });
    await logout(async () => { throw failure; });

    expect(assign).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith("Failed to logout:", failure);
  });
});
