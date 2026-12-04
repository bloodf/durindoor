// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import XiaomiMimoAuthModal from "@/shared/components/XiaomiMimoAuthModal.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const AUTO_IMPORT_URL = "/api/oauth/xiaomi-mimo/auto-import";
const LOGIN_START_URL = "/api/oauth/xiaomi-mimo/login/start";
const LOGIN_STATUS_URL = "/api/oauth/xiaomi-mimo/login/status";
const CREDENTIALS_URL = "/api/oauth/xiaomi-mimo/api-key";

const DETECTED = {
  found: true,
  apiKey: "sk-detected",
  uid: "user-42",
  baseUrl: "https://api.xiaomimimo.com/v1",
  mimoPassToken: "pt-1",
  mimoUserId: "u-1",
  mimoCUserId: "c-1",
};

const json = (body, init = {}) => new Response(JSON.stringify(body), { status: 200, ...init });
const raw = (body, init = {}) => new Response(body, init);

let host, root, props, fetchMock, openMock;

const screen = () => document.body.textContent;
const button = (label) => [...document.querySelectorAll("button")].find((node) => node.textContent.includes(label));

// Lets every pending promise chain of the component settle inside act().
async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

// Drives the login poll interval deterministically.
async function advance(ms) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await flush();
}

async function render(next = {}) {
  props = { isOpen: true, onSuccess: vi.fn(), onClose: vi.fn(), ...next };
  if (!root) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  await act(async () => {
    root.render(React.createElement(XiaomiMimoAuthModal, props));
  });
  await flush();
}

