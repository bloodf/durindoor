// @vitest-environment happy-dom
/**
 * #2305: the endpoint page's tunnel writes and Tailscale checks go through the
 * shared JSON client. The real page and the real client run here; only the
 * transport (`fetch`) is scripted, so each test pins the wire request, which
 * responses get parsed, and what the user sees for every rejected shape.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { within } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TUNNEL_PING_INTERVAL_MS } from "../../src/app/(dashboard)/dashboard/endpoint/endpointConstants.js";

const fetchSettings = vi.hoisted(() => vi.fn(async () => ({ requireApiKey: true, requireLogin: true, hasPassword: true })));
vi.mock("@/store/settingsStore", () => ({
  default: { getState: () => ({ fetchSettings }) },
}));
vi.mock("../../src/app/(dashboard)/dashboard/endpoint/components/MonitoringStrip", () => ({ default: () => null }));

const { default: EndpointPageClient } = await import("../../src/app/(dashboard)/dashboard/endpoint/EndpointPageClient.jsx");

const ENABLE = "/api/tunnel/enable";
const CHECK = "/api/tunnel/tailscale-check";
const TS_ENABLE = "/api/tunnel/tailscale-enable";
const DISABLE = "/api/tunnel/disable";
const TS_DISABLE = "/api/tunnel/tailscale-disable";
const STATUS = "/api/tunnel/status";
const CF = "https://cf.example";
const TS = "https://ts.example";
/** Interval between two Tailscale login / Funnel polls in the page. */
const TS_POLL_MS = 3000;

/** A response whose `json` is observable, so tests can tell whether a body was read. */
const reply = (status, json) => ({ ok: status >= 200 && status < 300, status, statusText: "", json: vi.fn(json) });
const body = (status, value) => reply(status, async () => value);
const unreadable = (status) => reply(status, async () => { throw new SyntaxError("Unexpected token <"); });
/** 204/205 carry no body, so a real `json()` rejects. */
const empty = (status) => reply(status, async () => { throw new SyntaxError("Unexpected end of JSON input"); });
const offline = () => new TypeError("offline");
const aborted = () => new DOMException("The operation was aborted.", "AbortError");

let host, root, script, calls;

