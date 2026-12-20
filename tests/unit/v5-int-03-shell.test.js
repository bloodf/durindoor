// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/token-saver", redirect: vi.fn() }));
vi.mock("next/link", () => ({ default: ({ href, children, ...props }) => React.createElement("a", { href, ...props }, children) }));
vi.mock("@/store/settingsStore", () => ({ default: Object.assign((selector) => selector({ settings: { showUpdateNotifications: false } }), { getState: () => ({ fetchSettings: vi.fn() }) }) }));
vi.mock("@/shared/ui/v5/motion/MotionIcon.jsx", () => ({ default: ({ name }) => React.createElement("span", { "data-motion-icon": name, "aria-hidden": "true" }) }));
vi.mock("@/shared/components/UpdatePanel", () => ({ default: () => null }));
import Sidebar from "../../src/shared/components/Sidebar.js";
import { prepareDashboardSearch } from "../../src/shared/utils/dashboardSearch.js";
import LanguageSwitcher from "../../src/shared/components/LanguageSwitcher.js";
import HeaderLanguage from "../../src/shared/components/HeaderLanguage.js";
import { reloadTranslations } from "../../src/i18n/runtime.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let container;
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container?.remove();
  root = null;
  vi.unstubAllGlobals();
});
async function render(element) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(element));
}

it("renders navigation with Dashboard label and motion icons", async () => {
  await render(React.createElement(Sidebar, { onClose: vi.fn() }));
  const nav = container.querySelector('aside[aria-label="Dashboard navigation"]');
  const active = nav.querySelector('a[aria-current="page"]');
  expect(active.textContent).toContain("Dashboard");
  expect(nav.textContent).not.toContain("My dashboards");
  expect(active.querySelector("[data-motion-icon]")?.getAttribute("data-motion-icon")).toBe("token_saver_stats");
  expect(nav.querySelector('button[aria-expanded="true"]')).not.toBeNull();
  expect(active.className).toContain("focus-visible:");
});

it("keeps language names and failure feedback accessible", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 500 }));
  await render(React.createElement(LanguageSwitcher));
  const trigger = container.querySelector('button[title="Language"]');
  expect(trigger.textContent).toContain("English");
  expect(trigger.lastElementChild.getAttribute("aria-hidden")).toBe("true");
  await act(async () => trigger.click());
  const french = [...document.querySelectorAll("button")].find((button) => button.title === "Français");
  expect(french).toBeTruthy();
  expect(french.querySelector('[aria-hidden="true"]')).not.toBeNull();
  await act(async () => french.click());
  expect(document.querySelector('[role="alert"]').textContent).toContain("500");
});

it("filters native names, English names and region codes locally, then resets on reopen", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  await render(React.createElement(LanguageSwitcher));
  const trigger = container.querySelector('button[title="Language"]');
  await act(() => trigger.click());
  const search = document.querySelector('dialog input[type="search"]');
  const enter = async (query) => {
    await act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, query);
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    return [...document.querySelectorAll("dialog button[aria-pressed]")].map((button) => button.title);
  };
  expect(await enter("francais")).toEqual(["Français"]);
  expect(await enter("Portuguese")).toEqual(["Português (Brasil)", "Português (Portugal)"]);
  expect(await enter("pt-br")).toEqual(["Português (Brasil)"]);
  expect(await enter("unknown-language")).toEqual([]);
  expect(document.querySelector("dialog").textContent).toContain("No matching languages");
  await act(() => document.querySelector("dialog").dispatchEvent(new Event("cancel", { cancelable: true })));
  await act(() => trigger.click());
  expect(document.querySelector('dialog input[type="search"]').value).toBe("");
  expect(request).not.toHaveBeenCalled();
});

it("keeps the header and a mounted picker synchronized when another control changes locale", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })));
  await render(React.createElement(React.Fragment, null,
    React.createElement(HeaderLanguage), React.createElement(LanguageSwitcher)));
  try {
    document.cookie = "locale=pt-BR; path=/";
    await act(() => reloadTranslations());
    expect(container.querySelector('[aria-label="Change language"]').textContent).toContain("🇧🇷");
    expect(container.querySelector('button[title="Language"]:not([aria-label])').textContent).toContain("Português (Brasil)");
  } finally {
    document.cookie = "locale=; path=/; max-age=0";
    await act(() => reloadTranslations());
  }
});

