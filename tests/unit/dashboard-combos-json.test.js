// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, within } from "@testing-library/dom";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("@/shared/components", () => ({ ModelSelectModal: () => null, CapacityBadges: () => null, CardSkeleton: () => null }));
vi.mock("@/shared/hooks/useModelCaps", () => ({ useModelCaps: () => ({ getCaps: () => null }) }));
vi.mock("@/shared/components/DocsLink", () => ({ default: () => null }));
vi.mock("../../src/app/(dashboard)/dashboard/combos/ConnectionGroupsPanel.jsx", () => ({ default: () => null }));
import useSettingsStore from "@/store/settingsStore";
import CombosPage from "../../src/app/(dashboard)/dashboard/combos/page.js";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("combo optional metadata transport", () => {
  it.each(["success", "http error", "invalid json"])("renders safely for %s", async (scenario) => {
    const readErrorBody = vi.fn(async () => ({ error: "unavailable" }));
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      if (url === "/api/models/auto-sync") {
        if (scenario === "http error") return { ok: false, status: 500, json: readErrorBody };
        if (scenario === "invalid json") return { ok: true, status: 200, json: async () => { throw new SyntaxError("bad JSON"); } };
        return { ok: true, status: 200, json: async () => ({ prunedReferences: { combos: { example: ["model"] } } }) };
      }
      const body = url === "/api/combos" ? { combos: [{ id: "1", name: "example", models: [] }] }
        : url === "/api/providers" ? { connections: [] } : url === "/api/connection-groups" ? { groups: [] } : {};
      return { ok: true, status: 200, json: async () => body };
    }));
    useSettingsStore.setState({ settings: null, lastFetched: 0, error: null, loading: false });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => { root.render(React.createElement(CombosPage)); });
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(within(container).getByText("example")).toBeTruthy();
      expect(Boolean(within(container).queryByText("1 model no longer listed"))).toBe(scenario === "success");
      expect(fetch.mock.calls).toContainEqual(["/api/models/auto-sync", { cache: "no-store" }]);
      expect(readErrorBody).not.toHaveBeenCalled();
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });

  it("previews and confirms a preset with its original payload", async () => {
    const alert = vi.fn();
    vi.stubGlobal("alert", alert);
    vi.stubGlobal("fetch", vi.fn(async (url, options) => {
      const body = url === "/api/combos/presets?source=cursor" ? { items: [{ exists: false }] }
        : url === "/api/combos" ? { combos: [] }
        : url === "/api/providers" ? { connections: [] }
        : url === "/api/connection-groups" ? { groups: [] } : {};
      return { ok: true, status: 200, json: async () => body };
    }));
    useSettingsStore.setState({ settings: null, lastFetched: 0, error: null, loading: false });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => { root.render(React.createElement(CombosPage)); });
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
      const preset = [...container.querySelectorAll("button")].find((element) => element.textContent.includes("Cursor Default"));
      await act(async () => { preset.click(); });
      const dialog = document.body.querySelector("dialog");
      expect(dialog.textContent).toContain("Create 1 combo");
      await act(async () => { within(dialog).getByRole("button", { name: "Generate" }).click(); });
      expect(fetch.mock.calls).toContainEqual(["/api/combos/presets", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source: "cursor" }),
      }]);
      expect(document.body.querySelector("dialog")).toBeNull();
      expect(alert).not.toHaveBeenCalled();
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });

  it.each(["create", "update"])("shows server rejection for %s", async (operation) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async (url, options) => {
      if (options?.method === "POST" || options?.method === "PUT") {
        return { ok: false, status: 400, json: async () => ({ error: "Rejected by server" }) };
      }
      const body = url === "/api/combos" ? { combos: [{ id: "1", name: "example", models: [] }] }
        : url === "/api/providers" ? { connections: [] } : url === "/api/connection-groups" ? { groups: [] } : {};
      return { ok: true, status: 200, json: async () => body };
    }));
    useSettingsStore.setState({ settings: null, lastFetched: 0, error: null, loading: false });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => { root.render(React.createElement(CombosPage)); });
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
      await act(async () => { within(container).getByRole("button", { name: operation === "create" ? "Create Combo" : "Edit" }).click(); });
      const dialog = document.body.querySelector("dialog");
      if (operation === "create") {
        await act(async () => { fireEvent.input(within(dialog).getByRole("textbox", { name: "Combo Name" }), { target: { value: "new-combo" } }); });
      }
      await act(async () => { within(dialog).getByRole("button", { name: operation === "create" ? "Create" : "Save" }).click(); });
      expect(dialog.textContent).toContain("Rejected by server");
      const request = fetch.mock.calls.find(([, options]) => options?.method === (operation === "create" ? "POST" : "PUT"));
      expect(request[0]).toBe(operation === "create" ? "/api/combos" : "/api/combos/1");
      expect(JSON.parse(request[1].body).name).toBe(operation === "create" ? "new-combo" : "example");
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });

  it.each(["preview", "confirm"])("reports a preset %s error", async (stage) => {
    const alert = vi.fn();
    vi.stubGlobal("alert", alert);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      if ((stage === "preview" && url === "/api/combos/presets?source=cursor") || (stage === "confirm" && url === "/api/combos/presets")) {
        return { ok: false, status: 400, json: async () => ({ error: "Preset rejected" }) };
      }
      const body = url === "/api/combos/presets?source=cursor" ? { items: [{ exists: false }] }
        : url === "/api/combos" ? { combos: [] } : url === "/api/providers" ? { connections: [] }
        : url === "/api/connection-groups" ? { groups: [] } : {};
      return { ok: true, status: 200, json: async () => body };
    }));
    useSettingsStore.setState({ settings: null, lastFetched: 0, error: null, loading: false });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => { root.render(React.createElement(CombosPage)); });
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
      const preset = [...container.querySelectorAll("button")].find((element) => element.textContent.includes("Cursor Default"));
      await act(async () => { preset.click(); });
      if (stage === "confirm") {
        const dialog = document.body.querySelector("dialog");
        await act(async () => { within(dialog).getByRole("button", { name: "Generate" }).click(); });
        expect(document.body.querySelector("dialog")).toBe(dialog);
      }
      expect(alert).toHaveBeenCalledWith("Preset rejected");
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });
});
