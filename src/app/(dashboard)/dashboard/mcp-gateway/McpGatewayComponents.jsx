"use client";

/**
 * Presentational pieces shared by the MCP Gateway instances and keys pages.
 *
 * These moved out of the combined page unchanged when it was split: both pages
 * render rows and dialogs from the same vocabulary, and GrantsModal in
 * particular spans the split because a key's grants name instances.
 */

import { useEffect, useId, useState, useRef } from "react";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import Checkbox from "@/shared/ui/components/Checkbox.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import { StatusDot } from "@/shared/ui/components/StatusDot.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import Tooltip from "@/shared/ui/components/Tooltip.jsx";
import { get } from "@/shared/utils/api.js";
import { emptyInstance } from "./shared.js";
import { MCP_SERVER_PRESET_OPTIONS, getMcpServerPreset, presetSaveError } from "./mcpServerPresets.js";

const KIND_OPTIONS = [
  { value: "http", label: "HTTP" },
  { value: "sse", label: "SSE" },
  { value: "npx", label: "npx" },
  { value: "python", label: "Python" },
  { value: "docker", label: "Docker" },
  { value: "command", label: "Command" },
];
const TRANSPORT_OPTIONS = [
  { value: "http", label: "http" },
  { value: "sse", label: "sse" },
  { value: "stdio", label: "stdio" },
];

export function StatusBadge({ instance }) {
  if (!instance.enabled) return <Badge size="sm" tone="neutral" icon="pause">disabled</Badge>;
  if (!instance.oauth) return <Badge size="sm" tone="success" icon="check_circle">enabled</Badge>;
  if (instance.oauthStatus === "connected") return <Badge size="sm" tone="success" icon="check_circle">connected</Badge>;
  return <Badge size="sm" tone="warning" icon="login">needs login</Badge>;
}

export function NewKeyDialog({ onClose, onCreate }) {
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const formId = useId();
  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true; setPending(true); setError("");
    try { await onCreate(name.trim() || null); }
    catch (caught) { setError(caught.message || "Key could not be created. Retry."); }
    finally { submitting.current = false; setPending(false); }
  }
  return <Modal open pending={pending} onClose={onClose} title="Name gateway key" subtitle="Optional. Leave blank to create an unnamed key." size="sm" footer={<><Button size="sm" variant="secondary" icon="close" disabled={pending} onClick={onClose}>Cancel</Button><Button size="sm" form={formId} type="submit" variant="primary" icon="vpn_key" loading={pending}>{error ? "Retry" : "Create key"}</Button></>}><form id={formId} onSubmit={submit}><Input label="Key name" value={name} disabled={pending} onChange={(event) => setName(event.target.value)} placeholder="Optional descriptive name" autoFocus />{error && <p role="alert" className="mt-3 text-dd-danger">{error}</p>}</form></Modal>;
}

