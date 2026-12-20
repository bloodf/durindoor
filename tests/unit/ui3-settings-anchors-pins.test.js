// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const settingsState = vi.hoisted(() => ({ settings: { showUpdateNotifications: false } }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/token-saver", redirect: vi.fn() }));
vi.mock("next/link", () => ({ default: ({ href, children, ...props }) => React.createElement("a", { href, ...props }, children) }));
vi.mock("@/store/settingsStore", () => ({ default: Object.assign((selector) => selector(settingsState), { getState: () => ({ fetchSettings: vi.fn() }) }) }));
vi.mock("@/shared/ui/v5/motion/MotionIcon.jsx", () => ({ default: ({ name }) => React.createElement("span", { "data-motion-icon": name, "aria-hidden": "true" }) }));
vi.mock("@/shared/components/UpdatePanel", () => ({ default: () => null }));
import Sidebar from "../../src/shared/components/Sidebar.js";
import {
  MAX_PINNED_PAGES,
  PINNED_PAGES_KEY,
  SETTINGS_ANCHORS,
  SETTINGS_ANCHOR_PAGES,
  normalizePinnedPageIds,
  readPinnedPageIds,
  settingsAnchorHref,
} from "../../src/shared/components/SidebarNavIcons.js";
import { SETTINGS_ANCHOR_EVENT, applySettingsAnchor, findSettingsAnchor, readSettingsAnchorId } from "../../src/shared/components/SidebarSettingsAnchor.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let container;

beforeEach(() => {
  window.localStorage.clear();
  settingsState.settings = { showUpdateNotifications: false };
});

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container?.remove();
  root = null;
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

async function render(element) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(element));
}

async function rerender(element) {
  await act(async () => root.render(element));
}

// A mutation observer resolves on a microtask, so let the queue drain.
async function flush() {
  await act(async () => {
    for (let index = 0; index < 5; index += 1) await Promise.resolve();
  });
}

const pinnedLinks = () => [...container.querySelectorAll('[aria-label="Pinned pages"] a')].map((node) => node.getAttribute("href"));
const storedPins = () => JSON.parse(window.localStorage.getItem(PINNED_PAGES_KEY) || "null");

