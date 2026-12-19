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
      if (String(url).startsWith("/api/usage/combos")) return okBody({ rows: [] });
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
      if (String(url).startsWith("/api/usage/combos")) return okBody({ rows: [] });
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
      if (String(url).startsWith("/api/usage/combos")) return okBody({ rows: [] });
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
      if (String(url).startsWith("/api/usage/combos")) return okBody({ rows: [] });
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

// Remaining collection reads and the preset confirm now run through the real shared client.
const okBody = (body) => ({ ok: true, status: 200, json: vi.fn(async () => body) });
const malformed = (status, ok = status < 300) => ({ ok, status, json: vi.fn(async () => { throw new SyntaxError(`bad JSON ${status}`); }) });
const defaults = {
  "/api/usage/combos?period=7d": () => okBody({ rows: [] }),
  "/api/combos": () => okBody({ combos: [{ id: "1", name: "example", models: [] }] }),
  "/api/providers": () => okBody({ connections: [] }),
  "/api/connection-groups": () => okBody({ groups: [] }),
  "/api/combos/presets?source=cursor": () => okBody({ items: [{ exists: false }] }),
};

async function mountPage(overrides = {}) {
  const responses = {};
  vi.stubGlobal("fetch", vi.fn(async (url, options) => {
    const key = options?.method === "POST" ? `POST ${url}` : url;
    const make = overrides[key] ?? defaults[key];
    responses[key] ??= [];
    const response = make ? make() : okBody({});
    responses[key].push(response);
    return response;
  }));
  useSettingsStore.setState({ settings: null, lastFetched: 0, error: null, loading: false });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(React.createElement(CombosPage)); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  return {
    container, responses,
    cleanup: () => { act(() => root.unmount()); container.remove(); },
  };
}

