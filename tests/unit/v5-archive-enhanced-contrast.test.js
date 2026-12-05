/**
 * Enhanced-contrast (WCAG 2.x AAA, 7:1) regression for the v5 surfaces the
 * archive browser sweep measured as failing.
 *
 * Provenance: the QA receipt for the dark desktop run of
 * `archive-rejected-v5-prototype-start-here--edit-and-save-widget` reported
 * eight `color-contrast-enhanced` violation nodes (the active rail label, two
 * inactive segmented options, the neutral badge and four table header sort
 * buttons) plus two incomplete avatar/profile targets. Every one of those
 * nodes sat on `--v5-subtle` or `--v5-accent-soft` and read through the
 * generic `--v5-muted` / `--v5-accent` roles.
 *
 * This test does not replay a browser and it does not assert a copied
 * palette. It reads the real producer stylesheet, resolves the real cascade
 * for each measured surface, reads the real token value for each theme, and
 * applies the WCAG contrast formula. Changing a token value, a rule, or the
 * surface a rule paints on changes the computed ratio and fails here.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const cssPath = fileURLToPath(
  new URL("../../src/shared/ui/v5/v5.css", import.meta.url),
);
const css = readFileSync(cssPath, "utf8");

/** WCAG 2.x enhanced contrast floor for normal-size text. */
const ENHANCED_FLOOR = 7;

/* ------------------------------------------------------------------ *
 * A small CSS reader: real rules, real cascade, real specificity.
 * ------------------------------------------------------------------ */

/** Remove comments so they are never read as declarations. */
function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "");
}

/** Split a declaration block into ordered { property, value } pairs. */
function parseDeclarations(body) {
  return body
    .split(";")
    .map((part) => {
      const colon = part.indexOf(":");
      if (colon === -1) return null;
      const property = part.slice(0, colon).trim().toLowerCase();
      const value = part.slice(colon + 1).trim();
      return property && value ? { property, value } : null;
    })
    .filter(Boolean);
}

/**
 * Parse every top-level rule. At-rule blocks (`@media`, `@keyframes`) are
 * skipped: the measured surfaces are laid out by the unconditional rules.
 */
function parseRules(source) {
  const text = stripComments(source);
  const rules = [];
  let order = 0;
  let cursor = 0;
  while (cursor < text.length) {
    const open = text.indexOf("{", cursor);
    if (open === -1) break;
    const prelude = text.slice(cursor, open).trim();
    let depth = 1;
    let close = open + 1;
    while (close < text.length && depth > 0) {
      if (text[close] === "{") depth += 1;
      else if (text[close] === "}") depth -= 1;
      close += 1;
    }
    if (!prelude.startsWith("@")) {
      rules.push({
        selectors: prelude.split(",").map((part) => part.trim()).filter(Boolean),
        declarations: parseDeclarations(text.slice(open + 1, close - 1)),
        order,
      });
      order += 1;
    }
    cursor = close;
  }
  return rules;
}

/** Parse one compound selector: tag, `#id`, `.class`, `[attr]`, `:state`. */
function parseCompound(text) {
  const compound = { tag: null, id: null, classes: [], attrs: [], states: [], not: [] };
  let cursor = 0;
  while (cursor < text.length) {
    const rest = text.slice(cursor);
    if (rest.startsWith(".")) {
      const match = /^\.([A-Za-z0-9_-]+)/.exec(rest);
      if (!match) return null;
      compound.classes.push(match[1]);
      cursor += match[0].length;
    } else if (rest.startsWith("#")) {
      const match = /^#([A-Za-z0-9_-]+)/.exec(rest);
      if (!match) return null;
      compound.id = match[1];
      cursor += match[0].length;
    } else if (rest.startsWith("[")) {
      const end = rest.indexOf("]");
      if (end === -1) return null;
      const body = rest.slice(1, end);
      const pair = /^([A-Za-z0-9_-]+)\s*(?:([~|^$*]?=)\s*"?([^"\]]*)"?)?$/.exec(body);
      if (!pair) return null;
      compound.attrs.push({ name: pair[1].toLowerCase(), value: pair[3] });
      cursor += end + 1;
    } else if (rest.startsWith(":")) {
      const match = /^::?([A-Za-z-]+)(\(([^)]*)\))?/.exec(rest);
      if (!match) return null;
      // A pseudo-element never matches a real element, so the rule is inert.
      if (match[0].startsWith("::")) return null;
      if (match[1] === "not") {
        const inner = parseCompound((match[3] ?? "").trim());
        if (!inner) return null;
        compound.not.push(inner);
      } else {
        compound.states.push(match[1]);
      }
      cursor += match[0].length;
    } else {
      const match = /^([A-Za-z][A-Za-z0-9-]*)/.exec(rest);
      if (!match) return null;
      compound.tag = match[1].toLowerCase();
      cursor += match[0].length;
    }
  }
  return compound;
}

