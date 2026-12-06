// @vitest-environment happy-dom
/**
 * Production acceptance for the provider model visibility controls.
 *
 * What this file is allowed to fake: the external HTTP endpoints (fetch) and the React test
 * environment. What it must never fake: the product surface under test. The component, the
 * Card/Button surface, the visibility helpers and the provider registry below are the shipped
 * modules, imported by the same specifiers production uses.
 *
 *   - ModelVisibilityControls  src/app/(dashboard)/dashboard/providers/[id]/ModelVisibilityControls.jsx
 *   - Card / Button             src/shared/components (shipped barrel, same import as production)
 *   - visibility helpers        src/shared/utils/modelVisibility.js, src/shared/utils/providerCombosOnly.js
 *   - provider registry         src/shared/constants/providers.js -> open-sse/providers/registry
 *
 * The fake server below reproduces the existing API semantics exactly (see the route and repo
 * files cited in each block). It never asserts behaviour the API does not have: the settings
 * PATCH applies one provider-scoped `combosOnlyProviderChange` command by merging it against
 * the stored list with the same shared helper the route uses, and the provider-models PATCH
 * merges model flags the way modelVisibilityRepo does.
 *
 * Limits are stated where they exist: DOM-level assertions prove structure, class wiring and
 * state, never visual acceptance. Visual/layout acceptance is attempted in the Chromium block
 * at the end of this file, which loads the shipped component and the shipped production CSS.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import ModelVisibilityControls from "../../src/app/(dashboard)/dashboard/providers/[id]/ModelVisibilityControls.jsx";
import { Button, Card } from "@/shared/components";
import { applyCombosOnlyProviderChange, canonicalVisibilityProvider, COMBOS_ONLY_PROVIDER_CHANGE_KEY, isProviderCombosOnly, parseCombosOnlyProviderChange } from "@/shared/utils/providerCombosOnly.js";
import { normalizeVisibilityMode, resolveExplicitVisibility } from "@/shared/utils/modelVisibility.js";
import { getProviderByAlias, resolveProviderId } from "@/shared/constants/providers.js";

// The repository root is needed to resolve the production sources and the repo toolchain
// (esbuild, Tailwind). The root is the directory that owns the "durindoor" package.json.
function findRepoRoot(startDirectory) {
  let directory = startDirectory;
  for (let depth = 0; depth < 8; depth += 1) {
    const manifest = path.join(directory, "package.json");
    if (fs.existsSync(manifest)) {
      try {
        if (JSON.parse(fs.readFileSync(manifest, "utf8")).name === "durindoor") return directory;
      } catch {
        // Unreadable manifest: keep walking up.
      }
    }
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return null;
}

const REPO_ROOT = findRepoRoot(process.cwd()) || path.resolve(process.cwd(), "..");

/* ------------------------------------------------------------------ *
 * Fake external API: the exact semantics of the shipped endpoints.   *
 * ------------------------------------------------------------------ */

/**
 * Reproduces:
 *  - GET/PATCH /api/provider-models   src/app/api/provider-models/route.js
 *  - GET/PATCH /api/settings          src/app/api/settings/route.js
 *  - GET /api/provider-nodes          src/app/api/provider-nodes/route.js
 *  - visibility flag merge            src/lib/db/repos/modelVisibilityRepo.js
 *  - provider default merge           src/shared/utils/providerCombosOnly.js
 *    (applyCombosOnlyProviderChange, the helper src/app/api/settings/route.js merges
 *    the `combosOnlyProviderChange` command with inside its settings transaction)
 *  - settings array replace           src/lib/db/repos/settingsRepo.js (mergeSettingsPatch:
 *    only `merge: "keys"` keys are merged, every other key is replaced wholesale)
 */
