// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { within } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { mergeSettingsPatch } from "@/lib/db/repos/settingsRepo.js";
import useSettingsStore from "@/store/settingsStore";

// The combos page is exercised as a real component: the strategy write goes
// through the shared settings boundary, so the assertions below observe the
// request the client actually makes and the state it actually keeps.
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "A" }), useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/dashboard/combos", useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/shared/components", () => ({ ModelSelectModal: () => null, CapacityBadges: () => null, CardSkeleton: () => null }));
vi.mock("@/shared/hooks/useModelCaps", () => ({ useModelCaps: () => ({ getCaps: () => null }) }));
vi.mock("@/shared/components/DocsLink", () => ({ default: () => null }));
vi.mock("../../src/app/(dashboard)/dashboard/combos/ConnectionGroupsPanel.jsx", () => ({ default: () => null }));
import CombosPage from "../../src/app/(dashboard)/dashboard/combos/page.js";

const read = (file) => fs.readFileSync(path.resolve(`../${file}`), "utf8");

describe("dashboard review regressions (#2283)", () => {
  const combos = read("src/app/(dashboard)/dashboard/combos/page.js");
  const comboFormModal = read("src/app/(dashboard)/dashboard/combos/components/ComboFormModal.jsx");
  const providers = read("src/app/(dashboard)/dashboard/providers/components/ConnectionsCard.js");
  const providerDetail = read("src/app/(dashboard)/dashboard/providers/[id]/sections/ProviderDetailSections.jsx");
  const keys = read("src/app/(dashboard)/dashboard/keys/KeysPageClient.jsx");
  const update = read("src/shared/components/UpdatePanel.js");

  it("labels provider form fields and preserves priority draft values", () => {
    for (const id of ["connection-name", "connection-credential", "connection-search-engine-id", "connection-priority"]) {
      expect(providers).toContain(`id="${id}"`);
      expect(providers).toContain(`htmlFor="${id}"`);
    }
    expect(providers).toMatch(/priority: e\.target\.value === "" \? "" : Number\.parseInt/);
    expect(providers).toMatch(/onBlur=\{\(\) => setFormData\([\s\S]*?priority: Number\.isInteger/);
  });

  it("labels token import and inline model editing controls", () => {
    expect(providerDetail).toMatch(/<textarea\s+aria-label="Import provider token"/);
    expect(comboFormModal).toMatch(/<input\s+aria-label=\{`Model \$\{index \+ 1\}`\}/);
  });

  it("checks response status before parsing dashboard loaders", () => {
    expect(combos).toMatch(/const combosData = combosRes\.ok \? await combosRes\.json\(\) : await combosRes\.json\(\)\.catch/);
    expect(combos).toMatch(/const providersData = providersRes\.ok \? await providersRes\.json\(\) : await providersRes\.json\(\)\.catch/);
    expect(keys).toMatch(/const keysData = keysRes\.ok \? await keysRes\.json\(\) : await keysRes\.json\(\)\.catch/);
    expect(keys).toMatch(/const data = response\.ok \? await response\.json\(\) : await response\.json\(\)\.catch/);
    expect(keys).toMatch(/const data = res\.ok \? await res\.json\(\) : await res\.json\(\)\.catch/);
  });

  it("clears the old shutdown timer and starts the disabled countdown before clipboard access", () => {
    expect(update).toMatch(/const handleCopyAndShutdown = async \(\) => \{\s*if \(countdownRef\.current\) clearInterval\(countdownRef\.current\);\s*countdownRef\.current = null;\s*setCountdown\(UPDATER_CONFIG\.shutdownCountdownSec\);\s*try \{\s*await navigator\.clipboard\.writeText/);
  });
});

describe("combo strategy writes through the shared settings boundary (#2283)", () => {
  const COMBO = { id: "A", name: "primary", models: [] };
  const CONFIRMED_STRATEGIES = { primary: { fallbackStrategy: "round-robin" } };
  const jsonResponse = (body, { ok = true, status = 200 } = {}) => ({
    ok, status, statusText: ok ? "OK" : "Internal Server Error",
    json: async () => structuredClone(body),
  });
  // A rejected response whose body is not JSON at all (an HTML error page).
  const unreadableResponse = (status = 502) => ({
    ok: false, status, statusText: "Bad Gateway",
    json: async () => { throw new SyntaxError("Unexpected token < in JSON at position 0"); },
  });

  let host, root, server, patchHandler, alertSpy;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    useSettingsStore.setState({
      settings: null, lastFetched: 0, error: null, errorStatus: null, errorBody: null, loading: false,
    });
    server = { comboStrategies: structuredClone(CONFIRMED_STRATEGIES) };
    patchHandler = null;
    vi.stubGlobal("fetch", vi.fn(async (url, options) => {
      const method = options?.method || "GET";
      if (url === "/api/settings") {
        if (method === "PATCH") {
          const patch = JSON.parse(options.body);
          if (patchHandler) return patchHandler(patch);
          server = mergeSettingsPatch(server, patch);
          return jsonResponse(server);
        }
        return jsonResponse(server);
      }
      if (method === "DELETE") return jsonResponse({});
      if (url === "/api/combos") return jsonResponse({ combos: [COMBO] });
      if (String(url).startsWith("/api/providers")) return jsonResponse({ connections: [] });
      if (String(url).startsWith("/api/connection-groups")) return jsonResponse({ groups: [] });
      return jsonResponse({});
    }));
    alertSpy = vi.fn();
    vi.stubGlobal("alert", alertSpy);
  });

  afterEach(async () => {
    if (root) await act(async () => { root.unmount(); });
    if (host) host.remove();
    root = null;
    host = null;
    delete document.documentElement.dataset.ui;
    vi.unstubAllGlobals();
  });

  const setV5 = (enabled) => {
    if (enabled) document.documentElement.dataset.ui = "v5";
    else delete document.documentElement.dataset.ui;
  };
  const mount = async () => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => {
      root.render(React.createElement(CombosPage));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  const unmount = async () => {
    await act(async () => { root.unmount(); });
    host.remove();
    root = null;
    host = null;
  };
  const click = async (element) => {
    expect(element).toBeTruthy();
    await act(async () => { element.click(); });
  };
  const strategyTrigger = () => within(host).getByRole("combobox", { name: "Strategy for primary" });
  const strategyLabel = () => strategyTrigger().textContent;
  /** Pick a strategy from the real listbox the card renders. */
  const chooseStrategy = async (optionName) => {
    await click(strategyTrigger());
    const option = within(document.body).getByRole("option", { name: optionName });
    await click(option);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  };
  const roleAlerts = () => within(host).getAllByRole("alert");

  it("never persists a combo strategy when the settings write is rejected", async () => {
    setV5(true);
    patchHandler = () => jsonResponse({ error: "Strategy write rejected" }, { ok: false, status: 500 });
    await mount();
    expect(strategyLabel()).toContain("Round Robin");

    await chooseStrategy(/Weighted/);

    // The rejected write never reached the server.
    expect(server.comboStrategies).toEqual(CONFIRMED_STRATEGIES);
    // The optimistic value is dropped: the card keeps the last confirmed strategy.
    expect(strategyLabel()).toContain("Round Robin");
    expect(strategyLabel()).not.toContain("Weighted");
    // The client state is not poisoned with the rejected value either.
    expect(useSettingsStore.getState().settings.comboStrategies).toEqual(CONFIRMED_STRATEGIES);
    expect(useSettingsStore.getState().error).toBe("Strategy write rejected");
    // The failure is reported to the operator.
    expect(alertSpy).toHaveBeenCalledWith("Strategy write rejected");
    const pageAlert = roleAlerts().find((element) => element.tagName === "P");
    expect(pageAlert.textContent).toBe("Strategy write rejected");
    const cardAlert = roleAlerts().find((element) => element.tagName === "DIV");
    expect(cardAlert.textContent).toContain("Strategy write rejected");
    expect(within(cardAlert).getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("never persists a combo strategy when the rejected response body is not JSON", async () => {
    setV5(true);
    patchHandler = () => unreadableResponse(502);
    await mount();

    await chooseStrategy(/Weighted/);

    expect(server.comboStrategies).toEqual(CONFIRMED_STRATEGIES);
    expect(strategyLabel()).toContain("Round Robin");
    expect(strategyLabel()).not.toContain("Weighted");
    expect(useSettingsStore.getState().settings.comboStrategies).toEqual(CONFIRMED_STRATEGIES);
    // An unreadable body still surfaces a failure instead of a silent save.
    expect(useSettingsStore.getState().error).toBe("Failed to save settings");
    expect(alertSpy).toHaveBeenCalledWith("Failed to save settings");
  });

  it("never persists a combo strategy when the settings write is rejected on the legacy UI", async () => {
    setV5(false);
    patchHandler = () => jsonResponse({ error: "Strategy write rejected" }, { ok: false, status: 500 });
    await mount();

    await chooseStrategy(/Weighted/);

    expect(server.comboStrategies).toEqual(CONFIRMED_STRATEGIES);
    expect(strategyLabel()).toContain("Round Robin");
    expect(strategyLabel()).not.toContain("Weighted");
    expect(useSettingsStore.getState().settings.comboStrategies).toEqual(CONFIRMED_STRATEGIES);
    expect(alertSpy).toHaveBeenCalledWith("Strategy write rejected");
    const pageAlert = roleAlerts().find((element) => element.tagName === "P");
    expect(pageAlert.textContent).toBe("Strategy write rejected");
  });

  it("persists an accepted combo strategy and reloads it from the server", async () => {
    setV5(true);
    await mount();
    expect(strategyLabel()).toContain("Round Robin");

    await chooseStrategy(/Weighted/);

    // The accepted write reaches the server and the card shows the new strategy.
    expect(server.comboStrategies).toEqual({ primary: { fallbackStrategy: "weighted" } });
    expect(strategyLabel()).toContain("Weighted");
    expect(strategyLabel()).not.toContain("Round Robin");
    expect(alertSpy).not.toHaveBeenCalled();

    // A fresh load reads the persisted strategy back from the server.
    await unmount();
    await mount();
    expect(strategyLabel()).toContain("Weighted");
    expect(server.comboStrategies).toEqual({ primary: { fallbackStrategy: "weighted" } });
  });
});
