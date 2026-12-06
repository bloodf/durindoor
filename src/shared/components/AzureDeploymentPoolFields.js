"use client";

import PropTypes from "prop-types";
import Input from "@/shared/ui/components/Input.jsx";
import Textarea from "@/shared/ui/components/Textarea.jsx";
import Field from "@/shared/ui/components/Field.jsx";
import { V5NativeSelect } from "@/shared/ui/v5/NativeSelect.jsx";
import { getAzureDeploymentPool, parseAzureDeploymentNames } from "open-sse/providers/azureDeployment.js";

export function azureDeploymentDraft(data = {}) {
  data = data || {};
  return {
    azureEndpoint: data.azureEndpoint || "",
    apiVersion: data.apiVersion || "2024-10-01-preview",
    organization: data.organization || "",
    deployment: data.deployment || "",
    deploymentMode: data.deploymentMode === "pool" ? "pool" : "fixed",
    deploymentPool: getAzureDeploymentPool(data).join(", ")
  };
}

export function validAzureDeployment(data) {
  return data.deploymentMode === "pool"
    ? parseAzureDeploymentNames(data.deploymentPool).length > 0
    : !!data.deployment?.trim();
}

// enabledModels is the backend pool DTO. Clear it on fixed saves because updates merge metadata.
export function azureDeploymentPayload(data) {
  const pool = parseAzureDeploymentNames(data.deploymentPool);
  const pooled = data.deploymentMode === "pool";
  return {
    azureEndpoint: data.azureEndpoint,
    apiVersion: data.apiVersion,
    organization: data.organization,
    deploymentMode: pooled ? "pool" : "fixed",
    deployment: pooled ? pool[0] : data.deployment.trim(),
    enabledModels: pooled ? pool : []
  };
}

export default function AzureDeploymentPoolFields({ value, onChange, disabled = false }) {
  const update = (patch) => onChange({ ...value, ...patch });
  const pooled = value.deploymentMode === "pool";
  return <fieldset disabled={disabled} className="min-w-0 rounded-dd-lg border border-dd-border-subtle bg-dd-surface-2 p-4">
    <legend className="text-sm font-semibold">Azure OpenAI Configuration</legend>
    <div className="flex flex-col gap-3">
      <Input label="Azure Endpoint" value={value.azureEndpoint} onChange={(e) => update({ azureEndpoint: e.target.value })} placeholder="https://your-resource.openai.azure.com" />
      <Field label="Deployment mode">
        {/* The default shell renders a native select element, and the adapter forwards
            className to it. Without the shared control height it fell back to
            the user-agent box (18px) instead of the 44px every DS control uses,
            so it missed the interactive target floor. `min-h-11` is the sizing
            token the DS Input and Select declare; `w-full` is their width token.
            Both are sizing only, so the V5 shell keeps its own border and
            background declarations untouched. */}
        <V5NativeSelect className="min-h-11 w-full" aria-label="Deployment mode" value={pooled ? "pool" : "fixed"} onChange={(e) => update({ deploymentMode: e.target.value })}>
          <option value="fixed">Fixed deployment</option><option value="pool">Deployment pool</option>
        </V5NativeSelect>
      </Field>
      {pooled ? <Textarea label="Deployment names" value={value.deploymentPool || ""} onChange={(e) => update({ deploymentPool: e.target.value })} hint="Comma-separated Azure deployment names. Names are case-sensitive; duplicates are removed in order." error={!validAzureDeployment(value) ? "Enter at least one deployment name." : undefined} />
        : <Input label="Deployment Name" value={value.deployment} onChange={(e) => update({ deployment: e.target.value })} error={!validAzureDeployment(value) ? "Enter a deployment name." : undefined} />}
      <Input label="API Version" value={value.apiVersion} onChange={(e) => update({ apiVersion: e.target.value })} />
      <Input label="Organization" value={value.organization} onChange={(e) => update({ organization: e.target.value })} />
    </div>
  </fieldset>;
}
AzureDeploymentPoolFields.propTypes = { value: PropTypes.object.isRequired, onChange: PropTypes.func.isRequired, disabled: PropTypes.bool };
