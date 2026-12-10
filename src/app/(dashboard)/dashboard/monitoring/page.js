"use client";

import MonitoringWidget from "@/shared/ui/v5/dashboards/MonitoringWidget.jsx";

export default function MonitoringPage() {
  return <div className="v5-dashboard-page"><header className="v5-dashboard-page-heading"><div><h1>Monitoring</h1><p>Live gateway, activity, latency and storage measurements.</p></div></header><MonitoringWidget /></div>;
}
