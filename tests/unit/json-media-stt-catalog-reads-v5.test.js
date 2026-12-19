// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { within } from "@testing-library/dom";
import { SttExampleCard } from "../../src/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/SttExampleCard.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// A provider with no built-in STT rows, so the model control mirrors the custom catalog alone.
const PROVIDER = "synthetic-stt";
const TUNNEL = "/api/tunnel/status";
const CATALOG = "/api/models/custom";

/** The part of a Response the card's reads may consume; `text` is parsed like a real body. */
const reply = (status, text) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "Synthetic",
  json: vi.fn(() => Promise.resolve().then(() => JSON.parse(text))),
});
const json = (status, body) => reply(status, JSON.stringify(body));
const row = (id, extra) => ({ id, name: id, providerAlias: PROVIDER, kind: "stt", ...extra });
const catalog = (...ids) => json(200, { models: ids.map((id) => row(id)) });

const FAILURES = [
  ["malformed success body", () => reply(200, "<html>")],
  ["malformed rejection body", () => reply(502, "<html>")],
  ["JSON null success body", () => reply(200, "null")],
  ["JSON null rejection body", () => reply(500, "null")],
  ["empty 204 body", () => reply(204, "")],
  ["empty 205 body", () => reply(205, "")],
];
const REJECTIONS = [
  ["network failure", () => new TypeError("Failed to fetch")],
  ["abort", () => new DOMException("The operation was aborted.", "AbortError")],
];

let host;
let root;
let fetchMock;
let queues;

