// @vitest-environment happy-dom
/**
 * TokenSaverClient Headroom start/stop/extras and PXPIPE start/stop/restart actions on the real
 * shared JSON client (#2305). Only `fetch` is synthetic: no Headroom or PXPIPE service is touched.
 */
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
const PX_STATUS_URL = "/api/pxpipe/status";
const HEALTH_URL = "/api/pxpipe/health";
const SETTINGS = { headroomUrl: "http://localhost:8787", pxpipeEnabled: false, pxpipeAllowedModels: [] };
const STOPPED = { installed: true, running: false, localUrl: true, canStart: true };
const MANAGED = { installed: true, running: true, localUrl: true, managedPid: 4242 };
const EXTRAS = { installed: true, version: "9.9.1", extras: { code: true, ml: false } };
const DIAGNOSTIC = { code: "START_FAILED", summary: "port 8787 busy" };

const reply = (body, status = 200) => {
  const response = new Response(body === undefined ? null : body, { status });
  vi.spyOn(response, "json");
  return response;
};
const json = (value, status = 200) => reply(JSON.stringify(value), status);
const nullReadMessage = (key) => {
  try { return null[key]; } catch (error) { return error.message; }
};
const offline = () => Promise.reject(new TypeError("fetch failed"));

function pendingBody(status = 200) {
  let resolve;
  const body = new Promise((ok) => { resolve = ok; });
  const json = vi.fn(() => body);
  return { response: { ok: status < 300, status, statusText: "", json }, json, resolve };
}

const UNPARSEABLE_OK = [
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
    [`GET ${STATUS_URL}`]: () => json(STOPPED),
    [`GET ${EXTRAS_URL}`]: () => json(EXTRAS),
    [`GET ${PX_STATUS_URL}`]: () => json({ installed: true, running: false }),
    "GET /api/pxpipe/logs?limit=200": () => json({ events: [] }),
  };
  fetchMock = vi.fn(async (url, init) => {
    const route = routes[`${init?.method || "GET"} ${url}`];
    if (!route) throw new Error(`unexpected request ${init?.method || "GET"} ${url}`);
    return route();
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
/** The inline error line; diagnostic cards carry their own alert role. */
const alertIn = (scope) => scope.querySelector('p[role="alert"]');
const callsTo = (url, method = "GET") =>
  fetchMock.mock.calls.filter(([target, init]) => target === url && (init?.method || "GET") === method);
/** Request log after mount, as "METHOD url". */
const requestsSince = (start) => fetchMock.mock.calls.slice(start).map(([url, init]) => `${init?.method || "GET"} ${url}`);

async function click(node) {
  expect(node).toBeDefined();
  await act(async () => node.click());
  await settle();
}

const openHeadroom = () => click(button("Setup") ?? button("Manage"));

const HEADROOM = [
  { name: "start", label: "Start Headroom", status: STOPPED, fallback: "Failed to start proxy" },
  { name: "stop", label: "Stop Headroom", status: MANAGED, fallback: "Failed to stop proxy" },
];

describe.each(HEADROOM)("Headroom $name action", ({ name, label, status, fallback }) => {
  const url = `/api/headroom/${name}`;
  const key = `POST ${url}`;

  async function mountAndClick() {
    routes[`GET ${STATUS_URL}`] = () => json(status);
    await mount();
    await openHeadroom();
    const start = fetchMock.mock.calls.length;
    await click(button(label, modal()));
    return start;
  }

  it("posts a bare request and refreshes status then extras on success", async () => {
    routes[key] = () => json({ ok: true });

    const start = await mountAndClick();

    expect(callsTo(url, "POST")).toEqual([[url, { method: "POST" }]]);
    expect(requestsSince(start)).toEqual([key, `GET ${STATUS_URL}`, `GET ${EXTRAS_URL}`]);
    expect(alertIn(modal())).toBeNull();
    expect(button(label, modal()).disabled).toBe(false);
  });

  it.each([...UNPARSEABLE_OK, ["JSON null", "null", 200]])("treats a %s success body as success", async (_l, body, code) => {
    routes[key] = () => reply(body, code);

    const start = await mountAndClick();

    expect(requestsSince(start)).toEqual([key, `GET ${STATUS_URL}`, `GET ${EXTRAS_URL}`]);
    expect(alertIn(modal())).toBeNull();
  });

  it("renders a diagnostic carried by a 200 and skips the refresh", async () => {
    routes[key] = () => json({ diagnostic: DIAGNOSTIC });

    const start = await mountAndClick();

    expect(requestsSince(start)).toEqual([key]);
    expect(modal().textContent).toContain("port 8787 busy");
    expect(alertIn(modal())).toBeNull();
  });

  it("renders a rejected diagnostic without the error line", async () => {
    routes[key] = () => json({ diagnostic: DIAGNOSTIC, error: "hidden" }, 500);

    const start = await mountAndClick();

    expect(requestsSince(start)).toEqual([key]);
    expect(modal().textContent).toContain("port 8787 busy");
    expect(modal().textContent).not.toContain("hidden");
  });

  it.each([
    ["error payload", () => json({ error: "python missing" }, 500), () => "python missing"],
    ["malformed", () => reply("<html>", 500), () => fallback],
    ["empty", () => reply("", 502), () => fallback],
    ["JSON null", () => json(null, 500), () => nullReadMessage("diagnostic")],
    ["transport failure", offline, () => "fetch failed"],
  ])("reports a rejected %s response and skips the refresh", async (_l, response, expected) => {
    routes[key] = response;

    const start = await mountAndClick();

    expect(requestsSince(start)).toEqual([key]);
    expect(alertIn(modal()).textContent).toBe(expected());
    expect(button(label, modal()).disabled).toBe(false);
  });

  it("stays loading until the body is read, then refreshes", async () => {
    const pending = pendingBody();
    routes[key] = () => pending.response;

    const start = await mountAndClick();

    expect(pending.json).toHaveBeenCalledTimes(1);
    expect(button(label, modal()).disabled).toBe(true);
    expect(requestsSince(start)).toEqual([key]);

    await act(async () => pending.resolve({ ok: true }));
    await settle();

    expect(requestsSince(start)).toEqual([key, `GET ${STATUS_URL}`, `GET ${EXTRAS_URL}`]);
    expect(button(label, modal()).disabled).toBe(false);
  });
});

describe("Headroom extras install", () => {
  const key = `POST ${EXTRAS_URL}`;
  const installButton = () => button("Install missing ml extra");

  async function mountAndInstall() {
    await mount();
    const start = fetchMock.mock.calls.length;
    await click(installButton());
    return start;
  }

  it("posts the JSON extras body and refreshes on success", async () => {
    routes[key] = () => json({ ok: true });

    const start = await mountAndInstall();

    expect(callsTo(EXTRAS_URL, "POST")).toEqual([[EXTRAS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ extras: ["code", "ml"] }),
    }]]);
    expect(requestsSince(start)).toEqual([key, `GET ${STATUS_URL}`, `GET ${EXTRAS_URL}`]);
    expect(host.querySelector('#rtk p[role="alert"]')).toBeNull();
  });

  it.each([...UNPARSEABLE_OK, ["JSON null", "null", 200]])("treats a %s success body as success", async (_l, body, code) => {
    routes[key] = () => reply(body, code);

    const start = await mountAndInstall();

    expect(requestsSince(start)).toEqual([key, `GET ${STATUS_URL}`, `GET ${EXTRAS_URL}`]);
  });

  it("renders a diagnostic carried by a 200 and skips the refresh", async () => {
    routes[key] = () => json({ diagnostic: { code: "INSTALL_FAILED", summary: "pip exited 1" } });

    const start = await mountAndInstall();

    expect(requestsSince(start)).toEqual([key]);
    expect(host.textContent).toContain("pip exited 1");
  });

  it.each([
    ["error payload", () => json({ error: "no wheel" }, 500), () => "no wheel"],
    ["malformed", () => reply("<html>", 500), () => "Install failed"],
    ["JSON null", () => json(null, 500), () => nullReadMessage("diagnostic")],
    ["transport failure", offline, () => "fetch failed"],
  ])("reports a rejected %s response", async (_l, response, expected) => {
    routes[key] = response;

    const start = await mountAndInstall();

    expect(requestsSince(start)).toEqual([key]);
    expect(host.querySelector('#rtk p[role="alert"]').textContent).toBe(expected());
    expect(installButton().disabled).toBe(false);
  });
});

