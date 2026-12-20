"use client";

import { useEffect, useRef, useState } from "react";
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { restrictToVerticalAxis, restrictToParentElement } from "@dnd-kit/modifiers";
import { ModelSelectModal } from "@/shared/components";
import { customPromptSaveFields } from "@/shared/components/ComboPromptFields";
import ComboOptions, { invalidComboLimits } from "@/shared/components/ComboOptions";
import Button from "@/shared/ui/components/Button.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Field from "@/shared/ui/components/Field.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import Checkbox from "@/shared/ui/components/Checkbox.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import { sortComboModels } from "@/lib/combos/comboSort.js";
import { readModelAliases } from "@/shared/utils/modelAliases";

// Validate combo name: only a-z, A-Z, 0-9, -, _
const VALID_NAME_REGEX = /^[a-zA-Z0-9_.\-]+$/;

function ModelItem({ id, index, model, weight = 1, requirePositiveWeight = false, isFirst, isLast, onEdit, onWeightChange, onMoveUp, onMoveDown, onRemove }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    // no transition — prevents the CSS settle animation fighting React's re-render on drop
    opacity: isDragging ? 0.4 : 1,
    zIndex: isDragging ? 999 : undefined,
  };
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(model);
  const startEditing = () => {
    setDraft(model);
    setEditing(true);
  };
  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== model) onEdit(trimmed);
    else setDraft(model);
    setEditing(false);
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") { e.preventDefault(); commit(); }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setDraft(model); setEditing(false); }
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group grid min-w-0 grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-1 rounded-dd bg-dd-surface-2 py-1 transition-colors sm:grid-cols-[auto_auto_minmax(0,1fr)_auto_auto_auto] ${isDragging ? "shadow-dd-elevated ring-1 ring-dd-accent/30" : ""}`}
    >
      {/* Drag handle */}
      <button
        {...attributes}
        {...listeners}
        type="button"
        aria-label={`Drag to reorder ${model || `model ${index + 1}`}`}
        className="flex size-dd-control-sm cursor-grab touch-none items-center justify-center rounded-dd text-dd-muted outline-none transition-colors hover:text-dd-accent focus-visible:shadow-dd-focus active:cursor-grabbing"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="9" cy="4" r="2"/><circle cx="15" cy="4" r="2"/>
          <circle cx="9" cy="12" r="2"/><circle cx="15" cy="12" r="2"/>
          <circle cx="9" cy="20" r="2"/><circle cx="15" cy="20" r="2"/>
        </svg>
      </button>
      {/* Index badge */}
      <span className="w-3 shrink-0 text-center text-[10px] font-medium text-dd-muted dd-tnum">{index + 1}</span>

      {/* Inline editable model value */}
      {editing ? (
        <input
          aria-label={`Model ${index + 1}`}
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={handleKeyDown}
          className="min-h-11 dd-control-sm min-w-0 rounded-dd border border-dd-accent/40 bg-dd-surface px-1.5 py-0.5 font-mono text-xs text-dd-text outline-none focus:shadow-dd-focus"
        />
      ) : (
        <button
          type="button"
          className="min-h-11 dd-control-sm min-w-0 cursor-text rounded-dd px-1.5 py-0.5 text-start font-mono text-xs text-dd-text outline-none transition-colors [overflow-wrap:anywhere] hover:bg-dd-surface-3 focus-visible:shadow-dd-focus"
          onClick={startEditing}
          title="Click to edit"
        >
          {model}
        </button>
      )}

      <div className="col-span-2 col-start-1 row-start-2 flex items-center gap-1.5 ps-1 sm:col-auto sm:row-auto sm:ps-0">
        <span className="text-xs text-dd-muted sm:hidden">Weight</span>
        <div className="w-16 shrink-0">
        <Field error={weight === "" || !Number.isFinite(Number(weight)) || Number(weight) < 0 || (requirePositiveWeight && Number(weight) === 0) ? "Use a positive weight" : undefined}>
          <Input
            aria-label="Weight"
            size="sm"
            type="number"
            min="0"
            step="0.01"
            value={weight}
            onChange={(event) => onWeightChange(event.target.value)}
            className="px-1.5 text-center dd-tnum"
            title="Selection weight; zero is fallback-only for round robin"
          />
        </Field>
        </div>
      </div>

      {/* Priority arrows */}
      <div className="col-span-2 col-start-3 row-start-2 flex items-center justify-end gap-0.5 sm:col-auto sm:row-auto">
        <IconButton
          icon="arrow_upward"
          label="Move up"
          size="sm"
          onClick={onMoveUp}
          disabled={isFirst}
        />
        <IconButton
          icon="arrow_downward"
          label="Move down"
          size="sm"
          onClick={onMoveDown}
          disabled={isLast}
        />
      </div>

      {/* Remove */}
      <IconButton
        icon="close"
        label="Remove"
        size="sm"
        onClick={onRemove}
        className="text-dd-muted hover:bg-dd-danger/10 hover:text-dd-danger"
      />
    </div>
  );
}

export default function ComboFormModal({ isOpen, combo, onClose, onSave, activeProviders, kindFilter = null }) {
  // Initialize state with combo values - key prop on parent handles reset on remount
  const [name, setName] = useState(combo?.name || "");
  const [noLog, setNoLog] = useState(combo?.noLog === true);
  const [models, setModels] = useState(combo?.models || []);
  const [weights, setWeights] = useState(() => Object.fromEntries((combo?.members || []).map((member) => [member.id, member.weight])));
  const [modelError, setModelError] = useState("");
  const [capabilities, setCapabilities] = useState(combo?.capabilities || {});
  // Legacy API records omit the nullable prompt; normalize at the form boundary.
  const storedCustomPrompt = combo?.customPrompt ?? null;
  const [customPrompt, setCustomPrompt] = useState(storedCustomPrompt ?? "");
  const [showModelSelect, setShowModelSelect] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const [nameError, setNameError] = useState("");
  const [modelAliases, setModelAliases] = useState({});
  // OmniRoute #11812 (port(omniroute)): one-shot member reorder, not a
  // persisted live mode — picking a method sorts `models` immediately and
  // saves through the existing field.
  const [sortMethod, setSortMethod] = useState("manual");
  const handleSortMethodChange = (method) => {
    setSortMethod(method);
    setModels((current) => sortComboModels(current, method));
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // Keep drafts attached to their models when order changes. Older records
  // may have duplicates, so include their occurrence in the sortable id.
  const occurrences = new Map();
  const modelItems = models.map((model) => {
    const occurrence = occurrences.get(model) || 0;
    occurrences.set(model, occurrence + 1);
    return { uid: `${occurrence}:${model}`, model };
  });

  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const oldIndex = modelItems.findIndex((m) => m.uid === active.id);
      const newIndex = modelItems.findIndex((m) => m.uid === over.id);
      if (oldIndex !== -1 && newIndex !== -1) {
        setSortMethod("manual");
        setModels((prev) => arrayMove(prev, oldIndex, newIndex));
      }
    }
  };

  // Each mounted form is one open session; late metadata cannot update another session.
  useEffect(() => {
    let active = true;
    const fetchModalData = async () => {
      try {
        const aliases = await readModelAliases({ skipErrorBody: true });
        if (active) setModelAliases(aliases);
      } catch (error) {
        if (!error.status) console.error("Error fetching modal data:", error);
      }
    };
    fetchModalData();
    return () => { active = false; };
  }, []);

  const validateName = (value) => {
    if (!value.trim()) {
      setNameError("Name is required");
      return false;
    }
    if (!VALID_NAME_REGEX.test(value)) {
      setNameError("Only letters, numbers, -, _ and . allowed");
      return false;
    }
    setNameError("");
    return true;
  };

  const handleNameChange = (e) => {
    const value = e.target.value;
    setName(value);
    if (value) validateName(value);
    else setNameError("");
  };

  const handleAddModel = (model) => {
    setModelError("");
    setModels((current) => current.includes(model.value) ? current : sortComboModels([...current, model.value], sortMethod));
  };

  const handleDeselectModel = (model) => {
    setModels((current) => current.filter((m) => m !== model.value));
    setModelError("");
  };

  const handleRemoveModel = (index) => {
    setModels((current) => current.filter((_, i) => i !== index));
    setModelError("");
  };

  const handleMoveUp = (index) => {
    if (index === 0) return;
    setSortMethod("manual");
    const newModels = [...models];
    [newModels[index - 1], newModels[index]] = [newModels[index], newModels[index - 1]];
    setModels(newModels);
  };

  const handleMoveDown = (index) => {
    if (index === models.length - 1) return;
    setSortMethod("manual");
    const newModels = [...models];
    [newModels[index], newModels[index + 1]] = [newModels[index + 1], newModels[index]];
    setModels(newModels);
  };
  const handleWeightChange = (model, value) => {
    const weight = Number(value);
    setWeights((current) => ({ ...current, [model]: value !== "" && Number.isFinite(weight) && weight >= 0 ? weight : value }));
  };
  const handleEditModel = (index, newModel) => {
    if (models.some((model, modelIndex) => modelIndex !== index && model === newModel)) {
      setModelError("A combo cannot contain the same model twice");
      return;
    }
    const oldModel = models[index];
    setSortMethod("manual");
    setModelError("");
    setModels((current) => current.map((model, modelIndex) => modelIndex === index ? newModel : model));
    setWeights((current) => {
      const next = { ...current, [newModel]: current[oldModel] ?? 1 };
      delete next[oldModel];
      return next;
    });
  };
  const handleSave = async () => {
    if (submitting.current || !validateName(name) || invalidComboLimits(capabilities)) return;
    const members = models.map((id) => ({ id, weight: Number(weights[id] ?? 1) }));
    if (invalidWeights) return;
    submitting.current = true;
    setSaveError("");
    setSaving(true);
    try {
      // Omit the default unless an existing disabled log must be re-enabled.
      const data = { name: name.trim(), models, members, capabilities, ...customPromptSaveFields(customPrompt, storedCustomPrompt) };
      if (noLog || combo?.noLog === true) data.noLog = noLog;
      const result = await onSave(data);
      if (!result?.ok) setSaveError(result?.error || "Failed to save combo");
    } catch {
      setSaveError("Failed to save combo. Try again.");
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  const isEdit = !!combo;
  // Keep invalid weight drafts editable, explain the blocked save, and retain
  // the same input node/focus as feedback appears (matching the V5 review form).
  const invalidWeights = models.some((id) => weights[id] === "" || !Number.isFinite(Number(weights[id] ?? 1)) || Number(weights[id] ?? 1) < 0) || (models.length > 0 && !models.some((id) => Number(weights[id] ?? 1) > 0));

  // Layout contract (mirrors KeysPageClient and shared/components/ComboFormModal):
  // Cancel/Save live in the Modal `footer` slot so the primitive owns padding,
  // the divider and hit targets. Keep validation and saving feedback visible.
  // Covered by tests/unit/combos-modal-spacing.test.js.
  return (
    <>
      <Modal
        open={isOpen}
        onClose={onClose}
        title={isEdit ? "Edit Combo" : "Create Combo"}
        size="lg"
        pending={saving}
        footer={
          <>
            {models.length > 0 && !models.some((id) => Number(weights[id] ?? 1) > 0) && <p role="alert" className="me-auto text-xs text-dd-danger">At least one member must have a positive weight.</p>}
            {saveError && <p role="alert" className="me-auto text-xs text-dd-danger">{saveError}</p>}
            {invalidComboLimits(capabilities) && <p role="alert" className="me-auto text-xs text-dd-danger">Check capability limits.</p>}
            <Button onClick={onClose} variant="ghost" disabled={saving}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleSave}
              loading={saving}
              disabled={!name.trim() || !!nameError || invalidWeights || invalidComboLimits(capabilities)}
            >
              {isEdit ? "Save" : "Create"}
            </Button>
          </>
        }
      >
        <fieldset disabled={saving} className="flex min-w-0 flex-col gap-3">
          <Input
            label="Combo Name"
            autoFocus
            value={name}
            onChange={handleNameChange}
            placeholder="my-combo"
            error={nameError}
            title="Only letters, numbers, -, _ and . allowed"
          />

          <section aria-labelledby="combo-models-heading">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <h2 id="combo-models-heading" className="text-[13px] font-medium text-dd-text">Models <span className="text-xs text-dd-muted dd-tnum">({models.length})</span></h2>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {models.length > 1 && <Select
                  aria-label="Sort models"
                  value={sortMethod}
                  onChange={handleSortMethodChange}
                  options={[
                  { value: "manual", label: "Manual order" },
                  { value: "provider", label: "By provider" },
                  { value: "name", label: "By name" }]
                  }
                  size="sm"
                  fullWidth={false}
                />}
                <Button variant="secondary" size="sm" icon="add" onClick={() => setShowModelSelect(true)}>Add Model</Button>
              </div>
            </div>

            {models.length === 0 ? (
              <p className="text-xs text-dd-muted">No models added yet</p>
            ) : (
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd} modifiers={[restrictToVerticalAxis, restrictToParentElement]}>
                <SortableContext items={modelItems.map((m) => m.uid)} strategy={verticalListSortingStrategy}>
                  <div tabIndex={0} aria-label="Combo models" className="flex max-h-[38vh] min-w-0 flex-col gap-1 overflow-y-auto" role="region">
                    <div className="hidden items-center justify-between px-1 text-[11px] text-dd-muted sm:flex">
                      <span>Order and model</span><span className="pe-[116px]">Weight</span>
                    </div>
                    {modelItems.map(({ uid, model }, index) => (
                      <ModelItem
                        key={uid}
                        id={uid}
                        index={index}
                        model={model}
                        weight={weights[model] ?? 1}
                        requirePositiveWeight={!models.some((id) => Number(weights[id] ?? 1) > 0)}
                        isFirst={index === 0}
                        isLast={index === modelItems.length - 1}
                        onEdit={(newVal) => handleEditModel(index, newVal)}
                        onWeightChange={(value) => handleWeightChange(model, value)}
                        onMoveUp={() => handleMoveUp(index)}
                        onMoveDown={() => handleMoveDown(index)}
                        onRemove={() => handleRemoveModel(index)}
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            )}
            {modelError && <p role="alert" className="mt-1 text-xs text-dd-danger">{modelError}</p>}

          </section>
          <div className="flex flex-wrap items-center gap-x-3">
            <Checkbox checked={!noLog} onChange={(checked) => setNoLog(!checked)} label="Logging" />
            <p className="min-w-0 flex-1 basis-56 text-xs text-dd-muted">
              {noLog ? "Only usage metadata is kept." : "Save request and response content in request details."}
            </p>
          </div>
          <ComboOptions prompt={customPrompt} setPrompt={setCustomPrompt} capabilities={capabilities} setCapabilities={setCapabilities} disabled={saving} />
        </fieldset>
      </Modal>

      {/* Model Select Modal */}
      <ModelSelectModal
        isOpen={showModelSelect}
        onClose={() => setShowModelSelect(false)}
        onSelect={handleAddModel}
        onDeselect={handleDeselectModel}
        activeProviders={activeProviders}
        modelAliases={modelAliases}
        title="Add Model to Combo"
        kindFilter={kindFilter}
        addedModelValues={models}
        closeOnSelect={false}
        comboContext={{ id: combo?.id, names: [combo?.name, name.trim()] }}
      />
    </>
  );
}
