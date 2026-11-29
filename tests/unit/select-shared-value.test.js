// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import SelectValue from "../../src/shared/components/SelectValue.jsx";
import LegacySelect from "../../src/shared/components/Select.js";
import UiSelect from "../../src/shared/ui/components/Select.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const e = React.createElement;

async function render(element) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  return { container, root };
}

async function dispose(root, container) {
  await act(async () => root.unmount());
  container.remove();
}

async function fireKey(target, key) {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

// The trigger renders the shared value first and the chevron second.
function valueMarkup(container) {
  return container.querySelector('[role="combobox"]').firstElementChild.outerHTML;
}

const ICON_SPAN = '<span aria-hidden="true" class="material-symbols-outlined text-[18px] leading-none text-dd-muted">star</span>';
const SELECTED_NO_ICON = '<span class="flex min-w-0 items-center gap-2"><span class="truncate">OpenAI</span></span>';
const PLACEHOLDER = '<span class="truncate text-dd-subtle">Choose</span>';

// The legacy lane keeps its `selected.icon && ...` rendering, so a falsy `0`
// icon stays a literal `0` there. The DS lane used a conditional and renders
// nothing for every falsy icon.
const ADAPTERS = [
  { name: "legacy", Component: LegacySelect, zeroIcon: '<span class="flex min-w-0 items-center gap-2">0<span class="truncate">OpenAI</span></span>', payload: (value) => ({ target: { value } }) },
  { name: "UI", Component: UiSelect, zeroIcon: SELECTED_NO_ICON, payload: (value) => value },
];

it("renders selected icon and label, then the empty placeholder without extra DOM", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(SelectValue, { selected: { label: "OpenAI", icon: "star" }, placeholder: "Choose" })));
  expect(container.innerHTML).toBe('<span class="flex min-w-0 items-center gap-2"><span aria-hidden="true" class="material-symbols-outlined text-[18px] leading-none text-dd-muted">star</span><span class="truncate">OpenAI</span></span>');
  await act(async () => root.render(React.createElement(SelectValue, { selected: null, placeholder: "Choose" })));
  expect(container.innerHTML).toBe('<span class="truncate text-dd-subtle">Choose</span>');
  await act(async () => root.unmount());
});

describe("shared Select value renderer", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  for (const adapter of ADAPTERS) {
    describe(`${adapter.name} adapter`, () => {
      it("renders the selected icon with its exact classes and aria, and the placeholder when nothing is selected", async () => {
        const options = [{ value: "openai", label: "OpenAI", icon: "star" }];
        const { container, root } = await render(
          e(adapter.Component, { options, value: "openai", placeholder: "Choose" })
        );
        expect(valueMarkup(container)).toBe(
          `<span class="flex min-w-0 items-center gap-2">${ICON_SPAN}<span class="truncate">OpenAI</span></span>`
        );
        await act(async () => root.render(
          e(adapter.Component, { options, value: null, placeholder: "Choose" })
        ));
        expect(valueMarkup(container)).toBe(PLACEHOLDER);
        await dispose(root, container);
      });

      it("renders a selected option that carries no icon", async () => {
        const { container, root } = await render(
          e(adapter.Component, { options: [{ value: "openai", label: "OpenAI" }], value: "openai", placeholder: "Choose" })
        );
        expect(valueMarkup(container)).toBe(SELECTED_NO_ICON);
        await dispose(root, container);
      });

      it("renders a zero icon in the lane that kept it", async () => {
        const { container, root } = await render(
          e(adapter.Component, { options: [{ value: "openai", label: "OpenAI", icon: 0 }], value: "openai", placeholder: "Choose" })
        );
        expect(valueMarkup(container)).toBe(adapter.zeroIcon);
        await dispose(root, container);
      });

      it("renders an empty or false icon as no icon", async () => {
        for (const icon of ["", false]) {
          const { container, root } = await render(
            e(adapter.Component, { options: [{ value: "openai", label: "OpenAI", icon }], value: "openai", placeholder: "Choose" })
          );
          expect(valueMarkup(container)).toBe(SELECTED_NO_ICON);
          await dispose(root, container);
        }
      });

      it("keeps its own change payload when an option is selected", async () => {
        const onChange = vi.fn();
        const { container, root } = await render(
          e(adapter.Component, {
            options: [{ value: "anthropic", label: "Anthropic" }, { value: "openai", label: "OpenAI" }],
            value: "anthropic",
            onChange,
            placeholder: "Choose",
            "aria-label": "Provider",
          })
        );
        const trigger = container.querySelector('[role="combobox"]');
        await fireKey(trigger, "ArrowDown");
        await fireKey(trigger, "ArrowDown");
        await fireKey(trigger, "Enter");
        expect(onChange).toHaveBeenCalledTimes(1);
        // The legacy lane emits the native-select-like event payload; the DS
        // lane emits the selected value itself.
        expect(onChange.mock.calls[0][0]).toEqual(adapter.payload("openai"));
        await dispose(root, container);
      });
    });
  }
});
