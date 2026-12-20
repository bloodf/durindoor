// Sidebar navigation data model, icon constants, and helpers.
//
// This module is deliberately JSX-free so unit tests can import the nav
// structure and the NavIcon helper without a JSX transformer. Sidebar.js
// renders these sections and calls NavIcon inside the JSX tree.
//
// NAV_SECTIONS is the single source of truth for the dashboard information
// architecture. Every dashboard route appears exactly once, grouped into five
// labeled SaaS-style sections, top to bottom:
//
//   MONITOR    — observe traffic and provider state
//   BUILD      — configure routing and credentials
//   OPTIMIZE   — token-saving tooling
//   INTEGRATE  — connect external clients and media kinds
//   REFERENCE  — documentation link and debugging aids
//
// Settings (profile) is not part of NAV_SECTIONS; PROFILE_NAV_ITEM is pinned
// at the bottom of the rail, above the collapse toggle.
//
// Entry shapes:
//   item  — { type: "item", href, label, icon, exact?, requiresTranslator?, external? }
//           `exact` defaults to prefix matching; `requiresTranslator` entries
//           are hidden unless the translator feature flag is enabled;
//           `external` entries link off-site and open in a new tab.
//   group — { type: "group", key, label, icon, children: [<item-like>] }
//           collapsible parent; the narrow rail opens a list of its children.
//   media — { type: "media", key, label, icon, basePath }
//           Media Providers accordion; children are resolved at render time
//           from MEDIA_PROVIDER_KINDS + COMBINED_WEB_ITEM.

import { createElement } from "react";
import { isString } from "@/shared/utils/typeChecks.js";
import V5MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";
import { DOCS_URL } from "@/shared/constants/docs";
import { SETTINGS_PAGES } from "@/shared/constants/dashboard";
import { MEDIA_PROVIDER_KINDS } from "@/shared/constants/providers";

// Segment-boundary active check.
// Returns true when the current pathname starts with href, with three guards:
// 1. The dashboard root redirect page never counts as active.
// 2. exact=true requires an equal pathname (used for leaf nav items to
//    avoid a parent route lighting up a sibling child page).
// 3. Non-exact matches only succeed when the path continues past a '/' boundary
//    (so /dashboard/media-providers/image matches /dashboard/media-providers,
//    but /dashboard/media-providers-foo does not).
export function isActivePath(pathname, href, exact = false) {
  if (!pathname || href === "/dashboard") return false;
  if (exact) return pathname === href;
  return pathname.startsWith(`${href}/`) || pathname === href;
}

// const VISIBLE_MEDIA_KINDS = ["embedding", "image", "imageToText", "tts", "stt", "webSearch", "webFetch", "video", "music"];
export const VISIBLE_MEDIA_KINDS = ["embedding", "image", "tts", "stt", "systemone"];
// Combined entry: webSearch + webFetch share one page at /dashboard/media-providers/web
export const COMBINED_WEB_ITEM = { id: "web", label: "Web Fetch & Search", icon: "travel_explore", href: "/dashboard/media-providers/web" };

export const BRAND_LOGO_SRC = "/icons/icon-512.png";
export const BRAND_LOGO_ALT = "";