export function InstancesPanel({ instances, loading, error = null, onRetry, testResults, onToggle, onTest, onConnect, onEdit, onDelete }) {
  const failed = Boolean(error) && !loading;
  return <Card padding={false}><CardHeader icon="dns" title="Instances" subtitle={`${instances.length} registered`} /><CardContent>
    {failed ? <div role="alert" className="flex flex-wrap items-center gap-3 text-dd-danger"><span>Instances could not be loaded. {error}</span>{onRetry ? <Button size="sm" icon="refresh" variant="secondary" onClick={onRetry}>Retry</Button> : null}</div> : loading ? <div role="status" className="flex items-center gap-2 py-8 text-dd-muted"><span aria-hidden="true" className="material-symbols-outlined animate-spin motion-reduce:animate-none">progress_activity</span>Loading instances…</div> : instances.length === 0 ? <EmptyState icon="dns" title="No instances yet" message="Register an upstream MCP server to expose its tools through this gateway." /> : <div className="divide-y divide-dd-border-subtle">{instances.map((instance) => <InstanceRow key={instance.id} instance={instance} test={testResults[instance.id]} onToggle={onToggle} onTest={onTest} onConnect={onConnect} onEdit={onEdit} onDelete={onDelete} />)}</div>}
  </CardContent></Card>;
}
export function InstanceRow({ instance, test, onToggle, onTest, onConnect, onEdit, onDelete }) {
  const endpoint = instance.transport === "stdio" ? `${instance.command} ${(Array.isArray(instance.args) ? instance.args : []).join(" ")}` : instance.url;
  const failedLogin = /requires re-login|upstream 40[13]/.test(test?.error ?? "");
  return <article className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"><div className="min-w-0 flex-1 basis-56 [overflow-wrap:anywhere]"><div className="flex flex-wrap items-center gap-2"><span className="font-mono text-[13px] font-semibold text-dd-text">{instance.slug}</span><Badge size="sm" tone="neutral">{instance.kind}</Badge>{instance.kind !== instance.transport && <Badge size="sm" tone="neutral">{instance.transport}</Badge>}{instance.oauth ? <Badge size="sm" tone="info" icon="lock">OAuth</Badge> : null}<StatusBadge instance={instance} /></div><p className="mt-1 truncate font-mono text-xs text-dd-muted" title={endpoint}>{endpoint}</p>{test && !test.loading ? <TestResult test={test} onConnect={() => onConnect(instance.id)} showLogin={failedLogin} /> : null}</div><div className="ms-auto flex flex-wrap items-center gap-1"><Toggle size="sm" checked={Boolean(instance.enabled)} onChange={(value) => onToggle(instance.id, value)} aria-label={instance.enabled ? "Disable instance" : "Enable instance"} /><Button size="sm" variant="secondary" icon="play_arrow" loading={test?.loading} onClick={() => onTest(instance.id)}>Test</Button>{instance.oauth ? <Button size="sm" variant="secondary" icon="login" onClick={() => onConnect(instance.id)}>{instance.oauthStatus === "connected" ? "Re-login" : "Login"}</Button> : null}<Tooltip content="Edit instance"><IconButton icon="edit" label={`Edit ${instance.slug}`} onClick={() => onEdit(instance)} /></Tooltip><Tooltip content="Delete instance"><IconButton icon="delete" label={`Delete ${instance.slug}`} onClick={() => onDelete(instance.id)} /></Tooltip></div></article>;
}
export function TestResult({ test, onConnect, showLogin }) {
  return <div className="mt-3 flex flex-wrap items-center gap-2 text-xs" role="status">{test.ok ? <><StatusDot tone="success" label={`${test.toolCount} tools discovered`} />{test.sample?.length ? <Disclosure title="Tool sample"><span className="break-words text-dd-muted">Sample: {test.sample.map((sample) => sample.name).join(", ")}</span></Disclosure> : null}</> : <><StatusDot tone="danger" label={`Test failed: ${test.error}`} />{showLogin ? <Button size="sm" variant="secondary" icon="login" onClick={onConnect}>Login</Button> : null}</>}</div>;
}
export function KeysPanel({ keys, loading, error, onRetry, copied, revealFailedId = null, onEdit, onReveal, onDelete }) {
  return <Card padding={false}><CardHeader icon="vpn_key" title="Gateway keys" subtitle={`${keys.length} issued`} /><CardContent>{error ? <div role="alert" className="mb-3 flex flex-wrap items-center gap-3 text-dd-danger"><span>{keys.length ? "Showing last confirmed keys. " : "Keys could not be loaded. "}{error}</span><Button size="sm" icon="refresh" variant="secondary" onClick={onRetry}>Retry</Button></div> : null}{loading ? <div role="status" className="flex items-center gap-2 py-8 text-dd-muted"><span aria-hidden="true" className="material-symbols-outlined animate-spin motion-reduce:animate-none">progress_activity</span>Loading keys…</div> : error && keys.length === 0 ? null : keys.length === 0 ? <EmptyState icon="key" title="No gateway keys yet" message="Mint a key for each harness that needs access to this gateway." /> : <div className="divide-y divide-dd-border-subtle">{keys.map((key) => <KeyRow key={key.id} gatewayKey={key} copied={copied} revealFailed={revealFailedId === key.id} onEdit={onEdit} onReveal={onReveal} onDelete={onDelete} />)}</div>}</CardContent></Card>;
}
/** One key. `revealFailed` shows the page's fixed copy-failure message under this row only. */
export function KeyRow({ gatewayKey, copied, revealFailed = false, onEdit, onReveal, onDelete }) {
  return <article className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"><div className="min-w-0 flex-1 basis-56 [overflow-wrap:anywhere]"><p className="font-medium text-dd-text">{gatewayKey.name ?? <span className="text-dd-muted">Unnamed key</span>}</p><p className="mt-1 text-xs text-dd-muted">{gatewayKey.machineId ? `Machine ${gatewayKey.machineId.slice(0, 8)}… · ` : ""}Created {gatewayKey.createdAt?.slice(0, 10) ?? "unknown"}</p></div><div className="flex flex-wrap items-center gap-1"><Tooltip content="Manage instance grants"><IconButton icon="tune" label="Manage grants" onClick={() => onEdit(gatewayKey.id)} /></Tooltip><Button size="sm" variant="secondary" icon={copied === `reveal_${gatewayKey.id}` ? "check" : "content_copy"} onClick={() => onReveal(gatewayKey.id)}>{copied === `reveal_${gatewayKey.id}` ? "Copied" : "Copy key"}</Button><Tooltip content="Delete key"><IconButton icon="delete" label="Delete key" onClick={() => onDelete(gatewayKey.id)} /></Tooltip></div>{revealFailed ? <p role="alert" className="basis-full text-xs text-dd-danger [overflow-wrap:anywhere]">Couldn’t copy the key. Check the connection and try again.</p> : null}</article>;
}
export function CreatedKeyDialog({ createdKey, copied, copy, onClose }) {
  return <Modal open onClose={onClose} title="Gateway key created" subtitle="Copy this value now. It will not be shown again." size="md" footer={<Button size="sm" variant="primary" onClick={onClose}>Done</Button>}><div className="flex flex-col gap-3 sm:flex-row sm:items-start"><Input value={createdKey.key} readOnly aria-label="Newly issued gateway key" className="min-w-0 flex-1 font-mono text-xs" /><Button size="sm" variant="secondary" icon={copied === "created-key" ? "check" : "content_copy"} onClick={() => copy(createdKey.key, "created-key")}>{copied === "created-key" ? "Copied" : "Copy"}</Button></div></Modal>;
}
export function InstanceEditModal({ initial, onClose, onSave }) {
  const [form, setForm] = useState({ ...emptyInstance(), ...initial });
  const [presetId, setPresetId] = useState("custom");
  const [presetError, setPresetError] = useState(null);
  const isHttpLike = form.transport === "http" || form.transport === "sse";
  const patch = (value) => setForm((current) => ({ ...current, ...value }));
  const selectPreset = (id) => {
    setPresetId(id);
    setPresetError(null);
    if (id === "custom") return;
    const { id: _id, label: _label, hint: _hint, setup: _setup, docs: _docs, requirements: _requirements, ...config } = getMcpServerPreset(id);
    setForm((current) => ({ ...emptyInstance(), ...config, providerConnectionId: undefined, enabled: current.enabled }));
  };
  // Keep one save in flight, including the refresh that follows a successful write.
  const saving = useRef(false);
  const [pending, setPending] = useState(false);
  const [saveError, setSaveError] = useState("");
  const save = async () => {
    if (saving.current) return;
    setSaveError("");
    const error = presetSaveError(getMcpServerPreset(presetId), form);
    if (error) { setPresetError(error); return; }
    setPresetError(null);
    saving.current = true;
    setPending(true);
    try {
      await onSave(form);
    } catch {
      setSaveError("Could not save this instance. Check the connection and retry.");
    } finally {
      saving.current = false;
      setPending(false);
    }
  };
  return <Modal open pending={pending} onClose={onClose} title={form.id ? "Edit instance" : "New instance"} size="lg" footer={<><Button size="sm" variant="secondary" onClick={onClose} disabled={pending}>Cancel</Button><Button size="sm" variant="primary" icon="save" loading={pending} onClick={save}>Save</Button></>}><div className="flex flex-col gap-3">{saveError && <p role="alert" className="text-dd-danger">{saveError}</p>}{!form.id ? <><FormSelect label="Server preset" value={presetId} options={MCP_SERVER_PRESET_OPTIONS} onChange={selectPreset} /><PresetGuidance preset={getMcpServerPreset(presetId)} error={presetError} /></> : null}<div className="grid gap-3 sm:grid-cols-2"><Input label="Slug" required value={form.slug} onChange={(event) => patch({ slug: event.target.value.toLowerCase() })} placeholder="jira-acme" hint="Lowercase letters, digits, dashes; 2–40 characters; no __." /><Input label="Title" value={form.title} onChange={(event) => patch({ title: event.target.value })} placeholder="Jira (Acme)" /></div><div className="grid gap-3 sm:grid-cols-2"><FormSelect label="Kind" value={form.kind} options={KIND_OPTIONS} onChange={(value) => patch({ kind: value })} /><FormSelect label="Transport" value={form.transport} options={TRANSPORT_OPTIONS} onChange={(value) => patch({ transport: value })} /></div>{isHttpLike ? <><Input label="URL" required value={form.url} onChange={(event) => patch({ url: event.target.value })} placeholder="https://mcp.example.com/mcp" /><Input label="Headers (JSON object)" value={form.headers} onChange={(event) => patch({ headers: event.target.value })} hint="Merged into each request; cannot override Content-Type, Accept, or mcp-* headers." /><Input label="Provider connection ID (optional)" value={form.providerConnectionId || ""} onChange={(event) => patch({ providerConnectionId: event.target.value || undefined })} placeholder="e.g. conn-…" hint="Resolves stored z.ai API credentials for supported MCP URLs." /></> : <><Input label="Command" required value={form.command} onChange={(event) => patch({ command: event.target.value })} placeholder="npx" /><Input label="Args (JSON array)" value={form.args} onChange={(event) => patch({ args: event.target.value })} hint={'e.g. ["-y", "@browsermcp/mcp@latest"]'} /><Input label="Env (JSON object)" value={form.env} onChange={(event) => patch({ env: event.target.value })} hint={'e.g. {"API_KEY":"..."}'} /></>}<div className="grid gap-3 sm:grid-cols-2"><Toggle checked={form.oauth} onChange={(oauth) => patch({ oauth })} label="Requires OAuth" description="Instance needs browser login authorization." /><Toggle checked={form.enabled} onChange={(enabled) => patch({ enabled })} label="Enabled" description="Expose this instance through gateway." /></div></div></Modal>;
}
function PresetGuidance({ preset, error }) {
  if (preset.id === "custom") return <p className="text-xs text-dd-muted">{preset.setup}</p>;
  return <div className="rounded-dd bg-dd-surface-2 p-3 text-xs text-dd-muted" role={error ? "alert" : undefined}><p>{error ?? preset.setup}</p>{preset.docs ? <a className="mt-2 inline-flex min-h-dd-control-sm items-center text-dd-accent underline outline-none focus-visible:shadow-dd-focus" href={preset.docs} target="_blank" rel="noreferrer">Official setup documentation</a> : null}</div>;
}
export function FormSelect({ label, value, options, onChange }) { return <label className="flex flex-col gap-1.5 text-xs font-medium text-dd-muted">{label}<Select value={value} options={options} onChange={onChange} aria-label={label} /></label>; }
/**
 * The label a failed grants read shows.
 *
 * An HTTP refusal carries the parsed body and the status, so the server's own
 * message wins and the fixed status label is the fallback — the same priority
 * the raw fetch had. The raw fetch read `body.error` unguarded, so a refusal
 * whose body is a literal JSON null failed on that read and showed the
 * TypeError's own message; the read below is deliberately unguarded too, and
 * its failure is caught here so it becomes the label instead of escaping the
 * catch block and stranding the loading state. A transport failure carries no
 * body and keeps the raw network message, so a dropped connection is never
 * reported as an HTTP status.
 */
