import { useId } from "react";

/** Keep generated IDs and caller descriptions identical across switch adapters. */
export default function useSwitchDescription(id, description, callerDescribedBy) {
  const autoId = useId();
  const switchId = id ?? autoId;
  const descriptionId = description ? `${switchId}-description` : undefined;
  const mergedDescribedBy =
    [...new Set([descriptionId, callerDescribedBy].filter(Boolean))].join(" ") || undefined;
  return { switchId, descriptionId, mergedDescribedBy };
}
