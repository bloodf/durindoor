// @vitest-environment happy-dom
/**
 * HeaderMenu's shutdown request over the shared JSON client.
 *
 * The menu is mounted over an inert synthetic fetch: no real shutdown route is
 * ever contacted. The shared client settles on the response headers for every
 * status and never reads the body, so a stalled body cannot keep the
 * confirmation dialog open. The request stays bodyless and headerless on the
 * wire, and the catch-all keeps success, HTTP failure and transport failure on
 * the same final state.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const theme = vi.hoisted(() => ({ toggleTheme: vi.fn(), setTheme: vi.fn() }));

vi.mock("@/shared/hooks/useTheme", () => ({
  useTheme: () => ({
    theme: "light",
    setTheme: theme.setTheme,
    toggleTheme: theme.toggleTheme,
    isDark: false
  })
}));
vi.mock("@/shared/components/ChangelogModal", () => ({ default: () => null }));

import HeaderMenu from "@/shared/components/HeaderMenu.js";
import api from "@/shared/utils/api";

const SHUTDOWN = "/api/version/shutdown";
// The pending confirm label uses a horizontal ellipsis.
const PENDING_LABEL = "Closing\u2026";

let host;
let root;
let fetchMock;
let onLogout;
let originalShowModal;
let originalClose;

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

// A response whose body never settles: the client must not wait on it.
const stalledResponse = (ok, status, statusText) => {
  const json = vi.fn(() => new Promise(() => {}));
  return { response: { ok, status, statusText, json }, json };
};

const menuToggle = () => host.querySelector('button[aria-label="Open application menu"]');
const menuItem = (label) => [...host.querySelectorAll("button")]
  .find((node) => node.querySelector(".flex-1")?.textContent === label);
const dialog = () => document.querySelector("dialog");
const dialogButtons = () => [...document.querySelectorAll("dialog footer button")];
const confirmButton = () => dialogButtons()
  .find((node) => node.textContent === "Close" || node.textContent === PENDING_LABEL);
const cancelButton = () => dialogButtons().find((node) => node.textContent === "Cancel");

async function mount() {
  await act(async () => { root.render(React.createElement(HeaderMenu, { onLogout })); });
  await flush();
}

async function openMenu() {
  await act(async () => { menuToggle().click(); });
  await flush();
}

async function openShutdownDialog() {
  await openMenu();
  await act(async () => { menuItem("Shutdown").click(); });
  await flush();
}

async function confirmShutdown() {
  await act(async () => { confirmButton().click(); });
  await flush();
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.spyOn(console, "error").mockImplementation(() => {});
  // Native dialog opening is emulated; the production Modal owns dismissal.
  originalShowModal = HTMLDialogElement.prototype.showModal;
  originalClose = HTMLDialogElement.prototype.close;
  HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function close() { this.removeAttribute("open"); };
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  onLogout = vi.fn();
  theme.toggleTheme.mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("HeaderMenu shutdown request", () => {
  it("sends one bodyless, headerless POST through the shared client", async () => {
    const post = vi.spyOn(api, "post");
    fetchMock.mockResolvedValue(stalledResponse(true, 200, "OK").response);
    await mount();
    await openShutdownDialog();
    await confirmShutdown();

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(SHUTDOWN, undefined, {
      defaultHeaders: false,
      skipSuccessBody: true,
      skipErrorBody: true
    });
    // The wire stays a bare POST: no body, no headers, no JSON content type.
    expect(fetchMock.mock.calls).toEqual([[SHUTDOWN, { method: "POST" }]]);
    const [, init] = fetchMock.mock.calls[0];
    expect(init.body).toBeUndefined();
    expect(init.headers).toBeUndefined();
  });

  it("settles on the headers of a stalled 200 and closes the dialog", async () => {
    const { response, json } = stalledResponse(true, 200, "OK");
    fetchMock.mockResolvedValue(response);
    await mount();
    await openShutdownDialog();
    await confirmShutdown();

    expect(json).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    // The pending flag is cleared, so a reopened dialog is not stuck pending.
    await openShutdownDialog();
    expect(confirmButton().textContent).toBe("Close");
    expect(confirmButton().disabled).toBe(false);
  });

  it("settles on the headers of a stalled 503 and closes the dialog", async () => {
    const { response, json } = stalledResponse(false, 503, "Service Unavailable");
    fetchMock.mockResolvedValue(response);
    await mount();
    await openShutdownDialog();
    await confirmShutdown();

    // The error status never reads the body, and the failure stays swallowed.
    expect(json).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    await openShutdownDialog();
    expect(confirmButton().textContent).toBe("Close");
    expect(confirmButton().disabled).toBe(false);
  });

  it("closes the dialog after a transport failure", async () => {
    fetchMock.mockRejectedValue(new TypeError("synthetic network down"));
    await mount();
    await openShutdownDialog();
    await confirmShutdown();

    expect(fetchMock.mock.calls).toEqual([[SHUTDOWN, { method: "POST" }]]);
    expect(console.error).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    await openShutdownDialog();
    expect(confirmButton().textContent).toBe("Close");
    expect(confirmButton().disabled).toBe(false);
  });

  it("stays pending until the headers arrive and closes the dialog after they do", async () => {
    let resolveHeaders;
    fetchMock.mockImplementation(() => new Promise((resolve) => { resolveHeaders = resolve; }));
    await mount();
    await openShutdownDialog();
    await confirmShutdown();

    // Pending before the headers arrive: the request is in flight.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(dialog()).not.toBeNull();
    expect(confirmButton().textContent).toBe(PENDING_LABEL);
    expect(confirmButton().disabled).toBe(true);

    await act(async () => { resolveHeaders(stalledResponse(true, 200, "OK").response); });
    await flush();

    expect(dialog()).toBeNull();
    await openShutdownDialog();
    expect(confirmButton().textContent).toBe("Close");
    expect(confirmButton().disabled).toBe(false);
  });
});

describe("HeaderMenu menu behavior", () => {
  it("keeps the menu, theme, outside click and logout actions", async () => {
    await mount();
    expect(menuItem("Shutdown")).toBeUndefined();

    await openMenu();
    expect(menuItem("Shutdown")).toBeTruthy();

    // An outside click closes the menu.
    await act(async () => { document.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
    await flush();
    expect(menuItem("Shutdown")).toBeUndefined();

    // The theme toggles and the menu closes.
    await openMenu();
    await act(async () => { menuItem("Theme").click(); });
    await flush();
    expect(theme.toggleTheme).toHaveBeenCalledTimes(1);
    expect(menuItem("Theme")).toBeUndefined();

    // Logout runs and the menu closes.
    await openMenu();
    await act(async () => { menuItem("Logout").click(); });
    await flush();
    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(menuItem("Logout")).toBeUndefined();
  });

  it("cancels the shutdown confirmation without sending a request", async () => {
    await mount();
    await openShutdownDialog();
    expect(dialog()).not.toBeNull();

    await act(async () => { cancelButton().click(); });
    await flush();

    expect(dialog()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
