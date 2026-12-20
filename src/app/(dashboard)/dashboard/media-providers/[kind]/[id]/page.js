"use client";

import { useParams, notFound, useRouter } from "next/navigation";
import Link from "next/link";
import { useState, useEffect, useRef } from "react";
import { isString } from "@/shared/utils/typeChecks.js";
import api from "@/shared/utils/api.js";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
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

function matchesNode(node, id, previous) {
  return node?.id === id && isString(node.name) && isString(node.prefix) &&
    (!previous.baseUrl || (isString(node.baseUrl) && node.baseUrl.trim() !== ""));
}

// MediaProviderDetailPage
export default function MediaProviderDetailPage() {
  const { kind, id } = useParams();
  return <ProviderDetail key={JSON.stringify([kind, id])} kind={kind} id={id} />;
}

function ProviderDetail({ kind, id }) {
  const router = useRouter();
  const kindConfig = MEDIA_PROVIDER_KINDS.find((k) => k.id === kind);
  const isCustom = (isCustomEmbeddingProvider(id) && kind === "embedding") || (isSystemoneCompatibleProvider(id) && kind === "systemone");

  const [customNode, setCustomNode] = useState(null);
  const [probeAccounts, setProbeAccounts] = useState(null);
  const [readState, setReadState] = useState(isCustom ? "loading" : "ready");
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const deleteInFlight = useRef(false);
  useEffect(() => () => { deleteInFlight.current = false; }, []);

  const handleDeleteCustom = async () => {
    if (deleteInFlight.current || readState !== "ready") return;
    deleteInFlight.current = true;
    setDeleting(true);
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
      if (deleteInFlight.current) router.push(`/dashboard/media-providers/${kind}`);
    } catch (error) {
      deleteInFlight.current = false;
      setDeleting(false);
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

  // A committed edit can return 204. Keep the confirmed node until a catalog
  // read supplies the current details. Retrying must never replay the write.
  const handleSaved = (updated) => {
    setShowEditModal(false);
    if (matchesNode(updated, id, customNode)) {
      setCustomNode(updated);
    } else {
      setShowDeleteConfirm(false);
      setReadState("refreshing");
    }
  };

  useEffect(() => {
    if (readState !== "loading" && readState !== "refreshing") return;
    let cancelled = false;
    // Only the initial read accepts a parsed rejection body as a catalog.
    // Strict parsing keeps malformed and empty bodies (204/205 included) as failures.
    api.get("/api/provider-nodes", { cache: "no-store", defaultHeaders: false, strictJson: true, parseEmptyJson: true })
      .catch((error) => {
        if (readState === "refreshing" || error.body === undefined) throw error;
        return error.body;
      })
      .then((d) => {
        if (cancelled) return;
        const node = (d.nodes || []).find((n) => n.id === id);
        if (readState === "refreshing" && !matchesNode(node, id, customNode)) {
          setReadState("failed");
          return;
        }
        setCustomNode(node || null);
        setReadState("ready");
      })
      .catch(() => {
        if (!cancelled) setReadState(readState === "refreshing" ? "failed" : "ready");
      });
    return () => { cancelled = true; };
  }, [id, readState, customNode]);

  const customLoading = readState === "loading";
  const actionsDisabled = readState !== "ready" || deleting;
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
  const hasAccountEditor = (isCustom || !provider.noAuth) && !OAUTH_PROVIDERS[id];
  const otherKinds = kinds.filter((item) => item !== kind);

  return (
    <div className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-3 text-dd-text">
      <header className="flex flex-col gap-1">
        <Link href={`/dashboard/media-providers/${kind}`} className="inline-flex min-h-dd-control-sm w-fit items-center gap-1 rounded-dd px-2 text-[13px] text-dd-muted outline-none transition-colors hover:text-dd-accent focus-visible:shadow-dd-focus">
          <span aria-hidden="true" className="material-symbols-outlined text-[18px]">arrow_back</span>{kindConfig.label}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <ProviderLogo provider={provider.id} fallbackText={provider.textIcon} size={36} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-semibold tracking-tight text-dd-text">{provider.name}</h1>
              {!isCustom && provider.notice?.apiKeyUrl && <a href={provider.notice.apiKeyUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-dd-control-sm min-w-dd-control-sm items-center gap-1 rounded-dd px-2 text-xs font-medium text-dd-accent outline-none hover:underline focus-visible:shadow-dd-focus"><span aria-hidden="true" className="material-symbols-outlined text-[14px]">open_in_new</span>Get API Key</a>}
            </div>
            <div className="mt-1 flex flex-wrap items-start gap-1.5">
              {isCustom && <Badge tone="neutral" size="sm">Custom · {customNode?.prefix}</Badge>}
              <Badge tone="accent" size="sm">{kind.toUpperCase()}</Badge>
              {otherKinds.length > 2 ? (
                <details className="min-w-0 flex-1 basis-32 text-xs text-dd-muted">
                  <summary className="cursor-pointer leading-5 hover:text-dd-text">{otherKinds.length} other services</summary>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {otherKinds.map((item) => <Badge key={item} tone="neutral" size="sm">{item.toUpperCase()}</Badge>)}
                  </div>
                </details>
              ) : otherKinds.map((item) => <Badge key={item} tone="neutral" size="sm">{item.toUpperCase()}</Badge>)}
            </div>
          </div>
          {isCustom && <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" icon="edit" disabled={actionsDisabled} onClick={() => setShowEditModal(true)}>Edit</Button><Button size="sm" variant="danger" icon="delete" disabled={actionsDisabled} onClick={() => setShowDeleteConfirm(true)}>Delete</Button></div>}
        </div>
      </header>
      {readState === "refreshing" && <p role="status">Saved. Refreshing provider details…</p>}
      {readState === "failed" && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert">Saved, but provider details could not be refreshed. Showing the previous details.</p>
          <Button size="sm" variant="secondary" onClick={() => setReadState("refreshing")}>Retry</Button>
        </div>
      )}
      {deleteError && <p role="alert" className="rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-4 py-3 text-[13px] text-dd-danger">{deleteError}</p>}
      {!isCustom && provider.kindNotice?.[kind] && <div role="note" className="flex items-start gap-3 rounded-dd border border-dd-warning/30 bg-dd-warning/10 px-4 py-3 text-[13px] text-dd-warning"><span aria-hidden="true" className="material-symbols-outlined text-[18px]">warning</span><p>{provider.kindNotice[kind]}</p></div>}
      {!isCustom && provider.notice?.text && !provider.deprecated && <div role="note" className="flex flex-col gap-2 rounded-dd border border-dd-info/30 bg-dd-info/10 px-4 py-3 text-[13px] text-dd-info sm:flex-row sm:items-center"><span aria-hidden="true" className="material-symbols-outlined text-[18px]">info</span><p className="min-w-0 flex-1">{provider.notice.text}</p></div>}

      {/* Connections */}
      {!isCustom && provider.noAuth ? (
        <NoAuthProxyCard providerId={id} />
      ) : OAUTH_PROVIDERS[id] ? (
        <div role="note" className="rounded-dd border border-dd-border px-4 py-3 text-[13px]">
          <p className="mb-2 text-dd-muted">This service shares your existing OAuth connections.</p>
          <Link href={`/dashboard/providers/${id}`} className="text-dd-accent underline outline-none focus-visible:shadow-dd-focus">Manage OAuth connections</Link>
        </div>
      ) : (
        <ConnectionsCard providerId={id} isOAuth={false} onAccountsChange={setProbeAccounts} />
      )}

      {/* Models are manually registered for custom nodes; no synthetic defaults.
          TTS keeps its ModelsCard so a custom (dashboard-added) TTS model id can
          be registered on top of the built-in catalog. */}
      {kind !== "webSearch" && kind !== "webFetch" && (
        <ModelsCard
          providerId={id}
          accounts={hasAccountEditor ? probeAccounts : undefined}
          kindFilter={kind}
          providerAliasOverride={isCustom ? customNode?.prefix : undefined}
        />
      )}

      {/* Provider Info — config-driven, supports searchConfig, fetchConfig, ttsConfig, embeddingConfig, systemoneConfig, searchViaChat */}
      {!isCustom && (provider.searchConfig || provider.fetchConfig || provider.ttsConfig || provider.sttConfig || provider.embeddingConfig || provider.systemoneConfig || provider.searchViaChat) && (
        <Disclosure title="Provider configuration" icon="info">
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
        </Disclosure>
      )}

      {kind === "embedding" && (
        <EmbeddingExampleCard providerId={id} customAlias={customNode?.prefix} />
      )}
      {kind === "systemone" && <GenericExampleCard providerId={id} kind={kind} providerAliasOverride={isCustom ? customNode?.prefix : undefined} />}
      {kind === "tts" && <TtsExampleCard providerId={id} />}
      {kind === "stt" && !isCustom && <SttExampleCard providerId={id} />}
      {!isCustom && kind !== "systemone" && KIND_EXAMPLE_CONFIG[kind] && <GenericExampleCard providerId={id} kind={kind} />}

      {isCustom && kind === "embedding" && <AddCustomEmbeddingModal isOpen={showEditModal} node={customNode} onClose={() => setShowEditModal(false)} onSaved={handleSaved} />}
      {isCustom && kind === "systemone" && <AddSystemoneCompatibleModal isOpen={showEditModal} node={customNode} onClose={() => setShowEditModal(false)} onSaved={handleSaved} />}
      <ConfirmDialog
        open={showDeleteConfirm}
        title={`Delete custom ${kind === "systemone" ? "System One" : "embedding"} node?`}
        message={`This removes custom ${kind === "systemone" ? "System One" : "embedding"} node and all its connections. This cannot be undone.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
        pending={deleting}
        pendingLabel="Deleting…"
        onConfirm={handleDeleteCustom}
        onCancel={() => setShowDeleteConfirm(false)}
      />
    </div>
  );
}