describe.each([
  { name: "start", label: "Start", status: { installed: true, running: false } },
  { name: "stop", label: "Stop", status: { installed: true, running: true } },
  { name: "restart", label: "Restart", status: { installed: true, running: false } },
])("PXPIPE $name action", ({ name, label, status }) => {
  const url = `/api/pxpipe/${name}`;
  const key = `POST ${url}`;

  async function mountAndClick() {
    routes[`GET ${PX_STATUS_URL}`] = () => json(status);
    routes[`POST ${HEALTH_URL}`] = () => json({ healthy: true });
    await mount();
    const start = fetchMock.mock.calls.length;
    await click(button(label, pxpipe()));
    return start;
  }

  it("posts a bare request, then refreshes status before health", async () => {
    routes[key] = () => json({ ok: true });

    const start = await mountAndClick();

    expect(callsTo(url, "POST")).toEqual([[url, { method: "POST" }]]);
    expect(requestsSince(start)).toEqual([key, `GET ${PX_STATUS_URL}`, `POST ${HEALTH_URL}`]);
    expect(alertIn(pxpipe())).toBeNull();
  });

  it.each([...UNPARSEABLE_OK, ["JSON null", "null", 200]])("treats a %s success body as success", async (_l, body, code) => {
    routes[key] = () => reply(body, code);

    const start = await mountAndClick();

    expect(requestsSince(start)).toEqual([key, `GET ${PX_STATUS_URL}`, `POST ${HEALTH_URL}`]);
  });

  it.each([
    ["error payload", () => json({ error: "sharp missing" }, 500), () => "sharp missing"],
    ["malformed", () => reply("<html>", 500), () => `PXPIPE ${name} failed`],
    ["empty", () => reply("", 503), () => `PXPIPE ${name} failed`],
    ["JSON null", () => json(null, 500), () => nullReadMessage("error")],
    ["transport failure", offline, () => "fetch failed"],
  ])("reports a rejected %s response and skips the refresh", async (_l, response, expected) => {
    routes[key] = response;

    const start = await mountAndClick();

    expect(requestsSince(start)).toEqual([key]);
    expect(alertIn(pxpipe()).textContent).toBe(expected());
  });

  it("clears the previous error before the next attempt", async () => {
    routes[key] = () => json({ error: "first failure" }, 500);
    await mountAndClick();
    expect(alertIn(pxpipe()).textContent).toBe("first failure");

    const pending = pendingBody();
    routes[key] = () => pending.response;
    await click(button(label, pxpipe()));

    expect(alertIn(pxpipe())).toBeNull();
    expect(pending.json).toHaveBeenCalledTimes(1);

    await act(async () => pending.resolve({}));
    await settle();
    expect(alertIn(pxpipe())).toBeNull();
  });
});
