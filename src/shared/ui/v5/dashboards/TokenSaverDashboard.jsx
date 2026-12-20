"use client";

import Link from "next/link";
import { isBrowser } from "@/shared/utils/typeChecks.js";
import { useCallback, useState } from "react";
import { useHydrated } from "@/shared/hooks/useHydrated.js";
import MotionIcon from "../motion/MotionIcon.jsx";
import DashboardCanvas from "./DashboardCanvas.jsx";
import SaverWidgets, { SaverPeriod } from "./SaverWidgets.jsx";
import PxpipeWidgets from "./PxpipeWidgets.jsx";
import { SAVER_LAYOUT_KEY, SAVER_WIDGETS, dashboardSources, normalizeDashboardLayout, readDashboardLayout } from "./model.js";
import "./dashboards.css";

/** Token Saver monitoring dashboard; compression settings remain at their existing dedicated route. Production passes its own `storageKey` and notice. */
export default function TokenSaverDashboard(props) {
  const hydrated = useHydrated();
  // Opening the default layout first would start streams for hidden widgets.
  if (props.persistLayout && !props.initialLayout && !hydrated) {
    return <div role="status" className="py-4 text-[13px] text-dd-muted">Loading dashboard…</div>;
  }
  return <TokenSaverContent {...props} />;
}

function TokenSaverContent({ initialLayout, persistLayout = false, storageKey = SAVER_LAYOUT_KEY, savedNotice }) {
  const [period, setPeriod] = useState("30d");
  const [layout, setLayout] = useState(() => {
    if (initialLayout) return normalizeDashboardLayout(initialLayout, SAVER_WIDGETS);
    try { return persistLayout && isBrowser() ? readDashboardLayout(window.localStorage, storageKey, SAVER_WIDGETS) : normalizeDashboardLayout(null, SAVER_WIDGETS); }
    catch { return normalizeDashboardLayout(null, SAVER_WIDGETS); }
  });
  const sources = dashboardSources(layout);
  const shareWindow = ["pxpipe-status", "pxpipe-savings"].every((id) =>
    layout.some((widget) => widget.id === id && widget.visible)
  );
  const onSessionChange = useCallback((session) => setLayout(session.editing ? session.draft : session.saved), []);
  return (
    <div className="v5-dashboard-page">
      <header className="v5-dashboard-page-heading">
        <div>
          <h1 data-page-title>Token Saver dashboard</h1>
          <p>Compare bytes saved with estimated image tokens.</p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
          <Link className="v5-dashboard-settings-link" href="/dashboard/compression-studio">Test Savers<MotionIcon name="science" /></Link>
          <Link className="v5-dashboard-settings-link" href="/dashboard/token-saver/settings">Compression settings<MotionIcon name="settings" /></Link>
        </div>
      </header>
      <SaverWidgets enabled={sources.saver} period={period} hidePeriodSelector combineEmpty renderSections={(aggregate) => (
        <PxpipeWidgets enabled={sources.pxpipe} shareWindow={shareWindow} renderSections={(pxpipe, inactive, { sharedPicker, actions }) => (
          <DashboardCanvas catalog={SAVER_WIDGETS} sections={{ ...aggregate, ...pxpipe }} inactive={inactive} actions={actions}
            toolbar={sharedPicker ? (
              <div className="flex min-w-0 flex-1 items-end gap-2 @min-[33rem]:gap-5">
                {sources.saver && <SaverPeriod period={period} setPeriod={setPeriod} paired />}
                <div className="flex min-w-0 max-w-52 flex-1 flex-col gap-1 text-xs text-dd-muted @min-[33rem]:flex-row @min-[33rem]:items-center @min-[33rem]:gap-2">
                  <span>PXPIPE</span>
                  <div className="min-w-0 flex-1">{sharedPicker}</div>
                </div>
              </div>
            ) : sources.saver && <SaverPeriod period={period} setPeriod={setPeriod} />}
            initialLayout={layout} onSessionChange={onSessionChange} storageKey={storageKey}
            persistLayout={persistLayout} savedNotice={savedNotice} />
        )} />
      )} />
    </div>
  );
}
