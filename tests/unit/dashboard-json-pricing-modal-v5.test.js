// @vitest-environment happy-dom
/** Mounted production PricingModal with the real shared JSON client; fetch is an inert mock. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import PricingModal from "@/shared/components/PricingModal";

// A one-row default table keeps the fallback distinguishable and the mounted tree small.
vi.mock("open-sse/providers/pricing.js", () => ({
  getDefaultPricing: () => ({ fallback: { "default-model": { input: 9 } } }),
  formatCost: (value) => `$${value.toFixed(2)}`,
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const URL_PRICING = "/api/pricing";
const LOADING = "Loading pricing data";
const NULL_ERROR = "Cannot read properties of null";
const SAVED = { acme: { "saved-model": { input: 2, output: 3 } } };

const reply = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: `status ${status}`,
  json: vi.fn(async () => body),
});
// A real Response rejects json() on an empty body, so empty 204/205 replies are modelled this way too.
const unreadable = (status = 200) => ({
  ...reply(undefined, status),
  json: vi.fn(async () => { throw new SyntaxError(`unreadable ${status}`); }),
});
const respond = (response) => () => Promise.resolve(response);
const fail = (error) => () => Promise.reject(error);

let root;
let host;
let fetchMock;
let queue;
let props;

const render = (next = {}) => {
  props = { ...props, ...next };
  return act(async () => root.render(React.createElement(PricingModal, props)));
};
const text = () => document.body.textContent;
const alertText = () => document.querySelector('[role="alert"]')?.textContent;
const rate = (model) => document.querySelector(`[aria-label="${model} input rate"]`);
const button = (label) => [...document.querySelectorAll("button")].find((node) => node.textContent.trim().endsWith(label));
const click = (label) => act(async () => { button(label).click(); });

beforeEach(() => {
  queue = [];
  props = { isOpen: true, onClose: vi.fn(), onSave: vi.fn() };
  fetchMock = vi.fn(() => {
    const next = queue.shift();
    return next ? next() : Promise.reject(new Error("unexpected call"));
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function show() {
    this.setAttribute("open", "");
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  delete document.documentElement.dataset.ui;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("pricing read", () => {
  it("sends a bare read and clears the loading state once the rates arrive", async () => {
    let release;
    queue.push(() => new Promise((resolve) => { release = resolve; }));
    await render();
    expect(text()).toContain(LOADING);
    await act(async () => release(reply(SAVED)));
    expect(text()).not.toContain(LOADING);
    expect(rate("saved-model").value).toBe("2");
    expect(alertText()).toBeUndefined();
    expect(fetchMock.mock.calls).toStrictEqual([[URL_PRICING]]);
  });

  it("does not read while closed", async () => {
    await render({ isOpen: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["server error text", respond(reply({ error: "db offline" }, 503)), "db offline"],
    ["rejection without error text", respond(reply({}, 500)), "Failed to load pricing"],
    ["malformed error body", respond(unreadable(502)), "Failed to load pricing"],
    ["JSON null rejection", respond(reply(null, 500)), NULL_ERROR],
    ["malformed success body", respond(unreadable(200)), "unreadable 200"],
    ["empty 204 body", respond(unreadable(204)), "unreadable 204"],
    ["empty 205 body", respond(unreadable(205)), "unreadable 205"],
    ["network failure", fail(new TypeError("offline")), "offline"],
    ["failure without a message", fail(new TypeError("")), "Failed to load pricing"],
    ["aborted request", fail(new DOMException("request aborted", "AbortError")), "request aborted"],
  ])("shows the defaults and the cause after a %s, then reads again on reopen", async (_name, next, message) => {
    queue.push(next, respond(reply(SAVED)));
    await render();
    expect(alertText()).toContain(message);
    expect(rate("default-model").value).toBe("9");
    expect(text()).not.toContain(LOADING);

    await render({ isOpen: false });
    await render({ isOpen: true });
    expect(alertText()).toBeUndefined();
    expect(rate("saved-model").value).toBe("2");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("recovers through the V5 Retry button", async () => {
    document.documentElement.dataset.ui = "v5";
    queue.push(respond(unreadable(502)), respond(reply(SAVED)));
    await render();
    await click("Retry");
    expect(alertText()).toBeUndefined();
    expect(rate("saved-model").value).toBe("2");
    expect(fetchMock.mock.calls).toStrictEqual([[URL_PRICING], [URL_PRICING]]);
  });

  // Pre-existing: the modal cannot render null rates. The migration must not mask that with defaults.
  it("does not replace a JSON null success body with the defaults", async () => {
    queue.push(respond(reply(null)));
    await expect(render()).rejects.toThrow("Cannot convert undefined or null to object");
    expect(rate("default-model")).toBeNull();
  });
});

// Save and reset run through the shared client; these pin the requests it sends.
const SAVE = [URL_PRICING, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(SAVED) }];
const RESET = [URL_PRICING, { method: "DELETE" }];
const save = () => click("Save changes");
const reset = async () => {
  await click("Reset to defaults");
  await click("Reset");
};

const REJECTIONS = (label) => [
  ["server error text", respond(reply({ error: "rate-locked" }, 423)), "rate-locked"],
  ["empty error text", respond(reply({ error: "" }, 500)), label],
  ["rejection without error text", respond(reply({}, 500)), label],
  ["malformed error body", respond(unreadable(502)), label],
  ["JSON null rejection", respond(reply(null, 500)), NULL_ERROR],
  ["network failure", fail(new TypeError("offline")), "offline"],
  ["aborted request", fail(new DOMException("request aborted", "AbortError")), "request aborted"],
];

describe("pricing save", () => {
  beforeEach(async () => {
    queue.push(respond(reply(SAVED)));
    await render();
  });

  it("decides success by status alone and leaves the body unread", async () => {
    const response = unreadable(200);
    queue.push(respond(response));
    await save();
    expect(fetchMock.mock.calls[1]).toStrictEqual(SAVE);
    expect(response.json).not.toHaveBeenCalled();
    expect(props.onSave).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  // The client settles an accepted save at the response headers, so a body that never
  // arrives cannot stall it: the save completes and the modal closes.
  it.each([
    ["stalled", () => new Promise(() => {})],
    ["JSON null", async () => null],
    ["unreadable", async () => { throw new SyntaxError("unreadable 200"); }],
  ])("settles an accepted save without reading the %s success body", async (_name, json) => {
    const response = { ...reply(undefined, 200), json: vi.fn(json) };
    queue.push(respond(response));
    await save();
    expect(response.json).not.toHaveBeenCalled();
    expect(props.onSave).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(alertText()).toBeUndefined();
  });

  it.each(REJECTIONS("Failed to save pricing"))("stays open and allows a retry after a %s", async (_name, next, message) => {
    queue.push(next);
    await save();
    expect(alertText()).toContain(message);
    expect(props.onSave).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
    expect(rate("saved-model").value).toBe("2");
    expect(button("Save changes").disabled).toBe(false);

    queue.push(respond(reply({})));
    await save();
    expect(fetchMock.mock.calls[2]).toStrictEqual(SAVE);
    expect(props.onSave).toHaveBeenCalledTimes(1);
  });
});

describe("pricing reset", () => {
  beforeEach(async () => {
    queue.push(respond(reply(SAVED)));
    await render();
  });

  it("shows the rates returned by a successful reset", async () => {
    queue.push(respond(reply({ acme: { "reset-model": { input: 4 } } })));
    await reset();
    expect(fetchMock.mock.calls[1]).toStrictEqual(RESET);
    expect(rate("reset-model").value).toBe("4");
    expect(rate("saved-model")).toBeNull();
  });

  // The client parses the reset success payload, so every provider it carries replaces the table.
  it("applies every provider of a real reset payload and sends no content type", async () => {
    queue.push(respond(reply({ acme: { "reset-model": { input: 4 } }, other: { "second-model": { input: 6, output: 7 } } })));
    await reset();
    expect(fetchMock.mock.calls[1]).toStrictEqual(RESET);
    expect(rate("reset-model").value).toBe("4");
    expect(rate("second-model").value).toBe("6");
    expect(rate("saved-model")).toBeNull();
    expect(alertText()).toBeUndefined();
  });

  it.each([
    ["JSON null", reply(null)],
    ["empty object", reply({})],
    ["malformed", unreadable(200)],
    ["empty 204", unreadable(204)],
  ])("falls back to the defaults for a %s success body", async (_name, response) => {
    queue.push(respond(response));
    await reset();
    expect(rate("default-model").value).toBe("9");
    expect(alertText()).toBeUndefined();
  });

  it.each(REJECTIONS("Failed to reset pricing"))("keeps the rates after a %s", async (_name, next, message) => {
    queue.push(next);
    await reset();
    expect(alertText()).toContain(message);
    expect(rate("saved-model").value).toBe("2");
    expect(button("Reset to defaults").disabled).toBe(false);
    expect(button("Reset")).toBeUndefined();
  });
});