// Labeled navigation sections. Usage is the dashboard home (the root
// /dashboard route redirects to /dashboard/usage).
export const NAV_SECTIONS = [
  {
    key: "monitor",
    label: "Monitor",
    entries: [
      { type: "item", href: "/dashboard/usage", label: "Usage", icon: "bar_chart" },
      { type: "item", href: "/dashboard/timeline", label: "Timeline", icon: "timeline" },
      { type: "item", href: "/dashboard/quota", label: "Quota Tracker", icon: "data_usage" },
      { type: "item", href: "/dashboard/checkin", label: "Check-in", icon: "checklist", exact: true },
      { type: "item", href: "/dashboard/health", label: "Health", icon: "monitor_heart" },
      { type: "item", href: "/dashboard/console-log", label: "Console Log", icon: "terminal", exact: true },
    ],
  },
  {
    key: "build",
    label: "Build",
    entries: [
      { type: "item", href: "/dashboard/playground", label: "Playground", icon: "chat" },
      { type: "item", href: "/dashboard/combos", label: "Combos", icon: "layers" },
      // Providers links straight to the configuration grid; Health and Quota
      // Tracker live under Monitor.
      { type: "item", href: "/dashboard/providers", label: "Providers", icon: "dns", exact: false },
      { type: "item", href: "/dashboard/endpoint", label: "Endpoint", icon: "api" },
      { type: "item", href: "/dashboard/keys", label: "API Keys", icon: "vpn_key" },
      { type: "item", href: "/dashboard/proxy-pools", label: "Proxy Pools", icon: "lan" },
    ],
  },
  {
    key: "optimize",
    label: "Optimize",
    entries: [
      // Token Saver: Statistics renders the overview dashboard; Settings holds
      // the RTK/Headroom/PXPIPE toggles. Headroom (full-page UI owned by the
      // HeadroomWebui worker) and Test Savers (compression preview studio) are
      // sibling entries, not children.
      {
        type: "group",
        key: "token-saver",
        label: "Token Saver",
        icon: "savings",
        children: [
          { href: "/dashboard/token-saver", label: "Statistics", icon: "bar_chart" },
          { href: "/dashboard/token-saver/settings", label: "Settings", icon: "settings" },
        ],
      },
      { type: "item", href: "/dashboard/headroom", label: "Headroom", icon: "memory" },
      { type: "item", href: "/dashboard/compression-studio", label: "Test Savers", icon: "compress" },
    ],
  },
  {
    key: "integrate",
    label: "Integrate",
    entries: [
      // Instances and keys are separate pages; the group keeps both one click
      // away without a second top-level entry competing with MCP Gateway.
      {
        type: "group",
        key: "mcp-gateway",
        label: "MCP Gateway",
        icon: "hub",
        children: [
          { href: "/dashboard/mcp-gateway", label: "Instances", icon: "dns", exact: true },
          { href: "/dashboard/mcp-gateway/keys", label: "Keys", icon: "vpn_key" },
        ],
      },
      { type: "item", href: "/dashboard/cli-tools", label: "CLI Tools", icon: "terminal", exact: false },
      { type: "item", href: "/dashboard/skills", label: "Skills", icon: "extension" },
      { type: "item", href: "/dashboard/auto-configure", label: "Auto-configure", icon: "auto_fix" },
      { type: "media", key: "media-providers", label: "Media Providers", icon: "perm_media", basePath: "/dashboard/media-providers" },
      { type: "item", href: "/dashboard/media-routes", label: "Media Routes", icon: "alt_route" },
    ],
  },
  {
    key: "reference",
    label: "Reference",
    entries: [
      // External: opens the public docs site in a new tab.
      { type: "item", href: DOCS_URL, label: "Docs", icon: "menu_book", external: true },
      { type: "item", href: "/dashboard/translator", label: "Translator", icon: "translate", exact: true, requiresTranslator: true },
    ],
  },
];

// Profile/settings is rendered pinned at the bottom of the rail so it stays
// unrelated to the Token Saver Settings page; it keeps its own icon and label.
export const PROFILE_NAV_ITEM = { href: "/dashboard/profile", label: "Settings", icon: "settings" };

/** Keep the page finder, mobile drawer and desktop rail on the same routes. */
export const DASHBOARD_SECTIONS = NAV_SECTIONS.map((section) => ({
  ...section,
  entries: section.entries.map((entry) => entry.type === "media" ? {
    ...entry,
    children: [
      ...MEDIA_PROVIDER_KINDS.filter((kind) => VISIBLE_MEDIA_KINDS.includes(kind.id)).map((kind) => ({
        href: `${entry.basePath}/${kind.id}`, label: kind.label, icon: kind.icon, exact: false,
      })),
      COMBINED_WEB_ITEM,
    ],
  } : entry),
}));

export const DASHBOARD_PAGES = [
  ...DASHBOARD_SECTIONS.flatMap((section) => section.entries
    .filter((entry) => !entry.external)
    .flatMap((entry) => entry.children
      ? entry.children.map((child) => ({ ...child, group: entry.label }))
      : [{ ...entry, group: section.label }])),
  { ...PROFILE_NAV_ITEM, group: "Dashboard" },
  ...SETTINGS_PAGES.map((page) => ({ ...page, group: "Settings" })),
  { href: "/dashboard/monitoring", label: "Monitoring", icon: "monitoring", group: "Monitor" },
  { href: "/dashboard/pxpipe", label: "PXPIPE", icon: "route", group: "Optimize" },
  { href: "/dashboard/mitm", label: "MITM Proxy", icon: "security", group: "Integrate" },
];

