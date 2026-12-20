"use client";

import { useState } from "react";
import PropTypes from "prop-types";
import api from "@/shared/utils/api.js";
import Button from "@/shared/ui/components/Button.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import CompatibleNodeFields from "./CompatibleNodeFields";

/** Suggest a model prefix until the operator types their own, including a deliberate blank. */
function AddNodeDialog({ variant, onClose, onCreated }) {
  const openAI = variant === "openai";
  const label = openAI ? "OpenAI Compatible" : "Anthropic Compatible";
  const type = openAI ? "openai-compatible" : "anthropic-compatible";
  const [draft, setDraft] = useState({
    name: "",
    prefix: null,
    providerIdSuffix: "",
    ...(openAI ? { apiType: "chat" } : null),
    baseUrl: openAI ? "https://api.openai.com/v1" : "https://api.anthropic.com/v1",
    iconUrl: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [saveError, setSaveError] = useState("");
  const prefix = draft.prefix ?? draft.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const valid = draft.name.trim() && prefix.trim() && draft.baseUrl.trim();

  const handleSubmit = async () => {
    if (!valid || submitting) return;
    setSubmitting(true);
    setSaveError("");
    try {
      const data = await api.post("/api/provider-nodes", { ...draft, prefix, type });
      if (!data?.node?.id) throw new Error("The server did not confirm creation. Refresh the list before trying again.");
      onCreated(data.node);
    } catch (error) {
      const fallback = `Failed to create ${label} node`;
      setSaveError(error.status ? error.body?.error || fallback : error?.message || fallback);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open title={`Add ${label}`} onClose={onClose} pending={submitting}>
      <div className="flex flex-col gap-3">
        <CompatibleNodeFields creating type={type} formData={{ ...draft, prefix }} pending={submitting}
          onChange={(key, value) => { setDraft((prev) => ({ ...prev, [key]: value })); setSaveError(""); }} />
        {saveError && <p className="break-words text-sm text-dd-danger" role="alert">{saveError}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" onClick={onClose} variant="ghost" disabled={submitting}>Cancel</Button>
          <Button size="sm" onClick={handleSubmit} loading={submitting} disabled={!valid || submitting}>
            {submitting ? "Creating..." : "Create"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function AddCompatibleModal({ isOpen, variant, onClose, onCreated }) {
  return isOpen ? <AddNodeDialog key={variant} variant={variant} onClose={onClose} onCreated={onCreated} /> : null;
}

AddCompatibleModal.propTypes = {
  variant: PropTypes.oneOf(["openai", "anthropic"]).isRequired,
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onCreated: PropTypes.func.isRequired,
};

export default AddCompatibleModal;
