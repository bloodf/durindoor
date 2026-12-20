// @vitest-environment happy-dom
/** MCP Gateway keys page: create and reveal flows over a mocked fetch and the real api client. */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({ default: ({ href, children, ...props }) => React.createElement("a", { href, ...props }, children) }));

import McpGatewayKeysPage from "../../src/app/(dashboard)/dashboard/mcp-gateway/keys/McpGatewayKeysPage.jsx";
import { useNotificationStore } from "../../src/store/notificationStore.js";

const KEYS_URL = "/api/mcp-gateway/keys";
const REVEAL_URL = "/api/mcp-gateway/keys/k1/reveal";
const gatewayKeys = [{ id: "k1", name: "Cursor laptop", machineId: null, createdAt: "2026-08-21T10:00:00Z" }];

let host;
let root;
let writeText;
const jsonResponse = (status, body) => new Response(JSON.stringify(body), { status });
const rawResponse = (status, text) => new Response(text, { status });
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const buttons = () => [...document.querySelectorAll("button")];
const text = (el) => {
  const clone = el.cloneNode(true);
  clone.querySelectorAll('[aria-hidden="true"], .material-symbols-outlined').forEach((node) => node.remove());
  return clone.textContent.trim();
};
const named = (name) => buttons().find((el) => el.getAttribute("aria-label") === name || text(el) === name);
const click = async (el) => { expect(el).toBeTruthy(); await act(async () => { el.click(); }); await flush(); };
const notifications = () => useNotificationStore.getState().notifications.map(({ type, message }) => ({ type, message }));
const dialogAlert = () => document.querySelector('[role="dialog"] [role="alert"], dialog [role="alert"]')?.textContent;
const copyButton = () => buttons().find((el) => ["Copy key", "Copied"].includes(text(el)));
// Invoke the real row handler so the reveal promise itself can be observed.
async function runReveal() {
  const button = copyButton();
  const props = button[Object.keys(button).find((key) => key.startsWith("__reactProps$"))];
  let result;
  await act(async () => { result = props.onClick(); await result.then(() => {}, () => {}); });
  return { result };
}

async function mount(handlers, keys = gatewayKeys) {
  const fetchMock = vi.fn(async (url, options) => {
    const method = options?.method || "GET";
    if (url === KEYS_URL && method === "GET") return jsonResponse(200, { keys });
    const handler = handlers[`${method} ${url}`];
    if (!handler) throw new Error(`unexpected ${method} ${url}`);
    return handler(options);
  });
  vi.stubGlobal("fetch", fetchMock);
  await act(async () => { root.render(React.createElement(McpGatewayKeysPage)); });
  await flush();
  return fetchMock;
}
const callsTo = (fetchMock, url) => fetchMock.mock.calls.filter(([called]) => called === url);

