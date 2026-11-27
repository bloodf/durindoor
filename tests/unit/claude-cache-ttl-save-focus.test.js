// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("recharts", () => ({
  AreaChart: ({ children }) => React.createElement("div", null, children), Area: () => null, XAxis: () => null, YAxis: () => null,
  CartesianGrid: () => null, Tooltip: () => null, ResponsiveContainer: ({ children }) => React.createElement("div", null, children),
}));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children) }));
vi.mock("@/shared/ui/v5/motion/MotionIcon.jsx", () => ({ default: () => null }));
vi.mock("@/shared/ui/components/Modal.jsx", () => ({ default: ({ open, title, children, footer }) => open ? React.createElement("div", { role: "dialog", "aria-label": title }, children, footer) : null }));

import TokenSaverClient from "../../src/app/(dashboard)/dashboard/token-saver/TokenSaverClient.jsx";

let root, host, streams, fetchMock, writes;
class FakeStream {
  constructor(url) { this.url = url; this.close = vi.fn(); streams.push(this); }
}
const json = (body, ok = true, status = ok ? 200 : 503) => ({ ok, status, json: async () => body });
const SETTINGS = { rtkEnabled: true, headroomEnabled: false, headroomUrl: "http://localhost:8787", headroomTimeoutMs: 15000, cavemanEnabled: false, ponytailEnabled: false, pxpipeEnabled: false, pxpipeMinChars: 25000, pxpipeTimeoutMs: 15000, pxpipeAllowedModels: [] };
let patchBehavior;
function route(url, init = {}) {
  const method = init.method || "GET";
  if (url === "/api/settings" && method === "PATCH") { writes.push([url, init]); return patchBehavior(init); }
  if (url === "/api/settings") return json(SETTINGS);
  if (url === "/api/headroom/status") return json({ installed: false, running: false, localUrl: true });
  if (url === "/api/headroom/extras") return json({ installed: false, extras: {}, available: [] });
  if (url.startsWith("/api/pxpipe/status")) return json({ installed: true, running: true, version: "1.4.0" });
  if (url.startsWith("/api/pxpipe/stats")) return json({ windows: {}, recent: [], timeline: [] });
  if (url.startsWith("/api/pxpipe/logs")) return json({ events: [] });
  if (url.startsWith("/api/pxpipe/health")) return json({ healthy: true });
  return json({});
}
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  streams = []; writes = []; patchBehavior = () => json({ success: true });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  fetchMock = vi.fn(async (url, init) => route(String(url), init));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", FakeStream);
  try { localStorage.clear(); } catch {}
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); delete document.documentElement.dataset.ui;
  vi.unstubAllGlobals(); vi.restoreAllMocks();
});
async function render(view, v5) {
  if (v5) document.documentElement.dataset.ui = "v5"; else delete document.documentElement.dataset.ui;
  await act(async () => root.render(React.createElement(TokenSaverClient, { view, v5 })));
  await act(async () => {});
}
// HappyDOM does not blur a natively disabled button like Chromium. These tests
// verify the local holder contract; the report records separate Chromium proof.
const group = () => host.querySelector('[role="radiogroup"][aria-label="Claude prompt cache lifetime"]');
const radios = () => [...group().querySelectorAll('[role="radio"]')];
const holder = () => group().parentElement;
let finish;
async function start(index = 1) {
  patchBehavior = () => new Promise((resolve) => { finish = resolve; });
  radios()[index].focus();
  await act(async () => radios()[index].click());
}
async function complete(ok = true) {
  await act(async () => finish(json(ok ? { success: true } : { error: "Storage unavailable" }, ok)));
}
describe("Claude cache lifetime save focus", () => {
  it("keeps the control unavailable until settings have loaded", async () => {
    let load;
    fetchMock.mockImplementation(async (url, init) => url === "/api/settings" && !init?.method
      ? new Promise((resolve) => { load = resolve; }) : route(String(url), init));
    await render("settings", true);
    expect(group()).toBeNull();
    expect(host.textContent).toContain("Loading settings…");
    expect(writes).toEqual([]);
    await act(async () => load(json(SETTINGS)));
    expect(radios().map((radio) => radio.disabled)).toEqual([true, false, false]);
    expect(writes).toEqual([]);
  });

  it.each([true, false])("holds focus during save and returns to the attempted radio, success=%s", async (ok) => {
    await render("settings", true);
    await start();
    expect(document.activeElement).toBe(holder());
    expect(group().getAttribute("aria-busy")).toBe("true");
    expect(radios().every((radio) => radio.disabled && radio.tabIndex === -1)).toBe(true);
    expect(radios()[0].getAttribute("aria-checked")).toBe("true");
    await act(async () => radios()[2].click());
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0][1].body)).toEqual({ claudeCacheTtl: "5m" });
    await complete(ok);
    expect(document.activeElement).toBe(radios()[1]);
    expect(group().getAttribute("aria-busy")).toBe("false");
    expect(radios()[ok ? 1 : 0].getAttribute("aria-checked")).toBe("true");
    expect(host.querySelector('[aria-label="Enable RTK"]').getAttribute("aria-checked")).toBe("true");
    // Keyboard navigation remains usable after success or failure.
    await act(async () => radios()[1].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
    expect(writes).toHaveLength(2);
    expect(JSON.parse(writes[1][1].body)).toEqual({ claudeCacheTtl: "1h" });
    await complete();
    expect(document.activeElement).toBe(radios()[2]);
  });

  it.each([[true, false], [false, false], [true, true], [false, true]])("does not reclaim focus after leaving, success=%s, blur destination=%s", async (ok, blurDestination) => {
    await render("settings", true);
    await start(2);
    const other = host.querySelector('[aria-label="Enable RTK"]');
    other.focus();
    if (blurDestination) other.blur();
    await complete(ok);
    expect(document.activeElement).toBe(blurDestination ? document.body : other);
  });

  it.each([true, false])("returns focus when retry settles within the same render batch, success=%s", async (ok) => {
    await render("settings", true);
    await start(2);
    await complete(false);
    patchBehavior = () => json(ok ? { success: true } : { error: "Storage unavailable" }, ok);
    const retry = [...host.querySelectorAll("button")].find((button) => button.textContent.includes("Retry Claude cache lifetime"));
    retry.focus();
    await act(async () => retry.click());
    expect(document.activeElement).toBe(radios()[2]);
    expect(radios()[ok ? 2 : 0].getAttribute("aria-checked")).toBe("true");
    expect(writes).toHaveLength(2);
  });

  it("keeps keyboard retry focus through another failure and success, without reclaiming focus if retry is left", async () => {
    await render("settings", true);
    await start(2);
    await complete(false);
    const retry = () => [...host.querySelectorAll("button")].find((button) => button.textContent.includes("Retry Claude cache lifetime"));
    retry().focus();
    await act(async () => retry().click());
    expect(document.activeElement).toBe(holder());
    await complete(false);
    expect(document.activeElement).toBe(radios()[2]);
    retry().focus();
    await act(async () => retry().click());
    const other = host.querySelector('[aria-label="Enable RTK"]');
    other.focus();
    await complete(false);
    expect(document.activeElement).toBe(other);
    retry().focus();
    await act(async () => retry().click());
    await complete();
    expect(document.activeElement).toBe(radios()[2]);
    expect(radios()[2].getAttribute("aria-checked")).toBe("true");
    expect(writes.map(([, init]) => JSON.parse(init.body))).toEqual(Array(4).fill({ claudeCacheTtl: "1h" }));
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});
