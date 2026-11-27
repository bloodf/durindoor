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
  it("saves the Claude cache lifetime, reloads it, and retains it after a rejected change", async () => {
    let stored = { ...SETTINGS, customPrompt: "keep this" };
    fetchMock.mockImplementation(async (url, init) => {
      if (String(url) === "/api/settings" && !init?.method) return json(stored);
      if (String(url) === "/api/settings" && init?.method === "PATCH") {
        writes.push([url, init]);
        if (writes.length === 2) return json({ error: "Storage unavailable" }, false);
        stored = { ...stored, ...JSON.parse(init.body) };
        return json(stored);
      }
      return route(String(url), init);
    });
    await render("settings", true);
    const group = () => host.querySelector('[role="radiogroup"][aria-label="Claude prompt cache lifetime"]');
    const option = (name) => [...group().querySelectorAll('[role="radio"]')].find((item) => item.textContent.trim() === name);
    expect(option("Environment default").getAttribute("aria-checked")).toBe("true");
    await act(async () => option("1 hour").click());
    expect(JSON.parse(writes[0][1].body)).toEqual({ claudeCacheTtl: "1h" });
    expect(stored.customPrompt).toBe("keep this");
    expect(option("1 hour").getAttribute("aria-checked")).toBe("true");
    await act(async () => root.render(null));
    await render("settings", true);
    expect(option("1 hour").getAttribute("aria-checked")).toBe("true");
    await act(async () => option("5 minutes").click());
    expect(option("1 hour").getAttribute("aria-checked")).toBe("true");
    expect(host.querySelector('[role="alert"]').textContent).toContain("Storage unavailable");
    expect(stored.claudeCacheTtl).toBe("1h");
  });

});
