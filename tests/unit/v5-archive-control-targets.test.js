// @vitest-environment happy-dom
/**
 * Target-size regression for the v5 archive widget that the browser sweep
 * measured as failing.
 *
 * Provenance: the QA receipt for the dark desktop run of
 * `archive-rejected-v5-prototype-start-here--edit-and-save-widget` reported 53
 * of 55 measured controls below the 44x44 floor. The receipt recorded the
 * rendered rectangles: rail group headers 207x34.5, rail entries 207x38, the
 * workspace picker 164.67x34, the command trigger 198.69x35, the topbar icon
 * buttons 34x34, the avatar control 30x30, the page-action buttons 125.31x34
 * and 178.53x34, the segmented options 28 high, the table search field
 * 477.94x34, the status filter 109x36, the sort header buttons 15 high, the row
 * links 16.5 high, the row inspect buttons 26x26, the page-size select 49x28,
 * the next-page button 34x34, the footer button 93.31x34 and the skip link
 * 138.8x43.5.
 *
 * This test does not replay a browser and it does not measure layout. It
 * renders the real producer (`AdminReview`, the component that story renders),
 * reads the real element chains out of that DOM, resolves the real cascade of
 * the real stylesheet for each chain, and asserts the declaration floor the
 * browser is bound by: a resolved `min-height`/`height` and `min-width`/
 * `width` of at least 44px on the control's own border box, with no
 * `max-height`/`max-width` below that floor and with nothing in the chain
 * hiding the control. Changing a rule, a selector, or the markup the selector
 * reaches changes the computed floor and fails here.
 *
 * Both axes are required from the source. A control whose width happens to be
 * large because of its container (`width: 100%` on a rail entry, `width: auto`
 * on a select) does not clear the floor here: the producer has to declare the
 * floor on the axis it is responsible for, so the assertion does not waive an
 * axis on the strength of a rendered rectangle. Every measured surface
 * therefore declares a px floor on both axes.
 *
 * The original-source block re-runs the same measurement against the stylesheet
 * with every repaired declaration reverted to the value it had before the
 * repair, and asserts each measured control is below the floor again. That is
 * what proves these assertions detect the defect rather than restate a
 * constant.
 *
 * Documented limitations:
 * - The floor is computed from declarations, so it is a lower bound the source
 *   guarantees, never the rendered rectangle. A control whose own content is
 *   already taller than its declared floor (the two-line rail profile entry,
 *   which the browser measured at 52.5px against a 38px floor) is not modelled,
 *   so such a control is excluded from the original-source assertion.
 * - The reader resolves plain rules and `@media` width queries. It does not
 *   model `prefers-reduced-motion`, which the runtime does not emulate and
 *   which declares no size.
 * - Clipping by a scrollport (`overflow: auto` on the rail and the table
 *   scroller), hit-testing at the centre of the visible rectangle, and the
 *   final rendered geometry cannot be settled here. Only a browser can prove
 *   those, and this test does not claim to.
 * - The skip link is measured by the runtime before it focuses the control, so
 *   the receipt's `y: -80` is a pre-focus rectangle. This test asserts the
 *   link keeps its off-screen resting position and its `:focus` offset, and
 *   that its box clears the floor; it does not assert that the link is
 *   permanently visible.
 * - The edit-mode widget actions are not part of that receipt: no browser
 *   measurement covers them. They are asserted from the declared floor only,
 *   so their rendered geometry at any width is still owed to a browser.
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import AdminReview from "../../src/shared/ui/v5/AdminReview.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/** The binding interactive target floor, in CSS pixels. */
const FLOOR = 44;

/** The viewport widths the sweep measures: a desktop and a mobile bucket. */
const DESKTOP_WIDTH = 1440;
const MOBILE_WIDTH = 390;

// The happy-dom environment installs its own global `URL`, so the stylesheet
// path is resolved from the module path directly rather than through `new URL`.
const cssPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../src/shared/ui/v5/v5.css",
);
const css = readFileSync(cssPath, "utf8");

/* ------------------------------------------------------------------ *
 * A small CSS reader: real rules, real cascade, real specificity.
 * ------------------------------------------------------------------ */

/** Remove comments so they are never read as declarations. */
function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "");
}

