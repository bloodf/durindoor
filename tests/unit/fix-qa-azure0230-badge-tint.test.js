import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { Badge, LegacyBadge } from "../../src/shared/ui/components/Badge.jsx";

/**
 * QA azure-added-0230: the coloured Badge tones painted a `/10` alpha
 * modifier, so their computed background-color was an oklab() alpha
 * (`oklab(0.372802 -0.083936 0.050355 / 0.1)` for the success tone). The QA
 * compositor parses background-color numerically, refuses that form and so
 * refuses the node — axe then reports color-contrast and
 * color-contrast-enhanced as incomplete. The tones now paint the opaque
 * `--dd-*-soft` tint token, which carries exactly the pixels the wash
 * produced over the surface, and resolves as a plain rgb() colour.
 */

const repoFile = (relative) => fileURLToPath(new URL(`../../${relative}`, import.meta.url));
const tokensCss = readFileSync(repoFile("src/shared/ui/tokens.css"), "utf8");
const v5TokensCss = readFileSync(repoFile("src/shared/ui/v5/production/v5-tokens.css"), "utf8");

const COLOURED_TONES = ["success", "warning", "danger", "info"];

// The production vocabulary names the same six tones through `variant`;
// the danger tone is the production lane's `error` variant.
const VARIANTS = { success: "success", warning: "warning", danger: "error", info: "info" };

// The status text roles this change must not move.
const TEXT_TOKENS = {
  success: { light: "#0b4e21", dark: "#86e9a5" },
  warning: { light: "#7b3406", dark: "#ffe07a" },
  danger: { light: "#8b1414", dark: "#ff9b9b" },
  info: { light: "#1b3a96", dark: "#8cc4ff" },
};

/** Every brace-delimited block in one stylesheet, with its selector list. */
const blocks = (source) =>
  [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selector: match[1].trim(),
    body: match[2],
  }));

/** The single block whose selector list ends with the wanted selector. */
const blockFor = (source, selector) => {
  const found = blocks(source).filter((block) => block.selector.endsWith(selector));
  if (found.length !== 1) throw new Error(`Expected one ${selector} block, found ${found.length}`);
  return found[0].body;
};

/** One declared custom property from a block body. */
const declared = (body, token) => {
  const value = body.match(new RegExp(`${token}:\\s*([^;]+);`))?.[1]?.trim();
  if (value === undefined) throw new Error(`Missing ${token}`);
  return value;
};

/** Effective token value: the overriding block wins, the base block falls through. */
const effective = (overrides, base) => (token) => {
  const own = overrides.match(new RegExp(`${token}:\\s*([^;]+);`))?.[1]?.trim();
  return own ?? declared(base, token);
};

const baseLight = blockFor(tokensCss, ":root");
const baseDark = blockFor(tokensCss, ".dark");
const themeBlock = blockFor(tokensCss, "@theme inline");
const v5Light = blockFor(v5TokensCss, 'html[data-v5-review="true"]');
const v5Dark = blockFor(v5TokensCss, 'html.dark[data-v5-review="true"]');

const channels = (hex) => [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));

/** The 10% wash of a fill over a surface, composited the way a browser does. */
const wash = (fill, surface, alpha) => {
  const top = channels(fill);
  const bottom = channels(surface);
  return `#${top
    .map((channel, index) => Math.round(channel * alpha + bottom[index] * (1 - alpha)).toString(16).padStart(2, "0"))
    .join("")}`;
};

