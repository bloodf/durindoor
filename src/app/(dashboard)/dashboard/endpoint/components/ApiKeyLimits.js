"use client";

import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import Button from "@/shared/ui/components/Button.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import { formatUsageCost } from "@/shared/utils/formatCompact";

export const formatNumber = (n) => Math.round(n || 0).toLocaleString("en-US");

export function meterBarClass(ratio) {
  if (ratio >= 1) return "bg-dd-danger";
  if (ratio >= 0.8) return "bg-dd-warning";
  return "bg-dd-accent";
}

// Window limits follow limitOf() on the gateway. Zero clears a limit. Lifetime
// token and spend policies have different semantics and are edited separately.
export const hasWindowLimit = (value) => Number.isFinite(value) && value > 0;

// Keep the configured cap exact. If compact rounding would suggest that the
// cap has been reached, show the extra digits or the direction of the gap.
export function formatUsd(value, limit) {
  const compact = formatUsageCost(value);
  if (!hasWindowLimit(limit) || compact !== formatUsageCost(limit)) return compact;
  const padded = limit.toFixed(limit < 0.01 ? 4 : 2);
  const cap = `$${Number(padded) === limit ? padded : limit}`;
  if (value === limit) return cap;
  const detailed = Number(value.toPrecision(8));
  if (value < limit && detailed < limit || value > limit && detailed > limit) return `$${detailed}`;
  return `${value < limit ? "<" : ">"}${cap}`;
}

function UsageMeter({ label, used = 0, limit: rawLimit = null, format }) {
  const limit = hasWindowLimit(rawLimit) ? rawLimit : null;
  const exhausted = limit != null && used >= limit;
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-[11px] text-dd-muted">
        <span>{label}</span>
        <span className={`min-w-0 text-end font-mono [overflow-wrap:anywhere] ${exhausted ? "text-dd-danger" : ""}`}>
          {format(used, limit)}{limit != null ? ` / ${format(limit, limit)}` : " · no limit"}
        </span>
      </div>
      {limit != null ? (
        <div className="mt-1 h-1 overflow-hidden rounded-full bg-dd-surface-2">
          <div className={`h-full rounded-full ${meterBarClass(used / limit)}`} style={{ width: `${Math.min(used / limit, 1) * 100}%` }} />
        </div>
      ) : null}
    </div>
  );
}

UsageMeter.propTypes = {
  label: PropTypes.string.isRequired,
  used: PropTypes.number,
  limit: PropTypes.number,
  format: PropTypes.func.isRequired,
};

/** Compact meters for one key: RPM, plus every limit that is set or always shown. */
export function KeyUsageSummary({ usage }) {
  if (!usage) return null;
  const shown = Array.isArray(usage.limits) ? usage.limits.filter((l) => l?.always || hasWindowLimit(l?.limit)) : [];
  return (
    <div className="mt-2 grid max-w-xl grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-3">
      <UsageMeter label="Requests/min" used={usage.rpm?.used} limit={usage.rpm?.limit} format={formatNumber} />
      {hasWindowLimit(usage.tpm?.limit) ? (
        <UsageMeter label="Tokens/min" used={usage.tpm.used} limit={usage.tpm.limit} format={formatNumber} />
      ) : null}
      {shown.map((l) => (
        <UsageMeter key={l.field} label={l.label} used={l.used} limit={l.limit} format={l.money ? formatUsd : formatNumber} />
      ))}
    </div>
  );
}

KeyUsageSummary.propTypes = {
  usage: PropTypes.object,
};