function grantsFailureMessage(caught) {
  if (caught instanceof Error && caught.body !== undefined) {
    try {
      return caught.body.error ?? `Failed to load grants (${caught.status})`;
    } catch (readFailure) {
      return readFailure instanceof Error ? readFailure.message : "Failed to load grants";
    }
  }
  return caught instanceof Error ? caught.message : "Failed to load grants";
}

/**
 * `instancesLoading` and `instancesError` are separate from this modal's own
 * grants fetch because the two race: the keys page loads instances when the
 * modal opens, so a fast grants response can arrive while the instance list is
 * still in flight, or after it has failed.
 *
 * Both cases leave `allInstances` empty, and neither means "none exist". The
 * modal therefore distinguishes three states — still loading, failed to load,
 * genuinely empty — and disables saving for the first two. Saving against a
 * list that never arrived would replace the key's real grants with an empty
 * set, silently revoking every instance it could reach.
 */
export function GrantsModal({ keyId, allInstances, instancesLoading = false, instancesError = null, onRetryInstances, onClose, onSave }) {
  const [grants, setGrants] = useState(new Set()); const [grantsLoading, setGrantsLoading] = useState(true); const [grantsError, setGrantsError] = useState(null);
  const saving = useRef(false);
  const [pending, setPending] = useState(false);
  const [saveError, setSaveError] = useState("");
  // A failed grants read is the dangerous one: it leaves the checkbox set
  // empty, which looks exactly like "this key grants nothing", and saving that
  // would PUT an empty list and revoke every instance the key could reach.
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        // A bare read: the endpoint takes no JSON body, so the request keeps
        // its single-argument shape and sends no Content-Type.
        // Only parse failures (including empty 204/205 bodies) fall back to {}.
        // A JSON null body stays null, so the property read below fails into
        // the error state, exactly as the original raw fetch did.
        const body = await get(`/api/mcp-gateway/keys/${keyId}`, {
          defaultHeaders: false, parseEmptyJson: true, jsonParseFallback: {}
        });
        if (!live) return;
        setGrants(new Set(Array.isArray(body.grants) ? body.grants : []));
      } catch (caught) {
        if (!live) return;
        setGrantsError(grantsFailureMessage(caught));
      } finally {
        if (live) setGrantsLoading(false);
      }
    })();
    return () => { live = false; };
  }, [keyId]);
  const loading = grantsLoading || instancesLoading;
  const loadError = grantsError || instancesError;
  /**
   * Save the selection once at a time. The ref is the guard, because a second
   * click can land before React re-renders with `pending`; `pending` then locks
   * the boxes and the ways out of the modal. The modal closes only when `onSave`
   * reports success. A refusal `onSave` already reported returns false and adds
   * no second error here; a rejection propagates unchanged.
   */
  async function save() {
    if (saving.current) return;
    saving.current = true; setPending(true); setSaveError("");
    let saved;
    try {
      saved = await onSave(keyId, [...grants]);
    } finally {
      saving.current = false; setPending(false);
    }
    if (saved) onClose();
  }
  /**
   * The Save click. A real click awaits nothing, so this observes the rejection
   * itself and shows a short fixed alert, never the error. The same promise is
   * returned, so an awaiter still sees the original rejection (or `undefined`).
   */
  function onSaveClick() {
    const result = save();
    result.catch(() => setSaveError("Grants could not be saved. Check the connection and retry."));
    return result;
  }
  function toggle(id) { if (saving.current) return; setGrants((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; }); }
  return <Modal open pending={pending} onClose={onClose} title="Manage instance grants" subtitle="Choose which instances this key can access." size="md" footer={<><Button size="sm" variant="secondary" disabled={pending} onClick={onClose}>Cancel</Button><Button size="sm" variant="primary" icon="save" loading={pending} disabled={loading || Boolean(loadError)} onClick={onSaveClick}>Save grants</Button></>}>{loading ? <div className="flex items-center gap-2 py-8 text-dd-muted"><span aria-hidden="true" className="material-symbols-outlined animate-spin motion-reduce:animate-none">progress_activity</span>Loading grants…</div> : loadError ? <EmptyState icon="error" title={grantsError ? "Current grants could not be loaded" : "Instances could not be loaded"} message={`${loadError}. Grants cannot be changed until they load, so nothing is saved by mistake.`} action={!grantsError && onRetryInstances ? { label: "Retry", icon: "refresh", onClick: onRetryInstances } : undefined} /> : allInstances.length === 0 ? <EmptyState icon="dns" title="No instances exist yet" message="Create an instance before assigning grants." /> : <div tabIndex={0} aria-label="Available instances" className="flex max-h-96 flex-col gap-1 overflow-y-auto" role="region">{allInstances.map((instance) => <Checkbox key={instance.id} checked={grants.has(instance.id)} disabled={pending} onChange={() => toggle(instance.id)} label={<span className="flex flex-wrap items-center gap-2"><span className="font-mono text-[13px]">{instance.slug}</span><Badge size="sm" tone="neutral">{instance.kind}</Badge></span>} />)}</div>}{saveError && <p role="alert" className="mt-3 text-dd-danger">{saveError}</p>}</Modal>;
}
