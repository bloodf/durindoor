// @vitest-environment happy-dom
/**
 * MITM server card lifecycle mutations on the real shared JSON client (#2305).
 * Only `fetch` is synthetic: no service, certificate store or sudo is ever touched.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import MitmServerCard from "../../src/app/(dashboard)/dashboard/cli-tools/components/MitmServerCard.js";
import api from "../../src/shared/utils/api.js";

const URL_PATH = "/api/cli-tools/antigravity-mitm";
const DEFAULT_BASE = "http://localhost:20128";
const SECRET = "fixture-sudo-secret";
const KEY = "fixture-api-key-secret";
const STOPPED = {
  running: false, certExists: true, certTrusted: false, dnsStatus: {},
  hasCachedPassword: true, needsSudoPassword: false, isWin: false,
  mitmRouterBaseUrl: "http://gateway.example:9000",
};
const RUNNING = { ...STOPPED, running: true, certTrusted: true };
const asksPassword = (status) => ({ ...status, hasCachedPassword: false, needsSudoPassword: true });

const ACTIONS = [
  {
    action: "trust-cert", label: "Trust Cert", initial: STOPPED, verb: "patch", method: "PATCH",
    body: (password) => ({ action: "trust-cert", sudoPassword: password }),
  },
  {
    action: "start", label: "Start Server", initial: STOPPED, verb: "post", method: "POST",
    body: (password) => ({
      apiKey: "sk_durindoor", sudoPassword: password,
      mitmRouterBaseUrl: STOPPED.mitmRouterBaseUrl, forceKillPort443: false,
    }),
  },
  {
    action: "stop", label: "Stop Server", initial: RUNNING, verb: "del", method: "DELETE",
    body: (password) => ({ sudoPassword: password }),
  },
];

const requestFor = ({ method, body }, password = "") => [
  URL_PATH,
  { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body(password)) },
];

function reply(body, status = 200) {
  const response = new Response(body, { status });
  vi.spyOn(response, "json");
  return response;
}
const jsonReply = (value, status = 200) => reply(JSON.stringify(value), status);

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

/** A response whose body read is controlled by the test. */
function pendingBodyReply(status) {
  const body = deferred();
  const json = vi.fn(() => body.promise);
  return { response: { ok: status < 300, status, statusText: "", json }, json, body };
}

let host;
let root;
let mounted;
let onStatusChange;
let consoleSpies;

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const button = (name) => [...document.body.querySelectorAll("button")].find((node) => node.textContent.includes(name));
const click = async (name) => { await act(async () => { button(name).click(); }); await flush(); };
const passwordInput = () => document.body.querySelector('input[placeholder="Enter sudo password"]');
const setValue = (node, value) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(node, value);
  node.dispatchEvent(new Event("input", { bubbles: true }));
});