/** Split a declaration block into ordered { property, value, important }. */
function parseDeclarations(body) {
  return body
    .split(";")
    .map((part) => {
      const colon = part.indexOf(":");
      if (colon === -1) return null;
      const property = part.slice(0, colon).trim().toLowerCase();
      const raw = part.slice(colon + 1).trim();
      if (!property || !raw) return null;
      const important = /!important\s*$/i.test(raw);
      const value = raw.replace(/\s*!important\s*$/i, "").trim();
      return value ? { property, value, important } : null;
    })
    .filter(Boolean);
}

/** Normalise an at-rule prelude so entries can name it stably. */
function normalizeMedia(prelude) {
  return prelude === null
    ? null
    : prelude.replace(/^@media\s*/i, "").replace(/\s+/g, " ").trim();
}

/**
 * Parse every style rule in document order, keeping the `@media` prelude a rule
 * was nested in. `@keyframes` and other non-media at-rules contribute no style
 * rule and are skipped.
 */
function parseRules(source) {
  const text = stripComments(source);
  const rules = [];
  let order = 0;
  const walk = (start, end, media) => {
    let cursor = start;
    while (cursor < end) {
      const open = text.indexOf("{", cursor);
      if (open === -1 || open >= end) break;
      const prelude = text.slice(cursor, open).trim();
      let depth = 1;
      let close = open + 1;
      while (close < end && depth > 0) {
        if (text[close] === "{") depth += 1;
        else if (text[close] === "}") depth -= 1;
        close += 1;
      }
      if (prelude.startsWith("@")) {
        if (/^@media\b/i.test(prelude)) walk(open + 1, close - 1, normalizeMedia(prelude));
      } else {
        rules.push({
          selectors: prelude
            .split(",")
            .map((part) => part.trim())
            .filter(Boolean),
          declarations: parseDeclarations(text.slice(open + 1, close - 1)),
          order: order++,
          media,
        });
      }
      cursor = close;
    }
  };
  walk(0, text.length, null);
  return rules;
}

/**
 * Does an `@media` prelude apply at this viewport width? Only `max-width`
 * queries are evaluated: the runtime does not emulate a reduced-motion
 * preference, and that query declares no size anyway.
 */
function mediaApplies(prelude, width) {
  if (prelude === null) return true;
  const max = /\(\s*max-width\s*:\s*(\d+)px\s*\)/.exec(prelude);
  if (!max) return false;
  return width <= Number(max[1]);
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
 * Parse a full selector into compounds plus the combinator linking each to the
 * one before it (`null` for the first).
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

const selectorCache = new Map();

/** Parse a selector once; the cache keeps the cascade cheap to run. */
function cachedSelector(selector) {
  if (!selectorCache.has(selector)) {
    selectorCache.set(selector, parseSelector(selector));
  }
  return selectorCache.get(selector);
}

/** The declaration that wins for `property` on one element chain. */
function winningDeclaration(chain, property, rules) {
  let winner = null;
  for (const rule of rules) {
    for (const selector of rule.selectors) {
      const parts = cachedSelector(selector);
      if (!parts) continue;
      if (!selectorMatches(parts, chain)) continue;
      const declaration = rule.declarations.find((entry) => entry.property === property);
      if (!declaration) continue;
      const specificity = selectorSpecificity(parts);
      const rank = { important: declaration.important, specificity, order: rule.order };
      if (
        !winner
        || (rank.important && !winner.rank.important)
        || (rank.important === winner.rank.important
          && (rank.specificity > winner.rank.specificity
            || (rank.specificity === winner.rank.specificity && rank.order > winner.rank.order)))
      ) {
        winner = { value: declaration.value, selector, rank };
      }
    }
  }
  return winner;
}

/* ------------------------------------------------------------------ *
 * The target-size model.
 * ------------------------------------------------------------------ */

/** A `<length>` in CSS pixels, or null for any other value. */
function pixels(value) {
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec((value ?? "").trim());
  return match ? Number(match[1]) : null;
}

/** The real element chain for a rendered node, root first. */
function chainOf(element, states = []) {
  const chain = [];
  for (let node = element; node && node.nodeType === 1; node = node.parentElement) {
    chain.unshift({
      tag: node.tagName.toLowerCase(),
      id: node.id || null,
      classes: [...node.classList],
      attrs: Object.fromEntries(
        [...node.attributes].map((attribute) => [
          attribute.name.toLowerCase(),
          attribute.value,
        ]),
      ),
      states: [],
    });
  }
  // Pseudo-classes describe the measured control only, never its ancestors.
  if (chain.length) chain[chain.length - 1].states = states;
  return chain;
}

/**
 * The floor the resolved declarations bind this element's border box to. A
 * declared `min-*` always wins over a smaller declared size, so the larger of
 * the two is the guaranteed box; a percentage or keyword contributes no floor.
 */
function boxFloor(chain, rules) {
  const read = (property) => {
    const winner = winningDeclaration(chain, property, rules);
    return winner ? pixels(winner.value) : null;
  };
  const declared = {
    minHeight: read("min-height"),
    height: read("height"),
    minWidth: read("min-width"),
    width: read("width"),
    maxHeight: read("max-height"),
    maxWidth: read("max-width"),
  };
  return {
    ...declared,
    height: Math.max(declared.minHeight ?? 0, declared.height ?? 0),
    width: Math.max(declared.minWidth ?? 0, declared.width ?? 0),
  };
}

/** Is this element painted at all, at this viewport width? */
function isPainted(chain, rules) {
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const prefix = chain.slice(0, index + 1);
    const display = winningDeclaration(prefix, "display", rules)?.value;
    if (display === "none") return false;
    const visibility = winningDeclaration(prefix, "visibility", rules)?.value;
    if (visibility === "hidden" || visibility === "collapse") return false;
  }
  return true;
}

