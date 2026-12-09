// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("open-sse/utils/kimchiUserAgent.js", () => ({ getKimchiUserAgent: () => "offline", updateKimchiUserAgent: vi.fn() }));
vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected network request"); }));
const { default: AddApiKeyModal } = await import("@/app/(dashboard)/dashboard/providers/[id]/AddApiKeyModal.js");
const { default: EditConnectionModal } = await import("@/shared/components/EditConnectionModal.js");
let host, root, requests;
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); requests = [];
  globalThis.fetch = vi.fn(async (url, init = {}) => {
    requests.push({ url, body: init.body ? JSON.parse(init.body) : null });
    if (url === "/api/providers/validate") return { ok: true, json: async () => ({ valid: true }) };
    if (url === "/api/provider-nodes") return { ok: true, json: async () => ({ nodes: [] }) };
    if (String(url).startsWith("/api/proxy-pools")) return { ok: true, json: async () => ({ proxyPools: [] }) };
    if (url === "/api/settings") return { ok: true, json: async () => ({}) };
    throw new Error(`Unexpected request ${url}`);
  });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
afterAll(() => vi.unstubAllGlobals());
function projectInput() { const label = [...document.querySelectorAll("label")].find(el => el.textContent.includes("Project ID")); expect(label).toBeTruthy(); return document.getElementById(label.htmlFor) || label.parentElement.querySelector("input"); }
async function enter(input, value) { expect(input).toBeTruthy(); await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); }); }
async function click(text) { const button = [...document.querySelectorAll("button")].find(el => el.textContent.trim() === text); expect(button).toBeTruthy(); await act(async () => button.click()); }
it("adds and validates the selected project with the token", async () => {
  const onSave = vi.fn();
  await act(async () => root.render(React.createElement(AddApiKeyModal, { isOpen: true, provider: "jamaibase", providerName: "JamAI Base", existingConnectionNames: [], proxyPools: [], onSave, onClose: vi.fn() })));
  await enter(projectInput(), "proj_one"); await enter(document.querySelector('input[type="password"]'), "synthetic-token"); await click("Check");
  expect(requests.find(x => x.url === "/api/providers/validate").body).toMatchObject({ provider: "jamaibase", apiKey: "synthetic-token", providerSpecificData: { projectId: "proj_one" } });
});
it("edits and clears the project without carrying it to a different connection", async () => {
  const onSave = vi.fn(); const props = { isOpen: true, proxyPools: [], onSave, onClose: vi.fn() };
  const connection = { id: "c1", provider: "jamaibase", authType: "apikey", name: "JamAI", priority: 1, providerSpecificData: { projectId: "proj_one" } };
  await act(async () => root.render(React.createElement(EditConnectionModal, { ...props, connection })));
  expect(projectInput().value).toBe("proj_one"); await enter(projectInput(), ""); await click("Save");
  expect(onSave.mock.calls[0].some(value => value?.providerSpecificData?.projectId === "")).toBe(true);
  await act(async () => root.render(React.createElement(EditConnectionModal, { ...props, connection: { ...connection, id: "c2", providerSpecificData: { projectId: "proj_two" } } })));
  expect(projectInput().value).toBe("proj_two");
});
