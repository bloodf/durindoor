// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("recharts", () => ({
  AreaChart: ({ children }) => React.createElement("div", null, children), Area: () => null, XAxis: () => null, YAxis: () => null,
  CartesianGrid: () => null, Tooltip: () => null, ResponsiveContainer: ({ children }) => React.createElement("div", null, children),
}));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children) }));
vi.mock("@/shared/ui/v5/motion/MotionIcon.jsx", () => ({ default: () => null }));
vi.mock("@/shared/ui/components/Modal.jsx", () => ({ default: ({ open, title, children, footer }) => open ? React.createElement("div", { role: "dialog", "aria-label": title }, children, footer) : null }));

import TokenSaverRoute from "../../src/app/(dashboard)/dashboard/token-saver/TokenSaverRoute.jsx";
import { SAVER_WIDGETS, TOKEN_SAVER_LAYOUT_KEY } from "../../src/shared/ui/v5/dashboards/model.js";

let root, host, streams, fetchMock, writes;
class FakeStream {
  constructor(url) { this.url = url; this.close = vi.fn(); streams.push(this); }
}
const json = (body, ok = true, status = ok ? 200 : 503) => ({ ok, status, json: async () => body });
const SETTINGS = { rtkEnabled: true, headroomEnabled: false, headroomUrl: "http://localhost:8787", headroomTimeoutMs: 15000, cavemanEnabled: false, ponytailEnabled: false, pxpipeEnabled: false, pxpipeMinChars: 25000, pxpipeTimeoutMs: 15000, pxpipeAllowedModels: [] };
const STATS = { requestsObserved: 5, rtk: { bytesSaved: 2048, requestsWithHits: 3, hits: 7 }, headroom: { tokensSaved: 100, compressed: 2, skipReasons: { disabled: 2 } }, totals: { actualBytesSaved: 3072 }, pxpipe: { tokensSavedEst: 88, applied: 1, imageCount: 2 }, dailyPoints: [] };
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
  document.documentElement.dataset.ui = "v5";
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
async function render(view) {
  await act(async () => root.render(React.createElement(TokenSaverRoute, { view })));
  await act(async () => {});
}
const button = (label) => [...host.querySelectorAll("button")].find((item) => item.getAttribute("aria-label") === label || item.textContent.trim().includes(label));
const click = async (label) => { const target = button(label); expect(target, label).toBeTruthy(); await act(async () => target.click()); await act(async () => {}); };
const lastStream = () => streams[streams.length - 1];

