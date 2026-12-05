// @vitest-environment happy-dom
// #2305: AntigravityToolCard's alias save on the shared client. The card and the client are real;
// only fetch is synthetic, so nothing here reaches a server or a MITM operation.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AntigravityToolCard from "@/app/(dashboard)/dashboard/cli-tools/components/AntigravityToolCard.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const STATUS_URL = "/api/cli-tools/antigravity-mitm";
const ALIAS_URL = "/api/cli-tools/antigravity-mitm/alias";
const ALIAS_READ_URL = `${ALIAS_URL}?tool=antigravity`;
const TOOL = { name: "Antigravity", description: "MITM tool", defaultModels: [{ alias: "gemini-pro", name: "Gemini Pro" }] };
const SAVED = { "gemini-pro": "openai/gpt-4.1" };
// needsSudoPassword makes "Stop MITM" only open the password modal, which is where the card
// renders success messages. No test confirms it.
const RUNNING = { running: true, needsSudoPassword: true };
const SUCCESS = "Mappings saved!";
const FALLBACK = "Failed to save mappings";

const json = (value, init = { status: 200 }) => new Response(JSON.stringify(value), init);
const raw = (body, status) => new Response(body, { status });
const parseError = (body) => new Response(body).json().then(() => null, (error) => error.message);

/** A response whose body reading is observable and stays pending until released. */
function pendingBody(status) {
  let resolve;
  let reject;
  const body = new Promise((yes, no) => { resolve = yes; reject = no; });
  const response = new Response("", { status });
  const read = vi.spyOn(response, "json").mockImplementation(() => body);
  return { response, read, resolve, reject };
}

let putRoute;
let fetchMock;
const mounted = [];

beforeEach(() => {
  putRoute = () => json({ success: true });
  fetchMock = vi.fn(async (url, init) => {
    if (init?.method === "PUT" && url === ALIAS_URL) return putRoute();
    if (!init && url === ALIAS_READ_URL) return json({ aliases: SAVED });
    return json({});
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
  // Saving mappings must never start, stop or reconfigure the MITM.
  expect(fetchMock.mock.calls.filter(([url, init]) => url === STATUS_URL && init?.method)).toEqual([]);
  for (const { root, host } of mounted.splice(0)) {
    await act(async () => root.unmount());
    host.remove();
  }
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

async function mount() {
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
    initialStatus: RUNNING,
  })));
  await settle();
  return host;
}

const button = (text) => [...document.body.querySelectorAll("button")].find((node) => node.textContent.includes(text));

async function click(node) {
  await act(async () => node.click());
  await settle();
}

const settleWith = async (finish) => {
  await act(async () => finish());
  await settle();
};

const puts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PUT");
const saveButton = () => button("Save Mappings");
const mappingInput = (host) => host.querySelector('input[aria-label="Gemini Pro model"]');
const errorBanner = (host) => host.querySelector(".bg-dd-danger\\/10.text-xs");
const shows = (text) => document.body.textContent.includes(text);