function createFakeApi(initial = {}) {
  const state = {
    settings: { combosOnlyProviders: [], ...(initial.settings || {}) },
    nodes: initial.nodes || [],
    records: initial.records || {},
  };
  const log = [];
  const failures = [];
  const holds = [];

  function hold(method, path) {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    holds.push({ method: method.toUpperCase(), path, gate });
    return () => release();
  }

  function fail(method, path, { status = 500, body = { error: "Save failed" } } = {}) {
    failures.push({ method: method.toUpperCase(), path, status, body });
  }

  function clearFailures() {
    failures.length = 0;
  }

  async function handle(url, { method = "GET", body = null } = {}) {
    const upper = method.toUpperCase();
    const parsed = new URL(url, "http://fixture.local");
    const path = parsed.pathname;
    log.push({ url, method: upper, path, body });

    const blocked = holds.find((entry) => entry.method === upper && entry.path === path);
    if (blocked) await blocked.gate;

    const failure = failures.find((entry) => entry.method === upper && entry.path === path);
    if (failure) return { status: failure.status, body: failure.body };

    if (path === "/api/provider-models") {
      const provider = parsed.searchParams.get("provider")?.trim();
      if (!provider) return { status: 400, body: { error: "provider required" } };
      const providerId = canonicalVisibilityProvider(provider, state.nodes);
      if (upper === "GET") {
        const records = { [providerId]: state.records[providerId] || {} };
        return {
          status: 200,
          body: {
            records,
            hiddenModelsByProvider: {},
            combosOnlyModelsByProvider: {},
            explicitVisibleModelsByProvider: {},
            providerCombosOnly: isProviderCombosOnly(provider, state.settings, state.nodes),
          },
        };
      }
      if (upper === "PATCH") {
        if (!body || !Array.isArray(body.modelIds) || !body.modelIds.length) {
          return { status: 400, body: { error: "provider and modelIds required" } };
        }
        const mode = normalizeVisibilityMode(body.visibilityMode);
        if (!mode) return { status: 400, body: { error: "visibilityMode must be one of visible, combos_only, hidden" } };
        if (body.modality !== undefined && (typeof body.modality !== "string" || !body.modality.trim())) {
          return { status: 400, body: { error: "Invalid modality" } };
        }
        const current = state.records[providerId] || {};
        const records = { ...current };
        for (const rawId of body.modelIds) {
          const id = String(rawId).trim();
          const row = { ...(records[id] || {}) };
          if (body.modality !== undefined) {
            row.visibilityModalities = { ...row.visibilityModalities, [body.modality]: mode };
            row.hiddenModalities = { ...row.hiddenModalities };
            if (mode === "hidden") row.hiddenModalities[body.modality] = true;
            else delete row.hiddenModalities[body.modality];
            if (!Object.keys(row.hiddenModalities).length) delete row.hiddenModalities;
          } else {
            row.visibilityMode = mode;
            if (mode === "hidden") row.isHidden = true;
            else delete row.isHidden;
          }
          records[id] = row;
        }
        state.records[providerId] = records;
        return { status: 200, body: { success: true, appliedVisibilityMode: mode, records } };
      }
    }

    if (path === "/api/settings") {
      if (upper === "GET") return { status: 200, body: { ...state.settings } };
      if (upper === "PATCH") {
        // #2718: one provider-scoped command, merged against the stored list inside the
        // settings transaction by the route. The control sends this command and never
        // reads the list first, so a concurrent save for another provider cannot be
        // dropped by a stale read-modify-write.
        if (Object.hasOwn(body || {}, COMBOS_ONLY_PROVIDER_CHANGE_KEY)) {
          const command = parseCombosOnlyProviderChange(body[COMBOS_ONLY_PROVIDER_CHANGE_KEY]);
          if (!command) return { status: 400, body: { error: `Invalid ${COMBOS_ONLY_PROVIDER_CHANGE_KEY}` } };
          if (Object.hasOwn(body, "combosOnlyProviders")) {
            return { status: 400, body: { error: `Send either combosOnlyProviders or ${COMBOS_ONLY_PROVIDER_CHANGE_KEY}, not both` } };
          }
          // The route merges against the stored row it reads inside the transaction, so
          // foreign providers keep their stored spelling and order.
          state.settings.combosOnlyProviders = applyCombosOnlyProviderChange(state.settings.combosOnlyProviders, command, state.nodes);
          return { status: 200, body: { ...state.settings } };
        }
        // The legacy whole-array replacement stays accepted by the route. The control
        // does not send it any more; it is modelled here because the route honours it.
        const raw = body?.combosOnlyProviders;
        if (!Array.isArray(raw) || raw.some((entry) => typeof entry !== "string")) {
          return { status: 400, body: { error: "Invalid combosOnlyProviders" } };
        }
        // settingsRepo.mergeSettingsPatch replaces every non-`merge: "keys"` key wholesale.
        state.settings.combosOnlyProviders = [...new Set(raw.map((entry) => entry.trim()).filter(Boolean))];
        return { status: 200, body: { ...state.settings } };
      }
    }

    if (path === "/api/provider-nodes" && upper === "GET") {
      return { status: 200, body: { nodes: state.nodes } };
    }

    return { status: 404, body: { error: `Unhandled fake API route ${upper} ${path}` } };
  }

  async function fetchImpl(url, options = {}) {
    const { status, body } = await handle(url, {
      method: options.method || "GET",
      body: options.body ? JSON.parse(options.body) : null,
    });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  }

  return { state, log, handle, fetch: fetchImpl, hold, fail, clearFailures };
}

/* ------------------------------------------------------------------ *
 * Render helpers                                                       *
 * ------------------------------------------------------------------ */

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

let api;
let host;
let root;

async function renderVisibility(props = {}) {
  await act(async () => {
    root.render(React.createElement(ModelVisibilityControls, {
      provider: "openai",
      models: [{ id: "gpt-a" }, { id: "vendor/gpt-b" }],
      customModels: [],
      ...props,
    }));
    await flush();
  });
}

async function changeSelect(element, value) {
  await act(async () => {
    element.value = value;
    element.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
  });
}

async function clickElement(element) {
  await act(async () => {
    element.click();
    await flush();
  });
}

const rowText = (id) => {
  const select = host.querySelector(`[aria-label="Visibility for ${id}"]`);
  return select?.closest("div.flex")?.textContent || "";
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  api = createFakeApi();
  vi.stubGlobal("fetch", vi.fn(api.fetch));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  vi.unstubAllGlobals();
});

/* ------------------------------------------------------------------ *
 * Production wiring                                                    *
 * ------------------------------------------------------------------ */

describe("production visibility controls use the shipped surface", () => {
  it("renders the shipped Card and Button, not substitutes", async () => {
    api.fail("GET", "/api/provider-models", { status: 503, body: { error: "Load failed" } });
    await renderVisibility();

    // Shipped DS Card (src/shared/ui/components/Card.jsx) surface classes.
    const card = host.firstElementChild;
    expect(card.className).toContain("rounded-dd-lg");
    expect(card.className).toContain("border-dd-border");
    expect(card.className).toContain("bg-dd-surface");

    // Shipped Button (src/shared/components/Button.js) surface classes and semantics.
    const retry = host.querySelector('[role="alert"] button');
    expect(retry.tagName).toBe("BUTTON");
    expect(retry.type).toBe("button");
    expect(retry.className).toContain("inline-flex");
    expect(retry.className).toContain("focus-visible:shadow-dd-focus");
    expect(retry.className).toContain("min-h-11");

    // The shipped barrel really is the one under test.
    expect(typeof Card).toBe("function");
    expect(typeof Button).toBe("function");
  });

  it("resolves provider identity through the shipped provider registry", async () => {
    // The registry is the real open-sse/providers/registry index, not a stub.
    expect(getProviderByAlias("openai")?.id).toBe("openai");
    expect(resolveProviderId("openai")).toBe("openai");
    expect(canonicalVisibilityProvider("openai")).toBe(resolveProviderId("openai"));

    await renderVisibility();

    const providerRequests = api.log.filter((entry) => entry.path === "/api/provider-models");
    expect(providerRequests).toHaveLength(1);
    expect(providerRequests[0].url).toContain("provider=openai");
    // Records are keyed by the canonical provider id produced by the shipped registry.
    expect(Object.keys(api.state.records)).toEqual([]);
    await renderVisibility({ provider: "anthropic" });
    expect(api.log.filter((entry) => entry.path === "/api/provider-models").at(-1).url).toContain("provider=anthropic");
  });
});

