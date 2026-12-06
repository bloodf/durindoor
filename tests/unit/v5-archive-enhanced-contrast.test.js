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
 *
 * Documented reader limitations, unchanged by later repairs: at-rule blocks
 * are skipped, a pseudo-element selector is treated as inert, a painted
 * gradient or image is not a measurable flat backdrop, and the specificity
 * of a `:not()` argument is not counted. Every chain below that relies on a
 * `:not()` argument therefore also relies on source order, which agrees with
 * real CSS for the selectors involved.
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

/* ------------------------------------------------------------------ *
 * The remaining reading pairs, measured on the source after the first
 * repair. These are real foreground/backdrop pairs the stylesheet itself
 * selects, not speculative design findings: the generic --v5-muted role on
 * --v5-rail (5.0086:1) and on --v5-surface (5.4981:1) in the light theme,
 * --v5-muted on --v5-accent-soft (4.6262:1 light, 5.2561:1 dark) in the
 * hovered and selected rows, and --v5-accent on --v5-accent-soft (5.3764:1
 * light, 6.2794:1 dark) at the selection bar, the current setup step and a
 * hovered row link.
 *
 * `confirmed` carries the theme's measured source ratio when that pair was
 * below the floor, and null when the pair already cleared it. A null entry
 * is still asserted against the floor; it simply has no measurement to
 * improve on.
 * ------------------------------------------------------------------ */

const ROW = (theme, states, attrs = {}) => ({
  tag: "tr",
  classes: [],
  attrs,
  states,
});

const TABLE = (theme) => [
  ROOT(theme),
  { tag: "div", classes: ["v5-panel"], attrs: {} },
  { tag: "div", classes: ["v5-table-scroll"], attrs: {} },
  { tag: "table", classes: [], attrs: {} },
  { tag: "tbody", classes: [], attrs: {} },
];

