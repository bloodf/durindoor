import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { readyHome } from "./home-readiness.mjs";

const websiteRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const docsRoot = join(websiteRoot, "..", "docs");
const notesDir = join(
  websiteRoot,
  "..",
  ".omc",
  "plans",
  "docs-fumadocs",
  "notes",
);
const shotDir = join(notesDir, "26-screenshots");

const MOCK_INSTALLED = "durindoor.demo.network";

const AXE_PAGES = [
  "/docs",
  "/docs/getting-started",
  "/docs/reference/api",
  "/docs/providers/catalog",
  "/docs/operations",
];

function collectDocUrls() {
  const files = readdirSync(docsRoot, { recursive: true, encoding: "utf8" });
  return files
    .filter((name) => name.endsWith(".mdx"))
    .map((name) => {
      const rel = String(name)
        .replaceAll("\\", "/")
        .replace(/\.mdx$/, "");
      if (rel === "index") return "/docs";
      if (rel.endsWith("/index"))
        return `/docs/${rel.slice(0, -"/index".length)}`;
      return `/docs/${rel}`;
    })
    .sort();
}

const docUrls = collectDocUrls();

function isNetworkNoise(text) {
  if (
    /Failed to load resource: the server responded with a status of 404/.test(
      text,
    )
  )
    return true;
  if (/net::ERR_ABORTED/.test(text)) return true;
  return false;
}

function attachConsole(page) {
  const errors = [];
  const onConsole = (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (isNetworkNoise(text)) return;
    errors.push(text);
  };
  const onPageError = (error) => {
    errors.push(error.message);
  };
  page.on("console", onConsole);
  page.on("pageerror", onPageError);
  return {
    errors,
    detach() {
      page.off("console", onConsole);
      page.off("pageerror", onPageError);
    },
  };
}

// Every test in this file is independent: each gets its own page and browser
// context, reads the shared server only, and writes notes under file names no
// other test uses. Parallel mode makes each test its own Playwright group, so
// `--shard=i/N` spreads this file across shards instead of pinning all of it to
// one serial group that has to fit inside a single shard's command ceiling.
test.describe.configure({ mode: "parallel" });

// The route sweep is the longest docs check. It runs as fixed-size slices of
// the sorted route list so that each slice is a separate group and no single
// test approaches the 300-second per-shard command ceiling.
const ROUTE_CHUNK_SIZE = 36;
const routeChunks = Array.from(
  { length: Math.ceil(docUrls.length / ROUTE_CHUNK_SIZE) },
  (_, index) =>
    docUrls.slice(index * ROUTE_CHUNK_SIZE, (index + 1) * ROUTE_CHUNK_SIZE),
);

test("docs route slices cover every published route exactly once", () => {
  const mdxCount = readdirSync(docsRoot, { recursive: true, encoding: "utf8" })
    .filter((name) => String(name).endsWith(".mdx")).length;
  expect(docUrls.length, "one route per published .mdx page").toBe(mdxCount);
  expect(new Set(docUrls).size, "routes are unique").toBe(docUrls.length);
  expect(docUrls, "routes are sorted").toEqual([...docUrls].sort());
  expect(routeChunks.length).toBeGreaterThan(1);
  for (const chunk of routeChunks) {
    expect(chunk.length).toBeGreaterThan(0);
    expect(chunk.length).toBeLessThanOrEqual(ROUTE_CHUNK_SIZE);
  }
  expect(routeChunks.flat(), "slices concatenate to the full route list").toEqual(docUrls);
});

