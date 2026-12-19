// @vitest-environment happy-dom
import React, { act, StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useNotificationStore } from "@/store/notificationStore";
import useModelVisibility from "../../src/app/(dashboard)/dashboard/providers/[id]/hooks/useModelVisibility.js";
import { dashboardRequest } from "../../src/app/(dashboard)/dashboard/providers/[id]/dashboardRequest.js";

vi.mock("../../src/app/(dashboard)/dashboard/providers/[id]/dashboardRequest.js", () => ({ dashboardRequest: vi.fn() }));

const response = (body) => ({ ok: true, json: async () => body });
const disabledUrl = "/api/models/disabled?providerAlias=shared%2Falias";
const model = { providerAlias: "shared/alias", id: "group/model", type: "llm" };
let root, props, actions, notify;

function Probe({ options, onMount }) {
  const visibility = useModelVisibility(options);
  useEffect(() => {
    actions = visibility;
    onMount?.(visibility);
  }, [visibility, onMount]);
  return null;
}

function render(onMount) {
  act(() => root.render(React.createElement(StrictMode, null, React.createElement(Probe, { options: props, onMount }))));
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.createElement("div"));
  dashboardRequest.mockReset();
  notify = vi.spyOn(useNotificationStore.getState(), "error").mockImplementation(() => {});
  props = {
    providerId: "provider", providerStorageAlias: model.providerAlias, currentProviderIdRef: { current: "provider" },
    setConfirmState: vi.fn(), setDisabledModelIds: vi.fn(), setEnabledModelIds: vi.fn(),
    setCustomModels: vi.fn(), setModelAliases: vi.fn(),
  };
});

afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ["fetchDisabledModels", "setDisabledModelIds", "ids", [model.id], disabledUrl],
  ["fetchEnabledModels", "setEnabledModelIds", "ids", [model.id], "/api/models/enabled?providerAlias=shared%2Falias"],
  ["fetchCustomModels", "setCustomModels", "models", [model], "/api/models/custom"],
])("%s keeps good data across malformed and stale reads, but accepts a clear", async (read, setter, field, good, url) => {
  render();
  expect(dashboardRequest).not.toHaveBeenCalled();
  const stale = Promise.withResolvers();
  dashboardRequest.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(response({ [field]: good }));
  const first = actions[read]();
  await actions[read]();
  expect(dashboardRequest).toHaveBeenCalledWith(url, { cache: "no-store" });
  stale.resolve(response({ [field]: [] }));
  await first;
  for (const value of [undefined, null, "bad", {}, [...good, null]]) {
    dashboardRequest.mockResolvedValueOnce(response({ [field]: value }));
    await actions[read]();
  }
  expect(props[setter].mock.calls).toEqual([[good]]);
  dashboardRequest.mockResolvedValueOnce(response({ [field]: [] }));
  await actions[read]();
  expect(props[setter]).toHaveBeenLastCalledWith([]);
  expect(notify).not.toHaveBeenCalled();
});

it("drops StrictMode replay and previous provider responses even with the same storage alias", async () => {
  const pending = [];
  dashboardRequest.mockImplementation(() => {
    const request = Promise.withResolvers();
    pending.push(request);
    return request.promise;
  });
  const reads = [];
  render(({ fetchEnabledModels }) => reads.push(fetchEnabledModels()));
  expect(pending).toHaveLength(2);
  pending[1].resolve(response({ ids: ["current"] }));
  pending[0].resolve(response({ ids: ["stale"] }));
  await Promise.all(reads);
  const previous = actions.fetchEnabledModels();
  props.currentProviderIdRef.current = "next";
  props = { ...props, providerId: "next" };
  render();
  pending[2].resolve(response({ ids: ["old-provider"] }));
  await previous;
  expect(props.setEnabledModelIds.mock.calls).toEqual([[["current"]]]);
});

it("confirms a grouped disable once and keeps its refresh ahead of an earlier read", async () => {
  render();
  const stale = Promise.withResolvers();
  const write = Promise.withResolvers();
  const ids = [model.id, "second"];
  dashboardRequest.mockReturnValueOnce(stale.promise).mockReturnValueOnce(write.promise)
    .mockResolvedValueOnce(response({ ids }));
  const initial = actions.fetchDisabledModels();
  await actions.handleDisableAll(ids);
  expect(dashboardRequest).toHaveBeenCalledTimes(1);
  const [{ onConfirm }] = props.setConfirmState.mock.calls[0];
  const saving = onConfirm();
  await onConfirm();
  expect(props.setConfirmState).toHaveBeenLastCalledWith(null);
  expect(dashboardRequest).toHaveBeenCalledTimes(2);
  expect(dashboardRequest).toHaveBeenLastCalledWith("/api/models/disabled", expect.objectContaining({
    method: "POST", body: JSON.stringify({ providerAlias: model.providerAlias, ids }),
  }));
  write.resolve({ ok: true });
  await saving;
  expect(dashboardRequest).toHaveBeenLastCalledWith(disabledUrl, { cache: "no-store" });
  stale.resolve(response({ ids: [] }));
  await initial;
  expect(props.setDisabledModelIds.mock.calls).toEqual([[ids]]);
});

it("reports rejected writes once, allows retries and keeps distinct actions independent", async () => {
  render();
  const write = Promise.withResolvers();
  dashboardRequest.mockReturnValueOnce(write.promise).mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ ok: false });
  const saving = actions.handleEnableModel(model.id);
  await actions.handleEnableModel(model.id);
  await actions.handleDisableModel(model.id);
  expect(dashboardRequest).toHaveBeenCalledTimes(2);
  expect(dashboardRequest).toHaveBeenNthCalledWith(1, disabledUrl + "&id=group%2Fmodel", { method: "DELETE" });
  write.resolve({ ok: false });
  await saving;
  await actions.handleEnableModel(model.id);
  await actions.handleEnableAll();
  expect(dashboardRequest).toHaveBeenLastCalledWith(disabledUrl, { method: "DELETE" });
  expect(dashboardRequest).toHaveBeenCalledTimes(4);
  expect(notify).toHaveBeenCalledTimes(4);
  expect(notify).toHaveBeenCalledWith("Could not update model visibility.");
  expect(props.setDisabledModelIds).not.toHaveBeenCalled();
});
