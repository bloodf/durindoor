// @vitest-environment happy-dom
/**
 * The Kiro social OAuth modal's JSON flow over the shared dashboard JSON
 * client (#2305).
 *
 * The real modal and the real shared client are mounted; only the transport is
 * a synthetic mock, so every assertion below runs through the production
 * consumer: the authorize write that starts the attempt, the poll that waits
 * for the provider, the cancel that releases the server-side flow, and the
 * fence that drops a reply that arrives after the attempt was cancelled.
 *
 * The replies are inert fixtures. No Kiro, Google or GitHub endpoint is
 * contacted, no browser popup is opened for real and no credential is read.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

import KiroSocialOAuthModal from "@/shared/components/KiroSocialOAuthModal.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const AUTHORIZE = "/api/oauth/kiro/social-authorize";
const EXCHANGE = "/api/oauth/kiro/social-exchange";
const CANCEL = "/api/oauth/kiro/cancel";
const JSON_HEADERS = { "Content-Type": "application/json" };
const FLOW_ID = "flow-1";
const STATE = "synthetic-state";
const AUTH_URL = "https://kiro.invalid/authorize?state=synthetic-state";
const USER_CODE = "ABCD-EFGH";
/** The poll interval the authorize reply asks for, in milliseconds. */
const POLL_MS = 1000;

const json = (body, status = 200, statusText = "") => new Response(JSON.stringify(body), { status, statusText });
const text = (body, status = 200, statusText = "") => new Response(body, { status, statusText });
const empty = (status) => new Response(null, { status });
const offline = (message = "Failed to fetch") => () => Promise.reject(new TypeError(message));
const deferred = () => {
  let resolve;
  const promise = new Promise((ok) => { resolve = ok; });
  return { promise, resolve };
};
/** The message the runtime raises for a body that is not JSON. */
const parseFailure = async (body) => text(body).json().then(
  () => { throw new Error("expected an unreadable body"); },
  (error) => error.message,
);

/** The accepted authorize reply that starts a pollable attempt. */
const authorized = (extra = {}) => json({
  flowId: FLOW_ID,
  state: STATE,
  authUrl: AUTH_URL,
  userCode: USER_CODE,
  interval: 1,
  expiresAt: Date.now() + 3_600_000,
  ...extra,
});

let host;
let root;
let queue;
let cancelReply;
let fetchMock;
let onSuccess;
let onClose;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  queue = [];
  cancelReply = () => json({ ok: true });
  fetchMock = vi.fn(async (url) => {
    if (url === CANCEL) return cancelReply();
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
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Run the pending timers and the promise chain they start. */
const settle = async (ms = 0) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
  });
};

const open = async (props = {}) => {
  await act(async () => root.render(React.createElement(KiroSocialOAuthModal, {
    isOpen: true,
    provider: "google",
    onSuccess,
    onClose,
    proxyPoolsReady: true,
    ...props,
  })));
  await settle();
};

/** The modal renders through a portal into the document body. */
const screen = () => document.body.textContent;
const alertText = () => document.querySelector('[role="alert"]')?.textContent ?? null;
const button = (label) => Array.from(document.querySelectorAll("button"))
  .find((node) => node.textContent.trim().includes(label));
const closeButton = () => document.querySelector('button[aria-label="Close"]');
const authUrlField = () => document.querySelector('input[aria-label="Authorization URL"]');
const click = async (node) => { expect(node).toBeTruthy(); await act(async () => { node.click(); }); };
const callsTo = (url) => fetchMock.mock.calls.filter(([target]) => target === url);

