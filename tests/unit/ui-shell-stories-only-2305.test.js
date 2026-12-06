// Regression guard for #2305: the Storybook shell preview must stay a marked
// fixture, and no production page may reach it. The shipped dashboard shell is
// `src/shared/components/{Header,Sidebar}.js`, rendered by
// `src/shared/components/layouts/DashboardLayout.js`.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import Header, {
  SHELL_FIXTURE_ID as HEADER_FIXTURE_ID,
  SHIPPED_SHELL_MODULE as HEADER_SHIPPED_MODULE,
} from "../../src/shared/ui/shell/Header.jsx";
import Sidebar, {
  SHELL_FIXTURE_ID as SIDEBAR_FIXTURE_ID,
  SHIPPED_SHELL_MODULE as SIDEBAR_SHIPPED_MODULE,
} from "../../src/shared/ui/shell/Sidebar.jsx";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const srcRoot = path.join(repoRoot, "src");
const shellRoot = path.join(srcRoot, "shared", "ui", "shell");
const fixtureHeader = path.join(shellRoot, "Header.jsx");
const fixtureSidebar = path.join(shellRoot, "Sidebar.jsx");

const SOURCE_EXTENSIONS = [".js", ".jsx", ".ts", ".tsx"];
/** Static imports, re-exports, dynamic imports and CommonJS requires. */
const IMPORT_SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(|\brequire\s*\()\s*["']([^"']+)["']/g;

function isFile(candidate) {
  try {
    return statSync(candidate).isFile();
  } catch {
    return false;
  }
}

function listSourceFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...listSourceFiles(absolute));
    else if (SOURCE_EXTENSIONS.includes(path.extname(entry.name))) files.push(absolute);
  }
  return files;
}

/** Story and test modules are not production entry points. */
function isProductionModule(file) {
  return !/\.(?:stories|test|spec)\./.test(path.basename(file));
}

function resolveSpecifier(specifier, fromFile) {
  if (specifier.startsWith("@/")) return path.join(srcRoot, specifier.slice(2));
  if (specifier.startsWith(".")) return path.resolve(path.dirname(fromFile), specifier);
  return null;
}

function resolveFile(candidate) {
  if (isFile(candidate)) return candidate;
  for (const extension of SOURCE_EXTENSIONS) {
    const withExtension = `${candidate}${extension}`;
    if (isFile(withExtension)) return withExtension;
  }
  for (const extension of SOURCE_EXTENSIONS) {
    const indexed = path.join(candidate, `index${extension}`);
    if (isFile(indexed)) return indexed;
  }
  return null;
}

/** Every module reachable from the given entry files through static imports. */
function importClosure(entryFiles) {
  const reached = new Set();
  const queue = [...entryFiles];
  while (queue.length > 0) {
    const file = queue.pop();
    if (reached.has(file)) continue;
    reached.add(file);
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(IMPORT_SPECIFIER)) {
      const target = resolveSpecifier(match[1], file);
      if (!target) continue;
      const resolved = resolveFile(target);
      if (resolved && !reached.has(resolved)) queue.push(resolved);
    }
  }
  return reached;
}

describe("Storybook shell preview stays a marked fixture (#2305)", () => {
  it("states the preview role in both fixture modules", () => {
    expect(HEADER_FIXTURE_ID).toBe("durindoor-ds-shell-preview");
    expect(HEADER_FIXTURE_ID).toBe(SIDEBAR_FIXTURE_ID);
    expect(HEADER_SHIPPED_MODULE).toBe("@/shared/components/Header.js");
    expect(SIDEBAR_SHIPPED_MODULE).toBe("@/shared/components/Sidebar.js");
    for (const shipped of [HEADER_SHIPPED_MODULE, SIDEBAR_SHIPPED_MODULE]) {
      expect(isFile(path.join(srcRoot, shipped.replace("@/", ""))), shipped).toBe(true);
    }
    for (const fixture of [fixtureHeader, fixtureSidebar]) {
      const source = readFileSync(fixture, "utf8");
      expect(source, fixture).toMatch(/Storybook preview fixture/);
      expect(source, fixture).toMatch(/not the shipped/);
      expect(source, fixture).toContain("SHELL_FIXTURE_ID");
      expect(source, fixture).toContain("SHIPPED_SHELL_MODULE");
    }
  });

  it("marks the rendered preview elements", () => {
    const header = renderToStaticMarkup(createElement(Header, { title: "Providers" }));
    expect(header).toContain(`data-shell-fixture="${HEADER_FIXTURE_ID}"`);

    const sidebar = renderToStaticMarkup(createElement(Sidebar, { activePath: "/dashboard/usage" }));
    expect(sidebar).toContain(`data-shell-fixture="${SIDEBAR_FIXTURE_ID}"`);
  });

  it("keeps every production page out of the preview shell", () => {
    const entries = listSourceFiles(path.join(srcRoot, "app")).filter(isProductionModule);
    expect(entries.length).toBeGreaterThan(0);

    const reached = importClosure(entries);
    const offenders = [...reached]
      .filter((file) => file === fixtureHeader || file === fixtureSidebar || file.startsWith(`${shellRoot}${path.sep}`))
      .map((file) => path.relative(repoRoot, file))
      .sort();
    expect(offenders).toEqual([]);
  });

  it("never names the preview shell from production source", () => {
    const offenders = listSourceFiles(srcRoot)
      .filter((file) => !file.startsWith(`${shellRoot}${path.sep}`))
      .filter((file) => {
        const source = readFileSync(file, "utf8");
        return source.includes("shared/ui/shell/Header") || source.includes("shared/ui/shell/Sidebar");
      })
      .map((file) => path.relative(repoRoot, file))
      .sort();
    expect(offenders).toEqual([]);
  });

  it("renders the shipped shell in the dashboard layout", () => {
    const routeLayout = readFileSync(path.join(srcRoot, "app", "(dashboard)", "layout.js"), "utf8");
    expect(routeLayout).toContain("DashboardLayout");

    const dashboardLayout = readFileSync(path.join(srcRoot, "shared", "components", "layouts", "DashboardLayout.js"), "utf8");
    expect(dashboardLayout).toMatch(/import Sidebar from "\.\.\/Sidebar";/);
    expect(dashboardLayout).toMatch(/import Header from "\.\.\/Header";/);
    expect(dashboardLayout).not.toContain("ui/shell");
  });

  it("keeps the shell stories wired to the fixture", () => {
    const stories = readFileSync(path.join(shellRoot, "Shell.stories.jsx"), "utf8");
    expect(stories).toMatch(/import Header from "\.\/Header";/);
    expect(stories).toMatch(/import Sidebar from "\.\/Sidebar";/);

    const shell = readFileSync(path.join(shellRoot, "DashboardShell.jsx"), "utf8");
    expect(shell).toMatch(/import Header from "\.\/Header";/);
    expect(shell).toMatch(/import Sidebar from "\.\/Sidebar";/);

    const decorator = readFileSync(path.join(shellRoot, "withDashboardShell.jsx"), "utf8");
    expect(decorator).toMatch(/import DashboardShell from "\.\/DashboardShell";/);
  });
});