/**
 * Parse a full selector into compounds plus the combinator that links each
 * one to the one before it (`null` for the first).
 */
function parseSelector(selector) {
  const parts = [];
  let buffer = "";
  let quote = null;
  let depth = 0;
  let combinator = null;
  const flush = () => {
    if (!buffer.trim()) {
      buffer = "";
      return;
    }
    parts.push({ compound: parseCompound(buffer.trim()), combinator });
    combinator = null;
    buffer = "";
  };
  for (const character of selector) {
    if (quote) {
      buffer += character;
      if (character === quote) quote = null;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      buffer += character;
      continue;
    }
    if (character === "[") depth += 1;
    if (character === "]") depth -= 1;
    if (depth === 0 && character === ">") {
      flush();
      combinator = "child";
      continue;
    }
    if (depth === 0 && /\s/.test(character)) {
      if (buffer) {
        flush();
        combinator = combinator ?? "descendant";
      }
      continue;
    }
    buffer += character;
  }
  flush();
  return parts.some((part) => part.compound === null) ? null : parts;
}

/** Does one compound selector match this element? */
function compoundMatches(compound, element) {
  if (compound.tag && compound.tag !== element.tag) return false;
  if (compound.id && compound.id !== element.id) return false;
  for (const name of compound.classes) {
    if (!element.classes.includes(name)) return false;
  }
  for (const attribute of compound.attrs) {
    const value = element.attrs?.[attribute.name];
    if (value === undefined) return false;
    if (attribute.value !== undefined && String(value) !== attribute.value) return false;
  }
  for (const state of compound.states) {
    if (!(element.states ?? []).includes(state)) return false;
  }
  for (const negated of compound.not) {
    if (compoundMatches(negated, element)) return false;
  }
  return true;
}

/** Does a parsed selector match an element chain (root first)? */
function selectorMatches(parts, chain) {
  const last = parts.length - 1;
  const subject = chain[chain.length - 1];
  if (!compoundMatches(parts[last].compound, subject)) return false;
  let index = chain.length - 2;
  for (let position = last - 1; position >= 0; position -= 1) {
    const link = parts[position + 1].combinator;
    if (link === "child") {
      if (index < 0 || !compoundMatches(parts[position].compound, chain[index])) return false;
      index -= 1;
      continue;
    }
    let found = -1;
    for (let candidate = index; candidate >= 0; candidate -= 1) {
      if (compoundMatches(parts[position].compound, chain[candidate])) {
        found = candidate;
        break;
      }
    }
    if (found === -1) return false;
    index = found - 1;
  }
  return true;
}

/** Comparable CSS specificity for a parsed selector. */
function selectorSpecificity(parts) {
  let ids = 0;
  let classes = 0;
  let tags = 0;
  for (const part of parts) {
    if (part.compound.id) ids += 1;
    classes += part.compound.classes.length + part.compound.attrs.length + part.compound.states.length;
    if (part.compound.tag) tags += 1;
  }
  return ids * 10000 + classes * 100 + tags;
}

const RULES = parseRules(css);
const selectorCache = new Map();

