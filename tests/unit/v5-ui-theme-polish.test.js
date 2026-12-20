// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import Button from "../../src/shared/ui/components/Button.jsx";
import IconButton from "../../src/shared/ui/components/IconButton.jsx";
import { yieldToCaller } from "../../src/shared/ui/components/yieldToCaller.js";
import ModelRow from "../../src/app/(dashboard)/dashboard/providers/[id]/ModelRow.js";
import OpenRouterRoutingCard from "../../src/app/(dashboard)/dashboard/providers/[id]/OpenRouterRoutingCard.js";

const classesOf = (element) => {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(element);
  return host.querySelector("button").className.split(/\s+/);
};

describe("caller colours replace the primitive's variant colours", () => {
  // Tailwind orders `text-dd-muted` and `text-dd-text` after the status and accent
  // colours, so leaving both classes on the element renders the variant colour.
  it("keeps a red delete icon red, at rest and on hover", () => {
    const classes = classesOf(React.createElement(IconButton, { icon: "delete", label: "Delete", className: "text-dd-danger hover:bg-dd-danger/10" }));
    expect(classes).toEqual(expect.arrayContaining(["text-dd-danger", "hover:bg-dd-danger/10"]));
    for (const lost of ["text-dd-muted", "hover:text-dd-text", "hover:bg-dd-surface-2"]) expect(classes).not.toContain(lost);
  });

  it("shows a pressed accent icon and a danger hover", () => {
    expect(classesOf(React.createElement(IconButton, { icon: "bolt", label: "Auto", className: "text-dd-accent" }))).not.toContain("text-dd-muted");
    const hover = classesOf(React.createElement(IconButton, { icon: "close", label: "Remove", className: "hover:text-dd-danger" }));
    expect(hover).toEqual(expect.arrayContaining(["text-dd-muted", "hover:bg-dd-surface-2", "hover:text-dd-danger"]));
    expect(hover).not.toContain("hover:text-dd-text");
  });

  it("tints a secondary Button and keeps its border width", () => {
    const classes = classesOf(React.createElement(Button, { className: "border border-dd-danger/30 bg-dd-danger/10 text-dd-danger" }, "Stop"));
    expect(classes).toEqual(expect.arrayContaining(["border", "border-dd-danger/30", "bg-dd-danger/10", "text-dd-danger", "hover:bg-dd-surface-3"]));
    for (const lost of ["border-dd-border", "bg-dd-surface-2", "text-dd-text"]) expect(classes).not.toContain(lost);
  });

  it("leaves the variant untouched when the caller only sizes the control", () => {
    const variant = "text-dd-muted hover:bg-dd-surface-2 hover:text-dd-text";
    expect(yieldToCaller(variant, "")).toBe(variant);
    expect(yieldToCaller(variant, "shrink-0 text-xs text-[13px] !text-dd-danger")).toBe(variant);
  });
});

describe("design token references", () => {
  const root = path.resolve(import.meta.dirname, "../../src");
  const walk = (directory) => fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(file) : [file];
  });

  it("only reads --dd-* variables that some stylesheet defines", () => {
    const files = walk(root).filter((file) => /\.(css|jsx?)$/.test(file));
    const sources = new Map(files.map((file) => [file, fs.readFileSync(file, "utf8")]));
    const defined = new Set([...sources].filter(([file]) => file.endsWith(".css"))
      .flatMap(([, text]) => [...text.matchAll(/(--dd-[\w-]+)\s*:/g)].map((match) => match[1])));
    // A reference with a fallback still paints, so only the bare form is a defect.
    const missing = [...sources].flatMap(([file, text]) => [...text.matchAll(/var\((--dd-[\w-]*\w)\)/g)]
      .filter((match) => !defined.has(match[1]))
      .map((match) => `${path.relative(root, file)}: ${match[1]}`));
    expect(missing).toEqual([]);
  });
});

describe("provider detail controls", () => {
  let root;
  let host;

  afterEach(() => {
    if (root) act(() => root.unmount());
    root = null;
    host?.remove();
    vi.unstubAllGlobals();
  });

  it("spins only the glyph of a model under test", () => {
    const classes = renderToStaticMarkup(React.createElement(ModelRow, {
      model: { id: "m" }, fullModel: "p/m", onCopy: () => {}, onTest: () => {}, isTesting: true,
    }));
    expect(classes).toContain("motion-safe:[&amp;&gt;span]:animate-spin");
    expect(classes).not.toMatch(/ animate-spin/);
  });

  it("paints the OpenRouter routing controls with theme tokens", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ routing: {} }) })));
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => root.render(React.createElement(OpenRouterRoutingCard, { providerId: "openrouter" })));
    await act(async () => host.querySelector("button[aria-expanded]").click());

    const save = [...host.querySelectorAll("button")].find((button) => button.textContent === "Save");
    // The V5 dark accent is a light mint, so a white label on it is unreadable.
    expect(save.className).toContain("bg-dd-accent");
    expect(save.className).toContain("text-dd-on-accent");
    expect(host.querySelector("select").className).toContain("bg-dd-surface");
    expect(host.innerHTML).not.toMatch(/text-white|bg-background|text-red-\d/);
  });
});
