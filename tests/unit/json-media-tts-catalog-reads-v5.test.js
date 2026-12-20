// @vitest-environment happy-dom
/**
 * TTS example card: the model catalog, tunnel status and voice catalog GETs go
 * through the real shared JSON client over a synthetic fetch. Pins what each
 * read does with non-OK, malformed, null and empty answers.
 */
import React, { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TtsExampleCard } from "../../src/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/TtsExampleCard.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const TUNNEL = "/api/tunnel/status";
const MODELS = "/api/media-providers/tts/elevenlabs/models";
const VOICES = "/api/media-providers/tts/elevenlabs/voices";
const CATALOG = {
  languages: [{ code: "pt", name: "Portuguese", voices: [{ id: "v-pt", name: "Ines" }] }],
  byLang: { pt: { voices: [{ id: "v-pt", name: "Ines", gender: "female" }] } },
};
const LIVE = [{ id: "live-a", name: "Live A" }, { id: "live-b" }];

/** The part of a Response the client may consume; `json` parses `text` like a real body. */
const reply = (status, text) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "Server Said No",
  json: vi.fn(() => Promise.resolve().then(() => JSON.parse(text))),
});
const json = (status, body) => reply(status, JSON.stringify(body));
const parseMessage = (text) => {
  try { JSON.parse(text); } catch (error) { return error.message; }
  throw new Error("expected invalid JSON");
};
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};
const hang = () => new Promise(() => {});

let host;
let root;
let reads;
let fetchMock;

