// @vitest-environment happy-dom
/**
 * Behavioral contract for the MITM server card's dashboard JSON calls (#2305).
 * The status read goes through the shared client; the lifecycle mutations stay on raw fetch.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import MitmServerCard from "../../src/app/(dashboard)/dashboard/cli-tools/components/MitmServerCard.js";
import api from "../../src/shared/utils/api.js";

const URL_PATH = "/api/cli-tools/antigravity-mitm";
const DEFAULT_BASE = "http://localhost:20128";
const JSON_HEADERS = { "Content-Type": "application/json" };
const STOPPED = {
  running: false, certExists: true, certTrusted: false, dnsStatus: {},
  hasCachedPassword: true, needsSudoPassword: false, isWin: false,
  mitmRouterBaseUrl: "http://gateway.example:9000",
};
const RUNNING = { ...STOPPED, running: true, certTrusted: true };

/** A real Response, with `json` spied so tests can tell whether the body was read. */
function reply(body, status = 200) {
  const response = new Response(body, { status });
  vi.spyOn(response, "json");
  return response;
}
const jsonReply = (value, status = 200) => reply(JSON.stringify(value), status);

let host;
let root;
let onStatusChange;

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const button = (name) => [...document.body.querySelectorAll("button")].find((node) => node.textContent.includes(name));
const click = async (name) => { await act(async () => { button(name).click(); }); await flush(); };
const baseUrl = () => host.querySelector('[aria-label="DurinDoor base URL"]').value;
const setValue = (node, value) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(node, value);
  node.dispatchEvent(new Event("input", { bubbles: true }));
});

