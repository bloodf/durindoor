"use client";
import { useId } from "react";
import Input from "@/shared/ui/components/Input";
import Select from "@/shared/ui/components/Select";

export default function ContextWindowSelect({ value, onChange, disabled = false, label = "Context window" }) {
  const id = useId();
  const current = value == null ? "" : String(value);
  const options = [{value:"",label:"Model default"},{value:"256000",label:"256K"},{value:"400000",label:"400K"},{value:"1000000",label:"1M"}];
  if (!options.some(option => option.value === current)) options.push({value:current,label:`Custom: ${current}`});
  return (
    <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-1.5">
        <label id={`${id}-label`} className="text-xs font-semibold text-dd-text">{label}</label>
        <Select size="sm" aria-labelledby={`${id}-label`} value={current} options={options} onChange={onChange} disabled={disabled} />
      </div>
      <Input size="sm" label={`${label} custom value`} type="number" inputMode="numeric" min="1" max="100000000" step="1" value={current} onChange={event => onChange(event.target.value)} disabled={disabled} placeholder="Model default" title="1–100000000 tokens. Empty uses the model default." />
    </div>
  );
}
