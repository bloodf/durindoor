"use client";

import { useEffect, useState } from "react";
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { restrictToVerticalAxis, restrictToParentElement } from "@dnd-kit/modifiers";
import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";
import { V5NativeSelect } from "@/shared/ui/v5/NativeSelect.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import { Card, CardHeader } from "@/shared/ui/components/Card.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import { CardSkeleton } from "@/shared/components";
import { translate } from "@/i18n/runtime";
import api from "@/shared/utils/api.js";

const ROUTE_NOTES = {
  embedding: "Only the first available model runs. Embeddings never switch models, because vectors from different models are not comparable.",
  video: "Each video endpoint runs only the route models it supports. /v1/videos creates a billable job, so it uses only the first of them and never retries.",
  stt: "Translations run only the route models whose provider has a translations endpoint."
};

const AUTO_PREVIEW = 5;

const ROUTES_ENDPOINT = "/api/media-providers/routes";

/**
 * A bare GET (no Content-Type). An unreadable body, including 204/205, reads as `{}` on any status;
 * a literal JSON `null` stays `null`, so reading a property from it still fails.
 */
const LOAD_OPTIONS = { cache: "no-store", defaultHeaders: false, parseEmptyJson: true, jsonParseFallback: {} };

/**
 * Matches the original `res.json().catch(() => ({}))`: an unreadable body, including 204/205, reads
 * as `{}` on any status, so a success hands `onSaved` an undefined route and a failure keeps the fixed
 * label. A literal JSON `null` stays `null`, so reading a property from it still fails.
 */
const SAVE_OPTIONS = { parseEmptyJson: true, jsonParseFallback: {} };

/** HTTP failures carry `body`; network, abort and parse errors do not and pass through unchanged. */
const loadRouteSnapshot = () => api.get(ROUTES_ENDPOINT, LOAD_OPTIONS).catch((e) => {
  if (e.body === undefined) throw e;
  // Unguarded on purpose: a JSON `null` error body is a failure of its own, not a missing message.
  throw new Error(e.body.error || `Load failed (${e.status})`);
});

const saveRoute = (kind, models) => api.put(ROUTES_ENDPOINT, { kind, models }, SAVE_OPTIONS).catch((e) => {
  if (e.body === undefined) throw e;
  // Unguarded on purpose: a JSON `null` error body is a failure of its own, not a missing message.
  throw new Error(e.body.error || `Save failed (${e.status})`);
});

const providersPageFor = (kind) => (kind === "webSearch" || kind === "webFetch"
  ? "/dashboard/media-providers/web"
  : `/dashboard/media-providers/${kind}`);

function RouteRow({ uid, index, model, name, unavailable, onRemove }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useSortable({ id: uid });
  const style = { transform: CSS.Transform.toString(transform), opacity: isDragging ? 0.4 : 1, zIndex: isDragging ? 999 : undefined };
  return (
    <li ref={setNodeRef} style={style} className="flex min-w-0 items-center gap-2 rounded-dd bg-dd-surface-2 px-2 py-1">
      <button
        {...attributes}
        {...listeners}
        type="button"
        aria-label={`${translate("Drag to reorder")} ${model}`}
        className="flex min-h-11 min-w-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-dd text-dd-muted outline-none hover:text-dd-accent focus-visible:shadow-dd-focus active:cursor-grabbing"
      >
        <span aria-hidden="true" className="material-symbols-outlined text-[18px]">drag_indicator</span>
      </button>
      <span className="w-4 shrink-0 text-center text-[11px] text-dd-muted dd-tnum">{index + 1}</span>
      <div className="flex min-w-0 flex-1 flex-col">
        <code className="truncate text-[13px] text-dd-text">{model}</code>
        {name && name !== model ? <span className="truncate text-[12px] text-dd-muted">{name}</span> : null}
      </div>
      {unavailable ? <span className="shrink-0 rounded-dd bg-dd-surface-3 px-2 py-0.5 text-[11px] text-dd-muted">{translate("unavailable, skipped")}</span> : null}
      <IconButton icon="close" label={`${translate("Remove")} ${model}`} onClick={onRemove} />
    </li>
  );
}

