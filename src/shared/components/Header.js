"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import PropTypes from "prop-types";
import { ProviderLogo } from "@/shared/ui/components/ProviderLogo.jsx";
import HeaderMenu from "@/shared/components/HeaderMenu";
import HeaderLanguage from "@/shared/components/HeaderLanguage";
import ThemeToggle from "@/shared/components/ThemeToggle";
import { useHeaderSearchStore } from "@/store/headerSearchStore";
import { OAUTH_PROVIDERS, APIKEY_PROVIDERS } from "@/shared/constants/config";
import { MEDIA_PROVIDER_KINDS, AI_PROVIDERS } from "@/shared/constants/providers";
import { translate } from "@/i18n/runtime";
import api from "@/shared/utils/api";
import { COMBINED_WEB_ITEM, DASHBOARD_PAGES } from "./SidebarNavIcons";

// Keep the visible route name in one place. These labels disambiguate
// destinations whose shorter sidebar names only make sense in a group.
const PAGE_TITLES = {
  "/dashboard/usage": "Usage & Analytics",
  "/dashboard/health": "Provider Health",
  "/dashboard/checkin": "Provider check-in",
  "/dashboard/mcp-gateway": "MCP Gateway",
  "/dashboard/mcp-gateway/keys": "Gateway keys",
  "/dashboard/token-saver": "Token Saver",
  "/dashboard/token-saver/settings": "Token Saver settings",
  "/dashboard/skills": "Agent Skills",
  "/dashboard/settings/database": "Database settings",
  "/dashboard/settings/entra": "Entra ID inference",
};

const PAGE_DESCRIPTIONS = {
  "/dashboard/usage": "Monitor your API usage, token consumption, and request logs",
  "/dashboard/providers": "Manage your AI provider connections",
  "/dashboard/playground": "Chat with any connected model through DurinDoor",
  "/dashboard/endpoint": "API endpoint configuration",
  "/dashboard/combos": "Model combos with fallback",
  "/dashboard/translator": "Debug translation flow between formats",
  "/dashboard/profile": "Manage your preferences",
};

const PARENTS = {
  "/dashboard/mcp-gateway/keys": "/dashboard/mcp-gateway",
  "/dashboard/token-saver/settings": "/dashboard/token-saver",
  "/dashboard/settings/database": "/dashboard/profile",
  "/dashboard/settings/entra": "/dashboard/profile",
};

export const getPageInfo = (pathname) => {
  if (!pathname) return { title: "", description: "", breadcrumbs: [] };

  const route = pathname === "/dashboard" ? "/dashboard/usage" : pathname.replace(/\/$/, "");
  const page = DASHBOARD_PAGES.find((item) => item.href === route);
  if (page) {
    const title = translate(PAGE_TITLES[route] || page.label);
    const parent = DASHBOARD_PAGES.find((item) => item.href === PARENTS[route]);
    return {
      title,
      description: translate(PAGE_DESCRIPTIONS[route] || ""),
      icon: page.icon,
      breadcrumbs: parent ? [{ label: translate(PAGE_TITLES[parent.href] || parent.label), href: parent.href }, { label: title }] : [],
    };
  }

  // Combos link back to their own kind in the page. There is no /combo index.
  if (route.startsWith("/dashboard/media-providers/combo/")) {
    return { title: translate("Media combo"), description: "", icon: "layers", breadcrumbs: [] };
  }
  const mediaMatch = route.match(/^\/dashboard\/media-providers\/([^/]+)(?:\/([^/]+))?$/);
  if (mediaMatch) {
    const [, kindId, providerId] = mediaMatch;
    const kind = MEDIA_PROVIDER_KINDS.find((entry) => entry.id === kindId);
    const label = kind?.label || kindId;
    if (!providerId) return { title: label, description: "", icon: kind?.icon || "perm_media", breadcrumbs: [] };
    const provider = AI_PROVIDERS[providerId];
    const web = kindId === "webSearch" || kindId === "webFetch";
    return {
      title: provider?.name || providerId,
      description: "",
      breadcrumbs: [
        { label, href: web ? COMBINED_WEB_ITEM.href : `/dashboard/media-providers/${kindId}` },
        { label: provider?.name || providerId, provider: provider?.id },
      ],
    };
  }

  const providerMatch = route.match(/^\/dashboard\/providers\/([^/]+)$/);
  if (providerMatch) {
    const providerId = providerMatch[1];
    const provider = OAUTH_PROVIDERS[providerId] || APIKEY_PROVIDERS[providerId] || AI_PROVIDERS[providerId];
    const title = provider?.name || translate("Custom provider");
    return {
      title,
      description: "",
      breadcrumbs: [{ label: translate("Providers"), href: "/dashboard/providers" }, { label: title, provider: provider?.id }],
    };
  }

  const trace = route.match(/^\/dashboard\/timeline\/([^/]+)$/);
  if (trace) return {
    title: trace[1],
    description: "",
    breadcrumbs: [{ label: translate("Timeline"), href: "/dashboard/timeline" }, { label: trace[1] }],
  };
  if (route.startsWith("/dashboard/cli-tools/")) {
    return { title: translate("CLI Tools"), description: "", icon: "terminal", breadcrumbs: [] };
  }
  if (route === "/dashboard/auth-files") {
    return { title: translate("Auth Files"), description: "", icon: "vpn_key", breadcrumbs: [] };
  }
  return { title: "", description: "", breadcrumbs: [] };
};