/* ------------------------------------------------------------------ *
 * Model choices: global and modality scoped                           *
 * ------------------------------------------------------------------ */

describe("model visibility choices", () => {
  it("writes a global model choice for one model and reloads the persisted state", async () => {
    await renderVisibility();

    await changeSelect(host.querySelector('[aria-label="Visibility for gpt-a"]'), "hidden");

    const patch = api.log.find((entry) => entry.method === "PATCH" && entry.path === "/api/provider-models");
    expect(patch.body).toEqual({ modelIds: ["gpt-a"], visibilityMode: "hidden" });
    expect(patch.body.modality).toBeUndefined();

    // The component reloads after the write.
    expect(api.log.filter((entry) => entry.method === "GET" && entry.path === "/api/provider-models")).toHaveLength(2);
    expect(api.state.records.openai["gpt-a"]).toEqual({ visibilityMode: "hidden", isHidden: true });

    expect(host.textContent).toContain("Saved visibility for gpt-a.");
    expect(host.querySelector('[aria-label="Visibility for gpt-a"]').value).toBe("hidden");
    expect(rowText("gpt-a")).toContain("Explicit override");
  });

  it("writes a modality scoped choice and keeps the global rule of the same model", async () => {
    api.state.records.openai = { "gpt-a": { visibilityMode: "hidden" } };
    await renderVisibility();

    await changeSelect(host.querySelector('[aria-label="Visibility scope"]'), "chat");
    await changeSelect(host.querySelector('[aria-label="Visibility for gpt-a"]'), "combos_only");

    const patch = api.log.find((entry) => entry.method === "PATCH" && entry.path === "/api/provider-models");
    expect(patch.body).toEqual({ modelIds: ["gpt-a"], visibilityMode: "combos_only", modality: "chat" });

    // Scoped writes change only that modality; the global rule survives.
    expect(api.state.records.openai["gpt-a"].visibilityMode).toBe("hidden");
    expect(api.state.records.openai["gpt-a"].visibilityModalities).toEqual({ chat: "combos_only" });
    expect(host.querySelector('[aria-label="Visibility for gpt-a"]').value).toBe("combos_only");
    expect(rowText("gpt-a")).toContain("Explicit override");
  });

  it("keeps modality overrides when the global rule of the same model changes", async () => {
    api.state.records.openai = { "gpt-a": { visibilityModalities: { chat: "hidden" } } };
    await renderVisibility();

    await changeSelect(host.querySelector('[aria-label="Visibility for gpt-a"]'), "visible");

    const patch = api.log.find((entry) => entry.method === "PATCH" && entry.path === "/api/provider-models");
    expect(patch.body).toEqual({ modelIds: ["gpt-a"], visibilityMode: "visible" });
    expect(api.state.records.openai["gpt-a"].visibilityModalities).toEqual({ chat: "hidden" });
    expect(api.state.records.openai["gpt-a"].visibilityMode).toBe("visible");
  });

  it("separates inherited provider default, inherited model override and explicit override", async () => {
    api.state.settings.combosOnlyProviders = ["openai"];
    api.state.records.openai = {
      "gpt-a": { visibilityMode: "hidden" },
      "vendor/gpt-b": { visibilityModalities: { chat: "hidden" } },
    };
    await renderVisibility({ models: [{ id: "gpt-a" }, { id: "vendor/gpt-b" }, { id: "plain-c" }] });

    // Explicit global override.
    expect(rowText("gpt-a")).toContain("Explicit override");
    expect(host.querySelector('[aria-label="Visibility for gpt-a"]').value).toBe("hidden");

    // Explicit modality override in the scoped view.
    await changeSelect(host.querySelector('[aria-label="Visibility scope"]'), "chat");
    expect(rowText("vendor/gpt-b")).toContain("Explicit override");
    expect(host.querySelector('[aria-label="Visibility for vendor/gpt-b"]').value).toBe("hidden");

    // A global override seen from a scoped view is inherited, not direct.
    expect(rowText("gpt-a")).toContain("Inherited model override");
    const inherited = host.querySelector('[aria-label="Visibility for gpt-a"]');
    expect(inherited.value).toBe("");
    expect(inherited.selectedOptions[0].textContent).toBe("Inherited: Hidden");

    // A model with no rule inherits the provider default.
    expect(rowText("plain-c")).toContain("Inherited provider default");
    const providerInherited = host.querySelector('[aria-label="Visibility for plain-c"]');
    expect(providerInherited.value).toBe("");
    expect(providerInherited.selectedOptions[0].textContent).toBe("Inherited: Combos only");
  });

  it("shows default visibility when neither the model nor the provider sets a rule", async () => {
    await renderVisibility({ models: [{ id: "plain-c" }] });
    expect(rowText("plain-c")).toContain("Default visibility");
    const plain = host.querySelector('[aria-label="Visibility for plain-c"]');
    expect(plain.value).toBe("");
    expect(plain.selectedOptions[0].textContent).toBe("Inherited: Visible");
  });

  it("changes model A without touching model B", async () => {
    api.state.records.openai = { "vendor/gpt-b": { visibilityMode: "hidden" } };
    await renderVisibility();

    await changeSelect(host.querySelector('[aria-label="Visibility for gpt-a"]'), "combos_only");

    expect(api.state.records.openai["gpt-a"]).toEqual({ visibilityMode: "combos_only" });
    expect(api.state.records.openai["vendor/gpt-b"]).toEqual({ visibilityMode: "hidden" });

    // The reloaded view still shows B's own rule.
    expect(rowText("vendor/gpt-b")).toContain("Explicit override");
    expect(host.querySelector('[aria-label="Visibility for vendor/gpt-b"]').value).toBe("hidden");
    expect(rowText("gpt-a")).toContain("Explicit override");
  });

  it("keeps custom models of the same provider in the list", async () => {
    await renderVisibility({
      models: [{ id: "gpt-a" }],
      customModels: [{ id: "custom/model-z", providerAlias: "openai" }, { id: "other/model-y", providerAlias: "anthropic" }],
    });
    expect(host.querySelector('[aria-label="Visibility for custom/model-z"]')).toBeTruthy();
    expect(host.querySelector('[aria-label="Visibility for other/model-y"]')).toBeFalsy();
  });
});