async function submitCreate() {
  await click(named("New key"));
  const input = [...document.querySelectorAll("input")].find((el) => el.labels?.[0]?.textContent.trim().startsWith("Key name"));
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Harness");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click(named("Create key"));
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.ui = "v5";
  vi.spyOn(console, "log").mockImplementation(() => {});
  useNotificationStore.setState({ notifications: [] });
  writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.querySelectorAll("dialog").forEach((node) => node.remove());
  document.documentElement.removeAttribute("data-ui");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("MCP gateway key creation", () => {
  it("posts the JSON body with the JSON content type and shows the minted secret", async () => {
    const fetchMock = await mount({ [`POST ${KEYS_URL}`]: () => jsonResponse(201, { key: { id: "k2", name: "Harness", key: "gw-minted-secret" } }) });
    await submitCreate();

    expect(callsTo(fetchMock, KEYS_URL).filter(([, options]) => options?.method === "POST")).toEqual([
      [KEYS_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Harness" }) }],
    ]);
    expect(document.querySelector('input[aria-label="Newly issued gateway key"]')?.value).toBe("gw-minted-secret");
    // The list reloads after a mint.
    expect(callsTo(fetchMock, KEYS_URL).filter(([, options]) => !options?.method)).toHaveLength(2);
  });

  it.each([
    ["the server error", () => jsonResponse(503, { error: "Key creation rejected" }), "Key creation rejected"],
    ["the status label for a JSON null error body", () => jsonResponse(500, null), "Request failed (500). Retry."],
    ["the status label for a malformed error body", () => rawResponse(502, "<html>"), "Request failed (502). Retry."],
    ["the unreadable label for a malformed success body", () => rawResponse(200, "not json"), "The server returned an unreadable response. Retry."],
    ["the unreadable label for an empty 204", () => new Response(null, { status: 204 }), "The server returned an unreadable response. Retry."],
    ["the missing-key label when no secret is returned", () => jsonResponse(200, { key: { id: "k2" } }), "The created key was not returned. Refresh the list before creating another key."],
    ["the transport error itself", () => { throw new TypeError("Connection interrupted"); }, "Connection interrupted"],
  ])("keeps the draft and shows %s", async (_, respond, message) => {
    await mount({ [`POST ${KEYS_URL}`]: respond });
    await submitCreate();

    expect(dialogAlert()).toBe(message);
    expect(document.querySelector('input[aria-label="Newly issued gateway key"]')).toBeNull();
    expect(named("Retry")).toBeTruthy();
  });

  it("does not paint JSON null as a created key", async () => {
    await mount({ [`POST ${KEYS_URL}`]: () => jsonResponse(200, null) });
    await submitCreate();

    expect(dialogAlert()).toMatch(/null/);
    expect(document.querySelector('input[aria-label="Newly issued gateway key"]')).toBeNull();
  });
});

describe("MCP gateway key reveal", () => {
  it("sends one bare GET and copies the returned secret", async () => {
    const fetchMock = await mount({ [`GET ${REVEAL_URL}`]: () => jsonResponse(200, { key: "gw-secret" }) });
    await expect((await runReveal()).result).resolves.toBeUndefined();
    await flush();

    expect(callsTo(fetchMock, REVEAL_URL)).toEqual([[REVEAL_URL]]);
    expect(writeText).toHaveBeenCalledWith("gw-secret");
    expect(text(copyButton())).toBe("Copied");
    expect(notifications()).toEqual([]);
  });

  it.each([
    ["a non-local rejection", () => jsonResponse(403, { error: "Key reveal is only available from local requests." }), "Key reveal is only available from local requests."],
    ["a malformed error body", () => rawResponse(500, "oops"), "reveal failed"],
    ["a success without a key", () => jsonResponse(200, { error: "Key not ready" }), "Key not ready"],
    ["a malformed success body", () => rawResponse(200, "not json"), "reveal failed"],
    ["an empty 204", () => new Response(null, { status: 204 }), "reveal failed"],
  ])("notifies instead of copying after %s", async (_, respond, message) => {
    await mount({ [`GET ${REVEAL_URL}`]: respond });
    await expect((await runReveal()).result).resolves.toBeUndefined();
    await flush();

    expect(notifications()).toEqual([{ type: "error", message }]);
    expect(writeText).not.toHaveBeenCalled();
    expect(text(copyButton())).toBe("Copy key");
  });

  it("propagates a transport failure without a fabricated notification", async () => {
    const failure = new TypeError("Connection interrupted");
    await mount({ [`GET ${REVEAL_URL}`]: () => { throw failure; } });
    await expect((await runReveal()).result).rejects.toBe(failure);

    expect(notifications()).toEqual([]);
    expect(writeText).not.toHaveBeenCalled();
  });

  it.each([200, 404])("does not mask a JSON null body with status %i", async (status) => {
    await mount({ [`GET ${REVEAL_URL}`]: () => jsonResponse(status, null) });
    await expect((await runReveal()).result).rejects.toBeInstanceOf(TypeError);

    expect(notifications()).toEqual([]);
    expect(writeText).not.toHaveBeenCalled();
  });
});

/** Failures with no HTTP answer: a real click awaits nothing, so the page itself must report and observe them. */
describe("MCP gateway key reveal failure feedback from a real click", () => {
  const FIXED = "Couldn’t copy the key. Check the connection and try again.";
  const alerts = () => [...document.querySelectorAll('[role="alert"]')].map((el) => el.textContent);
  /** Collect unhandled rejections raised while `body` runs and the loop drains. */
  async function withUnhandled(body) {
    const seen = [];
    const onUnhandled = (reason) => seen.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try { await body(); await new Promise((resolve) => setTimeout(resolve, 30)); } finally { process.off("unhandledRejection", onUnhandled); }
    return seen;
  }
  const deferred = () => { const d = {}; d.promise = new Promise((resolve, reject) => { d.resolve = resolve; d.reject = reject; }); return d; };

  it("shows a fixed inline alert for a transport failure and leaves no unhandled rejection", async () => {
    await mount({ [`GET ${REVEAL_URL}`]: () => { throw new TypeError("Connection interrupted"); } });
    const unhandled = await withUnhandled(() => click(copyButton()));

    expect(unhandled).toEqual([]);
    expect(alerts()).toEqual([FIXED]);
    expect(document.body.textContent).not.toContain("Connection interrupted");
    expect(notifications()).toEqual([]);
    expect(writeText).not.toHaveBeenCalled();
  });

  it.each([200, 404])("shows the same alert for a JSON null body with status %i", async (status) => {
    await mount({ [`GET ${REVEAL_URL}`]: () => jsonResponse(status, null) });
    const unhandled = await withUnhandled(() => click(copyButton()));

    expect(unhandled).toEqual([]);
    expect(alerts()).toEqual([FIXED]);
    expect(notifications()).toEqual([]);
  });

  it("keeps the original rejection observable to an awaiter while showing the alert", async () => {
    const failure = new TypeError("Connection interrupted");
    await mount({ [`GET ${REVEAL_URL}`]: () => { throw failure; } });
    await expect((await runReveal()).result).rejects.toBe(failure);

    expect(alerts()).toEqual([FIXED]);
    expect(notifications()).toEqual([]);
  });

  it("adds no alert to an HTTP refusal that was already notified", async () => {
    await mount({ [`GET ${REVEAL_URL}`]: () => jsonResponse(403, { error: "Key reveal is only available from local requests." }) });
    await click(copyButton());

    expect(alerts()).toEqual([]);
    expect(notifications()).toEqual([{ type: "error", message: "Key reveal is only available from local requests." }]);
  });

  it("hides the alert while retrying and copies once the retry succeeds", async () => {
    const retry = deferred();
    let attempt = 0;
    await mount({ [`GET ${REVEAL_URL}`]: () => { if (++attempt === 1) throw new TypeError("offline"); return retry.promise; } });
    await click(copyButton());
    expect(alerts()).toEqual([FIXED]);

    await click(copyButton());
    expect(alerts()).toEqual([]);
    await act(async () => { retry.resolve(jsonResponse(200, { key: "gw-secret" })); });
    await flush();

    expect(alerts()).toEqual([]);
    expect(writeText.mock.calls).toEqual([["gw-secret"]]);
    expect(text(copyButton())).toBe("Copied");
  });

  it("does not show a late failure after a newer click", async () => {
    const older = deferred();
    let attempt = 0;
    await mount({ [`GET ${REVEAL_URL}`]: () => (++attempt === 1 ? older.promise : jsonResponse(200, { key: "gw-newer" })) });
    const unhandled = await withUnhandled(async () => {
      await click(copyButton());
      await click(copyButton());
      await act(async () => { older.reject(new TypeError("late offline")); });
      await flush();
    });

    expect(unhandled).toEqual([]);
    expect(alerts()).toEqual([]);
    expect(writeText.mock.calls).toEqual([["gw-newer"]]);
  });

  it("does not show a late failure after the page unmounted", async () => {
    const pending = deferred();
    await mount({ [`GET ${REVEAL_URL}`]: () => pending.promise });
    const unhandled = await withUnhandled(async () => {
      await click(copyButton());
      await act(async () => root.unmount());
      await act(async () => { pending.reject(new TypeError("late offline")); });
      await flush();
    });

    expect(unhandled).toEqual([]);
    expect(alerts()).toEqual([]);
    expect(document.body.textContent).not.toContain("late offline");
  });
});

/** The failure alert belongs to the key row that failed, not to the top of a long list. */
describe("MCP gateway key reveal failure alert placement", () => {
  const FIXED = "Couldn’t copy the key. Check the connection and try again.";
  const twoKeys = [
    { id: "k1", name: "Cursor laptop", machineId: null, createdAt: "2026-08-21T10:00:00Z" },
    { id: "k2", name: "Zed workstation", machineId: null, createdAt: "2026-08-22T10:00:00Z" },
  ];
  const REVEAL_K2 = "/api/mcp-gateway/keys/k2/reveal";
  const alertNodes = () => [...document.querySelectorAll('[role="alert"]')];
  const row = (name) => [...document.querySelectorAll("article")].find((el) => el.textContent.includes(name));
  const rowCopy = (name) => [...row(name).querySelectorAll("button")].find((el) => ["Copy key", "Copied"].includes(text(el)));
  const deferred = () => { const d = {}; d.promise = new Promise((resolve, reject) => { d.resolve = resolve; d.reject = reject; }); return d; };
  async function withUnhandled(body) {
    const seen = [];
    const onUnhandled = (reason) => seen.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try { await body(); await new Promise((resolve) => setTimeout(resolve, 30)); } finally { process.off("unhandledRejection", onUnhandled); }
    return seen;
  }

  it("reveal failure alert: sits in the failed key's row as one fixed unboxed message", async () => {
    await mount({ [`GET ${REVEAL_K2}`]: () => { throw new TypeError("offline sk-secret-k2"); } }, twoKeys);
    await click(rowCopy("Zed workstation"));

    const nodes = alertNodes();
    expect(nodes).toHaveLength(1);
    expect(nodes[0].closest("article")).toBe(row("Zed workstation"));
    expect(row("Cursor laptop").querySelector('[role="alert"]')).toBeNull();
    expect(nodes[0].textContent).toBe(FIXED);
    // Narrow panels: the text wraps on its own line; no box, no action.
    expect(nodes[0].className).toContain("[overflow-wrap:anywhere]");
    expect(nodes[0].className).toContain("basis-full");
    expect(nodes[0].className).not.toMatch(/\b(border|bg-|rounded|shadow|p[xy]?-\d)/);
    expect(nodes[0].querySelector("button, a")).toBeNull();
    expect(nodes[0].textContent).not.toMatch(/k2|Zed|sk-secret|offline/);
  });

  it("reveal failure alert: moves to the next failing row and clears when another key is tried", async () => {
    const second = deferred();
    await mount({
      [`GET ${REVEAL_URL}`]: () => { throw new TypeError("offline"); },
      [`GET ${REVEAL_K2}`]: () => second.promise,
    }, twoKeys);
    await click(rowCopy("Cursor laptop"));
    expect(alertNodes().map((el) => el.closest("article"))).toEqual([row("Cursor laptop")]);

    await click(rowCopy("Zed workstation"));
    expect(alertNodes()).toEqual([]);

    await act(async () => { second.reject(new TypeError("offline again")); });
    await flush();
    expect(alertNodes().map((el) => el.closest("article"))).toEqual([row("Zed workstation")]);
    expect(alertNodes().map((el) => el.textContent)).toEqual([FIXED]);
  });

  it("reveal failure alert: an obsolete failure from another row shows nothing", async () => {
    const older = deferred();
    await mount({
      [`GET ${REVEAL_URL}`]: () => older.promise,
      [`GET ${REVEAL_K2}`]: () => jsonResponse(200, { key: "gw-k2" }),
    }, twoKeys);
    const unhandled = await withUnhandled(async () => {
      await click(rowCopy("Cursor laptop"));
      await click(rowCopy("Zed workstation"));
      await act(async () => { older.reject(new TypeError("late offline")); });
      await flush();
    });

    expect(unhandled).toEqual([]);
    expect(alertNodes()).toEqual([]);
    expect(writeText.mock.calls).toEqual([["gw-k2"]]);
  });
});