/**
 * Static, allowlisted Settings subsections. Every entry names a tab that already
 * exists, the panel that tab renders, and where one exists a disclosure and the
 * control to focus. `controlId` pins the exact element id for a control whose
 * label text is shared or conditional, so a missing id resolves to nothing
 * instead of a same-named control elsewhere. This is data only: it never grants
 * access, never changes a draft and never saves.
 */
export const SETTINGS_ANCHORS = [
  { id: "general-updates", label: "Update notifications", icon: "notifications", tab: "general", panel: "General settings", control: "Show update notifications" },
  { id: "general-model-exposure", label: "Model exposure list", icon: "view_list", tab: "general", panel: "General settings",
    disclosure: "Model exposure list", control: "Allowlist" },
  { id: "security-login", label: "Require login", icon: "shield_lock", tab: "security", panel: "Security settings", control: "Require login" },
  { id: "security-password", label: "Change password", icon: "password", tab: "security", panel: "Security settings",
    control: "Current password", controlId: "profile-current-password" },
  { id: "security-mfa", label: "Two-factor authentication", icon: "shield_person", tab: "security", panel: "Security settings",
    control: ["Enable two-factor", "Disable two-factor"] },
  { id: "routing-strategy", label: "Routing strategy", icon: "route", tab: "routing", panel: "Routing settings", control: "Combo Round Robin" },
  { id: "routing-vision", label: "Vision Bridge", icon: "visibility", tab: "routing", panel: "Routing settings", control: "Vision Bridge" },
  { id: "network-proxy", label: "Outbound proxy", icon: "lan", tab: "network", panel: "Network settings", control: "Outbound Proxy" },
  { id: "network-proxy-test", label: "Proxy test destination", icon: "travel_explore", tab: "network", panel: "Network settings",
    disclosure: "Proxy test destination", control: "Test URL" },
  { id: "network-firecrawl", label: "Firecrawl endpoint", icon: "web", tab: "network", panel: "Network settings", disclosure: "Firecrawl endpoint", control: "Firecrawl URL" },
  { id: "system-backup", label: "Database backup", icon: "backup", tab: "system", panel: "System and data settings", control: "Download Backup" },
  { id: "system-observability", label: "Observability", icon: "monitoring", tab: "system", panel: "System and data settings", control: "Enable Observability" },
  { id: "system-retention", label: "Data retention", icon: "cleaning_services", tab: "system", panel: "System and data settings", control: "Auto-clean old data" },
];

/** The tab fragment is what the Settings page already reads; the query names the subsection. */
export const settingsAnchorHref = (anchor) => `/dashboard/profile?settings=${anchor.id}#${anchor.tab}`;

export const SETTINGS_ANCHOR_PAGES = SETTINGS_ANCHORS.map((anchor) => ({
  href: settingsAnchorHref(anchor),
  label: anchor.label,
  icon: anchor.icon,
  group: "Settings",
  anchorId: anchor.id,
}));

/** Browser-local pins. They only reorder what the user can already reach. */
export const PINNED_PAGES_KEY = "durindoor.sidebar.pinnedPages";
export const MAX_PINNED_PAGES = 8;

export function readPinnedPageIds(value) {
  try {
    const parsed = Array.isArray(value) ? value : JSON.parse(value || "null");
    return Array.isArray(parsed) ? parsed.filter((id) => isString(id) && id) : [];
  } catch { return []; }
}

/** Keep only ids that still resolve to a reachable destination, in stored order. */
export function normalizePinnedPageIds(value, availableHrefs) {
  const allowed = new Set(availableHrefs);
  const seen = new Set();
  const result = [];
  for (const id of readPinnedPageIds(value)) {
    if (!allowed.has(id) || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    if (result.length === MAX_PINNED_PAGES) break;
  }
  return result;
}

/**
 * Render a sidebar navigation icon unconditionally with V5MotionIcon.
 *
 * @param {object} props
 * @param {string} props.icon Icon name passed to V5MotionIcon.
 * @param {boolean} [props.isActive] Highlights the active route icon with the accent token.
 * @param {string|number} [props.size="18"] Pixel size passed to V5MotionIcon.
 */
export function NavIcon({ icon, isActive, size = "18" }) {
  return createElement(V5MotionIcon, { name: icon, size: Number(size), className: isActive ? "text-dd-accent" : "" });
}
