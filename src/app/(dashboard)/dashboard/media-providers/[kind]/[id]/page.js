"use client";

import { useParams, notFound, useRouter } from "next/navigation";
import Link from "next/link";
import { useState, useEffect } from "react";
import api from "@/shared/utils/api.js";
import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";
import Button from "@/shared/ui/components/Button.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import { ProviderLogo } from "@/shared/ui/components/ProviderLogo.jsx";
import { AddCustomEmbeddingModal, AddSystemoneCompatibleModal, NoAuthProxyCard, ProviderInfoCard } from "@/shared/components";
import { MEDIA_PROVIDER_KINDS, AI_PROVIDERS, OAUTH_PROVIDERS, isCustomEmbeddingProvider, isSystemoneCompatibleProvider, isLocalOllamaProvider } from "@/shared/constants/providers";
import ConnectionsCard from "@/app/(dashboard)/dashboard/providers/components/ConnectionsCard";
import ModelsCard from "@/app/(dashboard)/dashboard/providers/components/ModelsCard";
import { KIND_EXAMPLE_CONFIG } from "./components/exampleShared";
import { EmbeddingExampleCard } from "./components/EmbeddingExampleCard";
import { TtsExampleCard } from "./components/TtsExampleCard";
import { GenericExampleCard } from "./components/GenericExampleCard";
import { SttExampleCard } from "./components/SttExampleCard";

