"use client";

import PropTypes from "prop-types";
import Checkbox from "@/shared/ui/components/Checkbox.jsx";
import { normalizeTokenSaver } from "@/lib/tokenSaver/keyPolicy.js";

const DEFAULT_OVERRIDE = Object.freeze({
  overrideEnabled: true,
  enabled: true,
  rtkEnabled: true,
  headroomEnabled: true,
  cavemanEnabled: true,
  ponytailEnabled: true,
});
const MODULES = [
  ["rtkEnabled", "RTK"],
  ["headroomEnabled", "Headroom"],
  ["cavemanEnabled", "Caveman"],
  ["ponytailEnabled", "Ponytail"],
];

/** Null inherits global settings. Disabled switches retain their saved choices. */
export default function TokenSaverPolicyFields({ value = null, onChange, disabled = false }) {
  let saver;
  try { saver = value == null ? null : normalizeTokenSaver(value); }
  catch {
    return <p role="alert" className="text-xs text-dd-danger">Saved token saver settings are invalid. Repair or clear them through the management API before editing.</p>;
  }
  const override = saver?.overrideEnabled === true;
  const update = (field, checked) => onChange({ ...(saver || DEFAULT_OVERRIDE), [field]: checked });
  return (
    <fieldset className="flex min-w-0 flex-col gap-2 border-t border-dd-border pt-3">
      <legend className="text-[13px] font-semibold text-dd-text">Token savers</legend>
      <Checkbox
        label="Use custom token savers for this key"
        aria-label="Use custom token savers for this key"
        hint="Leave off to follow global token saver settings."
        checked={override}
        disabled={disabled}
        onChange={(checked) => checked ? update("overrideEnabled", true) : onChange(null)}
      />
      <Checkbox label="Enable token savers for this key" checked={(saver || DEFAULT_OVERRIDE).enabled}
        disabled={disabled || !override} onChange={(checked) => update("enabled", checked)} />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {MODULES.map(([field, label]) => (
          <Checkbox key={field} label={label} checked={(saver || DEFAULT_OVERRIDE)[field]}
            disabled={disabled || !override || !saver.enabled} onChange={(checked) => update(field, checked)} />
        ))}
      </div>
      <p className="text-xs text-dd-muted">{override ? "These choices apply to this key even when a module is off globally." : "This key follows global token saver settings."}</p>
    </fieldset>
  );
}
TokenSaverPolicyFields.propTypes = { value: PropTypes.object, disabled: PropTypes.bool, onChange: PropTypes.func.isRequired };