/** Serves queued status reads and mutation replies; an Error entry rejects like a network failure. */
function stubFetch({ reads = [], writes = [] }) {
  const mock = vi.fn(async (_url, init) => {
    const next = (init?.method ? writes : reads).shift();
    if (!next) throw new Error("unexpected request");
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}
const mutations = (mock) => mock.mock.calls.filter(([, init]) => init?.method);

async function render() {
  await act(async () => {
    root.render(React.createElement(MitmServerCard, { apiKeys: [], cloudEnabled: false, onStatusChange }));
  });
  await flush();
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.ui = "v5";
  onStatusChange = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.documentElement.removeAttribute("data-ui");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("status read", () => {
  it("uses the shared client while sending a bare one-argument fetch", async () => {
    const get = vi.spyOn(api, "get");
    const fetchMock = stubFetch({ reads: [jsonReply(STOPPED)] });
    await render();
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith(URL_PATH, {
      defaultHeaders: false, skipErrorBody: true, strictJson: true, parseEmptyJson: true,
    });
    expect(fetchMock.mock.calls).toEqual([[URL_PATH]]);
    expect(onStatusChange.mock.calls).toEqual([[STOPPED]]);
    expect(baseUrl()).toBe(STOPPED.mitmRouterBaseUrl);
    expect(button("Start Server").disabled).toBe(false);
  });

  it.each([401, 403, 500])("leaves status unloaded and the body unread on HTTP %s", async (code) => {
    const rejected = jsonReply(RUNNING, code);
    stubFetch({ reads: [rejected] });
    await render();
    expect(rejected.json).not.toHaveBeenCalled();
    expect(onStatusChange).not.toHaveBeenCalled();
    expect(baseUrl()).toBe(DEFAULT_BASE);
    // No status yet: the fallback would have enabled Start.
    expect(button("Start Server").disabled).toBe(true);
  });

  it.each([
    ["a network failure", () => new TypeError("Failed to fetch")],
    ["malformed JSON", () => reply("<html>")],
    ["an empty 200", () => reply("")],
    ["a 204", () => reply(null, 204)],
    ["a 205", () => reply(null, 205)],
    ["JSON null", () => reply("null")],
  ])("shows the stopped fallback after %s", async (_label, make) => {
    stubFetch({ reads: [make()] });
    await render();
    expect(host.textContent).toContain("Stopped");
    expect(button("Start Server").disabled).toBe(false);
    expect(button("Trust Cert")).toBeUndefined();
    expect(onStatusChange).not.toHaveBeenCalled();
    expect(baseUrl()).toBe(DEFAULT_BASE);
  });

  it.each([
    ["keeps the last status when the refresh is rejected", () => jsonReply({ error: "nope" }, 500), true],
    ["falls back when the refresh body is malformed", () => reply("{"), false],
  ])("%s", async (_label, refresh, keepsStatus) => {
    stubFetch({ reads: [jsonReply(STOPPED), refresh()], writes: [jsonReply({ success: true })] });
    await render();
    await click("Start Server");
    expect(Boolean(button("Trust Cert"))).toBe(keepsStatus);
    expect(onStatusChange).toHaveBeenCalledTimes(1);
    expect(button("Start Server").disabled).toBe(false);
  });
});

describe("lifecycle mutations", () => {
  it.each([
    ["Trust Cert", STOPPED, "PATCH", { action: "trust-cert", sudoPassword: "" }],
    ["Start Server", STOPPED, "POST", {
      apiKey: "sk_durindoor", sudoPassword: "", mitmRouterBaseUrl: STOPPED.mitmRouterBaseUrl, forceKillPort443: false,
    }],
    ["Stop Server", RUNNING, "DELETE", { sudoPassword: "" }],
  ])("%s keeps its request and succeeds on status alone", async (label, initial, method, body) => {
    const accepted = reply("not json");
    const fetchMock = stubFetch({ reads: [jsonReply(initial), jsonReply(initial)], writes: [accepted] });
    await render();
    await click(label);
    if (label === "Trust Cert") {
      const confirm = [...document.body.querySelectorAll("dialog button")].find((node) => node.textContent.includes("Trust Cert"));
      await act(async () => { confirm.click(); });
      await flush();
    }
    expect(mutations(fetchMock)).toEqual([[URL_PATH, { method, headers: JSON_HEADERS, body: JSON.stringify(body) }]]);
    expect(accepted.json).not.toHaveBeenCalled();
    expect(onStatusChange).toHaveBeenCalledTimes(2);
    expect(host.textContent).not.toContain("Failed to");
  });

  it.each([
    ["the server's error", () => jsonReply({ error: "Missing apiKey" }, 400), "Missing apiKey"],
    ["the fixed label for malformed JSON", () => reply("<html>", 502), "Failed to start MITM server"],
    ["the fixed label for an empty body", () => reply("", 500), "Failed to start MITM server"],
    ["the network error", () => new TypeError("Connection interrupted"), "Connection interrupted"],
  ])("shows %s and allows a retry", async (_label, make, message) => {
    const fetchMock = stubFetch({
      reads: [jsonReply(STOPPED), jsonReply(RUNNING)],
      writes: [make(), jsonReply({ success: true })],
    });
    await render();
    await click("Start Server");
    expect(host.textContent).toContain(message);
    expect(button("Start Server").disabled).toBe(false);
    await click("Start Server");
    expect(mutations(fetchMock)).toHaveLength(2);
    expect(host.textContent).not.toContain(message);
    expect(button("Stop Server").disabled).toBe(false);
  });

  it("does not mask a rejected JSON null body with the fixed label", async () => {
    stubFetch({ reads: [jsonReply(STOPPED)], writes: [reply("null", 500)] });
    await render();
    await click("Start Server");
    expect(host.textContent).toMatch(/Cannot read properties of null/);
    expect(host.textContent).not.toContain("Failed to start MITM server");
    expect(button("Start Server").disabled).toBe(false);
  });

  it("locks duplicate actions while a request is pending", async () => {
    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    const fetchMock = vi.fn((_url, init) => (init?.method ? pending : Promise.resolve(jsonReply(STOPPED))));
    vi.stubGlobal("fetch", fetchMock);
    await render();
    await act(async () => { button("Start Server").click(); button("Start Server").click(); });
    expect(mutations(fetchMock)).toHaveLength(1);
    expect(button("Start Server").disabled).toBe(true);
    await act(async () => { release(jsonReply({ error: "busy" }, 409)); });
    await flush();
    expect(button("Start Server").disabled).toBe(false);
    expect(host.textContent).toContain("busy");
  });

  it("keeps the sudo password out of the page across a port 443 conflict", async () => {
    const secret = "fixture-sudo-secret";
    const fetchMock = stubFetch({
      reads: [jsonReply({ ...STOPPED, hasCachedPassword: false, needsSudoPassword: true }), jsonReply(RUNNING)],
      writes: [
        jsonReply({ error: "busy", code: "PORT_443_BUSY", portOwner: { name: "fixture-proxy", pid: 4242 } }, 409),
        jsonReply({ success: true }),
      ],
    });
    await render();
    await click("Start Server");
    expect(mutations(fetchMock)).toHaveLength(0);
    await setValue(document.body.querySelector('input[placeholder="Enter sudo password"]'), secret);
    await click("Confirm");
    expect(document.body.textContent).toContain("fixture-proxy (PID 4242)");
    expect(document.body.textContent).not.toContain(secret);
    await click("Kill & Start");
    expect(mutations(fetchMock).map(([, init]) => JSON.parse(init.body))).toMatchObject([
      { sudoPassword: secret, forceKillPort443: false },
      { sudoPassword: secret, forceKillPort443: true },
    ]);
    expect(document.body.textContent).not.toContain("fixture-proxy");
    expect(button("Stop Server")).toBeTruthy();
  });
});