/**
 * Why this element misses the floor, or null when it clears it. A control that
 * is not painted at this width is not measured by the runtime at all, so it is
 * reported as `notMeasured` rather than as a pass or a failure.
 */
function missReason(chain, rules) {
  if (!isPainted(chain, rules)) return "notMeasured";
  const box = boxFloor(chain, rules);
  const pointerEvents = winningDeclaration(chain, "pointer-events", rules)?.value;
  if (pointerEvents === "none") return "pointer-events: none";
  if (box.height < FLOOR) return `height floor ${box.height}px`;
  if (box.width < FLOOR) return `width floor ${box.width}px`;
  if (box.maxHeight !== null && box.maxHeight < FLOOR) return `max-height ${box.maxHeight}px`;
  if (box.maxWidth !== null && box.maxWidth < FLOOR) return `max-width ${box.maxWidth}px`;
  return null;
}

/* ------------------------------------------------------------------ *
 * The original source, for the regression proof.
 * ------------------------------------------------------------------ */

/**
 * Every declaration the repair changed, with the value the stylesheet carried
 * before it. `value: null` means the declaration did not exist in the original
 * source. Each entry was copied from the pre-repair stylesheet; reverting them
 * reproduces the original cascade for the measured surfaces.
 */
const ORIGINAL_DECLARATIONS = [
  { selector: ".v5-skip", property: "display", value: null, media: null },
  { selector: ".v5-skip", property: "align-items", value: null, media: null },
  { selector: ".v5-skip", property: "min-height", value: null, media: null },
  { selector: ".v5-skip", property: "min-width", value: null, media: null },
  { selector: ".v5-nav-group", property: "min-height", value: null, media: null },
  { selector: ".v5-nav-group", property: "min-width", value: null, media: null },
  { selector: ".v5-nav-item", property: "min-height", value: "38px", media: null },
  { selector: ".v5-nav-item", property: "min-width", value: null, media: null },
  { selector: ".v5-button", property: "min-height", value: "34px", media: null },
  { selector: ".v5-button", property: "min-width", value: null, media: null },
  { selector: ".v5-icon-button", property: "width", value: "34px", media: null },
  { selector: ".v5-icon-button", property: "min-height", value: null, media: null },
  { selector: ".v5-root input:not([type=\"checkbox\"])", property: "min-height", value: "38px", media: null },
  { selector: ".v5-root input:not([type=\"checkbox\"])", property: "min-width", value: null, media: null },
  { selector: ".v5-root select", property: "min-height", value: "38px", media: null },
  { selector: ".v5-root select", property: "min-width", value: null, media: null },
  { selector: ".v5-root textarea", property: "min-height", value: "38px", media: null },
  { selector: ".v5-root textarea", property: "min-width", value: null, media: null },
  { selector: ".v5-segmented button", property: "min-height", value: "28px", media: null },
  { selector: ".v5-segmented button", property: "min-width", value: null, media: null },
  { selector: ".v5-root .v5-search-field input", property: "min-height", value: "34px", media: null },
  { selector: ".v5-table-toolbar select", property: "min-height", value: "34px", media: null },
  { selector: ".v5-root th button", property: "min-height", value: null, media: null },
  { selector: ".v5-root th button", property: "min-width", value: null, media: null },
  { selector: ".v5-root td .v5-icon-button", property: "width", value: "26px", media: null },
  { selector: ".v5-root td .v5-icon-button", property: "min-height", value: "26px", media: null },
  { selector: ".v5-root .v5-row-link", property: "min-height", value: null, media: null },
  { selector: ".v5-root .v5-row-link", property: "min-width", value: null, media: null },
  { selector: ".v5-pagination select", property: "min-height", value: "28px", media: null },
  { selector: ".v5-topbar .v5-icon-button", property: "width", value: "28px", media: "(max-width: 640px)" },
  { selector: ".v5-topbar .v5-avatar", property: "width", value: "26px", media: "(max-width: 640px)" },
  { selector: ".v5-topbar .v5-avatar", property: "height", value: "26px", media: "(max-width: 640px)" },
  { selector: ".v5-widget-actions .v5-icon-button", property: "width", value: "26px", media: null },
  { selector: ".v5-widget-actions .v5-icon-button", property: "min-height", value: "26px", media: null },
];

