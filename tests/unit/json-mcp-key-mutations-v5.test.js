// @vitest-environment happy-dom
/**
 * MCP Gateway keys page — the delete and grant-save mutations.
 *
 * Both mutations run through the shared JSON client now, so this drives the
 * real page against a synthetic fetch instead of a stubbed api module that
 * only mirrors the calls the page makes: the client's own body policy is part
 * of what is under test.
 *
 * What the page must keep doing:
 *
 * - a DELETE carries neither a body nor a Content-Type, and a PUT carries the
 *   grants payload and the JSON content type;
 * - a success settles as soon as the headers arrive, so an answer whose body
 *   never arrives cannot strand the operator, and the success body is never
 *   read;
 * - a refusal is reported from the body the server sent: its own message when
 *   it has one, the fixed label when the body is malformed, and the property
 *   read's own TypeError when the body is a literal JSON null — the raw
 *   fetches read `body.error` unguarded, and that read must not be masked;
 * - a dropped connection is not an HTTP status, so it keeps its own message
 *   instead of becoming a fabricated refusal.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({ default: ({ href, children, ...props }) => React.createElement("a", { href, ...props }, children) }));

import McpGatewayKeysPage from "@/app/(dashboard)/dashboard/mcp-gateway/keys/McpGatewayKeysPage.jsx";
import { useNotificationStore } from "@/store/notificationStore.js";

const KEYS_URL = "/api/mcp-gateway/keys";
const INSTANCES_URL = "/api/mcp-gateway/instances";
const KEY_URL = "/api/mcp-gateway/keys/k1";

const gatewayKeys = [{ id: "k1", name: "Cursor laptop", machineId: null, createdAt: "2026-08-21T10:00:00Z" }];
const gatewayInstances = [
  { id: "i1", slug: "jira-acme", kind: "http", transport: "http", url: "https://jira.example/mcp", enabled: true },
  { id: "i2", slug: "notion-main", kind: "http", transport: "http", url: "https://notion.example/mcp", enabled: true }
];

let host;
let root;

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const buttons = () => [...document.querySelectorAll("button")];
const dialogButtons = () => [...document.querySelectorAll("dialog button")];
const rowButton = (label) => buttons().find((el) => el.getAttribute("aria-label") === label);
const notifications = () => useNotificationStore.getState().notifications.map(({ type, message }) => ({ type, message }));

/** React's own handler, so a click's promise can be observed instead of dropped. */
const reactProps = (el) => el[Object.keys(el).find((key) => key.startsWith("__reactProps$"))];

/** Settle a handler's promise inside act, keeping the rejection for the assertions. */
async function runHandler(button) {
  expect(button).toBeTruthy();
  const props = reactProps(button);
  let settled;
  await act(async () => {
    settled = withDeadline(Promise.resolve(props.onClick()).then(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, error })
    ));
  });
  await act(async () => { await settled; });
  await flush();
  return settled;
}

/**
 * A mutation that never settles is a failure worth naming: a mutation that
 * waits for a success body it was told to skip hangs the operator behind a
 * spinner, and a test that waits for it would time out without saying so.
 */
function withDeadline(promise, ms = 2000) {
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, error: new Error(`the mutation did not settle within ${ms}ms`) }), ms);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

const jsonResponse = (status, body, statusText = "") => ({
  ok: status >= 200 && status < 300, status, statusText, json: async () => body
});

/** A body the server could not deliver as JSON: the tolerant parse falls back to `{}`. */
const unreadableResponse = (status, statusText = "") => ({
  ok: status >= 200 && status < 300, status, statusText,
  json: async () => { throw new SyntaxError("Unexpected token < in JSON at position 0"); }
});

/** Headers have arrived, every body member records the access and any read stalls forever. */
function stalled(status, statusText = "") {
  const touched = [];
  const response = { ok: status >= 200 && status < 300, status, statusText };
  for (const member of ["body", "bodyUsed", "json", "text", "arrayBuffer", "blob", "bytes", "formData", "clone"]) {
    Object.defineProperty(response, member, {
      get() {
        touched.push(member);
        return () => new Promise(() => {});
      },
    });
  }
  return { response, touched };
}

