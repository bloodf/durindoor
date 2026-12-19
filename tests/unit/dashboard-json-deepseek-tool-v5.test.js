// @vitest-environment happy-dom
import React, { act } from "react";
import { loadModelAliases } from "@/shared/utils/modelAliases";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DeepSeekTuiToolCard from "@/app/(dashboard)/dashboard/cli-tools/components/DeepSeekTuiToolCard.js";

vi.mock("@/shared/utils/modelAliases", () => ({ loadModelAliases: vi.fn((set) => set({})) }));
vi.mock("@/shared/components", () => ({ ModelSelectModal: () => null, ManualConfigModal: () => null }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/cli-tools/components/BaseUrlSelect", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect", () => ({ default: () => null }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const endpoint = "/api/cli-tools/deepseek-tui-settings";
const status = { installed: true, has9Router: true, settings: { providers: { openai: { model: "deepseek/model" } } } };
let host, root;
const response = (body, init = {}) => new Response(body, init);
const button = (label) => [...host.querySelectorAll("button")].find((item) => item.textContent.includes(label));
async function click(label) { await act(async () => button(label).click()); }
async function render(initialStatus = status) {
  if (!root) {
    host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  }
  await act(async () => root.render(React.createElement(DeepSeekTuiToolCard, {
    tool: { name: "DeepSeek", description: "" }, isExpanded: true, initialStatus,
    onToggle: () => {}, apiKeys: [], activeProviders: [],
  })));
}
beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove(); root = null; host = null; vi.unstubAllGlobals();
});

describe("DeepSeek dashboard JSON flows", () => {
  it("sends the original apply and reset requests and refreshes status after each success", async () => {
    fetch.mockResolvedValueOnce(response('{}')).mockResolvedValueOnce(response(JSON.stringify(status)))
      .mockResolvedValueOnce(response('{}')).mockResolvedValueOnce(response(JSON.stringify(status)));
    await render();
    await click("Apply");
    expect(fetch.mock.calls[0]).toEqual([endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ baseUrl: `${window.location.origin.replace("://localhost", "://127.0.0.1")}/v1`, apiKey: "sk_durindoor", model: "deepseek/model" }) }]);
    expect(fetch.mock.calls[1]).toEqual([endpoint]);
    expect(host.textContent).toContain("Settings applied successfully!");
    await click("Reset");
    expect(fetch.mock.calls[2]).toEqual([endpoint, { method: "DELETE" }]);
    expect(fetch.mock.calls[3]).toEqual([endpoint]);
    expect(host.textContent).toContain("Settings reset successfully!");
  });

  it("renders parsed HTTP errors, rejects malformed and empty JSON, and permits retry", async () => {
    fetch.mockResolvedValueOnce(response('{"error":"Denied"}', { status: 403 }))
      .mockResolvedValueOnce(response('broken', { status: 500 }))
      .mockResolvedValueOnce(response(null, { status: 204 }))
      .mockResolvedValueOnce(response('{}')).mockResolvedValueOnce(response(JSON.stringify(status)));
    await render();
    await click("Apply");
    expect(host.textContent).toContain("Denied");
    await click("Apply");
    expect(host.textContent).not.toContain("Denied");
    expect(host.textContent).not.toContain("Settings applied successfully!");
    await click("Apply");
    expect(host.textContent).not.toContain("Settings applied successfully!");
    await click("Apply");
    expect(host.textContent).toContain("Settings applied successfully!");
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it("cleans up loading after a pending failure and preserves a null error body", async () => {
    let resolve;
    fetch.mockReturnValueOnce(new Promise((done) => { resolve = done; }));
    await render();
    await click("Apply");
    expect(button("Apply").disabled).toBe(true);
    await act(async () => resolve(response("null", { status: 400 })));
    expect(button("Apply").disabled).toBe(false);
    expect(host.textContent).not.toContain("Settings applied successfully!");
    expect(host.textContent).toMatch(/null/i);
  });

  it("uses a parsed non-OK status payload and treats malformed status as not installed", async () => {
    fetch.mockResolvedValueOnce(response(JSON.stringify(status), { status: 500 }));
    await render(null);
    expect(host.querySelector('input[aria-label="Model ID"]').value).toBe("deepseek/model");
    expect(fetch.mock.calls[0]).toEqual([endpoint]);
    await act(async () => root.unmount()); root = null; host.remove();
    fetch.mockResolvedValueOnce(response('bad'));
    await render(null);
    expect(host.textContent).toContain("DeepSeek TUI not detected locally");
    expect(host.textContent).not.toContain("Checking DeepSeek TUI...");
  });
});

it("loads aliases once and keeps a cleared model through a later status update", async () => {
  loadModelAliases.mockClear();
  fetch.mockResolvedValueOnce(response(JSON.stringify(status)));
  await render(null);
  await act(async () => host.querySelector('[aria-label="Clear model"]').click());
  await render({ ...status });
  expect(host.querySelector('input[aria-label="Model ID"]').value).toBe("");
  expect(button("Apply").disabled).toBe(true);
  expect(loadModelAliases).toHaveBeenCalledTimes(1);
});
