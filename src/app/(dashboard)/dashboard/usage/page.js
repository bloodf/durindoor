"use client";

import { Suspense, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { UsageStats, RequestLogger, CardSkeleton } from "@/shared/components";
import SegmentedControl from "@/shared/ui/components/SegmentedControl.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import RangeSelector from "@/shared/ui/components/RangeSelector.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import { USAGE_PERIOD_OPTIONS, getUsageCalendarCutoff, toLocalDateKey, addLocalCalendarDays } from "@/lib/usagePeriods.js";
import RequestDetailsTab from "./components/RequestDetailsTab";
import MonitoringWidgets from "./components/MonitoringWidgets";
import ComboUsageReport from "@/app/(dashboard)/dashboard/combos/components/ComboUsageReport.jsx";
import ApiKeyLimitsCard from "@/app/(dashboard)/dashboard/keys/components/ApiKeyLimitsCard.js";
import UsageWidgetLayout from "@/shared/ui/v5/usage/UsageWidgetLayout.jsx";
import api from "@/shared/utils/api";

const PERIODS = USAGE_PERIOD_OPTIONS;

/**
 * Map a preset period id to a `{ startDate, endDate }` pair (YYYY-MM-DD) for the
 * calendar display. The actual usage query is always the exact preset (e.g.
 * period=24h uses a rolling 24h window); native date inputs are date-only, so
 * `today`/`24h`/`all` are special-cased as calendar approximations: today =
 * today, 24h ≈ yesterday (date-only), all = empty start (no lower bound).
 * @returns {{ startDate: string, endDate: string }}
 */
function presetToRange(preset) {
  const endDate = toLocalDateKey(new Date());
  if (preset === "today") return { startDate: endDate, endDate };
  if (preset === "24h") return { startDate: toLocalDateKey(addLocalCalendarDays(new Date(), -1)), endDate };
  if (preset === "all") return { startDate: "", endDate };
  const cutoff = getUsageCalendarCutoff(preset);
  return { startDate: cutoff ? toLocalDateKey(cutoff) : "", endDate };
}

const RESET_PERIODS = [
  { value: "5m", label: "5 minutes" },
  { value: "1h", label: "1 hour" },
  { value: "3h", label: "3 hours" },
  { value: "6h", label: "6 hours" },
  { value: "12h", label: "12 hours" },
  { value: "1d", label: "1 day" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "all", label: "All time" },
];

export default function UsagePage() {
  return (
    <Suspense fallback={<CardSkeleton />}>
      <UsageContent />
    </Suspense>
  );
}

function UsageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  // Presets are rolling or server-local windows. Dates are only query bounds
  // after Apply, even if they coincide with a preset's calendar preview.
  const [customRange, setCustomRange] = useState(null);
  const [period, setPeriod] = useState("today");
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetPeriod, setResetPeriod] = useState("all");
  const [resetting, setResetting] = useState(false);
  const resetInFlight = useRef(false);
  const [resetError, setResetError] = useState("");
  const [resetNonce, setResetNonce] = useState(0);

  const calendar = customRange ?? presetToRange(period);
  const handleRangeChange = ({ preset, from, to }) => {
    if (preset === "custom") {
      setCustomRange({ startDate: from, endDate: to });
    } else {
      setPeriod(preset);
      setCustomRange(null);
    }
  };

  const tabFromUrl = searchParams.get("tab");
  const activeTab = tabFromUrl && ["overview", "logs", "details"].includes(tabFromUrl)
    ? tabFromUrl
    : "overview";

  const handleTabChange = (value) => {
    if (value === activeTab) return;
    const params = new URLSearchParams(searchParams);
    params.set("tab", value);
    router.push(`/dashboard/usage?${params.toString()}`, { scroll: false });
  };

  /** Failed resets retain the displayed snapshot and range; response JSON is optional. */
  const handleReset = async () => {
    if (resetInFlight.current) return;
    resetInFlight.current = true;
    setResetError("");
    setResetting(true);
    try {
      await api.post("/api/usage/reset", { period: resetPeriod }, {
        defaultHeaders: false,
        headers: { "Content-Type": "application/json" },
      });
      setResetModalOpen(false);
      // Force all usage tabs to refetch without touching the selected period
      setResetNonce((n) => n + 1);
    } catch (e) {
      console.error("Reset failed:", e);
      setResetError("Reset failed. Your displayed usage is unchanged. Try again.");
    } finally {
      resetInFlight.current = false;
      setResetting(false);
    }
  };

  const openResetModal = () => {
    setResetError("");
    setResetPeriod("all");
    setResetModalOpen(true);
  };

  const navigation = (
    <SegmentedControl
      aria-label="Usage view"
      size="sm"
      options={[
        { value: "overview", label: "Overview" },
        { value: "details", label: "Details" },
        { value: "logs", label: "Logs" },
      ]}
      value={activeTab}
      onChange={handleTabChange}
    />
  );
  const filters = (
    <>
      <RangeSelector
        aria-label="Usage period"
        presets={PERIODS}
        value={{ preset: customRange ? "custom" : period, from: calendar.startDate, to: calendar.endDate }}
        onChange={handleRangeChange}
        responsive
        size="sm"
      />
      <Button variant="ghost" size="sm" title="Reset usage data" icon="restart_alt" onClick={openResetModal} className="shrink-0">
        Reset
      </Button>
    </>
  );

  return (
    <div className="v5-usage-page flex min-w-0 flex-col gap-4 text-[13px]">
      {activeTab !== "overview" ? <div>{navigation}</div> : null}
      {activeTab === "overview" ? (
        <Suspense fallback={<CardSkeleton />}>
          <UsageStats
            period={period}
            setPeriod={setPeriod}
            customRange={customRange}
            isCustomRange={Boolean(customRange)}
            hidePeriodSelector
            resetNonce={resetNonce}
            renderSections={(sections, status, connections) => (
              <UsageWidgetLayout
                navigation={navigation}
                filters={filters}
                status={status}
                sections={{
                  ...sections,
                  combos: <ComboUsageReport period={period} customRange={customRange} resetNonce={resetNonce} connections={connections} hideWhenEmpty />,
                  keys: <ApiKeyLimitsCard />,
                  monitoring: <MonitoringWidgets />,
                }}
              />
            )}
          />
        </Suspense>
      ) : null}
      {activeTab === "logs" ? <RequestLogger resetNonce={resetNonce} /> : null}
      {activeTab === "details" ? <RequestDetailsTab resetNonce={resetNonce} /> : null}

      <Modal
        open={resetModalOpen}
        onClose={() => { if (!resetting) setResetModalOpen(false); }}
        closeOnOverlay={!resetting}
        closeOnEscape={!resetting}
        pending={resetting}
        title="Reset usage data"
        footer={
          <>
            <Button variant="secondary" onClick={() => setResetModalOpen(false)} disabled={resetting}>Cancel</Button>
            <Button variant="danger" onClick={handleReset} loading={resetting} disabled={resetting}>Reset</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-[13px] text-dd-muted">
          <p>Choose how much usage history to delete. This is independent of the dashboard filter and cannot be undone.</p>
          {resetting ? <p role="status">Resetting usage data…</p> : null}
          {resetError ? <p role="alert">{resetError}</p> : null}
          <Select aria-label="Usage reset period" value={resetPeriod} options={RESET_PERIODS} onChange={setResetPeriod} disabled={resetting} />
        </div>
      </Modal>
    </div>
  );
}
