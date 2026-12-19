"use client";
import { usePlaygroundDiscovery } from "./usePlaygroundDiscovery";
import { ensureSessionForModel, STORAGE_KEYS, createId, safeParse, textValue, humanize, formatRelativeTime, makeSessionTitle, buildUserContent, fileToDataUrl, cloneSession } from "./playgroundSessionHelpers";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useHydrated } from "@/shared/hooks/useHydrated.js";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import { Card } from "@/shared/ui/components/Card.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import { ProviderLogo } from "@/shared/ui/components/ProviderLogo.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import Textarea from "@/shared/ui/components/Textarea.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import Pagination from "@/shared/ui/components/Pagination.jsx";
import SegmentedControl from "@/shared/ui/components/SegmentedControl.jsx";
import PlaygroundCompare from "./PlaygroundCompare.jsx";
import { readChatStream, throwIfStreamFailed } from "@/lib/playground/compare";
import { sanitizeErrorText } from "@/lib/playground/errors";
import { getThinkingLevels } from "open-sse/providers/thinkingLevels.js";
import { buildModelIndex, getConnectionOptions, getModelReasoningOptions, normalizeReasoningEffort, paginateSessions, resolveSavedModel } from "./playgroundHelpers";
import { isRecord, isString } from "../../../../shared/utils/typeChecks.js";
// History comes from local storage. Never load a remote URL as a preview.
function hasLocalImage(attachment) {
  return isString(attachment?.dataUrl) && /^data:image\/[a-z0-9.+-]+;base64,/i.test(attachment.dataUrl);
}

// Hydrate the same disabled picker the server rendered. Mount chat only once
// browser state is available, so defaults never race a later restore effect.
export default function PlaygroundPageClient() {
  const ready = useHydrated();
  const listId = useId();
  return ready ? <PlaygroundChat /> : (
    <main aria-label="Model playground" aria-busy="true" className="p-4">
      <button type="button" role="combobox" aria-controls={listId} aria-expanded="false" aria-label="Model" disabled>Loading models…</button>
      <div id={listId} role="listbox" aria-label="Models" hidden />
    </main>
  );
}

function readPlaygroundState() {
  // Keep readable fields, but never persist a partial snapshot over older data.
  const failed = new Set();
  function read(key, fallback = "") {
    try {
      return globalThis.localStorage.getItem(STORAGE_KEYS[key]) ?? fallback;
    } catch {
      failed.add(key);
      return fallback;
    }
  }
  const history = safeParse(read("sessions", "[]"), null);
  const sessions = [];
  if (Array.isArray(history)) {
    for (const session of history) {
      if (!isRecord(session) ||
          (session.messages != null && !Array.isArray(session.messages)) ||
          session.messages?.some((message) => !isRecord(message) ||
            (message.attachments != null && !Array.isArray(message.attachments)))) {
        failed.add("sessions");
        continue;
      }
      sessions.push({ ...session, messages: session.messages ?? [] });
    }
  } else {
    failed.add("sessions");
  }
  const activeSessionId = read("activeSessionId");
  const activeProviderId = read("activeProviderId");
  const draft = read("draft");
  const reasoningEffort = read("reasoningEffort") || "auto";
  const activeConnectionId = read("activeConnectionId") || "auto";
  return {
    sessions, activeSessionId, activeProviderId, draft, reasoningEffort, activeConnectionId,
    writable: failed.size === 0,
    unknownPin: failed.has("activeConnectionId") || (activeConnectionId !== "auto" && failed.has("activeProviderId")),
  };
}

function persistChanges(previous, next, onFailure) {
  try {
    for (const [key, value] of Object.entries(next)) {
      if (previous[key] === value) continue;
      globalThis.localStorage.setItem(STORAGE_KEYS[key], key === "sessions" ? JSON.stringify(value) : value);
    }
    return { ...previous, ...next };
  } catch {
    onFailure();
    return previous;
  }
}