/** Parse a selector once; the cache keeps the cascade cheap to run. */
function cachedSelector(selector) {
  if (!selectorCache.has(selector)) {
    selectorCache.set(selector, parseSelector(selector));
  }
  return selectorCache.get(selector);
}

/** The declaration that wins for `property` on one element chain. */
function winningDeclaration(chain, property) {
  let winner = null;
  for (const rule of RULES) {
    for (const selector of rule.selectors) {
      const parts = cachedSelector(selector);
      if (!parts) continue;
      if (!selectorMatches(parts, chain)) continue;
      const declaration = rule.declarations.find((entry) => entry.property === property);
      if (!declaration) continue;
      const specificity = selectorSpecificity(parts);
      if (
        !winner
        || specificity > winner.specificity
        || (specificity === winner.specificity && rule.order > winner.order)
      ) {
        winner = { value: declaration.value, specificity, order: rule.order, selector };
      }
    }
  }
  return winner;
}

/** Resolve `var(--v5-*)` references against one theme's token map. */
function resolveTokens(value, tokens) {
  let resolved = value;
  for (let pass = 0; pass < 10; pass += 1) {
    const match = /var\(\s*(--v5-[\w-]+)\s*(?:,\s*([^)]*))?\)/.exec(resolved);
    if (!match) break;
    const replacement = tokens[match[1]] ?? match[2]?.trim();
    if (replacement === undefined) return null;
    resolved = resolved.replace(match[0], replacement);
  }
  return resolved.trim();
}

/** Parse a CSS colour into `{ r, g, b, a }`, or null when it is not solid. */
function parseColor(value) {
  if (!value) return null;
  const text = value.trim().toLowerCase();
  if (text === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(text);
  if (hex) {
    const body = hex[1];
    const wide = body.length === 3;
    const channel = (offset) => Number.parseInt(
      wide ? body[offset].repeat(2) : body.slice(offset * 2, offset * 2 + 2),
      16,
    );
    return { r: channel(0), g: channel(1), b: channel(2), a: 1 };
  }
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)\s*(?:[,/]\s*([\d.]+)\s*)?\)$/.exec(text);
  if (!rgb) return null;
  const alpha = rgb[4] === undefined ? 1 : Number(rgb[4]);
  if (!Number.isFinite(alpha)) return null;
  return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: alpha };
}

/** The token map a theme publishes on the scoped review root. */
function themeTokens(theme) {
  const selector = theme === "dark" ? '.v5-root[data-theme="dark"]' : ".v5-root";
  const rule = RULES.find((entry) => entry.selectors.includes(selector));
  if (!rule) throw new Error(`Missing token block for ${selector}`);
  const tokens = {};
  for (const declaration of rule.declarations) {
    if (declaration.property.startsWith("--v5-")) tokens[declaration.property] = declaration.value;
  }
  return tokens;
}

/** The colour the element's own text is painted in. */
function resolveForeground(chain, tokens) {
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const winner = winningDeclaration(chain.slice(0, index + 1), "color");
    if (!winner) continue;
    const value = resolveTokens(winner.value, tokens);
    if (value === null) return null;
    // `inherit` takes the parent's colour, so keep walking up the chain.
    if (value.toLowerCase() === "inherit") continue;
    const color = parseColor(value);
    if (!color || color.a !== 1) return null;
    return { color, rule: winner.selector };
  }
  return null;
}

/** The nearest painted backdrop behind the element's text. */
function resolveBackdrop(chain, tokens) {
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const winner = winningDeclaration(chain.slice(0, index + 1), "background");
    if (!winner) continue;
    const value = resolveTokens(winner.value, tokens);
    if (value === null) return null;
    // A painted gradient or image is not a measurable flat backdrop.
    if (/gradient|url\(/i.test(value)) return null;
    const color = parseColor(value);
    if (!color) return null;
    if (color.a === 0) continue;
    return { color, rule: winner.selector };
  }
  return null;
}