/* ------------------------------------------------------------------ *
 * Provider default                                                     *
 * ------------------------------------------------------------------ */

describe("provider default (combos only)", () => {
  it("writes the provider list and reloads the persisted default", async () => {
    await renderVisibility();

    await clickElement(host.querySelector('input[type="checkbox"]'));

    const patch = api.log.find((entry) => entry.method === "PATCH" && entry.path === "/api/settings");
    // #2718: the control writes one provider-scoped command, not a copy of the whole list.
    expect(patch.body).toEqual({ combosOnlyProviderChange: { provider: "openai", enabled: true } });
    expect(api.state.settings.combosOnlyProviders).toEqual(["openai"]);
    // The control never reads the stored list before writing it, so it cannot write back
    // a stale copy of a list another save has since changed.
    expect(api.log.some((entry) => entry.method === "GET" && entry.path === "/api/settings")).toBe(false);

    // The component reloads after the write and the rows now inherit the provider default.
    expect(api.log.filter((entry) => entry.method === "GET" && entry.path === "/api/provider-models").length).toBeGreaterThanOrEqual(2);
    expect(host.querySelector('input[type="checkbox"]').checked).toBe(true);
    expect(rowText("gpt-a")).toContain("Inherited provider default");
    expect(host.textContent).toContain("Provider default saved.");
  });

  it("keeps unrelated providers in the stored list", async () => {
    api.state.settings.combosOnlyProviders = ["anthropic"];
    await renderVisibility();

    await clickElement(host.querySelector('input[type="checkbox"]'));

    const patch = api.log.find((entry) => entry.method === "PATCH" && entry.path === "/api/settings");
    expect(patch.body).toEqual({ combosOnlyProviderChange: { provider: "openai", enabled: true } });
    // The merge keeps the foreign provider in its stored spelling and order.
    expect(api.state.settings.combosOnlyProviders).toEqual(["anthropic", "openai"]);
  });

  it("removes only this provider when the default is turned off", async () => {
    api.state.settings.combosOnlyProviders = ["anthropic", "openai"];
    await renderVisibility();

    await clickElement(host.querySelector('input[type="checkbox"]'));

    const patch = api.log.find((entry) => entry.method === "PATCH" && entry.path === "/api/settings");
    expect(patch.body).toEqual({ combosOnlyProviderChange: { provider: "openai", enabled: false } });
    // Only this provider's entries go; the other provider's default stays.
    expect(api.state.settings.combosOnlyProviders).toEqual(["anthropic"]);
  });

  it("does not write model overrides when the provider default changes", async () => {
    await renderVisibility();

    await clickElement(host.querySelector('input[type="checkbox"]'));

    expect(api.log.some((entry) => entry.method === "PATCH" && entry.path === "/api/provider-models")).toBe(false);
    expect(api.state.records.openai || {}).toEqual({});
  });

  it("shows a rejected provider default, keeps the stored list untouched and allows a retry", async () => {
    api.state.settings.combosOnlyProviders = ["anthropic"];
    await renderVisibility();
    api.fail("PATCH", "/api/settings", { status: 500, body: { error: "Save failed" } });

    await clickElement(host.querySelector('input[type="checkbox"]'));

    // The refused command is reported and nothing is stored.
    expect(host.querySelector('[role="alert"]').textContent).toContain("Save failed");
    expect(host.textContent).not.toContain("Provider default saved.");
    expect(api.state.settings.combosOnlyProviders).toEqual(["anthropic"]);
    // The control is usable again and does not show the refused default as saved.
    expect(host.querySelector('input[type="checkbox"]').disabled).toBe(false);
    expect(host.querySelector('input[type="checkbox"]').checked).toBe(false);

    // The retry succeeds and the server merges the command into the stored list.
    api.clearFailures();
    await clickElement(host.querySelector('input[type="checkbox"]'));

    expect(api.state.settings.combosOnlyProviders).toEqual(["anthropic", "openai"]);
    expect(host.querySelector('input[type="checkbox"]').checked).toBe(true);
    expect(host.textContent).toContain("Provider default saved.");
  });
});

/* ------------------------------------------------------------------ *
 * Success, failure, retry, busy, focus, keyboard                      *
 * ------------------------------------------------------------------ */