describe("combo collection reads", () => {
  it("keeps bare one-argument reads for combos, providers and connection groups", async () => {
    const page = await mountPage();
    try {
      for (const url of ["/api/combos", "/api/providers", "/api/connection-groups"]) {
        expect(fetch.mock.calls).toContainEqual([url]);
      }
      expect(within(page.container).getByText("example")).toBeTruthy();
    } finally { page.cleanup(); }
  });

  it.each([
    ["error body message", () => ({ ok: false, status: 500, json: vi.fn(async () => ({ error: "Combos down" })) }), "Combos down"],
    ["malformed error body", () => malformed(500), "Failed to load combos (500)"],
    ["null error body", () => ({ ok: false, status: 502, json: vi.fn(async () => null) }), "Failed to load combos (502)"],
    ["malformed success body", () => malformed(200), "bad JSON 200"],
    ["null success body", () => okBody(null), "Cannot read properties of null"],
  ])("shows a combos %s as the load error", async (_name, combos, message) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const page = await mountPage({ "/api/combos": combos });
    try {
      expect(page.container.querySelector("p.text-dd-danger").textContent).toContain(message);
      expect(page.responses["/api/combos"][0].json).toHaveBeenCalledTimes(1);
      expect(within(page.container).queryByText("example")).toBeNull();
    } finally { page.cleanup(); }
  });

  it.each([204, 205])("still parses a %s combos success body strictly", async (status) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const page = await mountPage({ "/api/combos": () => malformed(status, true) });
    try {
      expect(page.responses["/api/combos"][0].json).toHaveBeenCalledTimes(1);
      expect(page.container.querySelector("p.text-dd-danger").textContent).toContain(`bad JSON ${status}`);
    } finally { page.cleanup(); }
  });

  it.each(["providers", "connection groups"])("keeps a %s HTTP error optional", async (name) => {
    const url = name === "providers" ? "/api/providers" : "/api/connection-groups";
    const page = await mountPage({ [url]: () => malformed(503) });
    try {
      expect(within(page.container).getByText("example")).toBeTruthy();
      expect(page.container.querySelector("p.text-dd-danger")).toBeNull();
      // Providers still read (and tolerate) the error body; groups never read it.
      expect(page.responses[url][0].json).toHaveBeenCalledTimes(name === "providers" ? 1 : 0);
    } finally { page.cleanup(); }
  });

  it.each([
    ["providers", "/api/providers", 200], ["providers", "/api/providers", 204],
    ["connection groups", "/api/connection-groups", 200], ["connection groups", "/api/connection-groups", 205],
  ])("fails the load on a malformed %s success body (%s, status %i)", async (_name, url, status) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const page = await mountPage({ [url]: () => malformed(status, true) });
    try {
      expect(page.container.querySelector("p.text-dd-danger").textContent).toContain(`bad JSON ${status}`);
    } finally { page.cleanup(); }
  });

  it("reports the combos failure before a providers parse failure", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const page = await mountPage({ "/api/combos": () => malformed(500), "/api/providers": () => malformed(200) });
    try {
      expect(page.container.querySelector("p.text-dd-danger").textContent).toBe("Failed to load combos (500)");
    } finally { page.cleanup(); }
  });

  it("surfaces a rejected read without retrying", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const page = await mountPage({ "/api/connection-groups": () => { throw new TypeError("Network down"); } });
    try {
      expect(page.container.querySelector("p.text-dd-danger").textContent).toBe("Network down");
      expect(fetch.mock.calls.filter(([url]) => url === "/api/connection-groups")).toHaveLength(1);
    } finally { page.cleanup(); }
  });

  const collectionUrls = ["/api/combos", "/api/providers", "/api/connection-groups"];
  // Bare one-argument calls are this page's load; ComboUsageReport makes its own providers read.
  const collectionCalls = () => fetch.mock.calls.filter((call) => call.length === 1 && collectionUrls.includes(call[0]));

  it("reports a providers network rejection before any combos HTTP error body", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const combosBody = vi.fn(async () => ({ error: "Combos down" }));
    const page = await mountPage({
      "/api/combos": () => ({ ok: false, status: 500, json: combosBody }),
      "/api/providers": () => { throw new TypeError("providers offline"); },
    });
    try {
      expect(page.container.querySelector("p.text-dd-danger").textContent).toBe("providers offline");
      // The rejected fetch wins before any body is read, and nothing is retried.
      expect(combosBody).not.toHaveBeenCalled();
      expect(page.responses["/api/connection-groups"][0].json).not.toHaveBeenCalled();
      expect(collectionCalls()).toEqual(collectionUrls.map((url) => [url]));
    } finally { page.cleanup(); }
  });

  it("shows a combos HTTP error without waiting on optional bodies", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const pending = () => ({ ok: true, status: 200, json: vi.fn(() => new Promise(() => {})) });
    const page = await mountPage({
      "/api/combos": () => ({ ok: false, status: 500, json: vi.fn(async () => ({ error: "Combos down" })) }),
      "/api/providers": pending,
      "/api/connection-groups": pending,
    });
    try {
      expect(page.container.querySelector("p.text-dd-danger").textContent).toBe("Combos down");
      expect(page.responses["/api/providers"][0].json).not.toHaveBeenCalled();
      expect(page.responses["/api/connection-groups"][0].json).not.toHaveBeenCalled();
      expect(collectionCalls()).toEqual(collectionUrls.map((url) => [url]));
    } finally { page.cleanup(); }
  });

  it("starts every read in parallel, then reads bodies one at a time in order", async () => {
    const reads = [];
    let releaseCombos;
    const combosGate = new Promise((resolve) => { releaseCombos = resolve; });
    // Only the first response per URL is the page's load read; later ones belong to other readers.
    const tracked = (name, body, gate) => {
      let first = true;
      return () => {
        const log = first;
        first = false;
        return {
          ok: true, status: 200,
          json: vi.fn(async () => {
            if (log) reads.push(`${name}:start`);
            await gate;
            if (log) reads.push(`${name}:end`);
            return body;
          }),
        };
      };
    };
    const page = await mountPage({
      "/api/combos": tracked("combos", { combos: [{ id: "1", name: "example", models: [] }] }, combosGate),
      "/api/providers": tracked("providers", { connections: [] }),
      "/api/connection-groups": tracked("groups", { groups: [] }),
    });
    try {
      expect(collectionCalls()).toEqual(collectionUrls.map((url) => [url]));
      expect(fetch.mock.calls.some(([url]) => url === "/api/settings")).toBe(true);
      expect(reads).toEqual(["combos:start"]);
      await act(async () => { releaseCombos(); await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(reads).toEqual(["combos:start", "combos:end", "providers:start", "providers:end", "groups:start", "groups:end"]);
      expect(within(page.container).getByText("example")).toBeTruthy();
      expect(collectionCalls()).toHaveLength(3);
    } finally { page.cleanup(); }
  });
});

