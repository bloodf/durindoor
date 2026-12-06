// @vitest-environment happy-dom
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { getByRole } from "@testing-library/dom";
import LegacyDrawer from "@/shared/components/Drawer.js";
import DsDrawer from "@/shared/ui/components/Drawer.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const LEGACY_PATH = join(REPO_ROOT, "src/shared/components/Drawer.js");
const DS_PATH = join(REPO_ROOT, "src/shared/ui/components/Drawer.jsx");

const mounted = [];

async function render(element) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const instance = createRoot(container);
  mounted.push([instance, container]);
  await act(async () => instance.render(element));
  return container;
}

async function unmountAll() {
  while (mounted.length) {
    const [instance, container] = mounted.pop();
    await act(async () => instance.unmount());
    container.remove();
  }
  document.body.innerHTML = "";
}

afterEach(async () => {
  await unmountAll();
});

function normalizeIds(html) {
  return html
    .replace(/aria-labelledby="[^"]*"/g, 'aria-labelledby="generated"')
    .replace(/aria-describedby="[^"]*"/g, 'aria-describedby="generated"')
    .replace(/id="[^"]*"/g, 'id="generated"');
}

function surfaceWidth() {
  return document.querySelector("dialog section").style.width;
}

function collectDrawerSources(dir) {
  const found = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      found.push(...collectDrawerSources(full));
      continue;
    }
    if (/^Drawer\.(js|jsx)$/.test(entry)) found.push(relative(REPO_ROOT, full));
  }
  return found.sort();
}

it("resolves both import paths to one component", () => {
  expect(LegacyDrawer).toBe(DsDrawer);
});

it("keeps a single implementation in the source tree", () => {
  const legacySource = readFileSync(LEGACY_PATH, "utf8");
  const dsSource = readFileSync(DS_PATH, "utf8");

  // The legacy module is a re-export and holds no implementation of its own.
  expect(legacySource).toMatch(/export\s*\{\s*default\s*\}\s*from\s*["']@\/shared\/ui\/components\/Drawer\.jsx["']/);
  expect(legacySource).not.toMatch(/function\s+Drawer/);
  expect(legacySource).not.toMatch(/<Modal|createPortal|WIDTH_PX/);

  // The Durin DS module is the one implementation.
  expect(dsSource).toMatch(/export default function Drawer/);
  expect(dsSource).toMatch(/<Modal/);

  // No third drawer implementation hides anywhere under src/.
  expect(collectDrawerSources(join(REPO_ROOT, "src"))).toEqual([
    "src/shared/components/Drawer.js",
    "src/shared/ui/components/Drawer.jsx",
  ]);
});

it("applies every legacy prop through the legacy path", async () => {
  const close = vi.fn();
  await render(React.createElement(
    LegacyDrawer,
    { isOpen: true, onClose: close, title: "Request details", width: "lg", className: "legacy-drawer" },
    "Body",
  ));

  const dialog = getByRole(document.body, "dialog", { name: "Request details" });
  expect(dialog.textContent).toContain("Body");
  expect(dialog.className).toContain("legacy-drawer");
  expect(surfaceWidth()).toBe("600px");

  const button = getByRole(dialog, "button", { name: /close/i });
  expect(button.type).toBe("button");
  await act(async () => button.click());
  expect(close).toHaveBeenCalledOnce();
});

it("keeps the legacy width tokens and the legacy default width", async () => {
  const cases = [
    [{}, "500px"],
    [{ width: "sm" }, "400px"],
    [{ width: "md" }, "500px"],
    [{ width: "lg" }, "600px"],
    [{ width: "xl" }, "800px"],
    [{ width: "full" }, "100%"],
  ];

  for (const [props, expected] of cases) {
    await render(React.createElement(
      LegacyDrawer,
      { isOpen: true, onClose: () => {}, title: "Legacy width", ...props },
      "Body",
    ));
    expect(surfaceWidth()).toBe(expected);
    await unmountAll();
  }
});

it("keeps the legacy closed state", async () => {
  await render(React.createElement(LegacyDrawer, { isOpen: false, onClose: () => {}, title: "Closed" }, "Body"));
  expect(document.querySelector("dialog")).toBeNull();
});

it("keeps the V5 width default and numeric widths untouched", async () => {
  await render(React.createElement(DsDrawer, { open: true, onClose: () => {}, title: "V5 width" }, "Body"));
  expect(surfaceWidth()).toBe("420px");
  await unmountAll();

  await render(React.createElement(DsDrawer, { open: true, onClose: () => {}, title: "V5 width", width: 560 }, "Body"));
  expect(surfaceWidth()).toBe("560px");
});

it("renders the same markup through both paths", async () => {
  await render(React.createElement(
    LegacyDrawer,
    { isOpen: true, onClose: () => {}, title: "Details", width: "sm" },
    "Body",
  ));
  const legacyHtml = normalizeIds(document.querySelector("dialog").outerHTML);
  await unmountAll();

  await render(React.createElement(
    DsDrawer,
    { open: true, onClose: () => {}, title: "Details", width: "sm" },
    "Body",
  ));
  const dsHtml = normalizeIds(document.querySelector("dialog").outerHTML);

  expect(dsHtml).toBe(legacyHtml);
});