const defaultHandlers = {
  [`GET ${KEYS_URL}`]: () => jsonResponse(200, { keys: gatewayKeys }),
  [`GET ${INSTANCES_URL}`]: () => jsonResponse(200, { instances: gatewayInstances }),
  [`GET ${KEY_URL}`]: () => jsonResponse(200, { grants: ["i1"] })
};

async function mount(handlers = {}) {
  const routes = { ...defaultHandlers, ...handlers };
  const fetchMock = vi.fn(async (url, options) => {
    const method = options?.method ?? "GET";
    const route = routes[`${method} ${url}`];
    if (!route) throw new Error(`unexpected ${method} ${url}`);
    return route(options);
  });
  vi.stubGlobal("fetch", fetchMock);
  await act(async () => { root.render(React.createElement(McpGatewayKeysPage)); });
  await flush();
  return fetchMock;
}

const callsTo = (fetchMock, method) =>
  fetchMock.mock.calls.filter(([, options]) => (options?.method ?? "GET") === method);

/** Open the delete confirmation and return the promise its confirm button produces. */
async function confirmDelete() {
  await act(async () => { rowButton("Delete key").click(); });
  await flush();
  const button = dialogButtons().find((el) => el.textContent.trim() === "Delete key");
  return runHandler(button);
}

/** Open the grants modal, tick a second instance and return the save button's promise. */
async function saveGrants() {
  await act(async () => { rowButton("Manage grants").click(); });
  await flush();
  const boxes = [...document.querySelectorAll('input[type="checkbox"]')];
  expect(boxes).toHaveLength(2);
  expect(boxes[0].checked).toBe(true);
  await act(async () => { boxes[1].click(); });
  await flush();
  const button = dialogButtons().find((el) => el.textContent.trim() === "Save grants");
  expect(button.disabled).toBe(false);
  return runHandler(button);
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.ui = "v5";
  vi.spyOn(console, "log").mockImplementation(() => {});
  useNotificationStore.setState({ notifications: [] });
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: vi.fn(async () => {}) }, configurable: true
  });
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

