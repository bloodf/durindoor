// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Monaco is replaced by a plain view of the step content it was handed.
vi.mock("next/dynamic", async () => {
  const { createElement } = await import("react");
  return { default: () => ({ value }) => createElement("pre", { "data-testid": "editor" }, value) };
});
vi.mock("@monaco-editor/react", () => ({ loader: { config: () => {} }, default: () => null }));

import { TranslatorWorkspace } from "@/app/(dashboard)/dashboard/translator/TranslatorWorkspace.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const LOAD = "/api/translator/load?file=1_req_client.json";
const TRANSLATE = "/api/translator/translate";
const SAVE = "/api/translator/save";
const SEND = "/api/translator/send";
const META = { sourceFormat: "claude", targetFormat: "openai", provider: "fixture-provider", model: "fixture-model" };

/** The part of a Response both flows may consume; `text` is parsed like a real body. */
const reply = (status, text) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "Server Said No",
  json: () => Promise.resolve().then(() => JSON.parse(text)),
});
const json = (status, body) => reply(status, JSON.stringify(body));
const thrownBy = (fn) => {
  try { fn(); } catch (caught) { return caught.message; }
  throw new Error("expected a throw");
};
const parseError = (text) => thrownBy(() => JSON.parse(text));
const nullSuccess = thrownBy(() => null.success);
const posted = (url, body) => [url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }];
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

/** Failures every body-reporting call must surface in the alert, with the old message. */
const REJECTIONS = [
  ["success:false with its own message", () => json(200, { success: false, error: "bad capture" }), "bad capture"],
  ["HTTP error carrying a message", () => json(404, { success: false, error: "File not found" }), "File not found"],
  ["malformed success body", () => reply(200, "<html>"), parseError("<html>")],
  ["malformed error body", () => reply(502, "<html>"), parseError("<html>")],
  ["empty 204 body", () => reply(204, ""), parseError("")],
  ["empty 205 body", () => reply(205, ""), parseError("")],
  ["JSON null success body", () => reply(200, "null"), nullSuccess],
  ["JSON null error body", () => reply(500, "null"), nullSuccess],
  ["network failure", () => Promise.reject(new TypeError("Failed to fetch")), "Failed to fetch"],
  ["abort", () => Promise.reject(new DOMException("The operation was aborted.", "AbortError")), "The operation was aborted."],
];