const REMAINING_SURFACES = {
  /* --v5-muted on --v5-rail: the inactive rail entries and captions. */
  "inactive-rail-item": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-sidebar"], attrs: {} },
      { tag: "nav", classes: [], attrs: {} },
      { tag: "section", classes: [], attrs: {} },
      { tag: "button", classes: ["v5-nav-item"], attrs: {} },
      { tag: "span", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.0086, dark: null },
  },
  "inactive-rail-group": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-sidebar"], attrs: {} },
      { tag: "nav", classes: [], attrs: {} },
      { tag: "section", classes: [], attrs: {} },
      { tag: "button", classes: ["v5-nav-group"], attrs: {} },
    ],
    confirmed: { light: 5.0086, dark: null },
  },
  "rail-brand-caption": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-sidebar"], attrs: {} },
      { tag: "div", classes: ["v5-brand"], attrs: {} },
      { tag: "span", classes: [], attrs: {} },
      { tag: "small", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.0086, dark: null },
  },
  "rail-profile-caption": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-sidebar"], attrs: {} },
      { tag: "div", classes: ["v5-sidebar-bottom"], attrs: {} },
      { tag: "button", classes: ["v5-nav-item"], attrs: {} },
      { tag: "span", classes: [], attrs: {} },
      { tag: "small", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.0086, dark: null },
  },

  /* --v5-muted on --v5-surface: every muted caption a surface container
     paints behind. */
  "panel-description": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-panel-heading"], attrs: {} },
      { tag: "div", classes: [], attrs: {} },
      { tag: "p", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "field-hint": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-field"], attrs: {} },
      { tag: "p", classes: ["v5-muted"], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "switch-row-caption": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-switch-row"], attrs: {} },
      { tag: "label", classes: [], attrs: {} },
      { tag: "small", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "table-toolbar-count": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-table-toolbar"], attrs: {} },
      { tag: "span", classes: ["v5-muted"], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "table-cell-caption": {
    chain: (theme) => [
      ...TABLE(theme),
      ROW(theme, []),
      { tag: "td", classes: [], attrs: {} },
      { tag: "small", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "table-cell-muted": {
    chain: (theme) => [
      ...TABLE(theme),
      ROW(theme, []),
      { tag: "td", classes: ["v5-numeric", "v5-muted"], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  pagination: {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-pagination"], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "key-value-term": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "dl", classes: ["v5-key-value"], attrs: {} },
      { tag: "dt", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "summary-strip-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-summary-strip"], attrs: {} },
      { tag: "div", classes: [], attrs: {} },
      { tag: "span", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "summary-strip-caption": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-summary-strip"], attrs: {} },
      { tag: "div", classes: [], attrs: {} },
      { tag: "small", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "nav-count-chip": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-sidebar"], attrs: {} },
      { tag: "nav", classes: [], attrs: {} },
      { tag: "section", classes: [], attrs: {} },
      { tag: "button", classes: ["v5-nav-item"], attrs: {} },
      { tag: "span", classes: ["v5-nav-count"], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "topbar-breadcrumb": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-workspace"], attrs: {} },
      { tag: "div", classes: ["v5-topbar"], attrs: {} },
      { tag: "div", classes: ["v5-breadcrumb"], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "dialog-description": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "dialog", classes: ["v5-dialog"], attrs: {} },
      { tag: "header", classes: [], attrs: {} },
      { tag: "div", classes: [], attrs: {} },
      { tag: "p", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "save-bar-status": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-save-bar"], attrs: {} },
      { tag: "span", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "empty-description": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-empty"], attrs: {} },
      { tag: "p", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "empty-icon": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-empty"], attrs: {} },
      { tag: "div", classes: ["v5-empty-icon"], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "search-field": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-table-toolbar"], attrs: {} },
      { tag: "label", classes: ["v5-search-field"], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "chart-axis": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-widget"], attrs: {} },
      { tag: "div", classes: ["v5-chart"], attrs: {} },
      { tag: "div", classes: ["v5-chart-plot"], attrs: {} },
      { tag: "div", classes: ["v5-chart-yaxis"], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "budget-caption": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-widget"], attrs: {} },
      { tag: "div", classes: ["v5-budget"], attrs: {} },
      { tag: "p", classes: ["v5-muted"], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "drag-handle": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-widget"], attrs: {} },
      { tag: "div", classes: ["v5-widget-heading"], attrs: {} },
      { tag: "div", classes: ["v5-widget-actions"], attrs: {} },
      { tag: "button", classes: ["v5-drag-handle"], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "provider-tile-caption": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-provider-strip"], attrs: {} },
      { tag: "button", classes: ["v5-provider-tile"], attrs: {} },
      { tag: "span", classes: [], attrs: {} },
      { tag: "small", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "health-list-caption": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-health-list"], attrs: {} },
      { tag: "div", classes: [], attrs: {} },
      { tag: "div", classes: [], attrs: {} },
      { tag: "small", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "capacity-copy": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-capacity-list"], attrs: {} },
      { tag: "div", classes: [], attrs: {} },
      { tag: "p", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "route-preview-copy": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-route-preview"], attrs: {} },
      { tag: "div", classes: [], attrs: {} },
      { tag: "div", classes: [], attrs: {} },
      { tag: "p", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "step-number": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "ol", classes: ["v5-route-chain"], attrs: {} },
      { tag: "li", classes: [], attrs: {} },
      { tag: "span", classes: ["v5-step-number"], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "event-list-value": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "dialog", classes: ["v5-dialog"], attrs: {} },
      { tag: "div", classes: ["v5-dialog-body"], attrs: {} },
      { tag: "ol", classes: ["v5-event-list"], attrs: {} },
      { tag: "li", classes: [], attrs: {} },
      { tag: "span", classes: [], attrs: {}, states: ["last-child"] },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "chat-intro": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-playground"], attrs: {} },
      { tag: "section", classes: [], attrs: {} },
      { tag: "div", classes: ["v5-chat-messages"], attrs: {} },
      { tag: "div", classes: ["v5-chat-intro"], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "chat-composer-caption": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-playground"], attrs: {} },
      { tag: "section", classes: [], attrs: {} },
      { tag: "form", classes: ["v5-chat-composer"], attrs: {} },
      { tag: "div", classes: [], attrs: {} },
      { tag: "span", classes: ["v5-muted"], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
  "drawer-nav-caption": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "dialog", classes: ["v5-dialog", "v5-drawer"], attrs: {} },
      { tag: "div", classes: ["v5-sidebar-bottom"], attrs: {} },
      { tag: "button", classes: ["v5-nav-item"], attrs: {} },
      { tag: "span", classes: [], attrs: {} },
      { tag: "small", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },

  /* --v5-muted on --v5-accent-soft: the hovered and selected rows. */
  "hovered-row-muted-cell": {
    chain: (theme) => [
      ...TABLE(theme),
      ROW(theme, ["hover"]),
      { tag: "td", classes: ["v5-numeric", "v5-muted"], attrs: {} },
    ],
    confirmed: { light: 4.6262, dark: 5.2561 },
  },
  "hovered-row-caption": {
    chain: (theme) => [
      ...TABLE(theme),
      ROW(theme, ["hover"]),
      { tag: "td", classes: [], attrs: {} },
      { tag: "small", classes: [], attrs: {} },
    ],
    confirmed: { light: 4.6262, dark: 5.2561 },
  },
  "selected-row-muted-cell": {
    chain: (theme) => [
      ...TABLE(theme),
      ROW(theme, [], { "data-selected": "true" }),
      { tag: "td", classes: ["v5-numeric", "v5-muted"], attrs: {} },
    ],
    confirmed: { light: 4.6262, dark: 5.2561 },
  },
  "selected-row-caption": {
    chain: (theme) => [
      ...TABLE(theme),
      ROW(theme, [], { "data-selected": "true" }),
      { tag: "td", classes: [], attrs: {} },
      { tag: "small", classes: [], attrs: {} },
    ],
    confirmed: { light: 4.6262, dark: 5.2561 },
  },
  /* The same confirmed pair in the one further state that paints
     --v5-accent-soft behind muted text. It carries no source measurement, so
     it is asserted against the floor only. */
  "hovered-command-result-caption": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "dialog", classes: ["v5-dialog"], attrs: {} },
      { tag: "div", classes: ["v5-dialog-body"], attrs: {} },
      { tag: "div", classes: ["v5-command-results"], attrs: {} },
      { tag: "button", classes: [], attrs: {}, states: ["hover"] },
      { tag: "span", classes: [], attrs: {} },
      { tag: "small", classes: [], attrs: {} },
    ],
    confirmed: { light: null, dark: null },
  },

  /* --v5-accent on --v5-accent-soft: the three interactive states. */
  "selection-bar": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-selection-bar"], attrs: {} },
    ],
    confirmed: { light: 5.3764, dark: 6.2794 },
  },
  "current-setup-step": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-setup"], attrs: {} },
      { tag: "ol", classes: ["v5-setup-steps"], attrs: {} },
      { tag: "li", classes: [], attrs: {} },
      { tag: "button", classes: [], attrs: { "aria-current": "step" } },
    ],
    confirmed: { light: 5.3764, dark: 6.2794 },
  },
  "hovered-row-link": {
    chain: (theme) => [
      ...TABLE(theme),
      ROW(theme, ["hover"]),
      { tag: "td", classes: [], attrs: {} },
      { tag: "button", classes: ["v5-row-link"], attrs: {}, states: ["hover"] },
    ],
    confirmed: { light: 5.3764, dark: 6.2794 },
  },

  /* --v5-on-accent on the primary button's resting background: 6.3896:1 in
     the light theme. The skip link reads the identical pair, so it is
     modelled separately rather than assumed. */
  "primary-button-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-page-actions"], attrs: {} },
      { tag: "button", classes: ["v5-button", "v5-button-primary"], attrs: {} },
    ],
    confirmed: { light: 6.3896, dark: null },
  },
  "skip-link-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "a", classes: ["v5-skip"], attrs: {} },
    ],
    confirmed: { light: 6.3896, dark: null },
  },

  /* The semantic chips and notices: each role on its own tinted backdrop. */
  "success-badge": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "span", classes: ["v5-badge", "v5-badge-success"], attrs: {} },
    ],
    confirmed: { light: 6.3186, dark: null },
  },
  "warning-badge": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "span", classes: ["v5-badge", "v5-badge-warning"], attrs: {} },
    ],
    confirmed: { light: 5.6619, dark: null },
  },
  "danger-badge": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "span", classes: ["v5-badge", "v5-badge-danger"], attrs: {} },
    ],
    confirmed: { light: 5.6929, dark: null },
  },
  "info-badge": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "span", classes: ["v5-badge", "v5-badge-info"], attrs: {} },
    ],
    confirmed: { light: 5.8067, dark: null },
  },
  "info-notice": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-notice"], attrs: {} },
    ],
    confirmed: { light: 5.8067, dark: null },
  },
  "success-notice": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-notice", "v5-notice-success"], attrs: {} },
    ],
    confirmed: { light: 6.3186, dark: null },
  },
  "warning-notice": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-notice", "v5-notice-warning"], attrs: {} },
    ],
    confirmed: { light: 5.6619, dark: null },
  },
  "danger-notice": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-notice", "v5-notice-danger"], attrs: {} },
    ],
    confirmed: { light: 5.6929, dark: null },
  },
  /* The validation summary paints the same danger backdrop as the danger
     notice, so it reads the same pair. */
  "validation-summary": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-form"], attrs: {} },
      { tag: "div", classes: ["v5-validation-summary"], attrs: {} },
    ],
    confirmed: { light: 5.6929, dark: null },
  },

  /* ---------------------------------------------------------------- *
   * The pairs the source computation confirmed on the stylesheet after
   * the repair above. Each chain is a real element the stylesheet selects
   * together with the backdrop its own ancestors paint, so the cascade
   * resolves the pair the renderer would produce.
   * ---------------------------------------------------------------- */

  /* --v5-muted on --v5-canvas (5.1642:1 light): the page heading
     description, the back link, an unpressed settings tab, a pending setup
     step, the login description and the review footer. */
  "page-heading-description": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "main", classes: ["v5-main"], attrs: {} },
      { tag: "div", classes: ["v5-page-heading"], attrs: {} },
      { tag: "div", classes: [], attrs: {} },
      { tag: "p", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.1642, dark: null },
  },
  "back-link-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "main", classes: ["v5-main"], attrs: {} },
      { tag: "div", classes: ["v5-page-heading"], attrs: {} },
      { tag: "div", classes: [], attrs: {} },
      { tag: "button", classes: ["v5-button", "v5-button-default", "v5-back"], attrs: {} },
    ],
    confirmed: { light: 5.1642, dark: null },
  },
  "settings-tab-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "main", classes: ["v5-main"], attrs: {} },
      { tag: "form", classes: ["v5-settings-form"], attrs: {} },
      { tag: "div", classes: ["v5-tabs"], attrs: { role: "group" } },
      { tag: "button", classes: [], attrs: { "aria-pressed": "false" } },
    ],
    confirmed: { light: 5.1642, dark: null },
  },
  "setup-step-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-setup"], attrs: {} },
      { tag: "ol", classes: ["v5-setup-steps"], attrs: {} },
      { tag: "li", classes: [], attrs: {} },
      { tag: "button", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.1642, dark: null },
  },
  "login-description": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-login"], attrs: {} },
      { tag: "div", classes: [], attrs: {} },
      { tag: "p", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.1642, dark: null },
  },
  "review-footer-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "main", classes: ["v5-main"], attrs: {} },
      { tag: "footer", classes: ["v5-review-footer"], attrs: {} },
      { tag: "span", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.1642, dark: null },
  },
  "review-footer-button-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "main", classes: ["v5-main"], attrs: {} },
      { tag: "footer", classes: ["v5-review-footer"], attrs: {} },
      { tag: "button", classes: ["v5-button", "v5-button-default"], attrs: {} },
    ],
    confirmed: { light: 5.1642, dark: null },
  },

  /* The generic --v5-muted role on --v5-subtle (4.9209:1 light, 6.6270:1
     dark): the console timestamps the subtle console block paints behind. */
  "console-time-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-console"], attrs: {} },
      { tag: "div", classes: [], attrs: {} },
      { tag: "time", classes: [], attrs: {} },
    ],
    confirmed: { light: 4.9209, dark: 6.6270 },
  },

  /* The filled danger button's own label (6.5156:1 light). White cannot
     reach the floor on the generic danger backdrop, so the button reads on
     the stronger same-hue danger role. */
  "danger-button-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "dialog", classes: ["v5-dialog"], attrs: {} },
      { tag: "footer", classes: [], attrs: {} },
      { tag: "button", classes: ["v5-button", "v5-button-danger"], attrs: {} },
    ],
    confirmed: { light: 6.5156, dark: null },
  },

  /* The filled danger button's hovered and pressed label. The generic
     `.v5-button:hover:not(:disabled)` and `.v5-button:active:not(:disabled)`
     rules outrank `.v5-button-danger`, so both states keep the generic
     --v5-subtle and --v5-accent-soft paint behind the resting label pair:
     1.1173:1 and 1.1885:1 light, 1.1388:1 and 1.4358:1 dark. The repair is
     foreground-only, so each chain is asserted against the backdrop its state
     really paints as well as against the floor. A press that is also hovered
     paints --v5-accent-soft behind the same resting label, so it records the
     pressed outcome's measurement: the pair is identical by construction, not
     separately reported. */
  "hovered-danger-button-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "dialog", classes: ["v5-dialog"], attrs: {} },
      { tag: "footer", classes: [], attrs: {} },
      {
        tag: "button",
        classes: ["v5-button", "v5-button-danger"],
        attrs: {},
        states: ["hover"],
      },
    ],
    confirmed: { light: 1.1173, dark: 1.1388 },
  },
  "pressed-danger-button-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "dialog", classes: ["v5-dialog"], attrs: {} },
      { tag: "footer", classes: [], attrs: {} },
      {
        tag: "button",
        classes: ["v5-button", "v5-button-danger"],
        attrs: {},
        states: ["active"],
      },
    ],
    confirmed: { light: 1.1885, dark: 1.4358 },
  },
  "hovered-pressed-danger-button-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "dialog", classes: ["v5-dialog"], attrs: {} },
      { tag: "footer", classes: [], attrs: {} },
      {
        tag: "button",
        classes: ["v5-button", "v5-button-danger"],
        attrs: {},
        states: ["active", "hover"],
      },
    ],
    confirmed: { light: 1.1885, dark: 1.4358 },
  },

  /* The primary button's four real cascade states. A press that is not also
     hovered is the one that measured 1.1885:1 light and 1.4229:1 dark:
     `.v5-button:active:not(:disabled)` outranks `.v5-button-primary`, so the
     generic pressed background landed behind the white label. That state
     keeps its accent-soft background and reads from the accent-soft role. A
     press that is also hovered keeps painting --v5-accent-hover, because
     `.v5-button-primary:hover:not(:disabled)` has the same specificity as the
     generic pressed rule and comes later, so it keeps the white on-accent
     label. The four chains are asserted against the backdrop each one really
     paints as well as against the floor. */
  "hovered-primary-button-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-page-actions"], attrs: {} },
      {
        tag: "button",
        classes: ["v5-button", "v5-button-primary"],
        attrs: {},
        states: ["hover"],
      },
    ],
    confirmed: { light: null, dark: null },
  },
  "pressed-primary-button-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-page-actions"], attrs: {} },
      {
        tag: "button",
        classes: ["v5-button", "v5-button-primary"],
        attrs: {},
        states: ["active"],
      },
    ],
    confirmed: { light: 1.1885, dark: 1.4229 },
  },
  "hovered-pressed-primary-button-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-page-actions"], attrs: {} },
      {
        tag: "button",
        classes: ["v5-button", "v5-button-primary"],
        attrs: {},
        states: ["active", "hover"],
      },
    ],
    confirmed: { light: null, dark: null },
  },

  /* --v5-accent on --v5-canvas (6.0016:1 light) and on --v5-surface
     (6.3896:1 light): the pressed section tab, in the settings form that
     paints no backdrop and in the endpoint panel that paints a surface. */
  "pressed-tab-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "main", classes: ["v5-main"], attrs: {} },
      { tag: "form", classes: ["v5-settings-form"], attrs: {} },
      { tag: "div", classes: ["v5-tabs"], attrs: { role: "group" } },
      { tag: "button", classes: [], attrs: { "aria-pressed": "true" } },
    ],
    confirmed: { light: 6.0016, dark: null },
  },
  "panel-pressed-tab-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-tabs"], attrs: {} },
      { tag: "button", classes: [], attrs: { "aria-pressed": "true" } },
    ],
    confirmed: { light: 6.3896, dark: null },
  },

  /* --v5-accent on --v5-surface (6.3896:1 light) and on --v5-subtle
     (5.7188:1 light): the chat message author label, on the assistant bubble
     and on the user bubble. */
  "chat-author-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-playground"], attrs: {} },
      { tag: "section", classes: [], attrs: {} },
      { tag: "div", classes: ["v5-chat-messages"], attrs: {} },
      { tag: "article", classes: ["v5-message-assistant"], attrs: {} },
      { tag: "strong", classes: [], attrs: {} },
    ],
    confirmed: { light: 6.3896, dark: null },
  },
  "user-chat-author-label": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-playground"], attrs: {} },
      { tag: "section", classes: [], attrs: {} },
      { tag: "div", classes: ["v5-chat-messages"], attrs: {} },
      { tag: "article", classes: ["v5-message-user"], attrs: {} },
      { tag: "strong", classes: [], attrs: {} },
    ],
    confirmed: { light: 5.7188, dark: null },
  },

  /* --v5-danger on --v5-surface (6.5156:1 light), on --v5-canvas
     (6.1200:1 light) and on --v5-subtle (5.8316:1 light): the inline error
     text. The chat composer renders its failure on the playground's surface,
     and the copy button renders its failure inside the subtle endpoint block.
     No current archive markup places an error message directly on the
     canvas, so that chain asserts the pair the `.v5-error-text` role would
     produce there rather than a rendered node. */
  "chat-composer-error-text": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-playground"], attrs: {} },
      { tag: "section", classes: [], attrs: {} },
      { tag: "form", classes: ["v5-chat-composer"], attrs: {} },
      { tag: "p", classes: ["v5-error-text"], attrs: { role: "alert" } },
    ],
    confirmed: { light: 6.5156, dark: null },
  },
  "canvas-error-text": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "main", classes: ["v5-main"], attrs: {} },
      { tag: "p", classes: ["v5-error-text"], attrs: { role: "alert" } },
    ],
    confirmed: { light: 6.1200, dark: null },
  },
  "endpoint-copy-error-text": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-panel"], attrs: {} },
      { tag: "div", classes: ["v5-endpoint"], attrs: {} },
      { tag: "span", classes: ["v5-error-text"], attrs: { role: "alert" } },
    ],
    confirmed: { light: 5.8316, dark: null },
  },
  /* The login form's field error is the one rendered node where the error
     class did not decide the colour: `.v5-login p` (0,1,1) outranked
     `.v5-error-text` (0,1,0), so the message read the generic muted role on
     the form's surface (5.4981:1 light) instead of its authored danger
     foreground. The error role now wins for that paragraph, so the chain reads
     --v5-on-danger-bg on the surface the form paints. The chain is kept so
     that rendering stays guarded, and the recorded measurement is the muted
     pair the node used to read. */
  "login-field-error-text": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "div", classes: ["v5-login"], attrs: {} },
      { tag: "form", classes: [], attrs: {} },
      { tag: "div", classes: ["v5-field"], attrs: {} },
      { tag: "p", classes: ["v5-error-text"], attrs: {} },
    ],
    confirmed: { light: 5.4981, dark: null },
  },
};

