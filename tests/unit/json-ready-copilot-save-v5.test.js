// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CopilotToolCard from "../../src/app/(dashboard)/dashboard/cli-tools/components/CopilotToolCard.js";
import { post } from "@/shared/utils/api";

// The shared client stays real: this spy only records the save's call and its outcome.
vi.mock("@/shared/utils/api", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, post: vi.fn(actual.post) };
});
// Only the card's neighbours are stubbed; the card and alias loader are real.
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("../../src/app/(dashboard)/dashboard/cli-tools/components/BaseUrlSelect", async () => {
  const { createElement } = await import("react");
  return {
    default: ({ onChange }) => createElement("button", { type: "button", onClick: () => onChange("http://custom.test/v1") }, "stub url"),
  };
});
vi.mock("../../src/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect", async () => {
  const { createElement } = await import("react");
  const pick = (label, value, onChange) => createElement("button", { type: "button", onClick: () => onChange(value) }, label);
  return {
    default: ({ onChange }) => createElement("div", null,
      pick("stub key", " sk-picked ", onChange),
      pick("stub blank key", "   ", onChange)),
  };
});
vi.mock("@/shared/components", async () => {
  const { createElement } = await import("react");
  const button = (label, onClick) => createElement("button", { type: "button", onClick }, label);
  return {
    ManualConfigModal: () => null,
    ModelSelectModal: ({ onSelect, onClose }) => createElement("div", null,
      button("stub pick a", () => onSelect({ value: "cc/model-a" })),
      button("stub pick b", () => onSelect({ value: "cc/model-b" })),
      button("stub close", () => onClose())),
  };
});
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const URL_SETTINGS = "/api/cli-tools/copilot-settings";
const SKIPS = { skipSuccessBody: true, skipErrorBody: true };
const CONFIGURED = { has9Router: true, currentUrl: "https://elsewhere.test/v1" };

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const saveInit = (body = {}) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ baseUrl: "http://gate.test/v1", apiKey: "sk_durindoor", models: ["cc/model-a"], ...body }),
});

/** A reply that records every access to a body member; each read would hang or fail. */
function trapped(status, read = () => new Promise(() => {})) {
  const touched = [];
  const response = { ok: status >= 200 && status < 300, status, statusText: "" };
  for (const name of ["body", "bodyUsed", "json", "text", "arrayBuffer", "blob", "bytes", "formData", "clone"]) {
    Object.defineProperty(response, name, { get() { touched.push(name); return read; } });
  }
  return { response, touched };
}

let root, container, fetchMock, posts, log;

