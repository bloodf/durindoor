"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import StatCard from "@/shared/ui/components/StatCard.jsx";
import PricingModal from "@/shared/components/PricingModal";
import api from "@/shared/utils/api.js";
import { isRecord } from "@/shared/utils/typeChecks";

const PRICING_ENDPOINT = "/api/pricing";

const RATES = [
  ["input", "Input"],
  ["output", "Output"],
  ["cached", "Cached"],
  ["reasoning", "Reasoning"],
  ["cache_creation", "Cache creation"],
];

/** Dollar amounts per million tokens. Missing rates differ from an explicit zero. */
function ProviderRates({ models }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-xs text-dd-text">
        <caption className="sr-only">Model rates in dollars per million tokens</caption>
        <thead className="bg-dd-surface-2 text-dd-muted">
          <tr>
            <th scope="col" className="px-2 py-2 text-start font-medium">Model</th>
            {RATES.map(([key, label]) => <th key={key} scope="col" className="px-2 py-2 text-end font-medium">{label}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-dd-border-subtle font-mono">
          {models.map(([id, prices]) => (
            <tr key={id}>
              <th scope="row" className="px-2 py-2 text-start font-normal">{id}</th>
              {RATES.map(([key]) => (
                <td key={key} className="dd-tnum px-2 py-2 text-end">{Number.isFinite(prices?.[key]) ? prices[key] : "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Avoid mounting an entire multi-provider catalogue of hidden rate cells.
// A focused search reveals its matches immediately.
function ProviderGroup({ provider, models, reveal }) {
  const [open, setOpen] = useState(reveal);
  return (
    <Disclosure title={provider.toUpperCase()} defaultOpen={open}
      summary={`${models.length} ${models.length === 1 ? "model" : "models"}`}
      onToggle={(event) => setOpen(event.currentTarget.open)}>
      {open && <ProviderRates models={models} />}
    </Disclosure>
  );
}

// This deep link lives outside DashboardLayout. Always offer a path back to Settings.
export default function PricingSettingsPage() {
  const [filter, setFilter] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [currentPricing, setCurrentPricing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    // A failed response keeps its HTTP status: the body is never read, so a broken
    // error payload cannot take over the status branch. Every 2xx body is parsed
    // strictly, including the empty 204/205 ones, and a JSON null stays null
    // instead of becoming an empty default.
    api.get(PRICING_ENDPOINT, {
      defaultHeaders: false,
      skipErrorBody: true,
      strictSuccessJson: true,
      parseEmptyJson: true,
    }).then((data) => {
      if (!current) return;
      if (data != null && (!isRecord(data) || !Object.values(data).every(isRecord))) {
        throw new Error("Invalid pricing data");
      }
      setCurrentPricing(data);
      setLoadError(false);
    }).catch(() => {
      if (current) setLoadError(true);
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [revision]);

  const handlePricingUpdated = () => {
    setLoading(true);
    setRevision((version) => version + 1);
  };

  const providers = Object.entries(currentPricing || {}).sort(([a], [b]) => a.localeCompare(b));
  const modelCount = providers.reduce((total, [, rows]) => total + Object.keys(rows).length, 0);
  const search = filter.trim().toLowerCase();
  const matches = providers.map(([provider, rows]) => {
    const models = Object.entries(rows).filter(([model]) => !search || `${provider}/${model}`.toLowerCase().includes(search));
    return [provider, models];
  }).filter(([, models]) => models.length > 0);
  const revealMatches = Boolean(search) && matches.length <= 3;
  const unavailable = loadError && !currentPricing;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-6 sm:px-6" aria-label="Pricing settings">
      <Link href="/dashboard/profile" className="inline-flex items-center gap-1 self-start text-[13px] text-dd-muted hover:text-dd-accent">
        <span className="material-symbols-outlined text-base" aria-hidden="true">arrow_back</span>Back to Settings
      </Link>
      <PageHeader icon="payments" title="Pricing Settings" subtitle="Rates in dollars per million tokens"
        actions={<Button variant="primary" icon="edit" onClick={() => setShowModal(true)}>Edit Pricing</Button>} />
      <section aria-label="Pricing summary" className="grid grid-cols-2 gap-3">
        <StatCard label="Total Models" value={loading ? "…" : unavailable ? "—" : modelCount} />
        <StatCard label="Providers" value={loading ? "…" : unavailable ? "—" : providers.length} />
      </section>
      <Card padding={false}>
        <CardHeader title="Provider rates" actions={modelCount > 0 ? (
          <Input type="search" icon="search" size="sm" aria-label="Filter providers and models" placeholder="Find a provider or model"
            value={filter} onChange={(event) => setFilter(event.target.value)} />
        ) : null} />
        <CardContent>
          {loadError ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-dd-danger">
              <span>Unable to load pricing data.{currentPricing ? " Showing the last available rates." : ""}</span>
              <Button size="sm" icon="refresh" onClick={handlePricingUpdated} loading={loading}>Retry pricing</Button>
            </div>
          ) : null}
          {loading ? (
            <div role="status" className="py-3 text-center text-[13px] text-dd-muted">Loading pricing data…</div>
          ) : matches.length ? (
            <div role="region" aria-label="Pricing table" className="divide-y divide-dd-border-subtle">
              {matches.map(([provider, models]) => (
                <ProviderGroup key={`${provider}-${revealMatches}`} provider={provider} models={models} reveal={revealMatches} />
              ))}
            </div>
          ) : modelCount ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] text-dd-muted">No providers or models match your search.</p>
              <Button size="sm" variant="ghost" onClick={() => setFilter("")}>Clear search</Button>
            </div>
          ) : !loadError ? (
            <EmptyState icon="receipt_long" title="No pricing data available" message="Add pricing rates to enable cost tracking." />
          ) : null}
        </CardContent>
      </Card>
      <Disclosure title="How pricing works" icon="calculate">
        <div className="max-w-prose space-y-2 text-[13px] leading-relaxed text-dd-muted">
          <p>DurinDoor estimates the cost of each request from token counts and the corresponding rates.
            An input rate of 2.50 means $2.50 per million input tokens.</p>
          <p>Cached tokens have a separate rate. When a rate is missing, reasoning uses the output rate
            and cache creation uses the input rate. A dash indicates an unspecified rate.</p>
          <p>Edit Pricing lets you override individual rates or restore the defaults.
            Changes apply to new requests. Past estimates stay the same.</p>
        </div>
      </Disclosure>
      {showModal ? <PricingModal isOpen={showModal} onClose={() => setShowModal(false)} onSave={handlePricingUpdated} /> : null}
    </main>
  );
}
