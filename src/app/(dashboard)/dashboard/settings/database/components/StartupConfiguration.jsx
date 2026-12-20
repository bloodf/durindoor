"use client";

import { useEffect, useRef, useState } from "react";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import api from "@/shared/utils/api.js";
import { normalizeSslmode, SSL_MODES } from "./sslmode.js";

const sourceLabels = { file: "from managed file", process: "from environment" };
const fields = [["host", "Host"], ["port", "Port"], ["database", "Database"], ["user", "User"]];
const draftDefaults = { engine: "sqlite", host: "", port: "5432", database: "", user: "", sslmode: "require" };

function refreshedDraft(effective) {
  const next = { ...draftDefaults };
  for (const key of Object.keys(next)) {
    if (effective?.[key] != null) next[key] = effective[key];
  }
  next.sslmode = normalizeSslmode(next.sslmode);
  return next;
}

export default function StartupConfiguration({ startupEnv, password, onUnauthorized, onSaved }) {
  const [draft, setDraft] = useState(() => refreshedDraft(startupEnv?.effective));
  const dirtyFields = useRef(new Set());
  const [credential, setCredential] = useState("");
  const [passwordChanged, setPasswordChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [restartRequired, setRestartRequired] = useState(false);
  const update = (key, value) => {
    if (value === refreshedDraft(startupEnv?.effective)[key]) dirtyFields.current.delete(key);
    else dirtyFields.current.add(key);
    setDraft((previous) => ({ ...previous, [key]: value }));
    setResult(null);
  };

  useEffect(() => {
    const effective = refreshedDraft(startupEnv?.effective);
    setDraft((previous) => {
      const next = { ...previous };
      let changed = false;
      for (const key of Object.keys(effective)) {
        if (dirtyFields.current.has(key) && previous[key] !== effective[key]) continue;
        dirtyFields.current.delete(key);
        if (previous[key] !== effective[key]) {
          next[key] = effective[key];
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [startupEnv?.effective]);

  async function submit(action) {
    setBusy(true);
    setResult(null);
    try {
      const url = `/api/settings/database/startup-env${action === "test" ? "?test=1" : ""}`;
      const headers = { "x-9r-password": password };
      let body;
      if (action === "remove") {
        body = await api.del(url, { headers });
      } else {
        const payload = { ...draft };
        if (passwordChanged) payload.password = credential;
        body = await api.post(url, payload, { headers });
      }
      if (!body?.ok) throw new Error(body?.error || "Startup configuration request failed");
      setResult({ ok: true, message: action === "test" ? `Connection successful (${body.latencyMs ?? 0}ms)` : action === "remove" ? "Managed override removed" : "Startup configuration saved" });
      if (body.restartRequired) {
        setRestartRequired(true);
        setCredential("");
        setPasswordChanged(false);
        dirtyFields.current.clear();
        if (body.startupEnv?.effective) setDraft(refreshedDraft(body.startupEnv.effective));
        onSaved(body.startupEnv);
      }
    } catch (error) {
      if (error?.status === 401) { onUnauthorized(); return; }
      setResult({ ok: false, message: error?.body?.error || error.message || "Startup configuration request failed" });
    } finally { setBusy(false); }
  }

  return (
    <Card padding={false}>
      <CardHeader icon="settings" title="Startup configuration" subtitle="Managed startup settings do not migrate data or change the running engine." />
      <CardContent className="flex flex-col gap-3">
        {restartRequired ? <p role="status" className="rounded-dd border border-dd-border p-3 text-sm text-dd-warning">Restart DurinDoor to apply startup changes</p> : null}
        <fieldset disabled={busy} className="flex flex-wrap gap-3">
          <legend className="text-sm text-dd-muted">Engine</legend>
          {["sqlite", "postgres"].map((engine) => (
            <label key={engine} className="flex min-h-dd-control-sm cursor-pointer items-center gap-2 text-sm text-dd-text">
              <input type="radio" name="startup-engine" value={engine} checked={draft.engine === engine} onChange={() => update("engine", engine)} />
              {engine === "sqlite" ? "SQLite" : "PostgreSQL"}
            </label>
          ))}
        </fieldset>
        <div className="flex flex-wrap gap-3">
          {[["DURINDOOR_DATABASE_ENGINE", "Engine"], ["DURINDOOR_PG_URL", "Connection"], ["DURINDOOR_PG_SSLMODE", "SSL mode"]].map(([key, label]) => (
            <span key={key} className="flex items-center gap-2 text-sm text-dd-muted">{label}<Badge>{sourceLabels[startupEnv?.keys?.[key]?.source] || "not set"}</Badge></span>
          ))}
        </div>
        {draft.engine === "postgres" ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {fields.map(([key, label]) => <Input key={key} label={label} value={draft[key]} disabled={busy} onChange={(event) => update(key, event.target.value)} {...(key === "port" ? { inputMode: "numeric" } : {})} />)}
            <Input label="Password" type="password" autoComplete="new-password" placeholder="unchanged" value={credential} disabled={busy} onChange={(event) => { setCredential(event.target.value); setPasswordChanged(true); setResult(null); }} hint="Write-only. Leave untouched to keep the existing password." />
            <div className="flex flex-col gap-1">
              <span className="text-[13px] text-dd-muted">SSL mode</span>
              <Select aria-label="SSL mode" value={draft.sslmode} disabled={busy} onChange={(value) => update("sslmode", value)} options={SSL_MODES.map((value) => ({ value, label: value }))} />
            </div>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={busy || draft.engine !== "postgres"} onClick={() => submit("test")}>Test</Button>
          <Button size="sm" variant="primary" disabled={busy} onClick={() => submit("save")}>Save</Button>
          <Button size="sm" variant="ghost" disabled={busy || !startupEnv?.exists} onClick={() => submit("remove")}>Remove override</Button>
        </div>
        {result ? <p role={result.ok ? "status" : "alert"} className={`text-sm ${result.ok ? "text-dd-success" : "text-dd-danger"}`}>{result.message}</p> : null}
      </CardContent>
    </Card>
  );
}
