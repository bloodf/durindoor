// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"disableIframePageLoading":true}}
// Regression coverage for the shared JSON client migration of the web-login
// modal. Every response below is an inert synthetic one: no network, listener,
// provider or credential access happens in this file, and the iframe transport
// spies keep accidental external requests fail-closed.
import React, { act } from "react";
import http from "node:http";
import https from "node:https";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebLoginModal from "@/shared/components/WebLoginModal.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root;
let container;
let routes;
const props = {
  isOpen: true,
  provider: "grok-web",
  providerName: "Grok Web",
  initialName: "Personal account",
  onClose: vi.fn(),
  onSuccess: vi.fn(),
};
const render = (element) => act(async () => root.render(element));
const button = (label) => Array.from(document.body.querySelectorAll("button")).find((node) => node.textContent.includes(label));
const click = (label) => act(async () => button(label).click());
const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(2000); });
const alertText = () => document.body.querySelector('[role="alert"]')?.textContent ?? "";
const callFor = (action) => fetch.mock.calls.find(([url]) => String(url).endsWith(`/${action}`));
const callsFor = (action) => fetch.mock.calls.filter(([url]) => String(url).endsWith(`/${action}`));

const jsonResponse = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { "Content-Type": "application/json" },
});
const rawResponse = (text, status = 200) => new Response(text, {
  status,
  headers: { "Content-Type": "application/json" },
});
const emptyResponse = (status = 204) => new Response(null, { status });

beforeEach(() => {
  vi.useFakeTimers();
  for (const transport of [http, https]) {
    vi.spyOn(transport, "request").mockImplementation(() => { throw new Error("Unexpected external iframe transport"); });
  }
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  props.onClose.mockClear();
  props.onSuccess.mockClear();
  routes = {
    start: () => jsonResponse({ pageUrl: "https://login.gateway.example/__web_login/bootstrap?grant=iframe" }),
    status: () => jsonResponse({ provider: "grok-web", captured: [], ready: false }),
    popup: () => jsonResponse({ pageUrl: "https://login.gateway.example/__web_login/bootstrap?grant=popup" }),
    finish: () => jsonResponse({ id: "connection-1", provider: "grok-web", name: "Personal account" }),
    cancel: () => jsonResponse({ cancelled: true }),
  };
  vi.stubGlobal("fetch", vi.fn(async (url) => {
    const action = String(url).split("/").pop();
    const handler = routes[action];
    if (!handler) throw new Error(`Unexpected web-login request: ${url}`);
    return handler();
  }));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  try {
    expect(http.request).not.toHaveBeenCalled();
    expect(https.request).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
  }
});