/** Rules the repair added outright; the original source has no such rule. */
const ORIGINAL_ABSENT_RULES = [".v5-root button.v5-avatar"];

/**
 * Rebuild the pre-repair rule set from the real one.
 *
 * Several rules can list the same selector (`.v5-root select` is named by a
 * `font: inherit` reset and by the field rule), so an entry names the rule that
 * actually declares the property. A rule that lists several selectors declares
 * a property once, so several entries can name the same declaration.
 *
 * An entry whose declaration is not in the source is reported as skipped rather
 * than thrown: on a stylesheet that is already the original, the revert table
 * has nothing to undo, and the geometry assertions are what must fail there.
 */
function originalRules(rules) {
  const declaring = (candidate, entry) =>
    candidate.media === entry.media
    && candidate.selectors.includes(entry.selector)
    && candidate.declarations.some(
      (declaration) => declaration.property === entry.property,
    );

  const skipped = [];
  for (const entry of ORIGINAL_DECLARATIONS) {
    const named = rules.some(
      (candidate) =>
        candidate.media === entry.media && candidate.selectors.includes(entry.selector),
    );
    const declared = rules.some((candidate) => declaring(candidate, entry));
    if (!named || !declared) {
      skipped.push(`${entry.selector} { ${entry.property} }`);
      continue;
    }
    if (entry.value !== null) {
      const current = rules
        .filter((candidate) => declaring(candidate, entry))
        .flatMap((candidate) => candidate.declarations)
        .find((declaration) => declaration.property === entry.property);
      if (current.value === entry.value) {
        skipped.push(`${entry.selector} { ${entry.property} } is already ${entry.value}`);
      }
    }
  }

  const reverted = rules.map((rule) => ({
    ...rule,
    declarations: rule.declarations.map((declaration) => ({ ...declaration })),
  }));
  for (const entry of ORIGINAL_DECLARATIONS) {
    if (skipped.some((skip) => skip.startsWith(`${entry.selector} { ${entry.property} }`))) continue;
    for (const rule of reverted.filter((candidate) => declaring(candidate, entry))) {
      const index = rule.declarations.findIndex(
        (declaration) => declaration.property === entry.property,
      );
      if (entry.value === null) {
        rule.declarations.splice(index, 1);
      } else {
        rule.declarations[index] = {
          property: entry.property,
          value: entry.value,
          important: false,
        };
      }
    }
  }
  const absent = [];
  for (const selector of ORIGINAL_ABSENT_RULES) {
    const index = reverted.findIndex((rule) => rule.selectors.includes(selector));
    if (index === -1) {
      absent.push(selector);
      continue;
    }
    reverted.splice(index, 1);
  }
  return { rules: reverted, skipped: [...skipped, ...absent.map((selector) => `rule ${selector}`)] };
}

