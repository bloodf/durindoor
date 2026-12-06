"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { requestJSON } from "../providers/workflowRequests.js";
import api from "@/shared/utils/api";
import PropTypes from "prop-types";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import PromptDialog from "@/shared/ui/components/PromptDialog.jsx";
import { filterApiKeys, groupLabelsForKey } from "./apiKeyFilters";
import DataTable from "@/shared/ui/components/DataTable.jsx";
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
import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";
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
  const uiV5 = useUiV5();
  const active = apiKey.isActive ?? true;
  const expiry = formatKeyExpiry(apiKey.expiresAt);
  const overflowReached = policyUsage.tokensExceeded || policyUsage.costExceeded;
  return (
    <div
      className={`group flex flex-col gap-3 rounded-dd-lg px-3 py-3 transition-colors hover:bg-dd-surface-2 sm:flex-row sm:items-start ${
        active ? "" : "opacity-60"
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-[13px] font-semibold text-dd-text">{apiKey.name}</p>
          <Badge tone={active ? "success" : "warning"} size="sm">
            <span className="flex items-center gap-1">
              <span aria-hidden="true" className={`block size-1.5 rounded-full ${active ? "bg-dd-success" : "bg-dd-warning"}`} />
              {active ? "Active" : "Paused"}
            </span>
          </Badge>
          {apiKey.isAdmin ? <Badge tone="accent" size="sm">Admin</Badge> : null}
          {groupLabels.map((label) => (
            <Badge key={label} tone="accent" size="sm">{label}</Badge>
          ))}
          {apiKey.policy?.modelAccess?.mode === "allow" ? (
            <Badge tone="accent" size="sm" title={apiKey.policy.modelAccess.patterns.join(", ")}>
              Allow: {apiKey.policy.modelAccess.patterns.length} rules
            </Badge>
          ) : null}
          {apiKey.policy?.modelAccess?.mode === "deny" ? (
            <Badge tone="warning" size="sm" title={apiKey.policy.modelAccess.patterns.join(", ")}>
              Blocked: {apiKey.policy.modelAccess.patterns.length} rules
            </Badge>
          ) : null}
        </div>
        <code className="mt-1 block font-mono text-xs text-dd-muted">{apiKey.maskedKey || "***"}</code>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 rounded-dd bg-dd-surface-2 px-1.5 py-0.5 text-dd-muted">
            <span aria-hidden="true" className="material-symbols-outlined text-[13px] leading-none">schedule</span>
            Created {new Date(apiKey.createdAt).toLocaleDateString()}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-dd px-1.5 py-0.5 ${
              expiry.danger
                ? "border border-dd-danger/30 bg-dd-danger/10 text-dd-danger"
                : "bg-dd-surface-2 text-dd-muted"
            }`}
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[13px] leading-none">event</span>
            {expiry.text}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-dd px-1.5 py-0.5 ${
              policyInvalid || overflowReached
                ? "border border-dd-danger/30 bg-dd-danger/10 text-dd-danger"
                : "bg-dd-surface-2 text-dd-muted"
            }`}
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[13px] leading-none">tune</span>
            {policyInvalid
              ? "Invalid policy"
              : `Models: ${apiKey.policy?.allowedModels?.length ? apiKey.policy.allowedModels.length : "All"}`}
          </span>
          <span className="inline-flex items-center gap-1 rounded-dd bg-dd-surface-2 px-1.5 py-0.5 text-dd-muted">
            <span aria-hidden="true" className="material-symbols-outlined text-[13px] leading-none">data_usage</span>
            <span className="dd-tnum">{policyUsage.tokens} tok · {policyUsage.cost}</span>
            {overflowReached ? " · limit reached" : ""}
          </span>
          <span className="inline-flex items-center gap-1 rounded-dd bg-dd-surface-2 px-1.5 py-0.5 text-dd-muted">
            <span aria-hidden="true" className="material-symbols-outlined text-[13px] leading-none">speed</span>
            {apiKey.dailyLimitTokens == null ? "No daily limit" : `${apiKey.dailyLimitTokens.toLocaleString()}/day`}
          </span>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          <span className="text-[11px] text-dd-muted">Combos:</span>
          {Array.isArray(apiKey.allowedCombos) && apiKey.allowedCombos.length > 0 ? (
            apiKey.allowedCombos.map((c) => (
              <span
                key={c}
                className="rounded-dd bg-dd-accent-soft px-1.5 py-0.5 text-[11px] text-dd-accent"
              >
                {c}
              </span>
            ))
          ) : (
            <span className="rounded-dd bg-dd-accent-soft px-1.5 py-0.5 text-[11px] text-dd-accent">All</span>
          )}
        </div>
        {keyUsage && <KeyUsageSummary usage={keyUsage} />}
      </div>
      <div className={`flex w-full shrink-0 justify-end gap-1 sm:w-auto${uiV5 ? " flex-wrap" : ""}`}>
        <Toggle
          size="sm"
          checked={active}
          onChange={(checked) => onToggle(apiKey, checked)}
          aria-label={active ? `Pause ${apiKey.name}` : `Resume ${apiKey.name}`}
        />
        <IconButton
          icon="vpn_key"
          label={`Model access for ${apiKey.name}`}
          variant="ghost"
          size="md"
          className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
          onClick={() => onModelAccess(apiKey)}
        />
        <IconButton
          icon="speed"
          label={`Limits for ${apiKey.name}`}
          variant="ghost"
          size="md"
          className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
          onClick={() => onLimits(apiKey)}
        />
        <IconButton
          icon={copied === `reveal_${apiKey.id}` ? "check" : "content_copy"}
          label={`Reveal and copy ${apiKey.name}`}
          variant="ghost"
          size="md"
          className={`opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 ${
            copied === `reveal_${apiKey.id}` ? "text-dd-success" : ""
          }`}
          onClick={() => onReveal(apiKey.id)}
        />
        <IconButton
          icon="autorenew"
          label={`Rotate API key ${apiKey.name}`}
          variant="ghost"
          size="md"
          className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
          onClick={() => onRotate(apiKey)}
        />
        <IconButton
          icon="edit"
          label={`Edit ${apiKey.name}`}
          variant="ghost"
          size="md"
          className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
          onClick={() => onEdit(apiKey)}
        />
        <IconButton
          icon="delete"
          label={`Delete ${apiKey.name}`}
          variant="ghost"
          size="md"
          className="text-dd-danger opacity-100 hover:bg-dd-danger/10 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
          onClick={() => onDelete(apiKey.id)}
        />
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

export default function KeysPageClient() {
  const uiV5 = useUiV5();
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
  // V5 only: a failed key read is not "no keys", so the empty state yields to Retry.
  const [keysReadFailed, setKeysReadFailed] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyDailyLimitTokens, setNewKeyDailyLimitTokens] = useState("");
  const [newKeyIsAdmin, setNewKeyIsAdmin] = useState(false);
  const [newKeyExpiryPreset, setNewKeyExpiryPreset] = useState("never");
  const [newKeyCustomExpiresAt, setNewKeyCustomExpiresAt] = useState("");
  const [newKeyExpiryEndOfDay, setNewKeyExpiryEndOfDay] = useState(false);
  const [keyStatus, setKeyStatus] = useState(null);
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
  const { copied, copy } = useCopyToClipboard();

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
    fetchKeyUsage();
  };

  const handleSaveModelAccess = (updatedKey) => {
    if (!updatedKey) return;
    setKeys((prev) => prev.map((k) => (k.id === updatedKey.id ? { ...k, ...updatedKey } : k)));
  };

  // Raw fetch on purpose: both requests start together, a network failure of
  // either wins before any body is read, and bodies are then read lazily in order.
  const fetchData = async () => {
    setLoadError("");
    setKeysReadFailed(false);
    try {
      const [keysRes, combosRes] = await Promise.all([
        fetch("/api/keys"),
        fetch("/api/combos"),
      ]);
      const keysData = keysRes.ok ? await keysRes.json() : await keysRes.json().catch(() => ({}));
      if (keysRes.ok) {
        setProviderConnections(keysData.providerConnections || []);
        setKeys(keysData.keys || []);
        setGroups(keysData.groups || []);
      } else {
        setKeysReadFailed(true);
        setLoadError(keysData.error || `API key request failed (${keysRes.status})`);
      }
      if (combosRes.ok) {
        const combosData = await combosRes.json();
        setCombos(combosData.combos || combosData || []);
      }
    } catch (error) {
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
      setPolicyCatalog(data.models || []);
    } catch (error) {
      // An HTTP rejection stays silent; only network and body failures are logged.
      if (error.status === undefined) console.log("Error fetching API-key policy catalog:", error);
    } finally {
      setPolicyCatalogLoading(false);
    }
  }

  // Creation stays on raw fetch: tests/unit/review-b-dashboard.test.js pins this
  // status-first parse line, so the secret-issuing write is left as it was.
  const handleCreateKey = async () => {
    if (!newKeyName.trim()) return;

    try {
      const dailyLimitTokens = newKeyDailyLimitTokens.trim() === "" ? null : Number(newKeyDailyLimitTokens);
      if (dailyLimitTokens !== null && (!Number.isSafeInteger(dailyLimitTokens) || dailyLimitTokens < 0)) return;

      let expiresAt;
      let policy;
      try {
        expiresAt = expiryFromSelection(newKeyExpiryPreset, newKeyCustomExpiresAt, Date.now(), { endOfDay: newKeyExpiryEndOfDay });
        policy = apiKeyPolicyDraftToPayload(newKeyPolicy);
      } catch (error) {
        setKeyStatus({ type: "error", message: error.message });
        return;
      }

      const res = await fetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newKeyName, allowedCombos: newKeyAllowedCombos, dailyLimitTokens, expiresAt, policy, providerConnectionIds: newKeyProviderConnectionIds, isAdmin: newKeyIsAdmin }),
      });
      const data = res.ok ? await res.json() : await res.json().catch(() => ({}));

      if (res.ok) {
        setOneTimeSecret({ secret: data.key, title: "API Key Created", expiresAt: data.expiresAt || null });
        await fetchData();
        setNewKeyName("");
        setNewKeyDailyLimitTokens("");
        setNewKeyIsAdmin(false);
        setNewKeyExpiryPreset("never"); setNewKeyExpiryEndOfDay(false);
        setNewKeyCustomExpiresAt("");
        setNewKeyAllowedCombos([]);
        setNewKeyProviderConnectionIds([]);
        setNewKeyPolicy(emptyApiKeyPolicyDraft());
        setKeyStatus(null);
        setShowAddModal(false);
      } else {
        setKeyStatus({ type: "error", message: data.error || "Failed to create key" });
      }
    } catch (error) {
      console.log("Error creating key:", error);
      setKeyStatus({ type: "error", message: "Failed to create key" });
    }
  };

  const revealAndCopyKey = async (id) => {
    try {
      const data = await api.get(`/api/keys/${id}/reveal`, STRICT_READ);
      if (data.key) {
        copy(data.key, `reveal_${id}`);
      } else {
        setKeyStatus({ type: "error", message: data.error || "Failed to reveal key" });
      }
    } catch (error) {
      setKeyStatus({ type: "error", message: error.body?.error || "Failed to reveal key" });
    }
  };

  const handleDeleteKey = (id) => {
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
          setConfirmState(null);
          setOneTimeSecret({ secret: data.key, title: "API Key Rotated", expiresAt: data.expiresAt || null });
          setKeyStatus({ type: "success", message: "API key rotated" });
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
        setKeys((prev) => prev.map((k) => (k.id === id ? data.key : k)));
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
    setKeyStatus(null);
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

  const expiryOptions = API_KEY_EXPIRY_PRESETS.map((preset) => ({ value: preset.value, label: preset.label }));
  const addKeyProviderOptions = providerConnections
    .filter((connection) => !newKeyProviderConnectionIds.includes(connection.id))
    .map((connection) => ({
      value: connection.id,
      label: `${connection.name || connection.id} (${connection.provider})`,
    }));
  const editKeyProviderOptions = providerConnections
    .filter((connection) => !editKeyProviderConnectionIds.includes(connection.id))
    .map((connection) => ({
      value: connection.id,
      label: `${connection.name || connection.id} (${connection.provider})`,
    }));

  if (loading) {
    if (uiV5) return <div role="status" aria-busy="true" aria-label="Loading API keys" className="flex h-40 items-center justify-center rounded-dd-lg border border-dd-border bg-dd-surface text-[13px] text-dd-muted">Loading API keys…</div>;
    return <div className="h-40 rounded-dd-lg border border-dd-border bg-dd-surface" aria-label="Loading API keys" />;
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        icon="vpn_key"
        title="API Keys"
        subtitle="Manage API keys and their access policies"
      />
      {loadError && uiV5 && keysReadFailed ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-dd border border-dd-danger bg-dd-danger/10 px-3 py-2 text-[13px] text-dd-danger" role="alert">
          <span className="min-w-0 break-words">{keys.length ? "Showing the last confirmed keys. " : "API keys could not be loaded. "}{loadError}</span>
          <Button icon="refresh" variant="secondary" size="sm" onClick={() => { fetchData(); }}>Retry</Button>
        </div>
      ) : loadError ? <StatusAlert status={{ type: "error", message: loadError }} /> : null}
      {/* API Keys */}
      <Card padding={false}>
        <CardHeader
          icon="vpn_key"
          title="API Keys"
          actions={
            keys.length > 0 ? (
              <Button icon="add" onClick={() => setShowAddModal(true)}>Create Key</Button>
            ) : null
          }
        />
        <CardContent>
          {keys.length > 0 ? (
            <div className="mb-4 flex flex-col gap-3 border-b border-dd-border-subtle pb-4 sm:flex-row sm:items-end">
              <Input
                label="Search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Filter by key name"
                className="flex-1"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="text-xs font-medium text-dd-muted">Groups</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {groups.length === 0 ? (
                    <span className="text-xs text-dd-muted">No groups yet</span>
                  ) : (
                    groups.map((group) => {
                      const selected = selectedGroupIds.includes(group.id);
                      return (
                        <Button
                          key={group.id}
                          size="sm"
                          variant={selected ? "primary" : "secondary"}
                          aria-pressed={selected}
                          onClick={() => toggleGroupFilter(group.id)}
                        >
                          {group.name}
                        </Button>
                      );
                    })
                  )}
                  {selectedGroupIds.length > 0 ? (
                    <Button size="sm" variant="ghost" onClick={() => setSelectedGroupIds([])}>
                      Clear
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          {keys.length === 0 && uiV5 && keysReadFailed ? null : keys.length === 0 ? (
            <EmptyState
              icon="vpn_key"
              title="No API keys yet"
              message="Create your first API key to get started."
              action={{ label: "Create Key", icon: "add", onClick: () => setShowAddModal(true) }}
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
            <ul className="flex flex-col" {...(uiV5 ? { "aria-label": "API keys" } : {})}>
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

      {/* Groups management. Kept beside the keys list rather than on its own
          page: a group only means something in relation to the keys it labels. */}
      <Card padding={false}>
        <CardHeader
          icon="label"
          title="Key Groups"
          subtitle="Organizational labels. Groups never change what a key can access."
          actions={
            <Button icon="add" onClick={() => setGroupPrompt({ group: null })}>
              New Group
            </Button>
          }
        />
        <CardContent>
          {groups.length === 0 ? (
            <EmptyState
              icon="label"
              title="No groups yet"
              message="Create a group to organize API keys by purpose."
              action={{ label: "New Group", icon: "add", onClick: () => setGroupPrompt({ group: null }) }}
            />
          ) : (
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
                      label={`Rename ${group.name}`}
                      icon="edit"
                      onClick={() => setGroupPrompt({ group })}
                    />
                    <IconButton
                      label={`Delete ${group.name}`}
                      icon="delete"
                      className="text-dd-danger hover:text-dd-danger"
                      onClick={() => setGroupConfirm(group)}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <ApiKeyLimitsCard revision={limitsRevision} />

      {/* Add Key Modal */}
      <Modal
        open={showAddModal}
        title="Create API Key"
        size="lg"
        onClose={resetAddModal}
      >
        <div className="flex flex-col gap-4">
          <Input
            label="Key Name"
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            placeholder="Production Key"
            required
          />
          <Input
            label="Daily token limit"
            type="number"
            min="0"
            step="1"
            value={newKeyDailyLimitTokens}
            onChange={(e) => setNewKeyDailyLimitTokens(e.target.value)}
            placeholder="Unlimited"
          />
          <Checkbox
            label="Admin scope"
            hint="Lets this key change management settings (keys, providers, combos, proxy pools, OAuth). Reads and inference do not need it."
            checked={newKeyIsAdmin}
            onChange={setNewKeyIsAdmin}
          />
          <Field label="Expiry">
            <Select
              value={newKeyExpiryPreset}
              onChange={(value) => { setNewKeyExpiryPreset(value); setKeyStatus(null); }}
              options={expiryOptions}
              aria-label="Expiry preset"
            />
          </Field>
          {hasDayExpiryPreset(newKeyExpiryPreset) ? (
            <Checkbox
              label="Expire at end of day"
              hint="Ends the key at 23:59 local time on its last day instead of at this time of day."
              checked={newKeyExpiryEndOfDay}
              onChange={setNewKeyExpiryEndOfDay}
            />
          ) : null}
          {newKeyExpiryPreset === "custom" ? (
            <Input
              label="Custom expiry (local time)"
              type="datetime-local"
              value={newKeyCustomExpiresAt}
              onChange={(event) => { setNewKeyCustomExpiresAt(event.target.value); setKeyStatus(null); }}
            />
          ) : null}
          {combos.length > 0 ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-col gap-1">
                <p className="text-[13px] font-semibold text-dd-text">Allowed Combos</p>
                <p className="text-xs text-dd-muted">Choose &quot;All combos&quot; for unrestricted access, or select specific combos to restrict this key.</p>
              </div>
              <div tabIndex={0} aria-label="Allowed combos for new key" className="flex max-h-40 flex-col gap-1.5 overflow-y-auto rounded-dd-lg border border-dd-border p-2" role="region">
                <Checkbox
                  checked={newKeyAllowedCombos.length === 0}
                  onChange={() => setNewKeyAllowedCombos([])}
                  label="All combos"
                />
                {combos.map((combo) => (
                  <Checkbox
                    key={combo.id || combo.name}
                    checked={newKeyAllowedCombos.includes(combo.name)}
                    onChange={() => {
                      setNewKeyAllowedCombos((prev) =>
                        prev.includes(combo.name)
                          ? prev.filter((c) => c !== combo.name)
                          : [...prev, combo.name]
                      );
                    }}
                    label={combo.name}
                    hint={combo.kind}
                  />
                ))}
              </div>
            </div>
          ) : null}
          <Field label="Provider accounts" hint="Leave empty for unrestricted access.">
            <Select
              value=""
              placeholder="Add provider account"
              options={addKeyProviderOptions}
              onChange={(value) =>
                value
                  ? setNewKeyProviderConnectionIds((prev) => (prev.includes(value) ? prev : [...prev, value]))
                  : undefined
              }
            />
          </Field>
          <DataTable
            framed={false}
            ariaLabel="Scoped provider accounts for the new key"
            columns={[
              { key: "name", label: "Name" },
              { key: "provider", label: "Provider" },
              {
                key: "remove",
                label: "Actions",
                align: "right",
                render: (row) => (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setNewKeyProviderConnectionIds((prev) => prev.filter((id) => id !== row.id))
                    }
                  >
                    Remove
                  </Button>
                ),
              },
            ]}
            rows={newKeyProviderConnectionIds.map((id) => {
              const connection = providerConnections.find((item) => item.id === id) || { id, name: id, provider: "unknown" };
              return { id, name: connection.name || id, provider: connection.provider };
            })}
            keyFn={(row) => row.id}
            density="compact"
            emptyState={{ title: "No scoped accounts", message: "This key can route through every provider account." }}
          />
          <ApiKeyPolicyFields
            draft={newKeyPolicy}
            onChange={setNewKeyPolicy}
            catalog={policyCatalog}
            loading={policyCatalogLoading}
          />
          {keyStatus ? <StatusAlert status={keyStatus} /> : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={handleCreateKey} disabled={!newKeyName.trim()} className="flex-1">
              Create
            </Button>
            <Button variant="ghost" onClick={resetAddModal} className="flex-1">Cancel</Button>
          </div>
        </div>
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
          <div className="rounded-dd-lg border border-dd-warning bg-dd-warning/10 p-4 text-dd-warning">
            <p className="mb-2 text-[13px] font-semibold">Store this key securely</p>
            <KeySecretNotice />
          </div>
          <div className="flex gap-2">
            <Input
              value={oneTimeSecret?.secret || ""}
              readOnly
              aria-label="Newly issued API key"
              className="flex-1 font-mono text-[13px]"
            />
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
      >
        <div className="flex flex-col gap-4">
          <Field label="Expiry">
            <Select
              value={editKeyExpiryPreset}
              onChange={(value) => { setEditKeyExpiryPreset(value); setEditKeyStatus(null); }}
              options={expiryOptions}
              aria-label="Expiry preset"
            />
          </Field>
          {hasDayExpiryPreset(editKeyExpiryPreset) ? (
            <Checkbox
              label="Expire at end of day"
              hint="Ends the key at 23:59 local time on its last day instead of at this time of day."
              checked={editKeyExpiryEndOfDay}
              onChange={setEditKeyExpiryEndOfDay}
            />
          ) : null}
          {editKeyExpiryPreset === "custom" ? (
            <Input
              label="Custom expiry (local time)"
              type="datetime-local"
              value={editKeyCustomExpiresAt}
              onChange={(event) => { setEditKeyCustomExpiresAt(event.target.value); setEditKeyStatus(null); }}
            />
          ) : null}
          <Input
            label="Daily token limit"
            type="number"
            min="0"
            step="1"
            value={editKeyDailyLimitTokens}
            onChange={(event) => { setEditKeyDailyLimitTokens(event.target.value); setEditKeyStatus(null); }}
            placeholder="Unlimited (leave empty to clear)"
          />
          <Checkbox
            label="Admin scope"
            hint="Lets this key change management settings (keys, providers, combos, proxy pools, OAuth). Reads and inference do not need it."
            checked={editKeyIsAdmin}
            onChange={(checked) => { setEditKeyIsAdmin(checked); setEditKeyStatus(null); }}
          />
          {combos.length > 0 || editKeyAllowedCombos.length > 0 ? (
            <div className="flex flex-col gap-2">
              <p className="text-xs text-dd-muted">Select which combos this key can access. Leave empty to allow all.</p>
              <div tabIndex={0} aria-label="Allowed combos for key" className="flex max-h-40 flex-col gap-1.5 overflow-y-auto rounded-dd-lg border border-dd-border p-2" role="region">
                {combos.map((combo) => (
                  <Checkbox
                    key={combo.id || combo.name}
                    checked={editKeyAllowedCombos.includes(combo.name)}
                    onChange={() => {
                      setEditKeyAllowedCombos((prev) =>
                        prev.includes(combo.name)
                          ? prev.filter((c) => c !== combo.name)
                          : [...prev, combo.name]
                      );
                    }}
                    label={combo.name}
                    hint={combo.kind}
                  />
                ))}
                {editKeyAllowedCombos.filter((name) => !combos.some((combo) => combo.name === name)).map((name) => (
                  <Checkbox
                    key={name}
                    checked
                    onChange={() => setEditKeyAllowedCombos((prev) => prev.filter((entry) => entry !== name))}
                    label={name}
                    hint="Unavailable combo; clear to remove this grant."
                  />
                ))}
              </div>
            </div>
          ) : (
            <p className="text-[13px] text-dd-muted">No combos available.</p>
          )}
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
          <div className="flex flex-col gap-2">
            <Field
              label="Provider accounts"
              hint="Restrict this key to a subset of provider accounts. Leave empty for unrestricted access. The zero-relation rule (no rows = unrestricted) is preserved."
            >
              <Select
                value=""
                placeholder="Add provider account"
                options={editKeyProviderOptions}
                onChange={(value) =>
                  value
                    ? setEditKeyProviderConnectionIds((prev) => (prev.includes(value) ? prev : [...prev, value]))
                    : undefined
                }
              />
            </Field>
            <DataTable
              framed={false}
              ariaLabel="Scoped provider accounts for this key"
              columns={[
                { key: "name", label: "Name" },
                { key: "provider", label: "Provider" },
                { key: "id", label: "ID", mono: true },
                {
                  key: "remove",
                  label: "Actions",
                  align: "right",
                  render: (row) => (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setEditKeyProviderConnectionIds((prev) => prev.filter((value) => value !== row.id))
                      }
                    >
                      Remove
                    </Button>
                  ),
                },
              ]}
              rows={editKeyProviderConnectionIds.map((id) => {
                const connection = providerConnections.find((item) => item.id === id) || { id, name: id, provider: "unknown" };
                return { id, name: connection.name || id, provider: connection.provider };
              })}
              keyFn={(row) => row.id}
              density="compact"
              emptyState={{ title: "No scoped accounts", message: "This key can route through every provider account." }}
            />
          </div>
          {isEditableApiKeyPolicy(editKey?.policy) ? (
            <ApiKeyPolicyFields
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
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              className="flex-1"
              onClick={async () => {
                if (!editKey) return;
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
                const updated = await handleUpdateKeyDetails(editKey.id, editKeyAllowedCombos, expiresAt, policy, parsedLimit, editKeyProviderConnectionIds, editKeyGroupIds, editKeyIsAdmin);
                if (!updated) return;
                resetEditModal();
              }}
            >
              Save
            </Button>
            <Button variant="ghost" onClick={resetEditModal} className="flex-1">Cancel</Button>
          </div>
        </div>
      </Modal>

      {/* Confirm Modal (pause / delete) */}
      <ConfirmDialog
        open={!!confirmState}
        title={confirmState?.title || "Confirm"}
        message={<>{confirmState?.message}{confirmState?.error && <p role="alert" className="mt-3 text-dd-danger">{confirmState.error}</p>}</>}
        pending={confirmState?.pending}
        confirmLabel={uiV5 && confirmState?.error ? "Retry" : "Confirm"}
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
