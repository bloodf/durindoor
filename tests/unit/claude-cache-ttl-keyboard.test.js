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

import TokenSaverRoute from "../../src/app/(dashboard)/dashboard/token-saver/TokenSaverRoute.jsx";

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
  await act(async () => root.render(React.createElement(TokenSaverRoute, { view })));
  await act(async () => {});
}
describe("Claude cache lifetime control", () => {
  it("keeps inheritance untouched while exposing a keyboard stop and saving arrow choices", async () => {
    await render("settings", true);
    const group = host.querySelector('[role="radiogroup"][aria-label="Claude prompt cache lifetime"]');
    const options = [...group.querySelectorAll('[role="radio"]')];
    const state = () => options.map((item) => [item.textContent.trim(), item.getAttribute("aria-checked"), item.tabIndex, item.disabled]);
    expect(state()).toEqual([
      ["Environment default", "true", -1, true],
      ["5 minutes", "false", 0, false],
      ["1 hour", "false", -1, false],
    ]);
    options[1].focus();
    expect(document.activeElement).toBe(options[1]);
    expect(writes).toEqual([]);
    await act(async () => options[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(JSON.parse(writes[0][1].body)).toEqual({ claudeCacheTtl: "5m" });
    expect(options[1].getAttribute("aria-checked")).toBe("true");
    await act(async () => options[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(JSON.parse(writes[1][1].body)).toEqual({ claudeCacheTtl: "1h" });
    expect(state()).toEqual([
      ["Environment default", "false", -1, true],
      ["5 minutes", "false", -1, false],
      ["1 hour", "true", 0, false],
    ]);
    expect(document.activeElement).toBe(options[2]);
    expect(writes).toHaveLength(2);
  });

  it.each([" ", "Enter"])("models button activation from the inherited keyboard stop with %j", async (key) => {
    let finish;
    patchBehavior = () => new Promise((resolve) => { finish = resolve; });
    await render("settings", true);
    const group = () => host.querySelector('[role="radiogroup"][aria-label="Claude prompt cache lifetime"]');
    const options = () => [...group().querySelectorAll('[role="radio"]')];
    const button = options()[1];
    expect(button.tabIndex).toBe(0);
    button.focus();
    expect(writes).toEqual([]);
    await act(async () => {
      button.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      button.dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true }));
      // HappyDOM does not synthesize the native button activation click.
      // Chromium proof must separately verify that Space/Enter produce it.
      button.click();
    });
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0][1].body)).toEqual({ claudeCacheTtl: "5m" });
    expect(options().map((item) => [item.disabled, item.tabIndex])).toEqual([[true, -1], [true, -1], [true, -1]]);
    expect(options()[0].getAttribute("aria-checked")).toBe("true");
    await act(async () => finish(json({ error: "Storage unavailable" }, false)));
    expect(options()[0].getAttribute("aria-checked")).toBe("true");
    expect(options()[1].tabIndex).toBe(0);
    expect(host.querySelector('[role="alert"]').textContent).toContain("Storage unavailable");
    patchBehavior = () => json({ success: true });
    await act(async () => options()[1].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
    expect(writes).toHaveLength(2);
    expect(JSON.parse(writes[1][1].body)).toEqual({ claudeCacheTtl: "1h" });
    expect(options()[2].getAttribute("aria-checked")).toBe("true");
  });

});
