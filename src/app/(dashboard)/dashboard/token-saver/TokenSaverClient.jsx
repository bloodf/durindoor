"use client";

import { isString } from "@/shared/utils/typeChecks.js";
import { requestSettings } from "@/store/settingsStore";
import api from "@/shared/utils/api";

import { useState, useEffect, useCallback, useRef } from "react";
import Button from "@/shared/ui/components/Button.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import { Card, CardHeader, CardContent } from "@/shared/ui/components/Card.jsx";
import { Chip } from "@/shared/ui/components/Chip.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import SegmentedControl from "@/shared/ui/components/SegmentedControl.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import { StatusDot } from "@/shared/ui/components/StatusDot.jsx";
import TokenSaverOverview from "./components/TokenSaverOverview";
import CavemanOutputPreview from "./components/CavemanOutputPreview.jsx";
import PxpipeClient from "../pxpipe/PxpipeClient";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import SetupDiagnosticCard from "@/shared/components/SetupDiagnosticCard";
import ReauthDialog from "@/shared/components/ReauthDialog.jsx";
import { usePasswordPrompt } from "@/shared/hooks/usePasswordPrompt";
import {
  externalInstallNote,
  formatExtrasSummary,
  installActionLabel,
  reportFetchOutcome,
  shouldShowExternalInstallNote,
  sourceLabel } from
"@/shared/utils/setupDiagnosticView";
import { MAX_CUSTOM_PROMPT_CHARS } from "@/shared/constants/customPrompt.js";
import { getCurrentLocale, onLocaleChange } from "@/i18n/runtime";
import {
  WENYAN_LOCALES,
  CAVEMAN_LEVELS,
  PONYTAIL_LEVELS } from
"../endpoint/endpointConstants";
import { fetchPxpipeStatus, getPxpipeStatusView } from "../pxpipe/pxpipeStatus.js";
import Link from "next/link";

/**
 * Headroom reads carry a payload on any HTTP status, so a rejection comes back as `ok: false`.
 * Empty and malformed bodies read as `{}`, a parsed `null` stays `null`, transport errors throw.
 */
async function readHeadroomReport(url) {
  try {
    const data = await api.get(url, { headers: { "Cache-Control": "no-store" }, defaultHeaders: false, parseEmptyJson: true, jsonParseFallback: {} });
    return { ok: true, data };
  } catch (error) {
    if (!Object.hasOwn(error, "body")) throw error;
    return { ok: false, data: error.body };
  }
}

/**
 * Headroom and PXPIPE action POSTs read their body on every status. Without `data` the POST is
 * bare (no headers, no body); with it, JSON. Empty and malformed bodies read as `{}`, a parsed
 * `null` stays `null` so callers keep their null-access failure, and a rejected status comes back
 * as `ok: false` with its body. Transport errors still throw.
 */
async function postActionReport(url, data) {
  try {
    const options = { parseEmptyJson: true, jsonParseFallback: {} };
    const body = data === undefined
      ? await api.post(url, undefined, { ...options, defaultHeaders: false })
      : await api.post(url, data, options);
    return { ok: true, data: body };
  } catch (error) {
    if (!Object.hasOwn(error, "body")) throw error;
    return { ok: false, data: error.body };
  }
}