describe("Token Saver monitoring dashboard", () => {
  it("restores a saved layout before starting any subscriptions for hidden widgets", async () => {
    await act(async () => root.unmount());
    const element = React.createElement(TokenSaverRoute, { view: "overview" });
    host.innerHTML = renderToString(element);
    const saved = SAVER_WIDGETS.map((widget) => ({ ...widget, visible: widget.id === "pxpipe-savings" }));
    localStorage.setItem(TOKEN_SAVER_LAYOUT_KEY, JSON.stringify(saved));
    const save = vi.spyOn(localStorage, "setItem");
    const onRecoverableError = vi.fn();
    await act(async () => { root = hydrateRoot(host, element, { onRecoverableError }); });
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect([...host.querySelectorAll("[data-widget-id]")].map((node) => node.dataset.widgetId)).toEqual(["pxpipe-savings"]);
    expect(streams).toHaveLength(0);
    expect(save).not.toHaveBeenCalled();
  });

  it("renders the nine-widget canvas with labelled regions and a settings link", async () => {
    await render("overview");
    expect(host.querySelector(".v5-dashboard-page")).toBeTruthy();
    for (const widget of SAVER_WIDGETS) expect(host.querySelector(`section[aria-label="${widget.title}"]`), widget.title).toBeTruthy();
    expect(host.querySelector('a[href="/dashboard/token-saver/settings"]')?.textContent).toContain("Compression settings");
    expect(host.querySelector('a[href="/dashboard/compression-studio"]')?.textContent).toContain("Test Savers");
    expect(streams[0].url).toBe("/api/token-saver/stream?period=30d");
  });

  it("shares one PXPIPE picker between summaries without restarting the aggregate stream", async () => {
    fetchMock.mockImplementation(async (url, init) => url === "/api/pxpipe/stats" ? json({
      windows: {
        last7d: { requests: 12, tokensSavedEst: 312 },
        today: { requests: 4, tokensSavedEst: 99 },
      },
      recent: [], timeline: [],
    }) : route(String(url), init));
    await render("overview");
    const status = host.querySelector('[data-widget-id="pxpipe-status"]');
    const savings = host.querySelector('[data-widget-id="pxpipe-savings"]');
    expect(status.textContent).toContain("12");
    expect(savings.textContent).toContain("312");
    expect(host.querySelectorAll('button[aria-label="PXPIPE time window"]')).toHaveLength(1);
    expect(host.querySelector('[aria-label="PXPIPE status window"],[aria-label="Savings time window"]')).toBeNull();
    await click("PXPIPE time window");
    await act(() => document.querySelector('[role="option"]').click());
    expect(status.textContent).toContain("4");
    expect(savings.textContent).toContain("99");
    expect(status.querySelector('button[aria-label="Refresh PXPIPE status"]')).toBeTruthy();
    expect(savings.querySelector('button[aria-label="Refresh PXPIPE savings"]')).toBeTruthy();
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/pxpipe/stats")).toHaveLength(1);
    expect(streams).toHaveLength(1);
    await click("Customize dashboard");
    await click("Hide PXPIPE savings estimate");
    await click("Save layout");
    expect(button("PXPIPE status window").textContent).toContain("Today");
    expect(host.querySelector('[aria-label="PXPIPE time window"]')).toBeNull();
  });

  it("labels actual bytes and estimated tokens separately", async () => {
    await render("overview");
    await act(async () => lastStream().onmessage({ data: JSON.stringify(STATS) }));
    expect(host.textContent).toContain("Actual payload shrink");
    expect(host.textContent).toContain("Estimated image tokens. Separate from actual bytes.");
  });

  it("shows loading, then empty, states for the aggregate widgets", async () => {
    await render("overview");
    expect(host.textContent).toContain("Loading Token Saver metrics");
    await act(async () => lastStream().onmessage({ data: JSON.stringify({ ...STATS, requestsObserved: 0 }) }));
    expect(host.textContent).toContain("No Token Saver events yet");
    expect(host.textContent).not.toContain("No events");
    expect(host.querySelector('[data-widget-id="saver-summary"]')).toBeNull();
    expect(host.querySelector('[data-widget-id="pxpipe-status"]')).toBeTruthy();
    expect(host.querySelector('.v5-usage-toolbar [aria-label="Token Saver period"]')).toBeTruthy();
    await click("Customize dashboard");
    expect(button("Edit Compression overview")).toBeTruthy();
    await click("Cancel layout changes");
    expect(host.querySelector('[data-widget-id="saver-summary"]')).toBeNull();
    expect(streams).toHaveLength(1);
    await act(async () => lastStream().onmessage({ data: JSON.stringify(STATS) }));
    expect(host.querySelector('[data-widget-id="saver-summary"]')?.textContent).toContain("2.0 KB");
    expect(host.textContent).not.toContain("No Token Saver events yet");
    expect(localStorage.getItem(TOKEN_SAVER_LAYOUT_KEY)).toBeNull();
  });

  it("folds confirmed idle feeds until the next measurement or a failed read", async () => {
    const widget = (id) => host.querySelector(`[data-widget-id="pxpipe-${id}"]`);
    fetchMock.mockImplementation(async (url, init) => {
      if (url === "/api/pxpipe/stats") return json({
        windows: {}, recent: [], timeline: [{ date: "2026-12-01", requests: 0, tokensSavedEst: null }],
      });
      return route(String(url), init);
    });
    await render("overview");
    for (const id of ["history", "events", "trend"]) {
      expect(widget(id).querySelector("details").open).toBe(false);
    }
    expect(widget("status").querySelector("details")).toBeNull();
    await act(() => widget("history").querySelector("summary").click());
    expect(widget("history").querySelector("details").open).toBe(true);
    fetchMock.mockImplementation(async (url, init) => {
      if (url === "/api/pxpipe/stats") return json({
        windows: {}, recent: [{ model: "new-decision" }],
        timeline: [{ date: "2026-12-01", requests: 1, tokensSavedEst: 0 }],
      });
      if (String(url).startsWith("/api/pxpipe/logs")) return json({}, false, 503);
      return route(String(url), init);
    });
    await click("Refresh PXPIPE history");
    expect(widget("history").textContent).toContain("new-decision");
    expect(widget("events").querySelector('[role="alert"]')).toBeTruthy();
    for (const id of ["history", "events", "trend"]) expect(widget(id).querySelector("details")).toBeNull();
    expect(localStorage.getItem(TOKEN_SAVER_LAYOUT_KEY)).toBeNull();
  });

  it("keeps the last snapshot after a stream failure and Retry reconnects", async () => {
    await render("overview");
    await act(async () => lastStream().onmessage({ data: JSON.stringify(STATS) }));
    await act(async () => lastStream().onerror());
    const alert = host.querySelector('[role="alert"]');
    expect(alert.textContent).toContain("Previously received metrics remain visible");
    expect(host.textContent).toContain("2.0 KB");
    const failed = lastStream();
    await click("Retry Token Saver stream");
    expect(failed.close).toHaveBeenCalled();
    expect(streams).toHaveLength(2);
  });

  it("writes only the production layout key and never the review key", async () => {
    await render("overview");
    await click("Customize dashboard");
    await click("Hide Actual bytes saved");
    await click("Save layout");
    const saved = JSON.parse(localStorage.getItem(TOKEN_SAVER_LAYOUT_KEY));
    expect(TOKEN_SAVER_LAYOUT_KEY).toBe("durindoor:token-saver-layout:v1");
    expect(saved.find((widget) => widget.id === "saver-bytes").visible).toBe(false);
    expect(Object.keys(localStorage).filter((key) => key.startsWith("durindoor:v5-review:"))).toEqual([]);
    expect(host.textContent).toContain("Dashboard layout saved.");
    expect(host.textContent).not.toContain("for this review");
  });

  it("keeps the view and shows a notice when browser storage is blocked", async () => {
    await render("overview");
    const blocked = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    await click("Customize dashboard");
    await click("Save layout");
    expect(blocked).toHaveBeenCalledWith(TOKEN_SAVER_LAYOUT_KEY, expect.any(String));
    expect(host.textContent).toContain("Browser storage is unavailable");
    expect(host.querySelector('section[aria-label="Compression overview"]')).toBeTruthy();
  });

  it("stops the aggregate subscription when every saver widget is hidden", async () => {
    await render("overview");
    const stream = lastStream();
    await click("Customize dashboard");
    for (const title of ["Compression overview", "Actual bytes saved", "Image token estimate", "Headroom skip reasons"]) await click(`Hide ${title}`);
    expect(stream.close).toHaveBeenCalled();
    expect(streams).toHaveLength(1);
  });

  it("restores the saved layout when changes are cancelled", async () => {
    await render("overview");
    await click("Customize dashboard");
    await click("Hide Actual bytes saved");
    expect(host.querySelector('section[aria-label="Actual bytes saved"]')).toBeNull();
    await click("Cancel layout changes");
    expect(host.querySelector('section[aria-label="Actual bytes saved"]')).toBeTruthy();
  });

  it("renders compression settings for view=settings", async () => {
    await render("settings");
    expect(host.querySelector(".v5-dashboard-page")).toBeNull();
    expect(host.textContent).toContain("Token Saver settings");
    expect(host.querySelector('[role="switch"][aria-label="Enable RTK"]')).toBeTruthy();
  });
});

