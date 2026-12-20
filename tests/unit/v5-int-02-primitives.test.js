// @vitest-environment happy-dom
import React, { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import Button from "../../src/shared/ui/components/Button.jsx";
import Tooltip from "../../src/shared/ui/components/Tooltip.jsx";
import Pagination from "../../src/shared/ui/components/Pagination.jsx";
import { V5NativeSelect } from "../../src/shared/ui/v5/NativeSelect.jsx";

vi.mock("motion/react", async (importOriginal) => ({ ...await importOriginal(), useReducedMotion: () => true }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root, host;
async function render(element) {
  host = document.createElement("div"); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(element));
}
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove(); root = null;
});
it("preserves form button semantics and loading", async () => {
  const ref = createRef(); const submit = vi.fn((event) => event.preventDefault());
  await render(React.createElement("form", { onSubmit: submit }, React.createElement(Button, { type: "submit", ref }, "Save")));
  const button = host.querySelector("button");
  expect(ref.current).toBe(button); expect(button.type).toBe("submit");
  await act(async () => button.click()); expect(submit).toHaveBeenCalledOnce();
  await act(async () => root.render(React.createElement(Button, { loading: true }, "Saving")));
  expect(host.querySelector("button").disabled).toBe(true);
  expect(host.querySelector("button").getAttribute("aria-busy")).toBe("true");
});
it("keeps native select form value and required validation", async () => {
  await render(React.createElement("form", null, React.createElement(V5NativeSelect, { name: "choice", required: true, defaultValue: "" }, React.createElement("option", { value: "" }, "Choose"), React.createElement("option", { value: "a" }, "A"))));
  const form = host.querySelector("form");
  expect(form.checkValidity()).toBe(false); expect(new FormData(form).get("choice")).toBe("");
  const trigger = host.querySelector('[role="combobox"]');
  await act(async () => trigger.click());
  const option = [...document.querySelectorAll('[role="option"]')].find((el) => el.textContent === "A");
  await act(async () => option.click());
  expect(new FormData(form).get("choice")).toBe("a"); expect(form.checkValidity()).toBe(true);
});
it("keeps pagination named, navigable, and exposes unlisted rowsPerPage options", async () => {
  const onPage = vi.fn();
  await render(React.createElement(Pagination, { page: 1, pageCount: 2, total: 0, onPage, rowsPerPage: 15 }));
  expect(host.querySelector('[aria-label="Previous page"]').disabled).toBe(true);
  expect(host.textContent).toContain("0 results");
  expect(host.querySelector('select[aria-label="Rows per page"] option[value="15"]')).toBeTruthy();
  await act(async () => host.querySelector('[aria-label="Next page"]').click());
  expect(onPage).toHaveBeenCalledWith(2);
});
it("opens help for an icon and dismisses with Escape", async () => {
  await render(React.createElement(Tooltip, { content: "Help text" }, React.createElement("button", { "aria-label": "Help" }, React.createElement("span", { className: "material-symbols-outlined" }, "help"), "Label")));
  const button = host.querySelector("button"), icon = button.querySelector("span"), tooltip = host.querySelector('[role="tooltip"]');
  await act(async () => button.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
  expect(tooltip.className).toContain("invisible");
  await act(async () => icon.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
  expect(tooltip.className).toContain("opacity-100");
  await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(tooltip.className).toContain("invisible");
});

it("renders loading icon without animation when motion is reduced", async () => {
  await render(React.createElement(Button, { loading: true }, "Loading"));
  expect(host.querySelector('[data-icon-name="progress_activity"]').className).not.toContain("animate-spin");
});

it("keeps draft values in collapsed sections and reopens them on a failed validation", async () => {
  const { default: Disclosure } = await import("../../src/shared/ui/components/Disclosure.jsx");
  await render(React.createElement(Disclosure, { title: "Options", summary: "2 rules" },
    React.createElement("input", { defaultValue: "initial", required: true })));
  const details = host.querySelector("details");
  expect(details.open).toBe(false);
  expect(details.querySelector("summary").textContent).toContain("2 rules");
  const field = details.querySelector("input");
  details.open = true;
  field.value = "edited";
  details.open = false;
  expect(details.querySelector("input").value).toBe("edited");
  field.value = "";
  await act(async () => field.dispatchEvent(new Event("invalid", { cancelable: true })));
  expect(details.open).toBe(true);
});

it("keeps reachable tabs when the selected tab becomes disabled", async () => {
  const { default: Tabs } = await import("../../src/shared/ui/components/Tabs.jsx");
  const onChange = vi.fn();
  await render(React.createElement(Tabs, {
    tabs: [{ value: "active", label: "Active", disabled: true }, { value: "all", label: "All" }],
    value: "active", onChange,
  }));
  expect([...host.querySelectorAll('[role="tab"]')].map((tab) => tab.tabIndex)).toEqual([-1, 0]);
  expect(onChange).not.toHaveBeenCalled();
});
