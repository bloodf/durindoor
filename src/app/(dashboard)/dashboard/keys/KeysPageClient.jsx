"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { requestJSON } from "../providers/workflowRequests.js";
import api from "@/shared/utils/api";
import PropTypes from "prop-types";
import { isString } from "@/shared/utils/typeChecks.js";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import PromptDialog from "@/shared/ui/components/PromptDialog.jsx";
import { filterApiKeys, groupLabelsForKey } from "./apiKeyFilters";
import Checkbox from "@/shared/ui/components/Checkbox.jsx";
import Field from "@/shared/ui/components/Field.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import StatusAlert from "../endpoint/components/StatusAlert";
import ApiKeyLimitsCard from "./components/ApiKeyLimitsCard";
import ApiKeyPolicyFields from "../endpoint/components/ApiKeyPolicyFields";
import { KeyUsageSummary, KeyLimitsModal } from "../endpoint/components/ApiKeyLimits";
import ApiKeyModelAccessModal from "../endpoint/ApiKeyModelAccessModal";
import { KEY_USAGE_POLL_MS } from "../endpoint/endpointConstants";
import {
  apiKeyPolicyDraftToPayload,
  apiKeyPolicyPatchFromDraft,
  apiKeyPolicyToDraft,
  emptyApiKeyPolicyDraft,
  formatPolicyUsage,
  isEditableApiKeyPolicy,
} from "../endpoint/apiKeyPolicy";
import {
  API_KEY_EXPIRY_PRESETS,
  expiryFromSelection,
  hasDayExpiryPreset,
  expirySelectionFromValue,
  formatKeyExpiry,
} from "../endpoint/apiKeyExpiry";

export function KeySecretNotice() {
  return <p className="text-[13px]">Store this key securely. You can reveal and copy it again from the keys list.</p>;
}

function ApiKeyRow({ apiKey, groupLabels = [], onToggle, onReveal, onRotate, onEdit, onDelete, onModelAccess, onLimits, keyUsage, copied, policyInvalid, policyUsage }) {
  const active = apiKey.isActive ?? true;
  const expiry = formatKeyExpiry(apiKey.expiresAt);
  const overflowReached = policyUsage.tokensExceeded || policyUsage.costExceeded;
  const access = apiKey.policy?.modelAccess;
  const patterns = Array.isArray(access?.patterns) ? access.patterns : [];
  const allowedCombos = Array.isArray(apiKey.allowedCombos) ? apiKey.allowedCombos : [];

  return (
    <div className="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2 py-3">
      <div className="min-w-0 flex-[1_1_19rem]">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <p className="min-w-0 text-[13px] font-semibold text-dd-text [overflow-wrap:anywhere]">{apiKey.name}</p>
          <code className="break-all font-mono text-xs text-dd-muted">{apiKey.maskedKey || "***"}</code>
          <Badge tone={active ? "success" : "warning"} size="sm">{active ? "Active" : "Paused"}</Badge>
          {apiKey.isAdmin && <Badge tone="accent" size="sm">Admin</Badge>}
          {groupLabels.map((label) => <Badge key={label} tone="neutral" size="sm">{label}</Badge>)}
          {["allow", "deny"].includes(access?.mode) && (
            <Badge tone={access.mode === "allow" ? "accent" : "warning"} size="sm" title={patterns.join(", ")}>
              {access.mode === "allow" ? "Allow" : "Blocked"} · {patterns.length} rules
            </Badge>
          )}
          {policyInvalid && <Badge tone="danger" size="sm">Invalid policy</Badge>}
          {overflowReached && <Badge tone="danger" size="sm">Limit reached</Badge>}
        </div>
        <details className="group/usage mt-1.5 text-xs text-dd-muted">
          <summary className="cursor-pointer list-none hover:text-dd-text [&::-webkit-details-marker]:hidden">
            <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className={expiry.danger ? "font-medium text-dd-danger" : ""}>{expiry.text}</span>
              <span className="dd-tnum">{policyUsage.tokens} tok · {policyUsage.cost}</span>
              {apiKey.dailyLimitTokens != null && <span>{apiKey.dailyLimitTokens.toLocaleString()}/day</span>}
              <span className="inline-flex items-center gap-1 font-medium text-dd-text">
                Details<span aria-hidden="true" className="material-symbols-outlined text-[15px] group-open/usage:rotate-180">expand_more</span>
              </span>
            </span>
          </summary>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 [overflow-wrap:anywhere]">
            {apiKey.createdAt && <span>Created {new Date(apiKey.createdAt).toLocaleDateString()}</span>}
            <span>Models · {apiKey.policy?.allowedModels?.length || "All"}</span>
            <span>Combos · {allowedCombos.length ? allowedCombos.join(", ") : "All"}</span>
            {apiKey.dailyLimitTokens == null && <span>No daily limit</span>}
          </div>
          {keyUsage && <KeyUsageSummary usage={keyUsage} />}
        </details>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <Toggle
          size="sm"
          checked={active}
          onChange={(checked) => onToggle(apiKey, checked)}
          aria-label={active ? `Pause ${apiKey.name}` : `Resume ${apiKey.name}`}
        />
        <IconButton
          icon={copied === `reveal_${apiKey.id}` ? "check" : "content_copy"}
          label={`Reveal and copy ${apiKey.name}`}
          size="sm"
          className={copied === `reveal_${apiKey.id}` ? "text-dd-success" : ""}
          onClick={() => onReveal(apiKey.id)}
        />
        <IconButton icon="edit" label={`Edit ${apiKey.name}`} size="sm" onClick={() => onEdit(apiKey)} />
        <IconButton icon="vpn_key" label={`Model access for ${apiKey.name}`} size="sm" onClick={() => onModelAccess(apiKey)} />
        <IconButton icon="speed" label={`Limits for ${apiKey.name}`} size="sm" onClick={() => onLimits(apiKey)} />
        <IconButton icon="autorenew" label={`Rotate API key ${apiKey.name}`} size="sm" onClick={() => onRotate(apiKey)} />
        <IconButton icon="delete" label={`Delete ${apiKey.name}`} size="sm" className="text-dd-danger hover:bg-dd-danger/10" onClick={() => onDelete(apiKey.id)} />
      </div>
    </div>
  );
}

