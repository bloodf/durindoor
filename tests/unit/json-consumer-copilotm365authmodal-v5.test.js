// @vitest-environment happy-dom
/**
 * Microsoft 365 Copilot native sign-in over the shared JSON client (#2305).
 *
 * The real dialog, the real shared client and the real modal are mounted; only
 * the transport is a synthetic mock, so every assertion below runs through the
 * production consumer. The dialog keeps its own contracts: the server-side PKCE
 * attempt (auth URL, state, flow id), the pasted native-client callback, the
 * fixed error labels, the masked one-time credential and the generation fence
 * that drops a stale response.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CopilotM365AuthModal, { M365_NATIVE_CALLBACK } from "../../src/shared/components/CopilotM365AuthModal.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const AUTHORIZE = "/api/oauth/copilot-m365-web/authorize";
const EXCHANGE = "/api/oauth/copilot-m365-web/exchange";
const JSON_HEADERS = { "Content-Type": "application/json" };
const AUTH_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize?client_id=11111111-1111-4111-8111-111111111111&challenge=synthetic";
const PREPARED = { authUrl: AUTH_URL, state: "synthetic-state", flowId: "flow-1" };
const CALLBACK = `${M365_NATIVE_CALLBACK}?code=synthetic-code&state=synthetic-state`;

/** Synthetic replies. Bodies are inert; no provider or Microsoft endpoint is contacted. */
const jsonReply = (body, status = 200, statusText = "") => () => Promise.resolve(new Response(JSON.stringify(body), { status, statusText }));
const textReply = (body, status = 200, statusText = "") => () => Promise.resolve(new Response(body, { status, statusText }));
const emptyReply = (status = 204) => () => Promise.resolve(new Response(null, { status }));
const offline = (message = "Failed to fetch") => () => Promise.reject(new TypeError(message));
const aborted = () => () => Promise.reject(new DOMException("The operation was aborted.", "AbortError"));
const deferred = () => {
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
};

let host, root, queue, fetchMock, onSuccess, onClose;

beforeEach(() => {
  queue = [];
  fetchMock = vi.fn(async (url) => {
    const next = queue.shift();
    if (!next) throw new Error(`unexpected request: ${url}`);
    return next();
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function () { this.setAttribute("open", ""); });
  vi.spyOn(HTMLDialogElement.prototype, "close").mockImplementation(function () { this.removeAttribute("open"); });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  onSuccess = vi.fn();
  onClose = vi.fn();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const button = (label) => [...document.body.querySelectorAll("button")].find((node) => node.textContent.includes(label));
const click = async (label) => { await act(async () => { button(label).click(); }); await settle(); };
/** The dialog's own close control, the cancel path that stays available while a request is in flight. */
const closeDialog = async () => {
  await act(async () => { document.body.querySelector('button[aria-label="Close"]').click(); });
  await settle();
};
const alertText = () => document.body.querySelector('[role="alert"]')?.textContent ?? null;
const signInLink = () => document.body.querySelector('a[href^="https://login.microsoftonline.com/"]');
const callbackField = () => document.body.querySelector("input");
const calls = (url) => fetchMock.mock.calls.filter(([target]) => target === url);

/** The masked one-time credential: the native-client request URL the user copied. */
const typeCallback = async (value) => {
  const field = callbackField();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
};

async function mount(props = {}) {
  await act(async () => {
    root.render(React.createElement(CopilotM365AuthModal, {
      isOpen: true,
      providerInfo: { name: "Microsoft 365 Copilot" },
      onSuccess,
      onClose,
      ...props,
    }));
  });
  await settle();
}

/** Mount and complete the prepare step, so the pasted-callback step is reachable. */
async function startFlow() {
  queue.push(jsonReply(PREPARED));
  await mount();
  await click("Start sign-in");
}

describe("m365 sign-in preparation request", () => {
  it("posts the authorize request as JSON and renders the prepared attempt", async () => {
    queue.push(jsonReply(PREPARED));
    await mount();
    await click("Start sign-in");

    expect(calls(AUTHORIZE)).toEqual([[AUTHORIZE, { method: "POST", headers: JSON_HEADERS, body: "{}" }]]);
    expect(signInLink()?.getAttribute("href")).toBe(AUTH_URL);
    expect(document.body.textContent).toContain("Network log");
    expect(alertText()).toBeNull();
    // The PKCE verifier stays on the server: the browser request carries no secret.
    expect(JSON.stringify(calls(AUTHORIZE))).not.toMatch(/verifier/i);
  });

  it("sends the connection id when the dialog reconnects an existing connection", async () => {
    queue.push(jsonReply(PREPARED));
    await mount({ connectionId: "conn-1" });
    await click("Start sign-in");

    expect(calls(AUTHORIZE)).toEqual([[AUTHORIZE, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ connectionId: "conn-1" }) }]]);
  });

  it("keeps the dialog busy while the request is pending and clears the busy state after it", async () => {
    const pending = deferred();
    queue.push(() => pending.promise);
    await mount();
    await click("Start sign-in");

    expect(button("Start sign-in").disabled).toBe(true);
    expect(button("Start sign-in").getAttribute("aria-busy")).toBe("true");
    expect(signInLink()).toBeNull();

    await act(async () => { pending.resolve(new Response(JSON.stringify(PREPARED), { status: 200 })); });
    await settle();

    expect(signInLink()?.getAttribute("href")).toBe(AUTH_URL);
    expect(button("Start sign-in")).toBeUndefined();
  });

  it("allows a retry after a refused preparation and clears the stale error", async () => {
    queue.push(jsonReply({ error: "Microsoft refused the attempt" }, 400), jsonReply(PREPARED));
    await mount();
    await click("Start sign-in");

    expect(alertText()).toBe("Microsoft refused the attempt");
    expect(signInLink()).toBeNull();
    expect(button("Start sign-in").disabled).toBe(false);

    await click("Start sign-in");

    expect(alertText()).toBeNull();
    expect(signInLink()?.getAttribute("href")).toBe(AUTH_URL);
    expect(calls(AUTHORIZE)).toHaveLength(2);
  });
});

