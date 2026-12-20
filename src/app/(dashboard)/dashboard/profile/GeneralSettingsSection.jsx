"use client";

import { useState } from "react";
import useSettingsStore, { requestSettings } from "@/store/settingsStore";
import { LOCALE_NAMES } from "@/i18n/config";
import { LOCALE_FLAGS } from "@/shared/constants/locales";
import Button from "@/shared/ui/components/Button.jsx";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import SegmentedControl from "@/shared/ui/components/SegmentedControl.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import Textarea from "@/shared/ui/components/Textarea.jsx";

const THEME_OPTIONS = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

const toList = (text) => text.split("\n").map((line) => line.trim()).filter(Boolean);
const toText = (list) => Array.isArray(list) ? list.join("\n") : "";

/** The switches persist immediately. The exposure list remains an explicit, two-field save. */
export default function GeneralSettingsSection({ activeTab, settings, setSettings, loading, theme, setTheme, locale, setLangOpen }) {
  const [notificationSaving, setNotificationSaving] = useState(false);
  const [notificationError, setNotificationError] = useState("");
  const [catalogSaving, setCatalogSaving] = useState(false);
  const [catalogError, setCatalogError] = useState("");

  const saveCatalogToggle = async (body, readSetting) => {
    setCatalogSaving(true);
    setCatalogError("");
    try {
      const res = await requestSettings({ method: "PATCH", headers: { "Content-Type": "application/json" }, ...body });
      if (!res.ok) throw new Error();
      const patch = readSetting(await res.json());
      setSettings((prev) => ({ ...prev, ...patch }));
    } catch {
      setCatalogError("Could not save the catalog preference. Try again.");
    } finally {
      setCatalogSaving(false);
    }
  };

  const updateHidePaidModels = async (hidePaidModels) => saveCatalogToggle(
    { body: JSON.stringify({ hidePaidModels }) },
    (data) => ({ hidePaidModels: data.hidePaidModels === true })
  );
  const updateExposeComboOnly = async (exposeComboOnly) => saveCatalogToggle(
    { body: JSON.stringify({ exposeComboOnly }) },
    (data) => ({ exposeComboOnly: data.exposeComboOnly === true })
  );

  const savedAllow = toText(settings.modelVisibilityAllowlist);
  const savedDeny = toText(settings.modelVisibilityDenylist);
  const [editedLists, setEditedLists] = useState(null);
  const modelVisibilityDraft = editedLists ?? { allow: savedAllow, deny: savedDeny };
  const [modelVisibilitySaving, setModelVisibilitySaving] = useState(false);
  const [listError, setListError] = useState("");
  const draftChanged = modelVisibilityDraft.allow !== savedAllow || modelVisibilityDraft.deny !== savedDeny;
  const editList = (key, value) => {
    setListError("");
    setEditedLists({ ...modelVisibilityDraft, [key]: value });
  };

  // A rejected save keeps both drafts and the last server-confirmed summary.
  const saveModelVisibilityLists = async () => {
    const modelVisibilityAllowlist = toList(modelVisibilityDraft.allow);
    const modelVisibilityDenylist = toList(modelVisibilityDraft.deny);
    setModelVisibilitySaving(true);
    setListError("");
    try {
      const res = await requestSettings({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelVisibilityAllowlist, modelVisibilityDenylist })
      });
      if (!res.ok) throw new Error();
      setSettings((prev) => ({ ...prev, modelVisibilityAllowlist, modelVisibilityDenylist }));
      setEditedLists(null);
    } catch {
      setListError("Exposure list not saved. Your edits are still here.");
    } finally {
      setModelVisibilitySaving(false);
    }
  };

  const updateNotificationPreference = async (enabled) => {
    setNotificationSaving(true);
    setNotificationError("");
    const updated = await useSettingsStore.getState().patchSettings({ showUpdateNotifications: enabled });
    if (updated) setSettings((prev) => ({ ...prev, showUpdateNotifications: enabled }));
    else setNotificationError("Failed to save update notification preference. Please try again.");
    setNotificationSaving(false);
  };

  const catalogSummary = savedAllow || savedDeny
    ? `${toList(savedAllow).length} allow rules · ${toList(savedDeny).length} deny rules`
    : "No restrictions";
  return (
    <section role="tabpanel" aria-label="General settings" hidden={activeTab !== "general"} className="flex flex-col gap-4">
      <Card padding={false}>
        <CardHeader icon="palette" title="Dashboard" />
        <CardContent className="divide-y divide-dd-border-subtle">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <span className="text-[13px] font-medium text-dd-text">Theme</span>
            <SegmentedControl size="sm" aria-label="Theme" options={THEME_OPTIONS} value={theme} onChange={setTheme} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 py-3">
            <span className="text-[13px] font-medium text-dd-text">Display language</span>
            <Button size="sm" variant="secondary" iconTrailing="expand_more" onClick={() => setLangOpen(true)} data-i18n-skip="true">
              <span aria-hidden="true">{LOCALE_FLAGS[locale] || "🌐"}</span>
              {LOCALE_NAMES[locale] || locale}
            </Button>
          </div>
          <div className="pt-3">
            <Toggle label="Show update notifications" description="Check for new versions and show update prompts in the sidebar."
              checked={settings.showUpdateNotifications !== false} disabled={loading || notificationSaving} onChange={updateNotificationPreference} />
            {notificationError ? <p role="alert" className="mt-2 text-xs text-dd-danger">{notificationError}</p> : null}
          </div>
        </CardContent>
      </Card>

      <Card padding={false}>
        <CardHeader icon="view_list" title="Model catalog" />
        <CardContent className="divide-y divide-dd-border-subtle">
          <div className="pb-3">
            <Toggle label="Expose combos only" description="List only configured combos in /v1/models." checked={settings.exposeComboOnly === true}
              disabled={loading || catalogSaving} onChange={updateExposeComboOnly} />
          </div>
          <div className="py-3">
            <Toggle label="Hide paid models" description="Show only free or unpriced models in /v1/models, pickers and combo pools."
              checked={settings.hidePaidModels === true} disabled={loading || catalogSaving} onChange={updateHidePaidModels} />
            {catalogError ? <p role="alert" className="mt-2 text-xs text-dd-danger">{catalogError}</p> : null}
          </div>
          <Disclosure title="Model exposure list" summary={draftChanged ? "Unsaved changes" : catalogSummary} className="pt-2">
            <div className="space-y-3">
              <p className="text-xs leading-5 text-dd-muted">
                These rules apply to /v1/models and auto/* combo pools. Enter one model ID or provider/model per line.
                Use * and ? for wildcards. Deny rules take priority.
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Textarea label="Allowlist" hint="Leave blank to allow everything except denied models."
                  value={modelVisibilityDraft.allow} disabled={loading || modelVisibilitySaving}
                  onChange={(event) => editList("allow", event.target.value)} placeholder={"openai/*\nanthropic/claude-*"} />
                <Textarea label="Denylist" hint="Checked before the allowlist."
                  value={modelVisibilityDraft.deny} disabled={loading || modelVisibilitySaving}
                  onChange={(event) => editList("deny", event.target.value)} placeholder={"*-preview\nsome-provider/expensive-model"} />
              </div>
              <div className="flex flex-wrap items-center justify-end gap-3">
                {listError ? <p role="alert" className="text-xs text-dd-danger">{listError}</p> : null}
                <Button size="sm" variant="secondary" disabled={loading || modelVisibilitySaving} onClick={saveModelVisibilityLists}>
                  {modelVisibilitySaving ? "Saving…" : "Save exposure list"}
                </Button>
              </div>
            </div>
          </Disclosure>
        </CardContent>
      </Card>
    </section>
  );
}
