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

export const getPageInfo = (pathname) => {
  if (!pathname) return { title: "", description: "", breadcrumbs: [] };

  // Media provider detail: /dashboard/media-providers/[kind]/[id]
  const mediaDetailMatch = pathname.match(/\/media-providers\/([^/]+)\/([^/]+)$/);
  if (mediaDetailMatch) {
    const kindId = mediaDetailMatch[1];
    const providerId = mediaDetailMatch[2];
    const kindConfig = MEDIA_PROVIDER_KINDS.find((k) => k.id === kindId);
    const provider = AI_PROVIDERS[providerId];
    return {
      title: provider?.name || providerId,
      description: "",
      breadcrumbs: [
        { label: kindConfig?.label || kindId, href: `/dashboard/media-providers/${kindId}` },
        // Only registry providers have marks; custom nodes and combo IDs do not.
        { label: provider?.name || providerId, provider: provider?.id },
      ],
    };
  }

  // Media provider kind: /dashboard/media-providers/[kind]
  const mediaKindMatch = pathname.match(/\/media-providers\/([^/]+)$/);
  if (mediaKindMatch) {
    const kindId = mediaKindMatch[1];
    const kindConfig = MEDIA_PROVIDER_KINDS.find((k) => k.id === kindId);
    return {
      title: kindConfig?.label || kindId,
      description: translate("Manage your") + " " + (kindConfig?.label || kindId) + " " + translate("providers"),
      icon: kindConfig?.icon || "perm_media",
      breadcrumbs: [],
    };
  }

  // Provider detail page: /dashboard/providers/[id]
  const providerMatch = pathname.match(/\/providers\/([^/]+)$/);
  if (providerMatch) {
    const providerId = providerMatch[1];
    const providerInfo =
      OAUTH_PROVIDERS[providerId] || APIKEY_PROVIDERS[providerId] || AI_PROVIDERS[providerId];
    if (providerInfo) {
      return {
        title: providerInfo.name,
        description: "",
        breadcrumbs: [
          { label: "Providers", href: "/dashboard/providers" },
          {
            label: providerInfo.name,
            provider: providerInfo.id,
          },
        ],
      };
    }
  }

  if (pathname.includes("/health"))
    return {
      title: translate("Provider Health"),
      description: translate("Reachability of your configured provider connections"),
      icon: "monitor_heart",
      breadcrumbs: [],
    };
  if (pathname.includes("/playground"))
    return {
      title: translate("Playground"),
      description: translate("Chat with any connected model through DurinDoor"),
      icon: "chat",
      breadcrumbs: [],
    };
  if (pathname.includes("/mcp-gateway"))
    return {
      title: translate("MCP Gateway"),
      description: translate("Aggregate upstream MCP servers behind one endpoint"),
      icon: "hub",
      breadcrumbs: [],
    };
  if (pathname.includes("/auto-configure"))
    return {
      title: translate("Auto-configure"),
      description: translate("Point your tools at DurinDoor in one step"),
      icon: "auto_fix",
      breadcrumbs: [],
    };
  if (pathname.includes("/headroom"))
    return {
      title: translate("Headroom"),
      description: translate("Compression proxy status and settings"),
      icon: "memory",
      breadcrumbs: [],
    };
  if (pathname.includes("/pxpipe"))
    return {
      title: translate("PXPIPE"),
      description: translate("Compression activity and estimated token savings"),
      icon: "route",
      breadcrumbs: [],
    };
  if (pathname.includes("/providers") && !pathname.includes("/media-providers"))
    return {
      title: translate("Providers"),
      description: translate("Manage your AI provider connections"),
      icon: "dns",
      breadcrumbs: [],
    };
  if (pathname.includes("/combos"))
    return {
      title: translate("Combos"),
      description: translate("Model combos with fallback"),
      icon: "layers",
      breadcrumbs: [],
    };
  if (pathname.includes("/usage"))
    return {
      title: translate("Usage & Analytics"),
      description: translate("Monitor your API usage, token consumption, and request logs"),
      icon: "bar_chart",
      breadcrumbs: [],
    };
  const timelineDetailMatch = pathname.match(/\/timeline\/([^/]+)$/);
  if (timelineDetailMatch) {
    return {
      title: timelineDetailMatch[1],
      description: "",
      icon: "timeline",
      breadcrumbs: [
        { label: "Timeline", href: "/dashboard/timeline" },
        { label: timelineDetailMatch[1] },
      ],
    };
  }
  if (pathname.includes("/timeline"))
    return {
      title: translate("Timeline"),
      description: translate("Live redacted proxy hops and client frames"),
      icon: "timeline",
      breadcrumbs: [],
    };
  if (pathname.includes("/auth-files"))
    return {
      title: translate("Auth Files"),
      description: translate("Map provider credentials stored in the local database"),
      icon: "vpn_key",
      breadcrumbs: [],
    };
  if (pathname.includes("/quota"))
    return {
      title: translate("Quota Tracker"),
      description: translate("Track and manage your API quota limits"),
      icon: "data_usage",
      breadcrumbs: [],
    };
  if (pathname.includes("/mitm"))
    return {
      title: translate("MITM Proxy"),
      description: translate("Intercept CLI tool traffic and route through DurinDoor"),
      icon: "security",
      breadcrumbs: [],
    };
  if (pathname === "/dashboard/compression-studio" || pathname.includes("/compression-studio"))
    return {
      title: "Test Savers",
      description: "Preview token compression across engines",
      icon: "compress",
      breadcrumbs: [],
    };
  if (pathname.includes("/token-saver"))
    return {
      title: "Token Saver",
      description: "Compress prompts and outputs to save tokens",
      icon: "savings",
      breadcrumbs: [],
    };
  if (pathname.includes("/cli-tools"))
    return {
      title: translate("CLI Tools"),
      description: translate("Configure CLI tools"),
      icon: "terminal",
      breadcrumbs: [],
    };
  if (pathname.includes("/proxy-pools"))
    return {
      title: translate("Proxy Pools"),
      description: translate("Manage your proxy pool configurations"),
      icon: "lan",
      breadcrumbs: [],
    };
  if (pathname.includes("/skills"))
    return {
      title: translate("Agent Skills"),
      description: translate("Copy a link and paste to your AI to use DurinDoor — no install needed"),
      icon: "extension",
      breadcrumbs: [],
    };
  if (pathname.includes("/endpoint"))
    return {
      title: translate("Endpoint"),
      description: translate("API endpoint configuration"),
      icon: "api",
      breadcrumbs: [],
    };
  if (pathname.includes("/profile"))
    return {
      title: translate("Settings"),
      description: translate("Manage your preferences"),
      icon: "settings",
      breadcrumbs: [],
    };
  if (pathname.includes("/translator"))
    return {
      title: translate("Translator"),
      description: translate("Debug translation flow between formats"),
      icon: "translate",
      breadcrumbs: [],
    };
  if (pathname.includes("/console-log"))
    return {
      title: translate("Console Log"),
      description: translate("Live server console output"),
      icon: "monitor",
      breadcrumbs: [],
    };
  if (pathname === "/dashboard")
    return {
      title: translate("Endpoint"),
      description: translate("API endpoint configuration"),
      icon: "api",
      breadcrumbs: [],
    };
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
    <header data-dashboard-toolbar className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 lg:px-8 pt-3 pb-2 border-b border-dd-border-subtle bg-dd-surface backdrop-blur-xl lg:bg-transparent lg:backdrop-blur-none z-20">
      {/* Mobile menu button */}
      <div className="flex items-center gap-3 lg:hidden shrink-0">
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
          <nav aria-label="Breadcrumb" className="flex min-w-0 flex-wrap items-center gap-2">
            {breadcrumbs.map((crumb, index) => (
              <div
                key={`${crumb.label}-${crumb.href || "current"}`}
                className="flex min-w-0 max-w-full items-center gap-2"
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
                    <p className="text-base lg:text-2xl font-semibold text-dd-text tracking-tight truncate">
                      {translate(crumb.label)}
                    </p>
                  </div>
                )}
              </div>
            ))}
          </nav>
        ) : title ? (
          <div>
            <div className="flex items-center gap-2">
              {icon && (
                <span className="material-symbols-outlined text-dd-accent text-xl lg:text-2xl">
                  {icon}
                </span>
              )}
              <p className="text-base lg:text-2xl font-semibold tracking-tight truncate">
                {translate(title)}
              </p>
            </div>
            {description && (
              <p className="hidden lg:block text-sm text-dd-muted truncate">
                {translate(description)}
              </p>
            )}
          </div>
        ) : null}
      </div>

        <HeaderSearch />
      {/* Right actions */}
      <div className="flex items-center gap-1 shrink-0">
        {displayName && loginMethod === "OIDC" && (
          <div className="hidden sm:flex items-center max-w-[220px] px-3 py-1.5 rounded-dd-lg border border-dd-border bg-dd-surface text-xs text-dd-muted truncate">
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
    <div className="relative order-last w-full lg:order-none lg:w-[220px]">
      <span aria-hidden="true" className="material-symbols-outlined pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 text-[16px] text-dd-muted">
        search
      </span>
      <label className="sr-only" htmlFor="header-search-input">Search</label>
      <input
        id="header-search-input"
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={placeholder}
        className="min-h-11 w-full rounded-dd border border-dd-border bg-dd-surface ps-7 pe-7 text-sm text-dd-text outline-none transition-colors placeholder:text-dd-subtle focus:border-dd-accent focus-visible:shadow-dd-focus"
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
