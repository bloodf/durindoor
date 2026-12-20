// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import DroidToolCard from "@/app/(dashboard)/dashboard/cli-tools/components/DroidToolCard.js";

vi.mock("@/shared/components", () => ({ ModelSelectModal: () => null, ManualConfigModal: ({ isOpen, configs }) =>
  isOpen ? React.createElement("pre", null, configs.map(({ content }) => content).join("\n")) : null }));
vi.mock("@/shared/components/DocsLink", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/cli-tools/components/BaseUrlSelect", () => ({ default: () => null }));
vi.mock("next/image", () => ({ default: () => null }));

const URL_SETTINGS = "/api/cli-tools/droid-settings";
const CHECKING = "Checking Factory Droid CLI...";
const MISSING = "Factory Droid CLI not detected locally";
const INSTALLED = {
  installed: true,
  has9Router: true,
  settings: { customModels: [{ model: "p/model", index: 0, durinDoorManaged: true, baseUrl: "http://localhost:20128/v1" }] },
};

const reply = (status, body) => ({ ok: status < 300, status, statusText: `status ${status}`, json: async () => body });
const unreadable = (status) => ({
  ok: status < 300,
  status,
  statusText: `status ${status}`,
  json: async () => { throw new SyntaxError(`unreadable ${status}`); },
});

let root;
let host;
let fetch;
let queue;

// The alias read belongs to a shared helper; only droid-settings calls consume the queue.
const settingsCalls = () => fetch.mock.calls.filter(([url]) => url === URL_SETTINGS);
const button = (label) => [...host.querySelectorAll("button")].find((node) => node.textContent.includes(label));
const render = (props) => act(async () => root.render(React.createElement(DroidToolCard, {
  tool: { name: "Factory Droid", description: "fixture" },
  isExpanded: true,
  onToggle: () => {},
  baseUrl: "http://localhost:20128",
  apiKeys: [],
  activeProviders: [],
  hasActiveProviders: true,
  cloudEnabled: false,
  ...props,
})));
const click = (label) => act(async () => button(label).click());

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  queue = [];
  fetch = vi.fn((url) => {
    if (url !== URL_SETTINGS) return Promise.resolve(reply(200, { aliases: {} }));
    const next = queue.shift();
    if (!next) return Promise.reject(new Error("unexpected droid-settings call"));
    return next();
  });
  vi.stubGlobal("fetch", fetch);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const respond = (response) => () => Promise.resolve(response);
const offline = () => Promise.reject(new TypeError("offline"));
const aborted = () => Promise.reject(new DOMException("request aborted", "AbortError"));

it("loads aliases once per expansion even when status is missing", async () => {
  queue.push(respond(reply(200, INSTALLED)));
  await render();
  expect(fetch.mock.calls.filter(([url]) => url === "/api/models/alias")).toHaveLength(1);
  await render({ isExpanded: false });
  await render();
  expect(fetch.mock.calls.filter(([url]) => url === "/api/models/alias")).toHaveLength(2);
});

it("keeps the selected key out of manual examples", async () => {
  await render({ initialStatus: INSTALLED, baseUrl: "https://example.test/v1/?signature=private" });
  const key = host.querySelector('input[aria-label="API key"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(key, "fixture-key");
    key.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(key.value).toBe("fixture-key");
  await click("Manual Config");
  const example = host.querySelector("pre").textContent;
  expect(example).toContain("<API_KEY_FROM_DASHBOARD>");
  expect(example).not.toContain("fixture-key");
  expect(example).toContain("<ENDPOINT_URL>");
  expect(example).not.toContain("signature");
});

describe("Droid card status read", () => {
  it("sends a bare read and clears the loading state once the status arrives", async () => {
    let release;
    queue.push(() => new Promise((resolve) => { release = resolve; }));
    await render();
    expect(host.textContent).toContain(CHECKING);
    await act(async () => release(reply(200, INSTALLED)));
    expect(host.textContent).not.toContain(CHECKING);
    expect(host.textContent).toContain("p/model");
    expect(settingsCalls()).toEqual([[URL_SETTINGS]]);
  });

  it("renders the parsed payload of a rejected status", async () => {
    queue.push(respond(reply(500, INSTALLED)));
    await render();
    expect(host.textContent).toContain("p/model");
    expect(host.textContent).not.toContain(MISSING);
  });

  it.each([
    ["rejected body without an install", respond(reply(500, { error: "Failed to check droid settings" }))],
    ["malformed success body", respond(unreadable(200))],
    ["malformed error body", respond(unreadable(502))],
    ["empty 204 body", respond(unreadable(204))],
    ["empty 205 body", respond(unreadable(205))],
    ["network failure", offline],
    ["aborted request", aborted],
  ])("falls back to the not-detected panel for a %s", async (_name, next) => {
    queue.push(next);
    await render();
    expect(host.textContent).toContain(MISSING);
    expect(host.textContent).not.toContain(CHECKING);
  });

  it.each([200, 500])("keeps a JSON null at %i distinct from a failure and reads again on re-expand", async (status) => {
    queue.push(respond(reply(status, null)), respond(reply(200, INSTALLED)));
    await render();
    expect(host.textContent).not.toContain(MISSING);
    expect(host.textContent).not.toContain(CHECKING);
    expect(button("Apply")).toBeUndefined();
    await render({ isExpanded: false });
    await render();
    expect(settingsCalls()).toHaveLength(2);
    expect(button("Apply")).toBeDefined();
  });
});

const applyRequest = [URL_SETTINGS, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ baseUrl: "http://localhost:20128/v1", apiKey: "sk_durindoor", models: ["p/model"], activeModel: "p/model" }),
}];