// The original whole-site sweep, unchanged, applied to one slice of routes.
async function checkDocRoutes(page, docUrls, notesFile) {
  const failures = [];
  for (const url of docUrls) {
    const log = attachConsole(page);
    try {
      const response = await page.goto(url, { waitUntil: "domcontentloaded" });
      const status = response?.status() ?? 0;
      await expect(page.locator("h1").first()).toBeVisible();
      if (status !== 200) failures.push(`${url} status ${status}`);
      if (log.errors.length)
        failures.push(`${url} console.error: ${log.errors.join(" | ")}`);
    } catch (error) {
      failures.push(`${url} ${error.message}`);
    } finally {
      log.detach();
    }
  }
  mkdirSync(notesDir, { recursive: true });
  writeFileSync(
    join(notesDir, notesFile),
    `${JSON.stringify({ count: docUrls.length, urls: docUrls, failures }, null, 2)}\n`,
  );
  expect(failures, failures.join("\n")).toEqual([]);
  expect(docUrls.length).toBeGreaterThan(0);
}

for (const [index, urls] of routeChunks.entries()) {
  const part = `${index + 1}/${routeChunks.length}`;
  test(`every docs route returns 200 with no console errors (routes ${part})`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await checkDocRoutes(page, urls, `26-urls-${index + 1}-of-${routeChunks.length}.json`);
  });
}

test("search returns combo hits after visiting the demo", async ({ page }) => {
  test.setTimeout(90_000);
  const searchUrls = [];
  page.on("request", (request) => {
    if (request.url().includes("search")) searchUrls.push(request.url());
  });

  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  // A fresh demo session redirects to login. Wait before evaluating in its document.
  await page.waitForURL("**/login");
  await page.waitForFunction(
    (key) => Boolean(globalThis[Symbol.for(key)]),
    MOCK_INSTALLED,
    { timeout: 20_000 },
  );

  const fromMockedPage = await page.evaluate(async () => {
    const response = await fetch("/docs-search?query=combo");
    const body = await response.text();
    let json;
    try {
      json = JSON.parse(body);
    } catch {
      json = body;
    }
    return { status: response.status, json };
  });
  expect(fromMockedPage.status, "mocked page fetch /docs-search").toBe(200);
  expect(Array.isArray(fromMockedPage.json), "search JSON is an array").toBe(
    true,
  );
  expect(fromMockedPage.json.length, "search hits for combo").toBeGreaterThan(
    0,
  );

  await page.goto("/docs", { waitUntil: "networkidle" });
  await expect(page.locator("h1").first()).toBeVisible();
  await page.getByRole("button", { name: "Open search", exact: true }).click();

  const input = page.getByPlaceholder("Search");
  await expect(input).toBeVisible();
  const waitSearch = page.waitForResponse(
    (response) =>
      response.url().includes("/docs-search") &&
      response.request().method() === "GET",
    { timeout: 15_000 },
  );
  await input.fill("combo");
  const searchResponse = await waitSearch;
  expect(searchResponse.status(), "UI /docs-search").toBe(200);
  const uiJson = await searchResponse.json();
  expect(
    Array.isArray(uiJson) && uiJson.length,
    "UI search hits for combo",
  ).toBeGreaterThan(0);
  await expect(page.locator("[aria-selected]").first()).toBeVisible();

  mkdirSync(notesDir, { recursive: true });
  writeFileSync(
    join(notesDir, "26-search.json"),
    `${JSON.stringify(
      {
        mockedFetchStatus: fromMockedPage.status,
        mockedHitCount: fromMockedPage.json.length,
        mockedSample: fromMockedPage.json.slice(0, 3),
        uiHitCount: uiJson.length,
        uiSample: uiJson.slice(0, 3),
        observedSearchUrls: searchUrls,
      },
      null,
      2,
    )}\n`,
  );
});

