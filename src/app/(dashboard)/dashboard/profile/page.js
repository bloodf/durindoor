"use client";

import { requestSettings } from "@/store/settingsStore";

import { useState, useEffect } from "react";
import Link from "next/link";
import Button from "@/shared/ui/components/Button.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import { Card, CardContent } from "@/shared/ui/components/Card.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import Tabs from "@/shared/ui/components/Tabs.jsx";
import LanguageSwitcher from "@/shared/components/LanguageSwitcher";
import { useTheme } from "@/shared/hooks/useTheme";
import { usePasswordPrompt } from "@/shared/hooks/usePasswordPrompt";
import ReauthDialog from "@/shared/components/ReauthDialog.jsx";
import { isBrowser, isObject } from "../../../../shared/utils/typeChecks.js";
import api from "@/shared/utils/api";
import { SETTINGS_PAGES } from "@/shared/constants/dashboard";
import { SETTINGS_TABS, describeRetentionRun } from "./profileHelpers.js";
import { useLocalePreference } from "@/shared/hooks/useLocalePreference.js";
import { useDatabaseBackup } from "./useDatabaseBackup.js";
import GeneralSettingsSection from "./GeneralSettingsSection.jsx";
import SecuritySettingsSection from "./SecuritySettingsSection.jsx";
import RoutingSettingsSection from "./RoutingSettingsSection.jsx";
import NetworkSettingsSection from "./NetworkSettingsSection.jsx";
import SystemSettingsSection from "./SystemSettingsSection.jsx";