async function click(label) {
  const target = button(label);
  expect(target, `button "${label}"`).toBeTruthy();
  await act(async () => {
    target.click();
  });
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  openMock = vi.spyOn(window, "open").mockReturnValue(null);
});

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = null;
  host?.remove();
  host = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Xiaomi MiMo auth modal JSON flows", () => {
  it("detects local Desktop credentials with a bare GET that carries no JSON content type", async () => {
    fetchMock.mockResolvedValueOnce(json(DETECTED));

    await render();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(AUTO_IMPORT_URL);
    expect(init.method).toBeUndefined();
    expect(init.headers).toBeUndefined();
    expect(init.signal).toBeDefined();
    expect(screen()).toContain("Xiaomi MiMo Desktop credentials found!");
    expect(screen()).toContain("UID: user-42");
    expect(screen()).not.toContain("Reading local MiMo Desktop credentials");
  });

  it("keeps the browser-login fallback when detection fails, is malformed or never arrives", async () => {
    fetchMock.mockResolvedValueOnce(json({ found: false, error: "Desktop unavailable" }, { status: 500 }));
    await render();
    expect(screen()).toContain("No local Desktop credentials found");
    expect(screen()).not.toContain("credentials found!");

    await act(async () => root.unmount());
    root = null;
    host.remove();
    host = null;

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(raw("not json"));
    await render();
    expect(screen()).toContain("No local Desktop credentials found");
    expect(screen()).not.toContain("credentials found!");

    await act(async () => root.unmount());
    root = null;
    host.remove();
    host = null;

    fetchMock.mockReset();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await render();
    expect(screen()).toContain("No local Desktop credentials found");
    expect(screen()).not.toContain("credentials found!");
  });

  it("stores the detected credentials and reports the created connection", async () => {
    fetchMock
      .mockResolvedValueOnce(json(DETECTED))
      .mockResolvedValueOnce(json({ success: true, connection: { id: "conn-1", name: "Xiaomi user-42" } }));

    await render();
    await click("Connect with local credentials");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]).toEqual([
      CREDENTIALS_URL,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apiKey: "sk-detected",
          uid: "user-42",
          baseUrl: "https://api.xiaomimimo.com/v1",
          mimoPassToken: "pt-1",
          mimoUserId: "u-1",
          mimoCUserId: "c-1",
        }),
      },
    ]);
    expect(props.onSuccess).toHaveBeenCalledWith({ id: "conn-1", name: "Xiaomi user-42" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("shows the server error on a rejected import, keeps the fixed label for a malformed body and allows a retry", async () => {
    fetchMock
      .mockResolvedValueOnce(json(DETECTED))
      .mockResolvedValueOnce(json({ error: "Invalid key format — expected sk- prefix" }, { status: 400 }))
      .mockResolvedValueOnce(raw("not json"))
      .mockResolvedValueOnce(json({ success: true, connection: { id: "conn-2" } }));

    await render();
    await click("Connect with local credentials");
    expect(screen()).toContain("Invalid key format — expected sk- prefix");
    // The import phase is left, so the operator can retry.
    expect(button("Connect with local credentials")).toBeTruthy();

    await click("Connect with local credentials");
    expect(screen()).toContain("Failed to save credentials");
    expect(props.onSuccess).not.toHaveBeenCalled();

    await click("Connect with local credentials");
    expect(props.onSuccess).toHaveBeenCalledWith({ id: "conn-2" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("does not store a connection when the credential response body is a JSON null", async () => {
    fetchMock
      .mockResolvedValueOnce(json(DETECTED))
      .mockResolvedValueOnce(raw("null"));

    await render();
    await click("Connect with local credentials");

    expect(props.onSuccess).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')).toBeTruthy();
    expect(button("Connect with local credentials")).toBeTruthy();
  });

  it("starts the browser login, polls until the session is done and then stores the session credentials", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ found: false }))
      .mockResolvedValueOnce(json({ success: true, state: "st-1", pageUrl: "/proxy/xiaomi/login?session=st-1", region: "ams" }))
      .mockResolvedValueOnce(json({ status: "pending", region: "ams" }))
      .mockResolvedValueOnce(json({ status: "done", userId: "u-9", passToken: "pt-9", cUserId: "c-9", region: "ams" }))
      .mockResolvedValueOnce(json({ success: true, connection: { id: "conn-9", name: "Xiaomi u-9" } }));

    await render();
    await click("Choose cluster & sign in");
    await click("Europe · Amsterdam");

    expect(fetchMock.mock.calls[1]).toEqual([
      LOGIN_START_URL,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ region: "ams" }),
      },
    ]);
    expect(openMock).toHaveBeenCalledWith(
      "/proxy/xiaomi/login?session=st-1",
      "mimo-session-login",
      "width=500,height=760",
    );
    expect(screen()).toContain("Waiting for login...");

    await advance(2500);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    // The poll is a bare GET: one argument, no JSON content type.
    expect(fetchMock.mock.calls[2]).toHaveLength(1);
    expect(fetchMock.mock.calls[2][0]).toBe(`${LOGIN_STATUS_URL}?state=st-1`);
    expect(screen()).not.toContain("Login session expired");

    await advance(2500);
    expect(fetchMock.mock.calls[4]).toEqual([
      CREDENTIALS_URL,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: "u-9",
          mimoPassToken: "pt-9",
          mimoUserId: "u-9",
          mimoCUserId: "c-9",
          region: "ams",
        }),
      },
    ]);
    expect(props.onSuccess).toHaveBeenCalledWith({ id: "conn-9", name: "Xiaomi u-9" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("reads the expired-session body of a 404 instead of reporting a transport failure", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ found: false }))
      .mockResolvedValueOnce(json({ success: true, state: "st-2", pageUrl: "/proxy/xiaomi/login?session=st-2" }))
      .mockResolvedValueOnce(json({ status: "expired" }, { status: 404 }));

    await render();
    await click("Choose cluster & sign in");
    await click("Singapore");
    await advance(2500);

    expect(screen()).toContain("Login session expired — please retry.");
    expect(screen()).not.toContain("Request failed");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("surfaces a malformed poll body and stops the poll", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ found: false }))
      .mockResolvedValueOnce(json({ success: true, state: "st-3", pageUrl: "/proxy/xiaomi/login?session=st-3" }))
      .mockResolvedValueOnce(raw("<html>gateway error</html>"));

    await render();
    await click("Choose cluster & sign in");
    await click("Russia");
    await advance(2500);

    expect(screen()).toMatch(/json/i);
    expect(props.onSuccess).not.toHaveBeenCalled();

    await advance(10000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("surfaces an empty 204 poll body instead of reading it as an expired session", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ found: false }))
      .mockResolvedValueOnce(json({ success: true, state: "st-5", pageUrl: "/proxy/xiaomi/login?session=st-5" }))
      .mockResolvedValueOnce(raw(null, { status: 204 }));

    await render();
    await click("Choose cluster & sign in");
    await click("China (Mainland)");
    await advance(2500);

    expect(screen()).toMatch(/json/i);
    expect(screen()).not.toContain("Login session expired");
    expect(props.onSuccess).not.toHaveBeenCalled();
  });

  it("fences a stale detection answer that arrives after the modal was reopened", async () => {
    let resolveStale;
    fetchMock
      .mockReturnValueOnce(new Promise((resolve) => { resolveStale = resolve; }))
      .mockResolvedValueOnce(json({ found: false }));

    await render();
    expect(screen()).toContain("Reading local MiMo Desktop credentials");

    await render({ isOpen: false });
    await render({ isOpen: true });
    expect(screen()).toContain("No local Desktop credentials found");

    await act(async () => {
      resolveStale(json(DETECTED));
      await flush();
    });

    expect(screen()).toContain("No local Desktop credentials found");
    expect(screen()).not.toContain("credentials found!");
    expect(props.onSuccess).not.toHaveBeenCalled();
  });

  it("stops the login poll when the modal closes", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ found: false }))
      .mockResolvedValueOnce(json({ success: true, state: "st-4", pageUrl: "/proxy/xiaomi/login?session=st-4" }))
      .mockResolvedValueOnce(json({ status: "pending" }));

    await render();
    await click("Choose cluster & sign in");
    await click("India");
    await advance(2500);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    await render({ isOpen: false });
    await advance(10000);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(props.onSuccess).not.toHaveBeenCalled();
  });
});
