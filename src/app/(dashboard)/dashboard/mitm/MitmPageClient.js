"use client";

import { requestSettings } from "@/store/settingsStore";

import { useState, useEffect } from "react";
import { MITM_TOOLS } from "@/shared/constants/cliTools";
import { getModelsByProviderId } from "@/shared/constants/models";
import { isOpenAICompatibleProvider, isAnthropicCompatibleProvider } from "@/shared/constants/providers";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";
import { MitmServerCard, MitmToolCard } from "@/app/(dashboard)/dashboard/cli-tools/components";
import { readModelAliases } from "@/shared/utils/modelAliases";
import { isString } from "@/shared/utils/typeChecks.js";
import api from "@/shared/utils/api";

// Optional best-effort reads. The former raw fetch only parsed successful bodies,
// never read an error body and sent no JSON Content-Type, so the bare GET stays
// bare, every successful body is parsed strictly (204/205 included) and HTTP
// failures reject on the status alone.
const OPTIONAL_READ = { defaultHeaders: false, strictJson: true, parseEmptyJson: true, skipErrorBody: true };

function displayRows(rows, field) {
  if (!Array.isArray(rows)) return [];
  return rows.filter((row) => isString(row?.[field]) && row[field].trim() !== "");
}

export default function MitmPageClient() {
  const [connections, setConnections] = useState([]);
  const [apiKeys, setApiKeys] = useState([]);
  const [modelAliases, setModelAliases] = useState({});
  const [cloudEnabled, setCloudEnabled] = useState(false);
  const [expandedTool, setExpandedTool] = useState(null);
  const [mitmStatus, setMitmStatus] = useState({ running: false, certExists: false, dnsStatus: {}, hasCachedPassword: false });

  useEffect(() => {
    // Only this effect instance may publish results, including during StrictMode replay.
    let current = true;

    const fetchConnections = async () => {
      try {
        const data = await api.get("/api/providers", OPTIONAL_READ);
        if (current) setConnections(displayRows(data.connections, "provider"));
      } catch { /* ignore */ }
    };

    const fetchApiKeys = async () => {
      try {
        const data = await api.get("/api/keys", OPTIONAL_READ);
        if (current) setApiKeys(displayRows(data.keys, "id"));
      } catch { /* ignore */ }
    };

    const fetchAliases = async () => {
      try {
        const aliases = await readModelAliases({ skipErrorBody: true });
        if (current) setModelAliases(aliases);
      } catch { /* ignore */ }
    };

    /**
     * Cloud flag read. It stays on the shared settings store: the store owns the
     * cached settings, its revision guard and its failure mapping, and its own
     * read already goes through the shared JSON client. Calling `api.get` here
     * would bypass that store and stop refreshing the shared settings state.
     */
    const fetchCloudSettings = async () => {
      try {
        const res = await requestSettings();
        if (res.ok) {
          const data = await res.json();
          if (current) setCloudEnabled(data.cloudEnabled || false);
        }
      } catch { /* ignore */ }
    };

    fetchConnections();
    fetchApiKeys();
    fetchAliases();
    fetchCloudSettings();
    return () => { current = false; };
  }, []);

  const activeProviders = connections.filter((connection) => connection.isActive !== false);
  const hasActiveProviders = activeProviders.some(({ provider }) =>
    getModelsByProviderId(provider).length > 0 ||
    isOpenAICompatibleProvider(provider) ||
    isAnthropicCompatibleProvider(provider)
  );
  const mitmTools = Object.entries(MITM_TOOLS);
  const redirected = mitmTools.filter(([id]) => mitmStatus.dnsStatus?.[id]).length;

  return (
    <div className="v5-dashboard-page flex w-full min-w-0 flex-col gap-3 text-dd-text">
      <PageHeader icon="security" title="MITM Proxy" />
      <div className="flex items-start gap-2 border-s-2 border-dd-warning ps-3 text-[13px] text-dd-text">
        <MotionIcon name="warning" size={18} className="shrink-0 text-dd-warning" />
        <p>MITM uses a local CA to intercept IDE HTTPS traffic and redirect requests to your providers. This may violate tool terms and risk account bans.</p>
      </div>
      <MitmServerCard apiKeys={apiKeys} cloudEnabled={cloudEnabled} onStatusChange={setMitmStatus} />
      <section className="grid min-w-0 gap-2" aria-label="MITM tool configuration">
        <h2 className="flex flex-wrap items-center justify-between gap-2 text-[13px] font-semibold">
          IDE tools
          {redirected > 0 && <span className="text-xs font-medium text-dd-warning">{redirected} DNS {redirected === 1 ? "redirect" : "redirects"} enabled</span>}
        </h2>
        {mitmTools.map(([toolId, tool]) => <MitmToolCard key={toolId} tool={tool} isExpanded={expandedTool === toolId} onToggle={() => setExpandedTool(expandedTool === toolId ? null : toolId)} serverRunning={mitmStatus.running} dnsActive={mitmStatus.dnsStatus?.[toolId] || false} hasCachedPassword={mitmStatus.hasCachedPassword || false} needsSudoPassword={mitmStatus.needsSudoPassword !== false} isWin={mitmStatus.isWin === true} apiKeys={apiKeys} activeProviders={activeProviders} hasActiveProviders={hasActiveProviders} modelAliases={modelAliases} cloudEnabled={cloudEnabled} onDnsChange={(data) => setMitmStatus((prev) => ({ ...prev, dnsStatus: data.dnsStatus ?? prev.dnsStatus }))} />)}
      </section>
    </div>
  );
}
