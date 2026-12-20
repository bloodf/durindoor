// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import CustomModelModal from "@/app/(dashboard)/dashboard/providers/[id]/AddCustomModelModal.js";

vi.mock("@/shared/ui/components/Select.jsx", () => ({
  default: ({ options, value, onChange, "aria-label": label }) => React.createElement(
    "select", { value, "aria-label": label, onChange: (event) => onChange(event.target.value) },
    options.map((item) => React.createElement("option", { value: item.value, key: item.value }, item.label))
  )
}));

let root;
let host;

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

function renderModel(props) {
  return act(async () => root.render(React.createElement(CustomModelModal, {
    isOpen: true, providerAlias: "fixture", onClose: vi.fn(), onSave: vi.fn(), ...props
  })));
}

function enterId(id) {
  const input = document.querySelector("#custom-model-id");
  return act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, id);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

const findButton = (label) => [...document.querySelectorAll("button")].find((button) => button.textContent.trim().endsWith(label));

describe("custom model type", () => {
  it("keeps touched overrides across refresh and reseeds on target change or reopen", async () => {
    const save = vi.fn();
    const edit = (id, isOpen = true) => renderModel({
      isOpen, initialModel: { id, capabilities: { vision: false } }, onSave: save
    });
    await edit("one");
    await act(async () => findButton("Vision").click());
    await edit("one");
    expect(findButton("Vision").getAttribute("aria-pressed")).toBe("true");
    await act(async () => findButton("Save").click());
    const { capabilities } = save.mock.calls[0][0];
    expect(capabilities.vision).toBe(true);
    expect(capabilities).not.toHaveProperty("tools");
    expect(capabilities).not.toHaveProperty("thinkingCanDisable");
    await edit("two");
    expect(document.querySelector("#custom-model-id").value).toBe("two");
    expect(findButton("Vision").getAttribute("aria-pressed")).toBe("false");
    await act(async () => findButton("Vision").click());
    await edit("two", false);
    await edit("two");
    expect(findButton("Vision").getAttribute("aria-pressed")).toBe("false");
  });

  it("ignores probes after an ID change and after reopening the same ID", async () => {
    const pending = [];
    vi.stubGlobal("fetch", vi.fn(() => new Promise((resolve) => pending.push(resolve))));
    await renderModel();
    await enterId("old");
    await act(async () => findButton("Test").click());
    expect(document.querySelector("#custom-model-id").disabled).toBe(false);
    await enterId("new");
    await act(async () => findButton("Test").click());
    await act(async () => pending[0](Response.json({ ok: true })));
    expect(findButton("Add Model").disabled).toBe(true);
    await renderModel({ isOpen: false });
    await renderModel();
    await enterId("new");
    await act(async () => pending[1](Response.json({ ok: false, error: "stale probe" })));
    expect(document.body.textContent).not.toContain("stale probe");
    expect(findButton("Add Model").disabled).toBe(false);
  });

  it("serializes saves and discards a previous target's validation error", async () => {
    let rejectSave;
    const onSave = vi.fn(() => new Promise((_, reject) => { rejectSave = reject; }));
    await renderModel({ onSave });
    await enterId("one");
    const add = findButton("Add Model");
    await act(async () => { add.click(); add.click(); });
    expect(onSave).toHaveBeenCalledOnce();
    await renderModel({ onSave, initialModel: { id: "two" } });
    await act(async () => rejectSave(new Error("stale validation")));
    expect(document.body.textContent).not.toContain("stale validation");
    expect(findButton("Save").disabled).toBe(false);
  });

  it("uses the same selected modality for probing and saving", async () => {
    const probe = vi.fn().mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", probe);
    const save = vi.fn();
    await renderModel({ onSave: save });
    await enterId("speech-model");
    const modality = document.querySelector('select[aria-label="Model type"]');
    expect(modality.value).toBe("llm");
    await act(async () => {
      modality.value = "stt";
      modality.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => findButton("Test").click());
    expect(probe).toHaveBeenCalledWith("/api/models/test", expect.objectContaining({
      body: JSON.stringify({ model: "fixture/speech-model", kind: "stt" })
    }));
    await act(async () => findButton("Add Model").click());
    expect(save).toHaveBeenCalledWith({ id: "speech-model", type: "stt", capabilities: undefined });
  });
});

describe("capability controls on edit", () => {
  it("shows the toggles for a row with no stored override, but keeps them collapsed when adding", async () => {
    await renderModel();
    expect(findButton("Vision")).toBeUndefined();
    await renderModel({ initialModel: { id: "catalog-row", capabilities: {} } });
    expect(findButton("Vision").getAttribute("aria-pressed")).toBe("false");
  });
});
