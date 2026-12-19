import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import { CAVEMAN_PROMPTS } from "../../../../../../open-sse/rtk/cavemanPrompts.js";

/** Preview the same instruction block injectCaveman appends, without a UI-owned copy. */
export default function CavemanOutputPreview({ level, enabled }) {
  const prompt = CAVEMAN_PROMPTS[level];
  if (!prompt) return null;

  return (
    <Disclosure title="Preview injected output instructions" icon="preview">
      <p className="mb-3 text-xs text-dd-muted">
        {enabled
          ? "This block is appended to eligible requests when Token Saver is active. Media requests skip Caveman."
          : "Caveman is off. This block is shown for preview only."}
      </p>
      <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-dd bg-dd-surface-2 p-3 text-xs text-dd-text">{prompt}</pre>
    </Disclosure>
  );
}
