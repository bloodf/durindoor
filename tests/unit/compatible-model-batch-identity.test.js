// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { ReadableStream } from "node:stream/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CompatibleModelsSection from "../../src/app/(dashboard)/dashboard/providers/[id]/CompatibleModelsSection.js";
import ModelRow from "../../src/app/(dashboard)/dashboard/providers/[id]/ModelRow.js";

let host, root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const click = async (element) => {
  expect(element).toBeTruthy();
  await act(async () => { element.click(); });
};
const statusFor = (id) => host.querySelector(`input[aria-label="Select ${id}"]`)
  .closest("label").parentElement.querySelector('[role="status"]').textContent;

// Synthetic SSE exercises production UI attribution, not live provider inference.
describe("compatible model batch identity", () => {
  it("keeps a failed add editable and only selects matching model IDs", async () => {
    const onAdd = vi.fn().mockRejectedValueOnce(new Error("failed"));
    await act(async () => root.render(React.createElement(CompatibleModelsSection, {
      providerStorageAlias: "local", providerDisplayAlias: "local", modelAliases: {},
      customModels: ["first", "second"].map((id) => ({ id, providerAlias: "local" })),
      connections: [], copied: "", onCopy: vi.fn(), onDeleteAlias: vi.fn(), onAddCustomModel: onAdd,
      onDeleteCustomModel: vi.fn(), onRefresh: vi.fn(),
    })));
    const type = async (input, text) => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const field = host.querySelector("#new-compatible-model-input");
    await type(field, "third");
    await click([...host.querySelectorAll("button")].find((button) => button.textContent.endsWith("Add")));
    expect(host.querySelector('[role="alert"]').textContent).toContain("Could not add");
    expect(field.value).toBe("third");

    const filter = host.querySelector('[aria-label="Filter models"]');
    await type(filter, "local/second");
    await click(host.querySelector('[aria-label="Select visible models"]'));
    expect(host.querySelector('[aria-label="Select first"]')).toBeNull();
    await type(filter, "");
    expect(host.querySelector('[aria-label="Select first"]').checked).toBe(false);
    expect(host.querySelector('[aria-label="Select second"]').checked).toBe(true);
  });

  it.each([
    ["test", [{ model: "test/org/model", ok: true }], "Inference passed in this session"],
    ["team/provider", [{ model: "team/provider/org/model", ok: true }], "Inference passed in this session"],
    ["test", [
      { model: "other/org/model", ok: true },
      { model: "test/model", ok: true },
      { model: "org/model", ok: true },
    ], "Inference not tested"],
    ["test", [{ model: "test/org/model", ok: true, skipped: true }], "Inference skipped in this session"],
  ])("attributes only selected outbound IDs for %s (%j)", async (providerAlias, events, expectedStatus) => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      body: new ReadableStream({
        start(controller) {
          const data = [...events, { done: true }]
            .map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
          controller.enqueue(new TextEncoder().encode(data));
          controller.close();
        },
      }),
    })));
    await act(async () => {
      root.render(React.createElement(CompatibleModelsSection, {
        providerStorageAlias: providerAlias, providerDisplayAlias: providerAlias,
        modelAliases: {}, customModels: ["org/model", "model"].map((id) => ({ id, providerAlias })),
        connections: [{ id: "connection", isActive: true }], copied: "",
        onCopy: () => {}, onDeleteAlias: () => {}, onAddCustomModel: () => {},
        onDeleteCustomModel: () => {}, onRefresh: () => {},
      }));
    });
    expect(statusFor("org/model")).toBe("Inference not tested");
    expect(statusFor("model")).toBe("Inference not tested");
    expect(fetch).not.toHaveBeenCalled();
    await click(host.querySelector('input[aria-label="Select org/model"]'));
    await click([...host.querySelectorAll("button")]
      .find((button) => button.textContent.includes("Test Selected (1)")));

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe("/api/models/test/batch");
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toEqual({
      models: [{ model: `${providerAlias}/org/model`, kind: "llm" }], connectionId: "connection",
    });
    expect(statusFor("org/model")).toBe(expectedStatus);
    expect(statusFor("model")).toBe("Inference not tested");
  });
});

