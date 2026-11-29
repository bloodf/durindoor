// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SegmentedControl from "../../src/shared/ui/components/SegmentedControl.jsx";

let host, root;
const options = [
  { value: "environment", label: "Environment default", disabled: true },
  { value: "5m", label: "5 minutes" },
  { value: "1h", label: "1 hour" },
];
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
async function render(props) {
  await act(async () => root.render(React.createElement(SegmentedControl, { options, ...props })));
  return [...host.querySelectorAll('[role="radio"]')];
}

it("makes the first enabled option tabbable without changing a disabled selection", async () => {
  const onChange = vi.fn();
  const buttons = await render({ value: "environment", onChange });
  expect(buttons.map((button) => [button.getAttribute("aria-checked"), button.tabIndex, button.disabled])).toEqual([
    ["true", -1, true], ["false", 0, false], ["false", -1, false],
  ]);
  buttons[1].focus();
  expect(document.activeElement).toBe(buttons[1]);
  expect(onChange).not.toHaveBeenCalled();
});

it.each([
  { disabled: true },
  { options: options.map((option) => ({ ...option, disabled: true })) },
])("keeps a fully disabled control out of the tab order: %j", async (props) => {
  const onChange = vi.fn();
  const buttons = await render({ value: "environment", onChange, ...props });
  expect(buttons.map((button) => [button.tabIndex, button.disabled])).toEqual([[-1, true], [-1, true], [-1, true]]);
  await act(async () => buttons[1].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
  expect(onChange).not.toHaveBeenCalled();
});

it("preserves enabled selection, disabled skipping and Home/End navigation", async () => {
  const onChange = vi.fn();
  const buttons = await render({ value: "1h", onChange });
  expect(buttons.map((button) => button.tabIndex)).toEqual([-1, -1, 0]);
  for (const [key, expected] of [["ArrowRight", "5m"], ["ArrowLeft", "5m"], ["Home", "5m"], ["End", "1h"]]) {
    await act(async () => buttons[2].dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
    expect(onChange).toHaveBeenLastCalledWith(expected);
    expect(document.activeElement.textContent).toBe(expected === "5m" ? "5 minutes" : "1 hour");
  }
});
