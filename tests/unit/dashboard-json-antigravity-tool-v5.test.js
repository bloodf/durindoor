// @vitest-environment happy-dom
// #2305: AntigravityToolCard's same-origin JSON calls, driven through the mounted card.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AntigravityToolCard from "@/app/(dashboard)/dashboard/cli-tools/components/AntigravityToolCard.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const STATUS_URL = "/api/cli-tools/antigravity-mitm";
const ALIAS_URL = "/api/cli-tools/antigravity-mitm/alias";
const ALIAS_READ_URL = `${ALIAS_URL}?tool=antigravity`;
const JSON_HEADERS = { "Content-Type": "application/json" };
const TOOL = { name: "Antigravity", description: "MITM tool", defaultModels: [{ alias: "gemini-pro", name: "Gemini Pro" }] };
const STOPPED = { running: false, needsSudoPassword: false };
const RUNNING = { running: true, needsSudoPassword: false };

const reply = (body, status = 200) => {
  const response = new Response(body === undefined ? null : body, { status });
  vi.spyOn(response, "json");
  return response;
};
const json = (value, status = 200) => reply(JSON.stringify(value), status);
const parseMessage = (body) => new Response(body).json().then(() => null, (error) => error.message);

let routes;
let fetchMock;
let log;
const mounted = [];