async function type(node, value) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  await act(async () => {
    setter.call(node, value);
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Mounts with the password modal open so both success and error messages are visible. */
async function mountWithMessages() {
  const host = await mount();
  await click(button("Stop MITM"));
  return host;
}

describe("AntigravityToolCard alias save request", () => {
  it("sends the same PUT with the edited mappings and no cache or signal", async () => {
    const host = await mount();
    await type(mappingInput(host), "anthropic/claude");

    await click(saveButton());

    expect(puts()).toHaveLength(1);
    const [url, init] = puts()[0];
    expect(url).toBe(ALIAS_URL);
    expect(init).toStrictEqual({
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: '{"tool":"antigravity","mappings":{"gemini-pro":"anthropic/claude"}}',
    });
  });

  it("holds loading until headers arrive and does not queue a second save", async () => {
    let release;
    putRoute = () => new Promise((resolve) => { release = resolve; });
    await mountWithMessages();

    await click(saveButton());
    expect(saveButton().disabled).toBe(true);
    await click(saveButton());
    expect(puts()).toHaveLength(1);
    expect(shows(SUCCESS)).toBe(false);

    await settleWith(() => release(json({ success: true })));

    expect(saveButton().disabled).toBe(false);
    expect(shows(SUCCESS)).toBe(true);
  });
});

describe("AntigravityToolCard alias save success", () => {
  it("finishes without touching a body that never arrives", async () => {
    const pending = pendingBody(200);
    putRoute = () => pending.response;
    const host = await mountWithMessages();

    await click(saveButton());

    expect(pending.read).not.toHaveBeenCalled();
    expect(pending.response.bodyUsed).toBe(false);
    expect(saveButton().disabled).toBe(false);
    expect(shows(SUCCESS)).toBe(true);
    expect(mappingInput(host).value).toBe("openai/gpt-4.1");
  });

  it.each([
    ["malformed", () => raw("<html>", 200)],
    ["empty", () => raw("", 200)],
    ["JSON null", () => json(null)],
    ["204", () => raw(null, 204)],
    ["205", () => raw(null, 205)],
  ])("succeeds on a %s response", async (_label, response) => {
    putRoute = response;
    const host = await mountWithMessages();

    await click(saveButton());

    expect(shows(SUCCESS)).toBe(true);
    expect(errorBanner(host)).toBeNull();
    expect(saveButton().disabled).toBe(false);
  });
});

describe("AntigravityToolCard alias save failure", () => {
  it.each([
    ["the server's error", () => json({ error: "DNS must be enabled" }, { status: 403 }), async () => "DNS must be enabled"],
    ["the fixed label over statusText", () => json({}, { status: 500, statusText: "Server Exploded" }), async () => FALLBACK],
    ["the fixed label for an empty error", () => json({ error: "" }, { status: 400 }), async () => FALLBACK],
    ["the fixed label for a non-object body", () => json(42, { status: 400 }), async () => FALLBACK],
    ["the parse error of malformed JSON", () => raw("<html>", 502), () => parseError("<html>")],
    ["the parse error of an empty body", () => raw("", 500), () => parseError("")],
    ["the property error of JSON null", () => json(null, { status: 500 }), async () => "Cannot read properties of null (reading 'error')"],
    ["the network error", () => Promise.reject(new TypeError("offline")), async () => "offline"],
    ["the abort", () => Promise.reject(new DOMException("The operation was aborted.", "AbortError")), async () => "The operation was aborted."],
  ])("shows %s, keeps the mappings and allows a retry", async (_label, response, expected) => {
    putRoute = response;
    const host = await mount();
    await type(mappingInput(host), "anthropic/claude");
    const message = await expected();

    await click(saveButton());

    expect(errorBanner(host).textContent).toBe(`error${message}`);
    expect(saveButton().disabled).toBe(false);
    expect(mappingInput(host).value).toBe("anthropic/claude");

    putRoute = () => json({ success: true });
    await click(saveButton());

    expect(errorBanner(host)).toBeNull();
    expect(puts()).toHaveLength(2);
    expect(puts()[1][1].body).toBe(puts()[0][1].body);
  });

  it.each([
    ["resolves", (pending) => pending.resolve({ error: "Late rejection" }), "Late rejection"],
    ["fails in transport", (pending) => pending.reject(new TypeError("connection reset")), "connection reset"],
    ["is aborted", (pending) => pending.reject(new DOMException("Body aborted", "AbortError")), "Body aborted"],
  ])("stays loading with no message until a rejected body %s", async (_label, finish, message) => {
    const pending = pendingBody(409);
    putRoute = () => pending.response;
    const host = await mount();

    await click(saveButton());

    expect(pending.read).toHaveBeenCalledTimes(1);
    expect(saveButton().disabled).toBe(true);
    expect(errorBanner(host)).toBeNull();

    await settleWith(() => finish(pending));

    expect(errorBanner(host).textContent).toBe(`error${message}`);
    expect(saveButton().disabled).toBe(false);
  });

  it("clears the previous message as soon as the next save starts", async () => {
    putRoute = () => json({ error: "first failure" }, { status: 500 });
    await mountWithMessages();
    await click(saveButton());
    expect(shows("first failure")).toBe(true);

    let release;
    putRoute = () => new Promise((resolve) => { release = resolve; });
    await click(saveButton());
    expect(shows("first failure")).toBe(false);

    await settleWith(() => release(json({ success: true })));
    expect(shows(SUCCESS)).toBe(true);
  });
});