describe("save outcomes, busy state, focus and keyboard reachability", () => {
  it("shows the failure, keeps persisted state untouched and allows a successful retry", async () => {
    await renderVisibility();
    api.fail("PATCH", "/api/provider-models", { status: 500, body: { error: "Save failed" } });

    await changeSelect(host.querySelector('[aria-label="Visibility for gpt-a"]'), "hidden");

    const alert = host.querySelector('[role="alert"]');
    expect(alert.textContent).toContain("Save failed");
    expect(host.textContent).not.toContain("Saved visibility for gpt-a.");
    expect(api.state.records.openai || {}).toEqual({});

    // Controls are usable again after the failure.
    expect(host.querySelector('[aria-label="Visibility for gpt-a"]').disabled).toBe(false);

    api.clearFailures();
    await changeSelect(host.querySelector('[aria-label="Visibility for gpt-a"]'), "hidden");
    expect(api.state.records.openai["gpt-a"].visibilityMode).toBe("hidden");
    expect(host.textContent).toContain("Saved visibility for gpt-a.");
  });

  it("shows a load failure and reloads the controls when retry is pressed", async () => {
    api.fail("GET", "/api/provider-models", { status: 503, body: { error: "Load failed" } });
    await renderVisibility();

    expect(host.querySelector('[role="alert"]').textContent).toContain("Load failed");
    expect(host.querySelector('[aria-label="Visibility for gpt-a"]')).toBeFalsy();

    api.clearFailures();
    await clickElement(host.querySelector('[role="alert"] button'));
    expect(host.querySelector('[aria-label="Visibility for gpt-a"]')).toBeTruthy();
  });

  it("disables the controls while a save is pending and marks the row as saving", async () => {
    await renderVisibility();
    const release = api.hold("PATCH", "/api/provider-models");

    await act(async () => {
      const select = host.querySelector('[aria-label="Visibility for gpt-a"]');
      select.value = "hidden";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await flush();
    });

    expect(host.querySelector('[aria-label="Visibility for gpt-a"]').disabled).toBe(true);
    expect(host.querySelector('[aria-label="Visibility scope"]').disabled).toBe(true);
    expect(host.querySelector('input[type="checkbox"]').disabled).toBe(true);
    expect(rowText("gpt-a")).toContain("Saving...");

    release();
    await act(async () => { await flush(); await flush(); });
    expect(host.textContent).toContain("Saved visibility for gpt-a.");
    expect(host.querySelector('[aria-label="Visibility for gpt-a"]').disabled).toBe(false);
  });

  it("keeps focus on the control the user operated", async () => {
    await renderVisibility();
    const select = host.querySelector('[aria-label="Visibility for gpt-a"]');
    select.focus();
    expect(document.activeElement).toBe(select);

    await changeSelect(select, "hidden");

    expect(document.activeElement).toBe(select);
    expect(document.activeElement).not.toBe(document.body);
  });

  it("exposes every control as a native, keyboard reachable form control", async () => {
    await renderVisibility();

    const controls = [
      host.querySelector('input[type="checkbox"]'),
      host.querySelector('[aria-label="Visibility scope"]'),
      host.querySelector('input[type="text"], input:not([type])'),
      host.querySelector('[aria-label="Visibility for gpt-a"]'),
      host.querySelector('[aria-label="Visibility for vendor/gpt-b"]'),
    ];
    for (const control of controls) {
      expect(control).toBeTruthy();
      expect(["INPUT", "SELECT", "BUTTON"]).toContain(control.tagName);
      expect(control.tabIndex).toBeGreaterThanOrEqual(0);
      expect(control.disabled).toBe(false);
      expect(control.getAttribute("aria-hidden")).not.toBe("true");
    }

    // The scope and model controls are real selects, so a keyboard selection produces the
    // same change event the component listens for.
    const scope = host.querySelector('[aria-label="Visibility scope"]');
    expect(scope.tagName).toBe("SELECT");
    expect([...scope.options].map((option) => option.value)).toEqual(["", "chat", "image", "tts", "stt", "embedding", "video"]);
    expect(scope.options[0].textContent).toBe("All modalities");
  });
});

/* ------------------------------------------------------------------ *
 * Provider default writes: one provider-scoped command per save.     *
 * ------------------------------------------------------------------ */

describe("provider default writes are atomic per provider", () => {
  /**
   * The dashboard writes the provider default as one provider-scoped
   * `combosOnlyProviderChange` command (#2718). The server merges it against the stored
   * list inside the settings transaction, so the control never reads the list first and
   * two controls saving two providers cannot drop each other's default. This block
   * reproduces that with the shipped component and the route's merge semantics: the
   * merge reads the stored list when the write lands, not when the request was sent.
   */
  it("keeps both provider defaults when two providers are saved concurrently", async () => {
    const second = document.createElement("div");
    document.body.appendChild(second);
    const secondRoot = createRoot(second);

    await act(async () => {
      root.render(React.createElement(ModelVisibilityControls, { provider: "openai", models: [{ id: "gpt-a" }], customModels: [] }));
      secondRoot.render(React.createElement(ModelVisibilityControls, { provider: "anthropic", models: [{ id: "claude-a" }], customModels: [] }));
      await flush();
    });

    // Both commands are in flight at the same time, exactly like two operators toggling
    // two providers at once.
    const release = api.hold("PATCH", "/api/settings");
    await act(async () => {
      host.querySelector('input[type="checkbox"]').click();
      second.querySelector('input[type="checkbox"]').click();
      await flush();
    });

    const writes = api.log.filter((entry) => entry.method === "PATCH" && entry.path === "/api/settings");
    expect(writes).toHaveLength(2);
    // Each control writes only its own provider, and neither reads the stored list first.
    const commands = writes
      .map((entry) => entry.body.combosOnlyProviderChange)
      .sort((left, right) => left.provider.localeCompare(right.provider));
    expect(commands).toEqual([
      { provider: "anthropic", enabled: true },
      { provider: "openai", enabled: true },
    ]);
    expect(api.log.some((entry) => entry.method === "GET" && entry.path === "/api/settings")).toBe(false);

    release();
    await act(async () => { await flush(); await flush(); });

    // Both clients report success ...
    expect(host.textContent).toContain("Provider default saved.");
    expect(second.textContent).toContain("Provider default saved.");

    // ... and neither provider default is lost: each command is merged against the list
    // as it stands when the write lands.
    expect([...api.state.settings.combosOnlyProviders].sort()).toEqual(["anthropic", "openai"]);

    await act(async () => { secondRoot.unmount(); });
    second.remove();
  });

  it("keeps both provider defaults when the writes are sequential (control case)", async () => {
    const second = document.createElement("div");
    document.body.appendChild(second);
    const secondRoot = createRoot(second);

    await act(async () => {
      root.render(React.createElement(ModelVisibilityControls, { provider: "openai", models: [{ id: "gpt-a" }], customModels: [] }));
      secondRoot.render(React.createElement(ModelVisibilityControls, { provider: "anthropic", models: [{ id: "claude-a" }], customModels: [] }));
      await flush();
    });

    await clickElement(host.querySelector('input[type="checkbox"]'));
    await clickElement(second.querySelector('input[type="checkbox"]'));

    expect(api.state.settings.combosOnlyProviders).toEqual(["openai", "anthropic"]);

    await act(async () => { secondRoot.unmount(); });
    second.remove();
  });
});

/* ------------------------------------------------------------------ *
 * Provider detail page integration                                    *
 * ------------------------------------------------------------------ */