describe("Token Saver settings states", () => {
  it("rolls a rejected PATCH back and offers a retry", async () => {
    patchBehavior = () => json({ error: "Settings storage unavailable" }, false);
    await render("settings");
    const toggle = host.querySelector('[role="switch"][aria-label="Enable RTK"]');
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await act(async () => toggle.click()); await act(async () => {});
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("RTK: Not saved. Settings storage unavailable");
    patchBehavior = () => json({ success: true });
    await click("Retry RTK");
    expect(host.textContent).toContain("RTK: Saved");
  });

  it("blocks a duplicate submit while a write is pending and marks the status region busy", async () => {
    let release;
    patchBehavior = () => new Promise((resolve) => { release = () => resolve(json({ success: true })); });
    await render("settings");
    const toggle = host.querySelector('[role="switch"][aria-label="Enable RTK"]');
    await act(async () => toggle.click());
    await act(async () => toggle.click());
    expect(writes).toHaveLength(1);
    expect(toggle.disabled || toggle.getAttribute("aria-disabled") === "true").toBe(true);
    expect(host.querySelector('[aria-label="Settings save status"]').getAttribute("aria-busy")).toBe("true");
    await act(async () => { release(); }); await act(async () => {});
    expect(host.querySelector('[aria-label="Settings save status"]').getAttribute("aria-busy")).toBe("false");
  });

  it("shows a status message while settings load and an alert when they cannot load", async () => {
    fetchMock.mockImplementation(async (url, init) => String(url) === "/api/settings" && !init?.method ? json({}, false) : route(String(url), init));
    await render("settings");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Unable to load settings");
    fetchMock.mockImplementation(async (url, init) => route(String(url), init));
    await click("Retry settings");
    expect(host.querySelector('[aria-label="Enable RTK"]').getAttribute("aria-checked")).toBe("true");
    expect(writes).toHaveLength(0);
  });
});