// `dailyLimitTokens` is the key's own column; the rest live in its policy and
// match API_KEY_LIMIT_FIELDS in src/lib/db/helpers/apiKeyPolicy.js. The API
// accepts fractional USD below one cent. Token and request limits are integers.
const LIMIT_SECTIONS = [
  {
    title: "Rate",
    hint: "Sliding 60 seconds. Tokens count once a response finishes.",
    fields: [
      { name: "rpmLimit", label: "Requests / minute" },
      { name: "tpmLimit", label: "Tokens / minute" },
    ],
  },
  {
    title: "Per day",
    hint: "Resets at the server's local midnight.",
    fields: [
      { name: "dailyLimitTokens", label: "Total tokens" },
      { name: "dailyInputTokenLimit", label: "Input tokens" },
      { name: "dailyOutputTokenLimit", label: "Output tokens" },
      { name: "dailyBudget", label: "Budget (USD)", money: true },
    ],
  },
  {
    title: "Per week",
    hint: "Resets at the server's local midnight on Monday. Budget uses the cost estimates from Pricing settings.",
    fields: [
      { name: "weeklyTokenLimit", label: "Total tokens" },
      { name: "weeklyInputTokenLimit", label: "Input tokens" },
      { name: "weeklyOutputTokenLimit", label: "Output tokens" },
      { name: "weeklyBudget", label: "Budget (USD)", money: true },
    ],
  },
  {
    title: "Per month",
    hint: "Resets on the 1st. Budget uses the cost estimates from Pricing settings.",
    fields: [
      { name: "monthlyTokenLimit", label: "Total tokens" },
      { name: "monthlyInputTokenLimit", label: "Input tokens" },
      { name: "monthlyOutputTokenLimit", label: "Output tokens" },
      { name: "monthlyRequestLimit", label: "Requests" },
      { name: "monthlyBudget", label: "Budget (USD)", money: true },
    ],
  },
];
const ALL_FIELDS = LIMIT_SECTIONS.flatMap((s) => s.fields);

const currentLimit = (apiKey, name) => (name === "dailyLimitTokens" ? apiKey?.dailyLimitTokens : apiKey?.policy?.[name]);
const toField = (v) => (v == null || v === 0 ? "" : String(v));
const toLimit = (v) => (String(v).trim() === "" || Number(v) === 0 ? null : Number(v));

/** Build the PUT /api/keys/:id body from the form values (empty or 0 = no limit). */
export function limitsPayloadFromValues(values) {
  return Object.fromEntries(ALL_FIELDS.map((f) => [f.name, toLimit(values[f.name] ?? "")]));
}

export function KeyLimitsModal({ apiKey, onClose, onSave }) {
  // Mounted fresh per key (the parent passes key={id}), so props seed the form once.
  const [values, setValues] = useState(() => Object.fromEntries(ALL_FIELDS.map((f) => [f.name, toField(currentLimit(apiKey, f.name))])));
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState("");

  // A replacement editor owns its own close callback, even if this write finishes late.
  useEffect(() => () => { pending.current = false; }, []);

  const invalid = ALL_FIELDS.some(({ name, money }) => {
    const value = Number(values[name]);
    return !Number.isFinite(value) || value < 0 || (!money && !Number.isSafeInteger(value));
  });

  const handleSave = async () => {
    if (pending.current || invalid) return;
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      await onSave(apiKey.id, limitsPayloadFromValues(values));
      if (pending.current) onClose();
    } catch (e) {
      setError(e.message || "Failed to save limits");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return (
    <Modal
      open={!!apiKey}
      size="lg"
      title={`Limits for ${apiKey?.name || "API key"}`}
      subtitle="Leave empty (or 0) for no limit. Over-limit requests get HTTP 429 with Retry-After."
      onClose={onClose}
      pending={saving}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" onClick={handleSave} loading={saving} disabled={invalid}>Save</Button>
        </>
      }
    >
      <div className="flex min-w-0 flex-col divide-y divide-dd-border-subtle">
        {LIMIT_SECTIONS.map((section) => {
          const count = section.fields.filter(({ name }) => hasWindowLimit(Number(values[name]))).length;
          return (
            <Disclosure
              key={section.title}
              title={section.title}
              summary={count ? `${count} set` : "Unlimited"}
              defaultOpen={section.title === "Rate" || section.fields.some(({ name }) => hasWindowLimit(currentLimit(apiKey, name)))}
            >
              <p className="mb-2 text-xs text-dd-muted">{section.hint}</p>
              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                {section.fields.map((field) => (
                  <Input
                    key={field.name}
                    label={field.label}
                    type="number"
                    size="sm"
                    min="0"
                    step={field.money ? "any" : "1"}
                    value={values[field.name]}
                    disabled={saving}
                    onChange={(event) => {
                      const value = event.target.value;
                      setValues((prev) => ({ ...prev, [field.name]: value }));
                    }}
                    placeholder="Unlimited"
                  />
                ))}
              </div>
            </Disclosure>
          );
        })}
        <p className="py-2 text-xs text-dd-muted">Limits are checked before each request. In-flight requests can exceed them.</p>
        {invalid && <p role="alert" className="py-2 text-xs text-dd-danger">Use non-negative values and whole numbers for token and request limits.</p>}
        {error ? <p role="alert" className="text-xs text-dd-danger">{error}</p> : null}
      </div>
    </Modal>
  );
}

KeyLimitsModal.propTypes = {
  apiKey: PropTypes.object,
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
};