beforeEach(async () => {
  vi.useFakeTimers();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.ui = "v5";
  script = {};
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (...args) => {
    const url = String(args[0]);
    calls.push(args);
    if (url === STATUS) return script[STATUS]?.shift() ?? body(200, { tunnel: { enabled: false }, tailscale: { enabled: false } });
    if (url === `${CF}/api/health` || url === `${TS}/api/health`) return { ok: true };
    const next = script[url]?.shift();
    if (!next) throw new Error(`unexpected fetch ${url}`);
    if (next instanceof Error) throw next;
    return next;
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root.render(React.createElement(EndpointPageClient)); await vi.advanceTimersByTimeAsync(0); });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.documentElement.removeAttribute("data-ui");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const advance = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const click = (element) => act(async () => { element.click(); await vi.advanceTimersByTimeAsync(0); });
const row = (label) => within(host).getByText(label, { selector: "span" }).closest("div.flex");
const rowButton = (label, name) => within(row(label)).getByRole("button", { name });
const requests = (url) => calls.filter(([called]) => called === url);

async function startTunnel() {
  await click(rowButton("Tunnel", "Enable"));
  await click(within(document.body).getByRole("button", { name: "Start Tunnel" }));
}

const openTailscale = () => click(rowButton("Tailscale", "Enable"));
const installed = () => body(200, { installed: true, hasCachedPassword: true });

/** The row's own disable action: an icon button named after the endpoint. */
const disableAction = (label) => host.querySelector(`button[aria-label="${label}"]`);
/** The confirmation button inside the open disable modal. */
const confirmAction = () => [...document.querySelectorAll("button")].find((button) => button.textContent.trim() === "Disable");
/** The status sync the page runs when its tab becomes visible again. */
const resync = () => act(async () => { document.dispatchEvent(new Event("visibilitychange")); await vi.advanceTimersByTimeAsync(0); });

/** Every way a disable write can fail, and the message the page ends up showing. */
const DISABLE_FAILURES = (fallback) => [
  ["a refused write's own error", () => body(500, { error: "still active" }), "still active"],
  ["the fixed label when the refusal has no error", () => body(500, {}), fallback],
  ["a null refusal body as a failed disable", () => body(500, null), fallback],
  ["the parse error of a malformed refusal", () => unreadable(502), "Unexpected token <"],
  ["the parse error of a 204", () => empty(204), "Unexpected end of JSON input"],
  ["a network failure", offline, "offline"],
];

/** Brings the Cloudflare tunnel up so its row offers a disable action. */
async function enableTunnel() {
  script[ENABLE] = [body(200, { tunnelUrl: CF })];
  await startTunnel();
  await advance(TUNNEL_PING_INTERVAL_MS);
  expect(host.textContent).toContain(`${CF}/v1`);
}

/** Brings Tailscale up so its row offers a disable action. */
async function enableTailscale() {
  script[CHECK] = [installed()];
  script[TS_ENABLE] = [body(200, { success: true, tunnelUrl: TS })];
  await openTailscale();
  await advance(TUNNEL_PING_INTERVAL_MS);
  expect(host.textContent).toContain(`${TS}/v1`);
}

describe("Cloudflare tunnel enable", () => {
  it.each([
    ["a rejected write's own error", () => body(500, { error: "cloudflared refused" }), "cloudflared refused"],
    ["the fixed label when the rejection has no error", () => body(500, {}), "Failed to enable tunnel"],
    ["a null rejection body as a failed activation", () => body(500, null), "Failed to enable tunnel"],
    ["a null success body as a missing endpoint", () => body(200, null), "No tunnel URL returned"],
    ["the parse error of a malformed rejection", () => unreadable(502), "Unexpected token <"],
    ["the parse error of a malformed success", () => unreadable(200), "Unexpected token <"],
    ["the parse error of a 204", () => empty(204), "Unexpected end of JSON input"],
    ["the parse error of a 205", () => empty(205), "Unexpected end of JSON input"],
    ["a missing tunnel URL", () => body(200, {}), "No tunnel URL returned"],
    ["a network failure", offline, "offline"],
    ["an aborted request", aborted, "The operation was aborted."],
  ])("shows %s, clears loading, and allows a retry", async (_name, failure, message) => {
    script[ENABLE] = [failure(), body(200, { tunnelUrl: CF })];
    await startTunnel();

    expect(within(row("Tunnel")).getByText(message)).toBeTruthy();
    expect(host.textContent).not.toContain("Creating tunnel...");
    // Bodyless, header-free write.
    expect(requests(ENABLE)).toEqual([[ENABLE, { method: "POST" }]]);

    await startTunnel();
    await advance(TUNNEL_PING_INTERVAL_MS);
    expect(requests(ENABLE)).toHaveLength(2);
    expect(host.textContent).toContain(`${CF}/v1`);
    expect(within(row("Tunnel")).queryByText(message)).toBeNull();
  });
});

describe("Tailscale install check", () => {
  it.each([
    ["a rejected check", () => body(500, { installed: true, hasCachedPassword: true })],
    ["a malformed body", () => unreadable(200)],
    ["a null body", () => body(200, null)],
    ["a 204", () => empty(204)],
    ["a network failure", offline],
    ["an aborted request", aborted],
  ])("treats %s as not installed and never connects", async (_name, failure) => {
    const response = failure();
    script[CHECK] = [response];
    await openTailscale();

    expect(document.body.textContent).toContain("Tailscale is not installed.");
    expect(requests(TS_ENABLE)).toEqual([]);
    expect(requests(CHECK)).toEqual([[CHECK]]);
    // A non-OK check is decided by status alone.
    if (response.ok === false) expect(response.json).not.toHaveBeenCalled();
  });
});

describe("Tailscale connect", () => {
  it.each([
    ["a rejected write's own error", () => body(500, { error: "funnel refused", success: true }), "funnel refused"],
    ["the fixed label when the rejection has no error", () => body(500, {}), "Failed to connect"],
    ["a null rejection body as a failed connection", () => body(500, null), "Failed to connect"],
    ["an incomplete connection", () => body(200, { success: true }), "No Tailscale URL returned"],
    ["the parse error of a malformed rejection", () => unreadable(502), "Unexpected token <"],
    ["the parse error of a 204", () => empty(204), "Unexpected end of JSON input"],
    ["a network failure", offline, "offline"],
    ["an aborted request", aborted, "The operation was aborted."],
  ])("shows %s, clears loading, and allows a retry", async (_name, failure, message) => {
    script[CHECK] = [installed(), installed()];
    script[TS_ENABLE] = [failure(), body(200, { success: true, tunnelUrl: TS })];
    await openTailscale();

    expect(within(row("Tailscale")).getByText(message)).toBeTruthy();
    expect(host.textContent).not.toContain("Connecting...");
    expect(requests(TS_ENABLE)).toEqual([[TS_ENABLE, { method: "POST" }]]);

    await openTailscale();
    await advance(TUNNEL_PING_INTERVAL_MS);
    expect(host.textContent).toContain(`${TS}/v1`);
    expect(within(row("Tailscale")).queryByText(message)).toBeNull();
  });

  it("retries unusable login and Funnel polls, then renders the rejected Funnel body", async () => {
    const rejectedCheck = body(503, { loggedIn: true });
    const loggedIn = () => body(200, { loggedIn: true });
    script[CHECK] = [installed(), rejectedCheck, unreadable(200), body(200, null), loggedIn(), loggedIn()];
    script[TS_ENABLE] = [
      body(200, { needsLogin: true, authUrl: "https://login.example" }),
      // First start after login is unreadable: back to the login poll.
      unreadable(200),
      body(500, { funnelNotEnabled: true, enableUrl: "https://funnel.example" }),
      // Funnel polls.
      offline(),
      unreadable(500),
      body(500, null),
      body(500, { funnelNotEnabled: true, error: "not yet" }),
      body(500, { success: true, error: "funnel blocked" }),
    ];
    await openTailscale();
    expect(host.textContent).toContain("Login required");

    for (let poll = 0; poll < 3; poll++) await advance(TS_POLL_MS);
    expect(rejectedCheck.json).not.toHaveBeenCalled();
    expect(requests(TS_ENABLE)).toHaveLength(1);

    await advance(TS_POLL_MS);
    await advance(TS_POLL_MS);
    expect(requests(TS_ENABLE)).toHaveLength(3);
    expect(host.textContent).toContain("enable Funnel");

    for (let poll = 0; poll < 5; poll++) await advance(TS_POLL_MS);
    expect(within(row("Tailscale")).getByText("funnel blocked")).toBeTruthy();
    expect(requests(CHECK)).toEqual(Array(6).fill([CHECK]));
    expect(requests(TS_ENABLE)).toEqual(Array(8).fill([TS_ENABLE, { method: "POST" }]));
    expect(script[TS_ENABLE]).toEqual([]);
  });

  it("finishes a Funnel poll that succeeds", async () => {
    script[CHECK] = [installed()];
    script[TS_ENABLE] = [
      body(200, { funnelNotEnabled: true, enableUrl: "https://funnel.example" }),
      body(200, { success: true, tunnelUrl: TS }),
    ];
    await openTailscale();
    await advance(TS_POLL_MS);
    await advance(TUNNEL_PING_INTERVAL_MS);

    expect(host.textContent).toContain(`${TS}/v1`);
    expect(host.textContent).not.toContain("enable Funnel");
  });
});

describe("Cloudflare tunnel disable", () => {
  it("sends the shared client's bodyless write and clears the endpoint", async () => {
    await enableTunnel();

    script[DISABLE] = [body(200, { success: true })];
    await click(disableAction("Disable Cloudflare tunnel"));
    await click(confirmAction());

    // Bodyless, header-free write: the shared client adds no JSON Content-Type.
    expect(requests(DISABLE)).toEqual([[DISABLE, { method: "POST" }]]);
    // The endpoint is gone: no URL, no disable action, and the enable action is back.
    expect(host.textContent).not.toContain(`${CF}/v1`);
    expect(disableAction("Disable Cloudflare tunnel")).toBeNull();
    expect(within(row("Tunnel")).getByRole("button", { name: "Enable" })).toBeTruthy();
    // The confirmation is dismissed on success.
    expect(confirmAction()).toBeUndefined();
  });

  it.each(DISABLE_FAILURES("Failed to disable tunnel"))("keeps the endpoint and shows %s", async (_name, failure, message) => {
    await enableTunnel();

    script[DISABLE] = [failure()];
    await click(disableAction("Disable Cloudflare tunnel"));
    await click(confirmAction());

    expect(requests(DISABLE)).toEqual([[DISABLE, { method: "POST" }]]);
    // A failed write leaves the endpoint alone: the URL stays and the row keeps its action.
    expect(host.textContent).toContain(`${CF}/v1`);
    expect(disableAction("Disable Cloudflare tunnel")).toBeTruthy();
    // The confirmation stays open and usable again: the finally block reset the loading flag.
    expect(confirmAction()).toBeTruthy();
    expect(confirmAction().disabled).toBe(false);
    expect(document.body.querySelector("dialog").textContent).toContain(message);

    // The status sync reports the endpoint gone, so the row surfaces the stored message.
    await resync();
    expect(within(row("Tunnel")).getByText(message)).toBeTruthy();
  });
});

describe("Tailscale disable", () => {
  it("sends the shared client's bodyless write and clears the endpoint", async () => {
    await enableTailscale();

    script[TS_DISABLE] = [body(200, { success: true })];
    await click(disableAction("Disable Tailscale"));
    await click(confirmAction());

    // Bodyless, header-free write: the shared client adds no JSON Content-Type.
    expect(requests(TS_DISABLE)).toEqual([[TS_DISABLE, { method: "POST" }]]);
    // The endpoint is gone: no URL, no disable action, and the enable action is back.
    expect(host.textContent).not.toContain(`${TS}/v1`);
    expect(disableAction("Disable Tailscale")).toBeNull();
    expect(within(row("Tailscale")).getByRole("button", { name: "Enable" })).toBeTruthy();
    // The confirmation is dismissed on success.
    expect(confirmAction()).toBeUndefined();
  });

  it.each(DISABLE_FAILURES("Failed to disable Tailscale"))("keeps the endpoint and shows %s", async (_name, failure, message) => {
    await enableTailscale();

    script[TS_DISABLE] = [failure()];
    await click(disableAction("Disable Tailscale"));
    await click(confirmAction());

    expect(requests(TS_DISABLE)).toEqual([[TS_DISABLE, { method: "POST" }]]);
    // A failed write leaves the endpoint alone: the URL stays and the row keeps its action.
    expect(host.textContent).toContain(`${TS}/v1`);
    expect(disableAction("Disable Tailscale")).toBeTruthy();
    // The confirmation stays open and usable again: the finally block reset the loading flag.
    expect(confirmAction()).toBeTruthy();
    expect(confirmAction().disabled).toBe(false);
    expect(document.body.querySelector("dialog").textContent).toContain(message);

    // The status sync reports the endpoint gone, so the row surfaces the stored message.
    await resync();
    expect(within(row("Tailscale")).getByText(message)).toBeTruthy();
  });
});

describe("endpoint setup cancellation", () => {
  it("confirms a stop, disables Cloudflare and ignores a late enable result", async () => {
    let finish;
    script[ENABLE] = [new Promise((done) => { finish = done; })];
    script[DISABLE] = [body(200, { success: true })];
    await startTunnel();
    await click(disableAction("Stop creating tunnel"));
    expect(requests(DISABLE)).toHaveLength(0);
    await click(confirmAction());
    expect(requests(DISABLE)).toEqual([[DISABLE, { method: "POST" }]]);
    const reads = requests(STATUS).length;
    await act(async () => finish(body(200, { tunnelUrl: CF })));
    await advance(2 * TUNNEL_PING_INTERVAL_MS);
    expect(requests(STATUS)).toHaveLength(reads);
    expect(requests(`${CF}/api/health`)).toHaveLength(0);
    expect(host.textContent).not.toContain(`${CF}/v1`);
    expect(rowButton("Tunnel", "Enable")).toBeTruthy();
  });

  it.each([
    { needsLogin: true, authUrl: "https://login.example" },
    { funnelNotEnabled: true, enableUrl: "https://funnel.example" },
  ])("stops retrying Funnel setup after a confirmed disable (%o)", async (pending) => {
    script[CHECK] = [installed(), body(200, { loggedIn: true })];
    script[TS_ENABLE] = [body(200, pending), body(200, { success: true, tunnelUrl: TS })];
    script[TS_DISABLE] = [body(200, { success: true })];
    await openTailscale();
    await click(disableAction("Stop Tailscale setup"));
    expect(requests(TS_DISABLE)).toHaveLength(0);
    await click(confirmAction());
    expect(requests(TS_DISABLE)).toEqual([[TS_DISABLE, { method: "POST" }]]);
    await advance(2 * TS_POLL_MS);
    expect(requests(CHECK)).toHaveLength(1);
    expect(requests(TS_ENABLE)).toHaveLength(1);
    expect(rowButton("Tailscale", "Enable")).toBeTruthy();
  });

  it("keeps the last confirmed endpoint after an incomplete status read", async () => {
    await enableTunnel();
    script[STATUS] = [body(200, { tunnel: {} })];
    await resync();
    expect(host.textContent).toContain(`${CF}/v1`);
  });

  it("ignores a late active status from before disable", async () => {
    await enableTunnel();
    let finish;
    script[STATUS] = [new Promise((done) => { finish = done; })];
    script[DISABLE] = [body(200, { success: true })];
    await resync();
    await click(disableAction("Disable Cloudflare tunnel"));
    await click(confirmAction());
    await act(async () => finish(body(200, { tunnel: { enabled: true, tunnelUrl: CF }, tailscale: { enabled: false } })));
    expect(rowButton("Tunnel", "Enable")).toBeTruthy();
    expect(disableAction("Disable Cloudflare tunnel")).toBeNull();
  });
});

it("keeps long external URLs selectable and copies each complete value beside a nonshrinking label", async () => {
  const path = "a".repeat(180);
  script[STATUS] = [body(200, {
    tunnel: { enabled: false, externalTunnel: { tunnelUrl: `${CF}/${path}` } },
    tailscale: { enabled: false, systemTailscale: { tunnelUrl: `${TS}/${path}` } },
  })];
  fetchSettings.mockResolvedValueOnce({ requireLogin: true, hasPassword: true, requireApiKey: false });
  await act(async () => root.render(React.createElement(EndpointPageClient, { key: "external" })));
  expect(host.textContent).toContain("your endpoint is publicly accessible without authentication.");
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  try {
    for (const [label, base] of [["tunnel", CF], ["Tailscale", TS]]) {
      const field = within(host).getByLabelText(`External ${label} URL`);
      const indicator = within(field.parentElement).getByText("External");
      expect(indicator.classList.contains("shrink-0")).toBe(true);
      expect(indicator.classList.contains("whitespace-nowrap")).toBe(true);
      expect(field.classList.contains("flex-1")).toBe(true);
      expect(field.parentElement.parentElement.classList.contains("flex-wrap")).toBe(true);
      expect(field.readOnly).toBe(true);
      field.focus();
      const url = `${base}/${path}/v1`;
      expect(field.value.slice(field.selectionStart, field.selectionEnd)).toBe(url);
      await click(within(host).getByRole("button", { name: `Copy external ${label} URL` }));
      expect(write).toHaveBeenLastCalledWith(url);
    }
  } finally {
    write.mockRestore();
  }
});

it("opens on fresh settings without writing the optional API key preference", async () => {
  expect(host.textContent).toContain("Requests need a valid API key.");
  fetchSettings.mockResolvedValueOnce({ requireLogin: true, hasPassword: false });
  await act(async () => root.render(React.createElement(EndpointPageClient, { key: "first-run" })));
  expect(host.textContent).toContain("Connection URLs");
  expect(host.textContent).toContain("Requests can omit the API key.");
  expect(host.textContent).not.toContain("Requests need a valid API key.");
  expect(within(host).getByRole("switch", { name: "Require API key" }).getAttribute("aria-checked")).toBe("false");
  expect(calls.every(([url]) => url === STATUS)).toBe(true);
});

it.each([null, {}, { requireLogin: true, requireApiKey: "false" }, { requireLogin: true, requireApiKey: null }])(
  "keeps controls unavailable for malformed settings %j",
  async (settings) => {
    fetchSettings.mockResolvedValueOnce(settings);
    await act(async () => root.render(React.createElement(EndpointPageClient, { key: "invalid" })));
    expect(within(host).getByRole("alert").textContent).toContain("Endpoint configuration is incomplete");
    expect(host.textContent).not.toContain("Connection URLs");
    expect(calls.every(([url]) => url === STATUS)).toBe(true);
  },
);

it("keeps controls unavailable after incomplete startup data until retry confirms settings", async () => {
  script[STATUS] = [body(200, {})];
  await act(async () => root.render(React.createElement(EndpointPageClient, { key: "restart" })));
  expect(within(host).getByRole("alert").textContent).toContain("Endpoint configuration is incomplete");
  expect(host.textContent).not.toContain("Connection URLs");
  await click(within(host).getByRole("button", { name: "Retry" }));
  expect(host.textContent).toContain("Connection URLs");
  expect(requests(ENABLE)).toHaveLength(0);
});