describe("web login modal JSON transport", () => {
  it("reads status as a bare GET and mutates through JSON POSTs", async () => {
    await render(React.createElement(WebLoginModal, props));

    const [startUrl, startInit] = callFor("start");
    expect(startUrl).toBe("/api/providers/web-login/start");
    expect(startInit.method).toBe("POST");
    expect(startInit.headers["Content-Type"]).toBe("application/json");
    expect(startInit.body).toBe(JSON.stringify({ provider: "grok-web" }));
    expect(startInit.keepalive).toBe(false);

    routes.status = () => jsonResponse({ provider: "grok-web", captured: ["sso"], ready: true });
    await tick();

    const [statusUrl, statusInit] = callFor("status");
    expect(statusUrl).toBe("/api/providers/web-login/status");
    // The read stays bare: no JSON content type, no body, no cached response.
    expect(statusInit.method).toBeUndefined();
    expect(statusInit.headers).toBeUndefined();
    expect(statusInit.body).toBeUndefined();
    expect(statusInit.cache).toBe("no-store");

    expect(document.body.textContent).toContain("Captured cookies: sso");
    await click("Save connection");

    const [finishUrl, finishInit] = callFor("finish");
    expect(finishUrl).toBe("/api/providers/web-login/finish");
    expect(finishInit.method).toBe("POST");
    expect(finishInit.headers["Content-Type"]).toBe("application/json");
    expect(finishInit.body).toBe(JSON.stringify({ provider: "grok-web", name: "Personal account" }));
    expect(props.onSuccess).toHaveBeenCalledWith({ id: "connection-1", provider: "grok-web", name: "Personal account" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("renders the parsed error payload of a rejected request", async () => {
    routes.status = () => jsonResponse({ error: "Login session expired or belongs to another operator" }, 403);
    await render(React.createElement(WebLoginModal, props));
    await tick();
    expect(alertText()).toBe("Login session expired or belongs to another operator");
    expect(button("Save connection").disabled).toBe(true);
    expect(document.body.textContent).not.toContain("Ready to save.");
  });

  it("keeps the fixed label when a rejected payload carries no error field", async () => {
    routes.status = () => jsonResponse({ detail: "session expired" }, 500);
    await render(React.createElement(WebLoginModal, props));
    await tick();
    // The transport status text must not replace the module's own label.
    expect(alertText()).toBe("Web login request failed.");
    expect(button("Save connection").disabled).toBe(true);
  });

  it("surfaces a malformed JSON body instead of an empty success", async () => {
    routes.status = () => rawResponse('{"provider":', 200);
    await render(React.createElement(WebLoginModal, props));
    await tick();
    expect(alertText()).toMatch(/JSON/i);
    expect(alertText()).not.toBe("Web login request failed.");
    expect(document.body.textContent).not.toContain("Ready to save.");
    expect(button("Save connection").disabled).toBe(true);
  });

  it("does not mask a JSON null body as an empty status", async () => {
    routes.status = () => jsonResponse(null, 200);
    await render(React.createElement(WebLoginModal, props));
    await tick();
    expect(alertText()).toMatch(/null/i);
    expect(alertText()).toMatch(/provider/i);
    expect(document.body.textContent).not.toContain("Ready to save.");
    expect(button("Save connection").disabled).toBe(true);
  });

  it("treats an empty 204 status body as a failed read", async () => {
    routes.status = () => emptyResponse(204);
    await render(React.createElement(WebLoginModal, props));
    await tick();
    expect(alertText()).toMatch(/JSON/i);
    expect(document.body.textContent).not.toContain("Ready to save.");
    expect(button("Save connection").disabled).toBe(true);
  });

  it("cancels the session on unmount and ignores a late status response", async () => {
    let releaseStatus;
    const pending = new Promise((resolve) => { releaseStatus = resolve; });
    routes.status = () => pending.then(() => jsonResponse({ provider: "grok-web", captured: ["sso"], ready: true }));
    await render(React.createElement(WebLoginModal, props));
    await tick();
    expect(callsFor("status")).toHaveLength(1);

    await render(null);

    const [cancelUrl, cancelInit] = callFor("cancel");
    expect(cancelUrl).toBe("/api/providers/web-login/cancel");
    expect(cancelInit.method).toBe("POST");
    expect(cancelInit.keepalive).toBe(true);
    expect(cancelInit.body).toBe(JSON.stringify({ provider: "grok-web" }));

    releaseStatus();
    await act(async () => { await Promise.resolve(); });
    await tick();
    // The stale response must neither repaint the modal nor restart the poll.
    expect(callsFor("status")).toHaveLength(1);
  });

  it("clears the saving state after a rejected save and keeps the session", async () => {
    routes.status = () => jsonResponse({ provider: "grok-web", captured: ["sso"], ready: true });
    routes.finish = () => jsonResponse({ error: "Sign-in is not ready" }, 409);
    await render(React.createElement(WebLoginModal, props));
    await tick();
    await click("Save connection");
    expect(alertText()).toBe("Sign-in is not ready");
    expect(props.onSuccess).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
    // Loading cleanup: the save button is usable again after the rejection.
    expect(button("Save connection").disabled).toBe(false);

    const polls = callsFor("status").length;
    await tick();
    expect(callsFor("status")).toHaveLength(polls + 1);
  });

  it("requests the popup grant through the migrated POST and closes the popup on failure", async () => {
    const popup = { opener: window, document: document.implementation.createHTMLDocument(), location: { replace: vi.fn() }, close: vi.fn() };
    vi.spyOn(window, "open").mockImplementation(() => popup);
    routes.popup = () => jsonResponse({ error: "Provider mismatch" }, 400);
    await render(React.createElement(WebLoginModal, props));
    await click("Open in popup");
    const [popupUrl, popupInit] = callFor("popup");
    expect(popupUrl).toBe("/api/providers/web-login/popup");
    expect(popupInit.method).toBe("POST");
    expect(popupInit.headers["Content-Type"]).toBe("application/json");
    expect(popupInit.body).toBe(JSON.stringify({ provider: "grok-web" }));
    expect(popup.close).toHaveBeenCalled();
    expect(popup.location.replace).not.toHaveBeenCalled();
    expect(alertText()).toBe("Provider mismatch");
  });

  it("keeps every migrated call same-origin, credential-free and the isolated page sandboxed", async () => {
    await render(React.createElement(WebLoginModal, props));
    await tick();

    // The alternate-origin login page keeps its own isolation contract.
    const iframe = document.body.querySelector("iframe");
    expect(iframe.src).toBe("https://login.gateway.example/__web_login/bootstrap?grant=iframe");
    expect(iframe.getAttribute("sandbox")).toBe("allow-forms allow-scripts allow-same-origin allow-popups");
    expect(iframe.getAttribute("referrerpolicy")).toBe("no-referrer");

    await render(React.createElement(WebLoginModal, { ...props, isOpen: false }));

    expect(fetch.mock.calls.length).toBeGreaterThan(0);
    for (const [url, init] of fetch.mock.calls) {
      expect(String(url).startsWith("/api/providers/web-login/")).toBe(true);
      // Default same-origin cookie scope, never a widened credential mode.
      expect(init?.credentials).toBeUndefined();
      expect(init?.headers?.Authorization).toBeUndefined();
      expect(init?.headers?.["X-Api-Key"]).toBeUndefined();
      expect(String(init?.body ?? "")).not.toMatch(/cookie|apikey|secret|token/i);
    }
  });
});