describe("settings subsection destinations", () => {
  it("keeps every allowlisted destination unique and rooted on the Settings page", () => {
    const ids = SETTINGS_ANCHORS.map((anchor) => anchor.id);
    expect(new Set(ids).size).toBe(ids.length);
    const hrefs = SETTINGS_ANCHOR_PAGES.map((page) => page.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const anchor of SETTINGS_ANCHORS) {
      expect(anchor.tab, anchor.id).toBeTruthy();
      expect(anchor.panel, anchor.id).toBeTruthy();
      expect(settingsAnchorHref(anchor)).toBe(`/dashboard/profile?settings=${anchor.id}#${anchor.tab}`);
      expect(SETTINGS_ANCHOR_PAGES.find((page) => page.anchorId === anchor.id).group).toBe("Settings");
    }
  });

  it("resolves only ids from the static allowlist", () => {
    expect(readSettingsAnchorId("?settings=network-firecrawl")).toBe("network-firecrawl");
    expect(readSettingsAnchorId("")).toBe("");
    expect(readSettingsAnchorId(undefined)).toBe("");
    expect(findSettingsAnchor(SETTINGS_ANCHORS, "network-firecrawl")?.panel).toBe("Network settings");
    expect(findSettingsAnchor(SETTINGS_ANCHORS, "../../etc/passwd")).toBeNull();
    expect(findSettingsAnchor(SETTINGS_ANCHORS, "")).toBeNull();
  });

  it("expands the target disclosure and focuses its control without writing anything", () => {
    const host = document.createElement("div");
    host.innerHTML = `
      <form id="probe-form">
        <section role="tabpanel" aria-label="Network settings">
          <details>
            <summary><span>Firecrawl endpoint</span><span>Default</span></summary>
            <label for="probe-firecrawl">Firecrawl URL</label>
            <input id="probe-firecrawl" value="https://example.test" />
          </details>
        </section>
      </form>`;
    document.body.append(host);
    const submitted = vi.fn();
    const edited = vi.fn();
    host.addEventListener("submit", submitted);
    host.addEventListener("input", edited);
    host.addEventListener("change", edited);
    try {
      expect(applySettingsAnchor(findSettingsAnchor(SETTINGS_ANCHORS, "network-firecrawl"), document)).toBe(true);
      expect(host.querySelector("details").open).toBe(true);
      expect(document.activeElement.id).toBe("probe-firecrawl");
      expect(host.querySelector("#probe-firecrawl").value).toBe("https://example.test");
      expect(submitted).not.toHaveBeenCalled();
      expect(edited).not.toHaveBeenCalled();
      expect(applySettingsAnchor(findSettingsAnchor(SETTINGS_ANCHORS, "network-firecrawl"), document.querySelector("#probe-form"))).toBe(true);
    } finally { host.remove(); }
  });

  it("focuses a required control whose label carries the Field asterisk", () => {
    const host = document.createElement("div");
    host.innerHTML = `
      <section role="tabpanel" aria-label="Security settings">
        <label for="probe-require-login">Require login</label>
        <button type="button" role="switch" id="probe-require-login"></button>
        <form>
          <label for="profile-current-password">Current password<span aria-hidden="true"> *</span></label>
          <input id="profile-current-password" type="password" />
        </form>
      </section>`;
    document.body.append(host);
    try {
      const anchor = findSettingsAnchor(SETTINGS_ANCHORS, "security-password");
      expect(anchor.controlId).toBe("profile-current-password");
      expect(applySettingsAnchor(anchor, document)).toBe(true);
      expect(document.activeElement.id).toBe("profile-current-password");
      // The name alone resolves too, once the required asterisk is ignored.
      host.querySelector("#profile-current-password").blur();
      expect(applySettingsAnchor({ ...anchor, controlId: undefined }, document)).toBe(true);
      expect(document.activeElement.id).toBe("profile-current-password");
    } finally { host.remove(); }
  });

  it("never focuses an unrelated control when the named control is not rendered", () => {
    const host = document.createElement("div");
    host.innerHTML = `
      <section role="tabpanel" aria-label="Security settings">
        <label for="probe-require-login">Require login</label>
        <button type="button" role="switch" id="probe-require-login"></button>
      </section>`;
    document.body.append(host);
    try {
      const anchor = findSettingsAnchor(SETTINGS_ANCHORS, "security-password");
      expect(applySettingsAnchor(anchor, document)).toBe(false);
      expect(applySettingsAnchor({ ...anchor, controlId: undefined }, document)).toBe(false);
      expect(document.activeElement).not.toBe(host.querySelector("#probe-require-login"));
      expect(host.contains(document.activeElement)).toBe(false);
    } finally { host.remove(); }
  });

  it("does nothing for a panel that is not rendered or not visible", () => {
    const host = document.createElement("div");
    host.innerHTML = '<section role="tabpanel" aria-label="Network settings" hidden><input id="probe-hidden" /></section>';
    document.body.append(host);
    try {
      expect(applySettingsAnchor(findSettingsAnchor(SETTINGS_ANCHORS, "network-proxy"), document)).toBe(false);
      expect(document.activeElement).not.toBe(host.querySelector("#probe-hidden"));
    } finally { host.remove(); }
  });
});

