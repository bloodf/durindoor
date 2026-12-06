/**
 * Storybook preview fixture — not the shipped dashboard sidebar.
 *
 * Production renders `src/shared/components/Sidebar.js` through
 * `src/shared/components/layouts/DashboardLayout.js`, and that component reads
 * the current route itself. This module only backs the Storybook shell
 * previews, where a story picks the active route to display.
 *
 * The preview is therefore a second sidebar with its own markup. Its role is
 * declared here so nothing can mistake it for the shipped shell:
 * `SHELL_FIXTURE_ID` marks the rendered element and `SHIPPED_SHELL_MODULE`
 * names the module production actually ships. The brand facts the preview
 * would otherwise drift on — the logo and the version label — are delegated
 * to the shipped shell instead of being copied here.
 */
import { useState } from "react";

import { DOCS_URL } from "@/shared/constants/docs";
import { APP_CONFIG } from "@/shared/constants/config";
import { BRAND_LOGO_ALT, BRAND_LOGO_SRC } from "@/shared/components/SidebarNavIcons.js";
import { StatusDot } from "@/shared/ui/components/StatusDot";

/** Identifies the Storybook-only shell preview modules. */
export const SHELL_FIXTURE_ID = "durindoor-ds-shell-preview";

/** The shipped module this fixture previews. Production renders this one. */
export const SHIPPED_SHELL_MODULE = "@/shared/components/Sidebar.js";

/**
 * Canonical dashboard navigation consumed by shell and page previews.
 * Mirrors the production sidebar IA in
 * `src/shared/components/SidebarNavIcons.js` (NAV_SECTIONS): MONITOR → BUILD →
 * OPTIMIZE → INTEGRATE → REFERENCE, with Settings pinned at the bottom.
 */
export const NAV_GROUPS = [
  {
    label: "MONITOR",
    items: [
      { label: "Usage", icon: "monitoring", href: "/dashboard/usage" },
      { label: "Timeline", icon: "timeline", href: "/dashboard/timeline" },
      { label: "Quota Tracker", icon: "data_usage", href: "/dashboard/quota" },
      { label: "Check-in", icon: "checklist", href: "/dashboard/checkin" },
      { label: "Health", icon: "monitor_heart", href: "/dashboard/health" },
      { label: "Console Log", icon: "terminal", href: "/dashboard/console-log" },
    ],
  },
  {
    label: "BUILD",
    items: [
      { label: "Playground", icon: "chat", href: "/dashboard/playground" },
      { label: "Combos", icon: "layers", href: "/dashboard/combos" },
      {
        label: "Providers",
        icon: "dns",
        href: "/dashboard/providers",
        status: "healthy",
      },
      { label: "Endpoint & Key", icon: "key", href: "/dashboard/endpoint" },
      { label: "Proxy Pools", icon: "router", href: "/dashboard/proxy-pools" },
    ],
  },
  {
    label: "OPTIMIZE",
    items: [
      {
        label: "Token Saver",
        icon: "savings",
        href: "/dashboard/token-saver",
        children: [
          { label: "Statistics", href: "/dashboard/token-saver" },
          { label: "Settings", href: "/dashboard/token-saver/settings" },
        ],
      },
      { label: "Headroom", icon: "memory", href: "/dashboard/headroom" },
      { label: "Test Savers", icon: "compress", href: "/dashboard/compression-studio" },
    ],
  },
  {
    label: "INTEGRATE",
    items: [
      { label: "MCP Gateway", icon: "hub", href: "/dashboard/mcp-gateway" },
      { label: "CLI Tools", icon: "build", href: "/dashboard/cli-tools" },
      { label: "Skills", icon: "extension", href: "/dashboard/skills" },
      {
        label: "Auto-configure",
        icon: "auto_fix_high",
        href: "/dashboard/auto-configure",
      },
      {
        label: "Media Providers",
        icon: "perm_media",
        href: "/dashboard/media-providers/embedding",
        children: [
          { label: "Embedding", href: "/dashboard/media-providers/embedding" },
          { label: "Text to Image", href: "/dashboard/media-providers/image" },
          { label: "Text to Speech", href: "/dashboard/media-providers/tts" },
          { label: "Speech to Text", href: "/dashboard/media-providers/stt" },
          { label: "Web Fetch & Search", href: "/dashboard/media-providers/web" },
        ],
      },
      {
        label: "Media Routes",
        icon: "alt_route",
        href: "/dashboard/media-routes",
      },
    ],
  },
  {
    label: "REFERENCE",
    items: [
      { label: "Docs", icon: "menu_book", href: DOCS_URL, external: true },
      { label: "Translator", icon: "translate", href: "/dashboard/translator" },
    ],
  },
];

/** Returns parent and child destinations in display order. */
export function flattenNav(groups = NAV_GROUPS) {
  return groups.flatMap((group) =>
    group.items.flatMap((item) => [item, ...(item.children ?? [])]),
  );
}

