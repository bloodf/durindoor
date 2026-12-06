import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import LegacyBadge from "../../src/shared/components/Badge.js";
import { Badge, LegacyBadge as SharedLegacyBadge } from "../../src/shared/ui/components/Badge.jsx";

// Resolve the sources through Node's own path helpers. Vite rewrites a literal
// new URL('...', import.meta.url) into a dev-server URL, which readFile
// rejects because it is not a file: URL, and a relative path would depend on
// the working directory the suite is invoked from.
const sourceOf = (relative) => readFile(resolve(dirname(fileURLToPath(import.meta.url)), relative), "utf8");

const render = (Component, props, children) => renderToStaticMarkup(React.createElement(Component, props, children));

const BASE_CLASSES = "inline-flex items-center rounded-full font-medium whitespace-nowrap";

// The production vocabulary and the design-system vocabulary name the same six
// tones: every legacy variant resolves to one design-system tone.
const LEGACY_TONES = {
  default: { tone: "neutral", classes: "border border-dd-border bg-dd-surface-2 text-dd-muted", dot: "bg-dd-muted" },
  primary: { tone: "accent", classes: "bg-dd-accent-soft text-dd-accent", dot: "bg-dd-accent" },
  success: { tone: "success", classes: "bg-dd-success-soft text-dd-success", dot: "bg-dd-success" },
  warning: { tone: "warning", classes: "bg-dd-warning-soft text-dd-warning", dot: "bg-dd-warning" },
  error: { tone: "danger", classes: "bg-dd-danger-soft text-dd-danger", dot: "bg-dd-danger" },
  info: { tone: "info", classes: "bg-dd-info-soft text-dd-info", dot: "bg-dd-info" },
};

const PRODUCTION_SIZES = {
  sm: "gap-1 px-1.5 py-0.5 text-[11px]",
  md: "gap-1.5 px-2 py-1 text-xs",
  lg: "gap-1.5 px-3 py-1.5 text-sm",
};

const DESIGN_SYSTEM_SIZES = {
  sm: "gap-1 px-1.5 py-0.5 text-[11px]",
  md: "gap-1 px-2 py-0.5 text-xs",
};

const countOf = (source, fragment) => source.split(fragment).length - 1;

describe("Badge single source (#2305)", () => {
  it("keeps the legacy module a re-export of the shared implementation", async () => {
    const legacySource = await sourceOf("../../src/shared/components/Badge.js");

    expect(legacySource).toContain('export { LegacyBadge as default } from "@/shared/ui/components/Badge";');
    expect(LegacyBadge).toBe(SharedLegacyBadge);
  });

  it("leaves no second badge implementation behind", async () => {
    const legacySource = await sourceOf("../../src/shared/components/Badge.js");
    const sharedSource = await sourceOf("../../src/shared/ui/components/Badge.jsx");

    // The legacy module holds no markup, no class table and no component.
    for (const fragment of ["inline-flex", "rounded-full", "bg-dd-", "text-[", "gap-", "size-1.5", "aria-hidden", "function"]) {
      expect(legacySource).not.toContain(fragment);
    }

    // Every tone and dot class is declared exactly once, in the shared module.
    for (const { classes, dot } of Object.values(LEGACY_TONES)) {
      expect(countOf(sharedSource, JSON.stringify(classes))).toBe(1);
      expect(countOf(sharedSource, JSON.stringify(dot))).toBe(1);
      expect(countOf(legacySource, JSON.stringify(classes))).toBe(0);
      expect(countOf(legacySource, JSON.stringify(dot))).toBe(0);
    }
  });

  it("renders the same component from both import paths", async () => {
    for (const [variant, { tone }] of Object.entries(LEGACY_TONES)) {
      // The production vocabulary and the design-system vocabulary name the
      // same tone, so both paths render the same markup for it.
      expect(render(LegacyBadge, { variant, size: "sm" }, "Label")).toBe(render(Badge, { tone, size: "sm" }, "Label"));
    }

    // The production path is the shared component in its production lane.
    expect(render(LegacyBadge, { variant: "success", size: "lg", dot: true, icon: "check" }, "Ready")).toBe(
      render(Badge, { legacy: true, variant: "success", size: "lg", dot: true, icon: "check" }, "Ready")
    );
  });

  it("keeps every legacy prop working", () => {
    for (const [variant, { classes, dot }] of Object.entries(LEGACY_TONES)) {
      const html = render(LegacyBadge, { variant, dot: true }, "Label");

      expect(html).toBe(
        `<span class="${BASE_CLASSES} ${classes} ${PRODUCTION_SIZES.md}">` +
          `<span aria-hidden="true" class="size-1.5 shrink-0 rounded-full ${dot}"></span>` +
          "Label</span>"
      );
    }

    // An unknown variant falls back to the default tone.
    expect(render(LegacyBadge, { variant: "unknown" }, "Label")).toContain(
      `${BASE_CLASSES} ${LEGACY_TONES.default.classes} ${PRODUCTION_SIZES.md}`
    );

    // Every legacy size keeps its own production spacing.
    for (const [size, classes] of Object.entries(PRODUCTION_SIZES)) {
      expect(render(LegacyBadge, { size }, "Label")).toContain(`${BASE_CLASSES} ${LEGACY_TONES.default.classes} ${classes}`);
    }
    expect(render(LegacyBadge, { size: "unknown" }, "Label")).toContain(PRODUCTION_SIZES.md);

    // The icon keeps the legacy size classes.
    expect(render(LegacyBadge, { size: "lg", icon: "check" }, "Label")).toContain(
      '<span aria-hidden="true" class="material-symbols-outlined leading-none text-[16px]">check</span>'
    );
    expect(render(LegacyBadge, { size: "sm", icon: "check" }, "Label")).toContain(
      '<span aria-hidden="true" class="material-symbols-outlined leading-none text-[12px]">check</span>'
    );

    // The caller class name is appended and the rest props reach the root.
    expect(render(LegacyBadge, { className: "capitalize", "data-state": "ready" }, "Label")).toBe(
      `<span class="${BASE_CLASSES} ${LEGACY_TONES.default.classes} ${PRODUCTION_SIZES.md} capitalize" data-state="ready">Label</span>`
    );

    // The production lane keeps its falsy icon contract.
    expect(render(LegacyBadge, { icon: 0 }, "Label")).toContain(">0Label</span>");
    expect(render(LegacyBadge, { icon: "" }, "Label")).not.toContain("material-symbols");
  });

  it("keeps the design-system vocabulary on the same implementation", () => {
    for (const { tone, classes } of Object.values(LEGACY_TONES)) {
      expect(render(Badge, { tone, size: "md" }, "Label")).toBe(`<span class="${BASE_CLASSES} ${classes} ${DESIGN_SYSTEM_SIZES.md}">Label</span>`);
    }

    expect(render(Badge, { tone: "danger", size: "sm" }, "Label")).toBe(
      `<span class="${BASE_CLASSES} ${LEGACY_TONES.error.classes} ${DESIGN_SYSTEM_SIZES.sm}">Label</span>`
    );

    // The design-system lane keeps its own medium spacing and no status dot.
    expect(render(Badge, { tone: "danger" }, "Label")).toContain(DESIGN_SYSTEM_SIZES.md);
    expect(render(Badge, { tone: "danger", dot: true }, "Label")).not.toContain("size-1.5");
  });
});