/** Serves queued status reads and mutation replies; an Error entry rejects like a transport failure. */
function stubFetch({ reads = [], writes = [] }) {
  const mock = vi.fn(async (_url, init) => {
    const next = (init?.method ? writes : reads).shift();
    if (next === undefined) throw new Error("unexpected request");
    if (next instanceof Error || next instanceof DOMException) throw next;
    return next;
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}
const mutations = (mock) => mock.mock.calls.filter(([, init]) => init?.method);
const readCount = (mock) => mock.mock.calls.length - mutations(mock).length;

async function render(props = {}) {
  await act(async () => {
    root.render(React.createElement(MitmServerCard, { apiKeys: [], cloudEnabled: false, onStatusChange, ...props }));
  });
  await flush();
}

async function unmount() {
  if (!mounted) return;
  mounted = false;
  await act(async () => root.unmount());
}

/** Click an action, confirming the trust dialog when needed. */
async function triggerAction(label) {
  await click(label);
  if (label === "Trust Cert") {
    const confirm = [...document.body.querySelectorAll("dialog button")].find((node) => node.textContent.includes("Trust Cert"));
    await act(async () => { confirm.click(); });
    await flush();
  }
}

/** Click an action that needs a sudo password and confirm it. */
async function confirmWithPassword(label) {
  await triggerAction(label);
  await setValue(passwordInput(), SECRET);
  await click("Confirm");
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.ui = "v5";
  onStatusChange = vi.fn();
  consoleSpies = ["log", "info", "warn", "error", "debug"].map((name) => vi.spyOn(console, name));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  mounted = true;
});
afterEach(async () => {
  const logged = consoleSpies.flatMap((spy) => spy.mock.calls).flat().map(String).join("\n");
  await unmount();
  host.remove();
  document.documentElement.removeAttribute("data-ui");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  expect(logged).not.toContain(SECRET);
  expect(logged).not.toContain(KEY);
});

describe.each(ACTIONS)("$method $action", (spec) => {
  it.each([
    ["a JSON body", () => jsonReply({ success: true })],
    ["a malformed body", () => reply("<html>")],
    ["a JSON null body", () => reply("null")],
    ["a 204", () => reply(null, 204)],
  ])("uses the shared client and succeeds without reading %s", async (_label, make) => {
    const verb = vi.spyOn(api, spec.verb);
    const accepted = make();
    const fetchMock = stubFetch({ reads: [jsonReply(spec.initial), jsonReply(spec.initial)], writes: [accepted] });
    await render();
    await triggerAction(spec.label);
    expect(verb).toHaveBeenCalledTimes(1);
    expect(mutations(fetchMock)).toStrictEqual([requestFor(spec)]);
    expect(accepted.json).not.toHaveBeenCalled();
    expect(readCount(fetchMock)).toBe(2);
    expect(onStatusChange).toHaveBeenCalledTimes(2);
    expect(button(spec.label).disabled).toBe(false);
  });

  it("does not wait for a pending accepted body", async () => {
    const accepted = pendingBodyReply(200);
    const fetchMock = stubFetch({ reads: [jsonReply(spec.initial), jsonReply(spec.initial)], writes: [accepted.response] });
    await render();
    await triggerAction(spec.label);
    expect(accepted.json).not.toHaveBeenCalled();
    expect(readCount(fetchMock)).toBe(2);
    expect(button(spec.label).disabled).toBe(false);
  });

  it("sends the typed sudo password, then closes the modal and clears it", async () => {
    const initial = asksPassword(spec.initial);
    const fetchMock = stubFetch({ reads: [jsonReply(initial), jsonReply(initial)], writes: [jsonReply({ success: true })] });
    await render();
    await confirmWithPassword(spec.label);
    expect(mutations(fetchMock)).toStrictEqual([requestFor(spec, SECRET)]);
    expect(passwordInput()?.closest("dialog")?.open ?? false).toBe(false);
    await triggerAction(spec.label);
    expect(passwordInput().value).toBe("");
  });

  it.each([
    ["the server's error", () => jsonReply({ error: "Missing sudoPassword" }, 400), "Missing sudoPassword"],
    ["the fixed label for malformed JSON", () => reply("<html>", 502), `Failed to ${spec.action} MITM server`],
    ["the fixed label for an empty body", () => reply("", 500), `Failed to ${spec.action} MITM server`],
    ["the fixed label without an error field", () => jsonReply({}, 500), `Failed to ${spec.action} MITM server`],
    ["the fixed label for a non-object body", () => jsonReply(7, 500), `Failed to ${spec.action} MITM server`],
    ["a TypeError for JSON null", () => reply("null", 500), "Cannot read properties of null"],
  ])("shows %s on HTTP rejection without refreshing", async (_label, make, message) => {
    const rejected = make();
    const fetchMock = stubFetch({ reads: [jsonReply(spec.initial)], writes: [rejected] });
    await render();
    await triggerAction(spec.label);
    expect(host.textContent).toContain(message);
    expect(rejected.json).toHaveBeenCalledTimes(1);
    expect(readCount(fetchMock)).toBe(1);
    expect(onStatusChange).toHaveBeenCalledTimes(1);
    expect(button(spec.label).disabled).toBe(false);
  });

  it("stays pending until a rejected body arrives", async () => {
    const rejected = pendingBodyReply(500);
    const fetchMock = stubFetch({ reads: [jsonReply(spec.initial)], writes: [rejected.response] });
    await render();
    await triggerAction(spec.label);
    expect(rejected.json).toHaveBeenCalledTimes(1);
    expect(button(spec.label).disabled).toBe(true);
    await act(async () => { button(spec.label).click(); });
    expect(mutations(fetchMock)).toHaveLength(1);
    await act(async () => { rejected.body.resolve({ error: "late rejection" }); });
    await flush();
    expect(host.textContent).toContain("late rejection");
    expect(button(spec.label).disabled).toBe(false);
  });

  it("reads an aborted rejection body as the fixed label", async () => {
    const rejected = pendingBodyReply(500);
    stubFetch({ reads: [jsonReply(spec.initial)], writes: [rejected.response] });
    await render();
    await triggerAction(spec.label);
    await act(async () => { rejected.body.reject(new DOMException("body aborted", "AbortError")); });
    await flush();
    expect(host.textContent).toContain(`Failed to ${spec.action} MITM server`);
    expect(host.textContent).not.toContain("body aborted");
  });

  it.each([
    ["a network failure", () => new TypeError("Connection interrupted"), "Connection interrupted"],
    ["an abort", () => new DOMException("The request was aborted", "AbortError"), "The request was aborted"],
    ["a failure without a message", () => new TypeError(""), "Network error"],
  ])("shows %s, keeps the password modal and sends no refresh", async (_label, make, message) => {
    const fetchMock = stubFetch({ reads: [jsonReply(asksPassword(spec.initial))], writes: [make()] });
    await render();
    await confirmWithPassword(spec.label);
    expect(host.textContent).toContain(message);
    expect(host.textContent).not.toContain(`Failed to ${spec.action} MITM server`);
    expect(passwordInput().value).toBe(SECRET);
    expect(button("Confirm").disabled).toBe(false);
    expect(readCount(fetchMock)).toBe(1);
  });
});

describe("start payload", () => {
  const sentBody = (fetchMock) => JSON.parse(mutations(fetchMock)[0][1].body);

  async function startWith({ props, key, base }) {
    const fetchMock = stubFetch({ reads: [jsonReply(STOPPED), jsonReply(STOPPED)], writes: [jsonReply({})] });
    await render(props);
    if (key !== undefined) await setValue(host.querySelector('[aria-label="API key"]'), key);
    if (base !== undefined) await setValue(host.querySelector('[aria-label="DurinDoor base URL"]'), base);
    await click("Start Server");
    return sentBody(fetchMock);
  }

  it("trims a pasted key and base URL", async () => {
    expect(await startWith({ key: `  ${KEY}  `, base: "  http://other.example:1  " })).toStrictEqual({
      apiKey: KEY, sudoPassword: "", mitmRouterBaseUrl: "http://other.example:1", forceKillPort443: false,
    });
  });

  it("sends a null key with cloud enabled and the default base for a blank one", async () => {
    expect(await startWith({ props: { cloudEnabled: true }, key: "  ", base: "  " })).toStrictEqual({
      apiKey: null, sudoPassword: "", mitmRouterBaseUrl: DEFAULT_BASE, forceKillPort443: false,
    });
  });
});

describe("port 443 conflict", () => {
  const conflict = () => jsonReply({ error: "busy", code: "PORT_443_BUSY", portOwner: { name: "fixture-proxy", pid: 4242 } }, 409);

  it("retries with the same password and the force flag, then clears the conflict", async () => {
    const start = ACTIONS[1];
    const fetchMock = stubFetch({
      reads: [jsonReply(asksPassword(STOPPED)), jsonReply(RUNNING)],
      writes: [conflict(), jsonReply({ success: true })],
    });
    await render();
    await confirmWithPassword("Start Server");
    expect(document.body.textContent).toContain("fixture-proxy (PID 4242)");
    expect(document.body.textContent).not.toContain(SECRET);
    await click("Kill & Start");
    expect(mutations(fetchMock)).toStrictEqual([
      requestFor(start, SECRET),
      requestFor({ method: "POST", body: (password) => ({ ...start.body(password), forceKillPort443: true }) }, SECRET),
    ]);
    expect(document.body.textContent).not.toContain("fixture-proxy");
    expect(button("Stop Server")).toBeTruthy();
  });

  it("shows the error when the conflict names no port owner", async () => {
    stubFetch({ reads: [jsonReply(STOPPED)], writes: [jsonReply({ error: "port busy", code: "PORT_443_BUSY" }, 409)] });
    await render();
    await click("Start Server");
    expect(host.textContent).toContain("port busy");
    expect(document.body.textContent).not.toContain("Kill & Start");
  });
});

describe("ordering", () => {
  it("holds the action lock until the follow-up status read finishes", async () => {
    const refresh = deferred();
    const fetchMock = stubFetch({
      reads: [jsonReply(STOPPED), refresh.promise],
      writes: [jsonReply({ success: true })],
    });
    await render();
    await click("Start Server");
    expect(readCount(fetchMock)).toBe(2);
    expect(button("Start Server").disabled).toBe(true);
    await act(async () => { button("Start Server").click(); });
    expect(mutations(fetchMock)).toHaveLength(1);
    await act(async () => { refresh.resolve(jsonReply(RUNNING)); });
    await flush();
    expect(button("Stop Server").disabled).toBe(false);
  });

  it("sends one mutation for two clicks and passes no abort signal", async () => {
    const write = deferred();
    const fetchMock = stubFetch({ reads: [jsonReply(STOPPED), jsonReply(RUNNING)], writes: [write.promise] });
    await render();
    await act(async () => { button("Start Server").click(); button("Start Server").click(); });
    expect(mutations(fetchMock)).toHaveLength(1);
    expect(mutations(fetchMock)[0][1]).not.toHaveProperty("signal");
    await act(async () => { write.resolve(jsonReply({ success: true })); });
    await flush();
  });

  it("still refreshes status when the action settles after unmount", async () => {
    const write = deferred();
    const fetchMock = stubFetch({ reads: [jsonReply(STOPPED), jsonReply(RUNNING)], writes: [write.promise] });
    await render();
    await click("Start Server");
    await unmount();
    await act(async () => { write.resolve(jsonReply({ success: true })); });
    await flush();
    expect(readCount(fetchMock)).toBe(2);
    expect(onStatusChange).toHaveBeenLastCalledWith(RUNNING);
  });

  it("keeps the trust confirmation ahead of the PATCH", async () => {
    const spec = ACTIONS[0];
    const fetchMock = stubFetch({ reads: [jsonReply(STOPPED), jsonReply(STOPPED)], writes: [jsonReply({ success: true })] });
    await render();
    await click("Trust Cert");
    expect(mutations(fetchMock)).toHaveLength(0);
    const confirm = [...document.body.querySelectorAll("dialog button")].find((node) => node.textContent.includes("Trust Cert"));
    await act(async () => { confirm.click(); });
    await flush();
    expect(mutations(fetchMock)).toStrictEqual([requestFor(spec)]);
  });
});
