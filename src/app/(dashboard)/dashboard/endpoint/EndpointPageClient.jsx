"use client";

import { useState, useEffect, useRef } from "react";
import useSettingsStore from "@/store/settingsStore";
import { get, post } from "@/shared/utils/api";
import { requestJSON } from "../providers/workflowRequests.js";
import PropTypes from "prop-types";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import { usePasswordPrompt } from "@/shared/hooks/usePasswordPrompt";
import ReauthDialog from "@/shared/components/ReauthDialog.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import {
  TUNNEL_PING_INTERVAL_MS,
  TUNNEL_PING_MAX_MS,
  STATUS_POLL_FAST_MS,
  STATUS_POLL_SLOW_MS,
  CLIENT_PING_FAST_MS,
  CLIENT_PING_SLOW_MS,
  getCompositeEndpointEnabled,
  getLocalEndpointUrl,
} from "./endpointConstants";
import { clientPingUrl, clientPingAny, recordProbeResult } from "./endpointPing";
import EndpointRow, { EndpointValue } from "./components/EndpointRow";
import Tooltip from "./components/Tooltip";
import SecurityWarning from "./components/SecurityWarning";
import StatusAlert from "./components/StatusAlert";
import MonitoringStrip from "./components/MonitoringStrip";
import DocsLink from "@/shared/components/DocsLink";
import { isBrowser, isBoolean } from "@/shared/utils/typeChecks.js";
import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";

const V5_ALERT_CLASS = "flex flex-wrap items-center justify-between gap-3 rounded-dd border border-dd-danger bg-dd-danger/10 px-3 py-2 text-[13px] text-dd-danger";

// Same wire request and parse rules as a bare `fetch` + `res.json()`: no headers,
// no request body, and the response must parse on every status, 204/205 included.
const TUNNEL_WRITE_OPTIONS = { defaultHeaders: false, strictJson: true, parseEmptyJson: true };
// Bare one-argument GET. A non-OK body is never read; a 2xx body must parse.
const TAILSCALE_CHECK_OPTIONS = { defaultHeaders: false, skipErrorBody: true, strictSuccessJson: true, parseEmptyJson: true };

/**
 * Bodyless tunnel write. A rejected write returns its parsed body (possibly null)
 * so each caller keeps its own status branches and labels. Network, abort and
 * parse failures carry no `body` and keep throwing.
 */
async function postTunnelAction(url) {
  try {
    return { ok: true, data: await post(url, undefined, TUNNEL_WRITE_OPTIONS) };
  } catch (error) {
    if (!Object.hasOwn(error, "body")) throw error;
    return { ok: false, data: error.body };
  }
}

function CardSkeleton() {
  return (
    <div className="flex flex-col gap-3 rounded-dd-lg border border-dd-border bg-dd-surface p-5" aria-hidden="true">
      <div className="flex items-center gap-2">
        <span className="block size-8 rounded-dd bg-dd-surface-2" />
        <span className="block h-4 w-40 rounded-dd bg-dd-surface-2" />
      </div>
      <div className="flex flex-col gap-2">
        <span className="block h-9 rounded-dd bg-dd-surface-2" />
        <span className="block h-9 rounded-dd bg-dd-surface-2" />
      </div>
    </div>
  );
}

const TUNNEL_LABEL_TONE = "accent";
const TUNNEL_LABEL_IDLE = "neutral";
const TS_LABEL_TONE = "accent";
const TS_LABEL_IDLE = "neutral";

function RowLabel({ children, tone }) {
  return (
    <Badge tone={tone} size="sm" className="w-fit shrink-0 sm:min-w-[88px] sm:justify-center">
      {children}
    </Badge>
  );
}

function StatePill({ tone, icon, spin = false, children }) {
  return (
    <div
      className={`flex flex-1 items-center gap-2 rounded-dd border px-3 py-1.5 text-[13px] ${
        tone === "warning"
          ? "border-dd-warning bg-dd-warning/10 text-dd-warning"
          : tone === "danger"
          ? "border-dd-danger bg-dd-danger/10 text-dd-danger"
          : tone === "accent"
          ? "border-dd-accent bg-dd-accent-soft text-dd-accent"
          : "border-dd-border bg-dd-surface-2 text-dd-muted"
      }`}
    >
      <span
        aria-hidden="true"
        className={`material-symbols-outlined text-[16px] leading-none${spin ? " animate-spin" : ""}`}
      >
        {icon}
      </span>
      <span className="truncate">{children}</span>
    </div>
  );
}


