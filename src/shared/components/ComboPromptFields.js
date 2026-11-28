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
      rows={4}
      hint={own
        ? "This combo uses its own prompt instead of the global combo prompts. Clear it to inherit the global prompts."
        : "This combo inherits the global combo prompts in their saved order. Enter a prompt to use your own for this combo."}
    />
  );
}
