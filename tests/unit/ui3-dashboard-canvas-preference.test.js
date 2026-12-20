// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/shared/ui/v5/motion/MotionIcon.jsx", () => ({ default: () => null }));
vi.mock("@/shared/ui/components/Modal.jsx", () => ({
  default: ({ open, title, children, footer }) => open
    ? React.createElement("div", { role: "dialog", "aria-label": title }, children, footer)
    : null,
}));
vi.mock("@/shared/ui/components/Select.jsx", () => ({
  default: ({ value, options = [], onChange, ...rest }) => React.createElement(
    "select",
    { "aria-label": rest["aria-label"], value, onChange: (event) => onChange(options.find((option) => String(option.value) === event.target.value)?.value) },
    options.map((option) => React.createElement("option", { key: option.value, value: option.value }, option.label)),
  ),
}));
import DashboardCanvas from "../../src/shared/ui/v5/dashboards/DashboardCanvas.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const STORAGE_KEY = "durindoor:test-dashboard-layout:v1";
const catalog = [{ id: "first", title: "First source", span: 8, visible: true }, { id: "second", title: "Second source", span: 4, visible: true }];
const sections = { first: React.createElement("p", null, "First payload"), second: React.createElement("p", null, "Second payload") };
const order = (scope) => [...scope.querySelectorAll("[data-widget-id]")].map((node) => node.getAttribute("data-widget-id"));
let root;
let host;

beforeEach(() => {
  window.localStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
});

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host.remove();
  root = null;
  window.localStorage.clear();
});

async function click(label) {
  const button = [...host.querySelectorAll("button")].find((item) => item.getAttribute("aria-label") === label || item.textContent.trim().endsWith(label));
  expect(button, label).toBeTruthy();
  await act(async () => button.click());
}

describe("dashboard canvas browser preference", () => {
  it("adopts a stored layout after hydration instead of reading storage during the first render", async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id: "second", title: "Stored second" }]));
    const element = React.createElement(DashboardCanvas, { catalog, sections, persistLayout: true, storageKey: STORAGE_KEY });
    host.innerHTML = renderToString(element);
    expect(order(host)).toEqual(["first", "second"]);
    const onRecoverableError = vi.fn();
    await act(async () => { root = hydrateRoot(host, element, { onRecoverableError }); });
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(order(host)).toEqual(["second", "first"]);
    expect(host.textContent).toContain("Stored second");
  });

  it("keeps a draft when another tab rewrites the stored layout", async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id: "second" }]));
    root = createRoot(host);
    await act(async () => { root.render(React.createElement(DashboardCanvas, { catalog, sections, persistLayout: true, storageKey: STORAGE_KEY })); });
    expect(order(host)).toEqual(["second", "first"]);
    await click("Customize dashboard");
    await click("Move First source earlier");
    const draft = order(host);
    await act(async () => {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id: "first" }]));
      window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY }));
    });
    expect(order(host)).toEqual(draft);
  });

  it("writes the saved layout through the browser preference", async () => {
    root = createRoot(host);
    await act(async () => { root.render(React.createElement(DashboardCanvas, { catalog, sections, persistLayout: true, storageKey: STORAGE_KEY })); });
    await click("Customize dashboard");
    await click("Hide First source");
    await click("Save layout");
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY)).map((widget) => [widget.id, widget.visible])).toEqual([["first", false], ["second", true]]);
    expect(host.textContent).toContain("Dashboard layout saved for this review.");
  });

  it("ignores a stored layout when layout persistence is off", async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id: "second" }]));
    root = createRoot(host);
    await act(async () => { root.render(React.createElement(DashboardCanvas, { catalog, sections, storageKey: STORAGE_KEY })); });
    expect(order(host)).toEqual(["first", "second"]);
  });
});
