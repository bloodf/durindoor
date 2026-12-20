"use client";

import { useRef, useState } from "react";
import api from "@/shared/utils/api.js";
import { isString } from "@/shared/utils/typeChecks.js";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import Field from "@/shared/ui/components/Field.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import { V5NativeSelect } from "@/shared/ui/v5/NativeSelect.jsx";

/**
 * Test credentials live only in this optional panel. Replacing the endpoint
 * remounts the panel so a key pasted for one host can never follow URL edits.
 * Checks remain manual and never populate the node's saved credentials.
 */
function EndpointCheck({ type, baseUrl, pending }) {
  const [checkKey, setCheckKey] = useState("");
  const [modelId, setModelId] = useState("");
  const [validating, setValidating] = useState(false);
  const [result, setResult] = useState(null);
  const revision = useRef(0);

  const invalidate = () => {
    revision.current += 1;
    setValidating(false);
    setResult(null);
  };

  const trimmedKey = checkKey.trim();

  const check = async () => {
    const request = ++revision.current;
    setValidating(true);
    setResult(null);
    try {
      const data = await api.post("/api/provider-nodes/validate", {
        baseUrl: baseUrl.trim(),
        ...(trimmedKey ? { apiKey: trimmedKey } : null),
        type,
        modelId: modelId.trim() || undefined,
      });
      if (revision.current === request) setResult(data || { valid: false });
    } catch (error) {
      if (revision.current === request) {
        setResult({ valid: false, error: error.status ? error.body?.error : "Network error" });
      }
    } finally {
      if (revision.current === request) setValidating(false);
    }
  };

  // Editing the key discards the result, so checkKey is what this result was checked with.
  // A pass without a key shows the endpoint answered, not that any credential works.
  const keySent = Boolean(trimmedKey);
  const passedSummary = keySent ? "Passed" : "Reachable";

  return (
    <Disclosure title="Test endpoint" icon="science" summary={validating ? "Checking…" : result ? (result.valid ? passedSummary : "Failed") : "Optional"}>
      <div className="flex flex-col gap-2">
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          <Input label="API key (optional)" type="password" autoComplete="off" value={checkKey}
            disabled={pending} onChange={(event) => { invalidate(); setCheckKey(event.target.value); }} />
          <Input label="Model ID (optional)" value={modelId} disabled={pending}
            placeholder="e.g. my-model-id" onChange={(event) => { invalidate(); setModelId(event.target.value); }} />
        </div>
        <p className="text-xs text-dd-muted">
          Leave the key blank for local nodes. Enter a model ID to run an inference check if model discovery is unavailable.
          The key is used only for this check.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={check} disabled={pending || validating || !baseUrl.trim()} variant="secondary">
            {validating ? "Checking..." : "Check"}
          </Button>
          {result && (result.valid ? (
            <>
              <Badge tone={keySent ? "success" : "neutral"}>{keySent ? "Valid" : "Reachable"}</Badge>
              {result.method === "chat" && <span className="text-xs text-dd-muted">(via inference test)</span>}
              {!keySent && <span className="text-xs text-dd-muted">No API key was sent, so no credential was verified.</span>}
            </>
          ) : (
            <div className="flex min-w-0 flex-wrap items-center gap-1" role="alert">
              <Badge tone="danger">Invalid</Badge>
              {isString(result.error) && <span className="break-words text-xs text-dd-danger">{result.error}</span>}
            </div>
          ))}
        </div>
      </div>
    </Disclosure>
  );
}

export default function CompatibleNodeFields({ type, formData, onChange, creating = false, pending }) {
  const openAI = type === "openai-compatible";
  const bind = (key) => ({
    value: formData[key],
    disabled: pending,
    onChange: (event) => onChange(key, event.target.value),
  });

  return (
    <>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Input label="Name" placeholder={openAI ? "OpenAI Compatible (Prod)" : "Anthropic Compatible (Prod)"} {...bind("name")} />
        <Input label="Prefix" placeholder={openAI ? "oc-prod" : "ac-prod"} {...bind("prefix")}
          hint={formData.prefix ? `${formData.prefix}/model-id` : "Used in model IDs"} />
      </div>
      {openAI && (
        <Field label="API Type">
          <V5NativeSelect aria-label="API Type" {...bind("apiType")}>
            <option value="chat">Chat Completions</option>
            <option value="responses">Responses API</option>
          </V5NativeSelect>
        </Field>
      )}
      <Input label="Base URL" {...bind("baseUrl")}
        placeholder={openAI ? "https://api.openai.com/v1" : "https://api.anthropic.com/v1"}
        hint={openAI ? "Include the API version, such as /v1." : "Include /v1. The gateway adds /messages."} />
      <div className="divide-y divide-dd-border-subtle border-y border-dd-border-subtle">
        <Disclosure title="Advanced options" summary={creating ? "Provider ID and icon" : "Provider icon"} icon="tune">
          <div className="flex flex-col gap-2">
            {creating && (
              <Input label="Provider ID suffix" aria-label="Provider ID suffix" {...bind("providerIdSuffix")}
                hint="Use letters, numbers, -, _ or . Leave blank to generate an ID." />
            )}
            <Input label="Icon URL (optional)" {...bind("iconUrl")} placeholder="https://example.com/logo.png" />
          </div>
        </Disclosure>
        <EndpointCheck key={`${type}:${formData.apiType}:${formData.baseUrl}`} type={type} baseUrl={formData.baseUrl} pending={pending} />
      </div>
    </>
  );
}
