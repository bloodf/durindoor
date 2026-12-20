"use client";

import Textarea from "@/shared/ui/components/Textarea.jsx";

// Missing or blank inherits, so the payload keeps its previous shape.
// A trimmed value is the combo's own prompt. Clearing a stored prompt sends null.
/** @param {string} draft @param {string | null} stored */
export function customPromptSaveFields(draft, stored) {
  const trimmed = draft.trim();
  if (trimmed) return { customPrompt: trimmed };
  if ((stored ?? "").trim()) return { customPrompt: null };
  return {};
}

export default function ComboPromptFields({ value, onChange, disabled }) {
  const own = value.trim() !== "";
  return (
    <Textarea
      label="Custom prompt"
      name="customPrompt"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      disabled={disabled}
      rows={3}
      hint={own
        ? "This combo uses its own prompt. Clear it to inherit global prompts."
        : "This combo inherits the global prompts in their saved order."}
    />
  );
}