const REPAIRED_RULES = parseRules(css);
const ORIGINAL = originalRules(REPAIRED_RULES);
const ORIGINAL_RULES = ORIGINAL.rules;

function rulesAt(width, rules = REPAIRED_RULES) {
  return rules.filter((rule) => mediaApplies(rule.media, width));
}

/* ------------------------------------------------------------------ *
 * The measured controls, found in the real rendered markup.
 * ------------------------------------------------------------------ */

/**
 * The label a control renders, ignoring the decorative icon glyph. The runtime
 * names a control from `aria-label` or its whole text content, so a button that
 * carries an icon reads as `downloadExport report` there; the assertions here
 * look the control up by the label a user reads.
 */
const controlLabel = (element) =>
  [...element.childNodes]
    .map((node) =>
      node.nodeType === 1 && node.classList?.contains("v5-icon")
        ? ""
        : node.textContent,
    )
    .join("")
    .trim();

const byText = (root, selector, text) =>
  [...root.querySelectorAll(selector)].filter(
    (element) => controlLabel(element) === text,
  );

const railGroups = (root) => [...root.querySelectorAll(".v5-sidebar nav .v5-nav-group")];
const railEntries = (root) => [...root.querySelectorAll(".v5-sidebar nav .v5-nav-item")];
const railBottomEntries = (root) => [
  ...root.querySelectorAll(".v5-sidebar-bottom .v5-nav-item"),
];
const railProfileEntry = (root) =>
  railBottomEntries(root).filter((entry) => entry.querySelector(".v5-avatar"));
const railCollapseEntry = (root) =>
  railBottomEntries(root).filter((entry) => !entry.querySelector(".v5-avatar"));

/**
 * Each entry names one measured surface, how to find it in the rendered
 * producer, and the rectangle the browser receipt recorded for it.
 *
 * `regressesWithoutRepair` marks the surfaces the receipt measured below the
 * floor. It is false only for the rail profile entry, whose own two-line
 * content already exceeded its declared floor, and which the declaration model
 * therefore cannot reproduce.
 */
const TARGETS = [
  {
    id: "skip-link",
    evidence: "138.8x43.5",
    find: (root) => [...root.querySelectorAll("a.v5-skip")],
    regressesWithoutRepair: true,
  },
  {
    id: "rail-group-header",
    evidence: "207x34.5",
    find: railGroups,
    regressesWithoutRepair: true,
  },
  {
    id: "rail-entry",
    evidence: "207x38",
    find: railEntries,
    regressesWithoutRepair: true,
  },
  {
    id: "rail-profile-entry",
    evidence: "207x52.5 (measured pass)",
    find: railProfileEntry,
    regressesWithoutRepair: false,
  },
  {
    id: "rail-collapse-entry",
    evidence: "207x38",
    find: railCollapseEntry,
    regressesWithoutRepair: true,
  },
  {
    id: "workspace-picker",
    evidence: "164.67x34",
    find: (root) => [...root.querySelectorAll("button.v5-workspace-picker")],
    regressesWithoutRepair: true,
  },
  {
    id: "command-trigger",
    evidence: "198.69x35",
    find: (root) => [...root.querySelectorAll('button[aria-label="Search workspace"]')],
    regressesWithoutRepair: true,
  },
  {
    id: "topbar-theme-toggle",
    evidence: "34x34",
    find: (root) => [...root.querySelectorAll('button[aria-label^="Switch to"]')],
    regressesWithoutRepair: true,
  },
  {
    id: "topbar-notifications",
    evidence: "34x34",
    find: (root) => [...root.querySelectorAll('button[aria-label="Notifications"]')],
    regressesWithoutRepair: true,
  },
  {
    id: "topbar-avatar",
    evidence: "30x30",
    find: (root) => [...root.querySelectorAll('button[aria-label="Open administrator profile"]')],
    regressesWithoutRepair: true,
  },
  {
    id: "page-action-export",
    evidence: "125.31x34",
    find: (root) => byText(root, ".v5-page-actions button", "Export report"),
    regressesWithoutRepair: true,
  },
  {
    id: "page-action-review-states",
    evidence: "34x34",
    find: (root) => [...root.querySelectorAll('button[aria-label="Review page states"]')],
    regressesWithoutRepair: true,
  },
  {
    id: "segmented-option",
    evidence: "73.97x28, 60.23x28, 69.09x28",
    find: (root) => [...root.querySelectorAll(".v5-segmented button")],
    regressesWithoutRepair: true,
  },
  {
    id: "dashboard-customize",
    evidence: "178.53x34",
    find: (root) => byText(root, ".v5-dashboard-toolbar button", "Customize dashboard"),
    regressesWithoutRepair: true,
  },
  {
    id: "table-search",
    evidence: "477.94x34",
    find: (root) => [...root.querySelectorAll('input[aria-label="Search table"]')],
    regressesWithoutRepair: true,
  },
  {
    id: "table-status-filter",
    evidence: "109x36",
    find: (root) => [...root.querySelectorAll('select[aria-label="Filter by status"]')],
    regressesWithoutRepair: true,
  },
  {
    id: "table-sort-header",
    evidence: "84.31x15, 48.23x15, 55.23x15, 58.09x15",
    find: (root) => [...root.querySelectorAll("th button")],
    regressesWithoutRepair: true,
  },
  {
    id: "table-row-link",
    evidence: "81.31x16.5, 39.09x16.5, 71.45x16.5, 88.06x16.5, 81.31x16.5",
    find: (root) => [...root.querySelectorAll("td button.v5-row-link")],
    regressesWithoutRepair: true,
  },
  {
    id: "table-row-inspect",
    evidence: "26x26",
    find: (root) => [...root.querySelectorAll("td button.v5-icon-button")],
    regressesWithoutRepair: true,
  },
  {
    id: "pagination-page-size",
    evidence: "49x28",
    find: (root) => [...root.querySelectorAll('select[aria-label="Rows per page"]')],
    regressesWithoutRepair: true,
  },
  {
    id: "pagination-next",
    evidence: "34x34",
    find: (root) => [...root.querySelectorAll('button[aria-label="Next page"]')],
    regressesWithoutRepair: true,
  },
  {
    id: "review-footer-reset",
    evidence: "93.31x34",
    find: (root) => byText(root, ".v5-review-footer button", "Reset preview"),
    regressesWithoutRepair: true,
  },
];