beforeEach(() => {
  queues = { [TUNNEL]: [], [CATALOG]: [] };
  fetchMock = vi.fn((url) => {
    const next = queues[url]?.shift();
    if (!next) return Promise.reject(new Error(`Unexpected request: ${url}`));
    return next();
  });
  vi.stubGlobal("fetch", fetchMock);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const answer = (url, response) => queues[url].push(() => Promise.resolve(response));
const fail = (url, error) => queues[url].push(() => Promise.reject(error));
const hold = (url) => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  queues[url].push(() => promise);
  return (response) => act(async () => resolve(response));
};

const render = () => act(async () => root.render(React.createElement(SttExampleCard, { providerId: PROVIDER })));
const refresh = (type = "focus") => act(async () => window.dispatchEvent(new Event(type)));
const view = () => within(host);
const snippet = () => view().getByRole("region", { name: "Request example" }).textContent;
const tunnelButton = () => view().queryByRole("button", { name: "Use tunnel endpoint" });
// The card offers a Select while it has catalog rows and a free-text Input once it has none.
const hasCatalog = () => view().queryByRole("combobox", { name: "Model" }) !== null;

describe("STT example mount reads", () => {
  it("sends a bare tunnel read and a no-store catalog read with no added headers", async () => {
    answer(TUNNEL, json(200, {}));
    answer(CATALOG, catalog());
    await render();
    expect(fetchMock.mock.calls).toStrictEqual([[TUNNEL], [CATALOG, { cache: "no-store" }]]);
  });
});

describe("STT example tunnel read", () => {
  const load = async () => {
    answer(CATALOG, catalog());
    await render();
  };

  it.each([200, 503])("offers the tunnel endpoint from a parsed %s body", async (status) => {
    answer(TUNNEL, json(status, { publicUrl: "https://tunnel.example.test" }));
    await load();
    expect(tunnelButton()).not.toBeNull();
    await act(async () => tunnelButton().click());
    expect(snippet()).toContain("https://tunnel.example.test/v1/audio/transcriptions");
  });

  it.each(FAILURES)("keeps the local endpoint after a %s", async (_name, make) => {
    const response = make();
    answer(TUNNEL, response);
    await load();
    expect(response.json).toHaveBeenCalledTimes(1);
    expect(tunnelButton()).toBeNull();
    expect(snippet()).toContain(`${window.location.origin}/v1/audio/transcriptions`);
  });

  it.each(REJECTIONS)("keeps the local endpoint after a %s", async (_name, make) => {
    fail(TUNNEL, make());
    await load();
    expect(tunnelButton()).toBeNull();
  });
});

describe("STT example custom catalog read", () => {
  const load = async (response) => {
    answer(TUNNEL, json(200, {}));
    answer(CATALOG, response);
    await render();
  };

  it("applies a parsed rejection body like a success, keeping only this provider's STT rows", async () => {
    await load(json(500, {
      models: [
        row("foreign", { providerAlias: "other" }),
        row("chat", { kind: "llm" }),
        row("team/typed", { kind: undefined, type: "stt" }),
      ],
    }));
    expect(snippet()).toContain(`-F "model=${PROVIDER}/team/typed"`);
    await act(async () => view().getByRole("combobox", { name: "Model" }).click());
    const options = within(document.body).getAllByRole("option");
    expect(options).toHaveLength(1);
    expect(options[0].textContent).toContain("team/typed");
  });

  it.each([
    ["error rejection", () => json(401, { error: "Unauthorized" })],
    ["success without models", () => json(200, {})],
  ])("empties the catalog but keeps the chosen id on an %s", async (_name, make) => {
    await load(catalog("first"));
    answer(CATALOG, make());
    await refresh();
    expect(hasCatalog()).toBe(false);
    expect(view().getByRole("textbox", { name: "Model" }).value).toBe("first");
  });

  it.each(FAILURES)("keeps the previous catalog after a %s", async (_name, make) => {
    await load(catalog("first"));
    const response = make();
    answer(CATALOG, response);
    await refresh();
    expect(response.json).toHaveBeenCalledTimes(1);
    expect(hasCatalog()).toBe(true);
    expect(snippet()).toContain(`-F "model=${PROVIDER}/first"`);
  });

  it.each(REJECTIONS)("keeps the previous catalog after a %s", async (_name, make) => {
    await load(catalog("first"));
    fail(CATALOG, make());
    await refresh("customModelChanged");
    expect(hasCatalog()).toBe(true);
    expect(snippet()).toContain(`-F "model=${PROVIDER}/first"`);
  });

  it("re-reads on focus and customModelChanged with the same options", async () => {
    await load(catalog("first"));
    answer(CATALOG, catalog("second"));
    await refresh("focus");
    expect(snippet()).toContain(`-F "model=${PROVIDER}/second"`);
    answer(CATALOG, catalog("third"));
    await refresh("customModelChanged");
    expect(snippet()).toContain(`-F "model=${PROVIDER}/third"`);
    expect(fetchMock.mock.calls.slice(2)).toStrictEqual([
      [CATALOG, { cache: "no-store" }],
      [CATALOG, { cache: "no-store" }],
    ]);
  });

  it("ignores a superseded rejection body that arrives after a newer catalog", async () => {
    await load(catalog("first"));
    const settleOld = hold(CATALOG);
    await refresh();
    answer(CATALOG, catalog("current"));
    await refresh();
    await settleOld(json(500, { error: "Late failure" }));
    expect(hasCatalog()).toBe(true);
    expect(snippet()).toContain(`-F "model=${PROVIDER}/current"`);
  });

  it("removes both listeners and drops a pending reply on unmount", async () => {
    answer(TUNNEL, json(200, {}));
    const settle = hold(CATALOG);
    await render();
    await act(async () => root.unmount());
    root = null;
    await refresh("focus");
    await refresh("customModelChanged");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // The cleanup guard returns before the superseded body is even inspected.
    const readModels = vi.fn(() => []);
    await settle({ ok: true, status: 200, json: () => Promise.resolve({ get models() { return readModels(); } }) });
    expect(readModels).not.toHaveBeenCalled();
  });
});

it("uses a supported response format while retaining the draft for compatible models", async () => {
  answer(TUNNEL, json(200, {}));
  const formats = (responseFormats) => json(200, { models: [row("speech", { params: ["response_format"], responseFormats })] });
  answer(CATALOG, formats(["json", "text"]));
  await render();
  expect(snippet()).toContain('response_format=json');
  answer(CATALOG, formats(["text"]));
  await refresh();
  expect(snippet()).toContain('response_format=text');
  answer(CATALOG, formats(["text", "json"]));
  await refresh();
  expect(snippet()).toContain('response_format=json');
  expect(fetchMock).toHaveBeenCalledTimes(4);
});