function pathMatches(activePath, href) {
  return activePath === href || activePath.startsWith(`${href}/`);
}

function itemIsActive(activePath, item) {
  return (
    pathMatches(activePath, item.href) ||
    item.children?.some((child) => pathMatches(activePath, child.href))
  );
}

function NavIcon({ name }) {
  return (
    <span
      aria-hidden="true"
      className="material-symbols-outlined shrink-0 text-[18px] leading-none"
    >
      {name}
    </span>
  );
}

/** Dashboard navigation with compact and expandable modes. */
export function Sidebar({
  activePath = "",
  collapsed = false,
  onNavigate,
  onToggleCollapse,
  onClose,
  className = "",
}) {
  const [groupOverrides, setGroupOverrides] = useState({});
  function navigate(event, href) {
    onClose?.();
    if (!onNavigate) return;
    event.preventDefault();
    onNavigate(href);
  }

  const rootClasses = [
    collapsed ? "w-16" : "w-64",
    "flex h-full shrink-0 flex-col overflow-hidden border-r border-dd-border bg-dd-surface transition-[width] duration-200",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <aside
      data-shell-fixture={SHELL_FIXTURE_ID}
      className={rootClasses}
      aria-label="Dashboard navigation"
    >
      <div
        className={
          collapsed
            ? "flex h-14 shrink-0 items-center justify-center gap-0 border-b border-dd-border-subtle px-3"
            : "flex h-14 shrink-0 items-center gap-2.5 border-b border-dd-border-subtle px-3"
        }
      >
        <div className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-dd bg-dd-surface-3">
          {/* Static public asset required by shell branding. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={BRAND_LOGO_SRC}
            alt={collapsed ? APP_CONFIG.name : BRAND_LOGO_ALT}
            className="h-7 w-7 object-contain"
          />
        </div>
        <div
          className={
            collapsed
              ? "w-0 overflow-hidden whitespace-nowrap leading-tight opacity-0 transition-opacity duration-150"
              : "min-w-0 overflow-hidden whitespace-nowrap leading-tight opacity-100 transition-opacity duration-150"
          }
        >
          <div className="truncate text-[15px] font-semibold text-dd-text">{APP_CONFIG.name}</div>
          <div className="text-xs text-dd-muted">v{APP_CONFIG.version}</div>
        </div>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {NAV_GROUPS.map((group) => (
          <section
            key={group.label}
            className={
              collapsed
                ? "border-b border-dd-border-subtle py-2 last:border-b-0"
                : "pb-1"
            }
            aria-label={group.label}
          >
            {!collapsed ? (
              <div className="px-3 pb-1 pt-4 text-[10px] font-semibold tracking-wider text-dd-subtle">
                {group.label}
              </div>
            ) : null}

            {group.items.map((item) => {
              const active = itemIsActive(activePath, item);
              const expandable = Boolean(item.children?.length);
              const expanded = expandable && (groupOverrides[item.href] ?? active);

              return (
                <div key={item.href}>
                  <div className="relative flex items-center">
                    {active && (!expandable || collapsed) ? (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-1 left-0 w-0.5 bg-dd-accent"
                      />
                    ) : null}
                    {expandable && !collapsed ? (
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() =>
                          setGroupOverrides((current) => ({
                            ...current,
                            [item.href]: !expanded,
                          }))
                        }
                        className={
                          active
                            ? "flex min-h-11 min-w-0 flex-1 items-center gap-2.5 border-l-2 border-dd-accent px-[10px] text-[13px] font-medium text-dd-text outline-none hover:bg-dd-surface-2 focus-visible:shadow-dd-focus"
                            : "flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-dd px-3 text-[13px] font-medium text-dd-muted outline-none hover:bg-dd-surface-2 hover:text-dd-text focus-visible:shadow-dd-focus"
                        }
                      >
                        <NavIcon name={item.icon} />
                        <span className="truncate whitespace-nowrap">{item.label}</span>
                        <span aria-hidden="true" className="material-symbols-outlined ml-auto text-[17px] leading-none">
                          {expanded ? "expand_less" : "expand_more"}
                        </span>
                      </button>
                    ) : (
                      <a
                        href={item.href}
                        title={collapsed ? item.label : undefined}
                        aria-current={!expandable && activePath === item.href ? "page" : undefined}
                        onClick={item.external ? onClose : (event) => navigate(event, item.href)}
                        target={item.external ? "_blank" : undefined}
                        rel={item.external ? "noopener noreferrer" : undefined}
                        className={
                          active
                            ? collapsed
                              ? "flex min-h-11 min-w-0 flex-1 items-center justify-center rounded-dd bg-dd-accent-soft px-0 text-[13px] font-medium text-dd-accent outline-none focus-visible:shadow-dd-focus"
                              : "flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-dd bg-dd-accent-soft px-3 text-[13px] font-medium text-dd-accent outline-none focus-visible:shadow-dd-focus"
                            : collapsed
                              ? "flex min-h-11 min-w-0 flex-1 items-center justify-center rounded-dd px-0 text-[13px] font-medium text-dd-muted outline-none hover:bg-dd-surface-2 hover:text-dd-text focus-visible:shadow-dd-focus"
                              : "flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-dd px-3 text-[13px] font-medium text-dd-muted outline-none hover:bg-dd-surface-2 hover:text-dd-text focus-visible:shadow-dd-focus"
                        }
                      >
                        <NavIcon name={item.icon} />
                        <span
                          className={
                            collapsed
                              ? "w-0 overflow-hidden whitespace-nowrap opacity-0 transition-opacity duration-150"
                              : "truncate whitespace-nowrap opacity-100 transition-opacity duration-150"
                          }
                        >
                          {item.label}
                        </span>
                        {!collapsed && item.status === "healthy" ? (
                          <StatusDot tone="success" className="ml-auto" aria-label="Healthy" title="Healthy" />
                        ) : null}
                      </a>
                    )}
                  </div>

                  {!collapsed && expandable && expanded ? (
                    <div className="ml-4 my-1 flex flex-col gap-1 border-l border-dd-border-subtle pl-2">
                      {item.children.map((child) => {
                        const childActive = activePath === child.href;
                        return (
                          <a
                            key={child.href}
                            href={child.href}
                            aria-current={childActive ? "page" : undefined}
                            onClick={(event) => navigate(event, child.href)}
                            className={
                              childActive
                                ? "flex min-h-11 items-center rounded-dd bg-dd-accent-soft px-3 text-xs font-medium text-dd-accent outline-none focus-visible:shadow-dd-focus"
                                : "flex min-h-11 items-center rounded-dd px-3 text-xs font-medium text-dd-muted outline-none hover:bg-dd-surface-2 hover:text-dd-text focus-visible:shadow-dd-focus"
                            }
                          >
                            {child.label}
                          </a>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </section>
        ))}
      </nav>

      {onToggleCollapse ? (
        <div className="shrink-0 px-2 pb-2">
          <button
            type="button"
            title={collapsed ? "Expand sidebar" : undefined}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={onToggleCollapse}
            className={
              collapsed
                ? "flex min-h-11 w-full items-center justify-center rounded-dd px-3 text-[13px] text-dd-muted outline-none hover:bg-dd-surface-2 hover:text-dd-text focus-visible:shadow-dd-focus"
                : "flex min-h-11 w-full items-center gap-2.5 rounded-dd px-3 text-[13px] text-dd-muted outline-none hover:bg-dd-surface-2 hover:text-dd-text focus-visible:shadow-dd-focus"
            }
          >
            <NavIcon name={collapsed ? "chevron_right" : "chevron_left"} />
            <span
              className={
                collapsed
                  ? "w-0 overflow-hidden whitespace-nowrap opacity-0 transition-opacity duration-150"
                  : "overflow-hidden whitespace-nowrap opacity-100 transition-opacity duration-150"
              }
            >
              Collapse
            </span>
          </button>
        </div>
      ) : null}

      <div className="shrink-0 border-t border-dd-border-subtle p-2">
        <a
          href={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/dashboard/profile`}
          title={collapsed ? "Settings" : undefined}
          aria-current={pathMatches(activePath, "/dashboard/profile") ? "page" : undefined}
          onClick={(event) => navigate(event, "/dashboard/profile")}
          className={
            pathMatches(activePath, "/dashboard/profile")
              ? collapsed
                ? "relative flex min-h-11 items-center justify-center rounded-dd bg-dd-accent-soft px-0 text-[13px] font-medium text-dd-accent outline-none focus-visible:shadow-dd-focus"
                : "relative flex min-h-11 items-center gap-2.5 rounded-dd bg-dd-accent-soft px-3 text-[13px] font-medium text-dd-accent outline-none focus-visible:shadow-dd-focus"
              : collapsed
                ? "flex min-h-11 items-center justify-center rounded-dd px-0 text-[13px] font-medium text-dd-muted outline-none hover:bg-dd-surface-2 hover:text-dd-text focus-visible:shadow-dd-focus"
                : "flex min-h-11 items-center gap-2.5 rounded-dd px-3 text-[13px] font-medium text-dd-muted outline-none hover:bg-dd-surface-2 hover:text-dd-text focus-visible:shadow-dd-focus"
          }
        >
          {pathMatches(activePath, "/dashboard/profile") ? (
            <span aria-hidden="true" className="absolute inset-y-1 left-0 w-0.5 bg-dd-accent" />
          ) : null}
          <NavIcon name="settings" />
          <span
            className={
              collapsed
                ? "w-0 overflow-hidden whitespace-nowrap opacity-0 transition-opacity duration-150"
                : "overflow-hidden whitespace-nowrap opacity-100 transition-opacity duration-150"
            }
          >
            Settings
          </span>
        </a>
      </div>
    </aside>
  );
}

export default Sidebar;