describe("MCP gateway key deletion (json-mcp-key-mutations-v5)", () => {
  it("sends a headerless DELETE, closes the dialog and reloads the list", async () => {
    const fetchMock = await mount({ [`DELETE ${KEY_URL}`]: () => jsonResponse(200, null) });

    await expect(confirmDelete()).resolves.toEqual({ ok: true, value: undefined });

    expect(callsTo(fetchMock, "DELETE")).toEqual([[KEY_URL, { method: "DELETE" }]]);
    // The endpoint takes no JSON body, so the request must not claim to send one.
    const [, init] = callsTo(fetchMock, "DELETE")[0];
    expect(init).not.toHaveProperty("headers");
    expect(init).not.toHaveProperty("body");
    expect(notifications()).toEqual([{ type: "success", message: "Key deleted" }]);
    // The confirmation is gone and the list is loaded again.
    expect(document.querySelector("dialog")).toBeNull();
    expect(callsTo(fetchMock, "GET").filter(([url]) => url === KEYS_URL)).toHaveLength(2);
  });

  it("settles the delete from the headers and never reads the success body", async () => {
    const { response, touched } = stalled(200);
    const fetchMock = await mount({ [`DELETE ${KEY_URL}`]: () => response });

    await expect(confirmDelete()).resolves.toEqual({ ok: true, value: undefined });

    expect(touched).toEqual([]);
    expect(notifications()).toEqual([{ type: "success", message: "Key deleted" }]);
    expect(document.querySelector("dialog")).toBeNull();
  });

  it.each([
    ["the server's own message", () => jsonResponse(403, { error: "Key is still in use" }), "Key is still in use"],
    ["the fixed label for a malformed body", () => unreadableResponse(500), "delete failed"],
    ["the fixed label for an empty body", () => unreadableResponse(502, "Bad Gateway"), "delete failed"],
    ["the fixed label for a body without an error", () => jsonResponse(500, {}), "delete failed"],
    ["the empty message the server sent", () => jsonResponse(500, { error: "" }), ""]
  ])("reports a refusal with %s", async (_label, respond, message) => {
    await mount({ [`DELETE ${KEY_URL}`]: respond });

    await expect(confirmDelete()).resolves.toEqual({ ok: true, value: undefined });

    expect(notifications()).toEqual([{ type: "error", message }]);
    // A refused delete must not look like a deleted key: no reload, and the
    // confirmation stays open so the operator can retry or cancel.
    expect(document.querySelector("dialog")).not.toBeNull();
  });

  it("keeps the literal JSON null refusal failing on the property read", async () => {
    // The raw fetch read `body.error` with no guard, so a body of literal null
    // failed on that read and threw its own TypeError. The expected wording
    // comes from performing the same read here, so it tracks the engine.
    let nullReadMessage;
    try { JSON.parse("null").error; } catch (readFailure) { nullReadMessage = readFailure.message; }
    expect(nullReadMessage).toEqual(expect.any(String));

    const fetchMock = await mount({ [`DELETE ${KEY_URL}`]: () => jsonResponse(500, null) });

    const settled = await confirmDelete();

    expect(settled.ok).toBe(false);
    expect(settled.error).toBeInstanceOf(TypeError);
    expect(settled.error.message).toBe(nullReadMessage);
    expect(notifications()).toEqual([]);
    expect(callsTo(fetchMock, "GET").filter(([url]) => url === KEYS_URL)).toHaveLength(1);
  });

  it("propagates a transport failure without a fabricated refusal", async () => {
    const failure = new TypeError("Failed to fetch");
    await mount({ [`DELETE ${KEY_URL}`]: () => { throw failure; } });

    const settled = await confirmDelete();

    expect(settled.ok).toBe(false);
    expect(settled.error).toBe(failure);
    expect(notifications()).toEqual([]);
  });
});

describe("MCP gateway grant save (json-mcp-key-mutations-v5)", () => {
  it("sends the grants payload with the JSON content type", async () => {
    const fetchMock = await mount({ [`PUT ${KEY_URL}`]: () => jsonResponse(200, null) });

    await expect(saveGrants()).resolves.toEqual({ ok: true, value: undefined });

    expect(callsTo(fetchMock, "PUT")).toEqual([
      [KEY_URL, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ grants: ["i1", "i2"] }) }]
    ]);
    expect(notifications()).toEqual([{ type: "success", message: "Grants updated" }]);
    // A saved grant list closes the picker.
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("settles the save from the headers and never reads the success body", async () => {
    const { response, touched } = stalled(200);
    await mount({ [`PUT ${KEY_URL}`]: () => response });

    await expect(saveGrants()).resolves.toEqual({ ok: true, value: undefined });

    expect(touched).toEqual([]);
    expect(notifications()).toEqual([{ type: "success", message: "Grants updated" }]);
  });

  it.each([
    ["the server's own message", () => jsonResponse(403, { error: "Unknown instance" }), "Unknown instance"],
    ["the fixed label for a malformed body", () => unreadableResponse(500), "save failed"],
    ["the empty message the server sent", () => jsonResponse(500, { error: "" }), ""]
  ])("reports a refusal with %s", async (_label, respond, message) => {
    await mount({ [`PUT ${KEY_URL}`]: respond });

    await expect(saveGrants()).resolves.toEqual({ ok: true, value: undefined });

    expect(notifications()).toEqual([{ type: "error", message }]);
    // The picker stays open: a refused save must not look like a saved grant
    // list, or the operator would close a change that never landed.
    expect(document.querySelector("dialog")).not.toBeNull();
  });

  it("keeps the literal JSON null refusal failing on the property read", async () => {
    let nullReadMessage;
    try { JSON.parse("null").error; } catch (readFailure) { nullReadMessage = readFailure.message; }

    await mount({ [`PUT ${KEY_URL}`]: () => jsonResponse(500, null) });

    const settled = await saveGrants();

    expect(settled.ok).toBe(false);
    expect(settled.error).toBeInstanceOf(TypeError);
    expect(settled.error.message).toBe(nullReadMessage);
    expect(notifications()).toEqual([]);
  });

  it("propagates a transport failure without a fabricated refusal", async () => {
    const failure = new TypeError("Failed to fetch");
    await mount({ [`PUT ${KEY_URL}`]: () => { throw failure; } });

    const settled = await saveGrants();

    expect(settled.ok).toBe(false);
    expect(settled.error).toBe(failure);
    expect(notifications()).toEqual([]);
  });
});

