// @vitest-environment happy-dom
// #2305: TokenSaverClient's same-origin JSON calls, driven through the mounted settings view.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/ui/v5/motion/MotionIcon.jsx", () => ({ default: () => null }));
vi.mock("@/shared/ui/components/Modal.jsx", () => ({
  default: ({ open, title, children, footer }) => (open ? React.createElement("div", { role: "dialog", "aria-label": title }, children, footer) : null),
}));

import TokenSaverClient from "@/app/(dashboard)/dashboard/token-saver/TokenSaverClient.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const STATUS_URL = "/api/headroom/status";
const EXTRAS_URL = "/api/headroom/extras";
const LOGS_URL = "/api/pxpipe/logs?limit=200";
const HEALTH_URL = "/api/pxpipe/health";
const NO_STORE = { headers: { "Cache-Control": "no-store" } };
const SETTINGS = { headroomUrl: "http://localhost:8787", pxpipeEnabled: false, pxpipeAllowedModels: [] };
const INSTALLED = { installed: true, running: false, localUrl: true, canStart: true };
const EXTRAS = { installed: true, version: "9.9.1", extras: { code: true, ml: false } };
const DIAGNOSTIC = { code: "INSTALL_FAILED", summary: "pip exited 1" };

const reply = (body, status = 200) => {
  const response = new Response(body === undefined ? null : body, { status });
  vi.spyOn(response, "json");
  return response;
};
const json = (value, status = 200) => reply(JSON.stringify(value), status);
const parseMessage = (body) => new Response(body).json().then(() => null, (error) => error.message);
const nullReadMessage = (key) => {
  try { return null[key]; } catch (error) { return error.message; }
};
const offline = () => Promise.reject(new TypeError("fetch failed"));

const UNPARSEABLE = [
  ["malformed", "<html>", 200],
  ["empty", "", 200],
  ["204", undefined, 204],
  ["205", undefined, 205],
];

let routes;
let fetchMock;
let root;
let host;

