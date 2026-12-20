"use client";

import { useMemo, useState } from "react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Button from "@/shared/ui/components/Button.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import { useLocalPreference } from "@/shared/hooks/useLocalPreference.js";
import { USAGE_LAYOUT_KEY, USAGE_WIDGETS, moveUsageWidget, normalizeUsageLayout, parseUsageLayout, updateUsageWidget } from "./layout.js";

const WIDTHS = [
  { value: 12, label: "Full width" },
  { value: 8, label: "Two thirds" },
  { value: 6, label: "Half width" },
  { value: 4, label: "One third" },
];

// Measure the available workspace, including when the sidebar is expanded.
const SPAN_CLASSES = {
  4: "@min-[52rem]/usage:col-span-4",
  6: "@min-[52rem]/usage:col-span-6",
  8: "@min-[52rem]/usage:col-span-8",
};

function UsageWidget({ widget, editing, index, visible, onMove, onEdit, onHide, children }) {
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: widget.id, disabled: !editing });
  const renamed = widget.title !== USAGE_WIDGETS.find((item) => item.id === widget.id)?.title;
  // Totals, tabs and cards label themselves. A user-defined title always wins.
  const showTitle = renamed || widget.id === "breakdown";
  return (
    <section
      ref={setNodeRef}
      className={`v5-usage-widget col-span-12 min-w-0 ${SPAN_CLASSES[widget.span] ?? ""} ${editing ? "rounded-dd-lg border border-dd-border bg-dd-surface p-3" : "has-[>.v5-usage-widget-content:empty]:hidden"} ${isDragging ? "relative z-10 shadow-dd-elevated" : ""}`}
      aria-label={widget.title}
      data-widget-id={widget.id}
      data-span={widget.span}
      data-editing={editing}
      data-dragging={isDragging || undefined}
      hidden={!editing && children == null}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      {editing ? (
        <div className="v5-usage-widget-heading flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 basis-48 items-center gap-2">
            <button type="button" {...attributes} {...listeners}
              className="grid size-dd-control-sm shrink-0 cursor-grab touch-none place-items-center rounded-dd text-dd-subtle hover:bg-dd-surface-2 hover:text-dd-text"
              aria-label={`Drag ${widget.title}`}>
              <span aria-hidden="true" className="material-symbols-outlined">drag_indicator</span>
            </button>
            <div className="min-w-0">
              <h2 className="break-words text-sm font-semibold text-dd-text">{widget.title}</h2>
              <p className="text-xs text-dd-muted">{WIDTHS.find(({ value }) => value === widget.span)?.label}</p>
            </div>
          </div>
          <div className="v5-usage-widget-controls ml-auto flex flex-wrap gap-1">
            <IconButton size="sm" icon="arrow_back" label={`Move ${widget.title} earlier`} disabled={index === 0} onClick={() => onMove(widget.id, visible[index - 1].id)} />
            <IconButton size="sm" icon="arrow_forward" label={`Move ${widget.title} later`} disabled={index === visible.length - 1} onClick={() => onMove(widget.id, visible[index + 1].id)} />
            <IconButton size="sm" icon="edit" label={`Edit ${widget.title}`} onClick={() => onEdit(widget)} />
            <IconButton size="sm" icon="visibility_off" label={`Hide ${widget.title}`} onClick={() => onHide(widget.id)} />
          </div>
        </div>
      ) : showTitle ? (
        <div className="v5-usage-widget-heading mb-2">
          <h2 className="break-words text-sm font-semibold text-dd-text">{widget.title}</h2>
        </div>
      ) : <h2 className="sr-only">{widget.title}</h2>}
      <div className="v5-usage-widget-content min-w-0" hidden={editing}>{children}</div>
    </section>
  );
}

