"use client";

import { useState } from "react";
import PropTypes from "prop-types";
import Button from "@/shared/ui/components/Button.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import CompatibleNodeFields from "../components/CompatibleNodeFields";

/** Only a new editing session resets the draft. A background node refresh must not overwrite edits. */
export default function EditCompatibleNodeModal({ isOpen, node, onSave, onClose, isAnthropic }) {
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const identity = isOpen && node ? `${node.id}:${Boolean(isAnthropic)}` : null;
  const [session, setSession] = useState(identity);
  if (identity !== session) {
    setSession(identity);
    setDraft(null);
    setSaveError("");
  }

  if (!node) return null;
  const formData = draft || {
    name: node.name || "",
    prefix: node.prefix || "",
    ...(!isAnthropic ? { apiType: node.apiType || "chat" } : null),
    baseUrl: node.baseUrl || (isAnthropic ? "https://api.anthropic.com/v1" : "https://api.openai.com/v1"),
    iconUrl: node.iconUrl || "",
  };
  const valid = formData.name.trim() && formData.prefix.trim() && formData.baseUrl.trim();
  const handleSubmit = async () => {
    if (!valid || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      await onSave(formData);
    } catch (err) {
      setSaveError(err?.message || "Failed to update provider node");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={isOpen} title={`Edit ${isAnthropic ? "Anthropic" : "OpenAI"} Compatible`} onClose={onClose} pending={saving}>
      <div className="flex flex-col gap-3">
        <CompatibleNodeFields key={node.id} type={isAnthropic ? "anthropic-compatible" : "openai-compatible"}
          formData={formData} pending={saving}
          onChange={(key, value) => { setDraft({ ...formData, [key]: value }); setSaveError(""); }} />
        {saveError ? (
          <div className="flex items-center gap-1.5 text-sm text-dd-danger" role="alert">
            <span aria-hidden="true" className="material-symbols-outlined text-base shrink-0">cancel</span>
            <span>{saveError}</span>
          </div>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" onClick={onClose} variant="ghost" disabled={saving}>Cancel</Button>
          <Button size="sm" onClick={handleSubmit} loading={saving} disabled={!valid || saving}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

EditCompatibleNodeModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  node: PropTypes['shape']({
    id: PropTypes.string,
    name: PropTypes.string,
    prefix: PropTypes.string,
    apiType: PropTypes.string,
    baseUrl: PropTypes.string,
  }),
  onSave: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  isAnthropic: PropTypes.bool,
};