test("axe serious/critical are zero; phone view has no horizontal scroll", async ({
  page,
}) => {
  test.setTimeout(150_000);
  mkdirSync(shotDir, { recursive: true });
  const summary = [];

  for (const url of AXE_PAGES) {
    await page.setViewportSize({ width: 1280, height: 800 });
    const response = await page.goto(url, { waitUntil: "domcontentloaded" });
    expect(response?.status(), url).toBe(200);
    await expect(page.locator("h1").first()).toBeVisible();

    const desktopFile = `${url.replace(/^\//, "").replaceAll("/", "-") || "docs"}-desktop.png`;
    await page.screenshot({ path: join(shotDir, desktopFile), fullPage: false, animations: "disabled" });

    const axe = await new AxeBuilder({ page })
      .exclude('a[href="https://github.com/bloodf/durindoor"] svg[role="img"]')
      .exclude("div.prose-no-margin.overflow-auto")
      .analyze();
    const blockers = axe.violations.filter(
      (violation) =>
        violation.impact === "serious" || violation.impact === "critical",
    );
    summary.push({
      url,
      violationCount: axe.violations.length,
      serious: axe.violations.filter(
        (violation) => violation.impact === "serious",
      ).length,
      critical: axe.violations.filter(
        (violation) => violation.impact === "critical",
      ).length,
      blockers: blockers.map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        help: violation.help,
        nodes: violation.nodes.length,
      })),
      other: axe.violations
        .filter(
          (violation) =>
            violation.impact !== "serious" && violation.impact !== "critical",
        )
        .map((violation) => ({
          id: violation.id,
          impact: violation.impact,
          nodes: violation.nodes.length,
        })),
    });
    expect(blockers, `${url} axe serious/critical`).toEqual([]);

    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await expect(page.locator("h1").first()).toBeVisible();
      const file = `${url.replace(/^\//, "").replaceAll("/", "-") || "docs"}-${width}.png`;
      await page.screenshot({
        path: join(shotDir, file),
        fullPage: false,
        animations: "disabled",
      });
      const noHorizontalScroll = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      expect(noHorizontalScroll, `${url} horizontal scroll at ${width}x844`).toBe(
        true,
      );
    }
  }

  writeFileSync(
    join(notesDir, "26-axe.json"),
    `${JSON.stringify(summary, null, 2)}\n`,
  );
});

