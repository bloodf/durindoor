// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
/** Promises returned by the page's click handlers, so rejections can be asserted. */
const clicks = [];

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next/link", () => ({ default: ({ href, children }) => React.createElement("a", { href }, children) }));
vi.mock("@/shared/ui/components/Button.jsx", () => ({
  default: ({ onClick, children }) => React.createElement("button", {
    type: "button",
    onClick: () => {
      const result = onClick();
      result?.catch(() => {});
      clicks.push(result);
    },
  }, children),
}));

import WebProvidersPage from "@/app/(dashboard)/dashboard/media-providers/web/page.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const LABEL = "Failed to create combo";

/** The part of a Response the page may consume; `text` is parsed like a real body. */
const reply = (status, text, statusText = "Server Said No") => ({
  ok: status >= 200 && status < 300,
  status,
  statusText,
  json: vi.fn(() => Promise.resolve().then(() => JSON.parse(text))),
});
const json = (status, body) => reply(status, JSON.stringify(body));
const thrownBy = (fn) => {
  try { fn(); } catch (caught) { return caught.message; }
  throw new Error("expected a throw");
};
const parseError = (text) => thrownBy(() => JSON.parse(text));

let host;
let root;
let combos;
let createCombo;

beforeEach(() => {
  push.mockReset();
  clicks.length = 0;
  combos = [];
  createCombo = () => json(201, { id: "new-id" });
  vi.stubGlobal("fetch", vi.fn(async (url, options) => {
    if (options?.method === "POST") return createCombo();
    return json(200, url === "/api/combos" ? { combos } : { connections: [] });
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const mount = () => act(async () => root.render(React.createElement(WebProvidersPage)));
const buttons = (label) => [...host.querySelectorAll("button")].filter((node) => node.textContent === label);
/** Click "Create Combo" in the search (0) or fetch (1) section and return the handler outcome. */
async function create(section = 0) {
  await act(async () => { buttons("Create Combo")[section].click(); });
  const [outcome] = await act(async () => Promise.allSettled([clicks.at(-1)]));
  return outcome;
}
const posts = () => fetch.mock.calls.filter(([, options]) => options?.method === "POST");
const alerts = () => [...host.querySelectorAll('[role="alert"]')].map((node) => node.textContent);
const request = (name, kind) => ["/api/combos", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ name, models: [], kind }),
}];

describe("web providers combo creation", () => {
  it.each([
    ["search", 0, "webSearch", "search-combo"],
    ["fetch", 1, "webFetch", "fetch-combo"],
  ])("sends the original %s request and opens the created combo", async (_name, section, kind, name) => {
    await mount();
    expect(await create(section)).toMatchObject({ status: "fulfilled" });
    expect(posts()).toEqual([request(name, kind)]);
    expect(push.mock.calls).toEqual([["/dashboard/media-providers/combo/new-id"]]);
    expect(alerts()).toEqual([]);
  });

  it("picks the first free default name", async () => {
    combos = ["search-combo", "search-combo-1"].map((name, index) => ({ id: String(index), name, kind: "webSearch", models: [] }));
    await mount();
    await create(0);
    expect(posts()).toEqual([request("search-combo-2", "webSearch")]);
  });

  it.each([
    ["server message", json(400, { error: "Combo name already exists" }), "Combo name already exists"],
    ["body without a message", json(500, {}), LABEL],
    ["JSON null body", reply(500, "null"), LABEL],
    ["malformed body", reply(502, "<html>"), LABEL],
    ["empty body", reply(403, ""), LABEL],
  ])("shows feedback for an HTTP rejection with a %s", async (_name, response, message) => {
    createCombo = () => response;
    await mount();
    expect(await create()).toMatchObject({ status: "fulfilled" });
    expect(alerts()).toEqual([message]);
    expect(response.json).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
    expect(posts()).toHaveLength(1);
  });

  it.each([
    ["malformed 200", reply(200, "<html>"), parseError("<html>")],
    ["malformed 201", reply(201, "{"), parseError("{")],
    ["empty 204", reply(204, ""), parseError("")],
    ["empty 205", reply(205, ""), parseError("")],
    ["JSON null", reply(201, "null"), thrownBy(() => null.id)],
  ])("rejects a %s success body without opening a combo", async (_name, response, message) => {
    createCombo = () => response;
    await mount();
    const outcome = await create();
    expect(outcome.status).toBe("rejected");
    expect(outcome.reason.message).toBe(message);
    expect(response.json).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
    expect(alerts()).toEqual([]);
  });

  it.each([
    ["network failure", new TypeError("Network down")],
    ["abort", new DOMException("The operation was aborted.", "AbortError")],
  ])("keeps a %s rejecting instead of reporting a server rejection", async (_name, failure) => {
    createCombo = () => { throw failure; };
    await mount();
    const outcome = await create();
    expect(outcome.status).toBe("rejected");
    expect(outcome.reason).toBe(failure);
    expect(push).not.toHaveBeenCalled();
    expect(alerts()).toEqual([]);
    expect(posts()).toHaveLength(1);
  });

  it("opens the combo when a retry succeeds after a rejection", async () => {
    createCombo = () => json(500, { error: "Database busy" });
    await mount();
    await create();
    createCombo = () => json(201, { id: "second" });
    await create();
    expect(posts()).toHaveLength(2);
    expect(push.mock.calls).toEqual([["/dashboard/media-providers/combo/second"]]);
  });
});

describe("web providers load", () => {
  it("offers a retry after an unreadable response and recovers", async () => {
    const healthy = fetch.getMockImplementation();
    fetch.mockImplementation(async () => reply(200, "<html>"));
    await mount();
    expect(alerts()[0]).toContain("The server returned an unreadable response. Retry.");
    expect(buttons("Create Combo")).toHaveLength(0);
    fetch.mockImplementation(healthy);
    await act(async () => { buttons("Retry")[0].click(); });
    expect(alerts()).toEqual([]);
    expect(buttons("Create Combo")).toHaveLength(2);
  });
});