/** A request the test settles by hand, so a slow PUT can be held open. */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

/** Every PUT waits on its own gate; the test decides when and how each one ends. */
function slowPuts() {
  const gates = [];
  return { gates, route: () => { const gate = deferred(); gates.push(gate); return gate.promise; } };
}

const grantBoxes = () => [...document.querySelectorAll('input[type="checkbox"]')];
const dialogButton = (label) => dialogButtons().find((el) => el.textContent.trim() === label);
const inlineAlerts = () => [...document.querySelectorAll("dialog [role='alert']")].map((el) => el.textContent);

/** Open the grants picker and tick the second instance, without saving. */
async function editGrants() {
  await act(async () => { rowButton("Manage grants").click(); });
  await flush();
  expect(grantBoxes()).toHaveLength(2);
  await act(async () => { grantBoxes()[1].click(); });
  await flush();
}

/** Click Save the way the browser does; `{ outcome }` keeps the handler's promise from being awaited by the caller. */
async function startSave() {
  let outcome;
  await act(async () => {
    outcome = Promise.resolve(reactProps(dialogButton("Save grants")).onClick()).then(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, error })
    );
  });
  return { outcome };
}

/** End a held request and let the handler's promise and the re-render settle. */
async function finish({ outcome }, end) {
  await act(async () => { end(); await outcome; });
  await flush();
  return outcome;
}