/** Compression settings client. `TokenSaverRoute` renders `TokenSaverDashboard` for the monitoring view. */
export default function TokenSaverClient({ view = "overview" }) {
  const [settingsStatus, setSettingsStatus] = useState("loading");
  const [settingWrites, setSettingWrites] = useState({});
  const pendingSettings = useRef(new Set());
  const retrySettings = useRef({});
  const acceptedHeadroomUrl = useRef("http://localhost:8787");
  const [rtkEnabled, setRtkEnabledState] = useState(true);
  const [claudeCacheTtl, setClaudeCacheTtl] = useState("environment");
  const claudeCacheFocusGroup = useRef(null);
  const claudeCacheFocusTarget = useRef(null);
  const claudeCachePending = Boolean(settingWrites.claudeCacheTtl?.pending);

  // Native disabled radios lose focus in Chromium. Hold it locally during the
  // write; leaving this holder cancels restoration without a global listener.
  // The callback ref runs after disabled mutations, before paint.
  const holdClaudeCacheFocus = useCallback((group) => {
    claudeCacheFocusGroup.current = group;
    const target = claudeCacheFocusTarget.current;
    if (!group || !target) return;
    if (claudeCachePending) {
      if (document.activeElement === document.body || group.contains(document.activeElement)) group.focus();
    } else if (document.activeElement === group) {
      target.focus();
    }
  }, [claudeCachePending]);
  const [pxpipeEnabled, setPxpipeEnabled] = useState(false);
  const [pxpipeMinChars, setPxpipeMinChars] = useState("25000");
  const [pxpipeInputValue, setPxpipeInputValue] = useState("25000");
  const [pxpipeMinCharsError, setPxpipeMinCharsError] = useState("");
  const [pxpipeTimeoutMs, setPxpipeTimeoutMs] = useState("15000");
  const [pxpipeTimeoutInputValue, setPxpipeTimeoutInputValue] = useState("15000");
  const [pxpipeTimeoutError, setPxpipeTimeoutError] = useState("");
  const [pxpipeAllowedModelsInputValue, setPxpipeAllowedModelsInputValue] = useState("");
  const [pxpipeAllowedModels, setPxpipeAllowedModels] = useState([]);
  const [pxpipeBlockedModels, setPxpipeBlockedModels] = useState([]);
  const [pxpipeStatus, setPxpipeStatus] = useState({
    installed: false,
    installing: false,
    running: false,
    version: null,
    loading: true
  });
  const [pxpipeHealth, setPxpipeHealth] = useState(null);
  const [pxpipeActionLoading, setPxpipeActionLoading] = useState(false);
  const [pxpipeActionError, setPxpipeActionError] = useState("");
  const [headroomEnabled, setHeadroomEnabled] = useState(false);
  const [headroomUrl, setHeadroomUrl] = useState("http://localhost:8787");
  const [headroomTimeoutMs, setHeadroomTimeoutMs] = useState("15000");
  const [headroomTimeoutError, setHeadroomTimeoutError] = useState("");
  const [headroomTimeoutInputValue, setHeadroomTimeoutInputValue] = useState("15000");
  const [headroomStatus, setHeadroomStatus] = useState({
    installed: false,
    running: false,
    python: null,
    loading: true
  });
  const [showHeadroomInstallModal, setShowHeadroomInstallModal] =
  useState(false);
  const [headroomActionLoading, setHeadroomActionLoading] = useState(false);
  const [headroomActionError, setHeadroomActionError] = useState("");
  const [headroomDiagnostic, setHeadroomDiagnostic] = useState(null);
  const [headroomExtras, setHeadroomExtras] = useState({
    version: null,
    extras: { code: false, ml: false },
    available: ["code", "ml"],
    loading: false
  });
  const [extrasActionLoading, setExtrasActionLoading] = useState(false);
  const [extrasActionError, setExtrasActionError] = useState("");
  const [extrasDiagnostic, setExtrasDiagnostic] = useState(null);
  const [cavemanEnabled, setCavemanEnabled] = useState(false);
  const [cavemanLevel, setCavemanLevel] = useState("full");
  const [ponytailEnabled, setPonytailEnabled] = useState(false);
  const [ponytailLevel, setPonytailLevel] = useState("full");
  const [customPromptEnabled, setCustomPromptEnabled] = useState(false);
  const [customPrompt, setCustomPrompt] = useState("");
  const acceptedPrompt = useRef("");
  const [locale, setLocale] = useState("en");

  const { copied, copy } = useCopyToClipboard();
  const { confirmPassword, prompt: reauth } = usePasswordPrompt();

  useEffect(() => {
    setLocale(getCurrentLocale());
    return onLocaleChange(() => setLocale(getCurrentLocale()));
  }, []);

  // Changing the interface language must not overwrite the saved compression
  // policy. Keep the current level selectable until the user chooses another.
  const visibleCavemanLevels = CAVEMAN_LEVELS.filter((level) =>
    !level.wenyan || WENYAN_LOCALES.includes(locale) || level.id === cavemanLevel
  );

  /** Settings controls show accepted values. Per-field pending locks and retryable failures prevent rejected writes appearing saved. */
  const saveSetting = async (patch, confirm = () => {}, reject = () => {}) => {
    const key = Object.keys(patch)[0];
    if (pendingSettings.current.has(key)) return false;
    pendingSettings.current.add(key);
    retrySettings.current[key] = () => saveSetting(patch, confirm, reject);
    setSettingWrites((current) => ({ ...current, [key]: { pending: true, error: "" } }));
    try {
      const response = await requestSettings({
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch), confirmPassword,
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || `Settings update rejected (${response.status})`);
      }
      confirm();
      delete retrySettings.current[key];
      // Leave pending actions and errors visible, with one recent confirmation.
      setSettingWrites((current) => ({
        ...Object.fromEntries(Object.entries(current).filter(([, state]) => !state.saved)),
        [key]: { pending: false, error: "", saved: true },
      }));
      return true;
    } catch (failure) {
      reject();
      setSettingWrites((current) => ({ ...current, [key]: { pending: false, error: failure.message || "Network unavailable" } }));
      return false;
    } finally { pendingSettings.current.delete(key); }
  };
  const handleClaudeCacheTtl = (value) => {
    if (pendingSettings.current.has("claudeCacheTtl")) return false;
    const group = claudeCacheFocusGroup.current;
    claudeCacheFocusTarget.current = group?.contains(document.activeElement)
      ? group.querySelectorAll('[role="radio"]')[value === "1h" ? 2 : 1]
      : null;
    return saveSetting({ claudeCacheTtl: value }, () => setClaudeCacheTtl(value));
  };
  const retryClaudeCacheTtl = (event) => {
    // The retry button disappears on submit. Move focus before it unmounts.
    if (document.activeElement === event.currentTarget && claudeCacheFocusTarget.current) {
      claudeCacheFocusGroup.current?.focus();
    }
    return retrySettings.current.claudeCacheTtl?.();
  };
  const handleRtkEnabled = (value) => saveSetting({ rtkEnabled: value }, () => setRtkEnabledState(value));
  const handleCavemanEnabled = (value) => saveSetting({ cavemanEnabled: value }, () => setCavemanEnabled(value));
  const handleHeadroomEnabled = (value) => {
    const nextUrl = acceptedHeadroomUrl.current;
    return saveSetting({ headroomEnabled: value, headroomUrl: nextUrl }, () => setHeadroomEnabled(value));
  };
  const handleHeadroomUrlBlur = () => {
    const next = headroomUrl.trim() || "http://localhost:8787";
    if (next === acceptedHeadroomUrl.current) {
      setHeadroomUrl(next);
      return;
    }
    return saveSetting({ headroomUrl: next }, () => {
      acceptedHeadroomUrl.current = next; setHeadroomUrl(next); refreshHeadroomStatus();
    }, () => setHeadroomUrl(acceptedHeadroomUrl.current));
  };
  const handleHeadroomTimeoutBlur = () => {
    const value = headroomTimeoutInputValue;
    const n = Number(value);
    if (value !== "" && Number.isSafeInteger(n) && n >= 1000 && n <= 120000) {
      if (value === headroomTimeoutMs) return;
      return saveSetting({ headroomTimeoutMs: n }, () => {
        setHeadroomTimeoutMs(value);
        setHeadroomTimeoutInputValue(value);
      }, () => setHeadroomTimeoutInputValue(headroomTimeoutMs));
    }
    setHeadroomTimeoutInputValue(headroomTimeoutMs);
    if (value !== "") setHeadroomTimeoutError("Use a whole number from 1000 to 120000.");
  };

  const refreshHeadroomStatus = useCallback(async () => {
    setHeadroomActionError("");
    setHeadroomStatus((s) => ({ ...s, loading: true }));
    try {
      const { ok, data } = await readHeadroomReport("/api/headroom/status");
      // GET /status is a REPORT, not an action: a 200 carrying a diagnostic
      // (NOT_INSTALLED being the common one) still has a valid payload. Zeroing
      // the state here made an installed-and-running proxy read as "not
      // installed" and hid the very panel that offers the repair. The rule lives
      // in reportFetchOutcome so it is unit-tested rather than implied.
      const outcome = reportFetchOutcome(ok, data);
      setHeadroomDiagnostic(outcome.diagnostic);
      if (outcome.resetState) {
        setHeadroomStatus({ installed: false, running: false, python: null, loading: false });
        return;
      }
      setHeadroomStatus({ ...data, loading: false });
      // Load extras even when nothing is installed: that payload carries the
      // provenance and the external-install note, and it is what the install
      // action renders from. Returning early left a dead end on a fresh host.
      const { ok: extrasOk, data: extras } = await readHeadroomReport("/api/headroom/extras");
      if (!extrasOk) {
        setExtrasDiagnostic(extras.diagnostic || null);
        setHeadroomExtras((current) => ({ ...current, loading: false }));
        return;
      }
      setExtrasDiagnostic(extras.diagnostic || null);
      setHeadroomExtras((current) => ({
        ...current,
        installed: extras.installed ?? false,
        version: extras.version ?? null,
        extras: extras.extras || { code: false, ml: false },
        available: extras.available || ["code", "ml"],
        source: extras.source,
        externalInstall: extras.externalInstall,
        loading: false
      }));
    } catch (error) {
      setHeadroomActionError(error.message || "Unable to reach the Headroom service");
      setHeadroomStatus({ installed: false, running: false, python: null, loading: false });
    }
  }, []);

  // Action POSTs go through postActionReport: a rejected malformed body shows the fixed label,
  // while a rejected JSON `null` still surfaces its property-access TypeError.
  const handleHeadroomStart = useCallback(async () => {
    setHeadroomActionError("");
    setHeadroomDiagnostic(null);
    setHeadroomActionLoading(true);
    try {
      const { ok, data } = await postActionReport("/api/headroom/start");
      if (!ok || data?.diagnostic) {
        setHeadroomDiagnostic(data.diagnostic || null);
        if (!data.diagnostic) setHeadroomActionError(data.error || "Failed to start proxy");
        return;
      }
      await refreshHeadroomStatus();
    } catch (error) {
      setHeadroomActionError(error.message);
    } finally {
      setHeadroomActionLoading(false);
    }
  }, [refreshHeadroomStatus]);

  const handleHeadroomStop = useCallback(async () => {
    setHeadroomActionError("");
    setHeadroomDiagnostic(null);
    setHeadroomActionLoading(true);
    try {
      const { ok, data } = await postActionReport("/api/headroom/stop");
      if (!ok || data?.diagnostic) {
        setHeadroomDiagnostic(data.diagnostic || null);
        if (!data.diagnostic) setHeadroomActionError(data.error || "Failed to stop proxy");
        return;
      }
      await refreshHeadroomStatus();
    } catch (error) {
      setHeadroomActionError(error.message);
    } finally {
      setHeadroomActionLoading(false);
    }
  }, [refreshHeadroomStatus]);

  const handleInstallExtras = useCallback(async () => {
    setExtrasActionLoading(true);
    setExtrasActionError("");
    setExtrasDiagnostic(null);
    try {
      const { ok, data } = await postActionReport("/api/headroom/extras", { extras: ["code", "ml"] });
      if (!ok || data?.diagnostic) {
        setExtrasDiagnostic(data.diagnostic || null);
        if (!data.diagnostic) setExtrasActionError(data.error || "Install failed");
        return;
      }
      await refreshHeadroomStatus();
    } catch (error) {
      setExtrasActionError(error.message);
    } finally {
      setExtrasActionLoading(false);
    }
  }, [refreshHeadroomStatus]);

  const handleCavemanLevel = (level) => saveSetting({ cavemanLevel: level }, () => setCavemanLevel(level));
  const handlePonytailEnabled = (value) => saveSetting({ ponytailEnabled: value }, () => setPonytailEnabled(value));
  const handlePonytailLevel = (level) => saveSetting({ ponytailLevel: level }, () => setPonytailLevel(level));
  const handleCustomPromptEnabled = (value) => saveSetting({ customPromptEnabled: value }, () => setCustomPromptEnabled(value));
  const handleCustomPromptBlur = () => {
    if (customPrompt === acceptedPrompt.current) return;
    return saveSetting({ customPrompt }, () => {
      acceptedPrompt.current = customPrompt;
      setCustomPrompt(customPrompt);
    });
  };

  // Status refreshes are diagnostic only; saved settings own the editable draft.
  // A slower status response must not overwrite input typed after settings load.
  const refreshPxpipeStatus = useCallback(async () => {
    setPxpipeStatus((s) => ({ ...s, loading: true, error: null }));
    const data = await fetchPxpipeStatus();
    setPxpipeStatus(data);
  }, []);

  const runPxpipeHealth = useCallback(async () => {
    try {
      // A rejected probe still renders its parsed payload; unparseable bodies and transport errors do not.
      setPxpipeHealth(await api.post("/api/pxpipe/health", undefined, { defaultHeaders: false, strictJson: true, parseEmptyJson: true }));
    } catch (e) {
      setPxpipeHealth(Object.hasOwn(e, "body") ? e.body : { healthy: false, checks: [], error: e.message });
    }
  }, []);

  /**
   * Pull recent PXPIPE transform events and surface the distinct models that
   * were rejected as "unsupported_model" (not in the allowlist). These become
   * one-click quick-add suggestions so the operator doesn't have to hand-copy
   * model ids out of the History table.
   */
  const refreshPxpipeBlockedModels = useCallback(async () => {
    try {
      // A rejected read leaves the suggestions alone without reading its body.
      const data = await api.get("/api/pxpipe/logs?limit=200", { headers: { "Cache-Control": "no-store" }, defaultHeaders: false, skipErrorBody: true, strictJson: true, parseEmptyJson: true });
      const events = Array.isArray(data?.events) ? data.events : [];
      const seen = new Set();
      const blocked = [];
      for (const ev of events) {
        if (ev?.reason !== "unsupported_model" || !isString(ev.model) || !ev.model.trim()) continue;
        const id = ev.model.trim();
        if (seen.has(id)) continue;
        seen.add(id);
        blocked.push(id);
      }
      setPxpipeBlockedModels(blocked);
    } catch {

      /* non-fatal: quick-add suggestions are best-effort */}
  }, []);

  const pxpipeAction = useCallback(async (endpoint) => {
    setPxpipeActionError("");
    setPxpipeActionLoading(true);
    try {
      const { ok, data } = await postActionReport(`/api/pxpipe/${endpoint}`);
      if (!ok) throw new Error(data.error || `PXPIPE ${endpoint} failed`);
      await refreshPxpipeStatus();
      await runPxpipeHealth();
    } catch (e) {
      setPxpipeActionError(e.message);
    } finally {
      setPxpipeActionLoading(false);
    }
  }, [refreshPxpipeStatus, runPxpipeHealth]);

  const handlePxpipeEnabled = (value) => saveSetting({ pxpipeEnabled: value }, () => setPxpipeEnabled(value));

  const handlePxpipeMinChars = (value) => {
    setPxpipeInputValue(value);
    setPxpipeMinCharsError("");
  };

  /** Persist pxpipeMinChars on blur; show inline error on invalid input. */
  const handlePxpipeMinCharsBlur = (event) => {
    // Read the native field value to avoid racing React state scheduling after input.
    const value = event.currentTarget.value;
    if (value === "") {
      setPxpipeInputValue(pxpipeMinChars);
      return;
    }
    const n = Number(value);
    if (Number.isSafeInteger(n) && n > 0) {
      setPxpipeMinCharsError("");
      if (value === pxpipeMinChars) return;
      saveSetting({ pxpipeMinChars: n }, () => {
        setPxpipeMinChars(value);
        setPxpipeInputValue(value);
      }, () => setPxpipeInputValue(pxpipeMinChars));
    } else {
      setPxpipeInputValue(pxpipeMinChars);
      setPxpipeMinCharsError("Must be a positive whole number");
    }
  };

  /** Persist a new allowlist (dedup, trim) and keep array + input string in sync. */
  const persistPxpipeAllowedModels = (nextArray) => {
    const cleaned = Array.from(new Set(nextArray.map((m) => m.trim()).filter(Boolean)));
    if (cleaned.length === pxpipeAllowedModels.length && cleaned.every((model, index) => model === pxpipeAllowedModels[index])) {
      setPxpipeAllowedModelsInputValue(cleaned.join(", "));
      return;
    }
    saveSetting({ pxpipeAllowedModels: cleaned }, () => { setPxpipeAllowedModels(cleaned); setPxpipeAllowedModelsInputValue(cleaned.join(", ")); }, () => setPxpipeAllowedModelsInputValue(pxpipeAllowedModels.join(", ")));
  };

  /** Persist pxpipeAllowedModels on blur; normalize to string array. */
  const handlePxpipeAllowedModelsBlur = () => {
    persistPxpipeAllowedModels(pxpipeAllowedModelsInputValue.split(","));
  };

  const handlePxpipeAllowedModelsChange = (value) => {
    setPxpipeAllowedModelsInputValue(value);
  };

  const addPxpipeAllowedModel = (modelId) => {
    if (!modelId || pxpipeAllowedModels.includes(modelId)) return;
    persistPxpipeAllowedModels([...pxpipeAllowedModels, modelId]);
  };

  const removePxpipeAllowedModel = (modelId) => {
    persistPxpipeAllowedModels(pxpipeAllowedModels.filter((m) => m !== modelId));
  };
  const handlePxpipeTimeoutBlur = (event) => {
    // Read the native field value to avoid racing React state scheduling after input.
    const value = event.currentTarget.value;
    if (value === "") {
      setPxpipeTimeoutInputValue(pxpipeTimeoutMs);
      return;
    }
    const n = Number(value);
    if (Number.isSafeInteger(n) && n >= 1000 && n <= 120000) {
      setPxpipeTimeoutError("");
      if (value === pxpipeTimeoutMs) return;
      saveSetting({ pxpipeTimeoutMs: n }, () => {
        setPxpipeTimeoutMs(value);
        setPxpipeTimeoutInputValue(value);
      }, () => setPxpipeTimeoutInputValue(pxpipeTimeoutMs));
    } else {
      setPxpipeTimeoutInputValue(pxpipeTimeoutMs);
      setPxpipeTimeoutError("Must be a whole number 1000–120000");
    }
  };

  const loadSettings = useCallback(async () => {
    setSettingsStatus("loading");
    try {
      const res = await requestSettings();
      if (!res.ok) throw new Error("Settings unavailable");
      const data = await res.json();
      setRtkEnabledState(data.rtkEnabled !== false);
      setClaudeCacheTtl(data.claudeCacheTtl === undefined ? "environment" : String(data.claudeCacheTtl ?? "").trim().toLowerCase() === "1h" ? "1h" : "5m");
      setHeadroomEnabled(!!data.headroomEnabled);
      acceptedHeadroomUrl.current = data.headroomUrl || "http://localhost:8787";
      setHeadroomUrl(acceptedHeadroomUrl.current);
      setHeadroomTimeoutMs(String(data.headroomTimeoutMs ?? 15000));
      setHeadroomTimeoutInputValue(String(data.headroomTimeoutMs ?? 15000));
      setCavemanEnabled(!!data.cavemanEnabled);
      setCavemanLevel(data.cavemanLevel || "full");
      setPonytailEnabled(!!data.ponytailEnabled);
      setPonytailLevel(data.ponytailLevel || "full");
      setCustomPromptEnabled(!!data.customPromptEnabled);
      acceptedPrompt.current = data.customPrompt || "";
      setCustomPrompt(acceptedPrompt.current);
      setPxpipeEnabled(!!data.pxpipeEnabled);
      setPxpipeMinChars(String(data.pxpipeMinChars ?? 25000));
      setPxpipeInputValue(String(data.pxpipeMinChars ?? 25000));
      setPxpipeTimeoutMs(String(data.pxpipeTimeoutMs ?? 15000));
      setPxpipeTimeoutInputValue(String(data.pxpipeTimeoutMs ?? 15000));
      const allowed = Array.isArray(data.pxpipeAllowedModels) ? data.pxpipeAllowedModels.filter(isString) : [];
      setPxpipeAllowedModels(allowed);
      setPxpipeAllowedModelsInputValue(allowed.join(", "));
      // Matching an SSR default does not mean settings have hydrated.
      // Mount editable controls only after this request's values are applied.
      setSettingsStatus("ready");
      refreshPxpipeStatus();
      refreshPxpipeBlockedModels();
    } catch {
      setSettingsStatus("error");
    }
  }, [refreshPxpipeStatus, refreshPxpipeBlockedModels]);

  useEffect(() => {
    if (view === "overview") return;
    refreshHeadroomStatus();
    loadSettings();
  }, [view, refreshHeadroomStatus, loadSettings]);

  const headroomRunning = !!headroomStatus.running;
  const headroomStatusLabel = headroomStatus.loading ?
  "Checking…" :
  headroomRunning ?
  "Running" :
  headroomStatus.localUrl !== false && !headroomStatus.installed ?
  "Not installed" :
  headroomStatus.localUrl !== false ?
  "Stopped" :
  "External";
  const headroomLocalUrl = headroomStatus.localUrl !== false;
  const headroomCanStart = !!headroomStatus.canStart;
  const headroomManaged =
  headroomLocalUrl && !!headroomStatus.managedPid;
  const pxpipeStatusView = getPxpipeStatusView(pxpipeStatus, pxpipeHealth);
  const pxpipeStatusLabel = pxpipeStatusView.label;

  const headroomTone = headroomRunning ? "success" : headroomStatus.loading ? "neutral" : "warning";
  const pxpipeTone = pxpipeHealth?.healthy || pxpipeStatus.running ? "success" : pxpipeStatusView.dependencyMissing || pxpipeStatusView.error ? "warning" : "neutral";
  if (view === "overview") return <div className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-4"><TokenSaverOverview /><PxpipeClient embedded /></div>;
  if (settingsStatus !== "ready") return (
    <div className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-4">
      <PageHeader icon="savings" title="Token Saver settings" subtitle="Choose which changes to apply to outgoing requests." />
      <p role={settingsStatus === "error" ? "alert" : "status"} className="text-[13px] text-dd-muted">
        {settingsStatus === "error" ? "Unable to load settings." : "Loading settings…"}
      </p>
      {settingsStatus === "error" && <Button icon="refresh" size="sm" className="self-start" onClick={loadSettings}>Retry settings</Button>}
    </div>
  );
  const settingLabels = { claudeCacheTtl: "Claude cache lifetime", rtkEnabled: "RTK", cavemanEnabled: "Caveman", cavemanLevel: "Caveman level", ponytailEnabled: "Ponytail", ponytailLevel: "Ponytail level", customPromptEnabled: "Custom system prompt", customPrompt: "Custom prompt text", headroomEnabled: "Headroom", headroomUrl: "Headroom URL", headroomTimeoutMs: "Headroom timeout", pxpipeEnabled: "PXPIPE", pxpipeMinChars: "Minimum chars", pxpipeAllowedModels: "Allowed models", pxpipeTimeoutMs: "PXPIPE timeout" };
  const suggestions = pxpipeBlockedModels.filter((model) => !pxpipeAllowedModels.includes(model));
  const modelCount = pxpipeAllowedModels.length;
  const linkStyle = "inline-flex min-h-dd-control-sm items-center gap-1 rounded-dd px-2 text-[13px] font-medium text-dd-accent hover:bg-dd-accent-soft";
  const sourceStyle = "text-dd-accent underline underline-offset-2";
  const cacheOptions = [
    { value: "environment", label: "Environment default", disabled: true },
    { value: "5m", label: "5 minutes" },
    { value: "1h", label: "1 hour" },
  ];

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-4">
      <PageHeader icon="savings" title="Token Saver settings" subtitle="Changes save as you edit. Test a request before enabling a saver."
        actions={<Link href="/dashboard/compression-studio" className={linkStyle}>Test Savers</Link>} />
      <div className="space-y-2 empty:hidden" aria-label="Settings save status" role="group"
        aria-busy={Object.values(settingWrites).some((state) => state.pending)}>
        {Object.entries(settingWrites).map(([key, state]) => (
          <div key={key} role={state.error ? "alert" : "status"}
            className={`flex flex-wrap items-center justify-between gap-2 text-xs ${state.error ? "text-dd-danger" : "text-dd-muted"}`}>
            <span>{settingLabels[key]}: {state.pending ? "Saving…" : state.error ? `Not saved. ${state.error}` : "Saved"}</span>
            {state.error && (
              <Button size="sm" icon="refresh" variant="secondary"
                onClick={(event) => key === "claudeCacheTtl" ? retryClaudeCacheTtl(event) : retrySettings.current[key]?.()}>
                Retry {settingLabels[key]}
              </Button>
            )}
          </div>
        ))}
      </div>

      <Card padding="sm" id="claude-cache">
        <div ref={holdClaudeCacheFocus} tabIndex={-1} className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 className="text-sm font-semibold text-dd-text">Claude prompt cache lifetime</h2>
          <SegmentedControl aria-label="Claude prompt cache lifetime" aria-busy={claudeCachePending}
            disabled={claudeCachePending} options={cacheOptions} value={claudeCacheTtl} onChange={handleClaudeCacheTtl} size="sm" />
        </div>
        <Disclosure title="Cache rules" icon="info">
          <p className="text-xs text-dd-muted">
            This controls conversation messages. System and tool entries stay cached for an hour.
            The environment default is 5 minutes unless <code>CLAUDE_CACHE_TTL</code> is set to <code>1h</code>.
          </p>
        </Disclosure>
      </Card>

      <Card padding={false} id="rtk">
        <CardHeader icon="bolt" title="Text and context compression" />
        <CardContent className="divide-y divide-dd-border-subtle">
          <div className="pb-3">
            <Toggle label={<span>Compress tool output <a href="https://github.com/rtk-ai/rtk" target="_blank" rel="noreferrer" className={sourceStyle}>(RTK)</a></span>}
              description="Shorten supported tool results, including Git output, directory listings and logs."
              checked={rtkEnabled} disabled={settingWrites.rtkEnabled?.pending} onChange={handleRtkEnabled} aria-label="Enable RTK" />
          </div>

          <div className="space-y-2 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="text-[13px] font-medium text-dd-text">
                    Compress context <a href="https://github.com/chopratejas/headroom" target="_blank" rel="noreferrer" className={sourceStyle}>(Headroom)</a>
                  </p>
                  <Badge tone={headroomTone} size="sm">{headroomStatusLabel}</Badge>
                  <Button type="button" size="sm" variant="secondary" onClick={() => setShowHeadroomInstallModal(true)}>
                    {headroomRunning ? "Manage" : "Setup"}
                  </Button>
                  <Link href="/dashboard/headroom" className={linkStyle}>View activity</Link>
                </div>
                <p className="mt-1 text-xs text-dd-muted">Send context through the Headroom proxy before routing to the model.</p>
              </div>
              <Toggle checked={headroomEnabled} disabled={settingWrites.headroomEnabled?.pending || settingWrites.headroomUrl?.pending}
                onChange={handleHeadroomEnabled} aria-label="Enable Headroom" />
            </div>
            {headroomDiagnostic && <SetupDiagnosticCard diagnostic={headroomDiagnostic} onRetry={refreshHeadroomStatus} />}
            {headroomStatus.installed && (
              <Disclosure title="Headroom extras" icon="extension" summary={formatExtrasSummary(headroomExtras.extras)}>
                <div className="space-y-2 text-xs text-dd-muted">
                  <p>Source: {sourceLabel(headroomStatus.source || headroomExtras.source || null)}{headroomExtras.version ? ` · v${headroomExtras.version}` : ""}</p>
                  {shouldShowExternalInstallNote(headroomExtras) && (
                    <div>
                      {externalInstallNote(headroomExtras.externalInstall)}
                      {headroomExtras.externalInstall?.uninstallCommand ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <code className="break-all rounded-dd bg-dd-surface-2 px-1 py-0.5 text-dd-text">{headroomExtras.externalInstall.uninstallCommand}</code>
                          <Button size="sm" variant="ghost" onClick={() => copy(headroomExtras.externalInstall.uninstallCommand, "external-install-uninstall")}>
                            {copied === "external-install-uninstall" ? "Copied" : "Copy"}
                          </Button>
                        </div>
                      ) : <span className="ms-1">Remove it with the installer tool manager.</span>}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button onClick={handleInstallExtras} loading={extrasActionLoading} size="sm">
                      {installActionLabel({ installed: headroomStatus.installed, extras: headroomExtras.extras })}
                    </Button>
                    <span>ML downloads PyTorch and may take several minutes.</span>
                  </div>
                </div>
              </Disclosure>
            )}
            {extrasDiagnostic ? <SetupDiagnosticCard diagnostic={extrasDiagnostic} onRetry={refreshHeadroomStatus} />
              : extrasActionError ? <p role="alert" className="text-xs text-dd-danger">{extrasActionError}</p> : null}
          </div>

          <div className="space-y-2 py-3">
            <Toggle label={<span>Compress LLM output <a href="https://github.com/JuliusBrussee/caveman" target="_blank" rel="noreferrer" className={sourceStyle}>(Caveman)</a></span>}
              description="Ask for terse responses using a system instruction." checked={cavemanEnabled}
              disabled={settingWrites.cavemanEnabled?.pending} onChange={handleCavemanEnabled} aria-label="Enable Caveman" />
            {cavemanEnabled && (
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <SegmentedControl aria-label="Caveman level" disabled={settingWrites.cavemanLevel?.pending}
                  options={visibleCavemanLevels.map((level) => ({ value: level.id, label: level.label }))}
                  value={cavemanLevel} onChange={handleCavemanLevel} size="sm" />
                <p className="text-xs text-dd-muted">{cavemanLevel === "wenyan" ? "Classical Chinese" : CAVEMAN_LEVELS.find((level) => level.id === cavemanLevel)?.desc}</p>
              </div>
            )}
            <CavemanOutputPreview level={cavemanLevel} enabled={cavemanEnabled} />
          </div>

          <div className="space-y-2 py-3">
            <Toggle label={<span>Minimal code <a href="https://github.com/DietrichGebert/ponytail" target="_blank" rel="noreferrer" className={sourceStyle}>(Ponytail)</a></span>}
              description="Favor the standard library and smaller code changes." checked={ponytailEnabled}
              disabled={settingWrites.ponytailEnabled?.pending} onChange={handlePonytailEnabled} aria-label="Enable Ponytail" />
            {ponytailEnabled && (
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <SegmentedControl aria-label="Ponytail level" disabled={settingWrites.ponytailLevel?.pending}
                  options={PONYTAIL_LEVELS.map((level) => ({ value: level.id, label: level.label }))}
                  value={ponytailLevel} onChange={handlePonytailLevel} size="sm" />
                <p className="text-xs text-dd-muted">{PONYTAIL_LEVELS.find((level) => level.id === ponytailLevel)?.desc}</p>
              </div>
            )}
          </div>

          <div className="space-y-2 pt-3">
            <Toggle label="Custom system prompt" description="Append an instruction to every request, independently of other savers."
              checked={customPromptEnabled} disabled={settingWrites.customPromptEnabled?.pending}
              onChange={handleCustomPromptEnabled} aria-label="Enable custom system prompt" />
            {customPromptEnabled && (
              <div className="space-y-1">
                <label htmlFor="custom-prompt" className="block text-xs font-medium text-dd-text">Custom system prompt</label>
                <textarea id="custom-prompt" disabled={settingWrites.customPrompt?.pending} value={customPrompt}
                  maxLength={MAX_CUSTOM_PROMPT_CHARS} onChange={(event) => setCustomPrompt(event.target.value)}
                  onBlur={handleCustomPromptBlur} rows={3} placeholder="e.g. Prefer editing existing files over creating new ones."
                  className="w-full rounded-dd border border-dd-border bg-transparent p-2 text-[13px] text-dd-text outline-none focus-visible:shadow-dd-focus" />
                <div className="flex flex-wrap items-start justify-between gap-2 text-xs text-dd-muted">
                  <p>Sent as written to every provider and model. An empty prompt adds nothing.</p>
                  <span aria-live="polite">{customPrompt.length}/{MAX_CUSTOM_PROMPT_CHARS}</span>
                </div>
                {settingWrites.customPrompt?.error && <p role="alert" className="text-xs text-dd-danger">Could not save the custom prompt. Try again.</p>}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card padding={false} id="pxpipe">
        <CardHeader icon="image" title="PXPIPE" actions={<Link href="/dashboard/pxpipe" className={linkStyle}>View activity</Link>} />
        <CardContent className="space-y-3">
          <Toggle label="Compress bulky Claude context into images"
            description="Render large text blocks as PNGs for vision-capable models. Failed conversions pass through unchanged."
            checked={pxpipeEnabled} disabled={pxpipeStatusView.dependencyMissing || settingWrites.pxpipeEnabled?.pending}
            onChange={handlePxpipeEnabled} aria-label="Enable PXPIPE" />
          <div className="flex flex-wrap items-center gap-2">
            <StatusDot tone={pxpipeTone} label={`${pxpipeStatusLabel}${pxpipeStatus.version ? ` · v${pxpipeStatus.version}` : ""}`} />
            {pxpipeStatusView.error ? <p role="alert" className="text-xs text-dd-warning">PXPIPE status unavailable: {pxpipeStatusView.error}</p>
              : pxpipeStatusView.dependencyMissing ? <p role="alert" className="text-xs text-dd-warning">PXPIPE dependency missing. Reinstall the application to restore it.</p>
              : !pxpipeStatus.loading && <Button variant="secondary" size="sm" loading={pxpipeActionLoading}
                  onClick={() => pxpipeAction(pxpipeStatus.running ? "stop" : "start")}>{pxpipeStatus.running ? "Stop" : "Start"}</Button>}
            {pxpipeStatus.installed && (
              <Button variant="secondary" size="sm" disabled={pxpipeActionLoading || pxpipeStatus.loading} onClick={() => pxpipeAction("restart")}>Restart</Button>
            )}
            <Button variant="ghost" size="sm" icon="refresh" loading={pxpipeStatus.loading} disabled={pxpipeActionLoading}
              onClick={() => { refreshPxpipeStatus(); runPxpipeHealth(); }}>Recheck</Button>
            {pxpipeHealth && <Badge tone={pxpipeHealth.healthy ? "success" : "warning"}>Health: {pxpipeHealth.healthy ? "OK" : pxpipeHealth.error || "Unhealthy"}</Badge>}
          </div>
          {pxpipeActionError && <p role="alert" className="text-xs text-dd-danger">{pxpipeActionError}</p>}
          <Disclosure title="Threshold and allowed models" icon="tune" defaultOpen={pxpipeEnabled}
            className="border-t border-dd-border-subtle"
            summary={`${pxpipeMinChars} chars · ${modelCount ? `${modelCount} allowed` : "Default models"}${suggestions.length ? ` · ${suggestions.length} blocked` : ""}`}>
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Input label="Minimum chars" disabled={settingWrites.pxpipeMinChars?.pending} type="number"
                  min="1" step="1" value={pxpipeInputValue} onChange={(event) => handlePxpipeMinChars(event.target.value)}
                  onBlur={handlePxpipeMinCharsBlur} error={pxpipeMinCharsError} />
                <Input label="Timeout (ms)" type="number" min="1000" max="120000" step="1"
                  disabled={settingWrites.pxpipeTimeoutMs?.pending} value={pxpipeTimeoutInputValue}
                  onChange={(event) => { setPxpipeTimeoutInputValue(event.target.value); setPxpipeTimeoutError(""); }}
                  onBlur={handlePxpipeTimeoutBlur} error={pxpipeTimeoutError} />
              </div>
              <Input label="Allowed models" disabled={settingWrites.pxpipeAllowedModels?.pending}
                hint="Comma-separated model IDs. Leave blank for the built-in defaults."
                value={pxpipeAllowedModelsInputValue} onChange={(event) => handlePxpipeAllowedModelsChange(event.target.value)}
                onBlur={handlePxpipeAllowedModelsBlur} placeholder="claude-fable-5, blackboxai/anthropic/claude-fable-5" />
              {modelCount > 0 && (
                <div className="flex flex-wrap gap-2">
                  {pxpipeAllowedModels.map((model) => <Chip key={model} label={model} size="sm"
                    onRemove={settingWrites.pxpipeAllowedModels?.pending ? undefined : () => removePxpipeAllowedModel(model)} />)}
                </div>
              )}
              {suggestions.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs text-dd-muted">Recently blocked. Select a model to allow it.</p>
                  <div className="flex flex-wrap gap-2">
                    {suggestions.map((model) => <Chip key={model} icon="add" label={model} size="sm"
                      disabled={settingWrites.pxpipeAllowedModels?.pending} onClick={() => addPxpipeAllowedModel(model)} />)}
                  </div>
                </div>
              )}
            </div>
          </Disclosure>
        </CardContent>
      </Card>

      <Modal open={showHeadroomInstallModal} title={headroomRunning ? "Headroom" : "Setup Headroom"}
        onClose={() => setShowHeadroomInstallModal(false)}
        footer={<>
          <Button variant="secondary" size="sm" disabled={headroomStatus.loading || headroomActionLoading}
            onClick={refreshHeadroomStatus}>Recheck</Button>
          <Button size="sm" onClick={() => setShowHeadroomInstallModal(false)}>Done</Button>
        </>}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-dd-muted">Status</span>
            <Badge tone={headroomTone}>{headroomStatusLabel}</Badge>
            {headroomRunning && (
              <a href={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/headroom/proxy/dashboard`}
                target="_blank" rel="noreferrer" className={linkStyle}>Open Headroom Dashboard</a>
            )}
          </div>
          {headroomDiagnostic && <SetupDiagnosticCard diagnostic={headroomDiagnostic} onRetry={refreshHeadroomStatus} />}
          <Input label="Proxy URL" disabled={settingWrites.headroomUrl?.pending || settingWrites.headroomEnabled?.pending}
            value={headroomUrl} onChange={(event) => setHeadroomUrl(event.target.value)} onBlur={handleHeadroomUrlBlur}
            placeholder="http://localhost:8787" hint="Local proxies support Start and Stop. You can also use an external sidecar."
            error={settingWrites.headroomUrl?.error} />
          <Input label="Timeout (ms)" type="number" min="1000" max="120000" step="1" disabled={settingWrites.headroomTimeoutMs?.pending}
            value={headroomTimeoutInputValue} onChange={(event) => { setHeadroomTimeoutInputValue(event.target.value); setHeadroomTimeoutError(""); }}
            onBlur={handleHeadroomTimeoutBlur} hint="Defaults to 15000 ms." error={headroomTimeoutError || settingWrites.headroomTimeoutMs?.error} />
          {headroomManaged ? (
            <Button size="sm" variant="secondary" loading={headroomActionLoading} disabled={headroomStatus.loading || settingWrites.headroomUrl?.pending}
              onClick={handleHeadroomStop}>Stop Headroom</Button>
          ) : headroomRunning ? (
            <p className="text-[13px] text-dd-success">Headroom proxy is reachable.</p>
          ) : headroomCanStart ? (
            <Button size="sm" loading={headroomActionLoading} disabled={headroomStatus.loading || settingWrites.headroomUrl?.pending}
              onClick={handleHeadroomStart}>Start Headroom</Button>
          ) : !headroomLocalUrl ? (
            <p className="text-[13px] text-dd-warning">Start Headroom at the configured URL, then recheck.</p>
          ) : !headroomStatus.python ? (
            <p className="text-[13px] text-dd-warning">Python ≥ 3.10 required for managed local mode.</p>
          ) : <p className="text-[13px] text-dd-muted">Start Headroom to create the managed environment.</p>}
          {!headroomDiagnostic && headroomActionError && <p role="alert" className="text-xs text-dd-danger">{headroomActionError}</p>}
        </div>
      </Modal>
      <ReauthDialog prompt={reauth} />
    </div>
  );
}
