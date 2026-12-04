"use client";

import { requestSettings } from "@/store/settingsStore";

import { useState, useEffect } from "react";
import { MITM_TOOLS } from "@/shared/constants/cliTools";
import { getModelsByProviderId } from "@/shared/constants/models";
import { isOpenAICompatibleProvider, isAnthropicCompatibleProvider } from "@/shared/constants/providers";
import { Card, CardContent } from "@/shared/ui/components/Card.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";
import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";
import { MitmServerCard, MitmToolCard } from "@/app/(dashboard)/dashboard/cli-tools/components";
import { readModelAliases } from "@/shared/utils/modelAliases";
import api from "@/shared/utils/api";

// Optional best-effort reads. The former raw fetch only parsed successful bodies,
// never read an error body and sent no JSON Content-Type, so the bare GET stays
// bare, every successful body is parsed strictly (204/205 included) and HTTP
// failures reject on the status alone.
const OPTIONAL_READ = { defaultHeaders: false, strictJson: true, parseEmptyJson: true, skipErrorBody: true };

export default function MitmPageClient() {
  const v5 = useUiV5();
  const [connections, setConnections] = useState([]);
  const [apiKeys, setApiKeys] = useState([]);
  const [modelAliases, setModelAliases] = useState({});
  const [cloudEnabled, setCloudEnabled] = useState(false);
  const [expandedTool, setExpandedTool] = useState(null);
  const [mitmStatus, setMitmStatus] = useState({ running: false, certExists: false, dnsStatus: {}, hasCachedPassword: false });

  useEffect(() => {
    fetchConnections();
    fetchApiKeys();
    fetchAliases();
    fetchCloudSettings();
  }, []);

  const fetchConnections = async () => {
    try {
      const data = await api.get("/api/providers", OPTIONAL_READ);
      setConnections(data.connections || []);
    } catch { /* ignore */ }
  };

  const fetchApiKeys = async () => {
    try {
      const data = await api.get("/api/keys", OPTIONAL_READ);
      setApiKeys(data.keys || []);
    } catch { /* ignore */ }
  };

  const fetchAliases = async () => {
    try {
      setModelAliases(await readModelAliases({ skipErrorBody: true }));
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
        setCloudEnabled(data.cloudEnabled || false);
      }
    } catch { /* ignore */ }
  };

  const getActiveProviders = () => connections.filter(c => c.isActive !== false);

  const hasActiveProviders = () => {
    const active = getActiveProviders();
    return active.some(conn =>
      getModelsByProviderId(conn.provider).length > 0 ||
      isOpenAICompatibleProvider(conn.provider) ||
      isAnthropicCompatibleProvider(conn.provider)
    );
  };

  const mitmTools = Object.entries(MITM_TOOLS);

  return (
    <div className={v5 ? "v5-dashboard-page flex w-full min-w-0 flex-col gap-4 text-dd-text" : "flex w-full flex-col gap-4"}>
      <PageHeader icon="security" title="MITM Proxy" subtitle="Redirect supported IDE traffic through configured providers" />
      <Card padding={false} className="border-dd-warning/40"><CardContent className="flex items-start gap-3">{v5 ? <MotionIcon name="warning" size={20} className="shrink-0 text-dd-warning" /> : <span className="material-symbols-outlined shrink-0 text-dd-warning" aria-hidden="true">warning</span>}<div className="space-y-1"><Badge tone="warning">Use with care</Badge><p className="text-[13px] leading-relaxed text-dd-text">MITM intercepts HTTPS traffic from IDE tools through a local CA to redirect requests to your providers. It may violate tool terms and risk account bans.</p></div></CardContent></Card>
      <MitmServerCard apiKeys={apiKeys} cloudEnabled={cloudEnabled} onStatusChange={setMitmStatus} />
      <section className="grid gap-4" aria-label="MITM tool configuration">{mitmTools.map(([toolId, tool]) => <MitmToolCard key={toolId} tool={tool} isExpanded={expandedTool === toolId} onToggle={() => setExpandedTool(expandedTool === toolId ? null : toolId)} serverRunning={mitmStatus.running} dnsActive={mitmStatus.dnsStatus?.[toolId] || false} hasCachedPassword={mitmStatus.hasCachedPassword || false} needsSudoPassword={mitmStatus.needsSudoPassword !== false} isWin={mitmStatus.isWin === true} apiKeys={apiKeys} activeProviders={getActiveProviders()} hasActiveProviders={hasActiveProviders()} modelAliases={modelAliases} cloudEnabled={cloudEnabled} onDnsChange={(data) => setMitmStatus((prev) => ({ ...prev, dnsStatus: data.dnsStatus ?? prev.dnsStatus }))} />)}</section>
    </div>
  );
}