describe("m365 sign-in preparation failures", () => {
  it.each([
    ["a string error", jsonReply({ error: "Microsoft refused the attempt" }, 400), "Microsoft refused the attempt"],
    ["a nested error message", jsonReply({ error: { message: "The attempt is no longer valid" } }, 409), "The attempt is no longer valid"],
    ["a body without an error", jsonReply({}, 500, "Internal Server Error"), "Request failed (500)"],
    ["a malformed body", textReply("<html>bad gateway</html>", 502, "Bad Gateway"), "Request failed (502)"],
    ["an empty body", textReply("", 503, "Service Unavailable"), "Request failed (503)"],
    ["a JSON null body", jsonReply(null, 500, "Internal Server Error"), "Request failed (500)"],
  ])("shows the server feedback for %s and keeps the dialog usable", async (_label, reply, message) => {
    queue.push(reply);
    await mount();
    await click("Start sign-in");

    expect(alertText()).toBe(message);
    expect(signInLink()).toBeNull();
    expect(button("Start sign-in").disabled).toBe(false);
  });

  it.each([
    ["a network failure", offline(), "Failed to fetch"],
    ["an abort", aborted(), "The operation was aborted."],
  ])("surfaces %s with its own message", async (_label, reply, message) => {
    queue.push(reply);
    await mount();
    await click("Start sign-in");

    expect(alertText()).toBe(message);
    expect(signInLink()).toBeNull();
    expect(button("Start sign-in").disabled).toBe(false);
  });

  it.each([
    ["a malformed body", textReply("not json", 200)],
    ["an empty body", textReply("", 200)],
    ["a 204", emptyReply(204)],
    ["a 205", emptyReply(205)],
    ["a JSON null body", jsonReply(null)],
    ["a body without an attempt", jsonReply({})],
    ["a body without a state", jsonReply({ authUrl: AUTH_URL })],
    ["a body without a flow id", jsonReply({ authUrl: AUTH_URL, state: "synthetic-state" })],
  ])("refuses to prepare a sign-in from %s instead of inventing an attempt", async (_label, reply) => {
    queue.push(reply);
    await mount();
    await click("Start sign-in");

    expect(alertText()).toBe("Sign-in could not be prepared");
    expect(signInLink()).toBeNull();
    expect(button("Start sign-in").disabled).toBe(false);
  });
});

