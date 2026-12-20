"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { cn } from "@/shared/utils/cn";
import { APP_CONFIG, UPDATER_CONFIG } from "@/shared/constants/config";
import DashboardSearch from "./DashboardSearch";
import UpdatePanel from "./UpdatePanel";
import api from "@/shared/utils/api";
import useSettingsStore from "@/store/settingsStore";
import Modal from "@/shared/ui/components/Modal.jsx";
import Tooltip from "@/shared/ui/components/Tooltip.jsx";
import {
  BRAND_LOGO_ALT,
  BRAND_LOGO_SRC,
  DASHBOARD_PAGES,
  DASHBOARD_SECTIONS,
  isActivePath,
  NavIcon,
  PROFILE_NAV_ITEM,
  SETTINGS_ANCHOR_PAGES,
  SETTINGS_ANCHORS,
} from "./SidebarNavIcons";
import { SETTINGS_ANCHOR_EVENT, usePinnedPages, useSettingsAnchor } from "./SidebarSettingsAnchor";

function SidebarTooltip({ collapsed, label, children }) {
  // Stretch Tooltip's inline-flex host even inside a collapsed group block.
  return collapsed ? <div className="flex min-w-0 flex-col"><Tooltip content={label} side="right">{children}</Tooltip></div> : children;
}

SidebarTooltip.propTypes = {
  collapsed: PropTypes.bool,
  label: PropTypes.string.isRequired,
  children: PropTypes.element.isRequired,
};

// Shared link chrome for a leaf nav row. Accent marks the active route only;
// every other row stays on muted neutral until hover.
function itemClasses(collapsed, active) {
  return cn(
    collapsed
      ? "flex min-h-[44px] w-full items-center justify-center rounded-dd px-0 py-1 outline-none transition-colors focus-visible:shadow-dd-focus group"
      : "flex min-h-dd-control-sm items-center gap-2.5 px-2.5 py-1 rounded-dd outline-none transition-colors focus-visible:shadow-dd-focus group",
    active ? "bg-dd-accent-soft text-dd-accent" : "text-dd-muted hover:bg-dd-surface-2 hover:text-dd-text"
  );
}

function groupClasses(collapsed, active) {
  return cn(
    itemClasses(collapsed, collapsed && active),
    !collapsed && active && "border-s-2 border-dd-accent ps-[10px] text-dd-text"
  );
}

