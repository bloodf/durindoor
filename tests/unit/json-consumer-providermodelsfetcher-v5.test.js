// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ fetcher: null }));

vi.mock("@/shared/constants/models", async (load) => ({ ...await load(), getModelsByProviderId: () => [], getModelKind: (model) => model.type }));
vi.mock("@/shared/constants/providers", async (load) => ({
  ...await load(),
  getProviderAlias: (provider) => provider,
  getProviderModelsFetcher: () => mocks.fetcher,
}));
vi.mock("@/shared/utils/modelTestResults.js", async (load) => ({ ...await load(), loadModelTestResults: async () => ({}), persistModelTestResults: vi.fn() }));

import ModelsCard from "@/app/(dashboard)/dashboard/providers/components/ModelsCard.js";
import { CACHE_TTL_MS, fetchSuggestedModels } from "@/shared/utils/providerModelsFetcher.js";

const SUGGESTED_PATH = "/api/providers/suggested-models";
const ALIAS = "/api/models/alias";
const PROVIDERS = "/api/providers";
const CUSTOM = "/api/models/custom";

/** Inert body double: parses like a real body, never touches the network. */
const reply = (status, text) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "",
  json: () => Promise.resolve().then(() => JSON.parse(text)),
});
const json = (status, body) => reply(status, JSON.stringify(body));

/** One registry fetcher per test, so the module cache never leaks between cases. */
let sequence = 0;
const fetcher = (type = "llm") => ({ url: `https://models-${++sequence}.example.test/v1/models`, type });

