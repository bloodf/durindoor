"use client";

import { isNumber } from "@/shared/utils/typeChecks.js";
import { useState } from "react";
import Checkbox from "@/shared/ui/components/Checkbox.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import { CAPABILITY_LABELS } from "@/shared/ui/v5/combos/model.js";
import ComboPromptFields from "./ComboPromptFields";

const LIMITS = { contextWindow: "Context window", maxOutput: "Max output" };
const invalidLimit = (value) => value != null && (!Number.isSafeInteger(value) || value < 1);
export const invalidComboLimits = (caps) => Object.keys(LIMITS).some((key) => invalidLimit(caps[key]));

/**
 * The dashboard and service-specific editors share optional overrides. Keep
 * both drafts mounted when collapsed. Clearing a limit restores inheritance.
 */
export default function ComboOptions({ prompt, setPrompt, capabilities, setCapabilities, disabled }) {
  const [inspectLimits] = useState(() => invalidComboLimits(capabilities));
  const overrides = Object.values(capabilities).filter((value) => value === false || isNumber(value)).length;
  const update = (key, value) => {
    setCapabilities((current) => {
      const next = { ...current };
      if (value == null) delete next[key];
      else next[key] = value;
      return next;
    });
  };

  return (
    <div className="min-w-0 divide-y divide-dd-border-subtle border-t border-dd-border-subtle">
      <Disclosure title="Prompt" icon="notes" summary={prompt.trim() ? "Custom" : "Inherit global"}>
        <ComboPromptFields value={prompt} onChange={setPrompt} disabled={disabled} />
      </Disclosure>
      <Disclosure
        title="Capability ceiling"
        icon="tune"
        defaultOpen={inspectLimits}
        summary={invalidComboLimits(capabilities) ? "Check limits" : overrides ? `${overrides} override${overrides === 1 ? "" : "s"}` : "From models"}
      >
        <fieldset disabled={disabled} className="min-w-0">
          <legend className="mb-1 text-xs text-dd-muted">Disable features or lower limits. Leave blank to use model limits.</legend>
          <div className="grid grid-cols-1 gap-x-3 min-[420px]:grid-cols-2">
            {Object.entries(CAPABILITY_LABELS).map(([key, label]) => (
              <Checkbox
                key={key}
                checked={capabilities[key] === false}
                onChange={(checked) => update(key, checked ? false : undefined)}
                label={`Disable ${label}`}
                aria-label={`Disable ${label}`}
              />
            ))}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-3">
            {Object.entries(LIMITS).map(([key, label]) => (
              <Input
                key={key}
                label={label}
                size="sm"
                type="number"
                min="1"
                step="1"
                value={capabilities[key] ?? ""}
                onChange={(event) => update(key, event.target.value === "" ? undefined : Number(event.target.value))}
                error={invalidLimit(capabilities[key]) ? "Use a positive whole number" : undefined}
                placeholder="Inherit"
              />
            ))}
          </div>
        </fieldset>
      </Disclosure>
    </div>
  );
}