// MediaProviderDetailPage
export default function MediaProviderDetailPage() {
  const v5 = useUiV5();
  const { kind, id } = useParams();
  const router = useRouter();
  const kindConfig = MEDIA_PROVIDER_KINDS.find((k) => k.id === kind);
  const isCustom = (isCustomEmbeddingProvider(id) && kind === "embedding") || (isSystemoneCompatibleProvider(id) && kind === "systemone");

  const handleDeleteCustom = async () => {
    setDeleteError("");
    try {
      // The shared client resolves at the response headers, so an accepted delete navigates
      // even when the unused success body never arrives. A refusal carries the parsed body:
      // only its `error` field is shown; malformed/null bodies fall back to the generic message.
      await api.del(`/api/provider-nodes/${id}`, {
        defaultHeaders: false,
        skipSuccessBody: true,
        parseEmptyJson: true,
        jsonParseFallback: {},
      });
      router.push(`/dashboard/media-providers/${kind}`);
    } catch (error) {
      // An HTTP refusal keeps its parsed body; a transport failure keeps its own message.
      setDeleteError(
        error?.body !== undefined
          ? (error.body?.error || "Failed to delete custom embedding node")
          : (error?.message || "Failed to delete custom embedding node")
      );
    } finally {
      setShowDeleteConfirm(false);
    }
  };

  const [customNode, setCustomNode] = useState(null);
  const [customLoading, setCustomLoading] = useState(isCustom);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  // Fetch custom node info from API for custom provider nodes
  useEffect(() => {
    if (!isCustom) return;
    let cancelled = false;
    // This read ignores the HTTP status: a parsed rejection body is handled like a success.
    // Strict parsing keeps malformed and empty bodies (204/205 included) as failures.
    api.get("/api/provider-nodes", { cache: "no-store", defaultHeaders: false, strictJson: true, parseEmptyJson: true })
      .catch((error) => {
        if (error.body === undefined) throw error;
        return error.body;
      })
      .then((d) => {
        if (cancelled) return;
        setCustomNode((d.nodes || []).find((n) => n.id === id) || null);
        setCustomLoading(false);
      })
      .catch(() => { if (!cancelled) setCustomLoading(false); });
    return () => { cancelled = true; };
  }, [id, isCustom]);

  if (!kindConfig) return notFound();

  const builtInProvider = AI_PROVIDERS[id];

  const provider = isCustom
    ? (customNode ? { id, name: customNode.name || (kind === "systemone" ? "Custom System One" : "Custom Embedding"), textIcon: kind === "systemone" ? "S1" : "CE" } : null)
    : builtInProvider;

  if (!isCustom && !builtInProvider) return notFound();
  if (isCustom && !customLoading && !customNode) return notFound();
  if (customLoading) {
    return <div className="py-12 text-center text-[13px] text-dd-muted">Loading...</div>;
  }

  const baseKinds = provider.serviceKinds ?? ["llm"];
  const localEmbeddingOverride = isLocalOllamaProvider(provider.id) && kind === "embedding";
  const kinds = isCustom
    ? [kind]
    : (localEmbeddingOverride ? Array.from(new Set([...baseKinds, "embedding"])) : baseKinds);
  if (!isCustom && !kinds.includes(kind)) return notFound();

  return (
    <div className={`mx-auto flex w-full max-w-7xl flex-col gap-6${v5 ? " min-w-0 text-dd-text" : ""}`}>
      <header className="flex flex-col gap-4">
        <Link href={`/dashboard/media-providers/${kind}`} className="inline-flex min-h-11 w-fit items-center gap-1 rounded-dd px-2 text-[13px] text-dd-muted outline-none transition-colors hover:text-dd-accent focus-visible:shadow-dd-focus">
          <span aria-hidden="true" className="material-symbols-outlined text-[18px]">arrow_back</span>{kindConfig.label}
        </Link>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <ProviderLogo provider={provider.id} fallbackText={provider.textIcon} size={48} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-semibold tracking-tight text-dd-text">{provider.name}</h1>
              {!isCustom && provider.notice?.apiKeyUrl && <a href={provider.notice.apiKeyUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 min-w-11 items-center gap-1 rounded-dd px-2 text-xs font-medium text-dd-accent outline-none hover:underline focus-visible:shadow-dd-focus"><span aria-hidden="true" className="material-symbols-outlined text-[14px]">open_in_new</span>Get API Key</a>}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {isCustom && <Badge tone="neutral" size="sm">Custom · {customNode?.prefix}</Badge>}
              {kinds.map((item) => <Badge key={item} tone={item === kind ? "accent" : "neutral"} size="sm">{item.toUpperCase()}</Badge>)}
            </div>
          </div>
          {isCustom && <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" icon="edit" onClick={() => setShowEditModal(true)}>Edit</Button><Button size="sm" variant="danger" icon="delete" onClick={() => setShowDeleteConfirm(true)}>Delete</Button></div>}
        </div>
      </header>
      {deleteError && <p role="alert" className="rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-4 py-3 text-[13px] text-dd-danger">{deleteError}</p>}
      {!isCustom && provider.kindNotice?.[kind] && <div role="note" className="flex items-start gap-3 rounded-dd border border-dd-warning/30 bg-dd-warning/10 px-4 py-3 text-[13px] text-dd-warning"><span aria-hidden="true" className="material-symbols-outlined text-[18px]">warning</span><p>{provider.kindNotice[kind]}</p></div>}
      {!isCustom && provider.notice?.text && !provider.deprecated && <div role="note" className="flex flex-col gap-2 rounded-dd border border-dd-info/30 bg-dd-info/10 px-4 py-3 text-[13px] text-dd-info sm:flex-row sm:items-center"><span aria-hidden="true" className="material-symbols-outlined text-[18px]">info</span><p className="min-w-0 flex-1">{provider.notice.text}</p>{provider.notice.apiKeyUrl && <a href={provider.notice.apiKeyUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-medium underline outline-none focus-visible:shadow-dd-focus">Get API Key</a>}</div>}

      {/* Connections */}
      {!isCustom && provider.noAuth ? (
        <NoAuthProxyCard providerId={id} />
      ) : OAUTH_PROVIDERS[id] ? (
        <div role="note" className="rounded-dd border border-dd-border px-4 py-3 text-[13px]">
          <p className="mb-2 text-dd-muted">This service shares your existing OAuth connections.</p>
          <Link href={`/dashboard/providers/${id}`} className="text-dd-accent underline outline-none focus-visible:shadow-dd-focus">Manage OAuth connections</Link>
        </div>
      ) : (
        <ConnectionsCard providerId={id} isOAuth={false} />
      )}

      {/* Models are manually registered for custom nodes; no synthetic defaults.
          TTS keeps its ModelsCard so a custom (dashboard-added) TTS model id can
          be registered on top of the built-in catalog. */}
      {kind !== "webSearch" && kind !== "webFetch" && (
        <ModelsCard
          providerId={id}
          kindFilter={kind}
          providerAliasOverride={isCustom ? customNode?.prefix : undefined}
        />
      )}

      {/* Provider Info — config-driven, supports searchConfig, fetchConfig, ttsConfig, embeddingConfig, systemoneConfig, searchViaChat */}
      {!isCustom && (provider.searchConfig || provider.fetchConfig || provider.ttsConfig || provider.sttConfig || provider.embeddingConfig || provider.systemoneConfig || provider.searchViaChat) && (
        <ProviderInfoCard
          config={
            kind === "webFetch" ? provider.fetchConfig
              : kind === "tts" ? provider.ttsConfig
              : kind === "stt" ? provider.sttConfig
              : kind === "embedding" ? provider.embeddingConfig
              : kind === "systemone" ? provider.systemoneConfig
              : provider.searchConfig || { mode: "chat-completions", defaultModel: provider.searchViaChat?.defaultModel, pricingUrl: provider.searchViaChat?.pricingUrl, freeTier: provider.searchViaChat?.freeTier }
          }
          provider={provider}
          title={`${kindConfig.label} Config`}
        />
      )}

      {kind === "embedding" && (
        <EmbeddingExampleCard providerId={id} customAlias={customNode?.prefix} />
      )}
      {kind === "systemone" && <GenericExampleCard providerId={id} kind={kind} providerAliasOverride={isCustom ? customNode?.prefix : undefined} />}
      {kind === "tts" && <TtsExampleCard providerId={id} />}
      {kind === "stt" && !isCustom && <SttExampleCard providerId={id} />}
      {!isCustom && kind !== "systemone" && KIND_EXAMPLE_CONFIG[kind] && <GenericExampleCard providerId={id} kind={kind} />}

      {isCustom && kind === "embedding" && <AddCustomEmbeddingModal isOpen={showEditModal} node={customNode} onClose={() => setShowEditModal(false)} onSaved={(updated) => { setCustomNode(updated); setShowEditModal(false); }} />}
      {isCustom && kind === "systemone" && <AddSystemoneCompatibleModal isOpen={showEditModal} node={customNode} onClose={() => setShowEditModal(false)} onSaved={(updated) => { setCustomNode(updated); setShowEditModal(false); }} />}
      <ConfirmDialog
        open={showDeleteConfirm}
        title={`Delete custom ${kind === "systemone" ? "System One" : "embedding"} node?`}
        message={`This removes custom ${kind === "systemone" ? "System One" : "embedding"} node and all its connections. This cannot be undone.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={handleDeleteCustom}
        onCancel={() => setShowDeleteConfirm(false)}
      />
    </div>
  );
}
