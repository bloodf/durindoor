// @vitest-environment happy-dom
/**
 * MCP Gateway instance mutations: save, toggle and delete on the shared JSON client.
 *
 * These cases mount the real page over a synthetic fetch and pin what each mutation sends, what
 * each refusal shows, and what a refused mutation must not do. The client under test is the real
 * one, so the requests asserted here are the ones the client builds, not a mock's idea of them.
 *
 * The refusals are the interesting half. A refusal carries a parsed body and a status, so the
 * server's own message wins and the fixed status label is the fallback; a body that cannot be read
 * reads as `{}`; and a body that really is JSON `null` still fails on the same unguarded property
 * read the old raw fetch failed on. None of them may reload the list: a reload after a refused
 * write would repaint the row as if it had been saved.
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
const ITEM = `${LIST}/g`;
const INSTANCE = {
  id: "g", slug: "granola", title: "Granola", kind: "http", transport: "http",
  url: "https://mcp.invalid/mcp", command: "", oauth: false, enabled: true,
  args: ["--flag"], env: { TOKEN: "secret" }, headers: { "X-Test": "1" },
};

/** A body is parsed like a real one, so empty and non-JSON text reject with SyntaxError. */
const reply = (status, text) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "Server Said No",
  json: () => Promise.resolve().then(() => JSON.parse(text)),
});
const json = (status, body) => reply(status, JSON.stringify(body));
/** A response that sends its headers and then never finishes its body. */
const stalled = (status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "",
  json: vi.fn(() => new Promise(() => {})),
});

let host;
let root;
let fetchMock;
let routes;
let rejections;
let priorListeners;
const capture = (reason) => { rejections.push(reason); };

beforeEach(() => {
  notify.mockReset();
  rejections = [];
  routes = { [`GET ${LIST}`]: () => json(200, { instances: [INSTANCE] }) };
  fetchMock = vi.fn(async (url, init) => {
    const route = routes[`${init?.method ?? "GET"} ${url}`];
    if (!route) throw new Error(`unexpected request: ${init?.method ?? "GET"} ${url}`);
    return route();
  });
  vi.stubGlobal("fetch", fetchMock);
  // A refusal whose body is JSON `null` keeps its runtime failure, and that failure escapes the
  // click handler, so it surfaces only here.
  priorListeners = process.listeners("unhandledRejection");
  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", capture);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  process.removeListener("unhandledRejection", capture);
  for (const listener of priorListeners) process.on("unhandledRejection", listener);
  vi.unstubAllGlobals();
});

const flush = (ms = 10) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const mount = async () => {
  await act(async () => { root.render(React.createElement(McpGatewayPage, { openPopup: vi.fn(() => ({})) })); });
  await flush();
};
const callsTo = (url) => fetchMock.mock.calls.filter(([called]) => called === url);
/** The list reload, not the POST a new instance saves to the same path. */
const listCalls = () => fetchMock.mock.calls.filter(([called, init]) => called === LIST && (init?.method ?? "GET") === "GET").length;
const buttonWith = (scope, label) => [...scope.querySelectorAll("button")].find((node) => node.textContent.includes(label));
const iconButton = (scope, label) => scope.querySelector(`button[aria-label="${label}"]`);
const clickToggle = () => act(async () => { host.querySelector('[role="switch"]').click(); });
const clickNew = () => act(async () => { buttonWith(host, "New instance").click(); });
const clickEdit = () => act(async () => { iconButton(host, "Edit granola").click(); });
const clickDelete = () => act(async () => { iconButton(host, "Delete granola").click(); });
const clickSave = () => act(async () => { buttonWith(document.body, "Save").click(); });
const clickConfirm = () => act(async () => { buttonWith(document.body, "Delete instance").click(); });

