"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getDefaultPricing } from "open-sse/providers/pricing.js";
import Modal from "@/shared/ui/components/Modal.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Pagination from "@/shared/ui/components/Pagination.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";
import api from "@/shared/utils/api";
import { isRecord } from "@/shared/utils/typeChecks";

const PRICING_FIELDS = [
  { key: "input", label: "Input" },
  { key: "output", label: "Output" },
  { key: "cached", label: "Cached" },
  { key: "reasoning", label: "Reasoning" },
  { key: "cache_creation", label: "Cache creation" },
];

// Preserve the client distinction between HTTP bodies and transport errors.
function requestError(failure, action) {
  const fallback = `Failed to ${action} pricing`;
  try {
    return (failure.body === undefined ? failure.message : failure.body.error) || fallback;
  } catch (error) {
    return error.message || fallback;
  }
}

const PAGE_SIZE = 10;

// A successful HTTP read can still carry a broken table. Never let a
// malformed provider or model appear as editable zero-valued rates.
function isRateTable(data) {
  return isRecord(data) && Object.values(data).every((models) => isRecord(models) &&
    Object.values(models).every((rates) => isRecord(rates) && PRICING_FIELDS.every(({ key }) =>
      !Object.hasOwn(rates, key) || (Number.isFinite(rates[key]) && rates[key] >= 0))));
}

function invalidRate(value) {
  return value === "" || !Number.isFinite(Number(value)) || Number(value) < 0;
}

// A new session owns its reads, drafts and confirmation on every open.
export default function PricingModal({ isOpen, onClose, onSave }) {
  return isOpen ? <PricingEditor onClose={onClose} onSave={onSave} /> : null;
}