ApiKeyRow.propTypes = {
  apiKey: PropTypes.object.isRequired,
  onToggle: PropTypes.func.isRequired,
  onReveal: PropTypes.func.isRequired,
  onRotate: PropTypes.func.isRequired,
  onEdit: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
  onModelAccess: PropTypes.func.isRequired,
  onLimits: PropTypes.func.isRequired,
  keyUsage: PropTypes.object,
  copied: PropTypes.string,
  policyInvalid: PropTypes.bool,
  policyUsage: PropTypes['shape']({ tokens: PropTypes.string, cost: PropTypes.string, tokensExceeded: PropTypes.bool, costExceeded: PropTypes.bool }),
};

/**
 * Shared-client read options matching a bare status-first fetch: no added
 * headers, and 2xx bodies (204/205 included) parse strictly so JSON null stays
 * distinct from an unreadable body. HTTP errors carry `status`; network and
 * parse errors do not.
 */
const STRICT_READ = { defaultHeaders: false, strictSuccessJson: true, parseEmptyJson: true };

/**
 * Shared-client write options. Callers turn an HTTP rejection (it has `status`)
 * back into the original branch from `error.body`; network, abort and strict
 * parse errors pass through untouched, and a JSON null body still throws on
 * property access. Group save and key creation stay raw: review-b-dashboard
 * pins their status-first parse lines.
 * TOLERANT_WRITE: every status, 204/205 included, parses with `{}` for an
 * unreadable body. STATUS_ONLY_WRITE: a bare request whose 2xx body is never
 * read; only a rejection body is parsed, with the same `{}` fallback.
 */
const TOLERANT_WRITE = { parseEmptyJson: true, jsonParseFallback: {} };
const STATUS_ONLY_WRITE = { defaultHeaders: false, skipSuccessBody: true, jsonParseFallback: {} };

function emptyAddKeyPolicy() {
  return emptyApiKeyPolicyDraft();
}

const expiryOptions = API_KEY_EXPIRY_PRESETS.map((preset) => ({ value: preset.value, label: preset.label }));

function KeySettings({
  expiry, setExpiry, dailyLimit, setDailyLimit, endOfDay, setEndOfDay,
  customExpiry, setCustomExpiry, admin, setAdmin, setStatus,
}) {
  return (
    <>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Input
          label="Daily token limit"
          type="number"
          min="0"
          step="1"
          value={dailyLimit}
          onChange={(event) => { setDailyLimit(event.target.value); setStatus(null); }}
          placeholder="Unlimited"
        />
        <Field label="Expiry">
          <Select
            value={expiry}
            onChange={(value) => { setExpiry(value); setStatus(null); }}
            options={expiryOptions}
            aria-label="Expiry preset"
          />
        </Field>
      </div>
      {hasDayExpiryPreset(expiry) && (
        <Checkbox
          label="Expire at end of day"
          hint="Expires at 23:59 local time on the last day."
          checked={endOfDay}
          onChange={setEndOfDay}
        />
      )}
      {expiry === "custom" && (
        <Input
          label="Custom expiry (local time)"
          type="datetime-local"
          value={customExpiry}
          onChange={(event) => { setCustomExpiry(event.target.value); setStatus(null); }}
        />
      )}
      <Checkbox
        label="Admin scope"
        hint="Allows this key to change management settings. Optional for inference and read access."
        checked={admin}
        onChange={(checked) => { setAdmin(checked); setStatus(null); }}
      />
    </>
  );
}

