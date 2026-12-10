// @vitest-environment happy-dom
import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import postcss from "postcss";
import { afterEach, describe, expect, it, vi } from "vitest";

// Root layout side effects (proxy init, bootstrap, console capture, providers)
// are stubbed so the layout can be called directly in tests.
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/font/local", () => ({ default: () => ({ variable: "font-inter-var" }) }));
vi.mock("@/lib/network/initOutboundProxy", () => ({}));
vi.mock("@/shared/services/bootstrap", () => ({}));
vi.mock("@/lib/consoleLogBuffer", () => ({ initConsoleLogCapture: () => {} }));
vi.mock("@/shared/components/ThemeProvider", () => ({ ThemeProvider: ({ children }) => children }));
// Provider metadata spawns a child process and needs Node's URL, not the DOM one.
vi.mock("../../.storybook/provider-metadata.mjs", () => ({ createProviderMetadataPlugin: async () => ({ name: "provider-metadata-stub" }) }));
vi.mock("@/i18n/RuntimeI18nProvider", () => ({ RuntimeI18nProvider: ({ children }) => children }));

import RootLayout from "../../src/app/layout.js";
import { setupStoryLifecycle } from "../../.storybook/preview.jsx";

const repo = (...parts) => resolve(__dirname, "../..", ...parts);
const read = (...parts) => readFileSync(repo(...parts), "utf8");

describe("root layout", () => {
  afterEach(() => vi.unstubAllEnvs());

  async function htmlProps() {
    const tree = await RootLayout({ children: React.createElement("main") });
    expect(tree.type).toBe("html");
    return tree.props;
  }

  it("unconditionally renders data-ui=\"v5\" regardless of DURINDOOR_UI_V5", async () => {
    vi.stubEnv("DURINDOOR_UI_V5", "0");
    const withZero = await htmlProps();
    expect(withZero["data-ui"]).toBe("v5");
    expect(Object.keys(withZero).sort()).toEqual(["children", "data-ui", "dir", "lang", "suppressHydrationWarning"]);
    expect(withZero.lang).toBe("en");

    delete process.env.DURINDOOR_UI_V5;
    const unset = await htmlProps();
    expect(unset["data-ui"]).toBe("v5");
    expect(Object.keys(unset).sort()).toEqual(["children", "data-ui", "dir", "lang", "suppressHydrationWarning"]);
    expect(unset.lang).toBe("en");
  });

  it("imports the token file after the base styles", () => {
    const source = read("src/app/layout.js");
    const globals = source.indexOf('import "./globals.css"');
    const tokens = source.indexOf('import "@/shared/ui/v5/production/v5-tokens.css"');
    expect(globals).toBeGreaterThan(-1);
    expect(tokens).toBeGreaterThan(globals);
  });
});

