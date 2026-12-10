"use client";

import { V5NativeSelect } from "@/shared/ui/v5/NativeSelect.jsx";

/** Native select wrapper for CLI tool options; selected values flow through `onChange`. */
export default function CliOptionSelect({ value, onChange, options = [], ...props }) {
  return (
    <V5NativeSelect value={value} onChange={(event) => onChange(event.target.value)} {...props}>
      {options.map((option) => (
        <option key={String(option.value)} value={option.value} disabled={option.disabled}>{option.label}</option>
      ))}
    </V5NativeSelect>
  );
}
