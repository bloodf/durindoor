"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import Field from "@/shared/ui/components/Field.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import Checkbox from "@/shared/ui/components/Checkbox.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import api from "@/shared/utils/api.js";
import { isRecord, isString, isNumber } from "@/shared/utils/typeChecks.js";

// UI contract only. Provider eligibility and durable claim fencing belong to the API.
const PROVIDERS = ["codebuddy-cn", "codebuddy-intl", "qoder", "qoder-cn", "minimax-code"];
const OUTCOMES = {
  claimed: "Claim confirmed.",
  "already-claimed": "Already claimed.",
  claimable: "Claimable. Probe did not claim anything.",
  inactive: "No claimable activity.",
  unsupported: "Provider check-in is unsupported.",
  failed: "Check-in request failed. No success confirmed.",
  unknown: "Outcome unknown. Do not replay automatically.",
};
const emptyConfig = () => ({ enabled: false, selections: [] });
const pairKey = (row) => JSON.stringify([row.provider, row.accountId]);

function configError(config) {
  if (!isRecord(config) || ![true, false].includes(config.enabled) || !Array.isArray(config.selections) ||
      Object.keys(config).some(key => !["enabled", "selections", "timezoneId"].includes(key))) return "Invalid check-in settings.";
  if (config.selections.length > 100) return "Select at most 100 accounts.";
  const seen = new Set();
  for (const row of config.selections) {
    if (!isRecord(row) || Object.keys(row).some(key => !["provider", "accountId"].includes(key)) ||
        !PROVIDERS.includes(row.provider) || !isString(row.accountId) || !row.accountId.length ||
        row.accountId.length > 256 || /[\x00-\x1f]/.test(row.accountId) || seen.has(pairKey(row))) return "Invalid check-in selection.";
    seen.add(pairKey(row));
  }
  if (config.enabled && !config.selections.length) return "Select at least one account before enabling check-in.";
  if (config.timezoneId !== undefined || config.selections.some(row => row.provider === "minimax-code")) {
    if (!isString(config.timezoneId) || !config.timezoneId.length || config.timezoneId.length > 100) return "Enter an IANA timezone for MiniMax CN, such as Asia/Shanghai.";
    try { new Intl.DateTimeFormat("en", { timeZone: config.timezoneId }).format(); }
    catch { return "Enter a valid IANA timezone, such as Asia/Shanghai."; }
  }
  return "";
}

function readConfig(body) {
  if (body?.lifecycle !== "stopped" || configError(body?.config)) throw new Error("Invalid response");
  return body.config;
}