export default function EndpointPageClient({ localPort = 20128 }) {
  const uiV5 = useUiV5();
  const [loadError, setLoadError] = useState("");
  const [settingsKnown, setSettingsKnown] = useState(false);
  const [securityError, setSecurityError] = useState(null);
  const [securitySaving, setSecuritySaving] = useState(false);
  const securityPending = useRef(false);
  const [loading, setLoading] = useState(true);
  const [tunnelExternal, setTunnelExternal] = useState(null);
  const [tsExternal, setTsExternal] = useState(null);
  const [requireApiKey, setRequireApiKey] = useState(false);
  const [requireLogin, setRequireLogin] = useState(true);
  const [hasPassword, setHasPassword] = useState(true);
  const [tunnelDashboardAccess, setTunnelDashboardAccess] = useState(false);
  // Cloudflare Tunnel state
  const [tunnelChecking, setTunnelChecking] = useState(true);
  const [tunnelEnabled, setTunnelEnabled] = useState(false);
  const [tunnelReachable, setTunnelReachable] = useState(false);
  const [tunnelUrl, setTunnelUrl] = useState("");
  const [tunnelPublicUrl, setTunnelPublicUrl] = useState("");
  const [tunnelAllUrls, setTunnelAllUrls] = useState([]);
  const [tunnelLoading, setTunnelLoading] = useState(false);
  const [tunnelProgress, setTunnelProgress] = useState("");
  const [tunnelStatus, setTunnelStatus] = useState(null);
  const [showEnableTunnelModal, setShowEnableTunnelModal] = useState(false);
  const [showDisableTunnelModal, setShowDisableTunnelModal] = useState(false);

  // Tailscale state
  const [tsEnabled, setTsEnabled] = useState(false);
  const [tsReachable, setTsReachable] = useState(false);
  const [tsUrl, setTsUrl] = useState("");
  const [tsLoading, setTsLoading] = useState(false);
  const [tsProgress, setTsProgress] = useState("");
  const [tsStatus, setTsStatus] = useState(null);
  const [tsAuthUrl, setTsAuthUrl] = useState("");
  const [tsAuthLabel, setTsAuthLabel] = useState("");
  const [tsInstalled, setTsInstalled] = useState(null);
  const [tsInstalling, setTsInstalling] = useState(false);
  const [tsInstallLog, setTsInstallLog] = useState([]);
  const [tsSudoPassword, setTsSudoPassword] = useState("");
  const [tsConnecting, setTsConnecting] = useState(false);
  const [showTsModal, setShowTsModal] = useState(false);
  const [showDisableTsModal, setShowDisableTsModal] = useState(false);
  const tsLogRef = useRef(null);

  const tunnelMissRef = useRef(0);
  const tsMissRef = useRef(0);
  const tunnelEverReachableRef = useRef(false);
  const tsEverReachableRef = useRef(false);
  const [tunnelEverReachable, setTunnelEverReachable] = useState(false);
  const [tsEverReachable, setTsEverReachable] = useState(false);
  // Probe generations (#2627). A browser probe can still be in flight when its
  // endpoint is disabled, re-enabled, or moved to another URL. Each probe
  // records the generation it started under and is dropped on completion if
  // the generation moved, so a stale result cannot undo a reset or count
  // toward another target's streak. Effect reruns that keep the same target
  // (for example the other provider's reachability flipping) do not bump the
  // generation, so in-flight probes for an unchanged target still count.
  const tunnelProbeGenRef = useRef(0);
  const tsProbeGenRef = useRef(0);
  const tunnelProbeTargetRef = useRef("");
  const tsProbeTargetRef = useRef("");

  const [isRemoteHost, setIsRemoteHost] = useState(false);
  const { copied, copy } = useCopyToClipboard();

  const isLoginUnsafe = !settingsKnown || Boolean(loadError) || !requireLogin || !hasPassword;
  const unsafeReason = !requireLogin
    ? "Enable \"Require login\" and set a custom password before activating the tunnel."
    : "Change the default dashboard password before activating the tunnel.";

  useEffect(() => {
    if (tsLogRef.current) tsLogRef.current.scrollTop = tsLogRef.current.scrollHeight;
  }, [tsInstallLog]);

  useEffect(() => {
    loadSettings().finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (isBrowser()) setIsRemoteHost(!["localhost", "127.0.0.1", "::1"].includes(window.location.hostname));
  }, []);


  useEffect(() => {
    const anyEnabled = tunnelEnabled || tsEnabled;
    if (!anyEnabled) return;
    const tunnelHealthy = !tunnelEnabled || tunnelReachable;
    const tsHealthy = !tsEnabled || tsReachable;
    const allHealthy = tunnelHealthy && tsHealthy;
    const onVisible = () => { if (!document.hidden) syncTunnelStatus(); };
    document.addEventListener("visibilitychange", onVisible);
    const pollMs = allHealthy ? STATUS_POLL_SLOW_MS : STATUS_POLL_FAST_MS;
    const timer = setInterval(() => { if (!document.hidden) syncTunnelStatus(); }, pollMs);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [tunnelEnabled, tsEnabled, tunnelReachable, tsReachable]);

  useEffect(() => {
    // A new probe target (enabled state or URLs) retires probes for the old one.
    const tunnelTarget = tunnelEnabled ? `${tunnelPublicUrl}\n${tunnelUrl}` : "";
    if (tunnelTarget !== tunnelProbeTargetRef.current) {
      tunnelProbeTargetRef.current = tunnelTarget;
      tunnelProbeGenRef.current += 1;
    }
    const tsTarget = tsEnabled ? tsUrl : "";
    if (tsTarget !== tsProbeTargetRef.current) {
      tsProbeTargetRef.current = tsTarget;
      tsProbeGenRef.current += 1;
    }
    const probeBoth = async () => {
      if (document.hidden) return;
      // Snapshot both generations with their targets before either request can yield.
      // Tailscale may be retired while the Cloudflare probe is still in flight.
      const tunnelProbe = { gen: tunnelProbeGenRef.current, enabled: tunnelEnabled, url: tunnelUrl, publicUrl: tunnelPublicUrl };
      const tsProbe = { gen: tsProbeGenRef.current, enabled: tsEnabled, url: tsUrl };
      if (tunnelProbe.enabled && (tunnelProbe.url || tunnelProbe.publicUrl)) {
        const ok = await clientPingAny(tunnelProbe.publicUrl, tunnelProbe.url);
        if (tunnelProbe.gen === tunnelProbeGenRef.current) {
          recordProbeResult(ok, tunnelMissRef, setTunnelReachable, tunnelEverReachableRef, setTunnelEverReachable);
        }
      }
      if (tsProbe.gen !== tsProbeGenRef.current) return;
      if (tsProbe.enabled && tsProbe.url) {
        const ok = await clientPingUrl(tsProbe.url);
        if (tsProbe.gen === tsProbeGenRef.current) {
          recordProbeResult(ok, tsMissRef, setTsReachable, tsEverReachableRef, setTsEverReachable);
        }
      }
    };
    const anyEnabled = (tunnelEnabled && (tunnelUrl || tunnelPublicUrl)) || (tsEnabled && tsUrl);
    if (!anyEnabled) return;
    probeBoth();
    const tunnelHealthy = !tunnelEnabled || tunnelReachable;
    const tsHealthy = !tsEnabled || tsReachable;
    const pingMs = tunnelHealthy && tsHealthy ? CLIENT_PING_SLOW_MS : CLIENT_PING_FAST_MS;
    const id = setInterval(probeBoth, pingMs);
    return () => clearInterval(id);
  }, [tunnelEnabled, tunnelUrl, tunnelPublicUrl, tsEnabled, tsUrl, tunnelReachable, tsReachable]);

  const syncTunnelStatus = async () => {
    try {
      // Background status reads fail open: unusable status leaves last confirmed state intact.
      const data = await get("/api/tunnel/status", { cache: "no-store", skipErrorBody: true });
      const tEnabled = getCompositeEndpointEnabled(data.tunnel);
      const tUrl = data.tunnel?.tunnelUrl || "";
      setTunnelUrl(tUrl);
      setTunnelPublicUrl(data.tunnel?.publicUrl || "");
      setTunnelAllUrls(Array.isArray(data.tunnel?.allUrls) ? data.tunnel?.allUrls : []);
      // A disabled endpoint has no probe; drop its last result so a re-enable
      // starts unreachable until a completed probe passes (#2620). Bumping the
      // generation retires a probe still in flight, so it cannot restore the
      // dropped result when it completes (#2627). Every reset below does the same.
      if (!tEnabled) { tunnelProbeGenRef.current += 1; tunnelMissRef.current = 0; setTunnelReachable(false); }
      setTunnelEnabled(tEnabled);
      setTunnelExternal(data.tunnel?.externalTunnel || null);

      const tsEn = getCompositeEndpointEnabled(data.tailscale);
      const tsUrlVal = data.tailscale?.tunnelUrl || "";
      setTsUrl(tsUrlVal);
      if (!tsEn) { tsProbeGenRef.current += 1; tsMissRef.current = 0; setTsReachable(false); }
      setTsEnabled(tsEn);
      setTsExternal(data.tailscale?.systemTailscale || null);
    } catch { /* ignore poll errors */ }
  };

  const loadSettings = async () => {
    setTunnelChecking(true);
    try {
      const [settings, status] = await Promise.all([
        useSettingsStore.getState().fetchSettings({ force: true }),
        requestJSON("/api/tunnel/status", { cache: "no-store" }),
      ]);
      if (!settings || !isBoolean(settings.requireApiKey) || !isBoolean(settings.requireLogin) || !status?.tunnel || !status?.tailscale) throw new Error("Endpoint configuration is incomplete. Retry.");
      {
        const data = settings;
        setRequireApiKey(data.requireApiKey || false);
        setRequireLogin(data.requireLogin !== false);
        setHasPassword(data.hasPassword || false);
        setTunnelDashboardAccess(data.tunnelDashboardAccess || false);
      }
      {
        const data = status;
        const tEnabled = getCompositeEndpointEnabled(data.tunnel);
        const tUrl = data.tunnel?.tunnelUrl || "";
        setTunnelUrl(tUrl);
        setTunnelPublicUrl(data.tunnel?.publicUrl || "");
        setTunnelAllUrls(Array.isArray(data.tunnel?.allUrls) ? data.tunnel?.allUrls : []);
        if (!tEnabled) { tunnelProbeGenRef.current += 1; tunnelMissRef.current = 0; setTunnelReachable(false); }
        setTunnelEnabled(tEnabled);
        setTunnelExternal(data.tunnel?.externalTunnel || null);

        const tsEn = getCompositeEndpointEnabled(data.tailscale);
        const tsUrlVal = data.tailscale?.tunnelUrl || "";
        setTsUrl(tsUrlVal);
        if (!tsEn) { tsProbeGenRef.current += 1; tsMissRef.current = 0; setTsReachable(false); }
        setTsEnabled(tsEn);
        setTsExternal(data.tailscale?.systemTailscale || null);
      }
      setSettingsKnown(true); setLoadError("");
    } catch (error) {
      setLoadError(error.message || "Endpoint configuration could not be loaded");
    } finally {
      setTunnelChecking(false);
    }
  };

  const { confirmPassword, prompt: reauth } = usePasswordPrompt();

  // Settings remain confirmed until the server accepts the write. Retry preserves intent.
  const saveSecuritySetting = async (field, value, apply) => {
    if (!settingsKnown || loadError || securityPending.current) return;
    securityPending.current = true; setSecuritySaving(true); setSecurityError(null);
    try {
      const saved = await useSettingsStore.getState().patchSettings({ [field]: value }, { confirmPassword });
      if (!saved) throw new Error(useSettingsStore.getState().error);
      apply(value);
    } catch (error) { setSecurityError({ message: error.message || "Security setting could not be saved.", retry: () => saveSecuritySetting(field, value, apply) }); }
    finally { securityPending.current = false; setSecuritySaving(false); }
  };
  const handleTunnelDashboardAccess = (value) => saveSecuritySetting("tunnelDashboardAccess", value, setTunnelDashboardAccess);
  const handleRequireApiKey = (value) => saveSecuritySetting("requireApiKey", value, setRequireApiKey);

  const pingTunnelHealth = async (...urls) => {
    setTunnelLoading(true);
    setTunnelProgress("Waiting for tunnel ready...");
    const targets = urls.filter(Boolean).map((u) => `${u}/api/health`);
    const start = Date.now();
    while (Date.now() - start < TUNNEL_PING_MAX_MS) {
      await new Promise((r) => setTimeout(r, TUNNEL_PING_INTERVAL_MS));
      // Raw fetch: cross-origin probe of the tunnel URL that reads only the status.
      const ok = await Promise.any(targets.map(async (h) => {
        const p = await fetch(h, { mode: "cors", cache: "no-store" });
        if (p.ok) return true;
        throw new Error("not ready");
      })).catch(() => false);
      if (ok) {
        setTunnelEnabled(true);
        setTunnelLoading(false);
        setTunnelProgress("");
        return true;
      }
      if ((Date.now() - start) % 10000 < TUNNEL_PING_INTERVAL_MS) {
        try {
          const status = await get("/api/tunnel/status", { skipErrorBody: true });
          if (!status.tunnel?.enabled) {
            setTunnelStatus({ type: "error", message: "Tunnel process stopped unexpectedly." });
            setTunnelLoading(false);
            setTunnelProgress("");
            return false;
          }
        } catch { /* ignore */ }
      }
    }
    setTunnelStatus({ type: "error", message: "Tunnel created but not reachable. Please try again." });
    setTunnelLoading(false);
    setTunnelProgress("");
    return false;
  };

  const handleEnableTunnel = async () => {
    setShowEnableTunnelModal(false);
    setTunnelLoading(true);
    setTunnelStatus(null);
    setTunnelProgress("Creating tunnel...");

    let polling = true;
    const pollProgress = async () => {
      while (polling) {
        try {
          const s = await get("/api/tunnel/status", { skipErrorBody: true });
          if (s.download?.downloading) {
            setTunnelProgress(`Downloading cloudflared... ${s.download.progress}%`);
          } else if (polling) {
            setTunnelProgress("Creating tunnel...");
          }
        } catch { /* ignore */ }
        await new Promise((r) => setTimeout(r, 1000));
      }
    };
    pollProgress();

    try {
      const { ok, data } = await postTunnelAction("/api/tunnel/enable");
      polling = false;
      if (!ok) {
        setTunnelStatus({ type: "error", message: data.error || "Failed to enable tunnel" });
        return;
      }

      const url = data.tunnelUrl;
      if (!url) {
        setTunnelStatus({ type: "error", message: "No tunnel URL returned" });
        return;
      }

      setTunnelUrl(url);
      setTunnelPublicUrl(data.publicUrl || "");
      await pingTunnelHealth(data.publicUrl, url);
    } catch (error) {
      setTunnelStatus({ type: "error", message: error.message });
    } finally {
      polling = false;
      setTunnelLoading(false);
      setTunnelProgress("");
    }
  };

  const handleDisableTunnel = async () => {
    setTunnelLoading(true);
    setTunnelStatus(null);
    try {
      // Shared client, like the enable writes: bodyless, header-free, and the body
      // must parse on every status. A refusal keeps its parsed body for the branch below.
      const { ok, data } = await postTunnelAction("/api/tunnel/disable");
      if (ok) {
        tunnelProbeGenRef.current += 1; tunnelMissRef.current = 0; setTunnelReachable(false);
        setTunnelEnabled(false);
        setTunnelUrl("");
        setShowDisableTunnelModal(false);
        setTunnelStatus({ type: "success", message: "Tunnel disabled" });
      } else {
        setTunnelStatus({ type: "error", message: data.error || "Failed to disable tunnel" });
      }
    } catch (error) {
      setTunnelStatus({ type: "error", message: error.message });
    } finally {
      setTunnelLoading(false);
    }
  };

  const checkTailscaleInstalled = async () => {
    setTsInstalled(null);
    try {
      const data = await get("/api/tunnel/tailscale-check", TAILSCALE_CHECK_OPTIONS);
      setTsInstalled(data.installed);
      return data;
    } catch { /* ignore */ }
    setTsInstalled(false);
    return { installed: false };
  };

  const handleInstallTailscale = async () => {
    setTsInstalling(true);
    setTsStatus(null);
    setTsInstallLog([]);
    try {
      // Raw fetch: the response is an event stream read incrementally from res.body.
      const res = await fetch("/api/tunnel/tailscale-install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sudoPassword: tsSudoPassword }),
      });
      setTsSudoPassword("");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() || "";
        for (const part of parts) {
          const lines = part.split("\n");
          let event = "progress";
          let data = null;
          for (const line of lines) {
            if (line.startsWith("event: ")) event = line.slice(7).trim();
            if (line.startsWith("data: ")) {
              try { data = JSON.parse(line.slice(6)); } catch { /* skip */ }
            }
          }
          if (!data) continue;
          if (event === "progress") {
            setTsInstallLog((prev) => [...prev.slice(-50), data.message]);
          } else if (event === "done") {
            setTsInstalled(true);
            setTsInstalling(false);
            setShowTsModal(false);
            handleConnectTailscale();
            return;
          } else if (event === "error") {
            setTsStatus({ type: "error", message: data.error || "Install failed" });
          }
        }
      }
    } catch (e) {
      setTsStatus({ type: "error", message: e.message });
    } finally {
      setTsInstalling(false);
    }
  };

  const pingTsHealth = async (url) => {
    setTsProgress("Waiting for Tailscale ready...");
    const healthUrl = `${url}/api/health`;
    const start = Date.now();
    while (Date.now() - start < TUNNEL_PING_MAX_MS) {
      await new Promise((r) => setTimeout(r, TUNNEL_PING_INTERVAL_MS));
      try {
        // Raw fetch: opaque cross-origin probe with no readable body.
        const ping = await fetch(healthUrl, { mode: "no-cors", cache: "no-store" });
        if (ping.ok || ping.type === "opaque") return true;
      } catch { /* not ready yet */ }
    }
    return false;
  };

  const requestUserAuth = (url, label) => {
    setTsAuthUrl(url);
    setTsAuthLabel(label);
  };

  const clearUserAuth = () => {
    setTsAuthUrl("");
    setTsAuthLabel("");
  };

  const handleConnectTailscale = async () => {
    setShowTsModal(false);
    setTsConnecting(true);
    setTsLoading(true);
    setTsStatus(null);
    setTsProgress("Connecting...");
    clearUserAuth();
    try {
      const { ok, data } = await postTunnelAction("/api/tunnel/tailscale-enable");

      if (ok && data.success) {
        setTsUrl(data.tunnelUrl || "");
        const reachable = await pingTsHealth(data.tunnelUrl);
        setTsEnabled(true);
        setTsStatus(reachable ? null : { type: "warning", message: "Connected but not reachable yet." });
        return;
      }

      if (data.needsLogin && data.authUrl) {
        requestUserAuth(data.authUrl, "Open Login Page");
        setTsProgress("Login required — click \"Open Login Page\" to continue");
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 3000));
          try {
            const check = await get("/api/tunnel/tailscale-check", TAILSCALE_CHECK_OPTIONS);
            if (check.loggedIn) {
              clearUserAuth();
              setTsProgress("Starting funnel...");
              const { ok: started, data: data2 } = await postTunnelAction("/api/tunnel/tailscale-enable");
              if (started && data2.success) {
                setTsUrl(data2.tunnelUrl || "");
                const ok2 = await pingTsHealth(data2.tunnelUrl);
                setTsEnabled(true);
                setTsStatus(ok2 ? null : { type: "warning", message: "Connected but not reachable yet." });
              } else if (data2.funnelNotEnabled && data2.enableUrl) {
                await pollFunnelEnable(data2.enableUrl);
              } else {
                setTsStatus({ type: "error", message: data2.error || "Failed to start funnel" });
              }
              return;
            }
          } catch { /* retry */ }
        }
        clearUserAuth();
        setTsStatus({ type: "error", message: "Login timed out. Please try again." });
        return;
      }

      if (data.funnelNotEnabled && data.enableUrl) {
        await pollFunnelEnable(data.enableUrl);
        return;
      }

      setTsStatus({ type: "error", message: data.error || "Failed to connect" });
    } catch (error) {
      setTsStatus({ type: "error", message: error.message });
    } finally {
      setTsLoading(false);
      setTsConnecting(false);
      setTsProgress("");
      clearUserAuth();
    }
  };

  const pollFunnelEnable = async (enableUrl) => {
    requestUserAuth(enableUrl, "Open Funnel Settings");
    setTsProgress("Click \"Open Funnel Settings\" to enable Funnel...");
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      try {
        const { ok, data } = await postTunnelAction("/api/tunnel/tailscale-enable");
        if (ok && data.success) {
          clearUserAuth();
          setTsUrl(data.tunnelUrl || "");
          const ok3 = await pingTsHealth(data.tunnelUrl);
          setTsEnabled(true);
          setTsStatus(ok3 ? null : { type: "warning", message: "Connected but not reachable yet." });
          return;
        }
        if (data.funnelNotEnabled) continue;
        if (data.error) {
          clearUserAuth();
          setTsStatus({ type: "error", message: data.error });
          return;
        }
      } catch { /* retry */ }
    }
    clearUserAuth();
    setTsStatus({ type: "error", message: "Timed out waiting for Funnel to be enabled." });
  };

  const handleDisableTailscale = async () => {
    setTsLoading(true);
    setTsStatus(null);
    try {
      // Shared client, like the Cloudflare disable above: bodyless, header-free,
      // and the body must parse on every status.
      const { ok, data } = await postTunnelAction("/api/tunnel/tailscale-disable");
      if (ok) {
        tsProbeGenRef.current += 1; tsMissRef.current = 0; setTsReachable(false);
        setTsEnabled(false);
        setTsUrl("");
        setShowDisableTsModal(false);
        setTsStatus({ type: "success", message: "Tailscale disabled" });
      } else {
        setTsStatus({ type: "error", message: data.error || "Failed to disable Tailscale" });
      }
    } catch (e) {
      setTsStatus({ type: "error", message: e.message });
    } finally {
      setTsLoading(false);
    }
  };

  const handleOpenTsModal = async () => {
    setTsStatus(null);
    setTsInstallLog([]);
    const data = await checkTailscaleInstalled();
    if (data?.installed && data?.hasCachedPassword) {
      handleConnectTailscale();
    } else {
      setShowTsModal(true);
    }
  };


  const currentEndpoint = getLocalEndpointUrl(localPort);

  if (!settingsKnown && loadError) return <div role="alert" className={uiV5 ? "flex flex-col gap-3 rounded-dd-lg border border-dd-danger bg-dd-danger/10 p-5 text-[13px] text-dd-danger" : "flex flex-col gap-3 rounded-dd-lg border border-dd-danger/30 p-5"}><p>Endpoint configuration could not be loaded. Authentication and exposure controls are unavailable until verified. {loadError}</p><Button icon="refresh" onClick={loadSettings}>Retry</Button></div>;
  if (loading) {
    return (
      <div className="flex flex-col gap-8" {...(uiV5 ? { role: "status", "aria-busy": true, "aria-label": "Loading endpoint configuration" } : {})}>
        <CardSkeleton />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      {loadError && <div role="alert" className={uiV5 ? V5_ALERT_CLASS : undefined}>Showing last confirmed endpoint configuration. {loadError}<Button icon="refresh" onClick={loadSettings}>Retry</Button></div>}
      {securityError && <div role="alert" className={uiV5 ? V5_ALERT_CLASS : undefined}>{securityError.message}<Button icon="refresh" onClick={securityError.retry}>Retry</Button></div>}
      {securitySaving && <p role="status" className={uiV5 ? "text-[13px] text-dd-muted" : undefined}>Saving security setting…</p>}
      <PageHeader
        icon="key"
        title="Endpoint"
        subtitle="API endpoint and remote access configuration"
      />
      {/* Endpoint Card */}
      <Card id="require-api-key" padding={false}>
        <CardHeader icon="api" title="API Endpoint" />
        <CardContent>
          <div className="mb-4 flex items-center justify-between border-b border-dd-border-subtle pb-4">
            <div className="flex flex-col gap-0.5">
              <p className="text-[13px] font-semibold text-dd-text">Require API key</p>
              <p className="text-xs text-dd-muted">Requests without a valid key will be rejected</p>
            </div>
            <Toggle
              disabled={securitySaving || Boolean(loadError)}
              checked={requireApiKey}
              onChange={() => handleRequireApiKey(!requireApiKey)}
              aria-label="Require API key"
            />
          </div>
          {isRemoteHost && !requireApiKey ? (
            <div className="mb-4 -mt-2">
              <SecurityWarning message="Endpoint is exposed without an API key." />
            </div>
          ) : null}
          <div className="flex flex-col gap-2">
            {/* Local */}
            <EndpointRow
              label="Local"
              url={currentEndpoint}
              copyId="local_url"
              copied={copied}
              onCopy={copy}
            />

            {/* Cloudflare Tunnel */}
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
              <RowLabel tone={tunnelEnabled || tunnelExternal ? TUNNEL_LABEL_TONE : TUNNEL_LABEL_IDLE}>Tunnel</RowLabel>
              {tunnelExternal && !tunnelEnabled ? (
                <div className="flex min-w-0 flex-1 items-center gap-2 bg-dd-accent-soft px-3 py-1.5 text-[13px] text-dd-accent">
                  <span aria-hidden="true" className="material-symbols-outlined text-[16px] leading-none">cloud_done</span>
                  <span className="font-medium">External</span>
                  <EndpointValue
                    label="External tunnel URL"
                    url={`${tunnelExternal.tunnelUrl}/v1`}
                    className="bg-transparent text-dd-accent"
                  />
                  <IconButton
                    icon={copied === "tunnel_url" ? "check" : "content_copy"}
                    label="Copy external tunnel URL"
                    variant="ghost"
                    size="md"
                    onClick={() => copy(`${tunnelExternal.tunnelUrl}/v1`, "tunnel_url")}
                  />
                </div>
              ) : tunnelEnabled && !tunnelLoading && tunnelReachable ? (
                <>
                  <EndpointValue label="Cloudflare tunnel URL" url={`${tunnelUrl}/v1`} />
                  <IconButton
                    icon={copied === "tunnel_url" ? "check" : "content_copy"}
                    label="Copy Cloudflare tunnel URL"
                    variant="ghost"
                    size="md"
                    onClick={() => copy(`${tunnelUrl}/v1`, "tunnel_url")}
                  />
                  <IconButton
                    icon="power_settings_new"
                    label="Disable Cloudflare tunnel"
                    variant="ghost"
                    size="md"
                    className="text-dd-danger hover:bg-dd-danger/10"
                    onClick={() => setShowDisableTunnelModal(true)}
                  />
                </>
              ) : tunnelEnabled && !tunnelLoading && !tunnelReachable ? (
                <>
                  <StatePill tone="warning" icon="progress_activity" spin>
                    {tunnelEverReachable ? "Tunnel reconnecting..." : "Tunnel checking..."}
                  </StatePill>
                  <IconButton
                    icon="power_settings_new"
                    label="Disable Cloudflare tunnel"
                    variant="ghost"
                    size="md"
                    className="text-dd-danger hover:bg-dd-danger/10"
                    onClick={() => setShowDisableTunnelModal(true)}
                  />
                </>
              ) : tunnelLoading ? (
                <>
                  <StatePill tone="neutral" icon="progress_activity" spin>
                    {tunnelProgress || "Creating tunnel..."}
                  </StatePill>
                  <IconButton
                    icon="power_settings_new"
                    label="Stop creating tunnel"
                    variant="ghost"
                    size="md"
                    className="text-dd-danger hover:bg-dd-danger/10"
                    onClick={() => { setTunnelLoading(false); setTunnelProgress(""); }}
                  />
                </>
              ) : tunnelStatus?.type === "error" ? (
                <>
                  <StatePill tone="danger" icon="error">{tunnelStatus.message}</StatePill>
                  <Button size="sm" icon="cloud_upload" onClick={() => setShowEnableTunnelModal(true)}>Enable</Button>
                </>
              ) : tunnelChecking ? (
                <>
                  <StatePill tone="neutral" icon="progress_activity" spin>Checking...</StatePill>
                  <IconButton
                    icon="power_settings_new"
                    label="Stop tunnel check"
                    variant="ghost"
                    size="md"
                    className="text-dd-danger hover:bg-dd-danger/10"
                    onClick={() => setTunnelChecking(false)}
                  />
                </>
              ) : (
                <Button
                  size="sm"
                  icon="cloud_upload"
                  onClick={() => {
                    if (isLoginUnsafe) {
                      setTunnelStatus({ type: "error", message: `Security required: ${unsafeReason}` });
                      return;
                    }
                    if (!requireApiKey) {
                      setTunnelStatus({ type: "error", message: "Security required: Enable \"Require API key\" before activating the tunnel." });
                      return;
                    }
                    setShowEnableTunnelModal(true);
                  }}
                >
                  Enable
                </Button>
              )}
            </div>

            {/* Tailscale */}
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
              <RowLabel tone={tsEnabled || tsExternal ? TS_LABEL_TONE : TS_LABEL_IDLE}>Tailscale</RowLabel>
              {tsExternal?.tunnelUrl && !tsEnabled ? (
                <div className="flex min-w-0 flex-1 items-center gap-2 bg-dd-accent-soft px-3 py-1.5 text-[13px] text-dd-accent">
                  <span aria-hidden="true" className="material-symbols-outlined text-[16px] leading-none">vpn_lock</span>
                  <span className="font-medium">External</span>
                  <EndpointValue
                    label="External Tailscale URL"
                    url={`${tsExternal.tunnelUrl}/v1`}
                    className="bg-transparent text-dd-accent"
                  />
                  <IconButton
                    icon={copied === "ts_url" ? "check" : "content_copy"}
                    label="Copy external Tailscale URL"
                    variant="ghost"
                    size="md"
                    onClick={() => copy(`${tsExternal.tunnelUrl}/v1`, "ts_url")}
                  />
                </div>
              ) : tsEnabled && !tsLoading && tsReachable ? (
                <>
                  <EndpointValue label="Tailscale URL" url={`${tsUrl}/v1`} />
                  <IconButton
                    icon={copied === "ts_url" ? "check" : "content_copy"}
                    label="Copy Tailscale URL"
                    variant="ghost"
                    size="md"
                    onClick={() => copy(`${tsUrl}/v1`, "ts_url")}
                  />
                  <IconButton
                    icon="power_settings_new"
                    label="Disable Tailscale"
                    variant="ghost"
                    size="md"
                    className="text-dd-danger hover:bg-dd-danger/10"
                    onClick={() => setShowDisableTsModal(true)}
                  />
                </>
              ) : tsEnabled && !tsLoading && !tsReachable ? (
                <>
                  <StatePill tone="warning" icon="progress_activity" spin>
                    {tsEverReachable ? "Tailscale reconnecting..." : "Tailscale checking..."}
                  </StatePill>
                  <IconButton
                    icon="power_settings_new"
                    label="Disable Tailscale"
                    variant="ghost"
                    size="md"
                    className="text-dd-danger hover:bg-dd-danger/10"
                    onClick={() => setShowDisableTsModal(true)}
                  />
                </>
              ) : tsLoading || tsConnecting ? (
                <>
                  <StatePill tone="neutral" icon="progress_activity" spin>
                    {tsProgress || "Connecting..."}
                  </StatePill>
                  {tsAuthUrl ? (
                    <Button
                      size="sm"
                      icon="open_in_new"
                      onClick={() => window.open(tsAuthUrl, "tailscale_auth", "width=600,height=700,noopener,noreferrer")}
                    >
                      {tsAuthLabel || "Open"}
                    </Button>
                  ) : null}
                  <IconButton
                    icon="power_settings_new"
                    label="Stop Tailscale setup"
                    variant="ghost"
                    size="md"
                    className="text-dd-danger hover:bg-dd-danger/10"
                    onClick={() => { setTsLoading(false); setTsConnecting(false); setTsProgress(""); clearUserAuth(); }}
                  />
                </>
              ) : tsStatus?.type === "error" ? (
                <>
                  <StatePill tone="danger" icon="error">{tsStatus.message}</StatePill>
                  <Button size="sm" icon="vpn_lock" onClick={handleOpenTsModal}>Enable</Button>
                </>
              ) : (
                <Button
                  size="sm"
                  icon="vpn_lock"
                  onClick={() => {
                    if (isLoginUnsafe) {
                      setTsStatus({ type: "error", message: `Security required: ${unsafeReason}` });
                      return;
                    }
                    handleOpenTsModal();
                  }}
                >
                  Enable
                </Button>
              )}
            </div>

            {tunnelAllUrls.length > 1 ? (
              <div className="mt-4 flex flex-col gap-1.5 border-t border-dd-border-subtle pt-3">
                <p className="px-1 text-xs font-medium text-dd-muted">All Cloudflare endpoints</p>
                {tunnelAllUrls.map((u) => (
                  <div key={u} className="flex items-center gap-2 px-2 py-1 text-[13px]">
                    <span aria-hidden="true" className="material-symbols-outlined shrink-0 text-[16px] leading-none text-dd-muted">link</span>
                    <EndpointValue
                      label={`Cloudflare endpoint ${u}`}
                      url={`${u}/v1`}
                      className="bg-transparent text-dd-text"
                    />
                    <IconButton
                      icon={copied === `all_${u}` ? "check" : "content_copy"}
                      label={`Copy Cloudflare endpoint ${u}`}
                      variant="ghost"
                      size="sm"
                      onClick={() => copy(`${u}/v1`, `all_${u}`)}
                    />
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          {isLoginUnsafe && !tunnelEnabled && !tsEnabled ? (
            <div className="mt-4">
              <SecurityWarning
                message={unsafeReason}
                action={{ label: "Open settings", href: "/dashboard/profile" }}
              />
            </div>
          ) : null}

          {(tunnelEnabled || tsEnabled) ? (
            <div className="mt-4 flex flex-col gap-2">
              {!requireApiKey ? (
                <SecurityWarning
                  message="Require API key is disabled — your endpoint is publicly accessible without authentication."
                  action={{ label: "Enable", href: "#require-api-key" }}
                />
              ) : null}
              {(!requireLogin || !hasPassword) ? (
                <SecurityWarning
                  message={
                    !requireLogin
                      ? "Require login is disabled — anyone can access your dashboard via tunnel."
                      : "Dashboard uses the default password — change it in Profile settings."
                  }
                  action={{
                    label: !requireLogin ? "Enable" : "Change password",
                    href: "/dashboard/profile",
                  }}
                />
              ) : null}
            </div>
          ) : null}

          {(tunnelEnabled || tsEnabled) ? (
            <div className="mt-4 flex items-center gap-3 border-t border-dd-border-subtle pt-4">
              <Toggle
                disabled={securitySaving || Boolean(loadError)} checked={tunnelDashboardAccess}
                onChange={() => handleTunnelDashboardAccess(!tunnelDashboardAccess)}
                label="Allow dashboard access via tunnel"
                description="When enabled, the dashboard can be reached through tunnel/Tailscale URL with login still required."
              />
              <Tooltip text="When enabled, the dashboard can be accessed through your tunnel or Tailscale URL (login still required). When disabled, dashboard access via tunnel/Tailscale is completely blocked." />
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Activity: in-flight requests, provider health, recent requests */}
      <MonitoringStrip />

      {/* Password step for security-weakening settings */}
      <ReauthDialog prompt={reauth} />

      {/* Enable Tunnel Modal */}
      <Modal
        open={showEnableTunnelModal}
        title="Enable Tunnel"
        size="md"
        onClose={() => setShowEnableTunnelModal(false)}
      >
        <div className="flex flex-col gap-4">
          <p className="text-[13px] text-dd-muted">Cloudflare Tunnel gives this DurinDoor a public HTTPS URL. Requires outbound port 7844 (TCP/UDP). Connection may take 10-30s.</p>
          {!requireApiKey ? <p className="text-xs text-dd-warning">Turn on Require API Key before you share the tunnel URL.</p> : null}
          <DocsLink path="deployment/localhost#cloudflare-tunnel" />
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={handleEnableTunnel} className="flex-1">Start Tunnel</Button>
            <Button variant="ghost" onClick={() => setShowEnableTunnelModal(false)} className="flex-1">Cancel</Button>
          </div>
        </div>
      </Modal>

      {/* Disable Cloudflare Tunnel Modal */}
      <Modal
        open={showDisableTunnelModal}
        title="Disable Tunnel"
        size="sm"
        onClose={() => !tunnelLoading && setShowDisableTunnelModal(false)}
      >
        <div className="flex flex-col gap-4">
          <p className="text-[13px] text-dd-muted">The Cloudflare tunnel will be disconnected. Remote access via tunnel URL will stop working.</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="danger"
              onClick={handleDisableTunnel}
              loading={tunnelLoading}
              disabled={tunnelLoading}
              className="flex-1"
            >
              {tunnelLoading ? "Disabling..." : "Disable"}
            </Button>
            <Button
              variant="ghost"
              onClick={() => setShowDisableTunnelModal(false)}
              disabled={tunnelLoading}
              className="flex-1"
            >
              Cancel
            </Button>
          </div>
        </div>
      </Modal>

      {/* Tailscale Modal */}
      <Modal
        open={showTsModal}
        title="Tailscale Funnel"
        size="md"
        onClose={() => {
          if (!tsInstalling) {
            setShowTsModal(false);
            setTsSudoPassword("");
            setTsStatus(null);
          }
        }}
      >
        <div className="flex flex-col gap-4">
          {tsInstalled === null ? (
            <p className="flex items-center gap-2 text-[13px] text-dd-muted">
              <span aria-hidden="true" className="material-symbols-outlined animate-spin text-[16px] leading-none">progress_activity</span>
              Checking...
            </p>
          ) : null}

          {tsInstalled === false && !tsInstalling ? (
            <div className="flex flex-col gap-3">
              <p className="text-[13px] text-dd-muted">Tailscale is not installed. Install it to enable Funnel.</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" onClick={handleInstallTailscale} className="flex-1">Install Tailscale</Button>
                <Button variant="ghost" onClick={() => setShowTsModal(false)} className="flex-1">Cancel</Button>
              </div>
            </div>
          ) : null}

          {tsInstalling ? (
            <div className="flex flex-col gap-2">
              <p className="flex items-center gap-2 text-[13px] text-dd-muted">
                <span aria-hidden="true" className="material-symbols-outlined animate-spin text-[16px] leading-none">progress_activity</span>
                Installing Tailscale...
              </p>
              {tsInstallLog.length > 0 ? (
                <div
                  ref={tsLogRef}
                  tabIndex={0}
                  aria-label="Tailscale install log"
                  className="max-h-40 overflow-y-auto rounded-dd bg-dd-surface-2 p-2 font-mono text-xs text-dd-muted"
                 role="region">
                  {tsInstallLog.map((line, i) => (
                    <div key={i}>{line}</div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {tsInstalled === true && !tsInstalling ? (
            <div className="flex flex-col gap-3">
              <p className="flex items-center gap-2 text-[13px] text-dd-success">
                <span aria-hidden="true" className="material-symbols-outlined text-[16px] leading-none">check_circle</span>
                Tailscale installed
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" onClick={() => handleConnectTailscale()} className="flex-1">
                  Connect
                </Button>
                <Button variant="ghost" onClick={() => setShowTsModal(false)} className="flex-1">Cancel</Button>
              </div>
            </div>
          ) : null}

          {tsStatus ? <StatusAlert status={tsStatus} /> : null}
        </div>
      </Modal>

      {/* Disable Tailscale Modal */}
      <Modal
        open={showDisableTsModal}
        title="Disable Tailscale"
        size="sm"
        onClose={() => !tsLoading && setShowDisableTsModal(false)}
      >
        <div className="flex flex-col gap-4">
          <p className="text-[13px] text-dd-muted">Tailscale Funnel will be stopped. Remote access via Tailscale URL will stop working.</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="danger"
              onClick={handleDisableTailscale}
              loading={tsLoading}
              disabled={tsLoading}
              className="flex-1"
            >
              {tsLoading ? "Disabling..." : "Disable"}
            </Button>
            <Button
              variant="ghost"
              onClick={() => setShowDisableTsModal(false)}
              disabled={tsLoading}
              className="flex-1"
            >
              Cancel
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

EndpointPageClient.propTypes = {
  localPort: PropTypes.number,
};
