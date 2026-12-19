// @vitest-environment happy-dom
import React, { act } from "react";
import { loadModelAliases } from "@/shared/utils/modelAliases";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import JcodeToolCard from "@/app/(dashboard)/dashboard/cli-tools/components/JcodeToolCard.js";

vi.mock("@/shared/utils/modelAliases", () => ({ loadModelAliases: vi.fn() }));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const url = "/api/cli-tools/jcode-settings";
const installed = { installed: true, has9Router: true, config: { providers: { "9router": { default_model: "cc/model" } } } };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
let host, root, transport, responses;
beforeEach(() => {
  responses = {};
  transport = vi.fn((path, options) => responses[options?.method || "GET"](path));
  vi.stubGlobal("fetch", transport);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = (props = {}) => act(async () => root.render(React.createElement(JcodeToolCard, {
  tool: { name: "jcode" }, isExpanded: true, onToggle: () => {}, apiKeys: [], activeProviders: [], ...props,
})));
const button = (name) => [...host.querySelectorAll("button")].find((item) => item.textContent.trim().endsWith(name));
const click = (name) => act(async () => button(name).click());

it("reads status without headers and uses parsed HTTP error payloads", async () => {
  let release;
  responses.GET = () => new Promise((resolve) => { release = resolve; });
  await render();
  expect(host.textContent).toContain("Checking jcode CLI");
  await act(async () => release(reply(installed, 500)));
  expect(host.textContent).not.toContain("Checking jcode CLI");
  expect(host.textContent).toContain("Default Model");
  expect(transport.mock.calls).toEqual([[url]]);
});

it.each(["malformed", "empty", "204", "abort"])("cleans up a failed status read: %s", async (kind) => {
  responses.GET = () => kind === "abort" ? Promise.reject(new DOMException("stopped", "AbortError")) : Promise.resolve(new Response(kind === "malformed" ? "{" : kind === "204" ? null : "", { status: kind === "204" ? 204 : 200 }));
  await render();
  expect(host.textContent).toContain("jcode CLI not detected locally");
  expect(host.textContent).not.toContain("Checking jcode CLI");
});

it("preserves mutation errors, retry, payload, and bare delete", async () => {
  responses.POST = () => Promise.resolve(reply({ error: "Busy" }, 503));
  responses.GET = () => Promise.resolve(reply(installed));
  responses.DELETE = () => Promise.resolve(reply({}));
  await render({ initialStatus: installed });
  await click("Apply");
  expect(host.textContent).toContain("Busy");
  responses.POST = () => Promise.resolve(reply(null));
  await click("Apply");
  expect(host.textContent).toContain("Settings applied successfully!");
  expect(host.textContent).not.toContain("Busy");
  expect(transport.mock.calls.find(([, options]) => options?.method === "POST")).toEqual([url, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ baseUrl: "http://127.0.0.1:20128/v1", apiKey: "sk_durindoor", models: ["cc/model"] }),
  }]);
  await click("Reset");
  expect(transport.mock.calls).toContainEqual([url, { method: "DELETE" }]);
  expect(host.textContent).toContain("Settings reset successfully!");
});

it.each(["null", "malformed", "205"])("does not report success for rejected or invalid mutation JSON: %s", async (kind) => {
  responses.POST = () => Promise.resolve(kind === "null" ? reply(null, 400) : new Response(kind === "205" ? null : "{", { status: kind === "205" ? 205 : 200 }));
  await render({ initialStatus: installed });
  await click("Apply");
  expect(host.textContent).not.toContain("Settings applied successfully!");
  expect(host.textContent).toContain(kind === "null" ? "Cannot read properties of null" : "JSON");
  expect(button("Apply").disabled).toBe(false);
});

it("loads aliases once per expansion and keeps the draft when parent status arrives", async () => {
  loadModelAliases.mockClear();
  responses.GET = () => Promise.resolve(reply(installed));
  await render();
  const field = host.querySelector('input[aria-label="Model ID"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "cc/draft");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await render({ initialStatus: installed });
  expect(field.value).toBe("cc/draft");
  expect(loadModelAliases).toHaveBeenCalledTimes(1);
  await render({ initialStatus: installed, isExpanded: false });
  await render({ initialStatus: installed });
  expect(loadModelAliases).toHaveBeenCalledTimes(2);
  expect(host.querySelector('input[aria-label="Model ID"]').value).toBe("cc/draft");
});