describe.each([
  ["Apply", applyRequest, "Settings applied successfully!", "Failed to apply settings"],
  ["Reset", [URL_SETTINGS, { method: "DELETE" }], "Settings reset successfully!", "Failed to reset settings"],
])("Droid card %s", (label, request, success, fallback) => {
  it.each([
    ["an object", { success: true }],
    ["JSON null", null],
  ])("reports success for %s body and reads the status again", async (_name, body) => {
    queue.push(respond(reply(200, body)), respond(reply(200, INSTALLED)));
    await render({ initialStatus: INSTALLED });
    await click(label);
    expect(host.textContent).toContain(success);
    expect(settingsCalls()).toStrictEqual([request, [URL_SETTINGS]]);
    // Reset empties the model list; Apply keeps it.
    expect(Boolean(host.querySelector('[aria-label="Remove model p/model"]'))).toBe(label === "Apply");
  });

  it.each([
    ["server error text", respond(reply(500, { error: "refusing to overwrite it" })), "refusing to overwrite it"],
    ["rejection without error text", respond(reply(400, {})), fallback],
    ["JSON null rejection", respond(reply(500, null)), "Cannot read properties of null"],
    ["malformed success body", respond(unreadable(200)), "unreadable 200"],
    ["malformed error body", respond(unreadable(502)), "unreadable 502"],
    ["empty 204 body", respond(unreadable(204)), "unreadable 204"],
    ["empty 205 body", respond(unreadable(205)), "unreadable 205"],
    ["network failure", offline, "offline"],
    ["aborted request", aborted, "request aborted"],
  ])("keeps the models and allows a retry after a %s", async (_name, next, text) => {
    queue.push(next);
    await render({ initialStatus: INSTALLED });
    await click(label);
    expect(host.textContent).toContain(text);
    expect(host.textContent).not.toContain(success);
    expect(host.querySelector('[aria-label="Remove model p/model"]')).not.toBeNull();
    expect(button(label).disabled).toBe(false);
    expect(settingsCalls()).toStrictEqual([request]);

    queue.push(respond(reply(200, { success: true })), respond(reply(200, INSTALLED)));
    await click(label);
    expect(host.textContent).toContain(success);
    expect(settingsCalls()).toHaveLength(3);
  });
});

it("normalizes the version suffix and preserves an emptied model list across snapshots", async () => {
  await render({ initialStatus: INSTALLED, baseUrl: "https://example.test/v1/" });
  await click("Manual Config");
  expect(JSON.parse(host.querySelector("pre").textContent).customModels[0].baseUrl).toBe("https://example.test/v1");
  await act(async () => host.querySelector('[aria-label="Remove model p/model"]').click());
  await render({ initialStatus: { ...INSTALLED } });
  expect(button("Apply").disabled).toBe(true);
});
