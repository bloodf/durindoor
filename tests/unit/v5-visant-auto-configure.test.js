// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import AutoConfigureClient from "@/app/(dashboard)/dashboard/auto-configure/AutoConfigureClient.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
it("recovers failed status using a read, without running configuration", async () => {
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host);
  const read = vi.fn()
    .mockResolvedValueOnce(new Response("{}", { status: 503 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ services: { headroom: { running: true, installed: true } } })));
  vi.stubGlobal("fetch", read);
  try {
    await act(async () => root.render(React.createElement(AutoConfigureClient, { status: { services: { pxpipe: { running: true } } }, initialError: "Status unavailable" })));
    expect(host.querySelector('[role="alert"]').textContent).toContain("Status unavailable");
    await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent.includes("Retry status")).click());
    expect(host.querySelector('[role="alert"]').textContent).toContain("Configuration status could not be loaded");
    expect(host.querySelector("h2").textContent).toBe("Previous status");
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/settings/auto-configure");
    await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent.includes("Retry status")).click());
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector("h2").textContent).toBe("Status");
    expect(host.querySelector('[role="status"]').textContent).toContain("Headroom");
    expect(read.mock.calls).toEqual([["/api/settings/auto-configure"], ["/api/settings/auto-configure"]]);
  } finally { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});