describe("instance enable toggle", () => {
  it("sends one JSON PUT and reloads the list", async () => {
    routes[`PUT ${ITEM}`] = () => json(200, { ok: true });
    await mount();
    await clickToggle();
    await flush();

    expect(callsTo(ITEM)).toEqual([[ITEM, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: false }) }]]);
    expect(listCalls()).toBe(2);
    expect(notify).not.toHaveBeenCalled();
    expect(rejections).toEqual([]);
  });

  it("never reads a success body that stalls", async () => {
    // The outcome is all a toggle needs, so a body that never finishes cannot hold the list
    // hostage the way a read of the same body would.
    const response = stalled(200);
    routes[`PUT ${ITEM}`] = () => response;
    await mount();
    await clickToggle();
    await flush();

    expect(response.json).not.toHaveBeenCalled();
    expect(listCalls()).toBe(2);
    expect(notify).not.toHaveBeenCalled();
  });

  it("reports the server's refusal and leaves the list alone", async () => {
    routes[`PUT ${ITEM}`] = () => json(409, { error: "instance is locked" });
    await mount();
    await clickToggle();
    await flush();

    expect(notify.mock.calls).toEqual([[{ type: "error", message: "instance is locked" }]]);
    expect(listCalls()).toBe(1);
    expect(rejections).toEqual([]);
  });

  it.each([
    ["a refusal without a message", () => json(500, {}), "toggle failed (500)"],
    ["a refusal whose body cannot be read", () => reply(502, "<html>"), "toggle failed (502)"],
    ["a refusal with an empty message", () => json(500, { error: "" }), ""],
  ])("falls back to the fixed label for %s", async (_name, response, message) => {
    routes[`PUT ${ITEM}`] = response;
    await mount();
    await clickToggle();
    await flush();

    expect(notify.mock.calls).toEqual([[{ type: "error", message }]]);
    expect(listCalls()).toBe(1);
  });

  it("keeps the runtime failure of a JSON null refusal body", async () => {
    // The old raw fetch read `body.error` unguarded, so a literal null body raised that read's
    // own TypeError and the operator saw nothing else.
    routes[`PUT ${ITEM}`] = () => json(500, null);
    await mount();
    await clickToggle();
    await flush();

    expect(rejections).toHaveLength(1);
    expect(rejections[0]).toBeInstanceOf(TypeError);
    expect(notify).not.toHaveBeenCalled();
    expect(listCalls()).toBe(1);
  });

  it("lets a dropped connection through without an HTTP status", async () => {
    routes[`PUT ${ITEM}`] = () => Promise.reject(new TypeError("network down"));
    await mount();
    await clickToggle();
    await flush();

    expect(rejections).toHaveLength(1);
    expect(rejections[0].message).toBe("network down");
    expect(notify).not.toHaveBeenCalled();
    expect(listCalls()).toBe(1);
  });
});

describe("instance delete", () => {
  it("sends one headerless DELETE, closes the dialog and reloads the list", async () => {
    routes[`DELETE ${ITEM}`] = () => json(200, { ok: true });
    await mount();
    await clickDelete();
    await clickConfirm();
    await flush();

    // The endpoint takes no JSON body, so the request must not claim to send one.
    expect(callsTo(ITEM)).toEqual([[ITEM, { method: "DELETE" }]]);
    expect(notify.mock.calls).toEqual([[{ type: "success", message: "Instance deleted" }]]);
    expect(document.body.textContent).not.toContain("Delete instance?");
    expect(listCalls()).toBe(2);
    expect(rejections).toEqual([]);
  });

  it("never reads a success body that stalls", async () => {
    const response = stalled(200);
    routes[`DELETE ${ITEM}`] = () => response;
    await mount();
    await clickDelete();
    await clickConfirm();
    await flush();

    expect(response.json).not.toHaveBeenCalled();
    expect(notify.mock.calls).toEqual([[{ type: "success", message: "Instance deleted" }]]);
    expect(listCalls()).toBe(2);
  });

  it("reports a refusal, keeps the dialog open and leaves the list alone", async () => {
    routes[`DELETE ${ITEM}`] = () => json(409, { error: "grants still point at it" });
    await mount();
    await clickDelete();
    await clickConfirm();
    await flush();

    expect(notify.mock.calls).toEqual([[{ type: "error", message: "grants still point at it" }]]);
    expect(document.body.textContent).toContain("Delete instance?");
    expect(listCalls()).toBe(1);
    expect(rejections).toEqual([]);
  });

  it.each([
    ["a refusal without a message", () => json(500, {})],
    ["a refusal whose body cannot be read", () => reply(500, "<html>")],
  ])("falls back to the fixed label for %s", async (_name, response) => {
    routes[`DELETE ${ITEM}`] = response;
    await mount();
    await clickDelete();
    await clickConfirm();
    await flush();

    expect(notify.mock.calls).toEqual([[{ type: "error", message: "delete failed" }]]);
    expect(listCalls()).toBe(1);
  });

  it("keeps the runtime failure of a JSON null refusal body", async () => {
    routes[`DELETE ${ITEM}`] = () => json(500, null);
    await mount();
    await clickDelete();
    await clickConfirm();
    await flush();

    expect(rejections).toHaveLength(1);
    expect(rejections[0]).toBeInstanceOf(TypeError);
    expect(notify).not.toHaveBeenCalled();
    expect(listCalls()).toBe(1);
  });
});