describe("provider detail page integration", () => {
  it("renders the production visibility controls inside the provider detail sections", async () => {
    const ProviderDetailSections = (await import("@/app/(dashboard)/dashboard/providers/[id]/sections/ProviderDetailSections.jsx")).default;
    const sectionHost = document.createElement("div");
    document.body.appendChild(sectionHost);
    const sectionRoot = createRoot(sectionHost);

    // Only the props the provider detail sections need in order to render are supplied; this is
    // a section-level integration check, not a reproduction of the whole provider page data model.
    await act(async () => {
      sectionRoot.render(React.createElement(ProviderDetailSections, {
        providerId: "openai",
        providerStorageAlias: "openai",
        providerDisplayAlias: "OpenAI",
        providerInfo: {},
        loading: false,
        uiV5: false,
        router: { push: () => {}, replace: () => {} },
        modelFilter: "",
        modelGroup: "",
        modelOperator: "",
        modelSort: "",
        models: [],
        customModels: [],
        connections: [],
        visibleConnections: [],
        selectedConnections: [],
        selectedConnectionIds: [],
        proxyPools: [],
        disabledModelIds: [],
        enabledModelIds: [],
        selectedModels: [],
        modelAliases: [],
        suggestedModels: [],
        syncedModels: [],
        kiloFreeModels: [],
        testingModelIds: [],
      }));
      await flush();
    });

    expect(sectionHost.textContent).toContain("Model visibility");
    expect(sectionHost.querySelector('[aria-label="Visibility scope"]')).toBeTruthy();

    await act(async () => { sectionRoot.unmount(); });
    sectionHost.remove();
  });
});

/* ------------------------------------------------------------------ *
 * Chromium fixture: the shipped component with the shipped stylesheet. *
 * ------------------------------------------------------------------ */

/*
 * The browser fixture builds the real production component with the repository's own toolchain
 * (esbuild from the repo dependencies, Tailwind through the repo's @tailwindcss/postcss
 * configuration) and loads the production stylesheet chain that src/app/layout.js loads:
 * tokens.css, globals.css and the v5 production tokens. No styling is fabricated here: the CSS
 * is compiled from the shipped sources, and the layout assertions read computed styles.
 *
 * Only Node built-ins are shimmed for the browser bundle (the shipped provider registry imports
 * `os`), which mirrors what the Next.js client build does with Node core modules.
 */

const NODE_BUILTIN_SHIM = new Set([
  "os", "crypto", "fs", "path", "url", "buffer", "stream", "util", "events", "zlib", "http",
  "https", "net", "tls", "child_process", "worker_threads", "assert", "querystring",
  "string_decoder", "timers", "tty", "v8", "vm", "constants", "perf_hooks", "readline",
  "module", "process", "dns", "cluster", "dgram", "async_hooks", "fs/promises",
]);

/**
 * Browser-side stand-ins for the Node core modules the shipped provider registry imports.
 * They carry no product logic: the registry only reads the platform name for user agents.
 */
const NODE_BUILTIN_SHIM_SOURCES = {
  os: `const os = {
  platform: () => "linux",
  arch: () => "x64",
  tmpdir: () => "/tmp",
  homedir: () => "/home/cortexos",
  EOL: "\\n",
};
export const platform = os.platform;
export const arch = os.arch;
export const tmpdir = os.tmpdir;
export const homedir = os.homedir;
export const EOL = os.EOL;
export default os;
`,
  path: `export const sep = "/";
export const join = (...parts) => parts.filter(Boolean).join("/").replace(/\\/+/g, "/");
export const resolve = (...parts) => parts.filter(Boolean).join("/");
export const dirname = (value) => String(value).split("/").slice(0, -1).join("/") || "/";
export const basename = (value) => String(value).split("/").pop();
export const extname = (value) => { const base = basename(value); const index = base.lastIndexOf("."); return index > 0 ? base.slice(index) : ""; };
export const isAbsolute = (value) => String(value).startsWith("/");
export default { sep, join, resolve, dirname, basename, extname, isAbsolute };
`,
  crypto: `export const randomUUID = () => "00000000-0000-4000-8000-000000000000";
export const createHash = () => ({ update: () => {}, digest: () => "" });
export default { randomUUID, createHash };
`,
  fs: `export const readFileSync = () => "";
export const existsSync = () => false;
export const writeFileSync = () => {};
export default { readFileSync, existsSync, writeFileSync };
`,
  url: `export const fileURLToPath = (value) => String(value).replace("file://", "");
export const pathToFileURL = (value) => ({ href: "file://" + value });
export default { fileURLToPath, pathToFileURL };
`,
  buffer: `export const Buffer = { from: () => ({}), isBuffer: () => false };
export default { Buffer };
`,
  util: `export const format = (value) => String(value);
export const inspect = (value) => String(value);
export default { format, inspect };
`,
  events: `export class EventEmitter { addEventListener() {} removeEventListener() {} on() {} off() {} once() {} emit() {} }
export default { EventEmitter };
`,
};

function resolveChromiumExecutable(chromium) {
  const candidates = [];
  for (const name of ["WEBSITE_CHROMIUM_EXECUTABLE", "V5_CHROMIUM_EXECUTABLE", "PLAYWRIGHT_CHROMIUM_EXECUTABLE"]) {
    if (process.env[name]) candidates.push(process.env[name]);
  }
  try {
    candidates.push(chromium.executablePath());
  } catch {
    // No browser registered for this platform; the scan below still applies.
  }
  const cacheRoots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), ".cache", "ms-playwright"),
    "/home/cortexos/.cache/ms-playwright",
  ].filter(Boolean);
  for (const root of cacheRoots) {
    let entries = [];
    try {
      entries = fs.readdirSync(root);
    } catch {
      continue;
    }
    for (const entry of entries.filter((name) => name.startsWith("chromium-")).sort().reverse()) {
      candidates.push(path.join(root, entry, "chrome-linux64", "chrome"));
    }
  }
  return candidates.find((candidate) => {
    try {
      return fs.existsSync(candidate);
    } catch {
      return false;
    }
  }) || null;
}

