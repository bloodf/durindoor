"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@/shared/ui/components/Button.jsx";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import Field from "@/shared/ui/components/Field.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import Textarea from "@/shared/ui/components/Textarea.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import api from "@/shared/utils/api.js";
import { isRecord } from "@/shared/utils/typeChecks.js";

const URL_PATH = "/api/auth/entra-settings";
const REPROVISION_PATH = "/api/auth/entra-settings/principals";
const TEXT_FIELDS = [
  { key: "tenantId", label: "Directory (tenant) ID", hint: "Tenant GUID. Commercial Microsoft cloud only." },
  { key: "audience", label: "Token audience", hint: "Exact aud value in gateway access tokens." },
  { key: "requiredScope", label: "Required scope", hint: "Delegated scp value, e.g. access_as_user." },
];

/** Form state for a public config; missing values show as blank, enabled as off. */
function toDraft(config) {
  return {
    enabled: config.enabled === true,
    tenantId: config.tenantId ?? "",
    audience: config.audience ?? "",
    requiredScope: config.requiredScope ?? "",
    clientIds: (config.allowedClientIds ?? []).join("\n"),
    mappings: (config.groupMappings ?? []).map((row, index) => ({ row: index, groupId: row.groupId, apiKeyId: row.apiKeyId })),
  };
}

/** Request body: blank values are omitted, because the server rejects empty fields. */
function toPayload(draft) {
  const payload = { enabled: draft.enabled };
  for (const { key } of TEXT_FIELDS) {
    if (draft[key].trim()) payload[key] = draft[key].trim();
  }
  const clientIds = draft.clientIds.split(/[\s,]+/).filter(Boolean);
  if (clientIds.length) payload.allowedClientIds = clientIds;
  const mappings = draft.mappings
    .map((row) => ({ groupId: row.groupId.trim(), apiKeyId: row.apiKeyId.trim() }))
    .filter((row) => row.groupId || row.apiKeyId);
  if (mappings.length) payload.groupMappings = mappings;
  return payload;
}

