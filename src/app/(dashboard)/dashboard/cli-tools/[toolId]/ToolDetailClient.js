"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { CardSkeleton } from "@/shared/components";
import { CLI_TOOLS } from "@/shared/constants/cliTools";
import { getModelsByProviderId, PROVIDER_ID_TO_ALIAS } from "@/shared/constants/models";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";
import { loadToolConfiguration } from "../toolConfiguration.js";
import { fallbackConnectionModels } from "../connectionModels";
import {
  ClaudeToolCard, CodexToolCard, DroidToolCard, OpenClawToolCard,
  HermesToolCard, DefaultToolCard, OpenCodeToolCard, CoworkToolCard,
  ClineToolCard, KiloToolCard, DeepSeekTuiToolCard,
  JcodeToolCard, GrokBuildToolCard, GenericCliToolCard,
} from "../components";
import { EndpointDefaults } from "../components/BaseUrlSelect.js";

const CLOUD_URL = process.env.NEXT_PUBLIC_CLOUD_URL;

function BackLink() {
  return (
    <Link href="/dashboard/cli-tools" className="inline-flex min-h-dd-control-sm w-fit items-center gap-1 rounded-dd px-2 text-sm text-dd-muted outline-none hover:text-dd-text focus-visible:shadow-dd-focus">
      <MotionIcon name="arrow_back" size={18} />
      Back to CLI Tools
    </Link>
  );
}