beforeEach(() => {
  routes = {};
  fetchMock = vi.fn(async (url, init) => {
    const key = `${init?.method || "GET"} ${url}`;
    const route = routes[key];
    return route ? route() : json({});
  });
  vi.stubGlobal("fetch", fetchMock);
  log = vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(async () => {
  for (const { root, host } of mounted.splice(0)) {
    await act(async () => root.unmount());
    host.remove();
  }
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

async function mount(props = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  mounted.push({ root, host });
  await act(async () => root.render(React.createElement(AntigravityToolCard, {
    tool: TOOL,
    isExpanded: true,
    onToggle: () => {},
    baseUrl: "http://localhost:20128",
    apiKeys: [],
    activeProviders: [],
    hasActiveProviders: true,
    cloudEnabled: false,
    ...props,
  })));
  await settle();
  return host;
}

const button = (text, scope = document.body) =>
  [...scope.querySelectorAll("button")].find((node) => node.textContent.includes(text));

async function click(node) {
  await act(async () => node.click());
  await settle();
}

const callsTo = (url, method = "GET") =>
  fetchMock.mock.calls.filter(([target, init]) => target === url && (init?.method || "GET") === method);
const errorBanner = (host) => host.querySelector(".bg-dd-danger\\/10.text-xs");
const mappingInput = (host) => host.querySelector('input[aria-label="Gemini Pro model"]');
const logged = (label) => log.mock.calls.filter(([first]) => first === label);

describe("AntigravityToolCard reads", () => {
  it("issues bare reads and applies the saved mappings and status", async () => {
    routes[`GET ${STATUS_URL}`] = () => json(RUNNING);
    routes[`GET ${ALIAS_READ_URL}`] = () => json({ aliases: { "gemini-pro": "openai/gpt-4.1" } });

    const host = await mount();

    expect(callsTo(STATUS_URL)[0]).toEqual([STATUS_URL]);
    expect(callsTo(ALIAS_READ_URL)[0]).toEqual([ALIAS_READ_URL]);
    expect(button("Stop MITM", host)).toBeDefined();
    expect(mappingInput(host).value).toBe("openai/gpt-4.1");
    expect(logged("Error fetching status:")).toHaveLength(0);
    expect(logged("Error loading saved mappings:")).toHaveLength(0);
  });

  it("stays silent on a rejected mappings read without consuming its body", async () => {
    const rejected = reply("<html>", 500);
    routes[`GET ${ALIAS_READ_URL}`] = () => rejected;

    const host = await mount({ initialStatus: RUNNING });

    expect(rejected.json).not.toHaveBeenCalled();
    expect(logged("Error loading saved mappings:")).toHaveLength(0);
    expect(mappingInput(host).value).toBe("");
  });

  it.each([
    ["malformed", () => reply("<html>")],
    ["empty", () => reply("")],
    ["204", () => reply(undefined, 204)],
    ["205", () => reply(undefined, 205)],
    ["JSON null", () => json(null)],
  ])("logs a %s successful mappings body", async (_label, response) => {
    routes[`GET ${ALIAS_READ_URL}`] = response;

    const host = await mount({ initialStatus: RUNNING });

    expect(logged("Error loading saved mappings:").length).toBeGreaterThan(0);
    expect(mappingInput(host).value).toBe("");
  });

  // The status refresh after a successful stop shows whether the previous status survives.
  async function refreshAfterStop(statusResponse) {
    routes[`DELETE ${STATUS_URL}`] = () => json({ success: true });
    routes[`GET ${STATUS_URL}`] = statusResponse;
    const host = await mount({ initialStatus: RUNNING });
    expect(callsTo(STATUS_URL)).toHaveLength(0);
    await click(button("Stop MITM", host));
    expect(callsTo(STATUS_URL)).toEqual([[STATUS_URL]]);
    return host;
  }

  it("keeps the previous status on a rejected refresh without consuming its body", async () => {
    const rejected = reply("<html>", 503);
    const host = await refreshAfterStop(() => rejected);

    expect(rejected.json).not.toHaveBeenCalled();
    expect(button("Stop MITM", host)).toBeDefined();
    expect(logged("Error fetching status:")).toHaveLength(0);
  });

  it.each([
    ["malformed", () => reply("<html>")],
    ["204", () => reply(undefined, 204)],
    ["network-failed", () => Promise.reject(new TypeError("offline"))],
  ])("falls back to stopped and logs on a %s status refresh", async (_label, response) => {
    const host = await refreshAfterStop(response);

    expect(button("Start MITM", host)).toBeDefined();
    expect(logged("Error fetching status:")).toHaveLength(1);
  });

  it("applies a JSON null status as null rather than treating it as a failure", async () => {
    const host = await refreshAfterStop(() => json(null));

    expect(button("Start MITM", host)).toBeDefined();
    expect(logged("Error fetching status:")).toHaveLength(0);
  });
});

describe.each([
  { verb: "Start", method: "POST", initialStatus: STOPPED, body: { apiKey: "sk_durindoor", sudoPassword: "" }, fallback: "Failed to start" },
  { verb: "Stop", method: "DELETE", initialStatus: RUNNING, body: { sudoPassword: "" }, fallback: "Failed to stop" },
])("AntigravityToolCard $verb MITM", ({ verb, method, initialStatus, body, fallback }) => {
  const key = `${method} ${STATUS_URL}`;
  const action = (host) => button(`${verb} MITM`, host);

  it("sends the same request, holds loading until it settles, then refreshes status", async () => {
    let release;
    routes[key] = () => new Promise((resolve) => { release = resolve; });
    routes[`GET ${STATUS_URL}`] = () => json(initialStatus);
    const host = await mount({ initialStatus });

    await click(action(host));

    expect(callsTo(STATUS_URL, method)).toEqual([[STATUS_URL, { method, headers: JSON_HEADERS, body: JSON.stringify(body) }]]);
    expect(action(host).disabled).toBe(true);

    // A JSON null success body is still a success: only the status code decides.
    await act(async () => release(json(null)));
    await settle();

    expect(action(host).disabled).toBe(false);
    expect(errorBanner(host)).toBeNull();
    expect(callsTo(STATUS_URL)).toHaveLength(1);
  });

  it.each([
    ["the server's error", () => json({ error: "Missing sudoPassword" }, 400), async () => "Missing sudoPassword"],
    ["the fixed label when the error body has no message", () => json({}, 500), async () => fallback],
    ["the parse error of a malformed rejection", () => reply("<html>", 502), () => parseMessage("<html>")],
    ["the parse error of a malformed success", () => reply("<html>"), () => parseMessage("<html>")],
    ["the parse error of an empty 204", () => reply(undefined, 204), () => parseMessage("")],
    ["the property error of a JSON null rejection", () => json(null, 500), async () => "Cannot read properties of null (reading 'error')"],
    ["the network error", () => Promise.reject(new TypeError("offline")), async () => "offline"],
  ])("shows %s and allows a retry", async (_label, response, expected) => {
    routes[key] = response;
    routes[`GET ${STATUS_URL}`] = () => json(initialStatus);
    const host = await mount({ initialStatus });

    await click(action(host));

    expect(errorBanner(host).textContent).toContain(await expected());
    expect(action(host).disabled).toBe(false);
    expect(callsTo(STATUS_URL)).toHaveLength(0);

    routes[key] = () => json({ success: true });
    await click(action(host));

    expect(callsTo(STATUS_URL, method)).toHaveLength(2);
    expect(host.textContent).not.toContain(await expected());
    expect(callsTo(STATUS_URL)).toHaveLength(1);
  });
});

describe("AntigravityToolCard sudo password", () => {
  const input = () => document.body.querySelector('input[placeholder="Enter sudo password"]');

  async function type(value) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    await act(async () => {
      setter.call(input(), value);
      input().dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  it("keeps the password for a retry after rejection and discards it on success", async () => {
    const status = { running: false, needsSudoPassword: true };
    routes[`POST ${STATUS_URL}`] = () => json({ error: "Wrong password" }, 403);
    routes[`GET ${STATUS_URL}`] = () => json(status);
    const host = await mount({ initialStatus: status });

    await click(button("Start MITM", host));
    await type("hunter2");
    await click(button("Confirm"));

    expect(document.body.textContent).toContain("Wrong password");
    expect(input().value).toBe("hunter2");
    expect(JSON.parse(callsTo(STATUS_URL, "POST")[0][1].body)).toEqual({ apiKey: "sk_durindoor", sudoPassword: "hunter2" });

    routes[`POST ${STATUS_URL}`] = () => json({ success: true });
    await click(button("Confirm"));

    expect(input()).toBeNull();
    await click(button("Start MITM", host));
    expect(input().value).toBe("");
    expect(JSON.stringify(log.mock.calls)).not.toContain("hunter2");
  });
});

describe("AntigravityToolCard save mappings", () => {
  const mappings = { "gemini-pro": "openai/gpt-4.1" };

  async function save(response) {
    routes[`GET ${ALIAS_READ_URL}`] = () => json({ aliases: mappings });
    routes[`PUT ${ALIAS_URL}`] = response;
    const host = await mount({ initialStatus: RUNNING });
    await click(button("Save Mappings", host));
    expect(callsTo(ALIAS_URL, "PUT")).toEqual([[ALIAS_URL, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ tool: "antigravity", mappings }) }]]);
    expect(button("Save Mappings", host).disabled).toBe(false);
    return host;
  }

  it("succeeds on status alone and leaves the success body unread", async () => {
    const accepted = reply("<html>");
    const host = await save(() => accepted);

    expect(accepted.json).not.toHaveBeenCalled();
    expect(errorBanner(host)).toBeNull();
  });

  it.each([
    ["the server's error", () => json({ error: "DNS must be enabled" }, 403), async () => "DNS must be enabled"],
    ["the fixed label", () => json({}, 500), async () => "Failed to save mappings"],
    ["the parse error of a malformed rejection", () => reply("<html>", 502), () => parseMessage("<html>")],
    ["the network error", () => Promise.reject(new TypeError("offline")), async () => "offline"],
  ])("shows %s when the save fails", async (_label, response, expected) => {
    const host = await save(response);

    expect(errorBanner(host).textContent).toContain(await expected());
  });
});