describe("compatible model row controls", () => {
  const mountRows = async (props) => act(async () => root.render(React.createElement(CompatibleModelsSection, {
    providerStorageAlias: "local", providerDisplayAlias: "local", modelAliases: {}, customModels: [],
    connections: [{ id: "c1" }], copied: "", onCopy: vi.fn(), onDeleteAlias: vi.fn(), onAddCustomModel: vi.fn(),
    onDeleteCustomModel: vi.fn(), onRefresh: vi.fn(), ...props,
  })));

  it("offers the capability editor on alias rows and shows declared capabilities", async () => {
    const onEdit = vi.fn();
    await mountRows({
      customModels: [{ id: "seeing", providerAlias: "local", capabilities: { vision: true } }],
      modelAliases: { old: "local/legacy" },
      onEditCustomModel: onEdit,
    });
    expect(host.querySelectorAll('[role="img"][aria-label^="Vision"]')).toHaveLength(1);
    await click(host.querySelector('[aria-label="Edit legacy capabilities"]'));
    expect(onEdit).toHaveBeenCalledWith("legacy");
  });

  it("shows why a single model test failed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: false, error: "model not found upstream" }) })));
    await mountRows({ customModels: [{ id: "gone", providerAlias: "local" }] });
    await click(host.querySelector('[aria-label="Test gone"]'));
    expect([...host.querySelectorAll('[role="status"]')].map((node) => node.textContent)).toContain("model not found upstream");
  });

  const statusTexts = () => [...host.querySelectorAll('[role="status"]')].map((node) => node.textContent);

  it.each([
    ["an object with a message", { ok: false, error: { message: "quota exhausted", code: 429 } }, "quota exhausted"],
    ["an object without a message", { ok: false, error: { code: 500 } }, null],
    ["a number", { ok: false, error: 502 }, null],
    ["a null body", null, null],
  ])("renders a single test failure sent as %s without crashing", async (_name, body, shown) => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => body })));
    await mountRows({ customModels: [{ id: "gone", providerAlias: "local" }] });
    await click(host.querySelector('[aria-label="Test gone"]'));
    expect(statusFor("gone")).toBe("Inference failed in this session");
    expect(host.querySelector("p.text-dd-danger")?.textContent ?? null).toBe(shown);
  });

  it("reads the message from a rejected single test request", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ error: { message: "ping crashed" } }) })));
    await mountRows({ customModels: [{ id: "gone", providerAlias: "local" }] });
    await click(host.querySelector('[aria-label="Test gone"]'));
    expect(statusTexts()).toContain("ping crashed");
  });

  it("reads object errors from batch test events", async () => {
    const data = [{ model: "local/gone", ok: false, error: { message: "batch quota" } }, { done: true }]
      .map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      body: new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(data)); controller.close(); } }),
    })));
    await mountRows({ customModels: [{ id: "gone", providerAlias: "local" }] });
    await click(host.querySelector('input[aria-label="Select gone"]'));
    await click([...host.querySelectorAll("button")].find((button) => button.textContent.includes("Test Selected (1)")));
    expect(statusTexts()).toContain("batch quota");
  });

  it("keeps long-ID rows wrapping with padded selection targets and an unbroken action group", async () => {
    const id = "accounts/fireworks/models/deepseek-v4-pro";
    const select = () => host.querySelector('input[type="checkbox"][aria-label^="Select local/"], input[aria-label="Select ' + id + '"]');

    await act(async () => root.render(React.createElement(ModelRow, {
      model: { id }, fullModel: `local/${id}`, onSelect: vi.fn(), selected: false, onCopy: vi.fn(), onTest: vi.fn(), onEdit: vi.fn(),
    })));
    expect(select().closest("label").classList.contains("size-dd-control-sm")).toBe(true);
    expect(host.querySelector("code").classList.contains("break-all")).toBe(true);
    expect(host.querySelector('[aria-label="Copy model id"]').parentElement.classList.contains("shrink-0")).toBe(true);

    await mountRows({ customModels: [{ id, providerAlias: "local" }] });
    expect(select().closest("label").classList.contains("size-dd-control-sm")).toBe(true);
  });
});