/** WCAG relative luminance of one #RRGGBB colour. */
const luminance = (hex) => {
  const [r, g, b] = channels(hex).map((value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG contrast ratio between two opaque colours. */
const contrast = (foreground, background) => {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
};

/** The class list of one rendered badge. */
const classesOf = (element, props) => {
  const html = renderToStaticMarkup(React.createElement(element, props, "Label"));
  const classes = html.match(/class="([^"]*)"/)?.[1]?.split(" ") ?? [];
  expect(classes.length, `no class list rendered for ${JSON.stringify(props)}`).toBeGreaterThan(0);
  return classes;
};

describe("Badge coloured tones paint an opaque tint (QA azure-added-0230)", () => {
  it("keeps every coloured tone free of an alpha modifier", () => {
    for (const tone of COLOURED_TONES) {
      for (const classes of [classesOf(Badge, { tone }), classesOf(LegacyBadge, { variant: VARIANTS[tone] })]) {
        for (const name of classes) {
          expect(name, `${tone} must not use an alpha modifier`).not.toContain("/");
        }
      }
    }
  });

  it("paints each coloured tone with its opaque tint token and keeps its text colour", () => {
    for (const tone of COLOURED_TONES) {
      const classes = classesOf(Badge, { tone });
      expect(classes, `${tone} background`).toContain(`bg-dd-${tone}-soft`);
      expect(classes, `${tone} text colour`).toContain(`text-dd-${tone}`);
      // The design-system and production lanes resolve the same tone table.
      expect(classesOf(LegacyBadge, { variant: VARIANTS[tone] })).toContain(`bg-dd-${tone}-soft`);
    }
  });

  it("registers every tint token in the Tailwind theme", () => {
    for (const tone of COLOURED_TONES) {
      expect(themeBlock, `--color-dd-${tone}-soft mapped by @theme inline`).toContain(
        `--color-dd-${tone}-soft: var(--dd-${tone}-soft);`
      );
    }
  });

  it("publishes every tint token as an opaque colour in both themes", () => {
    for (const tone of COLOURED_TONES) {
      for (const [name, body] of [["light", baseLight], ["dark", baseDark]]) {
        const value = declared(body, `--dd-${tone}-soft`);
        expect(value, `${name} --dd-${tone}-soft must be opaque`).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });

  it("bakes every tint to the same pixels as the 10% wash over that theme's surface", () => {
    const palettes = [
      ["light", effective(baseLight, baseLight)],
      ["dark", effective(baseDark, baseDark)],
      ["v5 light", effective(v5Light, baseLight)],
      ["v5 dark", effective(v5Dark, baseDark)],
    ];
    for (const [name, read] of palettes) {
      for (const tone of COLOURED_TONES) {
        const tint = read(`--dd-${tone}-soft`).toLowerCase();
        expect(tint, `${name} --dd-${tone}-soft`).toBe(wash(read(`--dd-${tone}`), read("--dd-surface"), 0.1));
      }
    }
  });

  it("publishes the V5 palette's own tints where it differs from the base palette", () => {
    for (const [name, body] of [["v5 light", v5Light], ["v5 dark", v5Dark]]) {
      for (const tone of COLOURED_TONES) {
        const value = declared(body, `--dd-${tone}-soft`);
        expect(value, `${name} --dd-${tone}-soft must be opaque`).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
    // The V5 palette repaints the info role, so its tint moves with it.
    expect(declared(v5Light, "--dd-info-soft").toLowerCase()).not.toBe(
      declared(baseLight, "--dd-info-soft").toLowerCase()
    );
    expect(declared(v5Dark, "--dd-info-soft").toLowerCase()).not.toBe(
      declared(baseDark, "--dd-info-soft").toLowerCase()
    );
  });

  it("leaves every status text role where it was", () => {
    for (const tone of COLOURED_TONES) {
      expect(declared(baseLight, `--dd-${tone}`).toLowerCase()).toBe(TEXT_TOKENS[tone].light);
      expect(declared(baseDark, `--dd-${tone}`).toLowerCase()).toBe(TEXT_TOKENS[tone].dark);    }
  });

  it("keeps the base palette's coloured badges above the 7:1 AAA bar on their tint", () => {
    for (const [name, body] of [["light", baseLight], ["dark", baseDark]]) {
      for (const tone of COLOURED_TONES) {
        const ratio = contrast(declared(body, `--dd-${tone}`), declared(body, `--dd-${tone}-soft`));
        expect(ratio, `${name} ${tone} on its tint`).toBeGreaterThanOrEqual(7);
      }
    }
  });
});
