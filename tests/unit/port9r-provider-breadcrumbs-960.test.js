// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));

const { getPageInfo } = await import("../../src/shared/components/Header.js");

describe("dashboard header breadcrumbs (9router #960)", () => {
  it("titles free and web-cookie provider detail pages from the full provider map", () => {
    for (const id of ["opencode", "copilot-web"]) {
      const info = getPageInfo(`/dashboard/providers/${id}`);
      expect(info.title).toBeTruthy();
      expect(info.title).not.toBe("");
      expect(info.breadcrumbs).toEqual([
        { label: "Providers", href: "/dashboard/providers" },
        expect.objectContaining({ provider: id }),
      ]);
    }
  });

  it("does not repeat the media kind link as a separate Media Providers crumb", () => {
    const info = getPageInfo("/dashboard/media-providers/image/openai");
    const hrefs = info.breadcrumbs.filter((c) => c.href).map((c) => c.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    expect(info.breadcrumbs.map((c) => c.label)).toEqual(["Text to Image", expect.any(String)]);
  });
});

it("gives the shell a title for every destination and uses navigable parents", async () => {
  const { DASHBOARD_PAGES } = await import("../../src/shared/components/SidebarNavIcons.js");
  const urls = new Set(DASHBOARD_PAGES.map((page) => page.href));
  expect(urls.size).toBe(DASHBOARD_PAGES.length);
  for (const url of urls) {
    const page = getPageInfo(url);
    expect(page.title, url).toBeTruthy();
    for (const crumb of page.breadcrumbs) {
      if (crumb.href) expect(urls.has(crumb.href), crumb.href).toBe(true);
    }
  }
  expect(getPageInfo("/dashboard").title).toBe(getPageInfo("/dashboard/usage").title);
  expect(getPageInfo("/dashboard/keys").title).toBe("API Keys");
  expect(getPageInfo("/dashboard/media-providers/web").title).toBe("Web Fetch & Search");
  expect(getPageInfo("/dashboard/media-providers/combo/abc").breadcrumbs).toEqual([]);
  expect(getPageInfo("/dashboard/media-providers/webSearch/test").breadcrumbs[0].href).toBe("/dashboard/media-providers/web");
  expect(getPageInfo("/dashboard/mcp-gateway/keys").breadcrumbs[0].href).toBe("/dashboard/mcp-gateway");
});