export default function Sidebar({ onClose, collapsed: collapsedProp, onToggleCollapse }) {
  const pathname = usePathname();
  const groupIdBase = useId();
  const collapsed = collapsedProp ?? false;
  const navRef = useRef(null);
  const [searchGroup, setSearchGroup] = useState(null);
  const [updateInfo, setUpdateInfo] = useState(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const settings = useSettingsStore((state) => state.settings);
  const showUpdateNotifications = settings !== null && settings.showUpdateNotifications !== false;
  const enableTranslator = settings?.enableTranslator === true;
  // Collapsible group overrides, keyed by group entry key. An absent key falls
  // back to "open when the current route is inside the group".
  const [overrides, setOverrides] = useState({});
  const groupOverrides = overrides.pathname === pathname ? overrides.groups : {};
  const settingsActive = pathname === PROFILE_NAV_ITEM.href || isActivePath(pathname, "/dashboard/settings");
  useSettingsAnchor(pathname, SETTINGS_ANCHORS);
  // Pins only ever reference destinations this session can already reach.
  const availablePages = useMemo(
    () => [...DASHBOARD_PAGES, ...SETTINGS_ANCHOR_PAGES].filter((page) => !(page.requiresTranslator && !enableTranslator)),
    [enableTranslator]
  );
  const availableHrefs = useMemo(() => availablePages.map((page) => page.href), [availablePages]);
  // Pins are pruned only after settings arrive: until then a feature-flagged
  // destination is hidden, never deleted.
  const [pinnedHrefs, togglePin] = usePinnedPages(availableHrefs, settings !== null);
  const pinnedPages = useMemo(
    () => pinnedHrefs.map((href) => availablePages.find((page) => page.href === href)).filter(Boolean),
    [availablePages, pinnedHrefs]
  );

  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: "nearest" });
  }, [pathname, collapsed]);

  useEffect(() => {
    // Only the persistent rail installs the shortcut. Let editors and open
    // dialogs keep their own shortcuts.
    if (!onToggleCollapse) return undefined;
    const findPage = (event) => {
      if (event.defaultPrevented || event.repeat || event.altKey || event.shiftKey || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      if (document.querySelector("dialog[open]") || event.target.closest?.("input, textarea, [contenteditable=true]")) return;
      event.preventDefault();
      setSearchGroup("");
    };
    document.addEventListener("keydown", findPage);
    return () => document.removeEventListener("keydown", findPage);
  }, [onToggleCollapse]);

  const INSTALL_CMD = UPDATER_CONFIG.installCmdLatest;

  const isActive = (href, exact = false) => isActivePath(pathname, href, exact);

  const groupActive = (children) =>
    children.some((child) => isActivePath(pathname, child.href, child.exact !== false));
  const isGroupOpen = (key, active) => groupOverrides[key] ?? active;
  const toggleGroup = (key, active) =>
    setOverrides({ pathname, groups: { ...groupOverrides, [key]: !isGroupOpen(key, active) } });

  useEffect(() => {
    useSettingsStore.getState().fetchSettings();
  }, []);

  // Wait for settings and discard responses from checks disabled in the meantime.
  useEffect(() => {
    if (!showUpdateNotifications) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.get("/api/version", { signal: controller.signal })
        .then((data) => { if (!controller.signal.aborted && data?.hasUpdate) setUpdateInfo(data); })
        .catch(() => {});
    }, 2500);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [showUpdateNotifications]);

  const renderItem = (original, indent = false) => {
    // Map route-specific animated icons and the Token Saver dashboard label unconditionally.
    const icons = { "/dashboard/console-log": "console_log", "/dashboard/cli-tools": "cli_tools", "/dashboard/token-saver": "token_saver_stats", "/dashboard/token-saver/settings": "token_saver_settings", "/dashboard/mcp-gateway": "mcp_instances", "/dashboard/mcp-gateway/keys": "mcp_keys" };
    const item = { ...original, icon: icons[original.href] || original.icon, label: original.href === "/dashboard/token-saver" ? "Dashboard" : original.label };
    if (item.requiresTranslator && !enableTranslator) return null;
    if (item.external) {
      return (
        <SidebarTooltip key={item.href} collapsed={collapsed} label={item.label}>
          <a
            href={item.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            aria-label={collapsed ? `${item.label} (opens in a new tab)` : undefined}
            className={itemClasses(collapsed, false)}
          >
            <NavIcon icon={item.icon} isActive={false} size={indent ? "16" : "18"} />
            <span className={indent ? "text-[13px]" : "sidebar-label text-[13px] font-medium"}>{item.label}</span>
            <span aria-hidden="true" className="sidebar-label material-symbols-outlined ms-auto text-[14px]">open_in_new</span>
          </a>
        </SidebarTooltip>
      );
    }
    const active = isActive(item.href, item.exact !== false);
    return (
      <SidebarTooltip key={item.href} collapsed={collapsed} label={item.label}>
        <Link
          href={item.href}
          onClick={() => {
            // A pinned Settings subsection opens its tab, then expands and focuses once that panel exists.
            if (item.anchorId) window.dispatchEvent(new CustomEvent(SETTINGS_ANCHOR_EVENT, { detail: { id: item.anchorId } }));
            onClose?.();
          }}
          aria-label={collapsed ? item.label : undefined}
          aria-current={active ? "page" : undefined}
          className={itemClasses(collapsed, active)}
        >
          <NavIcon icon={item.icon} isActive={active} size={indent ? "16" : "18"} />
          <span className={indent ? "text-[13px]" : "sidebar-label text-[13px] font-medium"}>{item.label}</span>
        </Link>
      </SidebarTooltip>
    );
  };

  const renderGroup = (group) => {
    const groupId = `${groupIdBase}-${group.key}`;
    const active = group.basePath ? isActivePath(pathname, group.basePath) : groupActive(group.children);
    const open = isGroupOpen(group.key, active);
    return (
      <div key={group.key}>
        <SidebarTooltip collapsed={collapsed} label={group.label}>
          {collapsed ? (
            <button
              type="button"
              onClick={() => setSearchGroup(group.label)}
              aria-haspopup="dialog"
              aria-label={group.label}
              className={groupClasses(true, active)}
            >
              <NavIcon icon={group.icon} isActive={active} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => toggleGroup(group.key, active)}
              aria-expanded={open}
              aria-controls={groupId}
              className={cn("w-full", groupClasses(false, active))}
            >
              <NavIcon icon={group.icon} isActive={active} />
              <span className="sidebar-label text-[13px] font-medium flex-1 text-left">{group.label}</span>
              <span aria-hidden="true" className="sidebar-label material-symbols-outlined text-[14px] transition-transform" style={{ transform: open ? "rotate(180deg)" : "rotate(0deg)" }}>expand_more</span>
            </button>
          )}
        </SidebarTooltip>
        {!collapsed && open && (
          <div id={groupId} className="ms-4 my-0.5 flex flex-col gap-0.5 border-s border-dd-border-subtle ps-2">
            {group.children.map((child) => renderItem({ type: "item", ...child }, true))}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <aside className={cn("flex h-full min-h-0 flex-col overflow-hidden border-e border-dd-border-subtle bg-dd-surface transition-[width] duration-200 motion-reduce:transition-none", collapsed ? "w-16" : "w-60", collapsed && "[&_.sidebar-label]:hidden [&_.sidebar-brand-copy]:hidden [&_.sidebar-section]:hidden [&_.sidebar-update]:hidden [&_.sidebar-section-divider]:block")} aria-label="Dashboard navigation">
        <div className={cn("flex shrink-0 flex-col gap-2 py-3", collapsed ? "items-center px-2" : "px-3")}>
          {/* Home navigation dismisses the mobile drawer like every route link. */}
          <Link href="/dashboard" onClick={onClose} aria-label={collapsed ? APP_CONFIG.name : undefined} className={cn("flex min-h-dd-control items-center gap-2.5 rounded-dd outline-none focus-visible:shadow-dd-focus", !collapsed && "px-2")}>
            <div className="flex size-8 items-center justify-center overflow-hidden rounded-dd bg-dd-surface-3">
              <Image
                unoptimized
                src={BRAND_LOGO_SRC}
                alt={BRAND_LOGO_ALT}
                width={32}
                height={32}
                className="object-contain"
              />
            </div>
            <div className="sidebar-brand-copy flex items-baseline gap-2">
              <span className="text-base font-semibold tracking-tight text-dd-text">
                {APP_CONFIG.name}
              </span>
              <span className="text-[11px] text-dd-subtle dd-tnum">v{APP_CONFIG.version}</span>
            </div>
          </Link>
          <SidebarTooltip collapsed={collapsed} label="Find a page">
            <button
              type="button"
              aria-label="Find a page"
              aria-haspopup="dialog"
              onClick={() => setSearchGroup("")}
              className={cn("flex min-h-dd-control-sm items-center gap-2 rounded-dd text-[13px] text-dd-muted outline-none transition-colors hover:text-dd-text focus-visible:shadow-dd-focus",
                collapsed ? "w-11 justify-center hover:bg-dd-surface-2" : "border border-dd-border-subtle bg-dd-bg px-2.5 hover:border-dd-border")}
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[17px]">search</span>
              <span className="sidebar-label">Find a page</span>
              <kbd dir="ltr" className="sidebar-label ms-auto hidden rounded border border-dd-border bg-dd-surface px-1.5 font-sans text-[10px] lg:inline">Ctrl K</kbd>
            </button>
          </SidebarTooltip>
          {showUpdateNotifications && updateInfo && (
            <div className="sidebar-update flex flex-col gap-1.5 rounded p-1 -m-1">
              <span className="text-xs font-semibold text-dd-success">
                ↑ New version available: v{updateInfo.latestVersion}
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsUpdating(true)}
                  className="min-h-11 min-w-11 px-2 py-1 rounded-dd bg-dd-accent hover:bg-dd-accent-hover text-dd-on-accent text-[11px] font-semibold outline-none focus-visible:shadow-dd-focus transition-colors cursor-pointer"
                >
                  Update now
                </button>
                <code className="flex-1 text-[10px] text-dd-muted font-mono truncate" title={INSTALL_CMD}>
                  {INSTALL_CMD}
                </code>
              </div>
            </div>
          )}
        </div>

        {/* Navigation uses the same destinations as the page finder. */}
        <nav ref={navRef} className={cn("flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pb-3 custom-scrollbar", collapsed ? "px-2" : "px-3")}>
          {pinnedPages.length ? (
            <div role="group" aria-label="Pinned pages" className="flex flex-col gap-0.5 pb-2">
              <p className="sidebar-section px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-dd-subtle">
                Pinned
              </p>
              {pinnedPages.map((page) => renderItem({ type: "item", ...page }))}
            </div>
          ) : null}
          {DASHBOARD_SECTIONS.map((section, sectionIndex) => (
            <div key={section.key} role="group" aria-label={section.label} className={cn("flex flex-col gap-0.5", sectionIndex > 0 && "pt-2 mt-1")}>
              {/* Hairline divider visible only when the rail is collapsed and
                  section labels are hidden. */}
              {sectionIndex > 0 && <div aria-hidden="true" className="sidebar-section-divider mx-2 mb-2 hidden border-t border-dd-border-subtle" />}
              <p className="sidebar-section px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-dd-subtle">
                {section.label}
              </p>
              {section.entries.map((entry) => {
                if (entry.children) return renderGroup(entry);
                return renderItem(entry);
              })}
            </div>
          ))}
        </nav>

        {/* Settings (profile) pinned at the bottom of the rail */}
        <div className={cn("flex shrink-0 gap-1 border-t border-dd-border-subtle py-2", collapsed ? "flex-col px-2" : "items-center px-3")}>
          <SidebarTooltip collapsed={collapsed} label={PROFILE_NAV_ITEM.label}>
            <Link
              href={PROFILE_NAV_ITEM.href}
              onClick={onClose}
              aria-label={collapsed ? PROFILE_NAV_ITEM.label : undefined}
              aria-current={settingsActive ? "page" : undefined}
              className={cn("flex-1", itemClasses(collapsed, settingsActive))}
            >
              <NavIcon icon={PROFILE_NAV_ITEM.icon} isActive={settingsActive} />
              <span className="sidebar-label text-[13px] font-medium">{PROFILE_NAV_ITEM.label}</span>
            </Link>
          </SidebarTooltip>
          {onToggleCollapse && (
            <SidebarTooltip collapsed={collapsed} label="Expand sidebar">
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-pressed={collapsed}
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                title={collapsed ? undefined : "Collapse sidebar"}
                className={cn("flex shrink-0 items-center justify-center rounded-dd text-dd-muted outline-none transition-colors hover:bg-dd-surface-2 hover:text-dd-text focus-visible:shadow-dd-focus", collapsed ? "min-h-[44px] w-full" : "size-dd-control-sm")}
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[18px] rtl:rotate-180">{collapsed ? "right_panel_close" : "left_panel_close"}</span>
              </button>
            </SidebarTooltip>
          )}
        </div>
      </aside>

      {searchGroup !== null && (
        <DashboardSearch
          group={searchGroup}
          enableTranslator={enableTranslator}
          pinned={pinnedHrefs}
          onTogglePin={togglePin}
          onClose={() => setSearchGroup(null)}
          onNavigate={() => { setSearchGroup(null); onClose?.(); }}
        />
      )}
      <Modal
        open={isUpdating}
        onClose={() => setIsUpdating(false)}
        title="Update available"
        size="lg"
        className="z-[90]"
        showClose={false}
        closeOnEscape={false}
        closeOnOverlay={false}
      >
        <UpdatePanel
          currentVersion={updateInfo?.currentVersion || APP_CONFIG.version}
          latestVersion={updateInfo?.latestVersion}
          installCmd={INSTALL_CMD}
          isTrayMode={updateInfo?.isTrayMode === true}
          onClose={() => setIsUpdating(false)}
        />
      </Modal>

    </>
  );
}

Sidebar.propTypes = {
  onClose: PropTypes.func,
  collapsed: PropTypes.bool,
  onToggleCollapse: PropTypes.func,
};
