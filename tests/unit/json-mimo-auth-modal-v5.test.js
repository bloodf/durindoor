// @vitest-environment happy-dom
/**
 * The Xiaomi MiMo auth modal's four same-origin JSON calls, driven through the
 * mounted modal over the real shared JSON client and an inert synthetic
 * transport: no network, browser, provider or live credential is involved, and
 * every reply below is a locally constructed Response. The transport, the
 * timers and the login popup are all stubbed, so nothing leaves the process.
 *
 * Each flow asserts the request the shared client sends and what the operator
 * sees when the reply is accepted, rejected, null, empty or unreadable.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

import XiaomiMimoAuthModal from "@/shared/components/XiaomiMimoAuthModal.js";
import api from "@/shared/utils/api.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const AUTO_IMPORT = "/api/oauth/xiaomi-mimo/auto-import";
const API_KEY = "/api/oauth/xiaomi-mimo/api-key";
const LOGIN_START = "/api/oauth/xiaomi-mimo/login/start";
const LOGIN_STATUS = "/api/oauth/xiaomi-mimo/login/status";

const POLL_MS = 2500;
const LOGIN_TIMEOUT_MS = 14 * 60 * 1000;
const POPUP_NAME = "mimo-session-login";
const POPUP_FEATURES = "width=500,height=760";
const SAVE_LABEL = "Failed to save credentials";
const START_LABEL = "Failed to start login";
const SESSION_LABEL = "Login session expired — please retry.";

/** Synthetic values only: no live account, host or credential is involved. */
const FOUND = {
  found: true,
  apiKey: "fixture-desktop-key",
  uid: "fixture-uid",
  baseUrl: "https://mimo.fixture.invalid",
  mimoPassToken: "fixture-desktop-pass",
  mimoUserId: "fixture-desktop-user",
  mimoCUserId: "fixture-desktop-c-user",
};
const MINIMAL_FOUND = { found: true, apiKey: FOUND.apiKey, uid: FOUND.uid, baseUrl: FOUND.baseUrl };
const PAGE_URL = "https://login.fixture.invalid/authorize";
const STATE = "fixture state/1";
const SESSION = { pageUrl: PAGE_URL, state: STATE };
const CONNECTION = { id: "fixture-connection", provider: "xiaomi-mimo" };
const DONE = {
  status: "done",
  passToken: "fixture-login-pass",
  userId: "fixture-login-user",
  cUserId: "fixture-login-c-user",
  region: "ams",
};

const json = (value, status = 200) => () => new Response(JSON.stringify(value), { status });
const raw = (body, status = 200) => () => new Response(body, { status });
const offline = () => Promise.reject(new TypeError("Failed to fetch"));
/** Replies `response.json()` cannot turn into a value. */
const UNREADABLE = {
  malformed: raw("<html>", 200),
  empty: raw("", 200),
  noContent: raw(null, 204),
  resetContent: raw(null, 205),
};

/** The message the transport raises for a body that is not JSON. */
const parseFailure = (body, status) => new Response(body, { status }).json().then(
  () => { throw new Error("expected an unreadable body"); },
  (error) => error.message,
);
let unreadable;
beforeAll(async () => {
  unreadable = {
    malformed: await parseFailure("<html>", 200),
    empty: await parseFailure("", 200),
    noContent: await parseFailure(null, 204),
    resetContent: await parseFailure(null, 205),
  };
});
/** An expectation row carries a literal message or a key into the parse failures. */
const shown = (expected) => (typeof expected === "object" ? unreadable[expected.unreadable] : expected);

const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug"];

let container;
let root;
let mounted;
let fetchMock;
let routes;
let onSuccess;
let onClose;
let popup;

