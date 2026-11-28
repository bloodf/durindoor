import { isNumber, isString } from "@/shared/utils/typeChecks";

/** Omission preserves an existing override; explicit empty/null restores model defaults. */
export function parseContextWindow(value) {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if ((!isNumber(value) && !isString(value)) || (isString(value) && !value.trim())) {
    throw new TypeError("Context window must be an integer from 1 to 100000000");
  }
  const number = Number(value);
  if (!Number.isFinite(number) || !Number.isInteger(number) || number < 1 || number > 100000000) {
    throw new TypeError("Context window must be an integer from 1 to 100000000");
  }
  return number;
}

/** Operate on a freshly built catalog, so clearing cannot retain an earlier override. */
export function applyCatalogContext(catalog, model, contextWindow) {
  if (contextWindow == null) return catalog;
  for (const entry of catalog.models) {
    if (entry.slug === model) {
      entry.context_window = contextWindow;
      entry.max_context_window = contextWindow;
    }
  }
  return catalog;
}