/* ------------------------------------------------------------------ *
 * The hovered rail caption.
 *
 * The profile caption is a `small` inside a rail entry. `.v5-sidebar small`
 * (0,1,1) gives it the rail reading role, while `.v5-nav-item:hover` (0,2,0)
 * repaints the entry's own backdrop with --v5-subtle. The caption's
 * foreground therefore sits on a backdrop the rail role was never tuned for:
 * 6.6270:1 in the dark theme, below the enhanced floor. The repair is
 * foreground-only, so the hovered caption reads from the subtle role that
 * backdrop belongs to and every background stays as it was.
 *
 * The chain is the real markup the AdminReview sidebar renders
 * (`aside.v5-sidebar > div.v5-sidebar-bottom > button.v5-nav-item > span >
 * small`), so the cascade resolves the pair the renderer would produce. The
 * mobile navigation drawer renders the same caption with no `.v5-sidebar`
 * ancestor, so `.v5-sidebar small` never applies there and the caption
 * inherits the entry's own hover foreground; that node is already guarded by
 * `drawer-nav-caption` and is deliberately not modelled a second time.
 * ------------------------------------------------------------------ */

const HOVERED_CAPTION_SURFACES = {
  "hovered-rail-profile-caption": {
    chain: (theme) => [
      ROOT(theme),
      { tag: "aside", classes: ["v5-sidebar"], attrs: {} },
      { tag: "div", classes: ["v5-sidebar-bottom"], attrs: {} },
      { tag: "button", classes: ["v5-nav-item"], attrs: {}, states: ["hover"] },
      { tag: "span", classes: [], attrs: {} },
      { tag: "small", classes: [], attrs: {} },
    ],
    confirmed: { light: null, dark: 6.6270 },
  },
};