describe("v5 tokens", () => {
  const tokens = read("src/shared/ui/v5/production/v5-tokens.css");
  const review = read("src/shared/ui/v5/review.css");

  it("declares the light and dark blocks under both selectors", () => {
    expect(tokens).toMatch(/html\[data-ui="v5"\],\s*html\[data-v5-review="true"\]\s*\{/);
    expect(tokens).toMatch(/html\.dark\[data-ui="v5"\],\s*html\.dark\[data-v5-review="true"\]\s*\{/);
  });

  it("carries the forest accent for both themes", () => {
    expect(tokens).toContain("--dd-accent: #17623f;");
    expect(tokens).toContain("--dd-accent: #9cd9b0;");
    expect(tokens).toContain("--dd-on-accent: #132f1e;");
  });

  it("adds no new token names beyond dd and color aliases", () => {
    const names = [...tokens.matchAll(/^\s*(--[\w-]+):/gm)].map((match) => match[1]);
    expect(names.length).toBeGreaterThan(30);
    for (const name of names) expect(name).toMatch(/^--(?:dd|color)-/);
  });

  it("is no longer declared in review.css", () => {
    expect(review).not.toMatch(/--dd-accent\s*:/);
    expect(review).not.toMatch(/--dd-bg\s*:/);
    expect(review).not.toMatch(/--color-primary\s*:/);
  });
});

describe("Storybook wiring", () => {
  afterEach(() => {
    document.documentElement.removeAttribute("data-ui");
    document.documentElement.removeAttribute("data-v5-review");
  });

  it("imports the tokens after globals.css in the preview", () => {
    const source = read(".storybook/preview.jsx");
    const globals = source.indexOf('import "../src/app/globals.css"');
    const tokens = source.indexOf('import "../src/shared/ui/v5/production/v5-tokens.css"');
    expect(tokens).toBeGreaterThan(globals);
  });

  it("sets both attributes for review stories and restores them on teardown", async () => {
    document.documentElement.dataset.ui = "legacy-marker";
    const dispose = await setupStoryLifecycle({
      globals: {},
      parameters: { v5Review: { source: "x" } },
      canvasElement: document.createElement("div"),
    });
    expect(document.documentElement.dataset.v5Review).toBe("true");
    expect(document.documentElement.dataset.ui).toBe("v5");
    await dispose();
    expect(document.documentElement.dataset.ui).toBe("legacy-marker");
    expect(document.documentElement.hasAttribute("data-v5-review")).toBe(false);
  });

  it("sets data-ui=\"v5\" for non-review stories without data-v5-review and restores on teardown", async () => {
    const disposeUnset = await setupStoryLifecycle({ globals: {}, parameters: {}, canvasElement: document.createElement("div") });
    expect(document.documentElement.dataset.ui).toBe("v5");
    expect(document.documentElement.hasAttribute("data-v5-review")).toBe(false);
    await disposeUnset();
    expect(document.documentElement.hasAttribute("data-ui")).toBe(false);

    document.documentElement.dataset.ui = "legacy-marker";
    const disposePrior = await setupStoryLifecycle({ globals: {}, parameters: {}, canvasElement: document.createElement("div") });
    expect(document.documentElement.dataset.ui).toBe("v5");
    expect(document.documentElement.hasAttribute("data-v5-review")).toBe(false);
    await disposePrior();
    expect(document.documentElement.dataset.ui).toBe("legacy-marker");
  });

  it("retains non-switch Storybook shims and @layer base icon sizing", async () => {
    const { default: config } = await import("../../.storybook/main.js");
    const merged = await config.viteFinal({});
    const cjsConstants = merged.plugins.find((entry) => entry?.name === "cjs-shared-constants");
    const reviewAssign = merged.plugins.find((entry) => entry?.name === "storybook-review-assign");
    expect(cjsConstants).toBeTruthy();
    expect(reviewAssign).toBeTruthy();

    const constantsId = repo("src/shared/constants/mitmToolHosts.js");
    expect(cjsConstants.transform("module.exports = { TOOL_HOSTS };", constantsId)?.code).toBe("export {  TOOL_HOSTS  };");
    expect(cjsConstants.transform("module.exports = { OTHER };", repo("src/shared/constants/other.js"))).toBeNull();

    const loginId = repo("src/app/login/page.js");
    const headerId = repo("src/shared/components/Header.js");
    const transformedLogin = reviewAssign.transform(
      'window.location.assign("/dashboard");\nwindow.location.href = "/api/auth/oidc/start";\n',
      loginId,
    );
    expect(transformedLogin?.code).toContain('import { reviewAssign } from "');
    expect(transformedLogin?.code).toContain("review-runtime.js");
    expect(transformedLogin?.code).toContain('reviewAssign("/dashboard");');
    expect(transformedLogin?.code).toContain('reviewAssign("/api/auth/oidc/start");');
    expect(reviewAssign.transform("export default function Login() { return null; }\n", loginId)).toBeNull();
    expect(reviewAssign.transform('window.location.assign("/login");', headerId)?.code).toContain('reviewAssign("/login");');
    expect(reviewAssign.transform('window.location.assign("/x");', repo("src/app/other/page.js"))).toBeNull();

    const css = postcss.parse(read("src/app/globals.css"));
    let baseIconRule = null;
    let fillRule = null;
    css.walkRules((rule) => {
      if (
        rule.selector === ".material-symbols-outlined"
        && rule.parent?.type === "atrule"
        && rule.parent.name === "layer"
        && rule.parent.params === "base"
        && rule.nodes.some((node) => node.prop === "font-family")
      ) {
        baseIconRule = rule;
      }
      if (rule.selector === ".material-symbols-outlined.fill-1") fillRule = rule;
    });
    expect(baseIconRule).toBeTruthy();
    expect(fillRule?.parent?.type).toBe("root");
  });
});