describe("MCP gateway grant save in flight (json-mcp-key-mutations-v5)", () => {
  it("grant save in flight: a double click sends one PUT", async () => {
    const puts = slowPuts();
    const fetchMock = await mount({ [`PUT ${KEY_URL}`]: puts.route });
    await editGrants();

    // Both clicks land before React re-renders, as a real double click does.
    const handler = reactProps(dialogButton("Save grants")).onClick;
    let outcomes;
    await act(async () => {
      outcomes = [handler(), handler()].map((click) => Promise.resolve(click).then((value) => ({ ok: true, value }), (error) => ({ ok: false, error })));
    });
    await flush();

    expect(callsTo(fetchMock, "PUT")).toHaveLength(1);
    await finish({ outcome: outcomes[0] }, () => puts.gates[0].resolve(jsonResponse(200, null)));
    await outcomes[1];
    expect(callsTo(fetchMock, "PUT")).toHaveLength(1);
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("grant save in flight: locks the boxes and every way out until the answer lands", async () => {
    const puts = slowPuts();
    const fetchMock = await mount({ [`PUT ${KEY_URL}`]: puts.route });
    await editGrants();
    const sent = grantBoxes().map((box) => box.checked);

    const held = await startSave();
    await flush();

    expect(grantBoxes().every((box) => box.disabled)).toBe(true);
    expect(dialogButton("Cancel").disabled).toBe(true);
    expect(document.querySelector('dialog button[aria-label="Close"]').disabled).toBe(true);
    expect(dialogButton("Save grants").disabled).toBe(true);

    // Escape and a click on the backdrop are not ways out of a save either.
    await act(async () => { document.querySelector("dialog").dispatchEvent(new Event("cancel", { cancelable: true })); });
    expect(document.querySelector("dialog")).not.toBeNull();
    // A late edit must not change what was sent, nor survive the confirmation.
    await act(async () => { grantBoxes()[0].click(); });
    expect(grantBoxes().map((box) => box.checked)).toEqual(sent);

    await finish(held, () => puts.gates[0].resolve(jsonResponse(200, null)));

    expect(callsTo(fetchMock, "PUT")).toEqual([
      [KEY_URL, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ grants: ["i1", "i2"] }) }]
    ]);
    expect(notifications()).toEqual([{ type: "success", message: "Grants updated" }]);
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("grant save in flight: a transport failure shows a safe alert, keeps the selection and retries", async () => {
    const puts = slowPuts();
    const fetchMock = await mount({ [`PUT ${KEY_URL}`]: puts.route });
    await editGrants();
    const failure = new TypeError("connect ECONNREFUSED 10.0.0.5:443 sk-live-secret-token");

    const first = await startSave();
    const failed = await finish(first, () => puts.gates[0].reject(failure));

    // The handler's own promise still carries the original rejection.
    expect(failed.ok).toBe(false);
    expect(failed.error).toBe(failure);
    expect(notifications()).toEqual([]);
    const alerts = inlineAlerts();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatch(/could not be saved/i);
    expect(alerts[0]).not.toMatch(/ECONNREFUSED|10\.0\.0\.5|sk-live|secret|Failed to fetch/);
    // Nothing closed, nothing lost, and the form is usable again.
    expect(document.querySelector("dialog")).not.toBeNull();
    expect(grantBoxes().map((box) => box.checked)).toEqual([true, true]);
    expect(grantBoxes().some((box) => box.disabled)).toBe(false);
    expect(dialogButton("Cancel").disabled).toBe(false);
    expect(dialogButton("Save grants").disabled).toBe(false);

    // The retry clears the alert at once and sends the same selection.
    const second = await startSave();
    expect(inlineAlerts()).toEqual([]);
    expect(callsTo(fetchMock, "PUT")).toHaveLength(2);
    await finish(second, () => puts.gates[1].resolve(jsonResponse(200, null)));

    expect(callsTo(fetchMock, "PUT")[1][1].body).toBe(JSON.stringify({ grants: ["i1", "i2"] }));
    expect(notifications()).toEqual([{ type: "success", message: "Grants updated" }]);
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("grant save in flight: a null answer rejects with the original error and shows a safe alert", async () => {
    let nullReadMessage;
    try { JSON.parse("null").error; } catch (readFailure) { nullReadMessage = readFailure.message; }
    const puts = slowPuts();
    await mount({ [`PUT ${KEY_URL}`]: puts.route });
    await editGrants();

    const settled = await finish(await startSave(), () => puts.gates[0].resolve(jsonResponse(500, null)));

    expect(settled.ok).toBe(false);
    expect(settled.error).toBeInstanceOf(TypeError);
    expect(settled.error.message).toBe(nullReadMessage);
    expect(notifications()).toEqual([]);
    const alerts = inlineAlerts();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).not.toContain(nullReadMessage);
    expect(document.querySelector("dialog")).not.toBeNull();
    expect(grantBoxes().map((box) => box.checked)).toEqual([true, true]);
    expect(dialogButton("Save grants").disabled).toBe(false);
  });

  it("grant save in flight: a refusal the page already reported adds no second error and can be retried", async () => {
    const puts = slowPuts();
    const fetchMock = await mount({ [`PUT ${KEY_URL}`]: puts.route });
    await editGrants();

    const refused = await finish(await startSave(), () => puts.gates[0].resolve(jsonResponse(403, { error: "Unknown instance" })));

    expect(refused).toEqual({ ok: true, value: undefined });
    expect(notifications()).toEqual([{ type: "error", message: "Unknown instance" }]);
    expect(inlineAlerts()).toEqual([]);
    expect(document.querySelector("dialog")).not.toBeNull();
    expect(grantBoxes().map((box) => box.checked)).toEqual([true, true]);
    expect(grantBoxes().some((box) => box.disabled)).toBe(false);
    expect(dialogButton("Save grants").disabled).toBe(false);

    await finish(await startSave(), () => puts.gates[1].resolve(jsonResponse(200, null)));

    expect(callsTo(fetchMock, "PUT")).toHaveLength(2);
    expect(document.querySelector("dialog")).toBeNull();
  });
});

/** A real click awaits nothing, so the modal itself must observe a failed save. */
describe("MCP gateway grant save from a real click (json-mcp-key-mutations-v5)", () => {
  async function withUnhandled(body) {
    const seen = [];
    const onUnhandled = (reason) => seen.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try { await body(); await new Promise((resolve) => setTimeout(resolve, 30)); } finally { process.off("unhandledRejection", onUnhandled); }
    return seen;
  }
  const realClick = () => act(async () => { dialogButton("Save grants").click(); });

  it("real click grant save: a refused transport PUT is observed, alerts safely and retries", async () => {
    const puts = slowPuts();
    const fetchMock = await mount({ [`PUT ${KEY_URL}`]: puts.route });
    await editGrants();
    const unhandled = await withUnhandled(async () => {
      await realClick();
      await act(async () => { puts.gates[0].reject(new TypeError("connect ECONNREFUSED sk-live-secret")); });
      await flush();
    });

    expect(unhandled).toEqual([]);
    const alerts = inlineAlerts();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatch(/could not be saved/i);
    expect(alerts[0]).not.toMatch(/ECONNREFUSED|sk-live|secret/);
    expect(notifications()).toEqual([]);
    expect(document.querySelector("dialog")).not.toBeNull();
    expect(grantBoxes().map((box) => box.checked)).toEqual([true, true]);
    expect(dialogButton("Save grants").disabled).toBe(false);

    await realClick();
    expect(inlineAlerts()).toEqual([]);
    await act(async () => { puts.gates[1].resolve(jsonResponse(200, null)); });
    await flush();
    expect(callsTo(fetchMock, "PUT")).toHaveLength(2);
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("real click grant save: a JSON null answer is observed and shows the safe alert", async () => {
    const puts = slowPuts();
    await mount({ [`PUT ${KEY_URL}`]: puts.route });
    await editGrants();
    const unhandled = await withUnhandled(async () => {
      await realClick();
      await act(async () => { puts.gates[0].resolve(jsonResponse(500, null)); });
      await flush();
    });

    expect(unhandled).toEqual([]);
    const alerts = inlineAlerts();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatch(/could not be saved/i);
    expect(notifications()).toEqual([]);
    expect(document.querySelector("dialog")).not.toBeNull();
    expect(grantBoxes().map((box) => box.checked)).toEqual([true, true]);
    expect(dialogButton("Save grants").disabled).toBe(false);
  });

  it("real click grant save: an awaiter still gets the original rejection and one alert", async () => {
    const puts = slowPuts();
    await mount({ [`PUT ${KEY_URL}`]: puts.route });
    await editGrants();
    const failure = new TypeError("connect ECONNREFUSED");
    const unhandled = await withUnhandled(async () => {
      const settled = await finish(await startSave(), () => puts.gates[0].reject(failure));
      expect(settled.ok).toBe(false);
      expect(settled.error).toBe(failure);
    });

    expect(unhandled).toEqual([]);
    expect(inlineAlerts()).toHaveLength(1);
  });

  it("real click grant save: a refusal already reported stays silent and resolves undefined", async () => {
    const puts = slowPuts();
    await mount({ [`PUT ${KEY_URL}`]: puts.route });
    await editGrants();
    const unhandled = await withUnhandled(async () => {
      await realClick();
      await act(async () => { puts.gates[0].resolve(jsonResponse(403, { error: "Unknown instance" })); });
      await flush();
    });

    expect(unhandled).toEqual([]);
    expect(inlineAlerts()).toEqual([]);
    expect(notifications()).toEqual([{ type: "error", message: "Unknown instance" }]);
  });
});
