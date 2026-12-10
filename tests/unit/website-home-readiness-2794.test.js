import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function pwExpect(target) {
  return {
    async toPass() {
      let lastError;
      for (let attempt = 0; attempt < 10; attempt++) {
        try {
          await target();
          return;
        } catch (err) {
          lastError = err;
        }
      }
      throw lastError;
    },
    async toBeVisible() {
      if (!target || !target.isVisible()) {
        throw new Error(`Expected ${target?.name ?? "locator"} to be visible`);
      }
    },
    async toHaveCount(expected) {
      const actual = target ? target.count() : -1;
      if (actual !== expected) {
        throw new Error(`Expected ${target?.name ?? "locator"} count ${actual} to equal ${expected}`);
      }
    },
  };
}

import {
  readyHome,
  readyHomeDemo,
  reloadHome,
  waitForHomeHydration,
} from "../../website/tests/home-readiness.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const readRepoFile = (relPath) => readFileSync(path.join(root, relPath), "utf8");

function extractTestBlock(source, title) {
  const marker = `test(${JSON.stringify(title)}`;
  const start = source.indexOf(marker);
  if (start === -1) throw new Error(`Missing test block: ${title}`);
  const nextTest = source.indexOf("\ntest(", start + marker.length);
  const nextDescribe = source.indexOf("\ntest.describe(", start + marker.length);
  const ends = [nextTest, nextDescribe].filter((idx) => idx !== -1);
  const end = ends.length ? Math.min(...ends) : source.length;
  return source.slice(start, end);
}

function createMockPage({ clicksUntilHydrated = 2 } = {}) {
  const calls = [];
  let languageClicks = 0;
  let listboxOpen = false;
  let demoVisible = false;

  const gotoResponse = { status: () => 200 };
  const reloadResponse = { status: () => 200 };
  const page = {
    calls,
    gotoResponse,
    reloadResponse,
    getByRole(role, options = {}) {
      if (role === "button" && options.name === "Language" && options.exact) {
        return {
          name: "Language button",
          async click() {
            calls.push("click:Language");
            languageClicks += 1;
            if (languageClicks >= clicksUntilHydrated) listboxOpen = true;
          },
        };
      }
      if (role === "listbox" && options.name === "Language") {
        return {
          name: "Language listbox",
          isVisible: () => listboxOpen,
          count: () => (listboxOpen ? 1 : 0),
        };
      }
      throw new Error(`Unexpected getByRole(${role}, ${JSON.stringify(options)})`);
    },
    locator(selector) {
      if (selector === "#demo") {
        return {
          async scrollIntoViewIfNeeded() {
            calls.push("scroll:#demo");
            demoVisible = true;
          },
        };
      }
      throw new Error(`Unexpected locator(${selector})`);
    },
    frameLocator(selector) {
      if (selector === 'iframe[title="Live demo"]') {
        return {
          getByRole(role, options = {}) {
            if (role === "heading" && options.name === "Endpoint" && options.exact) {
              return {
                name: "Endpoint heading",
                isVisible: () => demoVisible,
              };
            }
            throw new Error(`Unexpected frame getByRole(${role}, ${JSON.stringify(options)})`);
          },
        };
      }
      throw new Error(`Unexpected frameLocator(${selector})`);
    },
    keyboard: {
      async press(key) {
        calls.push(`press:${key}`);
        if (key === "Escape") listboxOpen = false;
      },
    },
    async goto(url, options) {
      calls.push({ op: "goto", url, options });
      return gotoResponse;
    },
    async reload(options) {
      calls.push({ op: "reload", options });
      return reloadResponse;
    },
  };

  return { page, calls, gotoResponse, reloadResponse, isListboxOpen: () => listboxOpen };
}