describe("preset confirm transport", () => {
  async function confirmPreset(confirm) {
    const alert = vi.fn();
    vi.stubGlobal("alert", alert);
    vi.spyOn(console, "log").mockImplementation(() => {});
    const page = await mountPage({ "POST /api/combos/presets": confirm });
    const preset = [...page.container.querySelectorAll("button")].find((element) => element.textContent.includes("Cursor Default"));
    await act(async () => { preset.click(); });
    const dialog = document.body.querySelector("dialog");
    await act(async () => { within(dialog).getByRole("button", { name: "Generate" }).click(); });
    return { ...page, alert, dialog };
  }
  const posts = () => fetch.mock.calls.filter(([, options]) => options?.method === "POST");
  const loads = () => fetch.mock.calls.filter(([url]) => url === "/api/combos").length;

  it("keeps the dialog pending after an HTTP error with a body", async () => {
    const page = await confirmPreset(() => ({ ok: false, status: 409, json: vi.fn(async () => ({})) }));
    try {
      expect(page.alert).toHaveBeenCalledWith("Failed to generate Cursor Default");
      expect(console.log).not.toHaveBeenCalled();
      expect(document.body.querySelector("dialog")).toBe(page.dialog);
      expect(within(page.dialog).getByRole("button", { name: "Generate" }).disabled).toBe(true);
      expect(posts()).toHaveLength(1);
      expect(loads()).toBe(1);
    } finally { page.cleanup(); }
  });

  it.each([
    ["malformed success", () => malformed(200)],
    ["malformed error", () => malformed(500)],
    ["null error body", () => ({ ok: false, status: 500, json: vi.fn(async () => null) })],
    ["204", () => malformed(204, true)],
    ["205", () => malformed(205, true)],
    ["network failure", () => { throw new TypeError("Network down"); }],
  ])("resets pending with the fixed label after a %s", async (_name, confirm) => {
    const page = await confirmPreset(confirm);
    try {
      expect(page.alert).toHaveBeenCalledTimes(1);
      expect(page.alert).toHaveBeenCalledWith("Failed to generate Cursor Default");
      expect(console.log).toHaveBeenCalledWith("Error generating Cursor Default:", expect.anything());
      expect(document.body.querySelector("dialog")).toBe(page.dialog);
      expect(within(page.dialog).getByRole("button", { name: "Generate" }).disabled).toBe(false);
      const response = page.responses["POST /api/combos/presets"]?.[0];
      if (response) expect(response.json).toHaveBeenCalledTimes(1);
      expect(posts()).toHaveLength(1);
      expect(loads()).toBe(1);
    } finally { page.cleanup(); }
  });

  it("accepts a null success body, reloads and closes", async () => {
    const page = await confirmPreset(() => okBody(null));
    try {
      expect(page.alert).not.toHaveBeenCalled();
      expect(document.body.querySelector("dialog")).toBeNull();
      expect(posts()).toEqual([["/api/combos/presets", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source: "cursor" }),
      }]]);
      expect(loads()).toBe(2);
    } finally { page.cleanup(); }
  });
});