describe("instance save", () => {
  it("sends a PUT to the instance path with the parsed body and closes the editor", async () => {
    routes[`PUT ${ITEM}`] = () => json(200, { ok: true });
    await mount();
    await clickEdit();
    await clickSave();
    await flush();

    const [[, init]] = callsTo(ITEM);
    expect(init.method).toBe("PUT");
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
    // Args, env and headers travel as the structures they were edited as, not as the strings the
    // editor holds them in.
    expect(JSON.parse(init.body)).toEqual({
      slug: "granola", title: "Granola", kind: "http", transport: "http",
      url: "https://mcp.invalid/mcp", command: "", args: ["--flag"],
      env: { TOKEN: "secret" }, headers: { "X-Test": "1" }, oauth: false, enabled: true, id: "g",
    });
    expect(notify.mock.calls).toEqual([[{ type: "success", message: "Instance updated" }]]);
    expect(buttonWith(document.body, "Save")).toBeUndefined();
    expect(listCalls()).toBe(2);
    expect(rejections).toEqual([]);
  });

  it("sends a POST without an id for a new instance", async () => {
    routes[`POST ${LIST}`] = () => json(200, { ok: true });
    await mount();
    await clickNew();
    await clickSave();
    await flush();

    const posts = fetchMock.mock.calls.filter(([url, init]) => url === LIST && init?.method === "POST");
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0][1].body)).toEqual({
      slug: "", title: "", kind: "http", transport: "http", url: "", command: "",
      args: [], env: {}, headers: {}, oauth: false, enabled: true,
    });
    expect(notify.mock.calls).toEqual([[{ type: "success", message: "Instance created" }]]);
    expect(listCalls()).toBe(2);
  });

  it.each([
    ["a JSON null body", () => json(200, null)],
    ["a body that cannot be read", () => reply(200, "<html>")],
    ["an empty 204", () => reply(204, "")],
  ])("still saves after %s", async (_name, response) => {
    // The save reads its success body, so an unreadable one is not a refusal.
    routes[`PUT ${ITEM}`] = response;
    await mount();
    await clickEdit();
    await clickSave();
    await flush();

    expect(notify.mock.calls).toEqual([[{ type: "success", message: "Instance updated" }]]);
    expect(listCalls()).toBe(2);
  });

  it("waits for the success body it still reads", async () => {
    const response = stalled(200);
    routes[`PUT ${ITEM}`] = () => response;
    await mount();
    await clickEdit();
    await clickSave();
    await flush();

    expect(response.json).toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(listCalls()).toBe(1);
  });

  it("reports a refusal, keeps the editor open and leaves the list alone", async () => {
    routes[`PUT ${ITEM}`] = () => json(400, { error: "slug already used" });
    await mount();
    await clickEdit();
    await clickSave();
    await flush();

    expect(notify.mock.calls).toEqual([[{ type: "error", message: "slug already used" }]]);
    expect(buttonWith(document.body, "Save")).toBeDefined();
    expect(listCalls()).toBe(1);
    expect(rejections).toEqual([]);
  });

  it.each([
    ["a refusal without a message", () => json(500, {})],
    ["a refusal whose body cannot be read", () => reply(500, "<html>")],
  ])("falls back to the fixed label for %s", async (_name, response) => {
    routes[`PUT ${ITEM}`] = response;
    await mount();
    await clickEdit();
    await clickSave();
    await flush();

    expect(notify.mock.calls).toEqual([[{ type: "error", message: "save failed (500)" }]]);
    expect(listCalls()).toBe(1);
  });

  it("keeps the editor open and shows a retryable failure for a null refusal", async () => {
    routes[`PUT ${ITEM}`] = () => json(500, null);
    await mount();
    await clickEdit();
    await clickSave();
    await flush();

    expect(rejections).toHaveLength(0);
    expect(document.querySelector('dialog [role="alert"]').textContent).toContain("Could not save this instance");
    expect(notify).not.toHaveBeenCalled();
    expect(buttonWith(document.body, "Save")).toBeDefined();
    expect(listCalls()).toBe(1);
  });
});