/** The real element each hovered caption chain above models. */
const HOVERED_CAPTION_NODES = [
  {
    target: ".v5-sidebar .v5-sidebar-bottom > button.v5-nav-item:hover > span > small",
    surface: "hovered-rail-profile-caption",
  },
];

/**
 * Every remaining node, mapped onto the surface that owns it. The targets
 * name the real element the stylesheet selects, so a surface nothing points
 * at cannot silently stop being guarded.
 */
const REMAINING_NODES = [
  { target: '.v5-sidebar button.v5-nav-item:not([aria-current]) > span', surface: "inactive-rail-item" },
  { target: ".v5-sidebar button.v5-nav-group", surface: "inactive-rail-group" },
  { target: ".v5-brand > span > small", surface: "rail-brand-caption" },
  { target: ".v5-sidebar-bottom > button.v5-nav-item > span > small", surface: "rail-profile-caption" },
  { target: ".v5-panel-heading > div > p", surface: "panel-description" },
  { target: ".v5-field > p.v5-muted", surface: "field-hint" },
  { target: ".v5-switch-row label > small", surface: "switch-row-caption" },
  { target: ".v5-table-toolbar > span.v5-muted", surface: "table-toolbar-count" },
  { target: "tbody tr > td > small", surface: "table-cell-caption" },
  { target: "tbody tr > td.v5-numeric.v5-muted", surface: "table-cell-muted" },
  { target: ".v5-pagination", surface: "pagination" },
  { target: ".v5-key-value > dt", surface: "key-value-term" },
  { target: ".v5-summary-strip > div > span", surface: "summary-strip-label" },
  { target: ".v5-summary-strip > div > small", surface: "summary-strip-caption" },
  { target: ".v5-nav-item > span.v5-nav-count", surface: "nav-count-chip" },
  { target: ".v5-topbar .v5-breadcrumb", surface: "topbar-breadcrumb" },
  { target: ".v5-dialog header > div > p", surface: "dialog-description" },
  { target: ".v5-save-bar > span", surface: "save-bar-status" },
  { target: ".v5-empty > p", surface: "empty-description" },
  { target: ".v5-empty > .v5-empty-icon", surface: "empty-icon" },
  { target: ".v5-table-toolbar > label.v5-search-field", surface: "search-field" },
  { target: ".v5-chart-plot > .v5-chart-yaxis", surface: "chart-axis" },
  { target: ".v5-budget > p.v5-muted", surface: "budget-caption" },
  { target: ".v5-widget-actions > button.v5-drag-handle", surface: "drag-handle" },
  { target: ".v5-provider-tile > span > small", surface: "provider-tile-caption" },
  { target: ".v5-health-list > div > div > small", surface: "health-list-caption" },
  { target: ".v5-capacity-list > div > p", surface: "capacity-copy" },
  { target: ".v5-route-preview > div > div > p", surface: "route-preview-copy" },
  { target: ".v5-route-chain li > span.v5-step-number", surface: "step-number" },
  { target: ".v5-event-list li > span:last-child", surface: "event-list-value" },
  { target: ".v5-chat-messages > .v5-chat-intro", surface: "chat-intro" },
  { target: ".v5-chat-composer > div > span.v5-muted", surface: "chat-composer-caption" },
  { target: ".v5-drawer .v5-sidebar-bottom > button.v5-nav-item > span > small", surface: "drawer-nav-caption" },
  { target: 'tbody tr:hover > td.v5-numeric.v5-muted', surface: "hovered-row-muted-cell" },
  { target: "tbody tr:hover > td > small", surface: "hovered-row-caption" },
  { target: 'tr[data-selected="true"] > td.v5-numeric.v5-muted', surface: "selected-row-muted-cell" },
  { target: 'tr[data-selected="true"] > td > small', surface: "selected-row-caption" },
  { target: ".v5-command-results > button:hover > span > small", surface: "hovered-command-result-caption" },
  { target: ".v5-selection-bar", surface: "selection-bar" },
  { target: '.v5-setup-steps button[aria-current="step"]', surface: "current-setup-step" },
  { target: "tbody tr:hover > td > button.v5-row-link:hover", surface: "hovered-row-link" },
  { target: "button.v5-button-primary", surface: "primary-button-label" },
  { target: "a.v5-skip", surface: "skip-link-label" },
  { target: ".v5-badge-success", surface: "success-badge" },
  { target: ".v5-badge-warning", surface: "warning-badge" },
  { target: ".v5-badge-danger", surface: "danger-badge" },
  { target: ".v5-badge-info", surface: "info-badge" },
  { target: ".v5-notice", surface: "info-notice" },
  { target: ".v5-notice-success", surface: "success-notice" },
  { target: ".v5-notice-warning", surface: "warning-notice" },
  { target: ".v5-notice-danger", surface: "danger-notice" },
  { target: ".v5-validation-summary", surface: "validation-summary" },
  { target: ".v5-main .v5-page-heading > div > p", surface: "page-heading-description" },
  { target: ".v5-page-heading button.v5-back", surface: "back-link-label" },
  { target: '.v5-settings-form .v5-tabs > button[aria-pressed="false"]', surface: "settings-tab-label" },
  { target: ".v5-setup-steps > li > button:not([aria-current])", surface: "setup-step-label" },
  { target: ".v5-login > div > p", surface: "login-description" },
  { target: ".v5-review-footer > span", surface: "review-footer-label" },
  { target: ".v5-review-footer > button.v5-button", surface: "review-footer-button-label" },
  { target: ".v5-console > div > time", surface: "console-time-label" },
  { target: "button.v5-button-danger", surface: "danger-button-label" },
  { target: "button.v5-button-danger:hover", surface: "hovered-danger-button-label" },
  { target: "button.v5-button-danger:active", surface: "pressed-danger-button-label" },
  {
    target: "button.v5-button-danger:hover:active",
    surface: "hovered-pressed-danger-button-label",
  },
  { target: "button.v5-button-primary:hover", surface: "hovered-primary-button-label" },
  { target: "button.v5-button-primary:active", surface: "pressed-primary-button-label" },
  {
    target: "button.v5-button-primary:hover:active",
    surface: "hovered-pressed-primary-button-label",
  },
  {
    target: '.v5-settings-form .v5-tabs > button[aria-pressed="true"]',
    surface: "pressed-tab-label",
  },
  { target: '.v5-panel .v5-tabs > button[aria-pressed="true"]', surface: "panel-pressed-tab-label" },
  { target: ".v5-chat-messages > article.v5-message-assistant > strong", surface: "chat-author-label" },
  { target: ".v5-chat-messages > article.v5-message-user > strong", surface: "user-chat-author-label" },
  { target: ".v5-chat-composer > p.v5-error-text", surface: "chat-composer-error-text" },
  { target: ".v5-main > p.v5-error-text", surface: "canvas-error-text" },
  { target: ".v5-endpoint > span.v5-error-text", surface: "endpoint-copy-error-text" },
  { target: ".v5-login form .v5-field > p.v5-error-text", surface: "login-field-error-text" },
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

  it("covers every remaining node the source computation confirmed", () => {
    expect(REMAINING_NODES).toHaveLength(75);
    for (const node of REMAINING_NODES) {
      expect(REMAINING_SURFACES[node.surface], `no surface models ${node.target}`).toBeDefined();
    }
    // A surface nothing points at would silently stop being guarded.
    const covered = new Set(REMAINING_NODES.map((node) => node.surface));
    expect([...Object.keys(REMAINING_SURFACES)].filter((name) => !covered.has(name))).toEqual([]);
  });

  it.each(["light", "dark"])(
    "keeps every remaining %s reading pair at or above 7:1",
    (theme) => {
      const failures = [];
      for (const [name, surface] of Object.entries(REMAINING_SURFACES)) {
        const result = measure(surface, theme);
        if (!result) {
          failures.push(`${theme} ${name}: foreground or backdrop is not measurable`);
          continue;
        }
        if (result.ratio < ENHANCED_FLOOR) {
          failures.push(
            `${theme} ${name}: ${result.ratio.toFixed(2)}:1 `
            + `(${toHex(result.foreground.color)} on ${toHex(result.backdrop.color)}; `
            + `foreground ${result.foreground.rule} on backdrop ${result.backdrop.rule})`,
          );
        }
      }
      expect(
        failures,
        `Remaining surfaces below ${ENHANCED_FLOOR}:1:\n${failures.join("\n")}`,
      ).toEqual([]);
    },
  );

  /* The backdrop each primary button state really paints. A press that is
     not hovered keeps the generic accent-soft background, and a press that is
     also hovered keeps accent-hover, because the hover rule has the same
     specificity as the generic pressed rule and comes later. Pinning the
     resolved backdrop stops a foreground repair from silently changing which
     paint a state uses. */
  const PRIMARY_STATE_BACKDROPS = [
    { surface: "primary-button-label", backdrop: "--v5-accent-strong" },
    { surface: "hovered-primary-button-label", backdrop: "--v5-accent-hover" },
    { surface: "pressed-primary-button-label", backdrop: "--v5-accent-soft" },
    { surface: "hovered-pressed-primary-button-label", backdrop: "--v5-accent-hover" },
  ];

  it.each(["light", "dark"])(
    "keeps the primary button's four %s states on the backdrop each one paints",
    (theme) => {
      const tokens = themeTokens(theme);
      const failures = [];
      for (const state of PRIMARY_STATE_BACKDROPS) {
        const surface = REMAINING_SURFACES[state.surface];
        const result = measure(surface, theme);
        if (!result) {
          failures.push(`${theme} ${state.surface}: not measurable`);
          continue;
        }
        const expected = parseColor(resolveTokens(`var(${state.backdrop})`, tokens));
        if (toHex(result.backdrop.color) !== toHex(expected)) {
          failures.push(
            `${theme} ${state.surface}: backdrop ${toHex(result.backdrop.color)} `
            + `from ${result.backdrop.rule}, expected ${state.backdrop} `
            + `${toHex(expected)}`,
          );
        }
      }
      expect(failures, `Primary states on the wrong backdrop:\n${failures.join("\n")}`).toEqual([]);
    },
  );

  /* The backdrop each danger button state really paints. The generic hover and
     pressed rules outrank `.v5-button-danger`, so the interaction states keep
     the neutral and accent-soft paint and the repair is foreground-only.
     Pinning the resolved backdrop stops a foreground repair from silently
     changing which paint a state uses, and pins the resting fill to the
     unchanged --v5-on-danger-bg role. A press that is also hovered keeps
     --v5-accent-soft, because the generic pressed rule has the same
     specificity as the generic hover rule and comes later. */
  const DANGER_STATE_BACKDROPS = [
    { surface: "danger-button-label", backdrop: "--v5-on-danger-bg" },
    { surface: "hovered-danger-button-label", backdrop: "--v5-subtle" },
    { surface: "pressed-danger-button-label", backdrop: "--v5-accent-soft" },
    { surface: "hovered-pressed-danger-button-label", backdrop: "--v5-accent-soft" },
  ];

  it.each(["light", "dark"])(
    "keeps the danger button's four %s states on the backdrop each one paints",
    (theme) => {
      const tokens = themeTokens(theme);
      const failures = [];
      for (const state of DANGER_STATE_BACKDROPS) {
        const surface = REMAINING_SURFACES[state.surface];
        const result = measure(surface, theme);
        if (!result) {
          failures.push(`${theme} ${state.surface}: not measurable`);
          continue;
        }
        const expected = parseColor(resolveTokens(`var(${state.backdrop})`, tokens));
        if (toHex(result.backdrop.color) !== toHex(expected)) {
          failures.push(
            `${theme} ${state.surface}: backdrop ${toHex(result.backdrop.color)} `
            + `from ${result.backdrop.rule}, expected ${state.backdrop} `
            + `${toHex(expected)}`,
          );
        }
      }
      expect(failures, `Danger states on the wrong backdrop:\n${failures.join("\n")}`).toEqual([]);
    },
  );

  /* The danger interaction label must read the danger reading role the
     stylesheet publishes for those surfaces, and the resting label must not:
     the repair is confined to the hovered and pressed states. Both are checked
     against the role the stylesheet resolves for the theme, not against a
     copied palette value. */
  it.each(["light", "dark"])(
    "reads the hovered and pressed danger %s label from the danger reading role",
    (theme) => {
      const tokens = themeTokens(theme);
      const expected = parseColor(resolveTokens("var(--v5-danger-reading)", tokens));
      const failures = [];
      for (const name of [
        "hovered-danger-button-label",
        "pressed-danger-button-label",
        "hovered-pressed-danger-button-label",
      ]) {
        const result = measure(REMAINING_SURFACES[name], theme);
        if (!result) {
          failures.push(`${theme} ${name}: not measurable`);
          continue;
        }
        if (toHex(result.foreground.color) !== toHex(expected)) {
          failures.push(
            `${theme} ${name}: foreground ${toHex(result.foreground.color)} from `
            + `${result.foreground.rule}, expected --v5-danger-reading ${toHex(expected)}`,
          );
        }
        if (result.ratio < ENHANCED_FLOOR) {
          failures.push(`${theme} ${name}: ${result.ratio.toFixed(2)}:1 is below the floor`);
        }
      }
      // The resting label keeps its own pair, so the resting paint is unchanged.
      const resting = measure(REMAINING_SURFACES["danger-button-label"], theme);
      if (!resting) {
        failures.push(`${theme} danger-button-label: not measurable`);
      } else if (toHex(resting.foreground.color) === toHex(expected)) {
        failures.push(
          `${theme} danger-button-label: resting foreground took the interaction `
          + `reading role ${toHex(expected)}`,
        );
      }
      expect(failures, `Danger interaction label on the wrong role:\n${failures.join("\n")}`)
        .toEqual([]);
    },
  );

  /* The login field error must read the same error role every other
     `.v5-error-text` node reads, rather than the generic muted role that
     `.v5-login p` used to win with. Checked against the role the stylesheet
     resolves for the theme, not against a copied palette value. */
  it.each(["light", "dark"])(
    "reads the login field error %s paragraph from the error text role",
    (theme) => {
      const tokens = themeTokens(theme);
      const expected = parseColor(resolveTokens("var(--v5-on-danger-bg)", tokens));
      const muted = parseColor(resolveTokens("var(--v5-muted)", tokens));
      const result = measure(REMAINING_SURFACES["login-field-error-text"], theme);
      expect(result, `${theme} login field error is not measurable`).not.toBeNull();
      expect(
        toHex(result.foreground.color),
        `${theme} login field error reads ${result.foreground.rule}`,
      ).toBe(toHex(expected));
      expect(toHex(result.foreground.color)).not.toBe(toHex(muted));
      expect(result.ratio, `${theme} login field error ratio`).toBeGreaterThanOrEqual(
        ENHANCED_FLOOR,
      );
    },
  );

  it("improves every remaining pair the source computation measured below the floor", () => {
    const failures = [];
    for (const [name, surface] of Object.entries(REMAINING_SURFACES)) {
      for (const theme of ["light", "dark"]) {
        const confirmed = surface.confirmed[theme];
        // null means the pair already cleared the floor in that theme, so
        // there is no measurement to improve on.
        if (confirmed === null) continue;
        const result = measure(surface, theme);
        if (!result) {
          failures.push(`${theme} ${name}: not measurable`);
          continue;
        }
        // The source computation printed the ratio truncated to two decimals,
        // so compare the truncated value against the printed one: the surface
        // must now measure strictly above what was recorded.
        const truncated = Math.floor(result.ratio * 100) / 100;
        if (truncated <= confirmed) {
          failures.push(
            `${theme} ${name}: ${truncated.toFixed(2)}:1 did not improve on the measured `
            + `${confirmed.toFixed(4)}:1`,
          );
        }
      }
    }
    expect(failures, `Surfaces that did not improve:\n${failures.join("\n")}`).toEqual([]);
  });

  it("resolves every remaining surface to solid colours in both themes", () => {
    const failures = [];
    for (const [name, surface] of Object.entries(REMAINING_SURFACES)) {
      for (const theme of ["light", "dark"]) {
        const result = measure(surface, theme);
        if (!result) {
          failures.push(`${theme} ${name}: not measurable`);
          continue;
        }
        if (result.foreground.color.a !== 1) failures.push(`${theme} ${name}: translucent foreground`);
        if (result.backdrop.color.a !== 1) failures.push(`${theme} ${name}: translucent backdrop`);
      }
    }
    expect(failures, `Surfaces that are not solid:\n${failures.join("\n")}`).toEqual([]);
  });

  it("covers every hovered rail caption node", () => {
    expect(HOVERED_CAPTION_NODES).toHaveLength(1);
    for (const node of HOVERED_CAPTION_NODES) {
      expect(
        HOVERED_CAPTION_SURFACES[node.surface],
        `no surface models ${node.target}`,
      ).toBeDefined();
    }
    // A surface nothing points at would silently stop being guarded.
    const covered = new Set(HOVERED_CAPTION_NODES.map((node) => node.surface));
    expect(
      [...Object.keys(HOVERED_CAPTION_SURFACES)].filter((name) => !covered.has(name)),
    ).toEqual([]);
  });

  it.each(["light", "dark"])(
    "keeps every hovered rail %s caption at or above 7:1",
    (theme) => {
      const failures = [];
      for (const [name, surface] of Object.entries(HOVERED_CAPTION_SURFACES)) {
        const result = measure(surface, theme);
        if (!result) {
          failures.push(`${theme} ${name}: foreground or backdrop is not measurable`);
          continue;
        }
        if (result.ratio < ENHANCED_FLOOR) {
          failures.push(
            `${theme} ${name}: ${result.ratio.toFixed(2)}:1 `
            + `(${toHex(result.foreground.color)} on ${toHex(result.backdrop.color)}; `
            + `foreground ${result.foreground.rule} on backdrop ${result.backdrop.rule})`,
          );
        }
      }
      expect(failures, `Hovered captions below ${ENHANCED_FLOOR}:1:\n${failures.join("\n")}`).toEqual([]);
    },
  );

  /* The hovered caption must read the subtle role the stylesheet publishes for
     the backdrop its hovered parent paints, and the resting caption must not:
     the repair is confined to the hover state. Both are checked against the
     role the stylesheet resolves for the theme, not against a copied palette
     value, and the hovered backdrop is pinned so a foreground repair cannot
     silently change which paint the state uses. */
  it.each(["light", "dark"])(
    "reads the hovered rail %s caption from the subtle role and keeps the resting caption on the rail role",
    (theme) => {
      const tokens = themeTokens(theme);
      const expected = parseColor(resolveTokens("var(--v5-on-subtle)", tokens));
      const rail = parseColor(resolveTokens("var(--v5-on-rail)", tokens));
      const backdrop = parseColor(resolveTokens("var(--v5-subtle)", tokens));
      const failures = [];
      for (const name of Object.keys(HOVERED_CAPTION_SURFACES)) {
        const result = measure(HOVERED_CAPTION_SURFACES[name], theme);
        if (!result) {
          failures.push(`${theme} ${name}: not measurable`);
          continue;
        }
        if (toHex(result.foreground.color) !== toHex(expected)) {
          failures.push(
            `${theme} ${name}: foreground ${toHex(result.foreground.color)} from `
            + `${result.foreground.rule}, expected --v5-on-subtle ${toHex(expected)}`,
          );
        }
        if (toHex(result.backdrop.color) !== toHex(backdrop)) {
          failures.push(
            `${theme} ${name}: backdrop ${toHex(result.backdrop.color)} from `
            + `${result.backdrop.rule}, expected --v5-subtle ${toHex(backdrop)}`,
          );
        }
        if (result.ratio < ENHANCED_FLOOR) {
          failures.push(`${theme} ${name}: ${result.ratio.toFixed(2)}:1 is below the floor`);
        }
      }
      // The resting caption keeps its own pair, so the resting paint is unchanged.
      const resting = measure(REMAINING_SURFACES["rail-profile-caption"], theme);
      if (!resting) {
        failures.push(`${theme} rail-profile-caption: not measurable`);
      } else if (toHex(resting.foreground.color) !== toHex(rail)) {
        failures.push(
          `${theme} rail-profile-caption: resting foreground `
          + `${toHex(resting.foreground.color)} from ${resting.foreground.rule}, `
          + `expected --v5-on-rail ${toHex(rail)}`,
        );
      }
      expect(failures, `Hovered caption on the wrong role:\n${failures.join("\n")}`).toEqual([]);
    },
  );

  it("improves every hovered rail caption the source computation measured below the floor", () => {
    const failures = [];
    for (const [name, surface] of Object.entries(HOVERED_CAPTION_SURFACES)) {
      for (const theme of ["light", "dark"]) {
        const confirmed = surface.confirmed[theme];
        // null means the pair already cleared the floor in that theme, so
        // there is no measurement to improve on.
        if (confirmed === null) continue;
        const result = measure(surface, theme);
        if (!result) {
          failures.push(`${theme} ${name}: not measurable`);
          continue;
        }
        // The source computation printed the ratio truncated to two decimals,
        // so compare the truncated value against the printed one: the surface
        // must now measure strictly above what was recorded.
        const truncated = Math.floor(result.ratio * 100) / 100;
        if (truncated <= confirmed) {
          failures.push(
            `${theme} ${name}: ${truncated.toFixed(2)}:1 did not improve on the measured `
            + `${confirmed.toFixed(4)}:1`,
          );
        }
      }
    }
    expect(failures, `Hovered captions that did not improve:\n${failures.join("\n")}`).toEqual([]);
  });

  it("resolves every hovered rail caption to solid colours in both themes", () => {
    const failures = [];
    for (const [name, surface] of Object.entries(HOVERED_CAPTION_SURFACES)) {
      for (const theme of ["light", "dark"]) {
        const result = measure(surface, theme);
        if (!result) {
          failures.push(`${theme} ${name}: not measurable`);
          continue;
        }
        if (result.foreground.color.a !== 1) failures.push(`${theme} ${name}: translucent foreground`);
        if (result.backdrop.color.a !== 1) failures.push(`${theme} ${name}: translucent backdrop`);
      }
    }
    expect(failures, `Hovered captions that are not solid:\n${failures.join("\n")}`).toEqual([]);
  });
});