describe("pinned pages", () => {
  it("keeps only reachable ids, in stored order, without duplicates", () => {
    const available = ["/dashboard/usage", "/dashboard/keys"];
    expect(normalizePinnedPageIds('["/dashboard/keys","/dashboard/usage","/dashboard/keys"]', available)).toEqual(["/dashboard/keys", "/dashboard/usage"]);
    expect(normalizePinnedPageIds('["/dashboard/translator","/dashboard/removed"]', available)).toEqual([]);
    expect(normalizePinnedPageIds("{broken", available)).toEqual([]);
    expect(normalizePinnedPageIds(null, available)).toEqual([]);
    expect(readPinnedPageIds('[1,"/dashboard/usage",null]')).toEqual(["/dashboard/usage"]);
    const many = JSON.stringify(Array.from({ length: MAX_PINNED_PAGES + 4 }, (_, index) => `/dashboard/page-${index}`));
    expect(normalizePinnedPageIds(many, Array.from({ length: MAX_PINNED_PAGES + 4 }, (_, index) => `/dashboard/page-${index}`))).toHaveLength(MAX_PINNED_PAGES);
  });

  it("lists pinned destinations and prunes a translator pin while the feature is unavailable", async () => {
    window.localStorage.setItem(PINNED_PAGES_KEY, JSON.stringify(["/dashboard/usage", "/dashboard/translator", "/dashboard/removed-route"]));
    await render(React.createElement(Sidebar, { onToggleCollapse: vi.fn() }));
    expect(pinnedLinks()).toEqual(["/dashboard/usage"]);
    expect(storedPins()).toEqual(["/dashboard/usage"]);
  });

  it("keeps a translator pin while the feature is available", async () => {
    settingsState.settings = { showUpdateNotifications: false, enableTranslator: true };
    window.localStorage.setItem(PINNED_PAGES_KEY, JSON.stringify(["/dashboard/translator"]));
    await render(React.createElement(Sidebar, { onToggleCollapse: vi.fn() }));
    expect(pinnedLinks()).toEqual(["/dashboard/translator"]);
    expect(storedPins()).toEqual(["/dashboard/translator"]);
  });

  it("keeps a stored translator pin while settings are still loading", async () => {
    settingsState.settings = null;
    window.localStorage.setItem(PINNED_PAGES_KEY, JSON.stringify(["/dashboard/translator"]));
    await render(React.createElement(Sidebar, { onToggleCollapse: vi.fn() }));
    expect(pinnedLinks()).toEqual([]);
    expect(storedPins()).toEqual(["/dashboard/translator"]);
  });

  it("restores the translator pin once loaded settings enable it", async () => {
    settingsState.settings = null;
    window.localStorage.setItem(PINNED_PAGES_KEY, JSON.stringify(["/dashboard/translator"]));
    await render(React.createElement(Sidebar, { onToggleCollapse: vi.fn() }));
    settingsState.settings = { showUpdateNotifications: false, enableTranslator: true };
    await rerender(React.createElement(Sidebar, { onToggleCollapse: vi.fn() }));
    expect(pinnedLinks()).toEqual(["/dashboard/translator"]);
    expect(storedPins()).toEqual(["/dashboard/translator"]);
  });

  it("prunes the translator pin once loaded settings disable it", async () => {
    settingsState.settings = null;
    window.localStorage.setItem(PINNED_PAGES_KEY, JSON.stringify(["/dashboard/translator"]));
    await render(React.createElement(Sidebar, { onToggleCollapse: vi.fn() }));
    settingsState.settings = { showUpdateNotifications: false, enableTranslator: false };
    await rerender(React.createElement(Sidebar, { onToggleCollapse: vi.fn() }));
    expect(pinnedLinks()).toEqual([]);
    expect(storedPins()).toEqual([]);
  });

  it("activates a pinned settings subsection from the rail", async () => {
    const anchor = SETTINGS_ANCHOR_PAGES.find((page) => page.anchorId === "network-firecrawl");
    window.localStorage.setItem(PINNED_PAGES_KEY, JSON.stringify([anchor.href]));
    await render(React.createElement(Sidebar, { onToggleCollapse: vi.fn() }));
    const seen = vi.fn();
    const blockNavigation = (event) => event.preventDefault();
    window.addEventListener(SETTINGS_ANCHOR_EVENT, seen);
    document.addEventListener("click", blockNavigation);
    try {
      await act(async () => { container.querySelector('[aria-label="Pinned pages"] a').click(); });
      expect(seen).toHaveBeenCalledTimes(1);
      expect(seen.mock.calls[0][0].detail.id).toBe("network-firecrawl");
    } finally {
      window.removeEventListener(SETTINGS_ANCHOR_EVENT, seen);
      document.removeEventListener("click", blockNavigation);
    }
  });

  it("applies a deep link once its destination renders late", async () => {
    await render(React.createElement(Sidebar, { onToggleCollapse: vi.fn() }));
    window.dispatchEvent(new CustomEvent(SETTINGS_ANCHOR_EVENT, { detail: { id: "network-firecrawl" } }));
    const host = document.createElement("div");
    host.innerHTML = `
      <section role="tabpanel" aria-label="Network settings">
        <details>
          <summary><span>Firecrawl endpoint</span></summary>
          <label for="probe-late-firecrawl">Firecrawl URL</label>
          <input id="probe-late-firecrawl" />
        </details>
      </section>`;
    document.body.append(host);
    try {
      await flush();
      expect(host.querySelector("details").open).toBe(true);
      expect(document.activeElement.id).toBe("probe-late-firecrawl");
    } finally { host.remove(); }
  });

  it("finds a settings subsection and pins it from the page finder", async () => {
    await render(React.createElement(Sidebar, { onToggleCollapse: vi.fn() }));
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }));
    });
    const dialog = document.querySelector("dialog[open]");
    const input = dialog.querySelector('input[type="search"]');
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    await act(async () => {
      setValue.call(input, "firecrawl");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const hrefs = [...dialog.querySelectorAll("nav a")].map((node) => node.getAttribute("href"));
    expect(hrefs).toEqual(["/dashboard/profile?settings=network-firecrawl#network"]);
    const pin = [...dialog.querySelectorAll("button")].find((node) => node.getAttribute("aria-label") === "Pin Firecrawl endpoint");
    await act(async () => pin.click());
    expect(storedPins()).toEqual(["/dashboard/profile?settings=network-firecrawl#network"]);
    expect(pinnedLinks()).toEqual(["/dashboard/profile?settings=network-firecrawl#network"]);
  });
});
