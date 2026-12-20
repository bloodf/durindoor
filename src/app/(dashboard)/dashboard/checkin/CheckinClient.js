"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import { Card, CardContent } from "@/shared/ui/components/Card.jsx";
import Field from "@/shared/ui/components/Field.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import Checkbox from "@/shared/ui/components/Checkbox.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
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

// A reload can return the same settings with a different JSON key order.
function sameSettings(left, right) {
  return left.enabled === right.enabled && left.timezoneId === right.timezoneId &&
    left.selections.length === right.selections.length &&
    left.selections.every((row, index) => pairKey(row) === pairKey(right.selections[index]));
}

// Only the fields that actually differ are listed, so an untouched setting is never shown.
function conflictRows(draft, server) {
  const rows = [];
  if (draft.enabled !== server.enabled) {
    rows.push({ key: "enabled", label: "Opt-in", draft: draft.enabled ? "enabled" : "disabled", server: server.enabled ? "enabled" : "disabled" });
  }
  const draftZone = draft.timezoneId || "";
  const serverZone = server.timezoneId || "";
  if (draftZone !== serverZone) {
    rows.push({ key: "timezoneId", label: "Timezone", draft: draftZone || "not set", server: serverZone || "not set" });
  }
  const draftKeys = new Set(draft.selections.map(pairKey));
  const serverKeys = new Set(server.selections.map(pairKey));
  const account = (row) => `${row.accountId} (${row.provider})`;
  for (const row of draft.selections.filter((entry) => !serverKeys.has(pairKey(entry)))) {
    rows.push({ key: `draft:${pairKey(row)}`, label: "Account", draft: account(row), server: "not selected" });
  }
  for (const row of server.selections.filter((entry) => !draftKeys.has(pairKey(entry)))) {
    rows.push({ key: `saved:${pairKey(row)}`, label: "Account", draft: "not selected", server: account(row) });
  }
  if (!rows.some((row) => row.label === "Account") &&
      draft.selections.some((row, index) => pairKey(row) !== pairKey(server.selections[index]))) {
    rows.push({ key: "order", label: "Account order", draft: "your order", server: "saved order" });
  }
  return rows;
}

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
  // Latest confirmed server settings that the kept draft disagrees with.
  const [conflict, setConflict] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const mounted = useRef(false);
  // Last confirmed server settings, readable inside load without changing its identity.
  const confirmed = useRef(null);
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

  const load = useCallback(async (unsaved = null) => {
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
      // Refresh after an uncertain save must reconcile against the server
      // before allowing another action, without silently dropping a draft.
      // An untouched server is not a conflict: only a server that moved since the
      // last confirmation disagrees with a kept draft.
      const serverChanged = confirmed.current !== null && !sameSettings(confirmed.current, config);
      const keepDraft = unsaved && !sameSettings(unsaved, config);
      confirmed.current = config;
      setDraft(keepDraft ? unsaved : config);
      setConflict(keepDraft && serverChanged ? config : null);
      if (keepDraft) setNotice("Settings reloaded. Your unsaved changes are still here.");
      setChoices(nextChoices);
      // A reload may remove the last account for the current provider.
      setFilter(previous => nextChoices.some(row => row.provider === previous) ? previous : "all");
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

  const dirty = saved !== null && !sameSettings(draft, saved);
  const unavailable = !ready || Boolean(pending);
  const actionsDisabled = unavailable || !saved?.enabled || dirty || confirm;
  const providers = PROVIDERS.filter(provider => choices.some(row => row.provider === provider));
  const showTimezone = Boolean(draft.timezoneId || saved?.timezoneId || draft.selections.some(row => row.provider === "minimax-code"));
  const visibleChoices = choices.filter(row => filter === "all" || row.provider === filter);
  const missing = draft.selections.filter(row => !choices.some(choice => pairKey(choice) === pairKey(row)));
  const differences = conflict ? conflictRows(draft, conflict) : [];

  function edit(next) {
    setDraft(next);
    setValidation("");
    setNotice("");
    if (ready && saved && sameSettings(next, saved)) setError("");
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
      if (configError(response?.config) || !sameSettings(response.config, draft)) {
        throw new Error("Check-in save was not confirmed");
      }
      const body = await api.get("/api/checkin", { signal: task.signal, cache: "no-store", defaultHeaders: false, skipErrorBody: true, strictJson: true });
      const config = readConfig(body);
      if (!current(task)) return;
      confirmed.current = config;
      setSaved(config);
      setReady(true);
      // A second editor can save between PATCH and GET. Discard should restore
      // the latest server values, while the submitted draft stays editable.
      if (!sameSettings(config, draft)) {
        setConflict(config);
        setError("Saved settings changed before confirmation. Your draft is still here. Review it before saving again.");
        return;
      }
      setConflict(null);
      setDraft(config);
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
    <div className="flex min-w-0 flex-col gap-3">
      <PageHeader icon="event_available" title="Provider check-in" />
      <Card padding={false}>
        <CardContent className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <p className="me-auto text-[13px] font-medium text-dd-text" role="status">{saved ? `Saved opt-in: ${saved.enabled ? "enabled" : "disabled"}. Lifecycle: stopped.` : "Saved opt-in and lifecycle have not loaded."}</p>
            <IconButton label="Reload saved settings" title="Reload saved settings" icon="refresh" disabled={Boolean(pending) || confirm} onClick={() => load(dirty ? draft : null)} />
          </div>
          {pending ? <p role="status" className="text-[13px] text-dd-muted">{pending === "load" ? "Loading…" : pending === "save" ? "Saving and reloading…" : pending === "probe" ? "Probing…" : "Claiming…"}</p> : null}
          {error ? <p role="alert" className="text-[13px] text-dd-danger">{error}</p> : null}
          {notice ? <p role="status" className="text-[13px] text-dd-success">{notice}</p> : null}
          {differences.length ? (
            <div role="group" aria-label="Settings that differ from the saved settings" className="rounded-dd border border-dd-warning/30 bg-dd-warning/10 px-3 py-2 text-[13px]">
              <p className="font-medium text-dd-warning">Your draft differs from the latest saved settings. Nothing was written.</p>
              <dl className="mt-2 flex flex-col gap-1">
                {differences.map(row => (
                  <div key={row.key} className="flex min-w-0 flex-wrap gap-x-3 gap-y-0.5">
                    <dt className="text-dd-muted">{row.label}</dt>
                    <dd className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 [overflow-wrap:anywhere]">
                      <span className="text-dd-text">Draft: {row.draft}</span>
                      <span className="text-dd-muted">Saved: {row.server}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
          <form ref={form} onSubmit={save} className="flex flex-col gap-3" aria-busy={Boolean(pending)}>
            <div className="flex flex-wrap items-center gap-3">
              <Checkbox label="Enable check-in opt-in" checked={draft.enabled} disabled={unavailable || confirm} onChange={enabled => edit({ ...draft, enabled })} />
              <span className="me-auto text-xs text-dd-muted">{draft.selections.length} selected</span>
              {providers.length > 1 && <Select aria-label="Filter accounts by provider" fullWidth={false} className="w-52 max-w-full" value={filter} disabled={unavailable || confirm} onChange={setFilter} options={[{ value: "all", label: "All providers" }, ...providers.map(provider => ({ value: provider, label: provider }))]} />}
            </div>
            <Field label="Accounts" group error={validation && !validation.includes("timezone") ? validation : undefined}>
              <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2 xl:grid-cols-3">
                {ready && !visibleChoices.length ? <p className="col-span-full text-[13px] text-dd-muted">No eligible accounts match. Add or enable a supported account in <Link className="text-dd-accent underline" href="/dashboard/providers">Providers</Link>, then reload.</p> : null}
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
            {showTimezone && <Input ref={timezone} label="IANA timezone" name="timezoneId" autoComplete="off" spellCheck={false} value={draft.timezoneId || ""} disabled={unavailable || confirm}
              hint="Required for MiniMax CN. Example: Asia/Shanghai. Other providers use UTC+8."
              error={validation.includes("timezone") ? validation : undefined}
              onChange={event => {
                const next = { ...draft };
                if (event.target.value) next.timezoneId = event.target.value;
                else delete next.timezoneId;
                edit(next);
              }} />}
            <div className="flex flex-wrap items-center gap-2 border-t border-dd-border-subtle pt-3">
              <Button size="sm" type="submit" variant="primary" disabled={unavailable || confirm} loading={pending === "save"}>Save settings</Button>
              {dirty && <Button size="sm" type="button" variant="ghost" disabled={unavailable || confirm} onClick={() => edit(saved)}>Discard changes</Button>}
              {dirty && <p role="status" className="text-xs text-dd-muted">Save changes before probing or claiming.</p>}
              {saved?.enabled && saved.selections.length > 0 ? <div className="ms-auto flex flex-wrap gap-2">
                <Button size="sm" aria-label="Probe saved accounts" disabled={actionsDisabled} onClick={() => act("probe")}>Probe</Button>
                <Button size="sm" aria-label="Claim saved accounts" disabled={actionsDisabled || uncertain} onClick={() => setConfirm(true)}>Claim</Button>
              </div> : !dirty && ready ? <p className="text-xs text-dd-muted">Enable check-in and save an account to probe or claim manually.</p> : null}
            </div>
          </form>
          {uncertain ? <p role="alert" className="text-[13px] text-dd-danger">A result is unconfirmed. Claims are blocked in this page session. No automatic retry occurs. Check provider history before any further claim; the server preserves unknown reservations.</p> : null}
          {results ? <div role="status" className="text-[13px] text-dd-text">
            {results.length ? <ul className="flex flex-col gap-2">{results.map((row, index) => <li key={index} className="[overflow-wrap:anywhere]">{row.provider}: {OUTCOMES[row.kind]}{row.credit !== undefined ? ` Credit: ${row.credit}.` : ""}</li>)}</ul> : <p>No outcomes returned. Accounts may have been skipped or fenced. No claim success is confirmed.</p>}
          </div> : null}
          <Disclosure title="How check-in works" icon="info">
            <p className="text-dd-muted">Save an enabled opt-in with at least one active account. Saving verifies eligibility and does not schedule check-ins. Probe checks status without claiming. Claim requests rewards for saved accounts only.</p>
          </Disclosure>
        </CardContent>
      </Card>
      <ConfirmDialog open={confirm} title="Claim for saved accounts?" message={`Request a claim for ${saved?.selections.length || 0} saved account(s). Unsaved edits are never sent. Unknown outcomes must not be replayed automatically.`} confirmLabel="Confirm claim" pendingLabel="Claiming…" tone="primary" pending={pending === "claim"} onConfirm={() => act("claim")} onCancel={() => setConfirm(false)} />
    </div>
  );
}
