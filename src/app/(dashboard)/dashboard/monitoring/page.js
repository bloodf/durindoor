"use client";

import MonitoringWidget from "@/shared/ui/v5/dashboards/MonitoringWidget.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";

export default function MonitoringPage() {
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-7xl flex-col gap-3">
      <PageHeader icon="monitoring" title="Monitoring" />
      <MonitoringWidget />
    </div>
  );
}