/** Endpoint compatibility comes from the server snapshot, not the unsaved draft or a live provider check. */
function RouteCard({ route, onSaved }) {
  const v5 = useUiV5();
  const [draft, setDraft] = useState(route.saved);
  const [adding, setAdding] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const addSelectName = `media-route-${route.id}-add`;
  const addSelectLabel = translate("Add a fallback model…");

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const byId = new Map(route.candidates.map((c) => [c.id, c]));
  const custom = draft.length > 0;
  const dirty = JSON.stringify(draft) !== JSON.stringify(route.saved);
  const addOptions = route.candidates.filter((c) => !draft.includes(c.id)).map((c) => ({ value: c.id, label: c.name && c.name !== c.id ? `${c.id} (${c.name})` : c.id }));

  const save = async (models) => {
    setSaving(true);
    setError("");
    try {
      const data = await saveRoute(route.id, models);
      onSaved(data.route);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return;
    const from = draft.findIndex((_, i) => `row-${i}` === active.id);
    const to = draft.findIndex((_, i) => `row-${i}` === over.id);
    if (from !== -1 && to !== -1) setDraft((prev) => arrayMove(prev, from, to));
  };

  return (
    <Card padding={false}>
      <CardHeader
        title={translate(route.label)}
        subtitle={<code className="text-[12px]">POST {route.endpoint}</code>}
        actions={<span className="text-[12px] text-dd-muted">{custom ? translate("Custom order") : translate("Automatic")}</span>}
      />
      <div className="flex flex-col gap-3 p-5">
        {route.candidates.length === 0 && !custom ? (
          <EmptyState
            icon="block"
            title={translate("No connected provider supports this")}
            message={translate("Requests without a model return an error until you connect a provider with a model for this endpoint.")}
            action={{ href: providersPageFor(route.id), label: translate("Media Providers"), icon: "add" }}
          />
        ) : null}

        {!custom && route.candidates.length > 0 ? (
          <>
            <p className="text-[13px] text-dd-muted">
              {translate("Requests without a model try every available model in this order. Customize to pick the default and its fallbacks.")}
            </p>
            <ol className="flex flex-col gap-1">
              {route.effective.slice(0, AUTO_PREVIEW).map((id, i) => (
                <li key={id} className="flex min-w-0 items-center gap-2 px-2 text-[13px]">
                  <span className="w-4 shrink-0 text-center text-[11px] text-dd-muted dd-tnum">{i + 1}</span>
                  <code className="truncate text-dd-text">{id}</code>
                </li>
              ))}
            </ol>
            {route.effective.length > AUTO_PREVIEW ? (
              <p className="px-2 text-[12px] text-dd-muted">+{route.effective.length - AUTO_PREVIEW} {translate("more")}</p>
            ) : null}
            <div>
              {/* Start from the current first model; fallbacks are added on purpose. */}
              <Button icon="tune" onClick={() => setDraft(route.effective.slice(0, 1))}>{translate("Customize")}</Button>
            </div>
          </>
        ) : null}

        {custom ? (
          <>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} modifiers={[restrictToVerticalAxis, restrictToParentElement]}>
              <SortableContext items={draft.map((_, i) => `row-${i}`)} strategy={verticalListSortingStrategy}>
                <ol className="flex flex-col gap-1">
                  {draft.map((id, i) => (
                    <RouteRow
                      key={`row-${i}`}
                      uid={`row-${i}`}
                      index={i}
                      model={id}
                      name={byId.get(id)?.name}
                      unavailable={!byId.has(id)}
                      onRemove={() => setDraft(draft.filter((_, j) => j !== i))}
                    />
                  ))}
                </ol>
              </SortableContext>
            </DndContext>
            {addOptions.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1">
                  {v5 ? (
                    <V5NativeSelect name={addSelectName} aria-label={addSelectLabel} value={adding} onChange={(event) => setAdding(event.target.value)}>
                      <option value="">{addSelectLabel}</option>
                      {addOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </V5NativeSelect>
                  ) : (
                    <Select options={addOptions} value={adding} onChange={setAdding} placeholder={addSelectLabel} />
                  )}
                </div>
                <Button icon="add" disabled={!adding} onClick={() => { setDraft([...draft, adding]); setAdding(""); }}>{translate("Add")}</Button>
              </div>
            ) : null}
          </>
        ) : null}

        {ROUTE_NOTES[route.id] ? <p className="text-[12px] text-dd-muted">{translate(ROUTE_NOTES[route.id])}</p> : null}
        {route.endpoints?.length ? (
          <>
            <p className="text-[12px] text-dd-muted">
              {translate("Endpoint compatibility reflects the last loaded or saved route.")}
              {dirty ? ` ${translate("Save changes to update endpoint compatibility.")}` : ""}
            </p>
            <ul className="flex flex-col gap-1 text-[12px]">
              {route.endpoints.map((e) => (
                <li key={e.path} className="flex min-w-0 flex-wrap gap-1">
                  <code className="text-dd-text">{e.path}</code>
                  <span className="text-dd-muted">→</span>
                  {e.effective.length
                    ? <code className="truncate text-dd-muted">{e.effective.slice(0, 3).join(", ")}{e.effective.length > 3 ? ` +${e.effective.length - 3}` : ""}</code>
                    : <span className="text-dd-danger">{translate("no model in this route can run here")}</span>}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {error ? <p role="alert" className="text-[13px] text-dd-danger">{error}</p> : null}

        {custom || route.saved.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon="save" loading={saving} disabled={!dirty || draft.length === 0} onClick={() => save(draft)}>{translate("Save")}</Button>
            {dirty ? <Button variant="ghost" onClick={() => setDraft(route.saved)}>{translate("Discard")}</Button> : null}
            {route.saved.length > 0 ? <Button variant="ghost" icon="restart_alt" loading={saving} onClick={() => save([])}>{translate("Use automatic order")}</Button> : null}
          </div>
        ) : null}
      </div>
    </Card>
  );
}

export default function MediaRoutesPage() {
  const v5 = useUiV5();
  const [routes, setRoutes] = useState(null);
  const [error, setError] = useState("");

  const loadRoutes = () => {
    setError("");
    setRoutes(null);
    return loadRouteSnapshot()
      .then((data) => { setRoutes(data.routes || []); })
      .catch((e) => { setError(e.message); });
  };

  useEffect(() => {
    let cancelled = false;
    loadRouteSnapshot()
      .then((data) => { if (!cancelled) setRoutes(data.routes || []); })
      .catch((e) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, []);

  const replaceRoute = (next) => setRoutes((prev) => prev.map((r) => (r.id === next.id ? next : r)));

  return (
    <div className={`mx-auto flex w-full max-w-7xl flex-col gap-6${v5 ? " min-w-0 text-dd-text" : ""}`}>
      <PageHeader
        icon="alt_route"
        title={translate("Media Routes")}
        subtitle={translate("Pick the default model and fallbacks each media endpoint uses when a request has no model.")}
      />
      <p className="text-[13px] text-dd-muted">{translate("Catalog entries and local transport support do not verify live provider availability.")}</p>
      {error ? (
        v5 ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-4 py-3 text-[13px] text-dd-danger">
            <p>{error}</p>
            <Button icon="refresh" onClick={loadRoutes}>{translate("Retry")}</Button>
          </div>
        ) : (
          <p role="alert" className="text-[13px] text-dd-danger">{error}</p>
        )
      ) : null}
      {!routes && !error ? <CardSkeleton /> : null}
      {routes ? (
        <div className={`grid grid-cols-1 gap-4 xl:grid-cols-2${v5 ? " min-w-0" : ""}`}>
          {/* Keyed on the saved order so a save remounts the card with a fresh draft. */}
          {routes.map((route) => <RouteCard key={`${route.id}:${route.saved.join(",")}`} route={route} onSaved={replaceRoute} />)}
        </div>
      ) : null}
    </div>
  );
}