it("traps drawer focus and returns it after Escape", async () => {
  const { default: Drawer } = await import("../../src/shared/ui/components/Drawer.jsx");
  function Fixture() {
    const [open, setOpen] = React.useState(false);
    return React.createElement(React.Fragment, null,
      React.createElement("button", { onClick: () => setOpen(true) }, "Open navigation"),
      React.createElement(Drawer, { open, onClose: () => setOpen(false), title: "Navigation" },
        React.createElement("button", null, "Last action")));
  }
  await render(React.createElement(Fixture));
  const opener = container.querySelector("button");
  opener.focus();
  await act(async () => opener.click());
  const dialog = document.querySelector("dialog[open]");
  expect(dialog).not.toBeNull();
  const last = [...dialog.querySelectorAll("button")].at(-1);
  last.focus();
  await act(async () => last.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })));
  expect(dialog.contains(document.activeElement)).toBe(true);
  await act(async () => dialog.dispatchEvent(new Event("cancel", { bubbles: false, cancelable: true })));
  expect(document.querySelector("dialog[open]")).toBeNull();
  expect(document.activeElement).toBe(opener);
});

it("disables language choices while saving", async () => {
  let finish;
  vi.stubGlobal("fetch", vi.fn(() => new Promise((resolve) => { finish = resolve; })));
  await render(React.createElement(LanguageSwitcher));
  await act(async () => container.querySelector('button[title="Language"]').click());
  const french = [...document.querySelectorAll("button")].find((button) => button.title === "Français");
  await act(async () => french.click());
  expect(french.disabled).toBe(true);
  await act(async () => finish({ ok: false, status: 500 }));
  expect(french.disabled).toBe(false);
});

it("renders the expected navigation labels", async () => {
  await render(React.createElement(Sidebar));
  const nav = container.querySelector("nav");
  const labels = [...nav.querySelectorAll("a, button")].map((node) => node.querySelector("span:not([aria-hidden])")?.textContent).filter(Boolean);
  expect(labels).toEqual(["Usage", "Timeline", "Quota Tracker", "Check-in", "Health", "Console Log", "Playground", "Combos", "Providers", "Endpoint", "API Keys", "Proxy Pools", "Token Saver", "Dashboard", "Settings", "Headroom", "Test Savers", "MCP Gateway", "CLI Tools", "Skills", "Auto-configure", "Media Providers", "Media Routes", "Docs"]);
});

it("redirects the dashboard root to usage", async () => {
  const { redirect } = await import("next/navigation");
  const { default: DashboardPage } = await import("../../src/app/(dashboard)/dashboard/page.js");
  DashboardPage();
  expect(redirect).toHaveBeenCalledWith("/dashboard/usage");
});

it("matches localized names, punctuation and word boundaries without mixing unrelated fields", () => {
  expect(prepareDashboardSearch("configuracoes")("Configurações")).toBe(true);
  expect(prepareDashboardSearch("se\u0301curite")("Sécurité")).toBe(true);
  expect(prepareDashboardSearch("网关")("MCP 网关")).toBe(true);
  expect(prepareDashboardSearch("ガイド")("カイト")).toBe(false);
  expect(prepareDashboardSearch("gateway mcp")("MCP", "Gateway")).toBe(true);
  expect(prepareDashboardSearch("mcpgateway")("MCP", "Gateway")).toBe(false);
  expect(prepareDashboardSearch(".*")("API Keys")).toBe(true);
});

it("finds nested destinations locally and never offers disabled or external pages", async () => {
  await render(React.createElement(Sidebar, { onToggleCollapse: vi.fn() }));
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }));
  });
  const dialog = document.querySelector("dialog[open]");
  const input = dialog.querySelector('input[type="search"]');
  const hrefs = () => [...dialog.querySelectorAll("nav a")].map((item) => item.getAttribute("href"));
  expect(hrefs()).toContain("/dashboard/settings/database");
  expect(hrefs()).not.toContain("/dashboard/translator");
  expect(hrefs().every((href) => href.startsWith("/dashboard/"))).toBe(true);
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  const search = (query) => act(async () => {
    setValue.call(input, query);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await search("APIkeys");
  expect(hrefs()).toEqual(["/dashboard/keys"]);
  await search("CHECK IN");
  expect(hrefs()).toContain("/dashboard/checkin");
  await search("settings token");
  expect(hrefs()).toEqual(["/dashboard/token-saver/settings"]);
  await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  expect(document.querySelector("dialog[open]")).toBeNull();
});

it("offers all group destinations on the collapsed rail without changing the saved rail size", async () => {
  const toggle = vi.fn();
  await render(React.createElement(Sidebar, { collapsed: true, onToggleCollapse: toggle }));
  await act(async () => container.querySelector('button[aria-label="MCP Gateway"]').click());
  const links = [...document.querySelectorAll("dialog[open] nav a")];
  expect(links.map((link) => link.getAttribute("href"))).toEqual(["/dashboard/mcp-gateway", "/dashboard/mcp-gateway/keys"]);
  await act(async () => links[1].click());
  expect(document.querySelector("dialog[open]")).toBeNull();
  expect(toggle).not.toHaveBeenCalled();
});