let host;
let root;
let fetchMock;
let routes;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  routes = {};
  fetchMock = vi.fn(async (url, options) => {
    const route = routes[url.split("?")[0]];
    if (!route) throw new Error(`unexpected request ${url}`);
    return route(url, options);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const mount = (props) => act(async () => root.render(React.createElement(TranslatorWorkspace, props)));
const button = (label) => [...host.querySelectorAll("button")].find((node) => node.textContent.includes(label));
const click = (node) => act(async () => { node.click(); await settle(); });
const alertText = () => host.querySelector('[role="alert"] p')?.textContent ?? null;
const editor = () => host.querySelector('[data-testid="editor"]')?.textContent;
const status = () => host.querySelector('[role="status"].justify-between')?.textContent;
const loaded = (content) => () => json(200, { success: true, content });
const translated = (result) => () => json(200, { success: true, result });

describe("translator load", () => {
  const content = JSON.stringify({ model: "claude/x" });

  it("reads bare, shows the capture and detects its metadata", async () => {
    routes["/api/translator/load"] = loaded(content);
    routes[TRANSLATE] = translated(META);
    await mount();
    await click(button("Load"));
    expect(fetchMock.mock.calls).toEqual([[LOAD], posted(TRANSLATE, { step: 1, body: JSON.parse(content) })]);
    expect(editor()).toBe(content);
    expect(host.textContent).toContain("fixture-model");
    expect(alertText()).toBeNull();
  });

  it.each([
    ...REJECTIONS,
    ["HTTP error without a message", () => json(500, {}), "File not found"],
  ])("reports a %s, keeps the draft and recovers on retry", async (_name, response, message) => {
    routes["/api/translator/load"] = response;
    await mount({ initialContents: { 1: "draft" } });
    await click(button("Load"));
    expect(alertText()).toBe(message);
    expect(editor()).toBe("draft");
    expect(button("Load").disabled).toBe(false);
    expect(fetchMock.mock.calls).toEqual([[LOAD]]);

    routes["/api/translator/load"] = loaded("not json");
    await click(button("Load"));
    expect(editor()).toBe("not json");
  });

  it("still renders a success payload delivered with an HTTP error status", async () => {
    routes["/api/translator/load"] = () => json(500, { success: true, content });
    routes[TRANSLATE] = () => json(500, { success: true, result: META });
    await mount();
    await click(button("Load"));
    expect(editor()).toBe(content);
    expect(host.textContent).toContain("fixture-model");
    expect(alertText()).toBeNull();
  });

  it.each([
    ...REJECTIONS,
    ["HTTP error without a message", () => json(500, {}), null],
  ])("treats metadata detection as optional after a %s", async (_name, response) => {
    routes["/api/translator/load"] = loaded(content);
    routes[TRANSLATE] = response;
    await mount();
    await click(button("Load"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(editor()).toBe(content);
    expect(alertText()).toBeNull();
    expect(host.textContent).not.toContain("fixture-model");
    expect(button("Load").disabled).toBe(false);
  });

  it("stays busy until the read settles", async () => {
    const pending = deferred();
    routes["/api/translator/load"] = () => pending.promise;
    await mount();
    await click(button("Load"));
    expect(button("Load").disabled).toBe(true);
    await act(async () => { pending.resolve(json(200, { success: false })); await settle(); });
    expect(button("Load").disabled).toBe(false);
    expect(alertText()).toBe("File not found");
  });
});

const draft = JSON.stringify({ body: { prompt: "hi" } });
const openaiDraft = JSON.stringify({ messages: [] });

describe.each([
  {
    action: "To OpenAI",
    outputStep: 3,
    props: { initialContents: { 1: draft } },
    request: { step: 2, body: JSON.parse(draft) },
    saved: ["1_req_client.json", "2_req_source.json"],
    result: { body: { messages: [1] } },
    shown: { messages: [1] },
  },
  {
    action: "To Target",
    outputStep: 4,
    props: { initialContents: { 3: openaiDraft }, initialMeta: META },
    expand: "Expand OpenAI Intermediate",
    request: { step: 3, body: { messages: [], provider: META.provider, model: META.model } },
    saved: ["3_req_openai.json"],
    result: { url: "https://upstream.invalid" },
    shown: { url: "https://upstream.invalid", provider: META.provider, model: META.model },
  },
])("translator $action", ({ action, outputStep, props, expand, request, saved, result, shown }) => {
  const open = async () => {
    await mount(props);
    if (expand) await click(host.querySelector(`[aria-label="${expand}"]`));
  };

  it("saves captures first, then posts the translation and opens its result", async () => {
    routes[SAVE] = () => json(200, { success: true });
    routes[TRANSLATE] = translated(result);
    await open();
    await click(button(action));
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([...saved.map(() => SAVE), TRANSLATE]);
    expect(fetchMock.mock.calls.slice(0, saved.length).map(([, options]) => JSON.parse(options.body).file)).toEqual(saved);
    for (const [, options] of fetchMock.mock.calls) {
      expect(options).toMatchObject({ method: "POST", headers: { "Content-Type": "application/json" } });
    }
    expect(fetchMock.mock.calls.at(-1)).toEqual(posted(TRANSLATE, request));
    expect(JSON.parse(editor())).toEqual(shown);
    expect(alertText()).toBeNull();
  });

  it.each([
    ["server error", () => json(422, { success: false, error: "Invalid input" }), "Invalid input"],
    ["network error", () => Promise.reject(new TypeError("Failed to fetch")), "Failed to fetch"],
  ])("identifies the retained result after a %s and clears the warning on success", async (_name, failure, message) => {
    routes[SAVE] = () => json(200, { success: true });
    routes[TRANSLATE] = translated(result);
    await open();
    await click(button(action));
    expect(JSON.parse(editor())).toEqual(shown);

    routes[TRANSLATE] = failure;
    await click(button(action));
    expect(fetchMock.mock.calls.at(-1)).toEqual(posted(TRANSLATE, request));
    expect(JSON.parse(editor())).toEqual(shown);
    expect(alertText()).toContain(message);
    expect(alertText()).toContain(`Step ${outputStep} still shows the previous content.`);

    routes[TRANSLATE] = translated(result);
    await click(button(action));
    expect(alertText()).toBeNull();
  });

  it("sends each capture as a bare request and never reads its body", async () => {
    // The capture body never settles: the flow must neither read nor wait on it.
    const body = vi.fn(() => new Promise(() => {}));
    routes[SAVE] = () => ({ ok: true, status: 200, json: body, text: body });
    routes[TRANSLATE] = translated(result);
    await open();
    await click(button(action));
    expect(JSON.parse(editor())).toEqual(shown);
    expect(alertText()).toBeNull();
    expect(button(action).disabled).toBe(false);
    expect(body).not.toHaveBeenCalled();
    const captures = fetchMock.mock.calls.filter(([url]) => url === SAVE);
    expect(captures.map(([, options]) => JSON.parse(options.body).file)).toEqual(saved);
    for (const [url, options] of captures) {
      expect([url, options]).toEqual(posted(SAVE, JSON.parse(options.body)));
    }
    const sent = Object.keys(props.initialContents)[0];
    expect(JSON.parse(captures[0][1].body).content).toBe(props.initialContents[sent]);
  });

  it.each([
    ["network failure", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["HTTP error", () => json(500, { success: false, error: "disk full" })],
    ["malformed body", () => reply(200, "<html>")],
  ])("ignores a capture save %s", async (_name, failure) => {
    routes[SAVE] = failure;
    routes[TRANSLATE] = translated(result);
    await open();
    await click(button(action));
    expect(JSON.parse(editor())).toEqual(shown);
    expect(alertText()).toBeNull();
  });

  it.each([
    ...REJECTIONS,
    ["HTTP error without a message", () => json(500, {}), "Translator request failed"],
  ])("reports a %s, stays on the step and recovers on retry", async (_name, response, message) => {
    routes[SAVE] = () => json(200, { success: true });
    routes[TRANSLATE] = response;
    await open();
    const before = editor();
    await click(button(action));
    expect(alertText()).toBe(message);
    expect(editor()).toBe(before);
    expect(button(action).disabled).toBe(false);

    routes[TRANSLATE] = translated(result);
    await click(button(action));
    expect(JSON.parse(editor())).toEqual(shown);
  });
});

describe("translator send keeps its status-first requests", () => {
  const target = JSON.stringify({ provider: "fixture-provider", model: "fixture-model", body: { prompt: "hi" } });
  const stream = () => ({
    ok: true,
    status: 200,
    body: { getReader: () => ({ read: async () => ({ done: true }), cancel: async () => {}, releaseLock: () => {} }) },
  });
  const send = async () => {
    await mount({ initialContents: { 4: target } });
    await click(host.querySelector('[aria-label="Expand Target Request"]'));
    await click(button("Send"));
  };
  /** Capture saves succeed; only the final response capture gets `final`. */
  const saves = (final) => (_url, options) => (JSON.parse(options.body).file === "5_res_provider.txt" ? final(options) : json(200, { success: true }));

  it("completes on the capture status without reading or awaiting its body", async () => {
    const body = vi.fn(() => new Promise(() => {}));
    let signal;
    routes[SEND] = stream;
    routes[SAVE] = saves((options) => {
      signal = options.signal;
      return { ok: true, status: 200, json: body };
    });
    await send();
    expect(status()).toBe("Complete");
    expect(body).not.toHaveBeenCalled();
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it("keeps the fixed label when the capture save is rejected", async () => {
    routes[SEND] = stream;
    routes[SAVE] = saves(() => json(500, { success: false, error: "disk full" }));
    await send();
    expect(alertText()).toBe("Response received, but saving the capture failed. Copy the response to keep it.");
    expect(status()).toBe("Failed. Received content retained.");
  });

  it.each([
    ["its error payload", () => json(401, { error: "Unauthorized upstream" }), "Unauthorized upstream"],
    ["a status label for a malformed payload", () => reply(502, "<html>"), "Send failed (502)"],
  ])("reports a refused send with %s", async (_name, response, message) => {
    routes[SEND] = response;
    routes[SAVE] = () => json(200, { success: true });
    await send();
    expect(alertText()).toBe(message);
  });

  it("cancels an in-flight send without raising an alert", async () => {
    routes[SEND] = (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
    });
    routes[SAVE] = () => json(200, { success: true });
    await send();
    await click(button("Stop response"));
    expect(status()).toBe("Cancelled. Received content retained.");
    expect(alertText()).toBeNull();
  });
});

it("keeps Send folded and rejects incomplete destinations before saving anything", async () => {
  await mount({ initialContents: { 4: "{}" } });
  expect(button("Send")).toBeUndefined();
  await click(host.querySelector('[aria-label="Expand Target Request"]'));
  expect(host.textContent).toContain("may incur charges");
  await click(button("Send"));
  expect(alertText()).toContain("Missing provider or model");
  expect(fetchMock).not.toHaveBeenCalled();
});

it("drops stale metadata on a replacement capture and clears errors after retry", async () => {
  await mount({ initialMeta: META });
  routes["/api/translator/load"] = () => json(404, { success: false });
  await click(button("Load"));
  expect(alertText()).toBeTruthy();
  routes["/api/translator/load"] = loaded("invalid");
  await click(button("Load"));
  expect(alertText()).toBeNull();
  expect(host.textContent).not.toContain("fixture-model");
  expect(editor()).toBe("invalid");
});

it("does not write a capture when the target cannot be resolved", async () => {
  await mount({ initialContents: { 3: openaiDraft } });
  await click(host.querySelector('[aria-label="Expand OpenAI Intermediate"]'));
  await click(button("To Target"));
  expect(alertText()).toContain("identify the target");
  expect(fetchMock).not.toHaveBeenCalled();
});
