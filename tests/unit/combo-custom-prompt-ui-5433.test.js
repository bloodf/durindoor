// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { within, fireEvent } from "@testing-library/dom";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";

vi.mock("@/shared/components/ModelSelectModal", () => ({ default: () => null }));
vi.mock("@/shared/components", () => ({ ModelSelectModal: () => null }));

import SharedForm from "../../src/shared/components/ComboFormModal.js";
import DashboardForm from "../../src/app/(dashboard)/dashboard/combos/components/ComboFormModal.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const fixture = {
  id: "fixture",
  name: "fixture",
  models: ["openai/a", "openai/b"],
  members: [{ id: "openai/a", weight: 2 }, { id: "openai/b", weight: 0 }],
  capabilities: { vision: false, contextWindow: 4096 },
  noLog: true,
  strategy: "priority",
  smartInstructions: "Route code",
  metadata: { keep: true },
  comboStrategies: { customPrompt: "Legacy combo prompt" },
};
const settings = { comboPrompts: ["First global", "Second global"] };

let host;
let root;

beforeEach(() => {
  document.documentElement.dataset.ui = "v5";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal("fetch", vi.fn(async (url) => {
    if (!String(url).startsWith("/api/")) throw new Error(`Unexpected boundary ${url}`);
    return { ok: true, status: 200, json: async () => ({ aliases: {}, staleSteps: [], prunedSteps: [] }) };
  }));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete document.documentElement.dataset.ui;
  vi.unstubAllGlobals();
});

function savedBody(kind, customPrompt, create = false) {
  const body = kind === "dashboard"
    ? {
      name: "fixture",
      models: create ? [] : ["openai/a", "openai/b"],
      members: create ? [] : [{ id: "openai/a", weight: 2 }, { id: "openai/b", weight: 0 }],
      capabilities: create ? {} : { vision: false, contextWindow: 4096 },
      ...(create ? {} : { noLog: true }),
    }
    : {
      name: "fixture",
      models: create ? [] : ["openai/a", "openai/b"],
      capabilities: create ? {} : { vision: false, contextWindow: 4096 },
    };
  if (customPrompt !== undefined) body.customPrompt = customPrompt;
  return body;
}

for (const [kind, Form] of [["shared", SharedForm], ["dashboard", DashboardForm]]) {
  describe(`${kind} combo form custom prompt`, () => {
    const render = async (combo, onSave, key = "session") => {
      await act(async () => {
        root.render(React.createElement(Form, { key, isOpen: true, combo, onSave, onClose: vi.fn(), activeProviders: [] }));
      });
      return within(document.body.querySelector("dialog"));
    };

    it("folds optional settings, validates limits and submits once with cleared limits inherited", async () => {
      let finish;
      const onSave = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
      const ui = await render(fixture, onSave);
      const prompt = ui.getByText("Prompt").closest("details");
      const ceiling = ui.getByText("Capability ceiling").closest("details");
      expect(prompt.open).toBe(false);
      expect(ceiling.open).toBe(false);
      await act(async () => ceiling.querySelector("summary").click());
      const limit = ui.getByRole("spinbutton", { name: "Context window" });
      const save = ui.getByRole("button", { name: "Save", exact: true });
      await act(async () => fireEvent.input(limit, { target: { value: "-10" } }));
      expect(ceiling.textContent).toContain("Use a positive whole number");
      expect(save.disabled).toBe(true);
      await act(async () => fireEvent.input(limit, { target: { value: "" } }));
      expect(save.disabled).toBe(false);
      await act(async () => { save.click(); save.click(); });
      expect(onSave).toHaveBeenCalledOnce();
      expect(onSave.mock.calls[0][0].capabilities).toEqual({ vision: false });
      await act(async () => finish({ ok: true }));
    });

    it.each([
      ["missing", undefined, "", undefined],
      ["stored null", null, "", undefined],
      ["trim", undefined, "  Own prompt\n  ", "Own prompt"],
      ["explicit clear", "Old prompt", " \n ", null],
      ["unchanged", "Stored", "Stored", "Stored"],
    ])("%s payload and reopen", async (_label, initial, draft, saved) => {
      const beforeSettings = structuredClone(settings);
      const combo = { ...fixture, ...(initial === undefined ? {} : { customPrompt: initial }) };
      let apiState = combo;
      const onSave = vi.fn(async (payload) => {
        apiState = { ...apiState, ...payload };
        return { ok: true };
      });
      let ui = await render(combo, onSave);
      const field = ui.getByRole("textbox", { name: "Custom prompt" });
      expect(field.value).toBe(initial ?? "");
      expect(document.getElementById(field.getAttribute("aria-describedby")).textContent)
        .toContain(typeof initial === "string" && initial.trim() ? "its own prompt" : "inherits");
      await act(async () => fireEvent.input(field, { target: { value: draft } }));
      expect(field.value).toBe(draft);
      expect(onSave).not.toHaveBeenCalled();
      await act(async () => ui.getByRole("button", { name: "Save", exact: true }).click());
      expect(onSave.mock.calls).toEqual([[savedBody(kind, saved)]]);
      expect(settings).toEqual(beforeSettings);
      expect(apiState.strategy).toBe("priority");
      expect(apiState.smartInstructions).toBe("Route code");
      expect(apiState.metadata).toEqual({ keep: true });
      expect(apiState.comboStrategies).toEqual({ customPrompt: "Legacy combo prompt" });
      ui = await render(apiState, onSave, "reopened");
      expect(ui.getByRole("textbox", { name: "Custom prompt" }).value).toBe(saved ?? "");
    });

    it.each([
      ["override", "  New prompt  ", "New prompt"],
      ["blank inherit", "", undefined],
    ])("create %s", async (_label, draft, saved) => {
      const onSave = vi.fn(async () => ({ ok: true }));
      const ui = await render(undefined, onSave);
      await act(async () => {
        fireEvent.input(ui.getByRole("textbox", { name: /Combo name/i }), { target: { value: "fixture" } });
        fireEvent.input(ui.getByRole("textbox", { name: "Custom prompt" }), { target: { value: draft } });
      });
      await act(async () => ui.getByRole("button", { name: "Create", exact: true }).click());
      expect(onSave.mock.calls).toEqual([[savedBody(kind, saved, true)]]);
    });

    it.each(["reject", "error"])("keeps the draft after %s and retries once", async (failure) => {
      let settle;
      const onSave = vi.fn()
        .mockImplementationOnce(() => new Promise((resolve, reject) => {
          settle = failure === "reject"
            ? () => reject(new Error("offline"))
            : () => resolve({ ok: false, error: "Please retry" });
        }))
        .mockResolvedValue({ ok: true });
      const ui = await render({ ...fixture, customPrompt: "Old" }, onSave);
      const field = ui.getByRole("textbox", { name: "Custom prompt" });
      await act(async () => fireEvent.input(field, { target: { value: "  Retry draft  " } }));
      const save = ui.getByRole("button", { name: "Save", exact: true });
      await act(async () => save.click());
      expect(field.disabled).toBe(true);
      expect(save.disabled).toBe(true);
      await act(async () => save.click());
      expect(onSave).toHaveBeenCalledTimes(1);
      await act(async () => settle());
      expect(ui.getByRole("alert").textContent).toMatch(/retry|Try again/i);
      expect(field.value).toBe("  Retry draft  ");
      expect(field.disabled).toBe(false);
      await act(async () => save.click());
      expect(onSave.mock.calls).toEqual([[savedBody(kind, "Retry draft")], [savedBody(kind, "Retry draft")]]);
      expect(ui.queryByRole("alert")).toBeNull();
    });
  });
}