describe("Token Saver settings write contract", () => {
  it("issues the settings PATCH", async () => {
    writes.length = 0;
    await render("settings");
    await act(async () => host.querySelector('[role="switch"][aria-label="Enable RTK"]').click()); await act(async () => {});
    const calls = writes.map(([url, init]) => [url, init.method, JSON.stringify(init.headers), init.body]);
    expect(calls).toEqual([["/api/settings", "PATCH", JSON.stringify({ "Content-Type": "application/json" }), JSON.stringify({ rtkEnabled: false })]]);
  });
});

it("retains the saved language-specific Caveman policy without writing on mount", async () => {
  fetchMock.mockImplementation(async (url, init) => String(url) === "/api/settings" && !init?.method
    ? json({ ...SETTINGS, cavemanLevel: "wenyan", cavemanEnabled: true }) : route(String(url), init));
  await render("settings");
  expect(writes).toHaveLength(0);
  const selected = host.querySelector('[aria-label="Caveman level"] [role="radio"][aria-checked="true"]');
  expect(selected.textContent).toContain("文 Full");
});

it("reflects retried PXPIPE edits and avoids writing an unchanged threshold again", async () => {
  await render("settings");
  const advanced = host.querySelector("#pxpipe details");
  expect(advanced.open).toBe(false);
  await act(async () => advanced.querySelector("summary").click());
  const minimum = advanced.querySelector('input[min="1"]');
  const blur = () => act(async () => minimum.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
  patchBehavior = () => json({ error: "Storage unavailable" }, false);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(minimum, "28000");
    minimum.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await blur();
  expect(minimum.value).toBe("25000");
  patchBehavior = () => json({ success: true });
  await click("Retry Minimum chars");
  expect(minimum.value).toBe("28000");
  expect(advanced.open).toBe(true);
  expect(advanced.querySelector("summary").textContent).toContain("28000 chars");
  await blur();
  expect(writes.map(([, init]) => JSON.parse(init.body))).toEqual([{ pxpipeMinChars: 28000 }, { pxpipeMinChars: 28000 }]);
});
