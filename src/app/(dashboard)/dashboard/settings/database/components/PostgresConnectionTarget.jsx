"use client";

import { useState } from "react";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import { isString } from "@/shared/utils/typeChecks.js";
import api from "@/shared/utils/api.js";
import { normalizeSslmode, SSL_MODES } from "./sslmode.js";

// Match composeDatabaseStartup without trimming or coercing the submitted draft.
function targetErrors(draft) {
  const errors = {};
  for (const key of ["host", "database", "user"]) {
    const value = draft[key];
    if (!isString(value) || !value.trim()) errors[key] = "Required.";
    else if (/[\r\n\0]/.test(value)) errors[key] = "Enter a single line without null characters.";
  }
  const port = String(draft.port ?? "5432");
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    errors.port = "Enter a whole number from 1 to 65535.";
  }
  return errors;
}

export default function PostgresConnectionTarget({ effective, password, onUnauthorized, onPersisted }) {
  const [draft, setDraft] = useState(() => ({ host: "", port: "5432", database: "", user: "", ...effective, sslmode: normalizeSslmode(effective?.sslmode) }));
  const [credential, setCredential] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const [edited, setEdited] = useState({});
  const errors = targetErrors(draft);
  const disabled = busy || Object.keys(errors).length > 0;

  async function testAndPersist() {
    if (disabled) return;
    setBusy(true);
    setResult(null);
    try {
      const body = await api.post(
        "/api/settings/database/test",
        { ...draft, password: credential, persist: true },
        { headers: { "x-9r-password": password } },
      );
      if (!body?.ok) throw new Error(body?.error || "Failed to test PostgreSQL target");
      setCredential("");
      setResult({ ok: true, message: `Target saved. Connected in ${body.latencyMs ?? 0}ms (${body.serverVersion || "unknown"}). Ready for cutover without restarting.` });
      await onPersisted();
    } catch (error) {
      if (error?.status === 401) { onUnauthorized(); return; }
      setResult({ ok: false, message: error?.body?.error || error.message || "Failed to test PostgreSQL target" });
    } finally { setBusy(false); }
  }

  return (
    <div className="min-w-0 rounded-dd border border-dd-border bg-dd-surface px-3">
      <Disclosure
        icon="cable"
        title={
          <span className="flex flex-col gap-0.5">
            <span>PostgreSQL connection</span>
            <span className="text-xs font-normal text-dd-muted">Test and save the migration target without changing startup settings.</span>
          </span>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[["host", "Target host"], ["port", "Target port"], ["database", "Target database"], ["user", "Target user"]].map(([key, label]) => (
            <Input
              key={key}
              label={label}
              value={draft[key]}
              disabled={busy}
              error={edited[key] ? errors[key] : undefined}
              onChange={(event) => {
                const value = event.target.value;
                setDraft((previous) => ({ ...previous, [key]: value }));
                setEdited((previous) => ({ ...previous, [key]: true }));
                setResult(null);
              }}
            />
          ))}
          <Input label="Target password" type="password" autoComplete="new-password" value={credential} disabled={busy} onChange={(event) => { setCredential(event.target.value); setResult(null); }} hint="Enter each time. Leave blank only for passwordless authentication." />
          <div className="flex flex-col gap-1">
            <span className="text-[13px] text-dd-muted">Target SSL mode</span>
            <Select aria-label="Target SSL mode" disabled={busy} value={draft.sslmode} onChange={(value) => { setDraft((previous) => ({ ...previous, sslmode: value })); setResult(null); }} options={SSL_MODES.map((value) => ({ value, label: value }))} />
          </div>
        </div>
        <Button size="sm" variant="primary" className="mt-3" disabled={disabled} onClick={testAndPersist}>{busy ? "Testing..." : "Test connection and save target"}</Button>
      </Disclosure>
      {/* Keep probe feedback visible even when the operator closes the form. */}
      {busy && !result && <p role="status" className="pb-2 text-sm text-dd-muted">Testing PostgreSQL connection…</p>}
      {result && <p role={result.ok ? "status" : "alert"} className={`pb-2 text-sm [overflow-wrap:anywhere] ${result.ok ? "text-dd-success" : "text-dd-danger"}`}>{result.message}</p>}
    </div>
  );
}
