// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import MonitoringWidget from "../../src/shared/ui/v5/dashboards/MonitoringWidget.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let container;

const response = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, headers: new Headers(), json: async () => body });
const snapshot = (generatedAt) => ({
  version: "5.0",
  latencyMs: 12,
  generatedAt,
  runtime: { dbEngine: "sqlite", memoryRssMB: 128, processUptimeSec: 60, nodeVersion: "v24", activeRequests: 0 },
  activity: { today: { requests: 1, promptTokens: 2, completionTokens: 3, providers: 1, models: 1 } },
  health: [],
});

async function flush() {
  await act(async () => { for (let index = 0; index < 12; index += 1) await Promise.resolve(); });
}

async function render(handler) {
  vi.stubGlobal("fetch", vi.fn(handler));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => { root.render(React.createElement(MonitoringWidget)); });
  await flush();
}

const stamps = () => [...container.querySelectorAll("time")].map((node) => node.getAttribute("dateTime"));
async function refresh() {
  const button = [...container.querySelectorAll("button")].find((node) => node.getAttribute("aria-label") === "Refresh monitoring");
  await act(async () => button.click());
  await flush();
}

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container?.remove();
  root = null;
  vi.unstubAllGlobals();
});

describe("monitoring measurement freshness", () => {
  it("labels the local receipt time and the server snapshot time separately", async () => {
    await render(async () => response(snapshot("2026-12-20T00:00:00.000Z")));
    expect(container.textContent).toContain("Received ");
    expect(container.textContent).toContain("Measured ");
    const [received, measured] = stamps();
    expect(Number.isFinite(new Date(received).getTime())).toBe(true);
    expect(measured).toBe("2026-12-20T00:00:00.000Z");
  });

  it.each([undefined, "", "not-a-timestamp", 1700000000000])("reports an unusable snapshot time %j as unknown", async (generatedAt) => {
    await render(async () => response(snapshot(generatedAt)));
    expect(container.textContent).toContain("Measured Unknown");
    expect(stamps()).toHaveLength(1);
    expect(container.textContent).not.toMatch(/Invalid Date|NaN/);
  });

  it("shows unknown for both times until a snapshot is accepted", async () => {
    await render(() => new Promise(() => {}));
    expect(container.textContent).toContain("Received Unknown");
    expect(container.textContent).toContain("Measured Unknown");
    expect(stamps()).toHaveLength(0);
  });

  it("keeps the previous receipt and snapshot time when a refresh fails", async () => {
    let failing = false;
    await render(async () => (failing ? response({}, 503) : response(snapshot("2026-12-20T00:00:00.000Z"))));
    const before = stamps();
    expect(before).toHaveLength(2);
    failing = true;
    await refresh();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(stamps()).toEqual(before);
    expect(container.textContent).toContain("Measured ");
  });

  it("moves both times forward only when a newer snapshot is accepted", async () => {
    let generatedAt = "2026-12-20T00:00:00.000Z";
    await render(async () => response(snapshot(generatedAt)));
    const before = stamps();
    generatedAt = "2026-12-20T01:30:00.000Z";
    await refresh();
    const after = stamps();
    expect(after[1]).toBe("2026-12-20T01:30:00.000Z");
    expect(after[0]).not.toBe(before[0]);
  });
});