beforeEach(() => {
  reads = { [TUNNEL]: () => json(200, {}), [MODELS]: () => json(200, {}) };
  fetchMock = vi.fn(async (url) => (reads[url] ?? hang)());
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function shim() { this.setAttribute("open", ""); });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const mount = async (providerId = "elevenlabs") => {
  await act(async () => root.render(createElement(TtsExampleCard, { providerId })));
  await settle();
};
const click = async (el) => {
  expect(el).toBeTruthy();
  await act(async () => el.click());
  await settle();
};
const button = (text) => [...document.querySelectorAll("button")].find((el) => el.textContent.includes(text));
const alerts = () => [...document.querySelectorAll('[role="alert"]')].map((el) => el.textContent);
const requestExample = () => host.querySelector('[aria-label="Request example"]').textContent;
const endpoint = () => host.querySelector('input[aria-label="Endpoint"]').value;
const modelOptions = async () => {
  const trigger = host.querySelector('[role="combobox"][aria-label="Model"]');
  await click(trigger);
  const labels = [...document.querySelectorAll('[role="option"]')].map((el) => el.querySelector(".truncate").textContent);
  await click(trigger);
  return labels;
};
const pickModel = async (label) => {
  await click(host.querySelector('[role="combobox"][aria-label="Model"]'));
  await click([...document.querySelectorAll('[role="option"]')].find((el) => el.textContent.includes(label)));
};
const selectedModel = () => /"model":"[^/"]+\/([^/"]+)/.exec(requestExample())[1];
const openLanguages = () => click(button("Select language"));
const languageList = () => document.querySelector('[aria-label="Available languages"]').textContent;

describe("requests", () => {
  it("sends each read as a bare one-argument fetch", async () => {
    reads[VOICES] = () => json(200, CATALOG);
    await mount();
    await openLanguages();
    expect([...fetchMock.mock.calls].sort()).toEqual([[MODELS], [VOICES], [TUNNEL]].sort());
  });

  it.each([
    ["edge-tts", "/api/media-providers/tts/voices?provider=edge-tts"],
    ["local-device", "/api/media-providers/tts/voices?provider=local-device"],
    ["minimax-cn", "/api/media-providers/tts/minimax/voices?provider=minimax-cn"],
  ])("reads the %s voice catalog from its own URL", async (providerId, url) => {
    reads[url] = () => json(200, CATALOG);
    await mount(providerId);
    await openLanguages();
    expect(fetchMock.mock.calls).toContainEqual([url]);
    expect(languageList()).toContain("Portuguese");
  });
});

describe("model catalog", () => {
  it("lists the live models and moves a missing selection to the first one", async () => {
    reads[MODELS] = () => json(200, { models: LIVE });
    await mount();
    expect(await modelOptions()).toEqual(["Live A", "live-b"]);
    expect(selectedModel()).toBe("live-a");
  });

  it("keeps a selection the live catalog still has", async () => {
    const answer = deferred();
    reads[MODELS] = () => answer.promise;
    await mount();
    const initial = selectedModel();
    const fallback = await modelOptions();
    await pickModel(fallback[1]);
    const picked = selectedModel();
    expect(picked).not.toBe(initial);

    await act(async () => answer.resolve(json(200, { models: [{ id: "live-a" }, { id: picked, name: "Kept" }] })));
    await settle();
    expect(await modelOptions()).toEqual(["live-a", "Kept"]);
    expect(selectedModel()).toBe(picked);
  });

  const unchanged = async (respond) => {
    const answer = deferred();
    reads[MODELS] = () => answer.promise;
    await mount();
    const before = { options: await modelOptions(), model: selectedModel() };
    expect(before.options.length).toBeGreaterThan(0);
    await act(async () => answer.resolve(respond()));
    await settle();
    expect({ options: await modelOptions(), model: selectedModel() }).toEqual(before);
    expect(alerts()).toEqual([]);
  };

  it.each([401, 500])("never reads the body of a %s", async (status) => {
    const response = json(status, { models: LIVE });
    await unchanged(() => response);
    expect(response.json).not.toHaveBeenCalled();
  });

  it.each([
    ["malformed body", () => reply(200, "<html>")],
    ["JSON null", () => reply(200, "null")],
    ["empty 204", () => reply(204, "")],
    ["empty 205", () => reply(205, "")],
    ["empty list", () => json(200, { models: [] })],
    ["non-array list", () => json(200, { models: "live-a" })],
    ["network failure", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("keeps the built-in models after a %s", async (_name, respond) => {
    await unchanged(respond);
  });

  it("ignores an answer that arrives after the provider changed", async () => {
    const stale = deferred();
    reads[MODELS] = () => stale.promise;
    await mount();
    const fallback = await modelOptions();
    await mount("edge-tts");
    await act(async () => stale.resolve(json(200, { models: LIVE })));
    await settle();

    reads[MODELS] = hang;
    await mount();
    expect(await modelOptions()).toEqual(fallback);
  });
});

describe("tunnel status", () => {
  it.each([200, 503])("offers the tunnel endpoint from a %s body", async (status) => {
    reads[TUNNEL] = () => json(status, { publicUrl: "https://tunnel.example" });
    await mount();
    await click(button("Local"));
    expect(endpoint()).toBe("https://tunnel.example/v1/audio/speech");
  });

  it.each([
    ["body without a URL", () => json(200, {})],
    ["error body", () => json(500, { error: "down" })],
    ["JSON null", () => reply(200, "null")],
    ["non-OK JSON null", () => reply(500, "null")],
    ["malformed body", () => reply(200, "<html>")],
    ["non-OK malformed body", () => reply(502, "<html>")],
    ["empty 204", () => reply(204, "")],
    ["empty 205", () => reply(205, "")],
    ["network failure", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("stays local after a %s", async (_name, respond) => {
    reads[TUNNEL] = respond;
    await mount();
    expect(button("Local")).toBeUndefined();
    expect(endpoint()).toBe(`${window.location.origin}/v1/audio/speech`);
    expect(alerts()).toEqual([]);
  });
});

describe("voice catalog", () => {
  it.each([200, 500])("uses the languages and voices of a %s body without an error field", async (status) => {
    reads[VOICES] = () => json(status, CATALOG);
    await mount();
    await openLanguages();
    expect(languageList()).toContain("Portuguese1 voices");
    expect(alerts()).toEqual([]);

    await click(button("Portuguese"));
    expect(button("Ines · F")).toBeTruthy();
    expect(host.querySelector('input[aria-label="Voice ID"]').value).toBe("v-pt");
  });

  it.each([200, 403])("shows the error field of a %s body", async (status) => {
    reads[VOICES] = () => json(status, { error: "Missing API key", ...CATALOG });
    await mount();
    await openLanguages();
    expect(alerts()).toEqual(["Missing API key"]);
    expect(languageList()).toBe("No languages found.");
  });

  it.each([200, 500])("lists nothing for a %s body with neither field", async (status) => {
    reads[VOICES] = () => json(status, {});
    await mount();
    await openLanguages();
    expect(languageList()).toBe("No languages found.");
    expect(alerts()).toEqual([]);
  });

  const nullMessage = "Cannot read properties of null (reading 'error')";
  it.each([
    ["malformed body", () => reply(200, "<html>"), parseMessage("<html>")],
    ["non-OK malformed body", () => reply(502, "<html>"), parseMessage("<html>")],
    ["JSON null", () => reply(200, "null"), nullMessage],
    ["non-OK JSON null", () => reply(500, "null"), nullMessage],
    ["empty 204", () => reply(204, ""), parseMessage("")],
    ["empty 205", () => reply(205, ""), parseMessage("")],
    ["empty 500", () => reply(500, ""), parseMessage("")],
    ["network failure", () => Promise.reject(new TypeError("Failed to fetch")), "Failed to fetch"],
  ])("reports a %s and reads again on reopen", async (_name, respond, message) => {
    reads[VOICES] = respond;
    await mount();
    await openLanguages();
    expect(alerts()).toEqual([message]);
    expect(languageList()).toBe("No languages found.");

    reads[VOICES] = () => json(200, CATALOG);
    await openLanguages();
    expect(alerts()).toEqual([]);
    expect(languageList()).toContain("Portuguese");
  });
});

it("keeps a compatible voice across model changes and replaces an unsupported one", async () => {
  await mount("openai");
  await click(button("Ash"));
  await pickModel("TTS-1 HD");
  expect(requestExample()).toContain("/tts-1-hd/ash");
  await pickModel("GPT-4o Mini TTS");
  await click(button("Cedar"));
  await pickModel("TTS-1 HD");
  expect(requestExample()).toContain("/tts-1-hd/alloy");
  expect(fetchMock.mock.calls).toEqual([[TUNNEL]]);
});
