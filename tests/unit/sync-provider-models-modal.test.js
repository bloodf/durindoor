// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import api from "@/shared/utils/api";
import Modal from "@/app/(dashboard)/dashboard/providers/[id]/SyncProviderModelsModal.jsx";

vi.mock("@/shared/utils/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/shared/components", () => ({
  Modal: ({ children, footer }) => React.createElement("section", null, children, footer),
  Button: ({ children, disabled, onClick }) => React.createElement("button", { disabled, onClick }, children),
}));

let host, root, props;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetAllMocks();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  props = {
    connections: [{ id: "a/b" }, { id: "backup" }], existingIds: [],
    providerAlias: "demo", passthrough: true, onSaved: vi.fn(), onClose: vi.fn(),
  };
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function render(changes = {}) {
  Object.assign(props, changes);
  await act(async () => root.render(React.createElement(Modal, props)));
}
const button = (name) => [...host.querySelectorAll("button")].find((node) => node.textContent === name);
const click = async (name) => act(async () => { button(name).click(); });
const boxes = () => [...host.querySelectorAll('[type="checkbox"]')];
async function search(value) {
  const input = host.querySelector('[type="search"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("ignores an aborted success and discards drafts when connections disappear or return", async () => {
  const slow = Promise.withResolvers();
  api.get.mockReturnValueOnce(slow.promise).mockResolvedValueOnce({ models: ["fresh"] })
    .mockResolvedValueOnce({ models: ["replacement"] }).mockResolvedValueOnce({ models: ["fresh"] });
  await render();
  const [url, options] = api.get.mock.calls[0];
  expect(url).toBe("/api/providers/a%2Fb/models");
  expect(options).toMatchObject({ cache: "no-store", defaultHeaders: false });
  await act(async () => {
    const select = host.querySelector("select");
    select.value = "backup";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(options.signal.aborted).toBe(true);
  await click("Select all");
  await act(async () => slow.resolve({ models: ["old"], warning: "obsolete" }));
  expect(host.textContent).toContain("fresh");
  expect(host.textContent).not.toMatch(/old|obsolete/);
  expect(boxes()[0].checked).toBe(true);
  await render({ connections: [{ id: "a/b" }] });
  expect(host.textContent).toContain("replacement");
  expect(button("Add selected").disabled).toBe(true);
  await render({ connections: [] });
  expect(host.textContent).toContain("No active connections.");
  expect(boxes()).toHaveLength(0);
  expect(api.get).toHaveBeenCalledTimes(3);
  await render({ connections: [{ id: "backup" }] });
  expect(boxes()[0].checked).toBe(false);
  expect(api.post).not.toHaveBeenCalled();
});

it("keeps only surviving selections across refresh, scopes Select all to matches and excludes existing IDs", async () => {
  const refresh = Promise.withResolvers();
  api.get.mockResolvedValueOnce({ models: ["existing", "gone", { modelId: "keep", modelName: "Alpha" },
    { model: "keep" }, "other"], warning: "Partial catalog" }).mockReturnValueOnce(refresh.promise);
  await render({ existingIds: ["existing"] });
  expect(boxes()).toHaveLength(4);
  expect(boxes()[0].disabled).toBe(true);
  await search("alpha");
  await click("Select all");
  await search("gone");
  await click("Select all");
  await search("none");
  expect(host.textContent).toContain("No matching models.");
  expect(host.textContent).toContain("Partial catalog");
  expect(host.textContent).toContain("2 selected");
  await search("");
  await click("Refresh models");
  expect(button("Add selected").disabled).toBe(true);
  expect(api.post).not.toHaveBeenCalled();
  await act(async () => refresh.resolve({ models: ["keep", "other", "later"] }));
  expect(boxes().map((box) => box.checked)).toEqual([true, false, false]);
  await search("later");
  await click("Select all");
  await render({ existingIds: ["later"] });
  await click("Add selected");
  expect(api.post).toHaveBeenCalledWith("/api/models/discovered", {
    providerAlias: "demo", ids: ["keep"], passthrough: true,
  });
  expect(props.onSaved).toHaveBeenCalledOnce();
  expect(props.onClose).toHaveBeenCalledOnce();
});

it("blocks stale writes on failed refresh, recovers the draft on retry and distinguishes empty results", async () => {
  api.get.mockResolvedValueOnce({ models: ["keep"] })
    .mockRejectedValueOnce({ status: 502, body: { error: "Catalog failed" } })
    .mockResolvedValueOnce({ models: ["keep"] }).mockResolvedValueOnce({ models: [], warning: "Limited" });
  await render();
  await click("Select all");
  await click("Refresh models");
  expect(host.textContent).toContain("Catalog failed");
  expect(host.textContent).not.toMatch(/No matching|No models returned/);
  expect(button("Add selected").disabled).toBe(true);
  expect(boxes()).toHaveLength(0);
  await click("Refresh models");
  expect(boxes()[0].checked).toBe(true);
  await click("Refresh models");
  expect(host.textContent).toContain("No models returned by this connection.");
  expect(host.textContent).toContain("Limited");
  expect(host.textContent).toContain("0 selected");
  expect(api.post).not.toHaveBeenCalled();
});

it("serializes saves, permits retry after rejection and prevents resubmission after a committed write", async () => {
  const write = Promise.withResolvers();
  api.get.mockResolvedValue({ models: ["one"] });
  api.post.mockReturnValueOnce(write.promise).mockResolvedValueOnce({ ok: true });
  props.onSaved.mockRejectedValue(new Error("Dashboard offline"));
  await render();
  await click("Select all");
  const add = button("Add selected");
  await act(async () => { add.click(); add.click(); });
  expect(api.post).toHaveBeenCalledOnce();
  expect(host.querySelector("select").disabled).toBe(true);
  expect(boxes()[0].disabled).toBe(true);
  await act(async () => write.reject({ status: 500, body: { error: "Write failed" } }));
  expect(host.textContent).toContain("Write failed");
  expect(boxes()[0].checked).toBe(true);
  expect(props.onSaved).not.toHaveBeenCalled();
  await click("Add selected");
  expect(host.textContent).toContain("Models added. Reload");
  expect(button("Add selected")).toBeUndefined();
  expect(api.post).toHaveBeenCalledTimes(2);
  expect(props.onClose).not.toHaveBeenCalled();
});