function PricingEditor({ onClose, onSave }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [focusDraft, setFocusDraft] = useState(null);
  const [drafts, setDrafts] = useState(new Map());
  const [loadFailed, setLoadFailed] = useState(false);
  const request = useRef(null);
  const writing = useRef(false);
  const [pricingData, setPricingData] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [error, setError] = useState(null);

  function loadPricing() {
    const id = Symbol();
    request.current = id;
    api.get("/api/pricing", {
      defaultHeaders: false,
      strictSuccessJson: true,
      parseEmptyJson: true,
      jsonParseFallback: {},
    }).then((data) => {
      if (id !== request.current) return;
      if (!isRateTable(data)) {
        setPricingData({});
        setLoadFailed(true);
        setError("Invalid pricing data. Reload the rates to continue.");
        return;
      }
      setPricingData(data);
      setLoadFailed(false);
      setPage(1);
      setQuery("");
    }).catch((failure) => {
      if (id !== request.current) return;
      setPricingData(getDefaultPricing());
      setLoadFailed(true);
      setError(requestError(failure, "load"));
    }).finally(() => {
      if (id === request.current) setLoading(false);
    });
  }

  useEffect(() => {
    loadPricing();
    return () => { request.current = null; };
  }, []);

  // Filtering and paging affect rendering only. Even hidden drafts must validate.
  const rows = useMemo(() => Object.keys(pricingData).sort().flatMap((provider) =>
    Object.keys(pricingData[provider] || {}).sort().map((model) => ({ provider, model }))
  ), [pricingData]);
  const search = query.trim().toLowerCase();
  const matches = rows.filter(({ provider, model }) => `${provider} ${model}`.toLowerCase().includes(search));
  const visible = matches.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const invalid = [...drafts.values()].find(({ value }) => invalidRate(value));
  const locked = loading || loadFailed || saving;
  const cannotSave = locked || resetOpen || Boolean(invalid) || !rows.length;

  function edit(provider, model, field, value) {
    const key = JSON.stringify([provider, model, field]);
    setDrafts((prev) => new Map(prev).set(key, { provider, model, field, value }));
  }

  /**
   * An accepted save settles at the response headers: the unused success body is never
   * read, so a body that never arrives cannot stall it. A refused save carries its
   * parsed body: an unreadable one becomes {}, while a JSON null one stays null and
   * fails on property access. A transport failure keeps its own message.
   */
  const handleSave = async () => {
    if (cannotSave || writing.current) return;
    writing.current = true;
    const id = request.current;
    setSaving(true);
    setError(null);
    try {
      const payload = { ...pricingData };
      for (const { provider, model, field, value } of drafts.values()) {
        const models = payload[provider];
        payload[provider] = { ...models, [model]: { ...models[model], [field]: Number(value) } };
      }
      await api.patch("/api/pricing", payload, {
        skipSuccessBody: true,
        parseEmptyJson: true,
        jsonParseFallback: {},
      });
      if (id !== request.current) return;
      onSave?.();
      onClose?.();
    } catch (failure) {
      setError(requestError(failure, "save"));
    } finally {
      writing.current = false;
      setSaving(false);
    }
  };

  /**
   * A reset keeps its success payload, so the rates the server returns replace the
   * table; an empty or unreadable one becomes {}, which has no keys and falls back to
   * the default pricing, and a JSON null one does the same. A refused reset carries its
   * parsed body: an unreadable one becomes {}, while a JSON null one stays null and
   * fails on property access. A transport failure keeps its own message.
   */
  const handleReset = async () => {
    if (!resetOpen || locked || writing.current) return;
    writing.current = true;
    setSaving(true);
    setError(null);
    try {
      const payload = await api.del("/api/pricing", {
        defaultHeaders: false,
        parseEmptyJson: true,
        jsonParseFallback: {},
      });
      if (payload != null && !isRateTable(payload)) {
        setError("The reset succeeded, but the new rates could not be read. Reload to continue.");
        setLoadFailed(true);
        setPricingData({});
      } else {
        setPricingData(payload && Object.keys(payload).length ? payload : getDefaultPricing());
      }
      setDrafts(new Map());
      setQuery("");
      setPage(1);
    } catch (failure) {
      setError(requestError(failure, "reset"));
    } finally {
      writing.current = false;
      setResetOpen(false);
      setSaving(false);
    }
  };

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title="Pricing Configuration"
        size="xl"
        pending={saving}
        footer={
          <>
            <Button variant="ghost" size="sm" icon="restart_alt" title="Reset to defaults" aria-label="Reset to defaults"
              className="me-auto hover:text-dd-danger" onClick={() => setResetOpen(true)} disabled={locked || resetOpen} loading={saving && resetOpen}>
              <span className="max-sm:sr-only">Reset to defaults</span>
            </Button>
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
              <Button variant="primary" size="sm" onClick={handleSave} disabled={cannotSave} loading={saving && !resetOpen}>Save<span className="max-[420px]:sr-only"> changes</span></Button>
            </div>
          </>
        }
      >
        <div className="flex min-w-0 flex-col gap-2">
          {error ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-dd border border-dd-danger bg-dd-danger/10 px-3 py-2 text-[13px] text-dd-danger">
              <span className="flex items-start gap-2">
                <MotionIcon name="error" size={16} className="mt-0.5 shrink-0" />
                <span className="[overflow-wrap:anywhere]">{error}{loadFailed && rows.length > 0 && " · Defaults shown read-only."}</span>
              </span>
              {loadFailed && (
                <Button variant="secondary" size="sm" icon="refresh" onClick={() => { setLoading(true); setError(null); loadPricing(); }} disabled={loading || saving}>
                  Retry
                </Button>
              )}
            </div>
          ) : null}
          {invalid && (
            <div role="alert" className="text-dd-danger [overflow-wrap:anywhere]">
              Enter a number of zero or more for {invalid.provider} / {invalid.model} ({invalid.field}).
              <Button size="sm" variant="ghost" onClick={() => {
                setQuery("");
                setFocusDraft(invalid);
                setPage(1 + Math.floor(rows.findIndex((row) => row.provider === invalid.provider && row.model === invalid.model) / PAGE_SIZE));
              }}>Show rate</Button>
            </div>
          )}
          <p className="text-xs text-dd-muted">Rates in <strong className="text-dd-text">USD per million tokens</strong>. Save includes edits to hidden models.</p>
          {loading ? (
            <div role="status" aria-live="polite" className="flex min-w-0 items-center gap-2 px-3 py-6 text-xs text-dd-muted">
              <MotionIcon name="progress_activity" size={18} className="animate-spin text-dd-muted" />
              <span>Loading pricing data…</span>
            </div>
          ) : loadFailed && !rows.length ? null : rows.length === 0 ? (
            <EmptyState icon="payments" title="No pricing data available" message="Add a provider to configure model rates." />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1 basis-48">
                  <Input type="search" size="sm" icon="search" aria-label="Filter by provider or model"
                    placeholder="Filter by provider or model" value={query}
                    onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
                </div>
                <span role="status" className="text-xs text-dd-muted dd-tnum">{matches.length} of {rows.length} models</span>
                {query && <Button size="sm" variant="ghost" onClick={() => { setQuery(""); setPage(1); }}>Clear filter</Button>}
              </div>
              {matches.length > PAGE_SIZE && (
                <Pagination page={page} pageCount={Math.ceil(matches.length / PAGE_SIZE)} onPage={setPage} />
              )}
              {!matches.length && <p className="py-4 text-dd-muted">No matching models.</p>}
              <div key={JSON.stringify([page, search])} className="max-h-[44vh] min-w-0 divide-y divide-dd-border-subtle overflow-y-auto px-1">
                {visible.map(({ provider, model }) => (
                  <div key={JSON.stringify([provider, model])} role="group" aria-label={`${provider} ${model}`}
                    className="grid min-w-0 gap-2 py-2 md:grid-cols-[minmax(0,1.8fr)_repeat(5,minmax(0,1fr))] md:items-center">
                    <div className="font-mono text-xs [overflow-wrap:anywhere]">
                      <div className="text-dd-muted">{provider}</div>
                      <div className="text-dd-text">{model}</div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 md:contents">
                      {PRICING_FIELDS.map(({ key, label }) => {
                        const draft = drafts.get(JSON.stringify([provider, model, key]));
                        return (
                          <label key={key} className="min-w-0 text-xs text-dd-muted">
                            {label}
                            <Input
                              ref={draft && draft === focusDraft ? (node) => {
                                if (node) {
                                  node.focus();
                                  setFocusDraft(null);
                                }
                              } : undefined}
                              type="number" inputMode="decimal" min="0" step="any" size="sm"
                              disabled={locked || resetOpen} aria-label={`${model} ${key} rate`}
                              aria-invalid={draft && invalidRate(draft.value)}
                              value={draft?.value ?? pricingData[provider][model]?.[key] ?? 0}
                              onChange={(event) => edit(provider, model, key, event.target.value)}
                              className="min-w-0 text-end font-mono dd-tnum" />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </Modal>
      <ConfirmDialog open={resetOpen} pending={saving} title="Reset pricing to defaults?" message="This replaces all provider rates with the built-in defaults. Existing overrides are lost." confirmLabel="Reset" tone="danger" onConfirm={handleReset} onCancel={() => { if (!saving) setResetOpen(false); }} />
    </>
  );
}