/** An empty list means all. Keep missing grants visible until the operator explicitly removes them. */
function RoutingAccess({ editing = false, combos, allowed, setAllowed, connections, accountIds, setAccountIds }) {
  const options = connections
    .filter((connection) => !accountIds.includes(connection.id))
    .map((connection) => ({ value: connection.id, label: `${connection.name || connection.id} (${connection.provider})` }));
  const missing = allowed.filter((name) => !combos.some((combo) => combo.name === name));
  const restricted = allowed.length > 0 || accountIds.length > 0;
  const summary = restricted
    ? `${allowed.length || "All"} combos · ${accountIds.length || "All"} accounts`
    : "Unrestricted";
  const [initiallyRestricted] = useState(restricted);

  if (!combos.length && !connections.length && !restricted) return null;
  return (
    <Disclosure title="Combos and provider accounts" summary={summary} icon="route" defaultOpen={initiallyRestricted} className="border-t border-dd-border-subtle">
      <div className="flex min-w-0 flex-col gap-3">
        {(combos.length > 0 || allowed.length > 0) && (
          <div className="flex flex-col gap-2">
            <p className="text-[13px] font-medium text-dd-text">Allowed Combos</p>
            <div
              role="region"
              tabIndex={0}
              aria-label={editing ? "Allowed combos for key" : "Allowed combos for new key"}
              className="grid max-h-40 gap-1.5 overflow-y-auto sm:grid-cols-2"
            >
              <Checkbox checked={allowed.length === 0} onChange={() => setAllowed([])} label="All combos" />
              {combos.map((combo) => (
                <Checkbox
                  key={combo.id || combo.name}
                  checked={allowed.includes(combo.name)}
                  onChange={(checked) => setAllowed((prev) => checked ? [...prev, combo.name] : prev.filter((name) => name !== combo.name))}
                  label={combo.name}
                  hint={combo.kind}
                />
              ))}
              {missing.map((name) => (
                <Checkbox
                  key={name}
                  checked
                  label={name}
                  hint="Unavailable combo. Clear to remove this grant."
                  onChange={() => setAllowed((prev) => prev.filter((entry) => entry !== name))}
                />
              ))}
            </div>
          </div>
        )}
        {(connections.length > 0 || accountIds.length > 0) && (
          <Field label="Provider accounts" hint="Leave empty for unrestricted access.">
            <Select
              value=""
              disabled={!options.length}
              placeholder="Add provider account"
              options={options}
              onChange={(value) => {
                if (value) setAccountIds((prev) => prev.includes(value) ? prev : [...prev, value]);
              }}
            />
          </Field>
        )}
        {accountIds.length > 0 && (
          <ul aria-label={editing ? "Scoped provider accounts for this key" : "Scoped provider accounts for the new key"} className="divide-y divide-dd-border-subtle">
            {accountIds.map((id) => {
              const account = connections.find((item) => item.id === id);
              return (
                <li key={id} className="flex min-w-0 items-center gap-2 py-1 text-xs">
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    {account?.name || id} · {account?.provider || "Unavailable"}
                    {editing && account?.name && <code className="ms-2 text-dd-muted">{id}</code>}
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => setAccountIds((prev) => prev.filter((value) => value !== id))}>Remove</Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Disclosure>
  );
}

function PolicySettings({ draft, ...props }) {
  const selected = draft.accessMode === "selected";
  const hasLimits = draft.maxTokens !== "" || draft.maxCostUsd !== "";
  const [initiallyRestricted] = useState(selected || hasLimits || !!draft.tokenSaver);
  const summary = [
    selected ? `${draft.allowedModels.length} selected` : "All models",
    hasLimits && "Limited",
    draft.tokenSaver && "Custom savers",
  ].filter(Boolean).join(" · ");
  return (
    <Disclosure title="Models, lifetime limits and token savers" icon="tune" summary={summary} defaultOpen={initiallyRestricted} className="border-t border-dd-border-subtle">
      <ApiKeyPolicyFields draft={draft} {...props} />
    </Disclosure>
  );
}

export default function KeysPageClient() {
  const [keys, setKeys] = useState([]);
  const [keyUsage, setKeyUsage] = useState({});
  const [limitsKey, setLimitsKey] = useState(null);
  const [modelAccessKey, setModelAccessKey] = useState(null);
  const [providerConnections, setProviderConnections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [groups, setGroups] = useState([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState([]);
  const [search, setSearch] = useState("");
  const [groupPrompt, setGroupPrompt] = useState(null);
  const [groupConfirm, setGroupConfirm] = useState(null);
  const [loadError, setLoadError] = useState("");
  // A failed key read is not "no keys", so the empty state yields to Retry.
  const [keysReadFailed, setKeysReadFailed] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyDailyLimitTokens, setNewKeyDailyLimitTokens] = useState("");
  const [newKeyIsAdmin, setNewKeyIsAdmin] = useState(false);
  const [newKeyExpiryPreset, setNewKeyExpiryPreset] = useState("never");
  const [newKeyCustomExpiresAt, setNewKeyCustomExpiresAt] = useState("");
  const [newKeyExpiryEndOfDay, setNewKeyExpiryEndOfDay] = useState(false);
  const [keyStatus, setKeyStatus] = useState(null);
  const [createStatus, setCreateStatus] = useState(null);
  const [creating, setCreating] = useState(false);
  const [savingDetails, setSavingDetails] = useState(false);
  const createPending = useRef(false);
  const keyReadVersion = useRef(0);
  // Display the secret after creation or rotation; the list masks it.
  // The modal is the only place the literal value is rendered.
  const [oneTimeSecret, setOneTimeSecret] = useState(null);
  const keyWrites = useRef(new Set());
  // Bumped after a confirmed revoke so the limits card re-reads its own key
  // list instead of showing the revoked key until its next poll.
  const [limitsRevision, setLimitsRevision] = useState(0);
  const [confirmState, setConfirmState] = useState(null);
  const [combos, setCombos] = useState([]);
  const [newKeyAllowedCombos, setNewKeyAllowedCombos] = useState([]);
  const [policyCatalog, setPolicyCatalog] = useState([]);
  const [policyCatalogLoading, setPolicyCatalogLoading] = useState(true);
  const [newKeyPolicy, setNewKeyPolicy] = useState(emptyAddKeyPolicy);
  const [newKeyProviderConnectionIds, setNewKeyProviderConnectionIds] = useState([]);
  const [editKey, setEditKey] = useState(null);
  const [editKeyAllowedCombos, setEditKeyAllowedCombos] = useState([]);
  const [editKeyExpiryPreset, setEditKeyExpiryPreset] = useState("never");
  const [editKeyDailyLimitTokens, setEditKeyDailyLimitTokens] = useState("");
  const [editKeyIsAdmin, setEditKeyIsAdmin] = useState(false);
  const [editKeyCustomExpiresAt, setEditKeyCustomExpiresAt] = useState("");
  const [editKeyExpiryEndOfDay, setEditKeyExpiryEndOfDay] = useState(false);
  const [editKeyStatus, setEditKeyStatus] = useState(null);
  const [editKeyPolicy, setEditKeyPolicy] = useState(emptyAddKeyPolicy);
  const [editKeyProviderConnectionIds, setEditKeyProviderConnectionIds] = useState([]);
  const [editKeyGroupIds, setEditKeyGroupIds] = useState([]);
  const [editKeyPolicyDirty, setEditKeyPolicyDirty] = useState(false);
  const { copied, copy, beginCopy, cancelCopy } = useCopyToClipboard();

  const fetchKeyUsage = useCallback(async () => {
    try {
      const data = await api.get("/api/keys/usage", { ...STRICT_READ, cache: "no-store", skipErrorBody: true });
      setKeyUsage(data.usage || {});
    } catch { /* usage meters are best-effort */ }
  }, []);

  useEffect(() => {
    fetchData().finally(() => setLoading(false));
    fetchPolicyCatalog();
    fetchKeyUsage();
    const timer = setInterval(fetchKeyUsage, KEY_USAGE_POLL_MS);
    return () => clearInterval(timer);
  }, [fetchKeyUsage]);

  // Every status (204 included) reads tolerantly: an unreadable body is `{}`,
  // while a JSON null body still throws on its property access, as before.
  const handleSaveLimits = async (id, limits) => {
    const data = await api.put(`/api/keys/${id}`, limits, TOLERANT_WRITE).catch((error) => {
      if (error.status === undefined) throw error;
      throw new Error(error.body.error || "Failed to save limits");
    });
    setKeys((prev) => prev.map((k) => (k.id === id ? { ...k, ...data.key } : k)));
    setLimitsRevision((value) => value + 1);
    fetchKeyUsage();
  };

  const handleSaveModelAccess = (updatedKey) => {
    if (!updatedKey) return;
    setKeys((prev) => prev.map((k) => (k.id === updatedKey.id ? { ...k, ...updatedKey } : k)));
  };

  // Raw fetch on purpose: both requests start together, a network failure of
  // either wins before any body is read, and bodies are then read lazily in order.
  const fetchData = async () => {
    const version = ++keyReadVersion.current;
    setLoadError("");
    setKeysReadFailed(false);
    try {
      const [keysRes, combosRes] = await Promise.all([
        fetch("/api/keys"),
        fetch("/api/combos"),
      ]);
      const keysData = keysRes.ok ? await keysRes.json() : await keysRes.json().catch(() => ({}));
      if (version !== keyReadVersion.current) return;
      if (keysRes.ok) {
        if (!Array.isArray(keysData?.keys)) throw new Error("The API key list is incomplete.");
        setProviderConnections(Array.isArray(keysData.providerConnections) ? keysData.providerConnections : []);
        setKeys(keysData.keys);
        setGroups(Array.isArray(keysData.groups) ? keysData.groups : []);
      } else {
        setKeysReadFailed(true);
        setLoadError(keysData.error || `API key request failed (${keysRes.status})`);
      }
      if (combosRes.ok) {
        const combosData = await combosRes.json();
        if (version !== keyReadVersion.current) return;
        const rows = combosData?.combos ?? combosData;
        setCombos(Array.isArray(rows) ? rows : []);
      }
    } catch (error) {
      if (version !== keyReadVersion.current) return;
      console.log("Error fetching data:", error);
      setKeysReadFailed(true);
      setLoadError(error.message || "Unable to load API keys");
    }
  };


  /**
   * Re-read groups and key membership from the server after a write was
   * rejected for naming a group that no longer exists. Returns the set of live
   * group ids, or null if the refresh itself failed — in which case the caller
   * leaves the operator's selection alone rather than silently discarding it.
   */
  const refreshGroupCatalog = async () => {
    try {
      const data = await api.get("/api/keys", { ...STRICT_READ, skipErrorBody: true });
      const live = data.groups || [];
      setGroups(live);
      setKeys(data.keys || []);
      const liveIds = new Set(live.map((group) => group.id));
      setSelectedGroupIds((prev) => prev.filter((id) => liveIds.has(id)));
      return liveIds;
    } catch {
      return null;
    }
  };

  const visibleKeys = filterApiKeys(keys, { selectedGroupIds, search });

  const toggleGroupFilter = (groupId) => {
    setSelectedGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  };

  const clearFilters = () => {
    setSelectedGroupIds([]);
    setSearch("");
  };

  // Raw fetch on purpose: review-b-dashboard pins this status-first parse line.
  const saveGroup = async (name) => {
    const editing = groupPrompt?.group || null;
    setGroupPrompt(null);
    try {
      const response = await fetch(editing ? `/api/key-groups/${editing.id}` : "/api/key-groups", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = response.ok ? await response.json() : await response.json().catch(() => ({}));
      if (!response.ok) {
        setLoadError(data.error || `Failed to save group (${response.status})`);
        return;
      }
      if (!data?.group?.id || !isString(data.group.name)) throw new Error("The group response is incomplete.");
      setGroups((prev) =>
        editing
          ? prev.map((group) => (group.id === data.group.id ? data.group : group))
          : [...prev, data.group].sort((a, b) => a.name.localeCompare(b.name))
      );
    } catch (error) {
      setLoadError(error.message || "Failed to save group");
    }
  };

  // Success is decided by status alone and its body is never read.
  const removeGroup = async (group) => {
    setGroupConfirm(null);
    try {
      let rejection = null;
      await api.del(`/api/key-groups/${group.id}`, STATUS_ONLY_WRITE).catch((error) => {
        if (error.status === undefined) throw error;
        rejection = error;
      });
      if (rejection) {
        setLoadError(rejection.body.error || "Failed to delete group");
        return;
      }
      setGroups((prev) => prev.filter((entry) => entry.id !== group.id));
      // Drop the deleted group from the filter and from every key's badges so
      // the list does not keep filtering on something that no longer exists.
      setSelectedGroupIds((prev) => prev.filter((id) => id !== group.id));
      setKeys((prev) =>
        prev.map((key) => ({
          ...key,
          groupIds: (key.groupIds || []).filter((id) => id !== group.id),
        }))
      );
    } catch (error) {
      setLoadError(error.message || "Failed to delete group");
    }
  };
  async function fetchPolicyCatalog() {
    try {
      const data = await api.get("/api/keys/policy-catalog", { ...STRICT_READ, skipErrorBody: true });
      setPolicyCatalog(Array.isArray(data.models) ? data.models : []);
    } catch (error) {
      // An HTTP rejection stays silent; only network and body failures are logged.
      if (error.status === undefined) console.log("Error fetching API-key policy catalog:", error);
    } finally {
      setPolicyCatalogLoading(false);
    }
  }

  // A confirmed 2xx may have issued a key even if its body was lost. Offer a
  // reveal from the refreshed list instead of inviting another secret write.
  const readCreation = async (res) => {
    try {
      const data = res.ok ? await res.json() : await res.json().catch(() => ({}));
      return data;
    } catch {
      return null;
    }
  };

  const handleCreateKey = async () => {
    // A second click can arrive before the button receives its pending state.
    if (!newKeyName.trim() || createPending.current) return;
    const dailyLimitTokens = newKeyDailyLimitTokens.trim() === "" ? null : Number(newKeyDailyLimitTokens);
    if (dailyLimitTokens !== null && (!Number.isSafeInteger(dailyLimitTokens) || dailyLimitTokens < 0)) {
      setCreateStatus({ type: "error", message: "Daily limit must be a non-negative whole number" });
      return;
    }

    let expiresAt;
    let policy;
    try {
      expiresAt = expiryFromSelection(newKeyExpiryPreset, newKeyCustomExpiresAt, Date.now(), { endOfDay: newKeyExpiryEndOfDay });
      policy = apiKeyPolicyDraftToPayload(newKeyPolicy);
    } catch (error) {
      setCreateStatus({ type: "error", message: error.message });
      return;
    }

    createPending.current = true;
    setCreating(true);
    setCreateStatus(null);
    try {
      const res = await fetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newKeyName, allowedCombos: newKeyAllowedCombos, dailyLimitTokens, expiresAt, policy, providerConnectionIds: newKeyProviderConnectionIds, isAdmin: newKeyIsAdmin }),
      });
      const data = await readCreation(res);
      if (!res.ok) {
        setCreateStatus({ type: "error", message: data?.error || "Failed to create key" });
        return;
      }

      // A successful creation must never leave a second submit action behind
      // the secret dialog while the list is being refreshed.
      resetAddModal();
      clearFilters();
      if (isString(data?.key) && data.key) {
        setOneTimeSecret({ secret: data.key, title: "API Key Created", expiresAt: data.expiresAt || null });
      } else {
        setKeyStatus({ type: "warning", message: "API key created. Use Reveal and copy in the key list to get its secret." });
      }
      setLimitsRevision((value) => value + 1);
      void fetchData();
    } catch (error) {
      console.log("Error creating key:", error);
      setCreateStatus({ type: "error", message: "Failed to create key" });
    } finally {
      createPending.current = false;
      setCreating(false);
    }
  };

  /**
   * Reveal a key and copy it. The click is an intent that stays valid only until
   * the answer is applied: unmounting, a newer reveal or explicit copy (the
   * secret modal included), or a confirmed rotate/revoke of this key makes its
   * secret or error ignored. Its write goes through the intent, so a rotate or
   * revoke that lands while the browser is still deciding withholds the fallback.
   */
  const revealAndCopyKey = async (id) => {
    const intent = beginCopy(id);
    const stale = () => !intent.isCurrent();
    setKeyStatus(null);
    try {
      const data = await api.get(`/api/keys/${id}/reveal`, STRICT_READ);
      if (stale()) return;
      if (isString(data?.key) && data.key) {
        intent.copy(data.key, `reveal_${id}`);
      } else {
        setKeyStatus({ type: "error", message: data.error || "Failed to reveal key" });
      }
    } catch (error) {
      if (stale()) return;
      setKeyStatus({ type: "error", message: error.body?.error || "Failed to reveal key" });
    }
  };

  const handleDeleteKey = (id) => {
    setKeyStatus(null);
    setConfirmState({
      title: "Delete API Key",
      message: "Delete this API key?",
      onConfirm: async () => {
        if (keyWrites.current.has(id)) return;
        keyWrites.current.add(id);
        setConfirmState((prev) => ({ ...prev, pending: true, error: "" }));
        try {
          await api.del(`/api/keys/${id}`, STATUS_ONLY_WRITE).catch((error) => {
            if (error.status === undefined) throw error;
            throw new Error(error.body.error || "Key could not be revoked. Access remains active. Retry.");
          });
          keyReadVersion.current++;
          cancelCopy(id);
          setKeys((prev) => prev.filter((key) => key.id !== id));
          // The limits card reads its own key list and only refreshes on its own
          // poll, so a revoked key would stay listed there until that poll. Ask
          // it to re-read now: it still renders what the backend returns, so a
          // revoke the server did not apply stays visible.
          setLimitsRevision((value) => value + 1);
          setConfirmState(null); setKeyStatus({ type: "success", message: "API key revoked" });
        } catch (error) {
          setConfirmState((prev) => ({ ...prev, pending: false, error: error.message || "Key could not be revoked. Retry." }));
          setKeyStatus({ type: "error", message: error.message || "Key could not be revoked" });
        } finally { keyWrites.current.delete(id); }
      },
    });
  };

  /**
   * Replace a key's secret. The server keeps the key's row, so its id, access
   * and usage survive the swap; only the credential changes. The new secret is
   * shown in the secret modal and can be revealed again from the keys list.
   */
  const handleRotateKey = (key) => {
    setKeyStatus(null);
    setConfirmState({
      title: "Rotate API Key",
      message: `Replace the secret of "${key.name}"? The current secret stops working immediately. The key keeps its id, access and usage.`,
      onConfirm: async () => {
        if (keyWrites.current.has(key.id)) return;
        keyWrites.current.add(key.id);
        setConfirmState((prev) => ({ ...prev, pending: true, error: "" }));
        try {
          const data = await api.post(`/api/keys/${key.id}/rotate`, undefined, { ...TOLERANT_WRITE, defaultHeaders: false }).catch((error) => {
            if (error.status === undefined) throw error;
            throw new Error(error.body.error || "Key could not be rotated. The current secret still works. Retry.");
          });
          cancelCopy(key.id);
          setConfirmState(null);
          if (isString(data?.key) && data.key) {
            setOneTimeSecret({ secret: data.key, title: "API Key Rotated", expiresAt: data.expiresAt || null });
            setKeyStatus({ type: "success", message: "API key rotated" });
          } else {
            setKeyStatus({ type: "warning", message: "API key rotated. Use Reveal and copy in the key list to get its new secret." });
          }
          await fetchData();
        } catch (error) {
          setConfirmState((prev) => ({ ...prev, pending: false, error: error.message || "Key could not be rotated. The current secret still works. Retry." }));
          setKeyStatus({ type: "error", message: error.message || "API key could not be rotated" });
        } finally { keyWrites.current.delete(key.id); }
      },
    });
  };

  const handleToggleKey = async (id, isActive) => {
    if (keyWrites.current.has(id)) return false;
    keyWrites.current.add(id);
    try {
      await requestJSON(`/api/keys/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isActive }) });
      keyReadVersion.current++;
      setKeys((prev) => prev.map((key) => key.id === id ? { ...key, isActive } : key));
      setKeyStatus({ type: "success", message: isActive ? "API key resumed" : "API key paused" });
      return true;
    } catch (error) {
      setKeyStatus({ type: "error", message: error.message || "API key could not be updated" });
      return false;
    } finally { keyWrites.current.delete(id); }
  };

  const requestToggleKey = (key, checked) => {
    if (key.isActive && !checked) {
      setConfirmState({
        title: "Pause API Key",
        message: `Pause API key "${key.name}"?\n\nThis key will stop working immediately but can be resumed later.`,
        onConfirm: async () => {
          setConfirmState((prev) => ({ ...prev, pending: true, error: "" }));
          if (await handleToggleKey(key.id, checked)) setConfirmState(null);
          else setConfirmState((prev) => ({ ...prev, pending: false, error: "Key could not be paused. Access remains active. Retry." }));
        },
      });
      return;
    }
    handleToggleKey(key.id, checked);
  };

  /**
   * Saves edited key details; resolves true only when the server returned the updated key.
   * HTTP rejections show the body's `error` (an unreadable body falls back to `{}`, so the
   * fixed label shows unlogged). A literal JSON `null` rejection body is read as before:
   * `null.error` throws a TypeError that is logged with the fixed label. Network, abort and
   * unreadable-success failures are logged too. A 400 naming a group re-reads the catalog.
   */
  const handleUpdateKeyDetails = async (id, allowedCombos, expiresAt, policyPatch, dailyLimitTokens = null, providerConnectionIds, groupIds, isAdmin) => {
    try {
      const payload = { allowedCombos, expiresAt, dailyLimitTokens, providerConnectionIds, groupIds };
      if (isAdmin !== undefined) payload.isAdmin = isAdmin;
      if (policyPatch) Object.assign(payload, policyPatch);
      let rejection = null;
      const data = await api.put(`/api/keys/${id}`, payload, { strictSuccessJson: true, parseEmptyJson: true, jsonParseFallback: {} })
        .catch((error) => {
          if (error.status === undefined) throw error;
          rejection = error;
          return null;
        });
      if (!rejection) {
        if (data?.key?.id !== id) throw new Error("The updated key response is incomplete.");
        keyReadVersion.current++;
        setKeys((prev) => prev.map((k) => (k.id === id ? { ...k, ...data.key } : k)));
        setLimitsRevision((value) => value + 1);
        return true;
      }
      // No optional chaining: a JSON null body must throw here, as it did before.
      const message = rejection.body.error;
      setEditKeyStatus({ type: "error", message: message || "Failed to update API key" });
      // A rejected group id means this tab is holding a group that someone
      // deleted elsewhere. Nothing was written, but the stale chip is still
      // selected, so every retry would fail the same way. Re-read the catalog
      // and drop what no longer exists, leaving the modal open with the
      // operator's other edits intact.
      if (rejection.status === 400 && /group/i.test(message || "")) {
        const live = await refreshGroupCatalog();
        if (live) setEditKeyGroupIds((prev) => prev.filter((groupId) => live.has(groupId)));
      }
    } catch (error) {
      console.log("Error updating key details:", error);
      setEditKeyStatus({ type: "error", message: "Failed to update API key" });
    }
    return false;
  };

  const beginEditKey = (key) => {
    const expiry = expirySelectionFromValue(key.expiresAt);
    setEditKey(key);
    setEditKeyAllowedCombos(Array.isArray(key.allowedCombos) ? [...key.allowedCombos] : []);
    setEditKeyProviderConnectionIds(Array.isArray(key.providerConnectionIds) ? [...key.providerConnectionIds] : []);
    setEditKeyGroupIds(Array.isArray(key.groupIds) ? [...key.groupIds] : []);
    setEditKeyExpiryPreset(expiry.selection); setEditKeyExpiryEndOfDay(false);
    setEditKeyCustomExpiresAt(expiry.customLocalValue);
    setEditKeyDailyLimitTokens(key.dailyLimitTokens == null ? "" : String(key.dailyLimitTokens));
    setEditKeyIsAdmin(key.isAdmin === true);
    setEditKeyPolicy(apiKeyPolicyToDraft(key.policy));
    setEditKeyPolicyDirty(false);
    setEditKeyStatus(null);
  };


  const resetAddModal = () => {
    setShowAddModal(false);
    setNewKeyName("");
    setNewKeyDailyLimitTokens("");
    setNewKeyIsAdmin(false);
    setNewKeyExpiryPreset("never"); setNewKeyExpiryEndOfDay(false);
    setNewKeyCustomExpiresAt("");
    setNewKeyAllowedCombos([]);
    setNewKeyPolicy(emptyApiKeyPolicyDraft());
    setNewKeyProviderConnectionIds([]);
    setCreateStatus(null);
  };

  const resetEditModal = () => {
    setEditKey(null);
    setEditKeyAllowedCombos([]);
    setEditKeyExpiryPreset("never"); setEditKeyExpiryEndOfDay(false);
    setEditKeyCustomExpiresAt("");
    setEditKeyDailyLimitTokens("");
    setEditKeyProviderConnectionIds([]);
    setEditKeyGroupIds([]);
    setEditKeyPolicy(emptyApiKeyPolicyDraft());
    setEditKeyPolicyDirty(false);
    setEditKeyStatus(null);
  };

  const openCreate = () => {
    setKeyStatus(null);
    setShowAddModal(true);
  };

  const saveEdits = async () => {
    if (!editKey || keyWrites.current.has(editKey.id)) return;
    let expiresAt;
    let policy;
    try {
      expiresAt = expiryFromSelection(editKeyExpiryPreset, editKeyCustomExpiresAt, Date.now(), { endOfDay: editKeyExpiryEndOfDay });
      policy = apiKeyPolicyPatchFromDraft(editKeyPolicy, editKeyPolicyDirty);
    } catch (error) {
      setEditKeyStatus({ type: "error", message: error.message });
      return;
    }
    const parsedLimit = editKeyDailyLimitTokens.trim() === "" ? null : Number(editKeyDailyLimitTokens);
    if (parsedLimit !== null && (!Number.isSafeInteger(parsedLimit) || parsedLimit < 0)) {
      setEditKeyStatus({ type: "error", message: "Daily limit must be a non-negative whole number" });
      return;
    }
    keyWrites.current.add(editKey.id);
    setSavingDetails(true);
    setEditKeyStatus(null);
    try {
      const updated = await handleUpdateKeyDetails(editKey.id, editKeyAllowedCombos, expiresAt, policy, parsedLimit, editKeyProviderConnectionIds, editKeyGroupIds, editKeyIsAdmin);
      if (updated) resetEditModal();
    } finally {
      keyWrites.current.delete(editKey.id);
      setSavingDetails(false);
    }
  };

  if (loading) {
    return <div role="status" aria-busy="true" aria-label="Loading API keys" className="flex h-40 items-center justify-center rounded-dd-lg border border-dd-border bg-dd-surface text-[13px] text-dd-muted">Loading API keys…</div>;
  }

  return (
    <div className="v5-dashboard-page flex min-w-0 flex-col gap-4">
      <PageHeader
        icon="vpn_key"
        title="API Keys"
        subtitle="Manage API keys and their access policies"
      />
      {loadError && keysReadFailed ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-dd border border-dd-danger bg-dd-danger/10 px-3 py-2 text-[13px] text-dd-danger" role="alert">
          <span className="min-w-0 break-words">{keys.length ? "Showing the last confirmed keys. " : "API keys could not be loaded. "}{loadError}</span>
          <Button icon="refresh" variant="secondary" size="sm" onClick={() => { fetchData(); }}>Retry</Button>
        </div>
      ) : loadError ? <StatusAlert status={{ type: "error", message: loadError }} /> : null}
      {keyStatus && (
        <div className="flex min-w-0 items-center gap-2">
          <StatusAlert status={keyStatus} className="min-w-0 flex-1 [overflow-wrap:anywhere]" />
          <IconButton icon="close" label="Dismiss key status" size="sm" onClick={() => setKeyStatus(null)} />
        </div>
      )}

      <Card padding={false}>
        <CardContent>
          {keys.length > 0 && (
            <div className="mb-1 flex flex-wrap items-end gap-3 border-b border-dd-border-subtle pb-3">
              <div className="min-w-0 flex-[1_1_12rem]">
                <Input
                  label="Search"
                  type="search"
                  icon="search"
                  size="sm"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Filter by key name"
                />
              </div>
              {groups.length > 0 && (
                <div className="flex min-w-0 flex-[1_1_12rem] flex-col gap-1.5">
                  <span className="text-xs font-medium text-dd-muted">Groups</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {groups.map((group) => {
                      const selected = selectedGroupIds.includes(group.id);
                      return (
                        <Button
                          key={group.id}
                          size="sm"
                          variant={selected ? "secondary" : "ghost"}
                          className={selected ? "text-dd-accent" : ""}
                          aria-pressed={selected}
                          onClick={() => toggleGroupFilter(group.id)}
                        >
                          {group.name}
                        </Button>
                      );
                    })}
                    {selectedGroupIds.length > 0 && (
                      <Button size="sm" variant="ghost" onClick={() => setSelectedGroupIds([])}>Clear</Button>
                    )}
                  </div>
                </div>
              )}
              <div className="ms-auto flex items-center gap-3">
                <span className="text-xs tabular-nums text-dd-muted">{visibleKeys.length} of {keys.length}</span>
                <Button icon="add" size="sm" onClick={openCreate}>Create Key</Button>
              </div>
            </div>
          )}

          {keys.length === 0 && keysReadFailed ? null : keys.length === 0 ? (
            <EmptyState
              icon="vpn_key"
              title="No API keys yet"
              message="Create your first API key to get started."
              action={{ label: "Create Key", icon: "add", onClick: openCreate }}
            />
          ) : visibleKeys.length === 0 ? (
            // Distinct from "no keys": the keys exist, the filter hides them.
            // Showing the full list instead would invite acting on the wrong one.
            <EmptyState
              icon="filter_alt_off"
              title="No keys match"
              message="No API key matches the current search and group filter."
              action={{ label: "Clear filters", onClick: clearFilters }}
            />
          ) : (
            <ul className="flex flex-col divide-y divide-dd-border-subtle" aria-label="API keys">
              {visibleKeys.map((key) => {
                const policyUsage = formatPolicyUsage(key.usage, key.policy);
                const policyInvalid = !isEditableApiKeyPolicy(key.policy);
                return (
                  <li key={key.id}>
                    <ApiKeyRow
                      apiKey={key}
                      groupLabels={groupLabelsForKey(key, groups)}
                      onToggle={requestToggleKey}
                      onReveal={revealAndCopyKey}
                      onRotate={handleRotateKey}
                      onEdit={beginEditKey}
                      onDelete={handleDeleteKey}
                      onModelAccess={setModelAccessKey}
                      onLimits={setLimitsKey}
                      keyUsage={keyUsage[key.id]}
                      copied={copied}
                      policyInvalid={policyInvalid}
                      policyUsage={policyUsage}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card padding={false}>
        <CardHeader
          icon="label"
          title="Key Groups"
          subtitle={groups.length ? "Groups label keys without changing access." : "No groups yet"}
          actions={
            <Button icon="add" variant="secondary" size="sm" onClick={() => setGroupPrompt({ group: null })}>
              New Group
            </Button>
          }
        />
        {groups.length > 0 && (
          <CardContent>
            <ul className="flex flex-col divide-y divide-dd-border-subtle">
              {groups.map((group) => {
                const memberCount = keys.filter((key) => (key.groupIds || []).includes(group.id)).length;
                return (
                  <li key={group.id} className="flex items-center gap-2 py-2">
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-dd-text">
                      {group.name}
                    </span>
                    <Badge tone="neutral" size="sm">
                      {memberCount} {memberCount === 1 ? "key" : "keys"}
                    </Badge>
                    <IconButton
                      size="sm"
                      label={`Rename ${group.name}`}
                      icon="edit"
                      onClick={() => setGroupPrompt({ group })}
                    />
                    <IconButton
                      size="sm"
                      label={`Delete ${group.name}`}
                      icon="delete"
                      className="text-dd-danger hover:text-dd-danger"
                      onClick={() => setGroupConfirm(group)}
                    />
                  </li>
                );
              })}
            </ul>
          </CardContent>
        )}
      </Card>

      <ApiKeyLimitsCard compact revision={limitsRevision} />

      <Modal
        open={showAddModal}
        title="Create API Key"
        size="lg"
        pending={creating}
        initialFocus="input"
        onClose={resetAddModal}
        footer={
          <>
            <Button variant="ghost" onClick={resetAddModal} disabled={creating}>Cancel</Button>
            <Button variant="primary" onClick={handleCreateKey} disabled={!newKeyName.trim() || creating}>
              {creating ? "Creating…" : "Create"}
            </Button>
          </>
        }
      >
        <fieldset disabled={creating} className="flex min-w-0 flex-col gap-3">
          <Input
            label="Key Name"
            value={newKeyName}
            onChange={(event) => setNewKeyName(event.target.value)}
            placeholder="Production Key"
            required
          />
          <KeySettings
            expiry={newKeyExpiryPreset}
            setExpiry={setNewKeyExpiryPreset}
            dailyLimit={newKeyDailyLimitTokens}
            setDailyLimit={setNewKeyDailyLimitTokens}
            endOfDay={newKeyExpiryEndOfDay}
            setEndOfDay={setNewKeyExpiryEndOfDay}
            customExpiry={newKeyCustomExpiresAt}
            setCustomExpiry={setNewKeyCustomExpiresAt}
            admin={newKeyIsAdmin}
            setAdmin={setNewKeyIsAdmin}
            setStatus={setCreateStatus}
          />
          <RoutingAccess
            combos={combos}
            allowed={newKeyAllowedCombos}
            setAllowed={setNewKeyAllowedCombos}
            connections={providerConnections}
            accountIds={newKeyProviderConnectionIds}
            setAccountIds={setNewKeyProviderConnectionIds}
          />
          <PolicySettings
            draft={newKeyPolicy}
            onChange={setNewKeyPolicy}
            catalog={policyCatalog}
            loading={policyCatalogLoading}
          />
          {createStatus ? <StatusAlert status={createStatus} /> : null}
        </fieldset>
      </Modal>

      {/* Creation and rotation both land here: the literal
          value is rendered once and never listed again. */}
      <Modal
        open={!!oneTimeSecret}
        title={oneTimeSecret?.title || "API Key"}
        size="md"
        onClose={() => setOneTimeSecret(null)}
      >
        <div className="flex flex-col gap-4">
          <div className="rounded-dd border border-dd-warning/30 bg-dd-warning/10 p-3 text-dd-warning">
            <KeySecretNotice />
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <div className="min-w-0 flex-1">
              <Input
                value={oneTimeSecret?.secret || ""}
                readOnly
                onFocus={(event) => event.currentTarget.select()}
                aria-label="Newly issued API key"
                className="font-mono text-[13px]"
              />
            </div>
            <Button
              variant="secondary"
              icon={copied === "one_time_secret" ? "check" : "content_copy"}
              onClick={() => copy(oneTimeSecret?.secret || "", "one_time_secret")}
            >
              {copied === "one_time_secret" ? "Copied!" : "Copy"}
            </Button>
          </div>
          <p className="text-xs text-dd-muted">
            Expiry: {oneTimeSecret?.expiresAt ? new Date(oneTimeSecret.expiresAt).toLocaleString() : "Never expires"}
          </p>
          <Button
            variant="primary"
            className="self-end"
            onClick={() => setOneTimeSecret(null)}
          >
            Done
          </Button>
        </div>
      </Modal>

      {/* Edit key access and expiry */}
      <Modal
        open={!!editKey}
        title={`Edit API Key — ${editKey?.name || ""}`}
        size="lg"
        onClose={resetEditModal}
        pending={savingDetails}
        footer={
          <>
            <Button variant="ghost" onClick={resetEditModal} disabled={savingDetails}>Cancel</Button>
            <Button variant="primary" onClick={saveEdits} disabled={savingDetails}>{savingDetails ? "Saving…" : "Save"}</Button>
          </>
        }
      >
        <fieldset disabled={savingDetails} className="flex min-w-0 flex-col gap-3">
          <KeySettings
            expiry={editKeyExpiryPreset}
            setExpiry={setEditKeyExpiryPreset}
            dailyLimit={editKeyDailyLimitTokens}
            setDailyLimit={setEditKeyDailyLimitTokens}
            endOfDay={editKeyExpiryEndOfDay}
            setEndOfDay={setEditKeyExpiryEndOfDay}
            customExpiry={editKeyCustomExpiresAt}
            setCustomExpiry={setEditKeyCustomExpiresAt}
            admin={editKeyIsAdmin}
            setAdmin={setEditKeyIsAdmin}
            setStatus={setEditKeyStatus}
          />
          {groups.length > 0 ? (
            <div className="flex flex-col gap-2">
              <Field
                label="Groups"
                hint="Organizational labels only. Groups never change what this key can access."
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {groups.map((group) => {
                    const selected = editKeyGroupIds.includes(group.id);
                    return (
                      <Button
                        key={group.id}
                        size="sm"
                        variant={selected ? "primary" : "secondary"}
                        aria-pressed={selected}
                        onClick={() =>
                          setEditKeyGroupIds((prev) =>
                            prev.includes(group.id)
                              ? prev.filter((id) => id !== group.id)
                              : [...prev, group.id]
                          )
                        }
                      >
                        {group.name}
                      </Button>
                    );
                  })}
                </div>
              </Field>
            </div>
          ) : null}
          <RoutingAccess
            editing
            combos={combos}
            allowed={editKeyAllowedCombos}
            setAllowed={setEditKeyAllowedCombos}
            connections={providerConnections}
            accountIds={editKeyProviderConnectionIds}
            setAccountIds={setEditKeyProviderConnectionIds}
          />
          {isEditableApiKeyPolicy(editKey?.policy) ? (
            <PolicySettings
              draft={editKeyPolicy}
              onChange={(next) => { setEditKeyPolicy(next); setEditKeyPolicyDirty(true); }}
              catalog={policyCatalog}
              loading={policyCatalogLoading}
              usage={editKey?.usage}
            />
          ) : (
            <StatusAlert
              status={{
                type: "error",
                message: "This key has malformed stored policy data. Other key details can be saved safely, but repair or clear the policy through the management API before editing it here.",
              }}
            />
          )}
          {editKeyStatus ? <StatusAlert status={editKeyStatus} /> : null}
        </fieldset>
      </Modal>

      {/* Confirm Modal (pause / delete) */}
      <ConfirmDialog
        open={!!confirmState}
        title={confirmState?.title || "Confirm"}
        message={<>{confirmState?.message}{confirmState?.error && <p role="alert" className="mt-3 text-dd-danger">{confirmState.error}</p>}</>}
        pending={confirmState?.pending}
        confirmLabel={confirmState?.error ? "Retry" : "Confirm"}
        tone="danger"
        onConfirm={confirmState?.onConfirm}
        onCancel={() => { if (!confirmState?.pending) setConfirmState(null); }}
      />

      {/* Group create/rename. PromptDialog, not window.prompt — the Durin DS
          rules forbid native dialogs in ported app code. */}
      <PromptDialog
        open={!!groupPrompt}
        title={groupPrompt?.group ? "Rename group" : "New group"}
        label="Group name"
        placeholder="CI"
        defaultValue={groupPrompt?.group?.name || ""}
        submitLabel={groupPrompt?.group ? "Rename" : "Create"}
        onSubmit={saveGroup}
        onCancel={() => setGroupPrompt(null)}
      />

      <ConfirmDialog
        open={!!groupConfirm}
        title="Delete group"
        message={`Delete "${groupConfirm?.name}"? The keys in it are not deleted — they simply lose this label.`}
        confirmLabel="Delete"
        tone="danger"
        onConfirm={() => removeGroup(groupConfirm)}
        onCancel={() => setGroupConfirm(null)}
      />

      {limitsKey && (
        <KeyLimitsModal
          key={limitsKey.id}
          apiKey={limitsKey}
          onClose={() => setLimitsKey(null)}
          onSave={handleSaveLimits}
        />
      )}

      {modelAccessKey && (
        <ApiKeyModelAccessModal
          key={modelAccessKey.id}
          apiKey={modelAccessKey}
          catalog={policyCatalog}
          onClose={() => setModelAccessKey(null)}
          onSave={handleSaveModelAccess}
        />
      )}
    </div>
  );
}