const browserToolchain = await (async () => {
  try {
    const playwright = await import("playwright");
    const esbuild = await import("esbuild");
    const postcssModule = await import("postcss");
    const tailwindModule = await import("@tailwindcss/postcss");
    const postcss = postcssModule.default || postcssModule;
    const tailwind = tailwindModule.default || tailwindModule;
    const executablePath = resolveChromiumExecutable(playwright.chromium);
    if (!executablePath) return { available: false, reason: "no chromium executable available" };
    return { available: true, reason: "ok", playwright, esbuild, postcss, tailwind, executablePath };
  } catch (error) {
    return { available: false, reason: error?.message || String(error) };
  }
})();

function escapeScript(text) {
  return text.replace(/<\/script/gi, "<\\/script");
}

async function buildBrowserFixture() {
  const { esbuild, postcss, tailwind } = browserToolchain;
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-visibility-fixture-"));

  const entry = path.join(outDir, "entry.jsx");
  const component = path.join(REPO_ROOT, "src/app/(dashboard)/dashboard/providers/[id]/ModelVisibilityControls.jsx");
  fs.writeFileSync(entry, [
    'import React from "react";',
    'import { createRoot } from "react-dom/client";',
    `import ModelVisibilityControls from ${JSON.stringify(component)};`,
    'const config = window.__FIXTURE__ || { provider: "openai", models: [{ id: "gpt-a" }], customModels: [] };',
    'createRoot(document.getElementById("root")).render(React.createElement(ModelVisibilityControls, config));',
  ].join("\n"));

  const shimDir = path.join(outDir, "node-shims");
  fs.mkdirSync(shimDir, { recursive: true });
  for (const [name, source] of Object.entries(NODE_BUILTIN_SHIM_SOURCES)) {
    fs.writeFileSync(path.join(shimDir, `${name}.js`), source);
  }

  await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    format: "esm",
    platform: "browser",
    jsx: "automatic",
    outfile: path.join(outDir, "bundle.js"),
    alias: { "@": path.join(REPO_ROOT, "src") },
    loader: { ".js": "jsx", ".jsx": "jsx" },
    nodePaths: [path.join(REPO_ROOT, "node_modules"), path.join(REPO_ROOT, "tests", "node_modules")],
    define: {
      "process.env.NODE_ENV": '"production"',
      "process.env": "{}",
      "process.platform": '"linux"',
      "process.version": '"v24.22.2"',
      "process.browser": "true",
      global: "globalThis",
    },
    plugins: [{
      name: "node-builtin-shim",
      setup(build) {
        build.onResolve({ filter: /.*/ }, (args) => {
          const bare = args.path.replace(/^node:/, "");
          if (NODE_BUILTIN_SHIM.has(bare)) return { path: bare, namespace: "node-shim" };
          return null;
        });
        build.onLoad({ filter: /.*/, namespace: "node-shim" }, (args) => {
          const file = path.join(shimDir, `${args.path}.js`);
          return {
            contents: fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "export default {};\n",
            loader: "js",
          };
        });
      },
    }],
    logLevel: "silent",
  });

  // The production stylesheet chain, in the order src/app/layout.js loads it. The icon font
  // stylesheet (material-symbols) is skipped: it only styles ligature glyphs.
  const cssEntry = path.join(outDir, "app.css");
  fs.writeFileSync(cssEntry, [
    `@import "${path.join(REPO_ROOT, "src/shared/ui/tokens.css")}";`,
    `@import "${path.join(REPO_ROOT, "src/app/globals.css")}";`,
    `@import "${path.join(REPO_ROOT, "src/shared/ui/v5/production/v5-tokens.css")}";`,
  ].join("\n"));
  const css = (await postcss([tailwind({ base: REPO_ROOT })])
    .process(fs.readFileSync(cssEntry, "utf8"), { from: cssEntry })).css;

  return {
    outDir,
    css,
    js: fs.readFileSync(path.join(outDir, "bundle.js"), "utf8"),
  };
}

function fixtureHtml(fixture, config) {
  return [
    "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">",
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">",
    `<style>${fixture.css}</style></head>`,
    "<body class=\"font-sans antialiased\"><div id=\"root\"></div>",
    `<script>window.__FIXTURE__=${JSON.stringify(config)};</script>`,
    `<script type="module">${escapeScript(fixture.js)}</script>`,
    "</body></html>",
  ].join("");
}

const FIXTURE_CONFIG = {
  provider: "openai",
  models: [
    { id: "gpt-a" },
    { id: "vendor/gpt-b" },
    { id: "openai/organization/very-long-model-identifier-that-must-not-overflow-the-card" },
  ],
  customModels: [],
};

