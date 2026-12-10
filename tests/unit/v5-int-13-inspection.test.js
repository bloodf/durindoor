// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }), useSearchParams: () => new URLSearchParams(), useParams: () => ({ id: "trace" }) }));
import HealthPage from "../../src/app/(dashboard)/dashboard/health/page.js";
import MonitoringPage from "../../src/app/(dashboard)/dashboard/monitoring/page.js";

const json = (body, ok = true) => ({ ok, status: ok ? 200 : 503, json: async () => body });
let host, root;
beforeEach(() => { globalThis.IS_REACT_ACT_ENVIRONMENT = true; replace.mockClear(); document.documentElement.dataset.ui = "v5"; host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); document.documentElement.removeAttribute("data-ui"); vi.unstubAllGlobals(); });
async function render(Component = HealthPage) { await act(async () => { root.render(React.createElement(Component)); await new Promise((resolve) => setTimeout(resolve, 0)); }); }

describe("inspection routes", () => {
  it("keeps health reads and refresh writes", async () => {
    const calls = []; vi.stubGlobal("fetch", vi.fn(async (url, options = {}) => { calls.push([url, options.method || "GET", options.body]); return url === "/api/health/providers" ? json({ summary: { total: 1, healthy: 0, degraded: 0, down: 1, blocked: 0, unconfigured: 0 }, providers: [{ id: "x", name: "X", provider: "x", state: "down" }] }) : json({ running: true }); }));
    await render(HealthPage); expect(host.textContent).toContain("Down");
    const before = calls.length; const button = [...host.querySelectorAll("button")].find((node) => node.textContent.includes("Refresh"));
    await act(async () => { button.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    const writes = calls.slice(before).filter(([, method]) => method === "DELETE"); expect(writes).toEqual([["/api/health/providers", "DELETE", undefined]]);
  });

  it("renders monitoring directly without redirecting", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ runtime: { activeRequests: 0 }, activity: { recent: [] } })));
    await render(MonitoringPage);
    expect(host.querySelector("h1")?.textContent).toBe("Monitoring");
    expect(replace).not.toHaveBeenCalled();
  });
});