test("homepage opens its gate and embeds the production dashboard", async ({
  page,
}) => {
  // Parent readiness: wait for hydrated homepage state without scrolling away
  // from the top; demo frame readiness happens after the gate checks below.
  await readyHome(page);
  const hero = page.locator("#top");
  await expect(hero).not.toContainText("localhost");
  await expect(hero).toContainText("OpenAI and Anthropic");
  await expect(page.locator(".gateway-stage")).toHaveAttribute("data-ready", "true");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(hero.locator(".gateway-poster")).toBeHidden();
  const heroBounds = await hero.boundingBox();
  const sceneBounds = await page.locator(".gateway-webgl").boundingBox();
  expect(Math.abs(heroBounds.width - sceneBounds.width)).toBeLessThan(2);
  expect(Math.abs(heroBounds.height - sceneBounds.height)).toBeLessThan(2);
  const gate = page.getByRole("button", { name: "Open the door", exact: true });
  await gate.click();
  await expect.poll(async () => Number(await page.locator(".gateway-webgl").getAttribute("data-open"))).toBeGreaterThan(0.9);
  await expect(
    page.getByRole("button", { name: "Close the door", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .getByRole("button", { name: "Close the door", exact: true })
    .click();
  await expect(gate).toHaveAttribute("aria-pressed", "false");
  await expect.poll(async () => Number(await page.locator(".gateway-webgl").getAttribute("data-open"))).toBeLessThan(0.1);
  await page.locator("#demo").scrollIntoViewIfNeeded();
  const preview = page.frameLocator('iframe[title="Live demo"]');
  await expect(
    preview.getByRole("heading", { name: "Endpoint", exact: true }),
  ).toBeVisible();
  await expect(preview.getByText("HTTP 501", { exact: true })).toHaveCount(0);
  await preview.getByRole("link", { name: "Providers", exact: true }).click();
  await expect(
    preview.getByRole("heading", { name: "Providers", exact: true }).first(),
  ).toBeVisible();
  await expect(
    preview.getByRole("link", { name: "Combos", exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  const previewWidth = (
    await page.locator('iframe[title="Live demo"]').boundingBox()
  ).width;
  expect(previewWidth).toBeLessThanOrEqual(390);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".gate-toggle")).toHaveCount(0);
  await expect(hero.locator(".gateway-poster")).toHaveCount(1);
});

test("embedded navigation scrolls its links while brand and settings stay visible", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1007, height: 950 });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator("#demo").scrollIntoViewIfNeeded();
  const preview = page.frameLocator('iframe[title="Live demo"]');
  await preview
    .getByRole("button", { name: "Open navigation", exact: true })
    .click();
  const menu = preview.getByRole("dialog", { name: "Navigation", exact: true });
  await expect(menu).toBeVisible();
  const dimensions = await menu.evaluate((el) => {
    const rail = el.querySelector("aside");
    const nav = rail.querySelector("nav");
    const body = el.querySelector("section > div");
    return {
      rail: rail.clientHeight,
      body: body.clientHeight,
      bodyScroll: body.scrollHeight,
      nav: nav.clientHeight,
      navScroll: nav.scrollHeight,
    };
  });
  expect(dimensions.rail).toBeLessThanOrEqual(dimensions.body);
  expect(dimensions.bodyScroll).toBeLessThanOrEqual(dimensions.body + 1);
  expect(dimensions.navScroll).toBeGreaterThan(dimensions.nav);
  const translator = menu.getByRole("link", {
    name: "Translator",
    exact: true,
  });
  await translator.scrollIntoViewIfNeeded();
  await expect(
    menu.getByRole("link", { name: "Settings", exact: true }),
  ).toBeVisible();
  await page.locator('iframe[title="Live demo"]').scrollIntoViewIfNeeded();
  await translator.click();
  await expect(
    preview
      .getByRole("heading", { name: "Translator Debug", exact: true })
      .first(),
  ).toBeVisible();
  await expect(preview.getByRole("dialog", { name: "Navigation" })).toHaveCount(
    0,
  );
  await page.locator("#kinds").scrollIntoViewIfNeeded();
  const docs = page.locator("#kinds .docs-cta");
  const note = page.locator("#kinds .kinds-note");
  const [buttonRect, noteRect] = await Promise.all([
    docs.boundingBox(),
    note.boundingBox(),
  ]);
  expect(buttonRect.y - (noteRect.y + noteRect.height)).toBeGreaterThanOrEqual(
    27,
  );
  await page.locator("#how").scrollIntoViewIfNeeded();
  await expect(page.locator(".request-path")).toContainText("Compatible tools");
  await expect(page.locator(".combo-explanation")).toContainText(
    "You choose the fallback order",
  );
  await expect(page.locator(".combo-explanation")).not.toContainText("200 OK");
  await page.setViewportSize({ width: 443, height: 850 });
  const facts = page.locator(".constellation-facts");
  await facts.scrollIntoViewIfNeeded();
  const spacing = await facts.evaluate((el) => {
    const cards = [...el.children];
    const first = cards[0].getBoundingClientRect();
    const second = cards[1].getBoundingClientRect();
    const cta = document.querySelector(".constellation-copy .docs-cta");
    return {
      stacked: second.top >= first.bottom,
      padding: getComputedStyle(cards[0]).paddingLeft,
      buttonGap:
        cta.getBoundingClientRect().top - el.getBoundingClientRect().bottom,
    };
  });
  expect(spacing.stacked).toBe(true);
  expect(spacing.padding).toBe("16px");
  expect(spacing.buttonGap).toBeGreaterThanOrEqual(27);
});

test("docs landing heading stays visible at desktop and phone widths", async ({ page }) => {
  for (const width of [1280, 360]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/docs", { waitUntil: "domcontentloaded" });
    const heading = page.getByRole("heading", { name: "DurinDoor documentation", exact: true });
    await expect(heading).toBeVisible();
    const box = await heading.boundingBox();
    expect(box.width).toBeGreaterThan(0);
    expect(box.height).toBeGreaterThan(0);
    const quickStart = page.getByRole("link", { name: "Set up your gateway" });
    await quickStart.focus();
    await expect(quickStart).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/docs\/getting-started$/);
  }
});

