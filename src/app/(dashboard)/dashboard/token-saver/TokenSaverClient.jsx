"use client";

import { requestSettings } from "@/store/settingsStore";
import api from "@/shared/utils/api";

import { useState, useEffect, useCallback, useRef } from "react";
import Button from "@/shared/ui/components/Button.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import { Card } from "@/shared/ui/components/Card.jsx";
import { Chip } from "@/shared/ui/components/Chip.jsx";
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
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";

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

/** Incumbent client. `TokenSaverRoute` passes `v5` and renders the V5 dashboard instead for the monitoring view. */
export default function TokenSaverClient({ view = "overview", v5 = false }) {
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
  const [customPromptError, setCustomPromptError] = useState("");
  const [locale, setLocale] = useState("en");

  const { copied, copy } = useCopyToClipboard();
  const { confirmPassword, prompt: reauth } = usePasswordPrompt();

  useEffect(() => {
    setLocale(getCurrentLocale());
    return onLocaleChange(() => setLocale(getCurrentLocale()));
  }, []);

  const isWenyanLocale = WENYAN_LOCALES.includes(locale);
  const visibleCavemanLevels = isWenyanLocale ?
  CAVEMAN_LEVELS :
  CAVEMAN_LEVELS.filter((lvl) => !lvl.wenyan);

  useEffect(() => {
    const current = CAVEMAN_LEVELS.find((lvl) => lvl.id === cavemanLevel);
    if (settingsStatus === "ready" && current?.wenyan && !isWenyanLocale) {
      saveSetting({ cavemanLevel: "ultra" }, () => setCavemanLevel("ultra"));
    }
  }, [isWenyanLocale, cavemanLevel, settingsStatus]);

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
      setSettingWrites((current) => ({ ...current, [key]: { pending: false, error: "", saved: true } }));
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
    return saveSetting({ headroomUrl: next }, () => {
      acceptedHeadroomUrl.current = next; setHeadroomUrl(next); refreshHeadroomStatus();
    }, () => setHeadroomUrl(acceptedHeadroomUrl.current));
  };
  const handleHeadroomTimeoutBlur = () => {
    const value = headroomTimeoutInputValue;
    const n = Number(value);
    if (value !== "" && Number.isSafeInteger(n) && n >= 1000 && n <= 120000) {
      return saveSetting({ headroomTimeoutMs: n }, () => setHeadroomTimeoutMs(value), () => setHeadroomTimeoutInputValue(headroomTimeoutMs));
    }
    setHeadroomTimeoutInputValue(headroomTimeoutMs);
  };

  const refreshHeadroomStatus = useCallback(async () => {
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
  const handleCustomPromptBlur = async () => {
    const saved = await saveSetting({ customPrompt });
    setCustomPromptError(saved ? "" : "Could not save the custom prompt. Try again.");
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
        if (ev?.reason !== "unsupported_model" || !ev?.model) continue;
        const id = ev.model;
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
      saveSetting({ pxpipeMinChars: n }, () => setPxpipeMinChars(value), () => setPxpipeInputValue(pxpipeMinChars));
    } else {
      setPxpipeInputValue(pxpipeMinChars);
      setPxpipeMinCharsError("Must be a positive whole number");
    }
  };

  /** Persist a new allowlist (dedup, trim) and keep array + input string in sync. */
  const persistPxpipeAllowedModels = (nextArray) => {
    const cleaned = Array.from(new Set(nextArray.map((m) => m.trim()).filter(Boolean)));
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
      saveSetting({ pxpipeTimeoutMs: n }, () => setPxpipeTimeoutMs(value), () => setPxpipeTimeoutInputValue(pxpipeTimeoutMs));
    } else {
      setPxpipeTimeoutInputValue(pxpipeTimeoutMs);
      setPxpipeTimeoutError("Must be a whole number 1000–120000");
    }
  };

  useEffect(() => {
    refreshHeadroomStatus();
    const loadSettings = async () => {
      try {
        const res = await requestSettings();
        if (!res.ok) {
          setSettingsStatus("error");
          return;
        }
        if (res.ok) {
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
          setCustomPrompt(data.customPrompt || "");
          setPxpipeEnabled(!!data.pxpipeEnabled);
          setPxpipeMinChars(String(data.pxpipeMinChars ?? 25000));
          setPxpipeInputValue(String(data.pxpipeMinChars ?? 25000));
          setPxpipeTimeoutMs(String(data.pxpipeTimeoutMs ?? 15000));
          setPxpipeTimeoutInputValue(String(data.pxpipeTimeoutMs ?? 15000));
          const allowed = Array.isArray(data.pxpipeAllowedModels) ? data.pxpipeAllowedModels : [];
          setPxpipeAllowedModels(allowed);
          setPxpipeAllowedModelsInputValue(allowed.join(", "));
          // Matching an SSR default does not mean settings have hydrated.
          // Mount editable controls only after this request's values are applied.
          setSettingsStatus("ready");
          refreshPxpipeStatus();
          refreshPxpipeBlockedModels();
        }
      } catch { setSettingsStatus("error"); }
    };
    loadSettings();
  }, [refreshHeadroomStatus, refreshPxpipeStatus, refreshPxpipeBlockedModels]);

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
  if (view === "overview") return <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 sm:p-6"><TokenSaverOverview /><PxpipeClient embedded /></div>;
  if (settingsStatus !== "ready") return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 sm:p-6">
      <PageHeader icon="savings" title="Token Saver settings" subtitle="Tune context and output compression without changing provider behavior." />
      <p role={settingsStatus === "error" ? "alert" : "status"} className="text-[13px] text-dd-muted">
        {settingsStatus === "error" ? "Unable to load settings. Reload this page to try again." : "Loading settings…"}
      </p>
    </div>
  );
  const settingLabels = { claudeCacheTtl: "Claude cache lifetime", rtkEnabled: "RTK", cavemanEnabled: "Caveman", cavemanLevel: "Caveman level", ponytailEnabled: "Ponytail", ponytailLevel: "Ponytail level", customPromptEnabled: "Custom system prompt", customPrompt: "Custom prompt text", headroomEnabled: "Headroom", headroomUrl: "Headroom URL", headroomTimeoutMs: "Headroom timeout", pxpipeEnabled: "PXPIPE", pxpipeMinChars: "Minimum chars", pxpipeAllowedModels: "Allowed models", pxpipeTimeoutMs: "PXPIPE timeout" };
  const settingFeedback = <div className="space-y-2" aria-label="Settings save status" {...(v5 ? { role: "group", "aria-busy": Object.values(settingWrites).some((state) => state.pending) } : {})}>{Object.entries(settingWrites).map(([key, state]) => <div key={key} role={state.error ? "alert" : "status"} className={`flex flex-wrap items-center justify-between gap-2 text-xs ${state.error ? "text-dd-danger" : "text-dd-muted"}`}><span>{settingLabels[key]}: {state.pending ? "Saving…" : state.error ? `Not saved. ${state.error}` : "Saved"}</span>{state.error ? <Button size="sm" icon="refresh" variant="secondary" onClick={(event) => key === "claudeCacheTtl" ? retryClaudeCacheTtl(event) : retrySettings.current[key]?.()}>Retry {settingLabels[key]}</Button> : null}</div>)}</div>;
  return <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 sm:p-6"><PageHeader icon="savings" title="Token Saver settings" subtitle="Tune context and output compression without changing provider behavior." />{settingFeedback}<Card padding={false} id="claude-cache"><div ref={holdClaudeCacheFocus} tabIndex={-1} className="space-y-3 p-5"><div><h2 className="text-sm font-semibold text-dd-text">Claude prompt cache lifetime</h2><p className="mt-1 text-xs text-dd-muted">Conversation cache anchors use 5 minutes or 1 hour. System and tool anchors remain 1 hour. The environment default is 5 minutes unless CLAUDE_CACHE_TTL is set to 1h.</p></div><SegmentedControl aria-label="Claude prompt cache lifetime" aria-busy={claudeCachePending} disabled={settingWrites.claudeCacheTtl?.pending} options={[{ value: "environment", label: "Environment default", disabled: true }, { value: "5m", label: "5 minutes" }, { value: "1h", label: "1 hour" }]} value={claudeCacheTtl} onChange={handleClaudeCacheTtl} size="sm" /></div></Card><Card padding={false} id="rtk"><div className="border-b border-dd-border-subtle px-5 py-4"><h2 className="flex items-center gap-2 text-sm font-semibold text-dd-text">{v5 ? <MotionIcon name="bolt" size={18} className="text-dd-accent" /> : <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-dd-accent">bolt</span>}Text and context compression</h2></div><div className="space-y-4 p-5"><Toggle label={<span>Compress tool output <a href="https://github.com/rtk-ai/rtk" target="_blank" rel="noreferrer" className="text-dd-accent underline underline-offset-2">(RTK)</a></span>} description="git/grep/ls/tree/logs → 60–90% fewer input tokens" checked={rtkEnabled} disabled={settingWrites.rtkEnabled?.pending} onChange={handleRtkEnabled} aria-label="Enable RTK" /><div className="border-t border-dd-border-subtle" /><div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="text-[13px] font-medium text-dd-text">Compress context <a href="https://github.com/chopratejas/headroom" target="_blank" rel="noreferrer" className="text-dd-accent underline underline-offset-2">(Headroom)</a></p><Badge tone={headroomTone} size="sm">{headroomStatusLabel}</Badge><a href={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/dashboard/headroom`} className="text-xs text-dd-accent underline underline-offset-2">Open full page</a><button type="button" onClick={() => setShowHeadroomInstallModal(true)} className="min-h-11 rounded-dd px-2 text-xs font-medium text-dd-accent outline-none hover:bg-dd-accent-soft focus-visible:shadow-dd-focus">{headroomRunning ? "Manage" : "Setup"}</button></div><p className="mt-1 text-xs text-dd-muted">Compress prompts via /v1/compress before routing to model.</p></div><Toggle checked={headroomEnabled} disabled={settingWrites.headroomEnabled?.pending || settingWrites.headroomUrl?.pending} onChange={handleHeadroomEnabled} aria-label="Enable Headroom" /></div>{headroomDiagnostic ? <SetupDiagnosticCard diagnostic={headroomDiagnostic} onRetry={refreshHeadroomStatus} /> : null}{headroomStatus.installed ? <div className="space-y-3 border-s-2 border-dd-border ps-4"><p className="text-xs text-dd-muted">Source: {sourceLabel(headroomStatus.source || headroomExtras.source || null)}{headroomExtras.version ? ` · v${headroomExtras.version}` : ""}</p><p className="text-xs text-dd-muted">{formatExtrasSummary(headroomExtras.extras)}</p>{shouldShowExternalInstallNote(headroomExtras) ? <p className="text-xs text-dd-muted">{externalInstallNote(headroomExtras.externalInstall)}{headroomExtras.externalInstall?.uninstallCommand ? <><code className="ms-1 break-all rounded-dd bg-dd-surface-2 px-1 py-0.5 text-dd-text">{headroomExtras.externalInstall.uninstallCommand}</code><Button size="sm" variant="ghost" className="ms-2" onClick={() => copy(headroomExtras.externalInstall.uninstallCommand, "external-install-uninstall")}>{copied === "external-install-uninstall" ? "Copied" : "Copy"}</Button></> : <span className="ms-1">Remove it with installer tool manager.</span>}</p> : null}<div className="flex flex-wrap items-center gap-2"><Button onClick={handleInstallExtras} loading={extrasActionLoading} size="sm">{installActionLabel({ installed: headroomStatus.installed, extras: headroomExtras.extras })}</Button><span className="text-xs text-dd-muted">ML downloads torch; may take several minutes.</span></div>{extrasDiagnostic ? <SetupDiagnosticCard diagnostic={extrasDiagnostic} onRetry={refreshHeadroomStatus} /> : extrasActionError ? <p role="alert" className="text-xs text-dd-danger">{extrasActionError}</p> : null}</div> : null}<div className="border-t border-dd-border-subtle" /><><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-[13px] font-medium text-dd-text">Compress LLM output <a href="https://github.com/JuliusBrussee/caveman" target="_blank" rel="noreferrer" className="text-dd-accent underline underline-offset-2">(Caveman)</a></p><p className="mt-1 text-xs text-dd-muted">Terse-style system prompt reduces output tokens.</p></div><div className="flex flex-wrap items-center gap-2">{cavemanEnabled ? <div className="flex flex-col gap-1"><SegmentedControl aria-label="Caveman level" disabled={settingWrites.cavemanLevel?.pending} options={visibleCavemanLevels.map((level) => ({ value: level.id, label: level.label }))} value={cavemanLevel} onChange={handleCavemanLevel} size="sm" /><p className="text-xs text-dd-accent">{CAVEMAN_LEVELS.find((level) => level.id === cavemanLevel)?.desc}</p></div> : null}<Toggle checked={cavemanEnabled} disabled={settingWrites.cavemanEnabled?.pending} onChange={handleCavemanEnabled} aria-label="Enable Caveman" /></div></div><CavemanOutputPreview level={cavemanLevel} enabled={cavemanEnabled} /></><div className="border-t border-dd-border-subtle" /><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-[13px] font-medium text-dd-text">Lazy senior dev <a href="https://github.com/DietrichGebert/ponytail" target="_blank" rel="noreferrer" className="text-dd-accent underline underline-offset-2">(Ponytail)</a></p><p className="mt-1 text-xs text-dd-muted">Bias model toward minimal code: YAGNI, stdlib, deletion.</p></div><div className="flex flex-wrap items-center gap-2">{ponytailEnabled ? <div className="flex flex-col gap-1"><SegmentedControl aria-label="Ponytail level" disabled={settingWrites.ponytailLevel?.pending} options={PONYTAIL_LEVELS.map((level) => ({ value: level.id, label: level.label }))} value={ponytailLevel} onChange={handlePonytailLevel} size="sm" /><p className="text-xs text-dd-accent">{PONYTAIL_LEVELS.find((level) => level.id === ponytailLevel)?.desc}</p></div> : null}<Toggle checked={ponytailEnabled} disabled={settingWrites.ponytailEnabled?.pending} onChange={handlePonytailEnabled} aria-label="Enable Ponytail" /></div></div><div className="border-t border-dd-border-subtle" /><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-[13px] font-medium text-dd-text">Custom system prompt</p><p className="mt-1 text-xs text-dd-muted">Appends your own instruction to every request, independently of the savers above.</p></div><Toggle checked={customPromptEnabled} disabled={settingWrites.customPromptEnabled?.pending} onChange={handleCustomPromptEnabled} aria-label="Enable custom system prompt" /></div>{customPromptEnabled ? <div className="space-y-1"><label htmlFor="custom-prompt" className="block text-xs font-medium text-dd-text">Custom system prompt</label><textarea id="custom-prompt" disabled={settingWrites.customPrompt?.pending} value={customPrompt} maxLength={MAX_CUSTOM_PROMPT_CHARS} onChange={(event) => { setCustomPrompt(event.target.value); setCustomPromptError(""); }} onBlur={handleCustomPromptBlur} rows={4} placeholder="e.g. Prefer editing existing files over creating new ones." className="w-full rounded-dd border border-dd-border bg-transparent p-2 text-xs text-dd-text outline-none focus-visible:shadow-dd-focus" /><p className="text-end text-xs text-dd-muted" aria-live="polite">{customPrompt.length}/{MAX_CUSTOM_PROMPT_CHARS}</p>{customPromptError ? <p role="alert" className="text-xs text-dd-danger">{customPromptError}</p> : null}<p className="text-xs text-dd-muted">Applied to every provider and model. Sent as-is to upstream; an empty prompt injects nothing.</p></div> : null}</div></Card><Card padding={false} id="pxpipe"><div className="border-b border-dd-border-subtle px-5 py-4"><h2 className="flex items-center gap-2 text-sm font-semibold text-dd-text">{v5 ? <MotionIcon name="image" size={18} className="text-dd-accent" /> : <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-dd-accent">image</span>}PXPIPE</h2></div><div className="space-y-4 p-5"><Toggle label="Compress bulky Claude context into images" description="Render large text context as dense PNGs for vision-capable models. Fail-open." checked={pxpipeEnabled} disabled={pxpipeStatusView.dependencyMissing || settingWrites.pxpipeEnabled?.pending} onChange={handlePxpipeEnabled} aria-label="Enable PXPIPE" /><div className="flex flex-wrap items-center justify-between gap-3 border-t border-dd-border-subtle pt-4"><StatusDot tone={pxpipeTone} label={`${pxpipeStatusLabel}${pxpipeStatus.version ? ` · v${pxpipeStatus.version}` : ""}`} /><div className="flex flex-wrap items-center gap-2">{pxpipeStatusView.error ? <p role="alert" className="max-w-xs text-xs text-dd-warning">PXPIPE status unavailable: {pxpipeStatusView.error}</p> : pxpipeStatusView.dependencyMissing ? <p role="alert" className="max-w-xs text-xs text-dd-warning">PXPIPE dependency missing. Reinstall application to restore it.</p> : pxpipeStatus.running ? <Button variant="secondary" size="sm" loading={pxpipeActionLoading} onClick={() => pxpipeAction("stop")}>Stop</Button> : <Button size="sm" loading={pxpipeActionLoading} onClick={() => pxpipeAction("start")}>Start</Button>}{pxpipeStatus.installed ? <Button variant="secondary" size="sm" disabled={pxpipeActionLoading} onClick={() => pxpipeAction("restart")}>Restart</Button> : null}<Button variant="secondary" size="sm" icon="refresh" loading={pxpipeStatus.loading} onClick={() => { refreshPxpipeStatus(); runPxpipeHealth(); }}>Recheck</Button></div></div><div className="grid gap-4 sm:grid-cols-2"><Input label="Minimum chars" disabled={settingWrites.pxpipeMinChars?.pending} type="number" min="1" step="1" value={pxpipeInputValue} onChange={(event) => handlePxpipeMinChars(event.target.value)} onBlur={handlePxpipeMinCharsBlur} error={pxpipeMinCharsError} /><Input label="Timeout (ms)" type="number" min="1000" max="120000" step="1000" disabled={settingWrites.pxpipeTimeoutMs?.pending} value={pxpipeTimeoutInputValue} onChange={(event) => { setPxpipeTimeoutInputValue(event.target.value); setPxpipeTimeoutError(""); }} onBlur={handlePxpipeTimeoutBlur} error={pxpipeTimeoutError} /></div><Input label="Allowed models" disabled={settingWrites.pxpipeAllowedModels?.pending} hint="Comma-separated model IDs. Empty leaves built-in safe default." value={pxpipeAllowedModelsInputValue} onChange={(event) => handlePxpipeAllowedModelsChange(event.target.value)} onBlur={handlePxpipeAllowedModelsBlur} placeholder="claude-fable-5, blackboxai/anthropic/claude-fable-5" />{pxpipeAllowedModels.length ? <div className="flex flex-wrap gap-2">{pxpipeAllowedModels.map((model) => <Chip key={model} label={model} size="sm" onRemove={() => removePxpipeAllowedModel(model)} />)}</div> : null}{pxpipeBlockedModels.filter((model) => !pxpipeAllowedModels.includes(model)).length ? <div className="space-y-2"><p className="text-xs text-dd-muted">Recently blocked. Select to allow:</p><div className="flex flex-wrap gap-2">{pxpipeBlockedModels.filter((model) => !pxpipeAllowedModels.includes(model)).map((model) => <Chip key={model} icon="add" label={model} size="sm" onClick={() => addPxpipeAllowedModel(model)} />)}</div></div> : null}{pxpipeHealth ? <Badge tone={pxpipeHealth.healthy ? "success" : "warning"}>Health: {pxpipeHealth.healthy ? "OK" : pxpipeHealth.error || "Unhealthy"}</Badge> : null}{pxpipeActionError ? <p role="alert" className="text-xs text-dd-danger">{pxpipeActionError}</p> : null}</div></Card><Modal open={showHeadroomInstallModal} title={headroomRunning ? "Headroom" : "Setup Headroom"} onClose={() => setShowHeadroomInstallModal(false)} footer={<><Button variant="secondary" className="flex-1" onClick={refreshHeadroomStatus}>Recheck</Button><Button className="flex-1" onClick={() => setShowHeadroomInstallModal(false)}>Done</Button></>}><div className="space-y-4"><div className="flex items-center justify-between"><span className="text-[13px] text-dd-muted">Status</span><Badge tone={headroomTone}>{headroomStatusLabel}</Badge></div>{headroomRunning ? <a href={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/headroom/proxy/dashboard`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 w-full items-center justify-center rounded-dd border border-dd-border bg-dd-surface-2 px-3 text-[13px] font-medium text-dd-text outline-none hover:bg-dd-surface-3 focus-visible:shadow-dd-focus">Open Headroom Dashboard</a> : null}{headroomDiagnostic ? <SetupDiagnosticCard diagnostic={headroomDiagnostic} onRetry={refreshHeadroomStatus} /> : null}<Input label="Proxy URL" disabled={settingWrites.headroomUrl?.pending || settingWrites.headroomEnabled?.pending} value={headroomUrl} onChange={(event) => setHeadroomUrl(event.target.value)} onBlur={handleHeadroomUrlBlur} placeholder="http://localhost:8787" hint="Use local proxy for Start/Stop or external Docker sidecar." /><Input label="Timeout (ms)" type="number" min="1000" max="120000" step="1000" disabled={settingWrites.headroomTimeoutMs?.pending} value={headroomTimeoutInputValue} onChange={(event) => setHeadroomTimeoutInputValue(event.target.value)} onBlur={handleHeadroomTimeoutBlur} hint="Request timeout. Defaults to 15000 ms." />{headroomManaged ? <Button variant="secondary" className="w-full" loading={headroomActionLoading} onClick={handleHeadroomStop}>Stop Headroom</Button> : headroomRunning ? <p className="text-[13px] text-dd-success">Headroom proxy is reachable. Enable token saver when ready.</p> : headroomCanStart ? <Button className="w-full" loading={headroomActionLoading} onClick={handleHeadroomStart}>Start Headroom</Button> : !headroomLocalUrl ? <p className="text-[13px] text-dd-warning">Start Headroom at configured URL, then recheck.</p> : !headroomStatus.python ? <p className="text-[13px] text-dd-warning">Python ≥ 3.10 required for managed local mode.</p> : <p className="text-[13px] text-dd-muted">Start Headroom to create managed environment.</p>}{!headroomDiagnostic && headroomActionError ? <p role="alert" className="text-xs text-dd-danger">{headroomActionError}</p> : null}</div></Modal><ReauthDialog prompt={reauth} /></div>;

}