/** Operator form for opt-in Entra ID inference authentication (#1113). Off by default. */
export default function EntraSettingsPage() {
  const [draft, setDraft] = useState(() => toDraft({}));
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState("load");
  const [loaded, setLoaded] = useState(false);
  const [damaged, setDamaged] = useState(false);
  const [error, setError] = useState("");
  const [invalidFields, setInvalidFields] = useState([]);
  const [notice, setNotice] = useState("");
  const [savedEnabled, setSavedEnabled] = useState(false);
  const [principal, setPrincipal] = useState({ tid: "", oid: "" });
  const [reprovisioning, setReprovisioning] = useState(false);
  const [reprovisionResult, setReprovisionResult] = useState({ error: "", notice: "" });
  const nextRow = useRef(0);

  const show = useCallback((config) => {
    if (!isRecord(config)) throw new Error("Invalid response from the server");
    const next = toDraft(config);
    nextRow.current = next.mappings.length;
    setDraft(next);
    setDamaged(config.configurationInvalid === true);
    setSavedEnabled(config.enabled === true && config.configurationInvalid !== true);
    setLoaded(true);
  }, []);

  function reload() {
    setPending("load");
    // Re-provisioning requires a fresh, verified copy of the saved policy.
    setLoaded(false);
    setSavedEnabled(false);
    setReprovisionResult({ error: "", notice: "" });
    setError("");
    setNotice("");
    setInvalidFields([]);
    setRevision((current) => current + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.get(URL_PATH, { signal, cache: "no-store", strictJson: true })
      .then((config) => {
        if (!signal.aborted) show(config);
      })
      .catch((failure) => {
        if (!signal.aborted) setError(`Could not load Entra settings: ${failure?.message || "Request failed."}`);
      })
      .finally(() => {
        if (!signal.aborted) setPending("");
      });
    return () => controller.abort();
  }, [revision, show]);

  function edit(patch) {
    setDraft((current) => ({ ...current, ...patch }));
    setNotice("");
  }

  function editMapping(row, patch) {
    edit({ mappings: draft.mappings.map((item) => (item.row === row ? { ...item, ...patch } : item)) });
  }

  function addMapping() {
    edit({ mappings: [...draft.mappings, { row: nextRow.current++, groupId: "", apiKeyId: "" }] });
  }

  async function save(event) {
    event.preventDefault();
    if (locked) return;
    setPending("save");
    setReprovisionResult({ error: "", notice: "" });
    setError("");
    setNotice("");
    setInvalidFields([]);
    try {
      show(await api.put(URL_PATH, toPayload(draft), { strictJson: true }));
      setNotice("Entra settings saved.");
    } catch (failure) {
      setError(`Settings were not saved: ${failure.message}`);
      setInvalidFields(failure.body?.fields ?? []);
    }
    setPending("");
  }

  /** Re-provision one person's key in place from the saved settings. */
  async function reprovision(event) {
    event.preventDefault();
    if (locked || !savedEnabled) return;
    setReprovisioning(true);
    setReprovisionResult({ error: "", notice: "" });
    try {
      const result = await api.post(REPROVISION_PATH, { tid: principal.tid.trim(), oid: principal.oid.trim() }, { strictJson: true });
      setReprovisionResult({ error: "", notice: `Re-provisioned per-person key ${result?.apiKeyId ?? ""}.` });
    } catch (failure) {
      const code = failure.body?.code ? ` (${failure.body.code})` : "";
      setReprovisionResult({ error: `Not re-provisioned: ${failure.message}${code}`, notice: "" });
    }
    setReprovisioning(false);
  }

  const locked = Boolean(pending) || !loaded || reprovisioning;
  const fieldError = (key) => (invalidFields.includes(key) ? "The server rejected this value." : undefined);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader icon="badge" title="Entra ID inference" subtitle="Let people call the gateway with their own Microsoft Entra ID access token." />

      <Card padding={false}>
        <CardHeader title="Configuration" />
        <CardContent className="flex flex-col gap-3">
          {pending ? <p role="status" className="text-[13px] text-dd-muted">{pending === "load" ? "Loading…" : "Saving…"}</p> : null}
          {damaged ? <p role="alert" className="text-[13px] text-dd-danger">The stored configuration is invalid and is not shown. Enter the values again and save to replace it.</p> : null}
          {error ? <p role="alert" className="text-[13px] text-dd-danger">{error}</p> : null}
          {notice ? <p role="status" className="text-[13px] text-dd-success">{notice}</p> : null}

          <form onSubmit={save} className="flex flex-col gap-3" aria-busy={Boolean(pending)}>
            <Toggle label="Enable Entra ID authentication" description="Off by default. Takes effect when you save." checked={draft.enabled} disabled={locked} onChange={(enabled) => edit({ enabled })} />
            <Disclosure icon="help" title="How access works" summary="Group matching and revocation">
              <ul className="list-disc space-y-1 ps-5 text-[13px] text-dd-muted">
                <li>Signed group IDs must match exactly one template key. Access is denied for no match, multiple different templates or a groups overage claim.</li>
                <li>Each person gets a separate key, budget, limits and usage history. Disabling, expiring or deleting the template also blocks those keys.</li>
                <li>Disable the person&apos;s key to revoke access immediately. Removing a group in Entra only affects new tokens. Existing tokens keep their groups until expiry.</li>
                <li>Turning this off stops Entra authentication. Static API keys are unaffected.</li>
                <li>Microsoft Graph and sovereign clouds are unsupported.</li>
              </ul>
            </Disclosure>
            <div className="grid gap-3 lg:grid-cols-3">
              {TEXT_FIELDS.map(({ key, label, hint }) => (
                <Input key={key} label={label} name={key} hint={hint} error={fieldError(key)} value={draft[key]} disabled={locked} required={draft.enabled} autoComplete="off" spellCheck={false}
                  onChange={(event) => edit({ [key]: event.target.value })} />
              ))}
            </div>
            <Textarea rows={2} label="Allowed client IDs" name="allowedClientIds" hint="Optional. One application (client) GUID per line. Leave blank to allow any client that holds a valid token." error={fieldError("allowedClientIds")}
              value={draft.clientIds} disabled={locked} spellCheck={false} onChange={(event) => edit({ clientIds: event.target.value })} />
            <Field label="Group to template key mappings" group error={fieldError("groupMappings")} hint="Use the API key's ID, never its secret. The key must be active, unexpired and non-admin. At least one mapping is required to enable.">
              <div className="flex flex-col gap-3">
                {draft.mappings.map((mapping, index) => (
                  <div key={mapping.row} className="flex flex-wrap items-end gap-3">
                    <div className="min-w-0 flex-1 basis-56">
                      <Input label={`Group ID ${index + 1}`} value={mapping.groupId} disabled={locked} autoComplete="off" spellCheck={false}
                        onChange={(event) => editMapping(mapping.row, { groupId: event.target.value })} />
                    </div>
                    <div className="min-w-0 flex-1 basis-56">
                      <Input label={`Template API key ID ${index + 1}`} value={mapping.apiKeyId} disabled={locked} autoComplete="off" spellCheck={false}
                        onChange={(event) => editMapping(mapping.row, { apiKeyId: event.target.value })} />
                    </div>
                    <Button variant="ghost" size="sm" icon="delete" aria-label={`Remove mapping ${index + 1}`} disabled={locked} onClick={() => edit({ mappings: draft.mappings.filter((item) => item.row !== mapping.row) })}>Remove</Button>
                  </div>
                ))}
                <Button size="sm" icon="add" className="self-start" disabled={locked} onClick={addMapping}>Add mapping</Button>
              </div>
            </Field>
            <p className="text-[13px] text-dd-muted">
              Changing a template&apos;s policy, expiry or provider scope blocks its users until you re-provision each person.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="primary" loading={pending === "save"} disabled={locked}>Save settings</Button>
              <Button variant="ghost" size="sm" disabled={Boolean(pending) || reprovisioning} onClick={reload}>Reload saved settings</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card padding={false}>
        <CardHeader title="Re-provision a person" />
        <CardContent className="flex flex-col gap-4">
          <p className="text-[13px] text-dd-muted">Apply the saved template for this person&apos;s last signed groups. The key keeps its ID, usage, history and disabled state. Expiry may move earlier. Deleted keys cannot be recovered.</p>
          {loaded && !savedEnabled ? <p role="status" className="text-[13px] text-dd-muted">Save valid settings with Entra ID authentication enabled first.</p> : null}
          {reprovisionResult.error ? <p role="alert" className="text-[13px] text-dd-danger">{reprovisionResult.error}</p> : null}
          {reprovisionResult.notice ? <p role="status" className="text-[13px] text-dd-success">{reprovisionResult.notice}</p> : null}
          <form onSubmit={reprovision} className="grid gap-3 sm:grid-cols-2" aria-busy={reprovisioning}>
            <Input label="Directory (tenant) ID" name="principalTid" hint="The person's tid claim." value={principal.tid} disabled={!savedEnabled || locked} required autoComplete="off" spellCheck={false}
              onChange={(event) => setPrincipal((current) => ({ ...current, tid: event.target.value }))} />
            <Input label="Object ID" name="principalOid" hint="The person's oid claim." value={principal.oid} disabled={!savedEnabled || locked} required autoComplete="off" spellCheck={false}
              onChange={(event) => setPrincipal((current) => ({ ...current, oid: event.target.value }))} />
            <Button type="submit" className="justify-self-start sm:col-span-2" loading={reprovisioning} disabled={!savedEnabled || locked}>Re-provision</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