/** Draft preferences alter presentation only. Cancel restores saved order, names, widths and visibility. */
export default function UsageWidgetLayout({ sections, initialLayout, persistLayout = true, navigation, filters, status }) {
  const [raw, savePreference] = useLocalPreference(
    persistLayout ? USAGE_LAYOUT_KEY : null,
    initialLayout ? () => JSON.stringify(normalizeUsageLayout(initialLayout)) : null,
  );
  const saved = useMemo(() => parseUsageLayout(raw), [raw]);
  const [draft, setDraft] = useState(saved);
  const [editing, setEditing] = useState(false);
  const [library, setLibrary] = useState(false);
  const [config, setConfig] = useState(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState("");
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const layout = editing ? draft : saved;
  const visible = layout.filter((widget) => widget.visible);
  const update = (id, patch) => setDraft((current) => updateUsageWidget(current, id, patch));
  const move = (id, targetId) => setDraft((current) => moveUsageWidget(current, id, targetId));
  const save = () => {
    const next = normalizeUsageLayout(draft);
    setDraft(next);
    setEditing(false);
    setLibrary(false);
    setConfig(null);
    const persisted = savePreference(JSON.stringify(next));
    setNotice(persistLayout && !persisted
      ? "Layout saved for this view. Browser storage is unavailable."
      : "Dashboard layout saved.");
  };
  const cancel = () => { setDraft(saved); setEditing(false); setLibrary(false); setConfig(null); setConfirmReset(false); setNotice("Layout changes discarded."); };
  const customize = () => { setDraft(saved); setEditing(true); setNotice(""); };

  return <div className="v5-usage-layout @container/usage flex min-w-0 flex-col gap-4" data-editing={editing}>
    <div className="v5-usage-toolbar flex min-w-0 flex-wrap items-center gap-2">
      {editing ? (
        <>
          <div className="mr-auto flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="secondary" onClick={() => setLibrary(true)} icon="add">Add widgets</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmReset(true)}>Reset layout</Button>
          </div>
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="secondary" aria-label="Cancel layout changes" onClick={cancel}>Cancel</Button>
            <Button size="sm" variant="primary" icon="check" onClick={save}>Save layout</Button>
          </div>
        </>
      ) : (
        <>
          {navigation}
          {filters ? <div className="order-last flex min-w-0 basis-full items-center justify-between gap-1 @min-[40rem]/usage:order-none @min-[40rem]/usage:ml-auto @min-[40rem]/usage:basis-auto">{filters}</div> : null}
          {navigation ? (
            <IconButton size="sm" variant="secondary" icon="dashboard_customize" label="Customize dashboard" className="ml-auto @min-[40rem]/usage:ml-0" onClick={customize} />
          ) : <Button size="sm" variant="secondary" icon="dashboard_customize" onClick={customize}>Customize dashboard</Button>}
        </>
      )}
    </div>
    {notice ? <p role="status" className="v5-usage-layout-notice text-[13px] text-dd-success">{notice}</p> : null}
    {status}
    {visible.length ? <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => { if (over) move(active.id, over.id); }}>
      <SortableContext items={visible.map((widget) => widget.id)} strategy={rectSortingStrategy}>
        <div className="v5-usage-grid grid grid-cols-12 items-start gap-4">{visible.map((widget, index) => <UsageWidget key={widget.id} {...{ widget, index, visible, editing, onMove: move, onEdit: setConfig }} onHide={(id) => update(id, { visible: false })}>{sections[widget.id]}</UsageWidget>)}</div>
      </SortableContext>
    </DndContext> : <div className="v5-usage-empty rounded-dd-lg bg-dd-surface-2 p-8 text-center"><p>No usage widgets are visible.</p><Button onClick={() => { if (!editing) customize(); setLibrary(true); }}>Choose widgets</Button></div>}
    <Modal open={library} onClose={() => setLibrary(false)} title="Usage widget library" footer={<Button onClick={() => setLibrary(false)}>Done</Button>}>
      <div className="v5-usage-widget-library grid gap-3">{draft.map((widget) => <Toggle key={widget.id} label={widget.title} checked={widget.visible} onChange={(value) => update(widget.id, { visible: value })} />)}</div>
    </Modal>
    <Modal open={confirmReset} onClose={() => setConfirmReset(false)} title="Reset widget layout?" footer={<><Button variant="secondary" onClick={() => setConfirmReset(false)}>Keep layout</Button><Button variant="danger" onClick={() => { setDraft(normalizeUsageLayout(null)); setConfirmReset(false); }}>Reset to default layout</Button></>}>
      <p className="text-[13px] text-dd-muted">Restore the default widget order, names, widths and visibility. Usage data is not affected, and nothing is saved until you choose Save layout.</p>
    </Modal>
    <Modal open={Boolean(config)} onClose={() => setConfig(null)} title="Edit usage widget" footer={<><Button variant="secondary" onClick={() => setConfig(null)}>Cancel</Button><Button disabled={!config?.title.trim()} onClick={() => { update(config.id, config); setConfig(null); }}>Apply changes</Button></>}>
      {config ? <div className="v5-usage-widget-editor grid gap-3"><Input label="Widget name" value={config.title} maxLength={80} onChange={(event) => setConfig({ ...config, title: event.target.value })} /><Select aria-label="Widget width" value={config.span} options={WIDTHS} onChange={(span) => setConfig({ ...config, span })} /></div> : null}
    </Modal>
  </div>;
}
