"use client";

import { useState, useLayoutEffect, useRef } from "react";
import PropTypes from "prop-types";
import Modal from "@/shared/ui/components/Modal.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import { translate } from "@/i18n/runtime";
import { isString } from "@/shared/utils/typeChecks";
import api from "@/shared/utils/api";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";

const DEFAULT_BASE_URL = "https://api.openai.com/v1";

// Every response must carry JSON: an empty (204/205 included) or malformed body is a failure.
const JSON_OPTIONS = { strictJson: true, parseEmptyJson: true };

/**
 * Both flows parse the body before looking at the status, so an HTTP rejection
 * resolves with its parsed body. Network and parse errors still reject.
 */
const readAnyStatus = (pending) => pending.then(
  (data) => ({ ok: true, data }),
  (error) => {
    if (error?.status === undefined) throw error;
    return { ok: false, data: error.body };
  },
);

// Each opening owns its draft. Refreshing the same node object must not erase edits.
export default function AddCustomEmbeddingModal({ isOpen, ...props }) {
  if (!isOpen) return null;
  return <EmbeddingEditor key={props.node ? `edit-${props.node.id}` : "create"} {...props} />;
}

function EmbeddingEditor({ onClose, onCreated, onSaved, node }) {
  const isEdit = !!node;
  const [formData, setFormData] = useState({
    name: node?.name || "",
    prefix: node?.prefix || "",
    baseUrl: node?.baseUrl || DEFAULT_BASE_URL,
  });
  const saving = useRef(false);
  const check = useRef(null);
  const [saveError, setSaveError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [checkKey, setCheckKey] = useState("");
  const [checkModelId, setCheckModelId] = useState("");
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState(null);
  const resultRef = useRef(null);
  const saveErrorRef = useRef(null);

  // A small dialog can leave an asynchronous response below the pinned footer.
  useLayoutEffect(() => {
    if (validationResult) resultRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [validationResult]);
  useLayoutEffect(() => {
    if (saveError) saveErrorRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [saveError]);

  // Invalidate pending work synchronously on close or target change.
  useLayoutEffect(() => () => {
    saving.current = false;
    check.current = null;
  }, []);

  const resetCheck = () => {
    check.current = null;
    setValidating(false);
    setValidationResult(null);
  };

  const updateField = (field, value) => {
    if (saving.current) return;
    if (field === "baseUrl") resetCheck();
    setSaveError("");
    setFormData((draft) => ({ ...draft, [field]: value }));
  };

  const canSave = formData.name.trim() && formData.prefix.trim() && formData.baseUrl.trim();
  const canCheck = checkKey.trim() && checkModelId.trim() && formData.baseUrl.trim();

  const handleSubmit = async () => {
    if (saving.current || !canSave) return;
    saving.current = true;
    setSaveError("");
    setSubmitting(true);
    try {
      const url = isEdit ? `/api/provider-nodes/${node.id}` : "/api/provider-nodes";
      const send = isEdit ? api.put : api.post;
      const payload = {
        name: formData.name,
        prefix: formData.prefix,
        baseUrl: formData.baseUrl,
      };
      if (!isEdit) payload.type = "custom-embedding";

      const { ok, data } = await readAnyStatus(send(url, payload, JSON_OPTIONS));
      if (!saving.current) return;
      if (!ok) {
        setSaveError(isString(data?.error) && data.error.trim() ? data.error : "Could not save provider.");
      } else {
        if (!data?.node) throw new TypeError("Missing saved provider node");
        if (isEdit) onSaved?.(data.node);
        else onCreated?.(data.node);
      }
    } catch (error) {
      if (!saving.current) return;
      setSaveError("Could not save provider.");
      console.log("Error saving custom embedding node:", error);
    } finally {
      if (saving.current) setSubmitting(false);
      saving.current = false;
    }
  };

  const handleValidate = async () => {
    if (check.current || !canCheck) return;
    // A changed URL, key or model can start another check before this one settles.
    const request = Symbol();
    check.current = request;
    setValidationResult(null);
    setValidating(true);
    try {
      // A rejected check still renders the server's { valid, error } body.
      const { data } = await readAnyStatus(api.post("/api/provider-nodes/validate", {
        baseUrl: formData.baseUrl,
        apiKey: checkKey,
        type: "custom-embedding",
        modelId: checkModelId.trim() || undefined,
      }, JSON_OPTIONS));
      if (check.current === request) setValidationResult(data);
    } catch {
      if (check.current === request) setValidationResult({ valid: false, error: "Network error" });
    } finally {
      if (check.current === request) {
        check.current = null;
        setValidating(false);
      }
    }
  };

  const renderValidationResult = () => {
    if (!validationResult) return null;
    const { valid, error, warning, dimensions } = validationResult;
    if (valid) {
      return (
        <div ref={resultRef} className="flex min-w-0 scroll-mb-2 flex-wrap items-center gap-2" role="status">
          <Badge tone="success">Valid</Badge>
          {isString(warning) && <span className="text-xs text-dd-warning [overflow-wrap:anywhere]">{warning}</span>}
          {Number.isFinite(dimensions) && dimensions > 0 ? <span className="text-xs text-dd-muted">{dimensions} dims</span> : null}
        </div>
      );
    }
    return (
      <div ref={resultRef} role="alert" className="flex min-w-0 scroll-mb-2 flex-col gap-1 rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-2 py-1">
        <div className="flex items-center gap-2">
          <MotionIcon name="error" size={14} className="text-dd-danger" />
          <Badge tone="danger">Invalid</Badge>
        </div>
        {isString(error) ? <span className="text-xs text-dd-danger [overflow-wrap:anywhere]">{error}</span> : null}
      </div>
    );
  };
  return (
    <Modal
      open
      title={isEdit ? translate("Edit Custom Embedding") : translate("Add Custom Embedding")}
      subtitle="Configure an OpenAI-compatible embedding endpoint."
      onClose={onClose}
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            onClick={handleSubmit}
            loading={submitting}
            disabled={!canSave}
          >
            {isEdit ? "Save" : "Create"}
          </Button>
        </>
      }
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Input label="Name" value={formData.name} disabled={submitting} onChange={(e) => updateField("name", e.target.value)} placeholder="Voyage AI" required />
          <Input label="Prefix" value={formData.prefix} disabled={submitting} onChange={(e) => updateField("prefix", e.target.value)} placeholder="voyage" hint="Used in model IDs, e.g. voyage/voyage-3." required />
        </div>
        <Input label="Base URL" value={formData.baseUrl} disabled={submitting} onChange={(e) => updateField("baseUrl", e.target.value)} placeholder="https://api.voyageai.com/v1" required />
        {saveError && <p ref={saveErrorRef} role="alert" className="scroll-my-2 text-sm text-dd-danger [overflow-wrap:anywhere]">{saveError}</p>}
        <Disclosure title="Validate endpoint (optional)" summary={validating ? "Checking…" : null} className="border-t border-dd-border">
          <div className="flex min-w-0 flex-col gap-2">
            <p className="text-xs text-dd-muted">Check sends a test request using both fields. Neither field is saved.</p>
            <div className="grid min-w-0 gap-2 sm:grid-cols-2">
              <Input label="API Key" type="password" value={checkKey} onChange={(e) => {
                resetCheck();
                setCheckKey(e.target.value);
              }} />
              <Input label="Model ID" value={checkModelId} placeholder="voyage-3" onChange={(e) => {
                resetCheck();
                setCheckModelId(e.target.value);
              }} />
            </div>
            <Button
              className="self-start"
              size="sm"
              variant="secondary"
              icon="fact_check"
              onClick={handleValidate}
              loading={validating}
              disabled={!canCheck || submitting}
            >
              Check
            </Button>
          </div>
        </Disclosure>
        {/* A check may finish after the user folds its inputs. */}
        {renderValidationResult()}
      </div>
    </Modal>
  );
}

EmbeddingEditor.propTypes = {
  onClose: PropTypes.func.isRequired,
  onCreated: PropTypes.func,
  onSaved: PropTypes.func,
  node: PropTypes['shape']({
    id: PropTypes.string,
    name: PropTypes.string,
    prefix: PropTypes.string,
    baseUrl: PropTypes.string,
  }),
};

AddCustomEmbeddingModal.propTypes = {
  ...EmbeddingEditor.propTypes,
  isOpen: PropTypes.bool.isRequired,
};