describe.skipIf(!browserToolchain.available)("chromium fixture with the shipped component and stylesheet", () => {
  let browser;
  let fixture;
  let browserApi;

  beforeAll(async () => {
    browser = await browserToolchain.playwright.chromium.launch({
      executablePath: browserToolchain.executablePath,
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    fixture = await buildBrowserFixture();
  }, 180_000);

  afterAll(async () => {
    if (browser) await browser.close();
    if (fixture?.outDir) fs.rmSync(fixture.outDir, { recursive: true, force: true });
  });

  async function openFixture(viewport, config = FIXTURE_CONFIG) {
    browserApi = createFakeApi();
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const external = [];
    await page.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.hostname !== "fixture.local") {
        external.push(url.href);
        await route.abort();
        return;
      }
      if (url.pathname.startsWith("/api/")) {
        const result = await browserApi.handle(url.pathname + url.search, {
          method: request.method(),
          body: request.postData() ? request.postDataJSON() : null,
        });
        await route.fulfill({ status: result.status, contentType: "application/json", body: JSON.stringify(result.body) });
        return;
      }
      if (request.resourceType() === "document") {
        await route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: fixtureHtml(fixture, config) });
        return;
      }
      await route.abort();
    });
    await page.goto("http://fixture.local/", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[aria-label="Visibility scope"]', { timeout: 15_000 });
    return { page, context, external };
  }

  it("lays out the shipped controls without horizontal overflow at 375 px", async () => {
    const { page, context, external } = await openFixture({ width: 375, height: 800 });

    const metrics = await page.evaluate(() => {
      const select = document.querySelector('[aria-label="Visibility scope"]');
      const card = document.querySelector("body > div > div");
      const longId = [...document.querySelectorAll("p")].find((node) => node.textContent.includes("very-long-model-identifier"));
      const row = longId?.parentElement;
      return {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        selectHeight: select.getBoundingClientRect().height,
        cardRadius: getComputedStyle(card).borderTopLeftRadius,
        cardBackground: getComputedStyle(card).backgroundColor,
        rowScrollWidth: row ? row.scrollWidth : null,
        rowClientWidth: row ? row.clientWidth : null,
      };
    });

    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
    // .min-h-11 from the shipped stylesheet.
    expect(metrics.selectHeight).toBeGreaterThanOrEqual(44);
    // .rounded-dd-lg and .bg-dd-surface from the shipped stylesheet.
    expect(Number.parseFloat(metrics.cardRadius)).toBeGreaterThan(0);
    expect(metrics.cardBackground).not.toBe("rgba(0, 0, 0, 0)");
    // The long identifier wraps instead of pushing the card wider.
    expect(metrics.rowScrollWidth).toBeLessThanOrEqual(metrics.rowClientWidth + 1);
    expect(external).toEqual([]);

    await context.close();
  }, 120_000);

  it("lays out the shipped controls without horizontal overflow at 1280 px", async () => {
    const { page, context, external } = await openFixture({ width: 1280, height: 900 });

    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      selectHeight: document.querySelector('[aria-label="Visibility scope"]').getBoundingClientRect().height,
    }));

    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
    expect(metrics.selectHeight).toBeGreaterThanOrEqual(44);
    expect(external).toEqual([]);

    await context.close();
  }, 120_000);

  it("reaches every control with the keyboard and stores the chosen mode", async () => {
    const { page, context, external } = await openFixture({ width: 1280, height: 900 });

    const order = [];
    let modelSelectFocused = false;
    for (let index = 0; index < 12 && !modelSelectFocused; index += 1) {
      await page.keyboard.press("Tab");
      const descriptor = await page.evaluate(() => {
        const active = document.activeElement;
        if (!active || active === document.body) return "body";
        const label = active.getAttribute("aria-label");
        if (label) return `aria:${label}`;
        if (active.id) return `id:${active.id}`;
        if (active.type) return `${active.tagName.toLowerCase()}[type=${active.type}]`;
        return active.tagName.toLowerCase();
      });
      order.push(descriptor);
      if (descriptor === "aria:Visibility for gpt-a") {
        modelSelectFocused = true;
        await page.keyboard.press("ArrowDown");
      }
    }

    expect(modelSelectFocused).toBe(true);
    // The tab order walks the shipped control order: provider default, scope, search, models.
    expect(order[0]).toBe("input[type=checkbox]");
    expect(order).toContain("aria:Visibility scope");
    expect(order.indexOf("aria:Visibility scope")).toBeLessThan(order.indexOf("aria:Visibility for gpt-a"));

    await page.waitForSelector('text=Saved visibility for gpt-a.');
    const patch = browserApi.log.find((entry) => entry.method === "PATCH" && entry.path === "/api/provider-models");
    expect(patch.body).toEqual({ modelIds: ["gpt-a"], visibilityMode: "visible" });
    expect(browserApi.state.records.openai["gpt-a"]).toEqual({ visibilityMode: "visible" });
    expect(external).toEqual([]);

    await context.close();
  }, 120_000);

  it("disables the controls while the save is pending and reports the saving state", async () => {
    const { page, context } = await openFixture({ width: 1280, height: 900 });
    const release = browserApi.hold("PATCH", "/api/provider-models");

    await page.selectOption('[aria-label="Visibility for gpt-a"]', "hidden");
    await page.waitForFunction(() => {
      const select = document.querySelector('[aria-label="Visibility for gpt-a"]');
      return select?.disabled === true;
    });

    const pending = await page.evaluate(() => ({
      selectDisabled: document.querySelector('[aria-label="Visibility for gpt-a"]').disabled,
      scopeDisabled: document.querySelector('[aria-label="Visibility scope"]').disabled,
      checkboxDisabled: document.querySelector('input[type="checkbox"]').disabled,
      rowText: document.querySelector('[aria-label="Visibility for gpt-a"]').closest("div.flex")?.textContent || "",
    }));
    expect(pending.selectDisabled).toBe(true);
    expect(pending.scopeDisabled).toBe(true);
    expect(pending.checkboxDisabled).toBe(true);
    expect(pending.rowText).toContain("Saving...");

    release();
    await page.waitForSelector('text=Saved visibility for gpt-a.');

    await context.close();
  }, 120_000);

  it("shows the failure in the browser when the save is rejected", async () => {
    const { page, context } = await openFixture({ width: 1280, height: 900 });
    browserApi.fail("PATCH", "/api/provider-models", { status: 500, body: { error: "Save failed" } });

    await page.selectOption('[aria-label="Visibility for gpt-a"]', "hidden");
    const alert = page.locator('[role="alert"]');
    await alert.waitFor();
    expect(await alert.textContent()).toContain("Save failed");
    expect(browserApi.state.records.openai || {}).toEqual({});

    await context.close();
  }, 120_000);

  it("writes the provider default from the browser", async () => {
    const { page, context, external } = await openFixture({ width: 1280, height: 900 });

    await page.locator('input[type="checkbox"]').click();
    await page.waitForSelector('text=Provider default saved.');

    const patch = browserApi.log.find((entry) => entry.method === "PATCH" && entry.path === "/api/settings");
    expect(patch.body).toEqual({ combosOnlyProviderChange: { provider: "openai", enabled: true } });
    expect(browserApi.state.settings.combosOnlyProviders).toEqual(["openai"]);
    expect(external).toEqual([]);

    await context.close();
  }, 120_000);
});

if (!browserToolchain.available) {
  it("records that the browser acceptance could not run in this environment", () => {
    console.warn(`browser acceptance not run: ${browserToolchain.reason}`);
    expect(browserToolchain.available).toBe(false);
  });
}