test("docs onboarding links, API tabs, and reading themes work", async ({
  page,
}) => {
  await page.goto("/docs", { waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("heading", { name: "DurinDoor documentation", exact: true }),
  ).toBeVisible();
  const brandLogo = page.locator('img[src="/brand/durindoor-mark.svg"]:visible').first();
  await expect(brandLogo).toBeVisible();
  await expect.poll(() => brandLogo.evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
  await expect(page.locator(".dd-docs-hero-pitch")).toContainText(
    "OpenAI and Anthropic APIs",
  );
  await page.getByRole("link", { name: /Step 2 Connect a provider/ }).click();
  await expect(page).toHaveURL(/\/docs\/providers\/connecting-accounts$/);
  await page.goto("/docs/getting-started/first-request");
  await page
    .getByRole("tab", { name: "Anthropic Messages", exact: true })
    .click();
  const panel = page.getByRole("tabpanel", {
    name: "Anthropic Messages",
    exact: true,
  });
  await expect(panel).toContainText("/v1/messages");
  await expect(panel).toContainText('"max_tokens": 64');
  const copy = panel.getByRole("button", { name: "Copy Text", exact: true });
  await expect(copy).toBeVisible();
  await page
    .getByRole("tab", { name: "OpenAI Responses", exact: true })
    .click();
  await expect(
    page.getByRole("tabpanel", { name: "OpenAI Responses", exact: true }),
  ).toContainText("/v1/responses");
  await page
    .getByRole("button", { name: "Switch to dark mode", exact: true })
    .click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/docs");
  await expect(page.locator("html")).toHaveClass(/dark/);
  const width = await page.evaluate(() => ({
    view: innerWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(width.content).toBeLessThanOrEqual(width.view);
  await expect(
    page.getByRole("link", { name: /Step 1 Install and sign in/ }),
  ).toBeVisible();
});

test("public docs exclude AI references and brand maintenance files", async ({ page, request }) => {
  await page.goto("/docs");
  await expect(page.locator('a[href^="/docs/contributing"]')).toHaveCount(0);
  for (const path of ["/docs/contributing", "/docs/contributing/brand-guide", "/docs/contributing/upstream-sync", "/brand/README.md", "/brand/prompts.md", "/brand/durindoor-vector-kit.zip"]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
  for (const query of ["brand guide", "upstream sync", "Durin DS"]) {
    const response = await request.get(`/docs-search?query=${encodeURIComponent(query)}`);
    expect(response.status()).toBe(200);
    expect(JSON.stringify(await response.json())).not.toContain("/docs/contributing");
  }
  expect((await request.get("/brand/durindoor-logo-dark.svg")).status()).toBe(200);
  expect((await request.get("/docs/reference/api")).status()).toBe(200);
});

test("quota labels and resolver feedback retain quiet readable type", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  // Parent readiness: the quota ledger is rendered and styled by a hydrated
  // home page, so wait for that instead of for a quiet network.
  await readyHome(page);
  const sample = page.locator(".sample-tag");
  const ledger = page.locator(".quota-ledger-title");
  await expect(sample).toHaveText("Sample data");
  await expect(ledger).toHaveText("In the dashboard");
  for (const label of [sample, ledger]) {
    await expect(label).toHaveCSS("text-transform", "none");
    await expect(label).toHaveCSS("letter-spacing", "normal");
  }
  await expect(sample).toHaveCSS("font-size", "12px");
  await expect(sample).toHaveCSS("line-height", "16px");
  await expect(ledger).toHaveCSS("line-height", "20px");

  const tab = page.getByRole("tablist", { name: "Model string shapes" }).getByRole("tab").first();
  const transition = await tab.evaluate((node) => {
    const style = getComputedStyle(node);
    return { properties: style.transitionProperty.split(", "), durations: style.transitionDuration.split(", ") };
  });
  expect(transition.properties).toEqual(["color", "background-color", "border-color"]);
  expect(transition.durations).toEqual(["0.16s", "0.16s", "0.16s"]);
});

test("tunnel packets animate within each track and stop for reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  // Parent readiness: the tunnel tracks are rendered by a hydrated home page.
  await readyHome(page);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const tracks = page.locator(".tunnel-path i");
    await expect(tracks).toHaveCount(2);
    // Readiness for the sampled frames: the packets are read from a
    // running CSS animation, so the stylesheet has to be applied before the
    // sampling step reads it.
    await expect
      .poll(() =>
        tracks.evaluateAll((nodes) =>
          nodes.filter((node) =>
            node
              .getAnimations({ subtree: true })
              .some((entry) => entry.animationName === "tunnel-packet"),
          ).length,
        ),
      )
      .toBe(2);
    const samples = await tracks.evaluateAll((nodes) => nodes.map((node) => {
      const animation = node.getAnimations({ subtree: true }).find((entry) => entry.animationName === "tunnel-packet");
      if (!animation) throw new Error("Tunnel packet animation missing");
      animation.pause();
      const sample = (time) => {
        animation.currentTime = time;
        const style = getComputedStyle(node, "::after");
        return { x: new DOMMatrixReadOnly(style.transform).m41, width: Number.parseFloat(style.width), left: style.left };
      };
      return {
        track: node.getBoundingClientRect().width,
        frames: animation.effect.getKeyframes().map((frame) => ({ transform: frame.transform, left: frame.left })),
        start: sample(0), middle: sample(1500), end: sample(2999),
      };
    }));
    for (const packet of samples) {
      expect(packet.track, `reserved track at ${width}px`).toBeGreaterThan(5);
      expect(packet.frames.every((frame) => frame.transform && frame.left === undefined)).toBe(true);
      expect(packet.start.x).toBeCloseTo(0, 2);
      expect(packet.middle.x).toBeCloseTo((packet.track - 5) / 2, 1);
      expect(packet.end.x).toBeGreaterThan((packet.track - 5) * 0.99);
      for (const sample of [packet.start, packet.middle, packet.end]) {
        expect(sample.width).toBe(5);
        expect(sample.left).toBe("0px");
        expect(sample.x).toBeGreaterThanOrEqual(0);
        expect(sample.x + sample.width).toBeLessThanOrEqual(packet.track + 0.1);
      }
    }
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  const stopped = await page.locator(".tunnel-path i").evaluateAll((nodes) => nodes.map((node) => ({
    animation: getComputedStyle(node, "::after").animationName,
    running: node.getAnimations({ subtree: true }).filter((entry) => entry.animationName === "tunnel-packet").length,
  })));
  expect(stopped).toEqual([{ animation: "none", running: 0 }, { animation: "none", running: 0 }]);
});

test("article subheads keep normal tracking without changing display headings", async ({ page }) => {
  await page.goto("/docs/reference/api", { waitUntil: "domcontentloaded" });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.getByRole("heading", { name: "Authentication Copy Anchor Link", exact: true })).toHaveCSS("letter-spacing", "normal");
    await expect(page.getByRole("heading", { name: "Native background Responses Copy Anchor Link", exact: true })).toHaveCSS("letter-spacing", "normal");
    const displayTracking = await page.locator("h1").first().evaluate((node) => Number.parseFloat(getComputedStyle(node).letterSpacing));
    expect(displayTracking).toBeLessThan(0);
  }
});


test("provider discovery links lead to the relevant guides", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/docs");
  const destinations = [
    ["Provider catalog", /\/docs\/providers\/catalog$/, "Provider catalog"],
    ["Ollama and LAN servers", /\/docs\/providers\/network-llm-servers$/, "Network LLM servers"],
    ["Provider sign-in flows", /\/docs\/providers\/connecting-accounts$/, "Connecting accounts"],
    ["Cookie capture extension", /\/docs\/providers\/web-cookie#import-from-a-browser-extension$/, "Import from a browser extension"],
  ];
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => document.documentElement.classList.toggle("dark", value === "dark"), theme);
    const accessibility = await new AxeBuilder({ page }).analyze();
    expect(accessibility.violations.filter((item) => ["serious", "critical"].includes(item.impact)), theme).toEqual([]);
  }
  // Theme flips must retain contrast even when the brand has pointer or keyboard focus.
  const brand = page.locator("#nd-subnav").getByRole("link", { name: "DurinDoor" });
  for (const interaction of ["hover", "focus"]) {
    await page.evaluate(() => document.documentElement.classList.remove("dark"));
    if (interaction === "hover") await brand.hover();
    else await brand.focus();
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    const accessibility = await new AxeBuilder({ page }).analyze();
    expect(accessibility.violations.filter((item) => ["serious", "critical"].includes(item.impact)), interaction).toEqual([]);
  }
  for (const [label, url, heading] of destinations) {
    await page.goto("/docs");
    const link = page.getByRole("link", { name: new RegExp(label) });
    await link.focus();
    await expect(link).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(url);
    await expect(page.getByRole("heading", { name: new RegExp(heading) }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("network server guide covers setup, discovery, and safeguards", async ({ page }) => {
  await page.goto("/docs/providers/network-llm-servers");
  for (const heading of ["Network Ollama by base URL", "LAN OpenAI-compatible servers by base URL", "LAN discovery", "Outbound URL guard", "Verify"]) {
    await expect(page.getByRole("heading", { name: new RegExp(heading) }).first()).toBeVisible();
  }
  await expect(page.getByText("Use Import on the node page", { exact: false })).toBeVisible();
  await expect(page.getByText("ordinary private addresses remain allowed", { exact: false })).toBeVisible();
});

test("operations overview links resolve to published guides", async ({ page }) => {
  await page.goto("/docs/operations", { waitUntil: "networkidle", timeout: 30_000 });
  for (const [name, path] of [
    ["Deployment", "/docs/deployment"],
    ["Startup", "/docs/operations/startup"],
    ["Upgrading", "/docs/operations/upgrading"],
    ["Data management", "/docs/operations/data-management"],
    ["Postgres", "/docs/operations/postgres"],
    ["Security", "/docs/operations/security"],
    ["API key scoping", "/docs/operations/api-key-scoping"],
  ]) {
    const link = page.getByRole("link", { name: new RegExp(`^${name}`) }).first();
    await expect(link).toHaveAttribute("href", path);
  }
});


test("upgrade guide resolves release notes without stalling navigation", async ({ page }) => {
  await page.goto("/docs/operations/upgrading", { waitUntil: "networkidle", timeout: 30_000 });
  await expect(page.getByRole("link", { name: "release notes" })).toHaveAttribute("href", "https://github.com/bloodf/durindoor/blob/main/CHANGELOG.md");
});

test("documentation landmarks, section headings, and code examples pass axe", async ({ page }) => {
  for (const route of ["/docs/deployment/cloud", "/docs/features", "/docs/guides/bulk-connection-selection", "/docs/providers/arcee-platform"]) {
    await page.goto(route, { waitUntil: "networkidle" });
    const result = await new AxeBuilder({ page }).analyze();
    expect(result.violations, route).toEqual([]);
    await page.setViewportSize({ width: 360, height: 800 });
    const mobile = await new AxeBuilder({ page }).analyze();
    expect(mobile.violations, `${route} mobile`).toEqual([]);
    await page.setViewportSize({ width: 1280, height: 800 });
  }
});