export default function ProfilePage() {
  const { theme, setTheme } = useTheme();
  const [locale] = useLocalePreference();
  const [activeTab, setActiveTab] = useState("general");
  // A bookmarked category opens directly, without losing drafts on tab changes.
  useEffect(() => {
    const syncCategory = () => {
      const category = window.location.hash.slice(1);
      setActiveTab(SETTINGS_TABS.find((tab) => tab.value === category)?.value || "general");
    };
    syncCategory();
    window.addEventListener("hashchange", syncCategory);
    return () => window.removeEventListener("hashchange", syncCategory);
  }, []);

  const selectCategory = (value) => {
    setActiveTab(value);
    // Replace the fragment without scrolling the dashboard or adding one history entry per tab.
    if (window.location.pathname.endsWith("/dashboard/profile")) {
      const url = new URL(window.location.href);
      url.hash = value === "general" ? "" : value;
      window.history.replaceState(window.history.state, "", url);
    }
  };

  const [langOpen, setLangOpen] = useState(false);
  const [shutdownOpen, setShutdownOpen] = useState(false);
  const [isShuttingDown, setIsShuttingDown] = useState(false);
  const [settings, setSettings] = useState({ fallbackStrategy: "fill-first" });
  // Keep OIDC disclosure unavailable until saved settings settle its layout and draft.
  const [loading, setLoading] = useState(true);
  const [settingsError, setSettingsError] = useState("");
  const [settingsReady, setSettingsReady] = useState(false);
  const [settingsRequest, setSettingsRequest] = useState(0);
  const { confirmPassword, prompt: reauth } = usePasswordPrompt();

  // Port of decolua/9router#3801: footer mode label is derived from the page
  // hostname so remote deployments stop claiming "Local Mode".
  const host = isBrowser() ? window.location.hostname.replace(/^\[|\]$/g, "") : "localhost";
  const isRemoteHost = !["localhost", "127.0.0.1", "::1"].includes(host);

  const [authAvailability, setAuthAvailability] = useState({ passwordAvailable: true, oidcAvailable: false });

  useEffect(() => {
    const controller = new AbortController();
    api.get("/api/auth/status", { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted && data) setAuthAvailability(data);
    }).catch(() => {});
    return () => controller.abort();
  }, [settings.authMode, settings.oidcConfigured]);

  const loadSettings = () => {
    setLoading(true);
    setSettingsError("");
    setSettingsRequest((version) => version + 1);
  };

  useEffect(() => {
    let current = true;
    requestSettings().then(async (res) => {
      const data = await res.json();
      if (!res.ok || !data || !isObject(data) || Array.isArray(data)) throw new Error(data?.error || "Settings could not be loaded.");
      if (!current) return;
      setSettings(data);
      setSettingsReady(true);
      setLoading(false);
    }).catch((err) => {
      if (!current) return;
      setSettingsError(err?.message || "Settings could not be loaded.");
      setLoading(false);
    });
    return () => { current = false; };
  }, [settingsRequest]);

  const [retentionStatus, setRetentionStatus] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api.get("/api/data-retention", { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted || !data?.lastRun) return;
        setRetentionStatus(describeRetentionRun(data.lastRun));
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const { dbLoading, dbStatus, dbAuth, setDbAuth, importFileRef, handleImportDatabase, handleDbAuthConfirm } = useDatabaseBackup(setSettings);

  const handleShutdown = async () => {
    setIsShuttingDown(true);
    try {
      await api.post("/api/version/shutdown");
    } catch {
      // Expected to fail as server shuts down; ignore error
    }
    setIsShuttingDown(false);
    setShutdownOpen(false);
  };

  if (!settingsReady) return <main aria-label="Profile settings" className="mx-auto flex min-w-0 w-full max-w-5xl flex-col gap-4">
    <PageHeader icon="settings" title="Settings" />
    <Card padding={false}><CardContent>{loading ? <p role="status" className="text-[13px] text-dd-muted">Loading settings…</p> : <div role="alert" className="flex flex-wrap items-center justify-between gap-3"><p className="text-[13px] text-dd-danger">{settingsError}</p><Button icon="refresh" variant="secondary" onClick={loadSettings}>Retry settings</Button></div>}</CardContent></Card>
  </main>;

  return (
    <main className="@container/profile mx-auto flex min-w-0 w-full max-w-5xl flex-col gap-4" aria-label="Profile settings">
      <PageHeader
        icon="settings"
        title="Settings"
        className="@max-2xl/profile:[&>div:last-child]:w-full @max-2xl/profile:[&>div:last-child]:justify-start"
        subtitle="Local dashboard, routing, and service preferences"
        actions={
          <nav aria-label="Additional settings" className="flex flex-wrap items-center gap-x-3 gap-y-1 @max-2xl/profile:w-full @max-2xl/profile:justify-between">
            {SETTINGS_PAGES.map((page) => (
              <Link key={page.href} href={page.href}
                className="inline-flex items-center gap-1 py-1.5 text-[13px] font-medium text-dd-accent hover:underline underline-offset-4">
                <span aria-hidden="true" className="material-symbols-outlined text-[16px]">{page.icon}</span>
                {page.label}
              </Link>
            ))}
          </nav>
        }
      />
      {/* Switch navigation at the available panel width without remounting draft-bearing sections. */}
      <Select
        className="@2xl/profile:hidden"
        aria-label="Settings category"
        options={SETTINGS_TABS}
        value={activeTab}
        onChange={selectCategory}
      />
      <div className="hidden min-w-0 @2xl/profile:block">
        <Tabs tabs={SETTINGS_TABS} value={activeTab} onChange={selectCategory} aria-label="Settings categories" />
      </div>

      <GeneralSettingsSection activeTab={activeTab} settings={settings} setSettings={setSettings} loading={loading} theme={theme} setTheme={setTheme} locale={locale} setLangOpen={setLangOpen} />

      <SecuritySettingsSection activeTab={activeTab} settings={settings} setSettings={setSettings} loading={loading} confirmPassword={confirmPassword} authAvailability={authAvailability} />

      <RoutingSettingsSection activeTab={activeTab} settings={settings} setSettings={setSettings} loading={loading} />

      <NetworkSettingsSection activeTab={activeTab} settings={settings} setSettings={setSettings} loading={loading} confirmPassword={confirmPassword} />

      <SystemSettingsSection
        activeTab={activeTab} settings={settings} setSettings={setSettings} loading={loading} confirmPassword={confirmPassword} isRemoteHost={isRemoteHost}
        retentionStatus={retentionStatus} setRetentionStatus={setRetentionStatus} setShutdownOpen={setShutdownOpen}
        dbLoading={dbLoading} dbStatus={dbStatus} setDbAuth={setDbAuth} importFileRef={importFileRef} handleImportDatabase={handleImportDatabase}
      />
      <LanguageSwitcher hideTrigger isOpen={langOpen} onClose={() => setLangOpen(false)} />
      <ConfirmDialog open={shutdownOpen} pending={isShuttingDown} onCancel={() => setShutdownOpen(false)} onConfirm={handleShutdown} title="Close Proxy" message="Are you sure you want to close the proxy server?" confirmLabel="Close" cancelLabel="Cancel" tone="danger" />
      <Modal open={dbAuth.open} onClose={() => setDbAuth({ open: false, mode: "", password: "" })} title="Confirm Password" size="sm" pending={dbLoading} footer={<><Button variant="secondary" onClick={() => setDbAuth({ open: false, mode: "", password: "" })} disabled={dbLoading}>Cancel</Button><Button variant="primary" onClick={handleDbAuthConfirm} loading={dbLoading} disabled={!dbAuth.password}>Confirm</Button></>}><div className="flex flex-col gap-3"><p className="text-[13px] text-dd-muted">Enter your current password to {dbAuth.mode === "export" ? "export" : "import"} the database.</p><Input type="password" value={dbAuth.password} onChange={(e) => setDbAuth((state) => ({ ...state, password: e.target.value }))} onKeyDown={(e) => { if (e.key === "Enter" && !dbLoading && dbAuth.password) handleDbAuthConfirm(); }} placeholder="Current password" autoFocus /></div></Modal>
      <ReauthDialog prompt={reauth} />
    </main>
  );
}