beforeEach(() => {
  container = document.createElement("div"); document.body.append(container);
  root = createRoot(container);
  posts = [];
  fetchMock = vi.fn((url, init) => {
    if (url !== URL_SETTINGS) return Promise.resolve(new Response(JSON.stringify({ aliases: {} })));
    if (init?.method !== "POST") return Promise.resolve(new Response(JSON.stringify(CONFIGURED)));
    const next = posts.shift();
    if (!next) throw new Error("unexpected POST");
    return next();
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.mocked(post).mockClear();
  log = vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(async () => { await act(() => root.unmount()); container.remove(); log.mockRestore(); vi.unstubAllGlobals(); });

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const settingsCalls = () => fetchMock.mock.calls.filter(([url]) => url === URL_SETTINGS);
const button = (label) => [...container.querySelectorAll("button")].find((node) => node.textContent.endsWith(label));
const click = async (label) => { await act(async () => { button(label).click(); }); await settle(); };
const reply = (response) => posts.push(() => Promise.resolve(response));

/** The shared client's promise for the nth save, with its settlement recorded as it happens. */
function saved(index = 0) {
  const outcome = { state: "pending" };
  vi.mocked(post).mock.results[index].value.then(
    (value) => Object.assign(outcome, { state: "resolved", value }),
    (error) => Object.assign(outcome, { state: "rejected", error }),
  );
  return outcome;
}

/** Mounted with a known status and one picked model; the card has issued no settings request. */
async function mount(props = {}) {
  await act(async () => {
    root.render(React.createElement(CopilotToolCard, {
      tool: { name: "GitHub Copilot", description: "VS Code" }, isExpanded: true, onToggle: () => {},
      baseUrl: "http://gate.test", apiKeys: [], activeProviders: [{ provider: "claude" }], cloudEnabled: false,
      initialStatus: CONFIGURED, ...props,
    }));
  });
  await settle();
  await click("stub pick a");
}

/** What a silent save leaves behind: no log, no markup change and no status re-read. */
function expectUntouchedCard(before) {
  expect(log).not.toHaveBeenCalled();
  expect(container.innerHTML).toBe(before);
  expect(settingsCalls()).toHaveLength(1);
}

describe("copilot model save request", () => {
  it("goes through the shared client with both body skips and the original init", async () => {
    await mount();
    reply(new Response(null, { status: 204 }));
    await click("stub close");
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(
      URL_SETTINGS,
      { baseUrl: "http://gate.test/v1", apiKey: "sk_durindoor", models: ["cc/model-a"] },
      SKIPS,
    );
    expect(settingsCalls()).toStrictEqual([[URL_SETTINGS, saveInit()]]);
  });

  it.each([
    ["a /v1 base URL is not suffixed twice", { baseUrl: "http://gate.test/v1" }, [], {}],
    ["a picked key is sent verbatim", {}, ["stub key"], { apiKey: " sk-picked " }],
    ["a blank key falls back locally", {}, ["stub blank key"], { apiKey: "sk_durindoor" }],
    ["cloud keeps the empty selection", { cloudEnabled: true }, [], { apiKey: "" }],
    ["cloud keeps a blank selection", { cloudEnabled: true }, ["stub blank key"], { apiKey: "   " }],
    ["a custom endpoint wins", {}, ["stub url"], { baseUrl: "http://custom.test/v1" }],
    ["every picked model is sent in order", {}, ["stub pick b"], { models: ["cc/model-a", "cc/model-b"] }],
  ])("%s", async (_name, props, clicks, body) => {
    await mount(props);
    for (const label of clicks) await click(label);
    reply(new Response(null, { status: 204 }));
    await click("stub close");
    expect(settingsCalls()).toStrictEqual([[URL_SETTINGS, saveInit(body)]]);
  });
});

describe("copilot model save reply", () => {
  it.each([200, 201, 204, 205])("resolves null on %i without touching the body", async (status) => {
    await mount();
    const { response, touched } = trapped(status);
    reply(response);
    const before = container.innerHTML;
    await click("stub close");
    const outcome = saved();
    await settle();
    expect(outcome).toEqual({ state: "resolved", value: null });
    expect(touched).toEqual([]);
    expectUntouchedCard(before);
  });

  it.each([302, 400, 401, 500, 502])("stays silent on HTTP %i without touching the body", async (status) => {
    await mount();
    const { response, touched } = trapped(status);
    reply(response);
    const before = container.innerHTML;
    await click("stub close");
    const outcome = saved();
    await settle();
    expect(outcome).toMatchObject({ state: "rejected", error: { status, body: null } });
    expect(touched).toEqual([]);
    expectUntouchedCard(before);
  });

  it.each([200, 500])("ignores a body on %i whose every read would fail", async (status) => {
    await mount();
    const { response, touched } = trapped(status, () => Promise.reject(new TypeError("stream broke")));
    reply(response);
    const before = container.innerHTML;
    await click("stub close");
    expect(touched).toEqual([]);
    expectUntouchedCard(before);
  });

  it.each([
    ["JSON", '{"error":"refused"}'], ["JSON null", "null"], ["malformed", "<html>"], ["empty", ""],
  ].flatMap(([name, text]) => [[name, 200, text], [name, 500, text]]))(
    "leaves the %s body on %i unread", async (_name, status, text) => {
      await mount();
      const response = new Response(text, { status });
      reply(response);
      const before = container.innerHTML;
      await click("stub close");
      expect(response.bodyUsed).toBe(false);
      expectUntouchedCard(before);
    },
  );

  it.each([200, 500])("never pulls from or cancels an endless %i stream", async (status) => {
    await mount();
    const pull = vi.fn(() => new Promise(() => {}));
    const cancel = vi.fn();
    const response = new Response(new ReadableStream({ pull, cancel }, { highWaterMark: 0 }), { status });
    reply(response);
    await click("stub close");
    const outcome = saved();
    await settle();
    expect(outcome.state).toBe(status === 200 ? "resolved" : "rejected");
    expect(response.bodyUsed).toBe(false);
    expect(pull).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });
});

describe("copilot model save transport failure", () => {
  it.each([
    ["network error", new TypeError("network down")],
    ["abort", new DOMException("The operation was aborted.", "AbortError")],
    ["parse-shaped error", new SyntaxError("Unexpected token <")],
  ])("logs the %s once with the original error", async (_name, error) => {
    await mount();
    posts.push(() => Promise.reject(error));
    const before = container.innerHTML;
    await click("stub close");
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toBe("Error saving models:");
    expect(log.mock.calls[0][1]).toBe(error);
    expect(container.innerHTML).toBe(before);
  });
});

describe("copilot model save while pending", () => {
  it("does not block the card or queue later saves, and each keeps its own selection", async () => {
    await mount();
    const first = deferred();
    const second = deferred();
    posts.push(() => first.promise, () => second.promise);
    const before = container.innerHTML;
    await click("stub close");
    expect(container.innerHTML).toBe(before);
    await click("stub pick b");
    await click("stub close");
    expect(settingsCalls()).toStrictEqual([
      [URL_SETTINGS, saveInit()],
      [URL_SETTINGS, saveInit({ models: ["cc/model-a", "cc/model-b"] })],
    ]);
    const outcomes = [saved(0), saved(1)];
    await act(async () => { second.resolve(new Response(null, { status: 204 })); });
    await settle();
    expect(outcomes.map((outcome) => outcome.state)).toEqual(["pending", "resolved"]);
    expect(log).not.toHaveBeenCalled();
    const error = new TypeError("late failure");
    await act(async () => { first.reject(error); });
    await settle();
    expect(log.mock.calls).toEqual([["Error saving models:", error]]);
    expect(settingsCalls()).toHaveLength(2);
  });

  it("still logs a transport failure that lands after the card unmounts", async () => {
    await mount();
    const pending = deferred();
    posts.push(() => pending.promise);
    await click("stub close");
    await act(() => root.unmount());
    const error = new TypeError("network down");
    await act(async () => { pending.reject(error); });
    await settle();
    expect(log.mock.calls).toEqual([["Error saving models:", error]]);
    root = createRoot(container);
  });
});