beforeEach(() => {
  routes = {
    "GET /api/settings": () => json(SETTINGS),
    [`GET ${STATUS_URL}`]: () => json(INSTALLED),
    [`GET ${EXTRAS_URL}`]: () => json(EXTRAS),
    "GET /api/pxpipe/status": () => json({ installed: true, running: false }),
    [`GET ${LOGS_URL}`]: () => json({ events: [] }),
  };
  fetchMock = vi.fn(async (url, init) => {
    const route = routes[`${init?.method || "GET"} ${url}`];
    return route ? route() : json({});
  });
  vi.stubGlobal("fetch", fetchMock);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

async function mount() {
  await act(async () => root.render(React.createElement(TokenSaverClient, { view: "settings" })));
  await settle();
}

const button = (text, scope = host) => [...scope.querySelectorAll("button")].find((node) => node.textContent.trim().endsWith(text));
const modal = () => host.querySelector('[role="dialog"]');
const pxpipe = () => host.querySelector("#pxpipe");
const callsTo = (url, method = "GET") =>
  fetchMock.mock.calls.filter(([target, init]) => target === url && (init?.method || "GET") === method);

async function click(node) {
  expect(node).toBeDefined();
  await act(async () => node.click());
  await settle();
}

const openHeadroom = () => click(button("Setup") ?? button("Manage"));
const recheckHeadroom = () => click(button("Recheck", modal()));
const checkHealth = () => click(button("Recheck", pxpipe()));

describe("TokenSaverClient Headroom reads", () => {
  it("issues no-store reads without a default content type and applies both reports", async () => {
    await mount();

    expect(callsTo(STATUS_URL)).toEqual([[STATUS_URL, NO_STORE]]);
    expect(callsTo(EXTRAS_URL)).toEqual([[EXTRAS_URL, NO_STORE]]);
    expect(host.textContent).toContain("Stopped");
    expect(host.textContent).toContain("v9.9.1");
    expect(host.textContent).toContain("code present, ml absent");
  });

  it("renders a rejected status diagnostic, skips extras, and recovers on recheck", async () => {
    routes[`GET ${STATUS_URL}`] = () => json({ ...INSTALLED, diagnostic: DIAGNOSTIC }, 503);

    await mount();

    expect(host.textContent).toContain("pip exited 1");
    expect(host.textContent).toContain("Not installed");
    expect(callsTo(EXTRAS_URL)).toHaveLength(0);

    routes[`GET ${STATUS_URL}`] = () => json(INSTALLED);
    await openHeadroom();
    await recheckHeadroom();

    expect(host.textContent).not.toContain("pip exited 1");
    expect(host.textContent).toContain("v9.9.1");
  });

  it("resets quietly on a rejected status with an unparseable body", async () => {
    routes[`GET ${STATUS_URL}`] = () => reply("<html>", 500);

    await mount();
    await openHeadroom();

    expect(modal().querySelector('[role="alert"]')).toBeNull();
    expect(modal().textContent).toContain("Not installed");
    expect(callsTo(EXTRAS_URL)).toHaveLength(0);
  });

  it.each([...UNPARSEABLE, ["JSON null", "null", 200]])("still reads extras after a %s successful status", async (_label, body, status) => {
    routes[`GET ${STATUS_URL}`] = () => reply(body, status);

    await mount();
    await openHeadroom();

    expect(callsTo(EXTRAS_URL)).toHaveLength(1);
    expect(modal().querySelector('[role="alert"]')).toBeNull();
  });

  it.each(UNPARSEABLE)("reads a %s successful extras body as an empty report", async (_label, body, status) => {
    routes[`GET ${EXTRAS_URL}`] = () => reply(body, status);

    await mount();

    expect(host.textContent).toContain("code absent, ml absent");
    expect(host.textContent).toContain("Stopped");
  });

  it("renders a rejected extras diagnostic and keeps the accepted status", async () => {
    routes[`GET ${EXTRAS_URL}`] = () => json({ diagnostic: DIAGNOSTIC }, 500);

    await mount();

    expect(host.textContent).toContain("pip exited 1");
    expect(host.textContent).toContain("Stopped");
  });

  it.each([200, 500])("surfaces a JSON null extras body (%i) instead of masking it", async (status) => {
    routes[`GET ${EXTRAS_URL}`] = () => json(null, status);

    await mount();
    await openHeadroom();

    expect(modal().textContent).toContain(nullReadMessage("diagnostic"));
    expect(modal().textContent).toContain("Not installed");
  });

  it.each([STATUS_URL, EXTRAS_URL])("surfaces a transport failure from %s", async (url) => {
    routes[`GET ${url}`] = offline;

    await mount();
    await openHeadroom();

    expect(modal().textContent).toContain("fetch failed");
    expect(modal().textContent).toContain("Not installed");
  });
});

describe("TokenSaverClient PXPIPE health", () => {
  it("posts a bare probe and renders the result", async () => {
    routes[`POST ${HEALTH_URL}`] = () => json({ healthy: true });
    await mount();

    await checkHealth();

    expect(callsTo(HEALTH_URL, "POST")).toEqual([[HEALTH_URL, { method: "POST" }]]);
    expect(pxpipe().textContent).toContain("Health: OK");
  });

  it("renders the parsed payload of a rejected probe", async () => {
    routes[`POST ${HEALTH_URL}`] = () => json({ healthy: false, error: "sharp missing" }, 503);
    await mount();

    await checkHealth();

    expect(pxpipe().textContent).toContain("Health: sharp missing");
  });

  it.each([...UNPARSEABLE, ["rejected malformed", "<html>", 500], ["rejected empty", "", 502]])(
    "reports the parse failure for a %s body", async (_label, body, status) => {
      routes[`POST ${HEALTH_URL}`] = () => reply(body, status);
      await mount();

      await checkHealth();

      expect(pxpipe().textContent).toContain(`Health: ${await parseMessage(body ?? "")}`);
    });

  it.each([200, 500])("clears the previous result on a JSON null body (%i) and recovers", async (status) => {
    routes[`POST ${HEALTH_URL}`] = () => json({ healthy: true });
    await mount();
    await checkHealth();

    routes[`POST ${HEALTH_URL}`] = () => json(null, status);
    await checkHealth();
    expect(pxpipe().textContent).not.toContain("Health:");

    routes[`POST ${HEALTH_URL}`] = offline;
    await checkHealth();
    expect(pxpipe().textContent).toContain("Health: fetch failed");

    routes[`POST ${HEALTH_URL}`] = () => json({ healthy: true });
    await checkHealth();
    expect(pxpipe().textContent).toContain("Health: OK");
  });
});

describe("TokenSaverClient PXPIPE blocked-model suggestions", () => {
  const events = { events: [{ reason: "unsupported_model", model: "acme/vision-1" }] };

  it("issues a no-store read and offers the blocked models", async () => {
    routes[`GET ${LOGS_URL}`] = () => json(events);

    await mount();

    expect(callsTo(LOGS_URL)).toEqual([[LOGS_URL, NO_STORE]]);
    expect(pxpipe().textContent).toContain("acme/vision-1");
  });

  it("ignores a rejected read without consuming its body", async () => {
    const rejected = json(events, 500);
    routes[`GET ${LOGS_URL}`] = () => rejected;

    await mount();

    expect(rejected.json).not.toHaveBeenCalled();
    expect(pxpipe().textContent).not.toContain("Recently blocked");
  });

  it.each([...UNPARSEABLE.map(([label, body, status]) => [label, () => reply(body, status)]), ["JSON null", () => json(null)], ["offline", offline]])(
    "stays silent on a %s read", async (_label, response) => {
      routes[`GET ${LOGS_URL}`] = response;

      await mount();

      expect(pxpipe().textContent).not.toContain("Recently blocked");
      expect(pxpipe().querySelector('[role="alert"]')).toBeNull();
    });
});

// These calls stay on raw fetch: a rejected malformed body and a rejected JSON null must stay distinct.
describe("TokenSaverClient action POSTs", () => {
  it.each([
    ["malformed", "<html>", () => "Failed to start proxy"],
    ["JSON null", "null", () => nullReadMessage("diagnostic")],
  ])("keeps the feedback for a rejected %s Headroom start", async (_label, body, expected) => {
    routes["POST /api/headroom/start"] = () => reply(body, 500);
    await mount();
    await openHeadroom();

    await click(button("Start Headroom", modal()));

    expect(modal().querySelector('[role="alert"]').textContent).toBe(expected());
    expect(button("Start Headroom", modal()).disabled).toBe(false);
  });

  it.each([
    ["malformed", "<html>", () => "PXPIPE start failed"],
    ["JSON null", "null", () => nullReadMessage("error")],
  ])("keeps the feedback for a rejected %s PXPIPE start", async (_label, body, expected) => {
    routes["POST /api/pxpipe/start"] = () => reply(body, 500);
    await mount();

    await click(button("Start", pxpipe()));

    expect(pxpipe().querySelector('[role="alert"]').textContent).toBe(expected());
    expect(button("Start", pxpipe()).disabled).toBe(false);
  });
});
