// @vitest-environment happy-dom
/** CursorAuthModal's same-origin JSON flows, mounted over an inert synthetic transport. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import CursorAuthModal from "@/shared/components/CursorAuthModal.js";
import api from "@/shared/utils/api.js";

const MODE = "/api/deployment-mode";
const AUTO = "/api/oauth/cursor/auto-import";
const IMPORT = "/api/oauth/cursor/import";
const START = "/api/oauth/cursor/login/start";
const POLL = "/api/oauth/cursor/login/poll";
const CANCEL = "/api/oauth/cursor/login/cancel";

const AUTO_FAILED = "Failed to auto-detect tokens";
const SESSION = { sessionId: "synthetic-session", loginUrl: "https://login.example.invalid/", expiresInSeconds: 60 };
const FOUND = { found: true, accessToken: "synthetic-access", machineId: "synthetic-machine", refreshToken: "synthetic-refresh" };
const jsonPost = (body) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Replies that `response.json()` cannot turn into a value. */
const UNREADABLE = [
  ["malformed", () => new Response("<html>", { status: 200 })],
  ["empty", () => new Response("", { status: 200 })],
  ["204", () => new Response(null, { status: 204 })],
  ["205", () => new Response(null, { status: 205 })],
];
const reply = (body, status = 200) => () => new Response(JSON.stringify(body), { status });
const offline = () => Promise.reject(new TypeError("synthetic network down"));

let root;
let fetchMock;
let routes;
let onSuccess;
let onClose;

const render = (isOpen) => act(async () => root.render(React.createElement(CursorAuthModal, { isOpen, onSuccess, onClose })));
const settle = () => act(async () => vi.advanceTimersByTimeAsync(0));
const mount = async () => {
  await render(true);
  await settle();
};
const button = (name) => [...document.querySelectorAll("button")].find((node) => node.textContent.includes(name));
const click = async (name) => {
  await act(async () => button(name).click());
  await settle();
};
const nextPoll = () => act(async () => vi.advanceTimersByTimeAsync(2000));
const text = () => document.body.textContent;
const fields = () => [...document.querySelectorAll("textarea, input")].map((node) => node.value);
const calls = (url) => fetchMock.mock.calls.filter(([target]) => target === url);

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  routes = {
    [MODE]: reply({ hosted: false }),
    [AUTO]: reply({ found: false }),
    [START]: reply(SESSION),
    [POLL]: reply({ status: "pending" }),
    [CANCEL]: reply({ success: true }),
    [IMPORT]: reply({ success: true }),
  };
  fetchMock = vi.fn(async (url) => routes[url]());
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("open", vi.fn());
  onSuccess = vi.fn();
  onClose = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("CursorAuthModal auto-detect", () => {
  it("reads both endpoints through the shared client with unchanged requests", async () => {
    const get = vi.spyOn(api, "get");
    routes[AUTO] = reply(FOUND);
    await mount();

    expect(get).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls).toStrictEqual([[MODE, { cache: "no-store" }], [AUTO]]);
    expect(fields()).toEqual(["synthetic-access", "synthetic-machine", "synthetic-refresh"]);
    expect(text()).toContain("auto-detected from Cursor IDE successfully");
  });

  it("stops before auto-import only when the mode reply says hosted", async () => {
    routes[MODE] = reply({ hosted: true });
    await mount();

    expect(text()).toContain("Auto-import is local-only.");
    expect(calls(AUTO)).toHaveLength(0);
  });

  it("never reads a non-OK mode body", async () => {
    const response = new Response(JSON.stringify({ hosted: true }), { status: 500 });
    const json = vi.spyOn(response, "json");
    routes[MODE] = () => response;
    await mount();

    expect(json).not.toHaveBeenCalled();
    expect(calls(AUTO)).toHaveLength(1);
  });

  it.each([...UNREADABLE, ["JSON null", reply(null)]])("continues past a %s mode reply", async (_name, mode) => {
    routes[MODE] = mode;
    await mount();

    expect(calls(AUTO)).toHaveLength(1);
    expect(text()).not.toContain(AUTO_FAILED);
  });

  it("treats a mode network failure as an auto-detect failure", async () => {
    routes[MODE] = offline;
    await mount();

    expect(text()).toContain(AUTO_FAILED);
    expect(calls(AUTO)).toHaveLength(0);
  });

  it.each([
    ["error", { error: "Cursor database not found" }, "Cursor database not found"],
    ["errorless", {}, "Could not auto-detect tokens"],
    ["windowsManual", { windowsManual: true }, "Could not read Cursor database automatically."],
  ])("renders a non-OK %s body", async (_name, body, shown) => {
    routes[AUTO] = reply(body, 500);
    await mount();

    expect(text()).toContain(shown);
    expect(text()).not.toContain(AUTO_FAILED);
  });

  it.each([...UNREADABLE, ["JSON null", reply(null)], ["non-OK JSON null", reply(null, 500)], ["offline", offline]])(
    "shows the fixed label for a %s auto-import reply and leaves loading",
    async (_name, auto) => {
      routes[AUTO] = auto;
      await mount();

      expect(text()).toContain(AUTO_FAILED);
      expect(text()).not.toContain("Auto-detecting tokens");
      expect(fields()).toEqual(["", "", ""]);
    },
  );

  it("recovers on retry", async () => {
    routes[AUTO] = reply({ windowsManual: true });
    await mount();
    routes[AUTO] = reply(FOUND);
    await click("Retry");

    expect(fields()[0]).toBe("synthetic-access");
  });

  // Same minimal reply and flush depth as the existing shared-modal contract tests.
  it("fills the form from a status-less reply within two microtask turns", async () => {
    fetchMock.mockImplementation(async () => ({ ok: true, json: async () => FOUND }));
    act(() => root.render(React.createElement(CursorAuthModal, { isOpen: true, onSuccess, onClose })));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(text()).toContain("auto-detected from Cursor IDE successfully");
  });
});