describe("m365 callback exchange request", () => {
  it("exchanges the pasted callback with the attempt state and flow id", async () => {
    await startFlow();
    queue.push(jsonReply({ connection: { id: "conn-1" } }));
    await typeCallback(CALLBACK);
    await click("Connect");

    expect(calls(EXCHANGE)).toEqual([[EXCHANGE, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ code: CALLBACK, state: "synthetic-state", flowId: "flow-1" }),
    }]]);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(signInLink()).toBeNull();
  });

  it("keeps the one-time credential masked and out of the rendered dialog", async () => {
    await startFlow();
    await typeCallback(CALLBACK);

    const field = callbackField();
    expect(field.getAttribute("type")).toBe("password");
    expect(field.getAttribute("autocomplete")).toBe("off");
    expect(document.body.textContent).not.toContain("synthetic-code");
  });

  it("refuses a callback that is not the native-client request URL and sends nothing", async () => {
    await startFlow();
    await typeCallback(`${M365_NATIVE_CALLBACK}?code=synthetic-code#fragment`);
    await click("Connect");

    expect(alertText()).toBe("Paste the full request URL that starts with the Microsoft native-client address");
    expect(calls(EXCHANGE)).toHaveLength(0);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(signInLink()?.getAttribute("href")).toBe(AUTH_URL);
  });

  it.each([
    ["a string error", jsonReply({ error: "The code was already used" }, 400), "The code was already used"],
    ["a nested error message", jsonReply({ error: { message: "The attempt expired" } }, 410), "The attempt expired"],
    ["a body without an error", jsonReply({}, 500, "Internal Server Error"), "Request failed (500)"],
    ["a malformed body", textReply("<html>", 502, "Bad Gateway"), "Request failed (502)"],
  ])("reports %s, keeps the attempt and does not sign in", async (_label, reply, message) => {
    await startFlow();
    queue.push(reply);
    await typeCallback(CALLBACK);
    await click("Connect");

    expect(alertText()).toBe(message);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(signInLink()?.getAttribute("href")).toBe(AUTH_URL);
    expect(button("Connect").disabled).toBe(false);
  });

  it("surfaces a transport failure of the exchange without signing in", async () => {
    await startFlow();
    queue.push(offline());
    await typeCallback(CALLBACK);
    await click("Connect");

    expect(alertText()).toBe("Failed to fetch");
    expect(onSuccess).not.toHaveBeenCalled();
    expect(signInLink()?.getAttribute("href")).toBe(AUTH_URL);
    expect(button("Connect").disabled).toBe(false);
  });
});

describe("m365 stale response fence", () => {
  it("drops a preparation response that arrives after the dialog was cancelled", async () => {
    const pending = deferred();
    queue.push(() => pending.promise);
    await mount();
    await click("Start sign-in");
    expect(button("Start sign-in").disabled).toBe(true);

    await click("Cancel");
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => { pending.resolve(new Response(JSON.stringify(PREPARED), { status: 200 })); });
    await settle();

    expect(signInLink()).toBeNull();
    expect(alertText()).toBeNull();
    expect(button("Start sign-in").disabled).toBe(false);
  });

  it("drops an exchange response that arrives after the dialog was closed", async () => {
    await startFlow();
    const pending = deferred();
    queue.push(() => pending.promise);
    await typeCallback(CALLBACK);
    await click("Connect");
    expect(button("Connect").disabled).toBe(true);
    // The attempt itself cannot be reset while the exchange is in flight.
    expect(button("Start over").disabled).toBe(true);

    await closeDialog();
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => { pending.resolve(new Response(JSON.stringify({ connection: { id: "conn-1" } }), { status: 200 })); });
    await settle();

    expect(onSuccess).not.toHaveBeenCalled();
    expect(signInLink()).toBeNull();
    expect(alertText()).toBeNull();
    expect(button("Start sign-in").disabled).toBe(false);
  });
});
