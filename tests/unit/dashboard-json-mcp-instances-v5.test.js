// @vitest-environment happy-dom
/**
 * MCP Gateway instances page: the connection test and the OAuth status poll read
 * through the shared JSON client. These cases mount the real page over a mocked
 * fetch and pin what each kind of response does on screen.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { notify } = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock("@/store/notificationStore", () => ({
  useNotificationStore: (selector) => selector({ addNotification: notify }),
}));
import McpGatewayPage from "@/app/(dashboard)/dashboard/mcp-gateway/McpGatewayPage.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const LIST = "/api/mcp-gateway/instances";
const TEST = "/api/mcp-gateway/instances/g/test";
const AUTHORIZE = "/api/mcp-gateway/oauth/g/authorize";
const STATUS = "/api/mcp-gateway/oauth/g/status?state=a%20b";
const INSTANCE = { id: "g", slug: "granola", kind: "http", transport: "http", url: "https://mcp.invalid/mcp", oauth: true, oauthStatus: "needs_login", enabled: true };
const PASSED = { ok: true, toolCount: 6, sample: [{ name: "fetch" }] };

/** A body is parsed like a real one, so empty and non-JSON text reject with SyntaxError. */
const reply = (status, text) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "Server Said No",
  json: () => Promise.resolve().then(() => JSON.parse(text)),
});
const json = (status, body) => reply(status, JSON.stringify(body));

let host;
let root;
let fetchMock;
let routes;
let openPopup;

beforeEach(() => {
  notify.mockReset();
  routes = {
    [LIST]: () => json(200, { instances: [INSTANCE] }),
    [AUTHORIZE]: () => json(200, { url: "https://auth.invalid/", state: "a b" }),
  };
  fetchMock = vi.fn(async (url) => routes[url]());
  vi.stubGlobal("fetch", fetchMock);
  openPopup = vi.fn(() => ({}));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const mount = () => act(async () => root.render(React.createElement(McpGatewayPage, { openPopup })));
const button = (label) => [...host.querySelectorAll("button")].find((node) => node.textContent.includes(label));
const click = (label) => act(async () => button(label).click());
const callsTo = (url) => fetchMock.mock.calls.filter(([called]) => called === url);
const result = () => host.querySelector('article [role="status"]');

describe("instance connection test", () => {
  it("sends a bodiless POST without default headers, shows loading, then the result", async () => {
    let answer;
    routes[TEST] = () => new Promise((resolve) => { answer = resolve; });
    await mount();
    await click("Test");

    expect(callsTo(TEST)).toEqual([[TEST, { method: "POST" }]]);
    expect(button("Test").disabled).toBe(true);
    expect(result()).toBeNull();

    await act(async () => answer(json(200, PASSED)));
    expect(button("Test").disabled).toBe(false);
    expect(result().textContent).toContain("6 tools discovered");
    expect(result().querySelector("details").open).toBe(false);
    expect(result().textContent).toContain("Sample: fetch");
  });

  it.each([
    ["server error text", () => json(502, { ok: false, error: "MCP upstream tool probe failed" }), "MCP upstream tool probe failed"],
    ["error body without text", () => json(500, {}), "test failed (HTTP 500)"],
    ["empty error text", () => json(500, { error: "" }), "test failed (HTTP 500)"],
    ["non-string error", () => json(500, { error: { token: "secret" } }), "test failed (HTTP 500)"],
    ["JSON null error body", () => json(500, null), "test failed (HTTP 500)"],
    ["unreadable error body", () => reply(502, "<html>"), "test failed (HTTP 502)"],
    ["transport failure", () => Promise.reject(new TypeError("network down")), "network down"],
    ["aborted request", () => Promise.reject(new DOMException("request aborted", "AbortError")), "request aborted"],
    ["unreadable success body", () => reply(200, "<html>"), "undefined"],
    ["empty 204", () => reply(204, ""), "undefined"],
    ["empty 205", () => reply(205, ""), "undefined"],
  ])("reports a %s as a failure and recovers on retry", async (_name, response, message) => {
    routes[TEST] = response;
    await mount();
    await click("Test");

    expect(result().querySelector("button")).toBeNull();
    expect(result().textContent).toBe(`Test failed: ${message}`);
    expect(button("Test").disabled).toBe(false);
    expect(host.textContent).not.toContain("secret");

    routes[TEST] = () => json(200, PASSED);
    await click("Test");
    expect(result().textContent).toContain("6 tools discovered");
  });

  it("renders no result for a JSON null success body", async () => {
    routes[TEST] = () => json(200, null);
    await mount();
    await click("Test");

    expect(result()).toBeNull();
    expect(button("Test").disabled).toBe(false);
  });
});

describe("OAuth status poll", () => {
  const connect = async () => {
    vi.useFakeTimers();
    await mount();
    await click("Login");
    expect(openPopup).toHaveBeenCalledWith("https://auth.invalid/", "_blank");
    expect(callsTo(STATUS)).toHaveLength(0);
  };
  const tick = () => act(async () => vi.advanceTimersByTimeAsync(1500));

  it.each([
    ["complete", () => json(200, { status: "complete" }), { type: "success", message: "Connected" }],
    ["complete on a non-OK status", () => json(500, { status: "complete" }), { type: "success", message: "Connected" }],
    ["error with text", () => json(200, { status: "error", error: "consent denied" }), { type: "error", message: "consent denied" }],
    ["error on a non-OK status", () => json(400, { status: "error" }), { type: "error", message: "OAuth failed" }],
  ])("stops on %s and reloads the list once", async (_name, response, notice) => {
    routes[STATUS] = response;
    await connect();
    await tick();
    await tick();

    expect(callsTo(STATUS)).toEqual([[STATUS]]);
    expect(notify.mock.calls).toEqual([[notice]]);
    expect(callsTo(LIST)).toHaveLength(2);
  });

  it.each([
    ["pending state", () => json(200, { status: "pending" })],
    ["non-OK body without a status", () => json(500, { error: "busy" })],
    ["unreadable body", () => reply(200, "<html>")],
    ["unreadable error body", () => reply(502, "<html>")],
    ["empty 204", () => reply(204, "")],
    ["JSON null success body", () => json(200, null)],
    ["JSON null error body", () => json(500, null)],
    ["transport failure", () => Promise.reject(new TypeError("network down"))],
  ])("keeps polling after a %s", async (_name, response) => {
    routes[STATUS] = response;
    await connect();
    await tick();
    expect(callsTo(STATUS)).toHaveLength(1);
    expect(notify).not.toHaveBeenCalled();

    routes[STATUS] = () => json(200, { status: "complete" });
    await tick();
    expect(callsTo(STATUS)).toHaveLength(2);
    expect(notify.mock.calls).toEqual([[{ type: "success", message: "Connected" }]]);
  });

  it("gives up with a warning after five minutes", async () => {
    routes[STATUS] = () => json(200, { status: "pending" });
    await connect();
    await act(async () => vi.advanceTimersByTimeAsync(303_000));
    const polls = callsTo(STATUS).length;
    await tick();

    expect(callsTo(STATUS)).toHaveLength(polls);
    expect(notify.mock.calls).toEqual([[{ type: "warning", message: "OAuth flow timed out — check the popup tab" }]]);
  });
});