/** Let the settled suggestion promise reach the card before the assertions. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

let host;
let root;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  mocks.fetcher = null;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

describe("suggested model fetch through the shared JSON client", () => {
  it("reads the suggestion route as a bare same-origin GET", async () => {
    const target = fetcher("openai");
    const fetchMock = vi.fn(async () => json(200, { data: [{ id: "gpt-x", name: "GPT X" }] }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchSuggestedModels(target)).resolves.toEqual([{ id: "gpt-x", name: "GPT X" }]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [request, init] = fetchMock.mock.calls[0];
    const sent = new URL(request, "http://localhost");
    expect(sent.pathname).toBe(SUGGESTED_PATH);
    expect(sent.searchParams.get("url")).toBe(target.url);
    expect(sent.searchParams.get("type")).toBe("openai");
    // A bare read: no default JSON content type, no body, no credentials option.
    expect(init).toBeUndefined();
  });

  it("caches the catalog per type and url and re-reads it when forced", async () => {
    const target = fetcher();
    const fetchMock = vi.fn(async () => json(200, { data: [{ id: "a" }] }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchSuggestedModels(target)).resolves.toEqual([{ id: "a" }]);
    await expect(fetchSuggestedModels(target)).resolves.toEqual([{ id: "a" }]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await expect(fetchSuggestedModels(target, { force: true })).resolves.toEqual([{ id: "a" }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(CACHE_TTL_MS).toBe(6 * 60 * 60 * 1000);
  });

  it("keeps the same url under different types apart", async () => {
    const url = `https://models-${++sequence}.example.test/v1/models`;
    const fetchMock = vi.fn(async (request) => json(200, {
      data: [new URL(request, "http://localhost").searchParams.get("type")],
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchSuggestedModels({ url, type: "image" })).resolves.toEqual(["image"]);
    await expect(fetchSuggestedModels({ url, type: "stt" })).resolves.toEqual(["stt"]);
    await expect(fetchSuggestedModels({ url, type: "image" })).resolves.toEqual(["image"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("answers an empty list without a request when the provider has no fetcher", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchSuggestedModels(undefined)).resolves.toEqual([]);
    await expect(fetchSuggestedModels({ url: "", type: "llm" })).resolves.toEqual([]);
    await expect(fetchSuggestedModels({ url: "https://models.example.test", type: "" })).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // A readable catalog is cached, including an empty one the route really returned.
  it.each([
    ["an empty list", { data: [] }],
    ["a null list", { data: null }],
    ["a payload without a list", {}],
  ])("caches %s the route returned", async (_name, body) => {
    const target = fetcher();
    const fetchMock = vi.fn(async () => json(200, body));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchSuggestedModels(target)).resolves.toEqual([]);
    await expect(fetchSuggestedModels(target)).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  // Every unreadable answer stays an empty list that is not cached, so the next call asks again.
  it.each([
    ["malformed body", () => reply(200, "<html>")],
    ["empty body", () => reply(200, "")],
    ["JSON null body", () => json(200, null)],
    ["204 reply", () => reply(204, "")],
    ["205 reply", () => reply(205, "")],
    ["HTTP error", () => json(403, { error: "Fetcher is not registered" })],
    ["transport failure", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("keeps a %s an empty list and asks the route again", async (_name, answer) => {
    const target = fetcher();
    const fetchMock = vi.fn(async () => answer());
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchSuggestedModels(target)).resolves.toEqual([]);
    await expect(fetchSuggestedModels(target)).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("never turns a failed read into a cached empty catalog", async () => {
    const target = fetcher();
    const answers = [json(200, null), json(200, { data: [{ id: "a" }] })];
    const fetchMock = vi.fn(async () => answers.shift());
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchSuggestedModels(target)).resolves.toEqual([]);
    await expect(fetchSuggestedModels(target)).resolves.toEqual([{ id: "a" }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("provider card suggestions", () => {
  /** The card's own list reads plus the suggestion read this module owns. */
  const cardServer = (suggestion) => vi.fn(async (request) => {
    const path = String(request).split("?")[0];
    if (path === SUGGESTED_PATH) return suggestion();
    if (path === ALIAS) return json(200, { aliases: {} });
    if (path === PROVIDERS) return json(200, { connections: [{ id: "c1", provider: "p" }] });
    if (path === CUSTOM) return json(200, { models: [] });
    throw new Error(`Unexpected fixture request: ${path}`);
  });

  const mount = async () => {
    await act(async () => root.render(React.createElement(ModelsCard, {
      providerId: "p", providerAliasOverride: "alias", kindFilter: "llm",
    })));
    await act(async () => { await flush(); });
  };

  it("shows the models the suggestion route returned", async () => {
    mocks.fetcher = fetcher();
    const fetchMock = cardServer(() => json(200, { data: [{ id: "suggested-1", name: "Suggested One" }] }));
    vi.stubGlobal("fetch", fetchMock);

    await mount();

    expect(host.textContent).toContain("Suggested models from provider:");
    expect([...host.querySelectorAll("button")].map((node) => node.textContent)).toContain("suggested-1");
    const suggestionCall = fetchMock.mock.calls.find(([request]) => String(request).split("?")[0] === SUGGESTED_PATH);
    expect(suggestionCall).toBeTruthy();
    expect(suggestionCall[1]).toBeUndefined();
  });

  it("keeps the card usable when the suggestion body is unreadable", async () => {
    mocks.fetcher = fetcher();
    const fetchMock = cardServer(() => reply(200, "<html>"));
    vi.stubGlobal("fetch", fetchMock);

    await mount();

    expect(host.textContent).not.toContain("Suggested models from provider:");
    const suggestionCalls = fetchMock.mock.calls.filter(([request]) => String(request).split("?")[0] === SUGGESTED_PATH);
    expect(suggestionCalls).toHaveLength(1);
  });

  it("drops a suggestion answer that arrives after the card is gone", async () => {
    mocks.fetcher = fetcher();
    let answer;
    const pending = new Promise((resolve) => { answer = resolve; });
    const fetchMock = cardServer(() => pending);
    vi.stubGlobal("fetch", fetchMock);

    await mount();
    await act(async () => root.unmount());
    await act(async () => { answer(json(200, { data: [{ id: "late-1" }] })); await flush(); });

    expect(host.textContent).not.toContain("late-1");
    expect(fetchMock.mock.calls.filter(([request]) => String(request).split("?")[0] === SUGGESTED_PATH)).toHaveLength(1);
  });
});
