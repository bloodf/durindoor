"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@/shared/ui/components/Button.jsx";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import Field from "@/shared/ui/components/Field.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import Textarea from "@/shared/ui/components/Textarea.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import api from "@/shared/utils/api.js";
import { isRecord } from "@/shared/utils/typeChecks.js";

const URL_PATH = "/api/auth/entra-settings";
const TEXT_FIELDS = [
  { key: "tenantId", label: "Directory (tenant) ID", hint: "Tenant GUID. Commercial Microsoft cloud only." },
  { key: "audience", label: "Token audience", hint: "The exact aud value in access tokens for your gateway API." },
  { key: "requiredScope", label: "Required scope", hint: "The delegated scope name as it appears in scp, for example access_as_user." },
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
  const [pending, setPending] = useState("load");
  const [loaded, setLoaded] = useState(false);
  const [damaged, setDamaged] = useState(false);
  const [error, setError] = useState("");
  const [invalidFields, setInvalidFields] = useState([]);
  const [notice, setNotice] = useState("");
  const nextRow = useRef(0);

  const show = useCallback((config) => {
    if (!isRecord(config)) throw new Error("Invalid response from the server");
    const next = toDraft(config);
    nextRow.current = next.mappings.length;
    setDraft(next);
    setDamaged(config.configurationInvalid === true);
    setLoaded(true);
  }, []);

  const load = useCallback(async (signal) => {
    setPending("load");
    setLoaded(false);
    setError("");
    setNotice("");
    setInvalidFields([]);
    try {
      show(await api.get(URL_PATH, { signal, cache: "no-store", strictJson: true }));
    } catch (failure) {
      if (signal?.aborted) return;
      setError(`Could not load Entra settings: ${failure.message}`);
    }
    setPending("");
  }, [show]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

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
    if (pending || !loaded) return;
    setPending("save");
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

  const locked = Boolean(pending) || !loaded;
  const fieldError = (key) => (invalidFields.includes(key) ? "The server rejected this value." : undefined);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader icon="badge" title="Entra ID inference" subtitle="Let people call the gateway with their own Microsoft Entra ID access token." />

      <Card padding={false}>
        <CardHeader title="How access works" />
        <CardContent>
          <ul className="list-disc space-y-1 ps-5 text-[13px] text-dd-muted">
            <li>Each signed group ID that you map points to one template API key. A person must match exactly one template; no match or two different templates is denied.</li>
            <li>Each person gets their own key that copies the template&apos;s restrictions. Budgets, limits and usage are counted per person, not shared by the template.</li>
            <li>Changing a template&apos;s policy, expiry or provider scope denies the people created from it until each one is explicitly reprovisioned. Disabling, expiring or deleting a template denies them too.</li>
            <li>To revoke one person at once, disable their per-person API key. Group removal in Entra applies only to new tokens: an issued token keeps its groups until it expires.</li>
            <li>Turning this off stops Entra authentication. Static API keys are not affected.</li>
            <li>Tokens with a groups overage claim are denied. Microsoft Graph and sovereign clouds are not supported.</li>
          </ul>
        </CardContent>
      </Card>

      <Card padding={false}>
        <CardHeader title="Configuration" />
        <CardContent className="flex flex-col gap-4">
          {pending ? <p role="status" className="text-[13px] text-dd-muted">{pending === "load" ? "Loading…" : "Saving…"}</p> : null}
          {damaged ? <p role="alert" className="text-[13px] text-dd-danger">The stored configuration is invalid and is not shown. Enter the values again and save to replace it.</p> : null}
          {error ? <p role="alert" className="text-[13px] text-dd-danger">{error}</p> : null}
          {notice ? <p role="status" className="text-[13px] text-dd-success">{notice}</p> : null}

          <form onSubmit={save} className="flex flex-col gap-4" aria-busy={Boolean(pending)}>
            <Toggle label="Enable Entra ID authentication" description="Off by default. Takes effect when you save." checked={draft.enabled} disabled={locked} onChange={(enabled) => edit({ enabled })} />
            {TEXT_FIELDS.map(({ key, label, hint }) => (
              <Input key={key} label={label} name={key} hint={hint} error={fieldError(key)} value={draft[key]} disabled={locked} required={draft.enabled} autoComplete="off" spellCheck={false}
                onChange={(event) => edit({ [key]: event.target.value })} />
            ))}
            <Textarea label="Allowed client IDs" name="allowedClientIds" hint="Optional. One application (client) GUID per line. Leave blank to allow any client that holds a valid token." error={fieldError("allowedClientIds")}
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
                    <Button icon="delete" aria-label={`Remove mapping ${index + 1}`} disabled={locked} onClick={() => edit({ mappings: draft.mappings.filter((item) => item.row !== mapping.row) })}>Remove</Button>
                  </div>
                ))}
                <Button icon="add" className="self-start" disabled={locked} onClick={addMapping}>Add mapping</Button>
              </div>
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="primary" loading={pending === "save"} disabled={locked}>Save settings</Button>
              <Button disabled={Boolean(pending)} onClick={() => load()}>Reload saved settings</Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