describe("CursorAuthModal token import", () => {
  const submit = async (response) => {
    routes[AUTO] = reply(FOUND);
    routes[IMPORT] = response;
    await mount();
    await click("Import Token");
  };

  it("posts the unchanged request and closes on success", async () => {
    await submit(reply({ success: true }));

    expect(calls(IMPORT)).toStrictEqual([[IMPORT, jsonPost({
      accessToken: "synthetic-access",
      machineId: "synthetic-machine",
      refreshToken: "synthetic-refresh",
    })]]);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("still accepts a successful JSON null", async () => {
    await submit(reply(null));

    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["server error", reply({ error: "Invalid token" }, 400), "Invalid token"],
    ["errorless failure", reply({}, 500), "Import failed"],
    ["JSON null failure", reply(null, 500), "null"],
    ["network failure", offline, "synthetic network down"],
    ["malformed failure", () => new Response("<html>", { status: 502 }), "JSON"],
    ...UNREADABLE.map(([name, response]) => [`${name} success`, response, "JSON"]),
  ])("surfaces a %s and stays open for retry", async (_name, response, shown) => {
    await submit(response);

    expect(text()).toContain(shown);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(button("Import Token").disabled).toBe(false);

    routes[IMPORT] = reply({ success: true });
    await click("Import Token");
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });
});

describe("CursorAuthModal IDE sign-in", () => {
  const signIn = async () => {
    await mount();
    await click("Sign in with Cursor");
  };
  const busy = () => button("Sign in with Cursor").disabled;

  it("reopens idle and ignores an old login start that arrives after close", async () => {
    let release;
    routes[START] = () => new Promise((resolve) => { release = resolve; });
    await signIn();
    expect(busy()).toBe(true);
    await render(false);
    await mount();
    expect(busy()).toBe(false);
    release(reply(SESSION)());
    await settle();
    await nextPoll();
    expect(window.open).not.toHaveBeenCalled();
    expect(calls(POLL)).toHaveLength(0);
    expect(calls(IMPORT)).toHaveLength(0);
    expect(calls(START)).toHaveLength(1);
  });

  it("starts bodyless, polls while pending whatever the status, then finishes", async () => {
    await signIn();

    expect(calls(START)).toStrictEqual([[START, { method: "POST" }]]);
    expect(window.open).toHaveBeenCalledWith(SESSION.loginUrl, "_blank", "noopener,noreferrer");
    expect(busy()).toBe(true);

    await nextPoll();
    routes[POLL] = reply({ status: "pending" }, 429);
    await nextPoll();
    expect(busy()).toBe(true);

    routes[POLL] = reply({ status: "ok" });
    await nextPoll();
    expect(calls(POLL)).toHaveLength(3);
    expect(calls(POLL)[0]).toStrictEqual([POLL, jsonPost({ sessionId: SESSION.sessionId })]);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("honours a success flag on a non-OK poll reply", async () => {
    routes[POLL] = reply({ success: true }, 500);
    await signIn();
    await nextPoll();

    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["server error", reply({ error: "Too many attempts" }, 429), "Too many attempts"],
    ["session on a failure status", reply(SESSION, 500), "Could not start Cursor login"],
    ["missing loginUrl", reply({ sessionId: "synthetic-session" }), "Could not start Cursor login"],
    ["JSON null", reply(null), "null"],
    ["JSON null failure", reply(null, 500), "null"],
    ["network failure", offline, "synthetic network down"],
    ...UNREADABLE.map(([name, response]) => [name, response, "JSON"]),
  ])("rejects a start reply with %s without opening a window", async (_name, response, shown) => {
    routes[START] = response;
    await signIn();

    expect(text()).toContain(shown);
    expect(window.open).not.toHaveBeenCalled();
    expect(busy()).toBe(false);
  });

  it.each([
    ["server error", reply({ error: "Login expired" }, 410), "Login expired"],
    ["errorless", reply({}), "Cursor login did not finish"],
    ["JSON null", reply(null), "null"],
    ["JSON null failure", reply(null, 500), "null"],
    ["network failure", offline, "synthetic network down"],
    ...UNREADABLE.map(([name, response]) => [name, response, "JSON"]),
  ])("ends polling on a %s poll reply", async (_name, response, shown) => {
    routes[POLL] = response;
    await signIn();
    await nextPoll();
    await nextPoll();

    expect(text()).toContain(shown);
    expect(calls(POLL)).toHaveLength(1);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(busy()).toBe(false);
  });

  it.each([
    ["Cancel is pressed", () => click("Cancel")],
    ["the modal is closed", () => render(false)],
  ])("cancels the session once and stops polling when %s", async (_name, leave) => {
    const rejected = vi.fn(() => new Response("<html>", { status: 500 }));
    routes[CANCEL] = rejected;
    await signIn();
    await leave();
    await nextPoll();
    await render(false);
    await settle();

    expect(rejected).toHaveBeenCalledTimes(1);
    expect(calls(CANCEL)).toStrictEqual([[CANCEL, jsonPost({ sessionId: SESSION.sessionId })]]);
    expect(calls(POLL)).toHaveLength(0);
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