describe("homepage readiness helpers and specs (#2794)", () => {
  it("waitForHomeHydration retries Language picker click until hydrated, dismisses via Escape, and does not scroll", async () => {
    const { page, calls, isListboxOpen } = createMockPage({ clicksUntilHydrated: 2 });
    await waitForHomeHydration(page, { expect: pwExpect });
    expect(calls).toEqual(["click:Language", "click:Language", "press:Escape"]);
    expect(isListboxOpen()).toBe(false);
    expect(calls).not.toContain("scroll:#demo");
  });

  it("readyHome and reloadHome use domcontentloaded, run the shared hydration probe, and return the navigation response", async () => {
    const first = createMockPage({ clicksUntilHydrated: 1 });
    const navResponse = await readyHome(first.page, { expect: pwExpect });
    expect(navResponse).toBe(first.gotoResponse);
    expect(navResponse.status()).toBe(200);
    expect(first.calls).toEqual([
      { op: "goto", url: "/", options: { waitUntil: "domcontentloaded" } },
      "click:Language",
      "press:Escape",
    ]);

    const second = createMockPage({ clicksUntilHydrated: 1 });
    const reloadResp = await reloadHome(second.page, { expect: pwExpect });
    expect(reloadResp).toBe(second.reloadResponse);
    expect(reloadResp.status()).toBe(200);
    expect(second.calls).toEqual([
      { op: "reload", options: { waitUntil: "domcontentloaded" } },
      "click:Language",
      "press:Escape",
    ]);
  });

  it("readyHomeDemo scrolls #demo into view and waits for the Endpoint heading", async () => {
    const { page, calls } = createMockPage();
    await readyHomeDemo(page, { expect: pwExpect });
    expect(calls).toEqual(["scroll:#demo"]);
  });

  it("home-readiness.mjs defines and shares the readiness contract without networkidle or em-dashes", () => {
    const source = readRepoFile("website/tests/home-readiness.mjs");
    expect(source).not.toContain("networkidle");
    expect(source).not.toContain("\u2014");
    expect(source).toContain('import { expect } from "@playwright/test"');
    expect(source).toContain("export async function waitForHomeHydration(page, { expect: expectFn = expect } = {})");
    expect(source).toContain("export async function readyHome(page, options)");
    expect(source).toContain("export async function reloadHome(page, options)");
    expect(source).toContain("export async function readyHomeDemo(page, { expect: expectFn = expect } = {})");
    expect(source.match(/await waitForHomeHydration\(page, options\)/g)).toHaveLength(2);
  });

  it("marketing.spec.mjs replaces all homepage networkidle waits while preserving non-home routes and assertions", () => {
    const source = readRepoFile("website/tests/marketing.spec.mjs");
    expect(source).not.toMatch(/page\.goto\(\s*["']\/["']\s*,[^)]*networkidle/);

    const reducedMotion = extractTestBlock(source, "reduced motion hydrates the resolver without page errors");
    expect(reducedMotion).not.toContain("networkidle");
    expect(reducedMotion).toContain("await readyHome(page)");
    expect(reducedMotion).toContain('await expect(page.locator(".terminal-playback")).toHaveCount(0)');
    expect(reducedMotion).toContain("expect(errors).toEqual([])");

    const layoutAudit = extractTestBlock(source, "marketing and docs layouts retain readable themes without serious accessibility issues");
    expect(layoutAudit).toMatch(/if \(route === "\/"\) \{\s*await readyHome\(page\);\s*await readyHomeDemo\(page\);\s*await page\.evaluate\(\(\) => window\.scrollTo\(0, 0\)\);\s*\} else \{\s*await page\.goto\(route, \{ waitUntil: "networkidle" \}\);\s*\}/);

    const themePersist = extractTestBlock(source, "home theme control persists the reading preference");
    expect(themePersist).not.toContain("networkidle");
    expect(themePersist).not.toContain("page.reload(");
    expect(themePersist).toContain("await readyHome(page)");
    expect(themePersist).toContain("await reloadHome(page)");

    const publishedPages = source.slice(source.indexOf('test.describe("published pages have responsive, accessible layouts without console errors"'));
    const publishedBatchEnd = publishedPages.indexOf("\ntest(");
    const publishedBlock = publishedPages.slice(0, publishedBatchEnd);
    expect(publishedBlock).toMatch(/if \(route === "\/"\) \{\s*await readyHome\(page\);\s*await readyHomeDemo\(page\);\s*await page\.evaluate\(\(\) => window\.scrollTo\(0, 0\)\);\s*\} else \{\s*await page\.goto\(route, \{ waitUntil: "networkidle", timeout: 30_000 \}\);\s*\}/);

    const faqBlock = extractTestBlock(source, "FAQ answers link to the documented connection paths and work by keyboard");
    expect(faqBlock).not.toContain("networkidle");
    expect(faqBlock).toContain("await readyHome(page)");

    expect(source).toContain('await page.goto("/docs/getting-started/installation", { waitUntil: "networkidle" })');
    expect(source).toContain('await page.goto("/demo-preview", { waitUntil: "networkidle" })');
  });

  it("docs.spec.mjs replaces homepage networkidle wait while keeping scrollY === 0 before the gate check", () => {
    const source = readRepoFile("website/tests/docs.spec.mjs");
    expect(source).not.toMatch(/page\.goto\(\s*["']\/["']\s*,[^)]*networkidle/);
    expect(source).not.toMatch(/page\.reload\([^)]*networkidle/);

    const gateBlock = extractTestBlock(source, "homepage opens its gate and embeds the production dashboard");
    expect(gateBlock).not.toContain("networkidle");
    expect(gateBlock).toContain("await readyHome(page)");
    expect(gateBlock).not.toContain("readyHomeDemo");
    const readyIdx = gateBlock.indexOf("await readyHome(page)");
    const scrollZeroIdx = gateBlock.indexOf("expect(await page.evaluate(() => window.scrollY)).toBe(0)");
    const demoScrollIdx = gateBlock.indexOf('await page.locator("#demo").scrollIntoViewIfNeeded()');
    expect(readyIdx).toBeGreaterThan(-1);
    expect(scrollZeroIdx).toBeGreaterThan(readyIdx);
    expect(demoScrollIdx).toBeGreaterThan(scrollZeroIdx);
    expect(gateBlock).toContain('preview.getByRole("heading", { name: "Endpoint", exact: true })');
  });

  it("public-verification.spec.mjs branches route === '/' onto readyHome, readyHomeDemo, and scrollTo(0, 0) while keeping status 200", () => {
    const source = readRepoFile("website/tests/public-verification.spec.mjs");
    expect(source).toMatch(/import\s*\{\s*readyHome,\s*readyHomeDemo\s*\}\s*from\s*["']\.\/home-readiness\.mjs["'];?/);
    expect(source).toMatch(/if \(route === "\/"\) \{\s*result = await readyHome\(page\);\s*await readyHomeDemo\(page\);\s*await page\.evaluate\(\(\) => window\.scrollTo\(0, 0\)\);\s*\} else \{\s*result = await page\.goto\(route, \{ waitUntil: "networkidle", timeout: 30_000 \}\);\s*\}/);
    expect(source).toContain("expect(result?.status(), route).toBe(200);");
    expect(source).toContain("new AxeBuilder({ page }).analyze()");
  });

  it("all website/tests/*.spec.* files avoid networkidle on homepage navigation and reload", () => {
    const specDir = path.join(root, "website/tests");
    const specFiles = readdirSync(specDir).filter((name) => /\.spec\.[^.]+$/.test(name)).sort();
    expect(specFiles).toEqual(expect.arrayContaining([
      "docs.spec.mjs",
      "marketing.spec.mjs",
      "public-verification.spec.mjs",
    ]));

    for (const file of specFiles) {
      const source = readRepoFile(path.join("website/tests", file));
      expect(source, file).not.toMatch(/page\.goto\(\s*["']\/["']\s*,[^)]*networkidle/);

      for (const match of source.matchAll(/page\.goto\(\s*([A-Za-z_$][\w$]*)\s*,[^)]*networkidle/g)) {
        const varName = match[1];
        const preceding = source.slice(Math.max(0, match.index - 400), match.index);
        const homeIfElseRe = new RegExp(`if\\s*\\(\\s*${varName}\\s*===\\s*["']\\/["']\\s*\\)\\s*\\{[\\s\\S]*?readyHome\\(page\\)[\\s\\S]*?\\}\\s*else\\s*\\{[\\s\\S]*$`);
        const loopArrayRe = new RegExp(`for\\s*\\(\\s*const\\s+${varName}\\s+of\\s*\\[([^\\]]+)\\]\\s*\\)`);
        const loopMatch = preceding.match(loopArrayRe);
        const hasNonHomeArrayLoop = Boolean(loopMatch && !/["']\/["']/.test(loopMatch[1]));
        expect(
          homeIfElseRe.test(preceding) || hasNonHomeArrayLoop,
          `${file}: unguarded dynamic networkidle goto for ${varName}`,
        ).toBe(true);
      }

      for (const match of source.matchAll(/page\.reload\([^)]*networkidle[^)]*\)/g)) {
        const start = Math.max(0, source.lastIndexOf("\ntest(", match.index));
        const nextTest = source.indexOf("\ntest(", match.index);
        const nextDescribe = source.indexOf("\ntest.describe(", match.index);
        const ends = [nextTest, nextDescribe].filter((idx) => idx !== -1);
        const end = ends.length ? Math.min(...ends) : source.length;
        const enclosing = source.slice(start, end);
        expect(enclosing, `${file}: reload(networkidle) inside homepage test`).not.toContain("readyHome(");
        expect(enclosing, `${file}: reload(networkidle) inside homepage test`).not.toMatch(/page\.goto\(\s*["']\/["']/);
      }
    }
  });
});