describe("the authorize write", () => {
  it("starts the attempt with the provider, the device mode and the proxy selection", async () => {
    queue.push(() => authorized());
    await open();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(AUTHORIZE);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual(JSON_HEADERS);
    expect(JSON.parse(init.body)).toEqual({
      provider: "google",
      mode: "device",
      ownerId: expect.any(String),
      proxyMode: "direct",
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("sends the selected proxy pool instead of the direct selection", async () => {
    queue.push(() => authorized());
    queue.push(() => authorized());
    await open({ proxyPools: [{ id: "pool-1", name: "Pool One", isActive: true }] });

    await click(document.querySelector('[role="combobox"]'));
    const option = Array.from(document.querySelectorAll('[role="option"]'))
      .find((node) => node.textContent.includes("Pool One"));
    await click(option);
    await settle();

    const authorizeCalls = callsTo(AUTHORIZE);
    expect(authorizeCalls).toHaveLength(2);
    expect(JSON.parse(authorizeCalls[1][1].body)).toEqual({
      provider: "google",
      mode: "device",
      ownerId: expect.any(String),
      proxyMode: "strict-pool",
      proxyPoolId: "pool-1",
    });
  });

  it("shows the initializing state until the attempt starts", async () => {
    const pending = deferred();
    queue.push(() => pending.promise);
    await open();

    expect(screen()).toContain("Initializing…");
    expect(screen()).not.toContain("Waiting for authorization…");

    await act(async () => { pending.resolve(authorized()); });
    await settle();

    expect(screen()).not.toContain("Initializing…");
    expect(screen()).toContain("Waiting for authorization…");
  });

  it("shows the authorization URL and the user code of the started attempt", async () => {
    queue.push(() => authorized());
    await open();

    expect(authUrlField()?.value).toBe(AUTH_URL);
    expect(screen()).toContain(USER_CODE);
    expect(alertText()).toBeNull();
  });

  it.each([
    ["the server's error", () => json({ error: "Kiro is unavailable" }, 502), "Kiro is unavailable"],
    ["a body without an error", () => json({}, 500), "Failed to initialize Kiro authentication"],
    ["a JSON null body", () => json(null, 500), "Cannot read properties of null (reading 'error')"],
    ["an unreadable body", () => text("<html>bad gateway</html>", 502), "Failed to initialize Kiro authentication"],
    ["an empty body", () => empty(502), "Failed to initialize Kiro authentication"],
  ])("reports %s of a rejected attempt", async (_label, reply, message) => {
    queue.push(reply);
    await open();

    expect(alertText()).toBe(message);
    expect(screen()).toContain("Connection failed");
    expect(screen()).not.toContain("Waiting for authorization…");
  });

  it("keeps the null-body failure of an accepted reply instead of inventing a flow", async () => {
    queue.push(() => json(null));
    await open();

    expect(alertText()).toBe("Cannot read properties of null (reading 'flowId')");
    expect(screen()).not.toContain("Waiting for authorization…");
  });

  it("reports an accepted reply the client cannot read", async () => {
    queue.push(() => text("<html>not json</html>"));
    await open();

    expect(alertText()).toBe("Failed to initialize Kiro authentication");
    expect(screen()).not.toContain("Waiting for authorization…");
  });

  it("reports an accepted reply without a flow id and state as an incomplete flow", async () => {
    queue.push(() => json({ authUrl: AUTH_URL, state: STATE }));
    await open();

    expect(alertText()).toBe("OAuth server returned an incomplete flow");
    expect(screen()).not.toContain("Waiting for authorization…");
  });

  it("reports a transport failure with its own message", async () => {
    queue.push(offline());
    await open();

    expect(alertText()).toBe("Failed to fetch");
    expect(screen()).not.toContain("Waiting for authorization…");
  });

  it("starts a new attempt when the operator retries", async () => {
    queue.push(() => json({ error: "Kiro is unavailable" }, 502));
    await open();
    expect(alertText()).toBe("Kiro is unavailable");

    queue.push(() => authorized());
    await click(button("Try again"));
    await settle();

    expect(alertText()).toBeNull();
    expect(screen()).toContain("Waiting for authorization…");
    expect(callsTo(AUTHORIZE)).toHaveLength(2);
  });
});

describe("the poll", () => {
  it("waits for the provider with the flow id and the state of the attempt", async () => {
    queue.push(() => authorized());
    queue.push(() => json({ pending: true }));
    await open();
    await settle(POLL_MS);

    const exchangeCalls = callsTo(EXCHANGE);
    expect(exchangeCalls).toHaveLength(1);
    const [url, init] = exchangeCalls[0];
    expect(url).toBe(EXCHANGE);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual(JSON_HEADERS);
    expect(JSON.parse(init.body)).toEqual({ flowId: FLOW_ID, state: STATE });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("keeps polling while the provider has not answered", async () => {
    queue.push(() => authorized());
    queue.push(() => json({ pending: true }));
    queue.push(() => json({ pending: true }));
    await open();

    await settle(POLL_MS);
    expect(callsTo(EXCHANGE)).toHaveLength(1);
    await settle(POLL_MS);
    expect(callsTo(EXCHANGE)).toHaveLength(2);
    expect(alertText()).toBeNull();
  });

  it("slows the poll down when the provider asks for it", async () => {
    queue.push(() => authorized());
    queue.push(() => json({ pending: true, error: "slow_down" }));
    await open();

    await settle(POLL_MS);
    expect(callsTo(EXCHANGE)).toHaveLength(1);
    await settle(POLL_MS);
    expect(callsTo(EXCHANGE)).toHaveLength(1);
    await settle(5000);
    expect(callsTo(EXCHANGE)).toHaveLength(2);
  });

  it("settles the attempt when the exchange succeeds", async () => {
    queue.push(() => authorized());
    queue.push(() => json({ success: true }));
    await open();
    await settle(POLL_MS);

    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(screen()).toContain("Connected successfully");
    expect(alertText()).toBeNull();
  });

  it.each([
    ["the server's error", () => json({ error: "The code was already used" }, 400), "The code was already used"],
    ["a body without an error", () => json({}, 502), "Authentication failed"],
    ["a JSON null body", () => json(null, 400), "Cannot read properties of null (reading 'error')"],
  ])("reports %s of a rejected exchange", async (_label, reply, message) => {
    queue.push(() => authorized());
    queue.push(reply);
    await open();
    await settle(POLL_MS);

    expect(alertText()).toBe(message);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen()).toContain("Connection failed");
  });

  it("surfaces the parse failure of an unreadable poll reply", async () => {
    const message = await parseFailure("<html>not json</html>");
    queue.push(() => authorized());
    queue.push(() => text("<html>not json</html>"));
    await open();
    await settle(POLL_MS);

    expect(alertText()).toBe(message);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("reports an exchange reply that carries neither success nor pending", async () => {
    queue.push(() => authorized());
    queue.push(() => json({}));
    await open();
    await settle(POLL_MS);

    expect(alertText()).toBe("Authentication failed");
    expect(onSuccess).not.toHaveBeenCalled();
  });
});

describe("the cancel write", () => {
  it("releases the server-side flow when the dialog is closed", async () => {
    queue.push(() => authorized());
    await open();

    await click(closeButton());
    await settle();

    const cancelCalls = callsTo(CANCEL);
    expect(cancelCalls).toHaveLength(1);
    const [url, init] = cancelCalls[0];
    expect(url).toBe(CANCEL);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual(JSON_HEADERS);
    expect(JSON.parse(init.body)).toEqual({ flowId: FLOW_ID, state: STATE });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps a failing cancel out of the dialog", async () => {
    queue.push(() => authorized());
    cancelReply = offline();
    await open();

    await click(closeButton());
    await settle();

    expect(callsTo(CANCEL)).toHaveLength(1);
    expect(alertText()).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("the stale reply fence", () => {
  it("drops an authorize reply that arrives after the dialog was closed", async () => {
    const pending = deferred();
    queue.push(() => pending.promise);
    await open();

    await click(closeButton());
    await settle();
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => { pending.resolve(authorized()); });
    await settle();

    expect(screen()).not.toContain("Waiting for authorization…");
    expect(screen()).not.toContain("Connected successfully");
    expect(alertText()).toBeNull();
  });

  it("drops a poll reply that arrives after the attempt was cancelled", async () => {
    const pending = deferred();
    queue.push(() => authorized());
    queue.push(() => pending.promise);
    await open();
    await settle(POLL_MS);
    expect(callsTo(EXCHANGE)).toHaveLength(1);

    await click(closeButton());
    await settle();

    await act(async () => { pending.resolve(json({ success: true })); });
    await settle();

    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen()).not.toContain("Connected successfully");
    expect(alertText()).toBeNull();
  });
});

/**
 * The manual callback step is internal state the modal keeps for a pasted
 * callback URL. Nothing in the device flow switches to it, so the test moves
 * the real modal's own `step` state hook from "polling" to "input" and then
 * drives the real form: the pasted URL, the Connect button and the exchange.
 */
const enterManualStep = async () => {
  const field = authUrlField();
  expect(field).toBeTruthy();
  const fiberKey = Object.keys(field).find((key) => key.startsWith("__reactFiber$"));
  let fiber = field[fiberKey];
  while (fiber && fiber.type !== KiroSocialOAuthModal) fiber = fiber.return;
  expect(fiber).toBeTruthy();
  let hook = fiber.memoizedState;
  while (hook && hook.memoizedState !== "polling") hook = hook.next;
  expect(hook?.queue?.dispatch).toBeTypeOf("function");
  await act(async () => { hook.queue.dispatch("input"); });
  expect(screen()).toContain("2. Paste callback URL");
};

const pasteCallback = async (value) => {
  const input = document.querySelector('input[placeholder^="kiro://"]');
  expect(input).toBeTruthy();
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  await act(async () => {
    setValue.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const CALLBACK_URL = `kiro://kiro.kiroAgent/authenticate-success?code=synthetic-code&state=${STATE}`;

describe("the manual callback", () => {
  const submitManual = async (reply) => {
    queue.push(() => authorized());
    await open();
    await enterManualStep();
    await pasteCallback(CALLBACK_URL);
    queue.push(reply);
    await click(button("Connect"));
    await settle();
  };

  it("exchanges the pasted code with the flow id and the state", async () => {
    await submitManual(() => json({ success: true }));

    const exchangeCalls = callsTo(EXCHANGE);
    expect(exchangeCalls).toHaveLength(1);
    expect(JSON.parse(exchangeCalls[0][1].body)).toEqual({ code: "synthetic-code", state: STATE, flowId: FLOW_ID });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(screen()).toContain("Connected successfully");
  });

  it.each([
    ["the server's error", () => json({ error: "Invalid authorization code" }, 400), "Invalid authorization code"],
    ["a body without an error", () => json({}, 502), "Authentication failed"],
    ["a JSON null body", () => json(null, 400), "Cannot read properties of null (reading 'error')"],
    ["a malformed HTML body", () => text("<html>bad gateway</html>", 502, "Bad Gateway"), "Authentication failed"],
    ["an empty body", () => empty(502), "Authentication failed"],
  ])("reports %s of a rejected manual exchange", async (_label, reply, message) => {
    await submitManual(reply);

    expect(alertText()).toBe(message);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen()).toContain("Connection failed");
  });

  it("accepts an unreadable accepted reply like the old tolerant read", async () => {
    await submitManual(() => text("<html>ok</html>"));

    expect(alertText()).toBeNull();
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });
});