/** WCAG relative luminance of one opaque colour. */
function relativeLuminance(color) {
  const channel = (value) => {
    const ratio = value / 255;
    return ratio <= 0.04045 ? ratio / 12.92 : ((ratio + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel(color.r)
    + 0.7152 * channel(color.g)
    + 0.0722 * channel(color.b)
  );
}

/** WCAG 2.x contrast ratio between two opaque colours. */
function contrastRatio(foreground, background) {
  const lighter = relativeLuminance(foreground);
  const darker = relativeLuminance(background);
  const [high, low] = lighter > darker ? [lighter, darker] : [darker, lighter];
  return (high + 0.05) / (low + 0.05);
}

/* ------------------------------------------------------------------ *
 * The measured surfaces.
 * ------------------------------------------------------------------ */

const ROOT = (theme) => ({ tag: "div", classes: ["v5-root"], attrs: { "data-theme": theme } });

/**
 * Each surface reproduces the element chain the browser sweep measured, so
 * the cascade resolution sees the same ancestors the renderer did.
 */
const SURFACES = {
  "active-rail-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-sidebar"], attrs: {} },
      { tag: "nav", classes: [], attrs: {} },
      { tag: "section", classes: [], attrs: {} },
      { tag: "button", classes: ["v5-nav-item"], attrs: { "aria-current": "page" } },
      { tag: "span", classes: [], attrs: {} },
    ],
    measuredRatio: 6.27,
  },
  "avatar-glyph": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-sidebar"], attrs: {} },
      { tag: "div", classes: ["v5-sidebar-bottom"], attrs: {} },
      { tag: "button", classes: ["v5-nav-item"], attrs: {} },
      { tag: "span", classes: ["v5-avatar"], attrs: {} },
    ],
    measuredRatio: 6.27,
  },
  "inactive-segmented-option": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-dashboard-toolbar"], attrs: {} },
      { tag: "div", classes: ["v5-segmented"], attrs: {} },
      { tag: "button", classes: [], attrs: { "aria-pressed": "false" } },
    ],
    measuredRatio: 6.62,
  },
  "neutral-badge": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "span", classes: ["v5-badge", "v5-badge-neutral"], attrs: {} },
    ],
    measuredRatio: 6.62,
  },
  "table-header-sort-button": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-table-scroll"], attrs: {} },
      { tag: "table", classes: [], attrs: {} },
      { tag: "thead", classes: [], attrs: {} },
      { tag: "tr", classes: [], attrs: {} },
      { tag: "th", classes: [], attrs: { "aria-sort": "none" } },
      { tag: "button", classes: [], attrs: {} },
    ],
    measuredRatio: 6.62,
  },
};

/**
 * Every node the sweep reported, mapped onto the surface that owns it. The
 * archive story reported eight violations and two incomplete avatar targets.
 */
const MEASURED_NODES = [
  { target: 'button[aria-current="page"] > span:nth-child(2)', surface: "active-rail-label" },
  { target: ".v5-segmented > button:nth-child(2)", surface: "inactive-segmented-option" },
  { target: ".v5-segmented > button:nth-child(3)", surface: "inactive-segmented-option" },
  { target: ".v5-badge-neutral", surface: "neutral-badge" },
  { target: 'th[aria-sort="none"]:nth-child(1) > button', surface: "table-header-sort-button" },
  { target: 'th[aria-sort="none"]:nth-child(2) > button', surface: "table-header-sort-button" },
  { target: 'th[aria-sort="none"]:nth-child(3) > button', surface: "table-header-sort-button" },
  { target: 'th[aria-sort="none"]:nth-child(4) > button', surface: "table-header-sort-button" },
  { target: ".v5-nav-item:nth-child(1) > .v5-avatar", surface: "avatar-glyph" },
  { target: 'button[aria-label="Open administrator profile"]', surface: "avatar-glyph" },
];

/** Render an opaque colour back as #RRGGBB for failure messages. */
function toHex(color) {
  const channel = (value) => Math.round(value).toString(16).padStart(2, "0");
  return `#${channel(color.r)}${channel(color.g)}${channel(color.b)}`;
}