function PlaygroundChat() {
  const [providerGroups, setProviderGroups] = useState([]);
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saved] = useState(readPlaygroundState);
  const [sessions, setSessions] = useState(saved.sessions);
  const [selectedSessionId, setActiveSessionId] = useState(saved.activeSessionId);
  const savedProviderId = saved.activeProviderId;
  const initialChat = useRef(null);
  const needsInitialChat = useRef(sessions.length === 0);
  const [draft, setDraft] = useState(saved.draft);
  const [preferredEffort, setReasoningEffort] = useState(saved.reasoningEffort);
  const [connection, setConnection] = useState({
    providerId: savedProviderId, id: saved.activeConnectionId, unknown: saved.unknownPin,
  });
  const [attachments, setAttachments] = useState([]);
  const [isSending, setIsSending] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState("");
  const transcriptRef = useRef(null);
  const followRef = useRef(true);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [activeModelIndex, setActiveModelIndex] = useState(-1);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [mode, setMode] = useState("chat");
  const fileInputRef = useRef(null);
  const abortRef = useRef(null);
  const modelMenuRef = useRef(null);
  const modelTriggerRef = useRef(null);
  const modelListboxId = useId();
  const modelLabelId = useId();
  const modelValueId = useId();
  const historyMenuRef = useRef(null);
  const historyTriggerRef = useRef(null);
  // Discovery supplies the first model for an empty history. A later user
  // selection or deletion must never trigger another initialization.
  const receiveGroups = useCallback((groups) => {
    setProviderGroups(groups);
    if (!needsInitialChat.current || !groups.length) return;
    const provider = groups.find((group) => group.providerId === savedProviderId) || groups[0];
    const session = ensureSessionForModel(provider.models[0]);
    if (!session) return;
    needsInitialChat.current = false;
    initialChat.current = session;
    setSessions((prev) => prev.length ? prev : [session]);
  }, [savedProviderId]);
  const { setup, readFailure, partial, retry } = usePlaygroundDiscovery(receiveGroups, setLoadingData, setLoadError);
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(event.target)) {
        setModelMenuOpen(false);
      }
      if (historyMenuRef.current && !historyMenuRef.current.contains(event.target) && !historyTriggerRef.current?.contains(event.target)) {
        setHistoryOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);
  // Abort any in-flight chat request when the component unmounts so a
  // navigation away mid-stream can't setState on an unmounted tree.
  useEffect(() => () => abortRef.current?.abort(), []);
  // Rows are addressed by the node id; the configured prefix (and a raw
  // upstream id saved before node binding) are legacy aliases. A saved
  // selection resolves only to a row of its own provider and never through an
  // ambiguous alias; an unresolved one has to be selected again.
  const modelLookup = useMemo(() => buildModelIndex(providerGroups), [providerGroups]);
  const findSavedModel = (savedId, savedProviderId) => resolveSavedModel(modelLookup, savedId, savedProviderId);

  // Resolve history and its provider together, including when a stale stored
  // session id falls back to the first chat. Never substitute another model
  // for a missing or ambiguous saved selection.
  const currentSession = sessions.find((session) => session.id === selectedSessionId) || sessions[0] || null;
  const activeSessionId = currentSession?.id || "";
  const sessionModel = currentSession ? findSavedModel(currentSession.modelId, currentSession.providerId) : null;
  const activeProviderId = currentSession
    ? sessionModel?.providerId || currentSession.providerId || savedProviderId
    : providerGroups[0]?.providerId || savedProviderId;
  const activeProviderGroup = providerGroups.find((group) => group.providerId === activeProviderId);
  const activeModel = currentSession ? sessionModel : activeProviderGroup?.models[0] || null;

  const reasoningOptions = useMemo(() => {
    if (!activeModel) return null;
    return getModelReasoningOptions(activeModel.providerId, activeModel.requestModel, { getThinkingLevels });
  }, [activeModel]);

  // Keep the preference across switches, but send only supported effort.
  const reasoningEffort = normalizeReasoningEffort(reasoningOptions, preferredEffort);
  const currentMessages = currentSession?.messages || [];
  // Follow a response until the reader scrolls up. Each bubble owns its text,
  // including partial output retained after stopping or reloading.
  useEffect(() => { followRef.current = true; }, [activeSessionId, mode]);
  useEffect(() => {
    const log = transcriptRef.current;
    if (log && followRef.current) log.scrollTop = log.scrollHeight;
  }, [currentSession, mode]);

  const sessionItems = useMemo(() => [...sessions].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()), [sessions]);
  const paginatedSessions = useMemo(() => paginateSessions(sessionItems, historyPage, 10), [sessionItems, historyPage]);

  // New chats appear at the top. Pagination already clamps after deletion.
  const prependSession = (session) => {
    setSessions((prev) => [session, ...prev]);
    setHistoryPage(1);
  };
  const activeConnectionOptions = useMemo(() => getConnectionOptions(activeProviderGroup), [activeProviderGroup]);
  // A stale provider pin stays blocked even if another provider reuses its id.
  const setActiveConnectionId = (id) => setConnection({ id, providerId: activeProviderId });
  const connectionValue = connection.id;
  const pinProviderId = connectionValue === "auto" ? activeProviderId : connection.providerId || activeProviderId;
  // Retrying discovery keeps the current models mounted, so pin checks must stay active.
  const missingPin = activeModel && (connection.unknown || (connectionValue !== "auto" &&
    (pinProviderId !== activeProviderId || !activeProviderGroup?.connections.some((item) => item.id === connectionValue))));
  const canSend = !missingPin && !isSending && !!activeModel && (draft.trim().length > 0 || attachments.length > 0);

  // Track changes by identity so restoring a legacy chat or typing in the
  // composer never reserializes unchanged history. Keep stale-id recovery.
  const persisted = useRef({
    sessions, activeSessionId: sessions.length ? selectedSessionId || activeSessionId : activeSessionId, activeProviderId: pinProviderId,
    draft, reasoningEffort: preferredEffort, activeConnectionId: connectionValue,
  });
  const [memoryOnly, setMemoryOnly] = useState(!saved.writable);
  useEffect(() => {
    if (memoryOnly) return;
    // Discovery creates an empty chat for display. Persist it only after
    // an edit, and release the old pin before changing its provider.
    const placeholder = sessions.length === 1 && sessions[0] === initialChat.current;
    const pinChanged = connectionValue !== persisted.current.activeConnectionId;
    const next = {
      activeConnectionId: connectionValue,
      draft, reasoningEffort: preferredEffort,
      ...(!placeholder && { sessions, activeSessionId }),
      ...((!placeholder || pinChanged) && { activeProviderId: pinProviderId }),
    };
    persisted.current = persistChanges(persisted.current, next, () => setMemoryOnly(true));
  }, [memoryOnly, sessions, activeSessionId, pinProviderId, draft, preferredEffort, connectionValue]);

  const updateSession = (sessionId, updater) => {
    setSessions((prev) => prev.map((session) => session.id === sessionId ? updater(cloneSession(session)) : session));
  };

  const handleNewChat = () => {
    if (!activeModel) return;
    const session = ensureSessionForModel(activeModel);
    if (!session) return;
    prependSession(session);
    setActiveSessionId(session.id);
    setLoadError("");
  };

  const handleSelectSession = (sessionId) => {
    const session = sessions.find((item) => item.id === sessionId);
    if (!session) return;
    if (session.providerId !== activeProviderId) setActiveConnectionId("auto");
    setActiveSessionId(sessionId);
    setHistoryOpen(false);
  };

  const handleDeleteCurrentChat = () => {
    if (!currentSession || isSending || !globalThis.confirm(`Delete “${currentSession.title}” from chat history?`)) return;
    setHistoryOpen(false);
    const nextSessions = sessions.filter((session) => session.id !== activeSessionId);
    const fallback = nextSessions[0] || null;
    setSessions(nextSessions);
    if (fallback?.providerId !== activeProviderId) setActiveConnectionId("auto");
    setActiveSessionId(fallback?.id || "");
  };

  const handleSelectModel = (modelId, providerId) => {
    const model = resolveSavedModel(modelLookup, modelId, providerId);
    if (!model) return;
    if (model === activeModel && currentSession) {
      setModelMenuOpen(false);
      return;
    }
    setActiveConnectionId("auto");

    const current = sessions.find((session) => session.id === activeSessionId);
    // A session whose saved model cannot be resolved is rebound in place by an
    // explicit selection; a resolved one keeps its history under its model and
    // the switch starts a new chat.
    const currentModelResolved = !!current && !!findSavedModel(current.modelId, current.providerId);
    if (current && current.messages.length > 0 && currentModelResolved) {
      const session = ensureSessionForModel(model);
      if (!session) return;
      prependSession(session);
      setActiveSessionId(session.id);
    } else if (current) {
      setSessions((prev) => prev.map((item) => item.id === current.id ? {
        ...item,
        providerId: model.providerId,
        providerName: model.providerName,
        modelId: model.id,
        modelName: model.name
      } : item));
      setActiveSessionId(current.id);
    } else {
      const session = ensureSessionForModel(model);
      if (!session) return;
      prependSession(session);
      setActiveSessionId(session.id);
    }

    setModelMenuOpen(false);
  };

  const handleAttachFiles = async (event) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    const images = files.filter((file) => file.type.startsWith("image/"));
    if (images.length === 0) {
      event.target.value = "";
      return;
    }

    const converted = await Promise.all(images.map(async (file) => ({
      id: createId(),
      name: file.name,
      type: file.type,
      size: file.size,
      dataUrl: await fileToDataUrl(file)
    })));

    setAttachments((prev) => [...prev, ...converted]);
    event.target.value = "";
  };

  const removeAttachment = (attachmentId) => {
    setAttachments((prev) => prev.filter((attachment) => attachment.id !== attachmentId));
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const finalizeSessionTitle = (sessionId, titleSeed) => {
    const title = makeSessionTitle(titleSeed);
    updateSession(sessionId, (session) => ({
      ...session,
      title: session.title === "New chat" ? title : session.title,
      updatedAt: new Date().toISOString()
    }));
  };

  // Retrying reuses the failed turn, retaining its model addressing and attachments.
  const sendMessage = async (retry = false) => {
    const model = activeModel;
    if (!model || missingPin || abortRef.current) return;
    setLoadError("");
    followRef.current = true;

    const failedSession = retry ? sessions.find((item) => item.id === activeSessionId) : null;
    const failedUser = retry ? [...(failedSession?.messages || [])].reverse().find((item) => item.role === "user") : null;
    const userText = retry ? textValue(failedUser?.content) : draft.trim();
    const requestAttachments = retry ? (failedUser?.attachments || []) : attachments;
    if (!userText && requestAttachments.length === 0) return;

    let sessionId = activeSessionId;
    let session = sessions.find((item) => item.id === sessionId);
    if (!session) {
      session = ensureSessionForModel(model);
      if (!session) return;
      sessionId = session.id;
      prependSession(session);
      setActiveSessionId(sessionId);
    }

    const userMessage = {
      id: createId(),
      role: "user",
      content: userText,
      attachments: requestAttachments.map((attachment) => ({
        id: attachment.id,
        name: attachment.name,
        type: attachment.type,
        dataUrl: attachment.dataUrl
      })),
      createdAt: new Date().toISOString()
    };

    const assistantMessageId = createId();
    const assistantMessage = {
      id: assistantMessageId,
      role: "assistant",
      content: "",
      createdAt: new Date().toISOString(),
      status: "streaming"
    };

    const priorMessages = retry ? (session.messages || []).slice(0, -2) : (session.messages || []);
    const nextMessages = [...priorMessages, userMessage, assistantMessage];
    setSessions((prev) => prev.map((item) => item.id === sessionId ? {
      ...item,
      providerId: model.providerId,
      providerName: model.providerName,
      modelId: model.id,
      modelName: model.name,
      messages: nextMessages,
      updatedAt: new Date().toISOString(),
      title: item.title === "New chat" ? makeSessionTitle(userText) : item.title
    } : item));
    if (!retry) { setDraft(""); setAttachments([]); }
    setIsSending(true);
    setStreamingMessageId(assistantMessageId);

    const controller = new AbortController();
    abortRef.current = controller;

    const requestMessages = nextMessages.
    filter((message) => message.role !== "assistant" || (message.content && message.status !== "error")).
    map((message) => ({
      role: message.role,
      content: message.role === "user" ? buildUserContent(message) : message.content
    }));

    try {
      const body = {
        model: model.requestModel || model.id,
        messages: requestMessages,
        stream: true
      };
      if (reasoningEffort !== "auto") {
        body.reasoning_effort = reasoningEffort;
      }

      const headers = {
        "Content-Type": "application/json",
        Accept: "text/event-stream"
      };
      if (connectionValue !== "auto") {
        headers["x-connection-id"] = connectionValue;
      }

      const response = await fetch("/v1/chat/completions", {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(textValue(errorData.error || errorData.message || `Request failed (${response.status})`));
      }

      const reader = response.body?.getReader();
      if (!reader) {
        const data = await response.json().catch(() => ({}));
        const fallbackText = textValue(data?.choices?.[0]?.message?.content || data?.output_text || data?.error || data?.message || "");
        updateSession(sessionId, (currentSession) => ({
          ...currentSession,
          messages: currentSession.messages.map((message) => message.id === assistantMessageId ? { ...message, content: fallbackText, status: "done" } : message),
          updatedAt: new Date().toISOString()
        }));
        return;
      }

      const { text: assistantText, streamError } = await readChatStream(reader, {
        onText: (text) => {

          updateSession(sessionId, (currentSession) => ({
            ...currentSession,
            messages: currentSession.messages.map((message) => message.id === assistantMessageId ? { ...message, content: text, status: "streaming" } : message),
            updatedAt: new Date().toISOString()
          }));
        }
      });
      // An error frame inside a 200 stream, or a stream that closed without
      // content, is reported as a failed turn instead of an empty "done" bubble.
      throwIfStreamFailed({ text: assistantText, streamError });

      updateSession(sessionId, (currentSession) => ({
        ...currentSession,
        messages: currentSession.messages.map((message) => message.id === assistantMessageId ? { ...message, content: assistantText || message.content, status: "done" } : message),
        updatedAt: new Date().toISOString()
      }));
      finalizeSessionTitle(sessionId, userText);
    } catch (error) {
      if (error.name === "AbortError") {
        updateSession(sessionId, (session) => ({
          ...session,
          messages: session.messages.map((message) => message.id === assistantMessageId ? { ...message, status: "cancelled" } : message)
        }));
      } else {
        const errorText = sanitizeErrorText(error?.message || error);
        updateSession(sessionId, (currentSession) => ({
          ...currentSession,
          messages: currentSession.messages.map((message) => message.id === assistantMessageId ? { ...message, content: message.content || `Error: ${errorText}`, status: "error" } : message),
          updatedAt: new Date().toISOString()
        }));
        setLoadError(errorText || "Failed to send message.");
      }
    } finally {
      setIsSending(false);
      setStreamingMessageId("");
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const handleKeyDown = (event) => {
    if (mode === "chat" && event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (canSend) sendMessage();
    }
  };

  const modelOptions = useMemo(() => providerGroups.flatMap((group) => group.models), [providerGroups]);
  const modelLabel = activeModel ? activeModel.name : loadingData ? "Loading models…" : "Select model";
  const modelSubLabel = activeModel ? activeModel.displayModel || activeModel.requestModel : currentSession && !loadingData && modelOptions.length ? "Saved model unavailable. Select another model." : "Choose from connected providers";
  const discoveryFailed = !loadingData && !modelOptions.length && !setup && (readFailure || loadError);
  const setupLabel = setup === "providers" ? "Connect a provider" : "Manage providers";
  const discoveryNotice = loadingData ? <p role="status" className="py-4 text-center text-sm text-dd-muted">Loading providers and models…</p> :
    setup ? <EmptyState
      icon="hub"
      title={setup === "providers" ? "Connect your first provider" : "No chat models available"}
      message={setup === "providers" ? "Connect or enable a provider to choose a chat model." : "Check your provider settings or connect a provider with chat models."}
      action={{ label: setupLabel, href: "/dashboard/providers" }}
    /> : null;
  const selectedModelIndex = Math.max(0, modelOptions.findIndex((model) => model.id === activeModel?.id && model.providerId === activeModel?.providerId));
  useEffect(() => {
    if (modelMenuOpen) document.getElementById(`${modelListboxId}-opt-${activeModelIndex}`)?.scrollIntoView?.({ block: "nearest" });
  }, [modelMenuOpen, modelListboxId, activeModelIndex]);
  const openModelMenu = () => {
    setActiveModelIndex(selectedModelIndex);
    setModelMenuOpen(true);
  };
  const closeModelMenu = () => {
    setModelMenuOpen(false);
    modelTriggerRef.current?.focus();
  };
  const handleModelListKeyDown = (event) => {
    if (modelOptions.length === 0) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeModelMenu();
      return;
    }
    let nextIndex = activeModelIndex < 0 ? selectedModelIndex : activeModelIndex;
    if (event.key === "ArrowDown") nextIndex = (nextIndex + 1) % modelOptions.length;
    else if (event.key === "ArrowUp") nextIndex = (nextIndex - 1 + modelOptions.length) % modelOptions.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = modelOptions.length - 1;
    else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      handleSelectModel(modelOptions[nextIndex].id, modelOptions[nextIndex].providerId);
      modelTriggerRef.current?.focus();
      return;
    } else return;
    event.preventDefault();
    setActiveModelIndex(nextIndex);
  };
  const handleModelTriggerKeyDown = (event) => {
    if (modelMenuOpen) {
      handleModelListKeyDown(event);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActiveModelIndex(event.key === "ArrowDown" ? selectedModelIndex : Math.max(0, modelOptions.length - 1));
      setModelMenuOpen(true);
    }
  };

  return (
    <main className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-dd-bg text-dd-text" aria-label="Model playground">
      <section className="relative mx-auto flex h-full min-h-0 w-full max-w-7xl flex-1 flex-col border-x border-dd-border-subtle bg-dd-bg-alt">
        {memoryOnly && <p role="status" className="px-4 py-2 text-sm text-dd-warning">Local storage unavailable. Changes will only last until you leave this page.</p>}
        <header className="sticky top-0 z-20 shrink-0 border-b border-dd-border-subtle bg-dd-bg-alt/95 px-3 py-2 backdrop-blur sm:px-4 lg:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl aria-label="Playground mode" size="sm" options={[{ value: "chat", label: "Chat" }, { value: "compare", label: "Compare" }]} value={mode} onChange={(next) => { setMode(next); setHistoryOpen(false); setModelMenuOpen(false); }} />
            {mode === "chat" ? <div className="order-last min-w-0 basis-full md:order-none md:max-w-md md:flex-1">
              <span id={modelLabelId} className="sr-only">Model</span>
              <div ref={modelMenuRef} className="relative min-w-0">
                <button
                  ref={modelTriggerRef}
                  type="button"
                  role="combobox"
                  disabled={loadingData || !modelOptions.length}
                  onClick={() => (modelMenuOpen ? closeModelMenu() : openModelMenu())}
                  onKeyDown={handleModelTriggerKeyDown}
                  aria-haspopup="listbox"
                  aria-expanded={modelMenuOpen}
                  aria-activedescendant={modelMenuOpen ? `${modelListboxId}-opt-${activeModelIndex}` : undefined}
                  aria-controls={modelMenuOpen ? modelListboxId : undefined}
                  aria-labelledby={`${modelLabelId} ${modelValueId}`}
                  className="flex min-h-11 w-full items-center gap-2 rounded-dd border border-dd-border bg-dd-surface px-3 py-1 text-left outline-none transition-colors hover:border-dd-border-subtle hover:bg-dd-surface-2 focus-visible:shadow-dd-focus"
                >
                  {activeProviderGroup ? <ProviderLogo provider={activeProviderGroup.providerId} size={28} className="shrink-0" /> : <span className="flex size-7 shrink-0 items-center justify-center rounded-dd bg-dd-surface-2 text-dd-muted"><span aria-hidden="true" className="material-symbols-outlined text-[18px] leading-none">smart_toy</span></span>}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5"><span id={modelValueId} className="truncate text-[13px] font-semibold text-dd-text">{modelLabel}</span><span aria-hidden="true" className="material-symbols-outlined shrink-0 text-[18px] leading-none text-dd-muted">expand_more</span></span>
                    <span className="block truncate text-xs text-dd-muted">{modelSubLabel}</span>
                  </span>
                </button>
                {modelMenuOpen ? <Card padding={false} className="absolute start-0 top-[calc(100%+8px)] z-30 w-full md:w-[min(520px,calc(100vw-30rem))] md:min-w-full shadow-dd-elevated">
                  <div className="flex items-center justify-between border-b border-dd-border-subtle px-4 py-3"><div><p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-dd-subtle">Models</p><p className="text-xs text-dd-muted">From connected providers</p></div><IconButton icon="close" label="Close model list" size="sm" onClick={closeModelMenu} /></div>
                  <div role="listbox" id={modelListboxId} tabIndex={0} onKeyDown={handleModelListKeyDown} aria-label="Available models" className="max-h-[min(50dvh,calc(100dvh-16rem))] space-y-2 overflow-y-auto p-2">
                    {providerGroups.map((group) => <div key={group.providerId} role="group" aria-label={group.providerName} className="rounded-dd border border-dd-border-subtle bg-dd-bg p-2">
                      <div className="flex items-center justify-between px-1.5 py-1.5"><div className="flex min-w-0 items-center gap-2"><ProviderLogo provider={group.providerId} size={20} /><p className="truncate text-[13px] font-semibold text-dd-text">{group.providerName}</p></div><Badge size="sm">{group.models.length}</Badge></div>
                      <div className="grid gap-1.5 sm:grid-cols-2">{group.models.map((model) => { const optIndex = modelOptions.indexOf(model); const isSelected = model.id === activeModel?.id && model.providerId === activeModel?.providerId; const isActiveOption = optIndex === activeModelIndex; return <button key={`${model.providerId}/${model.id}`} id={`${modelListboxId}-opt-${optIndex}`} type="button" role="option" tabIndex={-1} onClick={() => { handleSelectModel(model.id, model.providerId); modelTriggerRef.current?.focus(); }} onMouseEnter={() => setActiveModelIndex(optIndex)} aria-selected={isSelected} className={isActiveOption ? "rounded-dd border border-dd-accent bg-dd-accent-soft px-3 py-2.5 text-left outline-none transition-colors focus-visible:shadow-dd-focus" : isSelected ? "rounded-dd border border-dd-border bg-dd-surface-2 px-3 py-2.5 text-left outline-none transition-colors focus-visible:shadow-dd-focus" : "rounded-dd border border-transparent px-3 py-2.5 text-left outline-none transition-colors hover:border-dd-border hover:bg-dd-surface-2 focus-visible:shadow-dd-focus"}><span className="block truncate text-[13px] font-medium text-dd-text">{model.name}</span><span className="mt-0.5 block truncate text-xs text-dd-muted">{model.displayModel || model.id}</span></button>; })}</div>
                    </div>)}
                  </div>
                </Card> : null}
              </div>
            </div> : null}
            {mode === "chat" && <div className="ms-auto flex items-center gap-1">
              <span ref={historyTriggerRef}><IconButton label="History" size="sm" icon="history" onClick={() => setHistoryOpen((value) => !value)} aria-expanded={historyOpen} aria-haspopup="dialog" /></span>
              <Button variant="secondary" size="sm" icon="add" onClick={handleNewChat} disabled={!activeModel || !currentMessages.length}>New chat</Button>
            </div>}
          </div>
          {partial && <div role="status" className="flex items-center gap-2 pt-1 text-xs text-dd-warning">
            Model list may be incomplete.
            <Button variant="ghost" size="sm" onClick={retry}>Retry loading models</Button>
          </div>}
          {mode === "chat" && missingPin && <div className="flex items-center justify-between gap-2 pt-1 text-xs text-dd-warning">
            Saved connection unavailable.
            <Button size="sm" onClick={() => setActiveConnectionId("auto")}>Use Auto</Button>
          </div>}
          {mode === "chat" && !missingPin && (activeConnectionOptions.length > 1 || reasoningOptions?.length > 1) && (
            <Disclosure title="Chat options" icon="tune" summary={[
              activeConnectionOptions.find((item) => item.value === connectionValue)?.label,
              reasoningOptions?.length > 1 && `${humanize(reasoningEffort)} effort`
            ].filter(Boolean).join(" · ")}>
              <div className="grid grid-cols-2 gap-2 sm:max-w-lg">
                {activeConnectionOptions.length > 1 && <div className="min-w-0"><span className="mb-1 block text-xs text-dd-muted">Connection</span><Select aria-label="Connection" options={activeConnectionOptions} value={connectionValue} onChange={setActiveConnectionId} /></div>}
                {reasoningOptions?.length > 1 && <div className="min-w-0"><span className="mb-1 block text-xs text-dd-muted">Effort</span><Select aria-label="Reasoning effort" options={reasoningOptions.map((option) => ({ value: option, label: humanize(option) }))} value={reasoningEffort} onChange={setReasoningEffort} /></div>}
              </div>
            </Disclosure>
          )}
        </header>
        {/* The playground can be smaller than the viewport. Reserve space for controls while the list scrolls. */}
        {historyOpen ? <div ref={historyMenuRef} role="dialog" aria-label="Chat history" className="absolute end-3 top-14 z-30 flex max-h-[calc(100%-4.25rem)] w-[min(360px,calc(100%-1.5rem))] flex-col overflow-auto rounded-dd-lg border border-dd-border bg-dd-surface shadow-dd-elevated">
          <div className="flex shrink-0 items-center justify-between border-b border-dd-border-subtle px-3 py-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-dd-subtle">Recent chats</p>
            <IconButton icon="close" label="Close history" size="sm" onClick={() => setHistoryOpen(false)} />
          </div>
          <div role="region" tabIndex={0} aria-label="Chat history conversations" className="min-h-16 max-h-[48dvh] space-y-1.5 overflow-y-auto p-1.5">
            {sessionItems.length === 0 ? <EmptyState icon="forum" title="No conversations yet" message="Start a message to create chat history." /> : paginatedSessions.items.map((session) => { const isActive = session.id === activeSessionId; const latestMessage = [...(session.messages || [])].reverse().find((message) => message.role === "user") || session.messages?.[0]; return <button key={session.id} type="button" onClick={() => handleSelectSession(session.id)} aria-pressed={isActive} className={isActive ? "w-full rounded-dd border border-dd-accent bg-dd-accent-soft px-3 py-2.5 text-left outline-none focus-visible:shadow-dd-focus" : "w-full rounded-dd border border-dd-border-subtle bg-dd-surface px-3 py-2.5 text-left outline-none transition-colors hover:bg-dd-surface-2 focus-visible:shadow-dd-focus"}><span className="flex items-start justify-between gap-3"><span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium text-dd-text">{session.title}</span><span className="mt-0.5 block truncate text-xs text-dd-muted">{textValue(latestMessage?.content) || "Empty chat"}</span></span><span className="shrink-0 text-[10px] text-dd-subtle">{formatRelativeTime(session.updatedAt)}</span></span></button>; })}
          </div>
          {sessionItems.length > paginatedSessions.items.length ? (
            <div className="shrink-0 border-t border-dd-border-subtle p-2 [&_nav>div]:max-w-full [&_nav>div>span]:flex-wrap">
              <Pagination page={paginatedSessions.page} pageCount={paginatedSessions.totalPages} total={sessionItems.length} rowsLabel={`${sessionItems.length} chats`} onPage={setHistoryPage} />
            </div>
          ) : null}
          {currentSession && <div className="flex shrink-0 items-center gap-2 border-t border-dd-border-subtle px-3 py-1">
            <span className="min-w-0 flex-1 truncate text-xs text-dd-muted">{currentSession.title}</span>
            <Button variant="ghost" size="sm" icon="delete" onClick={handleDeleteCurrentChat} disabled={isSending}>Delete chat</Button>
          </div>}
        </div> : null}
        {mode === "chat" && currentMessages.length > 0 && setup && (
          <Link href="/dashboard/providers" className="mx-4 mt-2 text-sm text-dd-accent underline">{setupLabel}</Link>
        )}
        {!loadingData && !setup && (readFailure || loadError) && (
          <div role="alert" className="mx-3 mt-3 max-h-[18dvh] overflow-y-auto rounded-dd-lg border border-dd-danger bg-dd-danger/10 px-4 py-3 text-[13px] text-dd-danger sm:mx-4 lg:mx-6">
            <div className="flex items-start gap-3">
              <MotionIcon name="error" size={18} className="mt-0.5 text-dd-danger" />
              <p className="min-w-0 flex-1 leading-6 [overflow-wrap:anywhere]">{readFailure || loadError}</p>
              {discoveryFailed ? <Button variant="secondary" size="sm" onClick={retry}>Retry loading models</Button> :
                <IconButton label="Dismiss error" icon="close" size="sm" onClick={() => setLoadError("")} />}
            </div>
          </div>
        )}
        <div className="flex min-h-0 flex-1 flex-col" inert={historyOpen || modelMenuOpen || undefined}>
          {mode === "compare" ? <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 sm:px-4 lg:px-6">{modelOptions.length ? <PlaygroundCompare providerGroups={providerGroups} modelOptions={modelOptions} content={buildUserContent({ content: draft, attachments })} reasoningEffort={reasoningEffort} /> : discoveryNotice}</div> : <div ref={transcriptRef} onScroll={(event) => {
            const el = event.currentTarget;
            followRef.current = el.scrollHeight - el.clientHeight - el.scrollTop < 48;
          }} role="log" tabIndex={0} aria-label="Conversation messages" className="flex-1 overflow-y-auto px-3 py-4 sm:px-4 lg:px-6">
            {currentMessages.length === 0 ? discoveryNotice || (activeModel && (
              <EmptyState icon="forum" title="Start a conversation" message={`Chat with ${activeProviderGroup?.providerName || activeModel.providerName} · ${activeModel.name}`} />
            )) : null}
            <ol className="mx-auto flex w-full max-w-3xl flex-col gap-5">{currentMessages.map((message) => { const isUser = message.role === "user"; const isAssistant = message.role === "assistant"; const isStreaming = isAssistant && message.id === streamingMessageId && message.status === "streaming"; const isError = message.status === "error"; const stopped = message.status === "cancelled" || (message.status === "streaming" && !isStreaming); const content = textValue(message.content); const assistantName = activeModel?.name || "Assistant"; return <li key={message.id} className={isUser ? "flex w-full justify-end gap-3" : "flex w-full justify-start gap-3"}>{!isUser ? <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-dd border border-dd-border-subtle bg-dd-surface" aria-hidden="true">{activeProviderGroup ? <ProviderLogo provider={activeProviderGroup.providerId} size={20} /> : <span className="material-symbols-outlined text-[18px] leading-none text-dd-muted">smart_toy</span>}</span> : null}<div className={isUser ? "flex min-w-0 max-w-[min(88%,42rem)] flex-col items-end" : "flex min-w-0 max-w-[min(88%,42rem)] flex-col items-start"}><div className={isUser ? "mb-1 flex flex-row-reverse items-center gap-2 px-1" : "mb-1 flex items-center gap-2 px-1"}><span className="text-xs font-semibold text-dd-text">{isUser ? "You" : assistantName}</span>{isStreaming ? <Badge tone="accent" size="sm" icon="progress_activity">Streaming</Badge> : null}{stopped && <Badge size="sm">Stopped</Badge>}{isError ? <Badge tone="danger" size="sm" icon="error">Error</Badge> : null}</div>{message.attachments?.length ? <div className={isUser ? "mb-2 grid grid-cols-2 justify-items-end gap-2 sm:grid-cols-3" : "mb-2 grid grid-cols-2 gap-2 sm:grid-cols-3"}>{message.attachments.filter(hasLocalImage).map((attachment) => <a key={attachment.id} href={attachment.dataUrl} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-dd-lg border border-dd-border-subtle bg-dd-surface outline-none transition-colors hover:border-dd-accent focus-visible:shadow-dd-focus"><Image unoptimized width={112} height={112} src={attachment.dataUrl} alt={attachment.name} className="h-28 w-full object-cover" /></a>)}</div> : null}<div className={isUser ? "w-full whitespace-pre-wrap break-words rounded-dd-lg rounded-tr-sm bg-dd-accent-soft px-4 py-3 text-[13px] leading-6 text-dd-text" : isError ? "w-full whitespace-pre-wrap break-words rounded-dd-lg rounded-tl-sm border border-dd-danger bg-dd-danger/10 px-4 py-3 text-[13px] leading-6 text-dd-text" : "w-full whitespace-pre-wrap break-words rounded-dd-lg rounded-tl-sm border border-dd-border-subtle bg-dd-surface px-4 py-3 text-[13px] leading-6 text-dd-text"}>{content}{isError && message.id === currentMessages.at(-1)?.id ? <div className="mt-2"><Button variant="secondary" size="sm" onClick={() => sendMessage(true)} disabled={isSending || missingPin || !activeModel}>Retry</Button></div> : null}{isStreaming && !content ? <span aria-label="Streaming response" className="ms-1 inline-block size-2 animate-pulse rounded-full bg-dd-accent" /> : null}</div></div></li>; })}</ol>
          </div>}
          <div className="shrink-0 border-t border-dd-border-subtle bg-dd-bg-alt/95 px-3 py-2 backdrop-blur sm:px-4 lg:px-6">
            {attachments.length > 0 ? <div className="mx-auto mb-2 flex w-full max-w-3xl overflow-x-auto gap-2">{attachments.filter(hasLocalImage).map((attachment) => <div key={attachment.id} className="flex shrink-0 items-center gap-2 rounded-full border border-dd-border-subtle bg-dd-surface py-1 ps-2 pe-1"><Image unoptimized width={28} height={28} src={attachment.dataUrl} alt={attachment.name} className="size-7 rounded-full object-cover" /><span className="max-w-40 truncate text-xs text-dd-text">{attachment.name}</span><IconButton icon="close" label={`Remove ${attachment.name}`} size="sm" onClick={() => removeAttachment(attachment.id)} /></div>)}</div> : null}
            <div className="mx-auto flex w-full max-w-3xl items-end gap-1 rounded-dd-lg border border-dd-border bg-dd-surface p-1 transition-colors focus-within:border-dd-accent focus-within:shadow-dd-focus">
              <IconButton icon="attach_file" label="Attach image" disabled={!modelOptions.length || loadingData} onClick={() => fileInputRef.current?.click()} />
              <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" onChange={handleAttachFiles} />
              <Textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={handleKeyDown}
                placeholder={mode === "compare" ? "Prompt for all models" : activeModel ? `Message ${activeModel.name}` : "Select a model to chat"}
                rows={1} aria-label="Message input" className="max-h-[25dvh] min-h-11! min-w-0 flex-1 resize-none! border-0 bg-transparent px-2 py-2 text-[13px] leading-6 shadow-none [field-sizing:content] focus:shadow-none" />
              {isSending ? <Button variant="secondary" size="sm" icon="stop" onClick={handleStop}>Stop</Button> : mode === "chat" && (
                <Button variant="primary" size="sm" icon="arrow_upward" onClick={() => sendMessage()} disabled={!canSend} aria-label="Send message">Send</Button>
              )}
            </div>
            <p className="mt-1 hidden text-center text-[11px] text-dd-subtle sm:block">{mode === "chat" ? "Enter to send · Shift+Enter for a new line" : "Run one model or use Run all to compare the same prompt and images."}</p>
          </div>
        </div>
      </section>
    </main>
  );
}
