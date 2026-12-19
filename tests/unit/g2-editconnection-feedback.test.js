import api from "../../src/shared/utils/api.js";
// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { readFileSync } from "node:fs";
import { URL as NodeURL, fileURLToPath } from "node:url";
import { resolve } from "node:path";
import EditConnectionModal from "@/shared/components/EditConnectionModal.js";
import ConnectionsCard from "../../src/app/(dashboard)/dashboard/providers/components/ConnectionsCard.js";
import MediaProviderDetailPage from "../../src/app/(dashboard)/dashboard/media-providers/[kind]/[id]/page.js";

vi.mock("next/navigation", async (load) => ({
  ...await load(),
  useParams: () => ({ kind: "tts", id: "openai" }),
  useRouter: () => ({ push: vi.fn() }),
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const message = "Could not save connection. Your changes are still here. Try again.";
let root, container;
const originalShow = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;
const button = (text) => [...document.querySelectorAll("button")].find((node) => node.textContent.trim() === text);

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected network request"); }));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  HTMLDialogElement.prototype.showModal = originalShow;
  HTMLDialogElement.prototype.close = originalClose;
  vi.unstubAllGlobals();
});

describe("EditConnectionModal failed save feedback", () => {
  it("blocks dismissal while pending, announces failure safely, keeps the draft and retries", async () => {
    let rejectSave;
    const onSave = vi.fn().mockImplementationOnce(() => new Promise((_, reject) => { rejectSave = reject; })).mockResolvedValueOnce(undefined);
    const onClose = vi.fn();
    const connection = { id: "synthetic-edit", provider: "openai", authType: "oauth", name: "Original", priority: 1, providerSpecificData: {} };
    await act(async () => root.render(React.createElement(EditConnectionModal, { isOpen: true, connection, onSave, onClose })));
    const label = [...document.querySelectorAll("label")].find((node) => node.textContent.trim() === "Name");
    const input = document.getElementById(label.htmlFor);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Retained draft");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Save").click());
    const dialog = document.querySelector("dialog[open]");
    expect(button("Cancel").disabled).toBe(true);
    expect(document.querySelector("button[aria-label='Close']").disabled).toBe(true);
    await act(async () => {
      button("Cancel").click();
      document.querySelector("button[aria-label='Close']").click();
      dialog.dispatchEvent(new Event("cancel", { bubbles: true, cancelable: true }));
      dialog.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      dialog.dispatchEvent(new Event("pointerup", { bubbles: true }));
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => rejectSave(new Error("synthetic-secret-must-not-render")));
    expect(document.querySelector("[role='alert']").textContent).toBe(message);
    expect(document.body.textContent).not.toContain("synthetic-secret-must-not-render");
    expect(input.value).toBe("Retained draft");
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(button("Cancel").disabled).toBe(false);
    expect(button("Save").disabled).toBe(false);
    await act(async () => button("Save").click());
    expect(document.querySelector("[role='alert']")).toBeNull();
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave.mock.calls[0][0].name).toBe("Retained draft");
    expect(onSave.mock.calls[1][0]).toEqual(onSave.mock.calls[0][0]);
    expect(fetch).not.toHaveBeenCalled();
    await act(async () => button("Cancel").click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

// Run the actual caller function bodies with synthetic boundary dependencies.
// No copied save implementation and no provider/database access.
const callers = [
  "src/app/(dashboard)/dashboard/providers/[id]/hooks/useConnectionActions.js",
  "src/app/(dashboard)/dashboard/providers/components/ConnectionsCard.js",
  "src/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js",
];
for (const path of callers) {
  it(`${path} propagates HTTP and network failures without closing`, async () => {
    const source = readFileSync(resolve(fileURLToPath(new NodeURL("../../", import.meta.url)), path), "utf8");
    const start = source.indexOf("  const handleUpdateConnection = ");
    const callback = source.slice(start).startsWith("  const handleUpdateConnection = useCallback(");
    const endMarker = callback ? "\n  );" : "\n  };";
    const end = source.indexOf(endMarker, start) + endMarker.length;
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const fetchBoundary = vi.fn().mockResolvedValueOnce({ ok: false, status: 503 }).mockRejectedValueOnce(new Error("synthetic network failure"));
    const refresh = vi.fn();
    const close = vi.fn();
    const select = vi.fn();
    vi.stubGlobal("fetch", fetchBoundary);
    const factory = new Function("api", "fetch", "dashboardRequest", "selectedConnection", "fetchConnections", "fetch_", "setShowEditModal", "setSelectedConnection", "fetchQuota", "USAGE_SUPPORTED_PROVIDERS", "useCallback", `${source.slice(start, end)}; return handleUpdateConnection;`);
    const save = factory(api, fetchBoundary, fetchBoundary, { id: "synthetic-edit", provider: "openai" }, refresh, refresh, close, select, vi.fn(), [], (fn) => fn);
    await expect(save({ name: "Draft" })).rejects.toThrow("Failed to save connection");
    await expect(save({ name: "Draft" })).rejects.toThrow("synthetic network failure");
    expect(refresh).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
    expect(fetchBoundary).toHaveBeenCalledWith("/api/providers/synthetic-edit", { method: "PUT", headers: { "Content-Type": "application/json" }, body: '{"name":"Draft"}' });
    fetchBoundary.mockResolvedValueOnce(path.includes("ConnectionsCard") ? { ok: true, status: 204 } : { ok: true });
    await save({ name: "Draft" });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledWith(false);
  });
}


it("commits refreshed connection fields without showing the previous account draft", async () => {
  const committedNames = [];
  function ObserveConnection({ connection }) {
    useLayoutEffect(() => {
      const label = [...document.querySelectorAll("label")].find((node) => node.textContent.trim() === "Name");
      if (label) committedNames.push(document.getElementById(label.htmlFor).value);
    }, [connection]);
    return React.createElement(EditConnectionModal, { isOpen: true, connection, onSave: vi.fn(), onClose: vi.fn() });
  }
  const connection = { id: "fixture-a", provider: "openai", authType: "oauth", name: "First account", priority: 1, providerSpecificData: {} };
  await act(async () => root.render(React.createElement(ObserveConnection, { connection })));
  committedNames.length = 0;
  await act(async () => root.render(React.createElement(ObserveConnection, { connection: { ...connection, name: "Updated account" } })));
  expect(committedNames).toEqual(["Updated account"]);
});

it("ignores an old provider response after switching the connection card", async () => {
  const reads = [];
  vi.stubGlobal("fetch", vi.fn((url, options) => {
    if (url === "/api/providers") return new Promise((resolve) => reads.push({ resolve, signal: options.signal }));
    if (String(url).startsWith("/api/proxy-pools")) return Promise.resolve(Response.json({ proxyPools: [] }));
    if (url === "/api/settings") return Promise.resolve(Response.json({}));
    throw new Error(`Unexpected request: ${url}`);
  }));
  await act(async () => root.render(React.createElement(ConnectionsCard, { providerId: "openai", isOAuth: false })));
  await act(async () => root.render(React.createElement(ConnectionsCard, { providerId: "anthropic", isOAuth: false })));
  expect(reads).toHaveLength(2);
  await act(async () => reads[1].resolve(Response.json({ connections: [{ id: "fixture-new", name: "Current account", provider: "anthropic", isActive: true }] })));
  expect(container.textContent).toContain("Current account");
  await act(async () => reads[0].resolve(Response.json({ connections: [{ id: "fixture-old", name: "Previous account", provider: "openai", isActive: true }] })));
  expect(container.textContent).toContain("Current account");
  expect(container.textContent).not.toContain("Previous account");
});

it("shares one account read between the media editor and model probes despite unavailable settings", async () => {
  const account = { id: "media-account", provider: "openai", name: "Studio", isActive: true };
  const read = vi.fn(async (url, options = {}) => {
    if (url === "/api/providers") return Response.json({ connections: [account] });
    if (url === "/api/settings") throw new Error("Offline");
    if (url === "/api/providers/media-account" && options.method === "PUT") {
      return Response.json({ connection: { ...account, ...JSON.parse(options.body) } });
    }
    if (String(url).startsWith("/api/proxy-pools")) return Response.json({ proxyPools: [] });
    if (url === "/api/models/custom") return Response.json({ models: [] });
    if (url === "/api/models/alias") return Response.json({ aliases: {} });
    if (url === "/api/models/test-results") return Response.json({ results: {} });
    return Response.json({});
  });
  vi.stubGlobal("fetch", read);
  await act(async () => root.render(React.createElement(MediaProviderDetailPage)));
  const selector = () => container.querySelector('[aria-label="Probe account"]');
  const getAccounts = () => read.mock.calls.filter(([url]) => url === "/api/providers");
  expect(getAccounts()).toHaveLength(1);
  expect(container.textContent).toContain("Could not load routing settings");
  expect(container.textContent).not.toContain("No connections yet");
  expect(container.querySelector('[aria-label^="Move Studio"]')).toBeNull();
  expect(selector().value).toBe("media-account");
  expect(container.querySelector('[aria-label="Test tts-1"]')).toBeTruthy();
  expect(container.querySelector("summary").textContent).toContain("other services");
  expect(container.querySelector("summary").closest("details").open).toBe(false);
  await act(async () => container.querySelector('[aria-label="Disable Studio"]').click());
  expect(container.querySelector('[aria-label="Enable Studio"]')).toBeTruthy();
  expect(selector().value).toBe("");
  expect(selector().textContent).toContain("No active account");
  expect(container.querySelector('[aria-label="Test tts-1"]')).toBeNull();
  await act(async () => container.querySelector('[aria-label="Enable Studio"]').click());
  expect(selector().value).toBe("media-account");
  expect(getAccounts()).toHaveLength(1);
  expect(read.mock.calls.some(([url]) => url === "/api/models/test")).toBe(false);
});

it("retries a failed account read without presenting it as an empty list", async () => {
  let unavailable = true;
  const onAccountsChange = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async (url) => {
    if (url === "/api/providers") return unavailable ? Response.json({ error: "offline" }, { status: 503 }) :
      Response.json({ connections: [{ id: "c1", provider: "openai", isActive: true, name: "Recovered", priority: 1, providerSpecificData: { example: 1 } }] });
    if (String(url).startsWith("/api/proxy-pools")) return Response.json({ proxyPools: [] });
    return Response.json({});
  }));
  await act(async () => root.render(React.createElement(ConnectionsCard, { providerId: "openai", isOAuth: false, onAccountsChange })));
  expect(container.textContent).toContain("Could not load accounts");
  expect(container.textContent).not.toContain("No connections yet");
  expect(container.textContent).not.toContain("Add Connection");
  unavailable = false;
  await act(async () => button("Retry").click());
  expect(container.textContent).toContain("Recovered");
  expect(container.textContent).not.toContain("Could not load accounts");
  expect(onAccountsChange).toHaveBeenLastCalledWith([{ id: "c1", provider: "openai", name: "Recovered", isActive: true }]);
});

it("does not replace saved provider strategies when the preparatory read fails", async () => {
  let first = true;
  const requests = vi.fn(async (url) => {
    if (url === "/api/providers") return Response.json({ connections: [
      { id: "a", name: "First", provider: "openai" },
      { id: "b", name: "Second", provider: "openai" },
    ] });
    if (String(url).startsWith("/api/proxy-pools")) return Response.json({ proxyPools: [] });
    if (url === "/api/settings" && first) {
      first = false;
      return Response.json({ providerStrategies: { another: { fallbackStrategy: "round-robin" } } });
    }
    return Response.json({ error: "Not available" }, { status: 503 });
  });
  vi.stubGlobal("fetch", requests);
  await act(async () => root.render(React.createElement(ConnectionsCard, { providerId: "openai", isOAuth: false })));
  await act(async () => container.querySelector('[aria-label="Round Robin"]').click());
  expect(container.textContent).toContain("Could not save routing settings");
  expect(requests.mock.calls.filter(([url]) => url === "/api/settings")).toHaveLength(2);
  expect(requests.mock.calls.some(([, options]) => options?.method === "PATCH")).toBe(false);
});