const render = (isOpen) => act(async () => root.render(React.createElement(XiaomiMimoAuthModal, { isOpen, onSuccess, onClose })));
const settle = () => act(async () => {
  for (let round = 0; round < 3; round += 1) await vi.advanceTimersByTimeAsync(0);
});
const open = async () => {
  await render(true);
  await settle();
};
const unmount = async () => {
  if (!mounted) return;
  mounted = false;
  await act(async () => root.unmount());
};
const pollOnce = async () => {
  await act(async () => { await vi.advanceTimersByTimeAsync(POLL_MS); });
  await settle();
};
/** The modal renders through a portal into document.body. */
const button = (label) => [...document.querySelectorAll("button")].find((node) => node.textContent.includes(label));
const click = async (label) => {
  await act(async () => button(label).click());
  await settle();
};
const text = () => document.body.textContent;
const alertText = () => document.querySelector('[role="alert"]')?.textContent ?? null;
const calls = (url) => fetchMock.mock.calls.filter(([target]) => String(target).startsWith(url));
const jsonPost = (body) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const bodyOf = (index) => JSON.parse(fetchMock.mock.calls[index][1].body);

/** Browser login: no local credentials, then the Singapore cluster. */
const signIn = async (cluster = "Singapore") => {
  routes[AUTO_IMPORT] = json({ found: false });
  await open();
  await click("Choose cluster & sign in");
  await click(cluster);
};

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  mounted = true;
  onSuccess = vi.fn();
  onClose = vi.fn();
  popup = { closed: false, close: vi.fn() };
  routes = {
    [AUTO_IMPORT]: json({ found: false }),
    [API_KEY]: json({ success: true, connection: CONNECTION }),
    [LOGIN_START]: json(SESSION),
    [LOGIN_STATUS]: json({ status: "pending" }),
  };
  fetchMock = vi.fn(async (url) => {
    const target = String(url);
    const handler = routes[target] ?? routes[target.split("?")[0]];
    if (!handler) throw new Error(`Unexpected request: ${target}`);
    return handler();
  });
  vi.stubGlobal("fetch", fetchMock);
  // Call-through spies: the real shared client still performs every request.
  vi.spyOn(api, "get");
  vi.spyOn(api, "post");
  vi.spyOn(window, "open").mockReturnValue(popup);
  vi.spyOn(AbortSignal, "timeout");
  for (const method of CONSOLE_METHODS) vi.spyOn(console, method).mockImplementation(() => {});
});