export default function Header({ onMenuClick, showMenuButton = true }) {
  const pathname = usePathname();
  const [displayName, setDisplayName] = useState("");
  const [loginMethod, setLoginMethod] = useState("");

  // Memoize page info to prevent unnecessary recalculations
  const pageInfo = useMemo(() => getPageInfo(pathname), [pathname]);
  const { title, description, icon, breadcrumbs } = pageInfo;

  useEffect(() => {
    let cancelled = false;

    /**
     * Best-effort identity badge read. A non-OK body is never read, and an OK
     * response must be real JSON (204/205 included); every failure leaves the
     * badge hidden. `cancelled` drops a response that arrives after cleanup.
     */
    async function loadAuthStatus() {
      try {
        const data = await api.get("/api/auth/status", {
          cache: "no-store",
          defaultHeaders: false,
          skipErrorBody: true,
          strictSuccessJson: true,
          parseEmptyJson: true,
        });
        if (!cancelled) {
          setDisplayName(data?.displayName || data?.oidcName || data?.oidcEmail || "");
          setLoginMethod(data?.loginMethod || "");
        }
      } catch {
        if (!cancelled) {
          setDisplayName("");
          setLoginMethod("");
        }
      }
    }

    loadAuthStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Logout is status-only. The shared client settles on the response headers
   * (skipSuccessBody), so a stalled body never delays the redirect, and the
   * POST stays bodyless and header-free (defaultHeaders: false).
   *
   * A non-OK status is identified by the client (skipErrorBody) and stays
   * silent: no redirect and no new console output. A transport failure keeps
   * the fixed label.
   */
  const handleLogout = async () => {
    try {
      try {
        await api.post("/api/auth/logout", undefined, {
          defaultHeaders: false,
          skipSuccessBody: true,
          skipErrorBody: true,
        });
      } catch (err) {
        // The client sets a numeric status only on HTTP failures; a transport failure carries none.
        if (!Number.isInteger(err?.status)) throw err;
        return;
      }
      window.location.assign((process.env.NEXT_PUBLIC_BASE_PATH || "") + "/login");
    } catch (err) {
      console.error("Failed to logout:", err);
    }
  };

  return (
    <header data-dashboard-toolbar className="relative z-20 flex min-h-14 shrink-0 flex-wrap items-center gap-1 border-b border-dd-border-subtle bg-dd-surface px-2 py-1.5 sm:gap-3 sm:px-5 xl:px-6">
      {/* Mobile menu button */}
      <div className="flex shrink-0 items-center lg:hidden">
        {showMenuButton && (
          <button
            type="button"
            onClick={onMenuClick}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-dd text-dd-text outline-none transition-colors hover:bg-dd-surface-2 hover:text-dd-accent focus-visible:shadow-dd-focus"
            aria-label="Open navigation"
          >
            <span aria-hidden="true" className="material-symbols-outlined">menu</span>
          </button>
        )}
      </div>

      {/* Breadcrumbs get their own mobile row; actions retain their hit areas. */}
      <div data-dashboard-identity className={`flex min-w-0 flex-1 flex-col ${breadcrumbs.length > 0 ? "order-last basis-full lg:order-none lg:basis-auto" : ""}`}>
        {breadcrumbs.length > 0 ? (
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[13px]">
            {breadcrumbs.map((crumb, index) => (
              <div
                key={`${crumb.label}-${crumb.href || "current"}`}
                className="flex min-w-0 max-w-full items-center gap-2 first:max-w-[46%]"
              >
                {index > 0 && (
                  <span aria-hidden="true" className="material-symbols-outlined shrink-0 text-dd-muted text-base">
                    chevron_right
                  </span>
                )}
                {crumb.href ? (
                  <Link
                    href={crumb.href}
                    className="min-w-0 truncate text-dd-muted hover:text-dd-accent transition-colors"
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <div className="flex min-w-0 items-center gap-2">
                    {crumb.provider && (
                      <ProviderLogo
                        provider={crumb.provider}
                        fallbackText={crumb.label}
                        size={28}
                        className="max-w-[28px] max-h-[28px]"
                      />
                    )}
                    <h1 className="truncate text-base font-semibold tracking-tight text-dd-text lg:text-lg">
                      {translate(crumb.label)}
                    </h1>
                  </div>
                )}
              </div>
            ))}
          </nav>
        ) : title ? (
          <div className="flex min-w-0 items-center gap-2.5" title={description || undefined}>
            {icon && (
              <span aria-hidden="true" className="material-symbols-outlined hidden text-[20px] text-dd-accent sm:block">
                {icon}
              </span>
            )}
            <h1 className="min-w-0 text-base font-semibold leading-tight tracking-tight text-dd-text [overflow-wrap:anywhere] sm:text-lg">
              {title}
            </h1>
          </div>
        ) : null}
      </div>

      <HeaderSearch />
      {/* Right actions */}
      <div className="ms-auto flex shrink-0 items-center gap-0.5">
        {displayName && loginMethod === "OIDC" && (
          <div className="hidden sm:flex items-center max-w-[170px] xl:max-w-[220px] px-2 py-1.5 rounded-dd bg-dd-surface-2 text-xs text-dd-muted truncate">
            <span className="material-symbols-outlined text-[14px] mr-1.5 text-dd-accent">person</span>
            <span className="truncate">{displayName}</span>
            <span className="ml-2 shrink-0 rounded-dd-lg bg-dd-accent-soft px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-dd-accent">
              OIDC
            </span>
          </div>
        )}
        <ThemeToggle />
        <HeaderLanguage />
        <HeaderMenu onLogout={handleLogout} />
      </div>
    </header>
  );
}

function HeaderSearch() {
  const visible = useHeaderSearchStore((s) => s.visible);
  const query = useHeaderSearchStore((s) => s.query);
  const placeholder = useHeaderSearchStore((s) => s.placeholder);
  const setQuery = useHeaderSearchStore((s) => s.setQuery);

  if (!visible) return null;

  return (
    <div className="relative order-last w-full lg:order-none lg:w-[215px] xl:w-[280px]">
      <span aria-hidden="true" className="material-symbols-outlined pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 text-[16px] text-dd-muted">
        search
      </span>
      <label className="sr-only" htmlFor="header-search-input">Search</label>
      <input
        id="header-search-input"
        type="text"
        onKeyDown={(event) => { if (event.key === "Escape") setQuery(""); }}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={placeholder}
        className="min-h-dd-control w-full rounded-dd border border-dd-border bg-dd-bg ps-8 pe-8 text-[13px] text-dd-text outline-none transition-colors placeholder:text-dd-subtle focus:border-dd-accent focus-visible:shadow-dd-focus"
      />
      {query && (
        <button
          type="button"
          onClick={() => setQuery("")}
          className="absolute end-1 top-1/2 -translate-y-1/2 rounded p-0.5 text-dd-muted outline-none hover:text-dd-text focus-visible:shadow-dd-focus"
          aria-label="Clear search"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[16px]">close</span>
        </button>
      )}
    </div>
  );
}

Header.propTypes = {
  onMenuClick: PropTypes.func,
  showMenuButton: PropTypes.bool,
};