/** Resolve one surface's foreground, backdrop and ratio for one theme. */
function measure(surface, theme) {
  const chain = surface.chain(theme);
  const tokens = themeTokens(theme);
  const foreground = resolveForeground(chain, tokens);
  const backdrop = resolveBackdrop(chain, tokens);
  if (!foreground || !backdrop) return null;
  return {
    foreground,
    backdrop,
    ratio: contrastRatio(foreground.color, backdrop.color),
  };
}

describe("v5 archive enhanced contrast", () => {
  it("covers every node the browser sweep reported", () => {
    expect(MEASURED_NODES).toHaveLength(10);
    for (const node of MEASURED_NODES) {
      expect(SURFACES[node.surface], `no surface models ${node.target}`).toBeDefined();
    }
    // A surface nothing points at would silently stop being guarded.
    const covered = new Set(MEASURED_NODES.map((node) => node.surface));
    expect([...Object.keys(SURFACES)].filter((name) => !covered.has(name))).toEqual([]);
  });

  it.each(["light", "dark"])("keeps every measured %s surface at or above 7:1", (theme) => {
    const failures = [];
    for (const [name, surface] of Object.entries(SURFACES)) {
      const result = measure(surface, theme);
      if (!result) {
        failures.push(`${theme} ${name}: foreground or backdrop is not measurable`);
        continue;
      }
      if (result.ratio < ENHANCED_FLOOR) {
        failures.push(
          `${theme} ${name}: ${result.ratio.toFixed(2)}:1 `
          + `(${toHex(result.foreground.color)} on ${toHex(result.backdrop.color)}; `
          + `foreground ${result.foreground.rule} on backdrop ${result.backdrop.rule}; `
          + `sweep measured ${surface.measuredRatio.toFixed(2)}:1)`,
        );
      }
    }
    expect(failures, `Measured surfaces below ${ENHANCED_FLOOR}:1:\n${failures.join("\n")}`).toEqual([]);
  });

  it("resolves the avatar foreground and background to solid colours in both themes", () => {
    for (const theme of ["light", "dark"]) {
      const result = measure(SURFACES["avatar-glyph"], theme);
      expect(result, `${theme} avatar is not measurable`).not.toBeNull();
      expect(result.foreground.color.a, `${theme} avatar foreground is translucent`).toBe(1);
      expect(result.backdrop.color.a, `${theme} avatar backdrop is translucent`).toBe(1);
      expect(result.ratio, `${theme} avatar ratio`).toBeGreaterThanOrEqual(ENHANCED_FLOOR);
    }
  });

  it("improves every surface the sweep measured in the dark theme", () => {
    const failures = [];
    for (const [name, surface] of Object.entries(SURFACES)) {
      const result = measure(surface, "dark");
      if (!result) {
        failures.push(`dark ${name}: not measurable`);
        continue;
      }
      // axe printed the measured ratio truncated to two decimals, so compare
      // the truncated value against the printed one: the surface must now
      // measure strictly above what the sweep recorded.
      const truncated = Math.floor(result.ratio * 100) / 100;
      if (truncated <= surface.measuredRatio) {
        failures.push(
          `dark ${name}: ${truncated.toFixed(2)}:1 did not improve on the measured `
          + `${surface.measuredRatio.toFixed(2)}:1`,
        );
      }
    }
    expect(failures, `Surfaces that did not improve:\n${failures.join("\n")}`).toEqual([]);
  });

  it("computes WCAG contrast with the published formula", () => {
    expect(contrastRatio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(21, 5);
    expect(contrastRatio({ r: 255, g: 255, b: 255 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);
    // The pair the sweep measured, so the formula is checked against the
    // browser's own number rather than against itself.
    expect(
      contrastRatio({ r: 145, g: 211, b: 175 }, { r: 43, g: 66, b: 53 }),
    ).toBeCloseTo(6.28, 2);
  });
});