function safeChoices(body) {
  if (!Array.isArray(body?.connections)) throw new Error("Invalid response");
  const seen = new Set();
  return body.connections.filter(row => {
    if (!isRecord(row) || !PROVIDERS.includes(row.provider) || !isString(row.id) || !row.id.length ||
        row.id.length > 256 || /[\x00-\x1f]/.test(row.id) || row.isActive !== true) return false;
    if (row.provider === "minimax-code" && (row.providerSpecificData?.region !== "cn" || row.providerSpecificData?.enableSessionDispatch !== true)) return false;
    const key = pairKey({ provider: row.provider, accountId: row.id });
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(row => ({ provider: row.provider, accountId: row.id, name: isString(row.name) && row.name ? row.name : row.id }));
}

function fixedError(error, action) {
  if (error?.status === 401) return "Unauthorized. Sign in as an operator, then reload.";
  if (error?.status === 403) return "Request denied. Open the dashboard on its canonical origin, then reload.";
  if (error?.status === 409) return "Check-in disabled. Reload the saved settings.";
  if (error?.status === 400) return action === "save" ? "Invalid check-in settings or ineligible selection. Reload, then review the accounts and timezone before saving again." : "Invalid check-in action. Reload before continuing.";
  if (error?.status === 503) return "Check-in unavailable. Reload before continuing.";
  return action === "load" ? "Could not load check-in settings and accounts. Reload to try again." : action === "save" ? "Could not confirm the saved settings. Reload before continuing." : "Could not confirm the check-in outcome. Do not replay automatically.";
}

export default function CheckinClient() {
  const [draft, setDraft] = useState(emptyConfig);
  const [saved, setSaved] = useState(null);
  const [choices, setChoices] = useState([]);
  const [filter, setFilter] = useState("all");
  const [pending, setPending] = useState("load");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [validation, setValidation] = useState("");
  const [notice, setNotice] = useState("");
  const [results, setResults] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const mounted = useRef(false);
  const sequence = useRef(0);
  const inFlight = useRef(false);
  const controller = useRef(null);
  const form = useRef(null);
  const timezone = useRef(null);

  const begin = useCallback((kind) => {
    if (inFlight.current) return null;
    inFlight.current = true;
    controller.current = new AbortController();
    sequence.current += 1;
    const id = sequence.current;
    setPending(kind);
    setError("");
    setNotice("");
    return { id, signal: controller.current.signal };
  }, []);
  const current = (task) => mounted.current && task.id === sequence.current;
  const finish = (task) => {
    if (!current(task)) return;
    inFlight.current = false;
    setPending("");
  };

  const load = useCallback(async () => {
    const task = begin("load");
    if (!task) return;
    setReady(false);
    try {
      const options = { signal: task.signal, cache: "no-store", defaultHeaders: false, skipErrorBody: true, strictJson: true };
      const [body, accounts] = await Promise.all([api.get("/api/checkin", options), api.get("/api/providers", options)]);
      const config = readConfig(body);
      const nextChoices = safeChoices(accounts);
      if (!mounted.current || task.id !== sequence.current) return;
      setSaved(config);
      setDraft(config);
      setChoices(nextChoices);
      setValidation("");
      setResults(null);
      setReady(true);
    } catch (failure) {
      if (mounted.current && task.id === sequence.current) setError(fixedError(failure, "load"));
    } finally {
      if (mounted.current && task.id === sequence.current) {
        inFlight.current = false;
        setPending("");
      }
    }
  }, [begin]);

  useEffect(() => {
    mounted.current = true;
    // Match the providers dashboard: begin the async load after the effect.
    void Promise.resolve().then(() => { if (mounted.current) return load(); });
    return () => {
      mounted.current = false;
      sequence.current += 1;
      controller.current?.abort();
      inFlight.current = false;
    };
  }, [load]);

  const dirty = saved !== null && JSON.stringify(draft) !== JSON.stringify(saved);
  const unavailable = !ready || Boolean(pending);
  const actionsDisabled = unavailable || !saved?.enabled || dirty || confirm;
  const visibleChoices = choices.filter(row => filter === "all" || row.provider === filter);
  const missing = draft.selections.filter(row => !choices.some(choice => pairKey(choice) === pairKey(row)));

  function edit(next) {
    setDraft(next);
    setValidation("");
    setNotice("");
    setResults(null);
  }

  async function save(event) {
    event.preventDefault();
    if (inFlight.current || !ready || confirm) return;
    const invalid = configError(draft);
    if (invalid) {
      setValidation(invalid);
      if (invalid.includes("timezone")) timezone.current?.focus();
      else form.current?.querySelector("input")?.focus();
      return;
    }
    const task = begin("save");
    if (!task) return;
    setReady(false);
    setResults(null);
    try {
      const response = await api.patch("/api/checkin", draft, { signal: task.signal, strictJson: true });
      if (configError(response?.config)) throw new Error("Invalid response");
      const body = await api.get("/api/checkin", { signal: task.signal, cache: "no-store", defaultHeaders: false, skipErrorBody: true, strictJson: true });
      const config = readConfig(body);
      if (!current(task)) return;
      setSaved(config);
      setDraft(config);
      setReady(true);
      setNotice("Settings saved and reloaded. Background lifecycle is stopped.");
    } catch (failure) {
      if (current(task)) setError(fixedError(failure, "save"));
    } finally { finish(task); }
  }

  async function act(mode) {
    if (inFlight.current || !ready || !saved?.enabled || dirty || (mode === "claim" && (!confirm || uncertain))) return;
    const task = begin(mode);
    if (!task) return;
    setResults(null);
    try {
      // The API reads saved selections. Never send draft account ids or credentials.
      const body = await api.post("/api/checkin", { mode }, { signal: task.signal, strictJson: true });
      if (!Array.isArray(body?.results) || body.results.length > 101) throw new Error("Invalid response");
      const rows = body.results.map(row => {
        const kind = isRecord(row) && Object.hasOwn(OUTCOMES, row.kind) ? row.kind : "unknown";
        const result = { kind, provider: PROVIDERS.includes(row?.provider) ? row.provider : "Check-in" };
        if (kind === "claimed" && isNumber(row.credit) && Number.isFinite(row.credit) && row.credit >= 0) result.credit = row.credit;
        return result;
      });
      if (!current(task)) return;
      setResults(rows);
      if (rows.some(row => ["unknown", "failed"].includes(row.kind)) || !rows.length) setUncertain(true);
    } catch (failure) {
      if (current(task)) {
        setError(fixedError(failure, mode));
        setReady(false);
        setUncertain(true);
      }
    } finally {
      if (current(task)) setConfirm(false);
      finish(task);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader icon="event_available" title="Provider check-in" subtitle="Save an opt-in, then explicitly probe or claim for selected accounts." />
      <Card padding={false}>
        <CardHeader title="Saved opt-in" />
        <CardContent className="flex flex-col gap-4">
          <p className="text-[13px] text-dd-muted" role="status">{saved ? `Saved opt-in: ${saved.enabled ? "enabled" : "disabled"}. Lifecycle: stopped.` : "Saved opt-in and lifecycle have not loaded."}</p>
          <p className="text-[13px] text-dd-muted">Actions last only for the current request. Enabling saves permission; background scheduling still requires startup integration.</p>
          {pending ? <p role="status" className="text-[13px] text-dd-muted">{pending === "load" ? "Loading…" : pending === "save" ? "Saving and reloading…" : pending === "probe" ? "Probing…" : "Claiming…"}</p> : null}
          {error ? <p role="alert" className="text-[13px] text-dd-danger">{error}</p> : null}
          {notice ? <p role="status" className="text-[13px] text-dd-success">{notice}</p> : null}
          <Button disabled={Boolean(pending) || confirm} onClick={load}>Reload saved settings</Button>
          <form ref={form} onSubmit={save} className="flex flex-col gap-4" aria-busy={Boolean(pending)}>
            <Checkbox label="Enable check-in opt-in" checked={draft.enabled} disabled={unavailable || confirm} onChange={enabled => edit({ ...draft, enabled })} />
            <Field label="Filter accounts by provider">
              <Select value={filter} disabled={unavailable || confirm} onChange={setFilter} options={[{ value: "all", label: "All supported providers" }, ...PROVIDERS.map(provider => ({ value: provider, label: provider }))]} />
            </Field>
            <Field label="Selected accounts" group error={validation && !validation.includes("timezone") ? validation : undefined} hint="Only active supported connections appear. The server verifies credentials and proxy eligibility when you save.">
              <div className="flex flex-col gap-2">
                {ready && !visibleChoices.length ? <p className="text-[13px] text-dd-muted">No eligible accounts match. Add or enable a supported account in Providers, then reload.</p> : null}
                {visibleChoices.map(row => (
                  <Checkbox key={pairKey(row)} label={`${row.name} (${row.provider})`} className="[overflow-wrap:anywhere]" checked={draft.selections.some(selected => pairKey(selected) === pairKey(row))} disabled={unavailable || confirm}
                    onChange={checked => edit({ ...draft, selections: checked ? [...draft.selections, { provider: row.provider, accountId: row.accountId }] : draft.selections.filter(selected => pairKey(selected) !== pairKey(row)) })} />
                ))}
                {missing.map(row => (
                  <Checkbox key={pairKey(row)} label={`Unavailable saved account: ${row.accountId} (${row.provider}). Uncheck to remove.`} className="[overflow-wrap:anywhere]" checked disabled={unavailable || confirm}
                    onChange={() => edit({ ...draft, selections: draft.selections.filter(selected => pairKey(selected) !== pairKey(row)) })} />
                ))}
              </div>
            </Field>
            <Input ref={timezone} label="IANA timezone" name="timezoneId" autoComplete="off" spellCheck={false} value={draft.timezoneId || ""} disabled={unavailable || confirm}
              hint="Required for MiniMax CN. Example: Asia/Shanghai. Other providers use UTC+8."
              error={validation.includes("timezone") ? validation : undefined}
              onChange={event => {
                const next = { ...draft };
                if (event.target.value) next.timezoneId = event.target.value;
                else delete next.timezoneId;
                edit(next);
              }} />
            {dirty ? <p role="status" className="text-[13px] text-dd-muted">Unsaved changes. Save and reload before any action.</p> : null}
            <div><Button type="submit" variant="primary" disabled={unavailable || confirm} loading={pending === "save"}>Save settings</Button></div>
          </form>
        </CardContent>
      </Card>
      <Card padding={false}>
        <CardHeader title="Explicit actions" />
        <CardContent className="flex flex-col gap-4">
          <p className="text-[13px] text-dd-muted">Probe checks status without claiming. Claim requests rewards for the saved selections only.</p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={actionsDisabled} onClick={() => act("probe")}>Probe saved accounts</Button>
            <Button disabled={actionsDisabled || uncertain} onClick={() => setConfirm(true)}>Claim saved accounts</Button>
          </div>
          {!saved?.enabled ? <p className="text-[13px] text-dd-muted">Save an enabled opt-in with at least one account to allow actions.</p> : null}
          {uncertain ? <p role="alert" className="text-[13px] text-dd-danger">A result is unconfirmed. Claims are blocked in this page session. No automatic retry occurs. Check provider history before any further claim; the server preserves unknown reservations.</p> : null}
          {results ? <div role="status" className="text-[13px] text-dd-text">
            {results.length ? <ul className="flex flex-col gap-2">{results.map((row, index) => <li key={index} className="[overflow-wrap:anywhere]">{row.provider}: {OUTCOMES[row.kind]}{row.credit !== undefined ? ` Credit: ${row.credit}.` : ""}</li>)}</ul> : <p>No outcomes returned. Accounts may have been skipped or fenced. No claim success is confirmed.</p>}
          </div> : null}
        </CardContent>
      </Card>
      <ConfirmDialog open={confirm} title="Claim for saved accounts?" message={`Request a claim for ${saved?.selections.length || 0} saved account(s). Unsaved edits are never sent. Unknown outcomes must not be replayed automatically.`} confirmLabel="Confirm claim" pendingLabel="Claiming…" tone="primary" pending={pending === "claim"} onConfirm={() => act("claim")} onCancel={() => setConfirm(false)} />
    </div>
  );
}