/**
 * The controls the mobile bucket measures from this same markup. The workspace
 * picker and the command trigger carry the shared `.v5-button` floor, so the
 * 390 bucket checks them alongside the topbar controls at the width the sweep
 * already uses; no width, story or assertion kind is added.
 */
const MOBILE_TARGETS = [
  "topbar-theme-toggle",
  "topbar-notifications",
  "topbar-avatar",
  "workspace-picker",
  "command-trigger",
];

/**
 * The navigation trigger is hidden by the desktop rule and only exists at the
 * mobile bucket, so it has no entry in the desktop receipt's `TARGETS` list
 * and is measured at the 390 width alone.
 */
const MOBILE_ONLY_TARGETS = [
  {
    id: "mobile-menu",
    find: (root) => [...root.querySelectorAll('button[aria-label="Open navigation"]')],
  },
];

/** Every control the mobile bucket measures, desktop-receipt entries first. */
const mobileTargets = () => [
  ...TARGETS.filter((entry) => MOBILE_TARGETS.includes(entry.id)),
  ...MOBILE_ONLY_TARGETS,
];

let host;
let root;

beforeEach(async () => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root.render(React.createElement(AdminReview, { page: "usage" }));
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("v5 archive widget control target size", () => {
  it("renders every surface the browser receipt measured", () => {
    for (const target of TARGETS) {
      const elements = target.find(host);
      expect(
        elements.length,
        `${target.id} (receipt ${target.evidence}) is not rendered by the producer`,
      ).toBeGreaterThan(0);
    }
  });

  it("keeps the repaired selectors pointed at real controls, not passive text", () => {
    // The sort floor is declared on `th button`, so the sort control has to be
    // a button inside a header cell.
    for (const button of host.querySelectorAll("th button")) {
      expect(button.tagName).toBe("BUTTON");
      expect(button.closest("th")).not.toBeNull();
    }
    // The inspect floor is declared on `td .v5-icon-button`.
    for (const button of host.querySelectorAll("td button.v5-icon-button")) {
      expect(button.closest("td")).not.toBeNull();
      expect(button.getAttribute("aria-label")).toMatch(/^Inspect /);
    }
    // The row link is the control that opens the row.
    for (const link of host.querySelectorAll("td button.v5-row-link")) {
      expect(link.tagName).toBe("BUTTON");
    }
    // The avatar floor reaches the avatar that is itself the control, and the
    // rail keeps its passive glyph as a span.
    const avatarControl = host.querySelector('button[aria-label="Open administrator profile"]');
    expect(avatarControl.tagName).toBe("BUTTON");
    expect(avatarControl.classList.contains("v5-avatar")).toBe(true);
    const railGlyphs = [...host.querySelectorAll(".v5-sidebar .v5-avatar")];
    expect(railGlyphs.length).toBeGreaterThan(0);
    for (const glyph of railGlyphs) expect(glyph.tagName).toBe("SPAN");
    // The skip link is still the same in-page link.
    const skip = host.querySelector("a.v5-skip");
    expect(skip.getAttribute("href")).toBe("#v5-main");
    expect(skip.textContent.trim()).toBe("Skip to workspace");
  });

  it("gives every measured control a 44px floor on both axes", () => {
    const rules = rulesAt(DESKTOP_WIDTH);
    const misses = [];
    for (const target of TARGETS) {
      for (const element of target.find(host)) {
        const reason = missReason(chainOf(element), rules);
        if (reason !== null) misses.push(`${target.id}: ${reason}`);
      }
    }
    expect(misses).toEqual([]);
  });

  it("keeps the 44px floor on the measured controls at the mobile width", () => {
    const rules = rulesAt(MOBILE_WIDTH);
    const misses = [];
    for (const target of mobileTargets()) {
      const elements = target.find(host);
      expect(
        elements.length,
        `${target.id} is not rendered by the producer`,
      ).toBeGreaterThan(0);
      for (const element of elements) {
        const reason = missReason(chainOf(element), rules);
        if (reason !== null) misses.push(`${target.id}: ${reason}`);
      }
    }
    expect(misses).toEqual([]);
  });

  it("reverts every repaired declaration back to the original source", () => {
    // The regression proof below is only meaningful while the revert table
    // still matches the stylesheet, so a repair that moves a declaration has to
    // update the table rather than silently stop reverting it.
    expect(ORIGINAL.skipped).toEqual([]);
  });

  it("reports every measured control below the floor again on the original source", () => {
    const rules = rulesAt(DESKTOP_WIDTH, ORIGINAL_RULES);
    const stillMeasured = [];
    for (const target of TARGETS.filter((entry) => entry.regressesWithoutRepair)) {
      const elements = target.find(host);
      expect(elements.length).toBeGreaterThan(0);
      for (const element of elements) {
        const reason = missReason(chainOf(element), rules);
        // `notMeasured` would mean the original source hid the control, which
        // the receipt contradicts; anything else is the regression.
        if (reason === null || reason === "notMeasured") {
          stillMeasured.push(`${target.id}: ${reason ?? "clears the floor"}`);
        }
      }
    }
    expect(stillMeasured).toEqual([]);
  });

  it("reports the mobile controls below the floor again on the original source", () => {
    const rules = rulesAt(MOBILE_WIDTH, ORIGINAL_RULES);
    const stillMeasured = [];
    for (const target of mobileTargets()) {
      for (const element of target.find(host)) {
        const reason = missReason(chainOf(element), rules);
        if (reason === null || reason === "notMeasured") {
          stillMeasured.push(`${target.id}: ${reason ?? "clears the floor"}`);
        }
      }
    }
    expect(stillMeasured).toEqual([]);
  });
});

describe("v5 archive skip link focus behaviour", () => {
  const skip = () => host.querySelector("a.v5-skip");

  it("keeps the link off-screen at rest and brings it into view on focus", () => {
    const resting = chainOf(skip(), []);
    const focused = chainOf(skip(), ["focus"]);
    const rules = rulesAt(DESKTOP_WIDTH);
    expect(winningDeclaration(resting, "top", rules)?.value).toBe("-80px");
    expect(winningDeclaration(focused, "top", rules)?.value).toBe("12px");
    // The repair must not turn the link into a permanently visible control:
    // its resting box still ends above the top of the viewport.
    const box = boxFloor(resting, rules);
    expect(box.height).toBeGreaterThanOrEqual(FLOOR);
    expect(pixels("-80px") + box.height).toBeLessThanOrEqual(0);
  });

  it("clears the 44px floor once the link is focused", () => {
    const rules = rulesAt(DESKTOP_WIDTH);
    expect(missReason(chainOf(skip(), ["focus"]), rules)).toBeNull();
  });

  it("reports the original 43.5px skip link below the floor", () => {
    const rules = rulesAt(DESKTOP_WIDTH, ORIGINAL_RULES);
    const reason = missReason(chainOf(skip(), ["focus"]), rules);
    expect(reason).toBe("height floor 0px");
  });
});

/* ------------------------------------------------------------------ *
 * The edit-mode widget actions, which the desktop receipt never measured.
 * ------------------------------------------------------------------ */

describe("v5 archive edit-mode widget action target size", () => {
  let editHost;
  let editRoot;

  beforeEach(async () => {
    editHost = document.createElement("div");
    document.body.append(editHost);
    editRoot = createRoot(editHost);
    await act(async () => {
      editRoot.render(
        React.createElement(AdminReview, { page: "usage", initialEditing: true }),
      );
    });
  });

  afterEach(async () => {
    await act(async () => editRoot.unmount());
    editHost.remove();
  });

  const actionGroups = () => [...editHost.querySelectorAll(".v5-widget-actions")];
  const actionButtons = () => [
    ...editHost.querySelectorAll(".v5-widget-actions button.v5-icon-button"),
  ];
  const labelled = (button) => button.getAttribute("aria-label");

  it("renders the edit-mode widget actions as the labelled controls the producer declares", () => {
    const groups = actionGroups();
    expect(groups.length).toBeGreaterThan(0);
    for (const group of groups) {
      const buttons = [...group.querySelectorAll("button.v5-icon-button")];
      expect(buttons.map(labelled)).toEqual([
        expect.stringMatching(/^Move .+ earlier$/),
        expect.stringMatching(/^Move .+ later$/),
        expect.stringMatching(/^Edit .+$/),
        expect.stringMatching(/^Hide .+$/),
      ]);
      for (const button of buttons) {
        expect(button.tagName).toBe("BUTTON");
        expect(button.classList.contains("v5-button")).toBe(true);
        expect(button.querySelector(".v5-icon")).not.toBeNull();
      }
    }
    // The move wiring still knows where each widget sits in the order.
    const first = [...groups[0].querySelectorAll("button.v5-icon-button")];
    const last = [...groups[groups.length - 1].querySelectorAll("button.v5-icon-button")];
    expect(first[0].disabled).toBe(true);
    expect(last[1].disabled).toBe(true);
  });

  it("gives every edit-mode widget action a 44px floor on both axes", () => {
    const misses = [];
    for (const width of [DESKTOP_WIDTH, MOBILE_WIDTH]) {
      const rules = rulesAt(width);
      for (const button of actionButtons()) {
        const reason = missReason(chainOf(button), rules);
        if (reason !== null) misses.push(`${width}px ${labelled(button)}: ${reason}`);
      }
    }
    expect(misses).toEqual([]);
  });

  it("keeps the action row wrapping and its painted background", () => {
    for (const width of [DESKTOP_WIDTH, MOBILE_WIDTH]) {
      const rules = rulesAt(width);
      for (const group of actionGroups()) {
        expect(winningDeclaration(chainOf(group), "display", rules)?.value).toBe("flex");
        expect(winningDeclaration(chainOf(group), "flex-wrap", rules)?.value).toBe("wrap");
      }
      for (const button of actionButtons()) {
        expect(winningDeclaration(chainOf(button), "background", rules)?.value).toBe(
          "var(--v5-subtle)",
        );
        expect(winningDeclaration(chainOf(button), "border", rules)?.value).toBe("0");
      }
    }
  });

  it("reports the edit-mode widget actions below the floor again on the original source", () => {
    const stillMeasured = [];
    for (const width of [DESKTOP_WIDTH, MOBILE_WIDTH]) {
      const rules = rulesAt(width, ORIGINAL_RULES);
      for (const button of actionButtons()) {
        const reason = missReason(chainOf(button), rules);
        if (reason === null || reason === "notMeasured") {
          stillMeasured.push(
            `${width}px ${labelled(button)}: ${reason ?? "clears the floor"}`,
          );
        }
      }
    }
    expect(stillMeasured).toEqual([]);
  });
});