export default function ToolDetailClient({ toolId, localPort = 20128 }) {
  const tool = Object.hasOwn(CLI_TOOLS, toolId) ? CLI_TOOLS[toolId] : null;
  const [isExpanded, setExpanded] = useState(true);
  const [endpointChoice, setEndpointChoice] = useState(null);
  const [connections, setConnections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [modelMappings, setModelMappings] = useState({});
  const [cloudEnabled, setCloudEnabled] = useState(false);
  const [tunnelEnabled, setTunnelEnabled] = useState(false);
  const [tunnelPublicUrl, setTunnelPublicUrl] = useState("");
  const [tailscaleEnabled, setTailscaleEnabled] = useState(false);
  const [tailscaleUrl, setTailscaleUrl] = useState("");
  const [apiKeys, setApiKeys] = useState([]);
  const [keyRequired, setKeyRequired] = useState(false);

  useEffect(() => {
    if (!tool) return;
    let mounted = true;
    (async () => {
      try {
        const { providers, settings, tunnel, keys } = await loadToolConfiguration();
        if (!mounted) return;
        setConnections(providers.connections); setCloudEnabled(settings.cloudEnabled === true);
        // A saved "enabled" preference can outlive a stopped tunnel. Prefer confirmed runtime state.
        const cloudflare = tunnel.tunnel;
        const tailscale = tunnel.tailscale;
        const publicUrl = cloudflare.publicUrl || cloudflare.tunnelUrl;
        const useTunnel = (cloudflare.enabled ?? cloudflare.settingsEnabled) === true && !!publicUrl;
        const useTailscale = (tailscale.enabled ?? tailscale.settingsEnabled) === true && !!tailscale.tunnelUrl;
        setTunnelEnabled(useTunnel);
        setTunnelPublicUrl(useTunnel ? publicUrl : "");
        setTailscaleEnabled(useTailscale);
        setTailscaleUrl(useTailscale ? tailscale.tunnelUrl : "");
        setApiKeys(keys.keys);
        setKeyRequired(settings.requireApiKey === true);
        setLoadError("");
      } catch (error) {
        if (mounted) setLoadError(error.message);
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, [loadAttempt, tool]);

  const getActiveProviders = () => connections.filter((c) => c.isActive !== false);

  const getAllAvailableModels = () => {
    const activeProviders = getActiveProviders();
    const models = [];
    const seenModels = new Set();
    activeProviders.forEach((conn) => {
      const alias = PROVIDER_ID_TO_ALIAS[conn.provider] || conn.provider;
      const providerModels = getModelsByProviderId(conn.provider);
      const modelList = providerModels.length > 0
        ? providerModels.map((m) => ({ id: m.id, prefix: alias }))
        : fallbackConnectionModels(conn).map((m) => ({ id: m.id, prefix: conn.providerSpecificData?.prefix || alias }));
      modelList.forEach(({ id, prefix }) => {
        const modelValue = `${prefix}/${id}`;
        if (!seenModels.has(modelValue)) {
          seenModels.add(modelValue);
          models.push({ value: modelValue, label: modelValue, provider: conn.provider, alias: prefix, connectionName: conn.name, modelId: id });
        }
      });
    });
    return models;
  };

  const handleModelMappingChange = useCallback((tId, alias, target) => {
    setModelMappings((prev) => {
      if (prev[tId]?.[alias] === target) return prev;
      return { ...prev, [tId]: { ...prev[tId], [alias]: target } };
    });
  }, []);

  const getBaseUrl = () => {
    if (tunnelEnabled && tunnelPublicUrl) return tunnelPublicUrl;
    if (cloudEnabled && CLOUD_URL) return CLOUD_URL;
    if (tool.requiresExternalUrl && tailscaleEnabled && tailscaleUrl) return tailscaleUrl;
    return `http://localhost:${localPort}`;
  };

  const renderToolCard = () => {
    const availableModels = getAllAvailableModels();
    const hasActiveProviders = availableModels.length > 0;
    const commonProps = {
      tool,
      isExpanded,
      onToggle: () => setExpanded((current) => !current),
      baseUrl: getBaseUrl(),
      apiKeys,
      keyRequired,
      tunnelEnabled,
      tunnelPublicUrl,
      tailscaleEnabled,
      tailscaleUrl,
    };

    switch (toolId) {
      case "claude": return <ClaudeToolCard {...commonProps} activeProviders={getActiveProviders()} modelMappings={modelMappings[toolId] || {}} onModelMappingChange={(a, t) => handleModelMappingChange(toolId, a, t)} hasActiveProviders={hasActiveProviders} cloudEnabled={cloudEnabled} />;
      case "codex": return <CodexToolCard {...commonProps} activeProviders={getActiveProviders()} cloudEnabled={cloudEnabled} />;
      case "opencode": return <OpenCodeToolCard {...commonProps} activeProviders={getActiveProviders()} cloudEnabled={cloudEnabled} />;
      case "cowork": return <CoworkToolCard {...commonProps} activeProviders={getActiveProviders()} hasActiveProviders={hasActiveProviders} cloudEnabled={cloudEnabled} cloudUrl={CLOUD_URL} tunnelEnabled={tunnelEnabled} tunnelPublicUrl={tunnelPublicUrl} tailscaleEnabled={tailscaleEnabled} tailscaleUrl={tailscaleUrl} />;
      case "droid": return <DroidToolCard {...commonProps} activeProviders={getActiveProviders()} hasActiveProviders={hasActiveProviders} cloudEnabled={cloudEnabled} />;
      case "openclaw": return <OpenClawToolCard {...commonProps} activeProviders={getActiveProviders()} hasActiveProviders={hasActiveProviders} cloudEnabled={cloudEnabled} />;
      case "hermes": return <HermesToolCard {...commonProps} activeProviders={getActiveProviders()} hasActiveProviders={hasActiveProviders} cloudEnabled={cloudEnabled} />;
      case "cline": return <ClineToolCard {...commonProps} activeProviders={getActiveProviders()} cloudEnabled={cloudEnabled} />;
      case "kilo": return <KiloToolCard {...commonProps} activeProviders={getActiveProviders()} cloudEnabled={cloudEnabled} />;
      case "deepseek-tui": return <DeepSeekTuiToolCard {...commonProps} activeProviders={getActiveProviders()} hasActiveProviders={hasActiveProviders} cloudEnabled={cloudEnabled} />;
      case "jcode": return <JcodeToolCard {...commonProps} activeProviders={getActiveProviders()} hasActiveProviders={hasActiveProviders} cloudEnabled={cloudEnabled} />;
      case "grok-build": return <GrokBuildToolCard {...commonProps} activeProviders={getActiveProviders()} hasActiveProviders={hasActiveProviders} cloudEnabled={cloudEnabled} />;
      case "pi":
      case "crush":
      case "forge":
      case "smelt":
      case "codewhale":
        return <GenericCliToolCard {...commonProps} activeProviders={getActiveProviders()} hasActiveProviders={hasActiveProviders} cloudEnabled={cloudEnabled} />;
      default: return <DefaultToolCard toolId={toolId} {...commonProps} activeProviders={getActiveProviders()} cloudEnabled={cloudEnabled} cloudUrl={CLOUD_URL} />;
    }
  };

  if (!tool) {
    return (
      <div className="v5-dashboard-page mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-2 text-[13px] text-dd-text">
        <BackLink />
        <EmptyState icon="search_off" title="Tool not found" message="Tool not found or disabled." />
      </div>
    );
  }

  return (
    <div className="v5-dashboard-page mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-2 text-[13px] text-dd-text">
      <BackLink />
      {(loading || loadError) && <PageHeader icon={tool.icon || "terminal"} title={tool.name} subtitle={tool.description} />}
      {loading ? <CardSkeleton /> : loadError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-dd border border-dd-danger p-3">
          <MotionIcon name="error" size={18} className="text-dd-danger" />
          <p className="min-w-0 flex-1">{loadError}</p>
          <Button size="sm" variant="secondary" icon="refresh" onClick={() => {
            setLoading(true);
            setLoadAttempt((value) => value + 1);
          }}>Retry configuration</Button>
        </div>
      ) : (
        <EndpointDefaults.Provider value={{ localPort, endpointChoice, setEndpointChoice }}>
          {renderToolCard()}
        </EndpointDefaults.Provider>
      )}
    </div>
  );
}