afterEach(async () => {
  await unmount();
  container.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("XiaomiMimoAuthModal auto-import probe", () => {
  it("reads the probe as a bare same-origin GET with the unchanged timeout signal", async () => {
    await open();

    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.get).toHaveBeenCalledWith(AUTO_IMPORT, {
      defaultHeaders: false,
      strictJson: true,
      parseEmptyJson: true,
      signal: expect.any(AbortSignal),
    });
    expect(fetchMock.mock.calls).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(AUTO_IMPORT);
    // No method, no JSON content type, no body: only the timeout signal.
    expect(Object.keys(init)).toEqual(["signal"]);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.signal.aborted).toBe(false);
    expect(AbortSignal.timeout).toHaveBeenCalledWith(5000);
    expect(text()).toContain("No local Desktop credentials found");
  });

  it("routes all four calls through the shared JSON client", async () => {
    routes[AUTO_IMPORT] = json(FOUND);
    await open();
    await click("Connect with local credentials");

    await render(false);
    await settle();
    routes[AUTO_IMPORT] = json({ found: false });
    await open();
    await click("Choose cluster & sign in");
    await click("Singapore");
    routes[LOGIN_STATUS] = json(DONE);
    await pollOnce();

    expect(api.get.mock.calls.map(([url]) => url)).toEqual([
      AUTO_IMPORT,
      AUTO_IMPORT,
      `${LOGIN_STATUS}?state=${encodeURIComponent(STATE)}`,
    ]);
    expect(api.post.mock.calls.map(([url]) => url)).toEqual([API_KEY, LOGIN_START, API_KEY]);
    // Nothing bypasses the client: it owns every transport call.
    expect(fetchMock.mock.calls).toHaveLength(api.get.mock.calls.length + api.post.mock.calls.length);
    // Each call keeps its own parsing contract.
    expect(api.get.mock.calls[0][1]).toMatchObject({ defaultHeaders: false, strictJson: true, parseEmptyJson: true });
    expect(api.post.mock.calls[0][2]).toEqual({ jsonParseFallback: {}, parseEmptyJson: true });
    expect(api.post.mock.calls[1][2]).toEqual({ strictJson: true, parseEmptyJson: true });
    expect(api.get.mock.calls[2][1]).toEqual({ defaultHeaders: false, strictJson: true, parseEmptyJson: true });
  });

  it("offers the detected Desktop credentials and posts the exact payload", async () => {
    routes[AUTO_IMPORT] = json(FOUND);
    await open();

    expect(text()).toContain("Xiaomi MiMo Desktop credentials found!");
    expect(text()).toContain(`UID: ${FOUND.uid}`);

    await click("Connect with local credentials");

    expect(api.post).toHaveBeenCalledWith(API_KEY, {
      apiKey: FOUND.apiKey,
      uid: FOUND.uid,
      baseUrl: FOUND.baseUrl,
      mimoPassToken: FOUND.mimoPassToken,
      mimoUserId: FOUND.mimoUserId,
      mimoCUserId: FOUND.mimoCUserId,
    }, { jsonParseFallback: {}, parseEmptyJson: true });
    expect(fetchMock.mock.calls[1]).toEqual([API_KEY, jsonPost({
      apiKey: FOUND.apiKey,
      uid: FOUND.uid,
      baseUrl: FOUND.baseUrl,
      mimoPassToken: FOUND.mimoPassToken,
      mimoUserId: FOUND.mimoUserId,
      mimoCUserId: FOUND.mimoCUserId,
    })]);
    expect(onSuccess).toHaveBeenCalledWith(CONNECTION);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("sends null for every optional Desktop field the probe did not return", async () => {
    routes[AUTO_IMPORT] = json(MINIMAL_FOUND);
    await open();
    await click("Connect with local credentials");

    expect(bodyOf(1)).toEqual({
      apiKey: FOUND.apiKey,
      uid: FOUND.uid,
      baseUrl: FOUND.baseUrl,
      mimoPassToken: null,
      mimoUserId: null,
      mimoCUserId: null,
    });
  });

  it("uses the parsed body of a rejected probe as the detection payload", async () => {
    routes[AUTO_IMPORT] = json(FOUND, 500);
    await open();

    expect(text()).toContain("Xiaomi MiMo Desktop credentials found!");
    await click("Connect with local credentials");
    expect(bodyOf(1).apiKey).toBe(FOUND.apiKey);
  });

  it("keeps a rejected probe that carries no key on the browser-login screen", async () => {
    routes[AUTO_IMPORT] = json({ found: false, error: "Desktop not installed" }, 500);
    await open();

    expect(text()).toContain("No local Desktop credentials found");
    expect(alertText()).toBeNull();
    expect(calls(API_KEY)).toHaveLength(0);
  });

  it.each([
    ["a malformed body", UNREADABLE.malformed],
    ["a malformed rejection", raw("<html>", 500)],
    ["an empty body", UNREADABLE.empty],
    ["a 204 reply", UNREADABLE.noContent],
    ["a 205 reply", UNREADABLE.resetContent],
    ["a JSON null body", json(null)],
    ["a JSON null rejection", json(null, 500)],
    ["a transport failure", offline],
  ])("treats %s as no local credentials", async (_name, probe) => {
    routes[AUTO_IMPORT] = probe;
    await open();

    expect(text()).toContain("No local Desktop credentials found");
    expect(alertText()).toBeNull();
    expect(calls(API_KEY)).toHaveLength(0);
  });

  it("ignores a late probe reply once the modal has closed", async () => {
    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    routes[AUTO_IMPORT] = () => pending.then(() => new Response(JSON.stringify(FOUND), { status: 200 }));
    await render(true);
    await settle();
    expect(text()).toContain("Reading local MiMo Desktop credentials...");

    await render(false);
    await settle();
    release();
    await settle();

    expect(text()).not.toContain(FOUND.uid);
    expect(calls(AUTO_IMPORT)).toHaveLength(1);
    expect(calls(API_KEY)).toHaveLength(0);
  });

  it("clears the detected credentials when the modal closes", async () => {
    routes[AUTO_IMPORT] = json(FOUND);
    routes[API_KEY] = json({ error: "Desktop key expired" }, 400);
    await open();
    await click("Connect with local credentials");
    expect(alertText()).toBe("Desktop key expired");

    await render(false);
    await settle();
    expect(text()).not.toContain("Desktop key expired");
    expect(text()).not.toContain(FOUND.uid);

    routes[AUTO_IMPORT] = () => new Promise(() => {});
    await open();
    expect(text()).toContain("Reading local MiMo Desktop credentials...");
    expect(alertText()).toBeNull();
    expect(calls(API_KEY)).toHaveLength(1);
  });
});

describe("XiaomiMimoAuthModal credential save", () => {
  const saveWith = async (response) => {
    routes[AUTO_IMPORT] = json(FOUND);
    routes[API_KEY] = response;
    await open();
    await click("Connect with local credentials");
  };

  it.each([
    ["the server's rejection", json({ error: "Desktop key expired" }, 400), "Desktop key expired"],
    ["an errorless rejection", json({}, 500), SAVE_LABEL],
    ["a JSON null rejection", json(null, 500), "Cannot read properties of null (reading 'error')"],
    ["a JSON null success", json(null), "Cannot read properties of null (reading 'success')"],
    ["an unconfirmed success", json({ success: false }), SAVE_LABEL],
    ["a malformed body", UNREADABLE.malformed, SAVE_LABEL],
    ["a malformed rejection", raw("<html>", 502), SAVE_LABEL],
    ["an empty body", UNREADABLE.empty, SAVE_LABEL],
    ["a 204 reply", UNREADABLE.noContent, SAVE_LABEL],
    ["a 205 reply", UNREADABLE.resetContent, SAVE_LABEL],
    ["a transport failure", offline, "Failed to fetch"],
  ])("surfaces %s and keeps the credentials for a retry", async (_name, response, expected) => {
    await saveWith(response);

    expect(alertText()).toBe(expected);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    // The probe payload is still on screen, so the save can be repeated.
    expect(text()).toContain("Xiaomi MiMo Desktop credentials found!");
    expect(button("Connect with local credentials")).toBeTruthy();
  });

  it("lets a rejected save be retried", async () => {
    await saveWith(json({ error: "Desktop key expired" }, 400));
    expect(alertText()).toBe("Desktop key expired");

    routes[API_KEY] = json({ success: true, connection: CONNECTION });
    await click("Connect with local credentials");

    expect(alertText()).toBeNull();
    expect(calls(API_KEY)).toHaveLength(2);
    expect(onSuccess).toHaveBeenCalledWith(CONNECTION);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("XiaomiMimoAuthModal browser login", () => {
  it("posts the exact region, opens the popup and polls a bare status read", async () => {
    await signIn();

    expect(api.post).toHaveBeenCalledWith(LOGIN_START, { region: "sgp" }, { strictJson: true, parseEmptyJson: true });
    expect(fetchMock.mock.calls[1]).toEqual([LOGIN_START, jsonPost({ region: "sgp" })]);
    expect(window.open).toHaveBeenCalledWith(PAGE_URL, POPUP_NAME, POPUP_FEATURES);
    expect(text()).toContain("Waiting for login...");
    expect(calls(LOGIN_STATUS)).toHaveLength(0);

    await pollOnce();

    expect(api.get).toHaveBeenLastCalledWith(`${LOGIN_STATUS}?state=${encodeURIComponent(STATE)}`, {
      defaultHeaders: false,
      strictJson: true,
      parseEmptyJson: true,
    });
    // One argument only: no init, so no Content-Type is sent with the read.
    expect(fetchMock.mock.calls[2]).toEqual([`${LOGIN_STATUS}?state=${encodeURIComponent(STATE)}`]);
    expect(text()).toContain("Waiting for login...");
    expect(alertText()).toBeNull();
  });

  it("polls on the unchanged interval", async () => {
    await signIn();

    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_MS - 1); });
    expect(calls(LOGIN_STATUS)).toHaveLength(0);

    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    await settle();
    expect(calls(LOGIN_STATUS)).toHaveLength(1);

    await pollOnce();
    expect(calls(LOGIN_STATUS)).toHaveLength(2);
  });

  it("keeps waiting while the session is pending whatever the HTTP status", async () => {
    routes[LOGIN_STATUS] = json({ status: "pending" }, 500);
    await signIn();

    await pollOnce();
    routes[LOGIN_STATUS] = json({ status: "pending" }, 429);
    await pollOnce();

    expect(calls(LOGIN_STATUS)).toHaveLength(2);
    expect(text()).toContain("Waiting for login...");
    expect(alertText()).toBeNull();
    expect(calls(API_KEY)).toHaveLength(0);
  });

  it("saves the captured pass token with the exact credential payload", async () => {
    await signIn();
    routes[LOGIN_STATUS] = json(DONE);
    await pollOnce();

    expect(fetchMock.mock.calls[3]).toEqual([API_KEY, jsonPost({
      uid: DONE.userId,
      mimoPassToken: DONE.passToken,
      mimoUserId: DONE.userId,
      mimoCUserId: DONE.cUserId,
      region: DONE.region,
    })]);
    expect(onSuccess).toHaveBeenCalledWith(CONNECTION);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(calls(LOGIN_STATUS)).toHaveLength(1);
  });

  it("finishes from the parsed body of a rejected status read and keeps the chosen region", async () => {
    routes[LOGIN_STATUS] = json({ status: "done", passToken: DONE.passToken, userId: DONE.userId, cUserId: DONE.cUserId }, 500);
    await signIn();
    await pollOnce();

    expect(bodyOf(3)).toEqual({
      uid: DONE.userId,
      mimoPassToken: DONE.passToken,
      mimoUserId: DONE.userId,
      mimoCUserId: DONE.cUserId,
      region: "sgp",
    });
    expect(onSuccess).toHaveBeenCalledWith(CONNECTION);
  });

  it.each([
    ["the server's rejection", json({ error: "Cluster unavailable" }, 503), "Cluster unavailable"],
    ["an errorless rejection", json({}, 500), START_LABEL],
    ["a JSON null rejection", json(null, 500), "Cannot read properties of null (reading 'error')"],
    ["a JSON null reply", json(null), "Cannot read properties of null (reading 'pageUrl')"],
    ["a reply without a page URL", json({ state: STATE }), START_LABEL],
    ["a malformed body", UNREADABLE.malformed, { unreadable: "malformed" }],
    ["an empty body", UNREADABLE.empty, { unreadable: "empty" }],
    ["a 204 reply", UNREADABLE.noContent, { unreadable: "noContent" }],
    ["a 205 reply", UNREADABLE.resetContent, { unreadable: "resetContent" }],
    ["a transport failure", offline, "Failed to fetch"],
  ])("refuses to start login on %s", async (_name, response, expected) => {
    routes[LOGIN_START] = response;
    await signIn();

    expect(alertText()).toBe(shown(expected));
    expect(window.open).not.toHaveBeenCalled();
    expect(calls(LOGIN_STATUS)).toHaveLength(0);
    expect(text()).not.toContain("Waiting for login...");
    // Loading cleanup: the cluster picker is usable again.
    expect(button("Choose cluster & sign in").disabled).toBe(false);
  });

  it.each([
    ["an expired session", json({ status: "expired", error: "Login session expired" }), "Login session expired"],
    ["an errorless session", json({ status: "expired" }), SESSION_LABEL],
    ["a JSON null reply", json(null), "Cannot read properties of null (reading 'status')"],
    ["a malformed body", UNREADABLE.malformed, { unreadable: "malformed" }],
    ["an empty body", UNREADABLE.empty, { unreadable: "empty" }],
    ["a 204 reply", UNREADABLE.noContent, { unreadable: "noContent" }],
    ["a 205 reply", UNREADABLE.resetContent, { unreadable: "resetContent" }],
    ["a transport failure", offline, "Failed to fetch"],
  ])("ends polling on %s", async (_name, status, expected) => {
    routes[LOGIN_STATUS] = status;
    await signIn();
    await pollOnce();
    await pollOnce();

    expect(alertText()).toBe(shown(expected));
    expect(calls(LOGIN_STATUS)).toHaveLength(1);
    expect(calls(API_KEY)).toHaveLength(0);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(text()).not.toContain("Waiting for login...");
  });

  it("ignores a completed poll from the previous opening without writing credentials", async () => {
    let release;
    routes[LOGIN_STATUS] = () => new Promise((resolve) => { release = resolve; });
    await signIn();
    await pollOnce();
    await render(false);
    await open();
    release(json(DONE)());
    await settle();
    await pollOnce();
    expect(calls(LOGIN_STATUS)).toHaveLength(1);
    expect(calls(API_KEY)).toHaveLength(0);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(button("Choose cluster & sign in").disabled).toBe(false);
  });

  it("gives up on the login session after the unchanged 14 minute timeout", async () => {
    await signIn();

    await act(async () => { await vi.advanceTimersByTimeAsync(LOGIN_TIMEOUT_MS); });
    await settle();
    expect(calls(LOGIN_STATUS)).toHaveLength(LOGIN_TIMEOUT_MS / POLL_MS);
    expect(alertText()).toBeNull();

    await pollOnce();
    expect(calls(LOGIN_STATUS)).toHaveLength(LOGIN_TIMEOUT_MS / POLL_MS);
    expect(alertText()).toBe("Login timed out. Please retry.");
    expect(text()).not.toContain("Waiting for login...");
    expect(calls(API_KEY)).toHaveLength(0);
  });

  it.each([
    ["the modal closes", async () => { await render(false); await settle(); }],
    ["the component unmounts", unmount],
  ])("stops polling when %s", async (_name, leave) => {
    await signIn();
    await pollOnce();
    expect(calls(LOGIN_STATUS)).toHaveLength(1);

    await leave();
    await pollOnce();
    await pollOnce();

    expect(calls(LOGIN_STATUS)).toHaveLength(1);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("reopens the login window with the same name and features", async () => {
    await signIn();
    await click("Reopen login window");

    expect(window.open).toHaveBeenCalledTimes(2);
    expect(window.open).toHaveBeenLastCalledWith(PAGE_URL, POPUP_NAME, POPUP_FEATURES);
  });

  it("keeps every call same-origin and leaves no credential in the DOM, storage or console", async () => {
    routes[AUTO_IMPORT] = json(FOUND);
    await open();
    await click("Connect with local credentials");
    routes[LOGIN_START] = json(SESSION);
    routes[LOGIN_STATUS] = json(DONE);

    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(String(url).startsWith("/api/oauth/xiaomi-mimo/")).toBe(true);
      // Default same-origin cookie scope, never a widened credential mode.
      expect(init?.credentials).toBeUndefined();
      expect(init?.headers?.Authorization).toBeUndefined();
      expect(init?.headers?.["X-Api-Key"]).toBeUndefined();
    }

    const logged = CONSOLE_METHODS.flatMap((method) => console[method].mock.calls.flat().map(String)).join(" ");
    expect(logged).not.toMatch(/fixture-desktop-key|fixture-desktop-pass|fixture-login-pass/);
    expect(text()).not.toContain(FOUND.apiKey);
    expect(text()).not.toContain(DONE.passToken);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe("");
  });
});
