import { isString } from "./typeChecks.js";

// Normalize names and routes alike. Keep script-specific marks such as Japanese voicing.
function compact(value) {
  if (!isString(value)) return "";
  return value.toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]|[^\p{L}\p{N}\p{M}]/gu, "")
    .normalize("NFC");
}

/** Words can occur in any order. A single word never spans separate fields. */
export function prepareDashboardSearch(query) {
  const words = query.split(/\s+/).map(compact).filter((word) => /[\p{L}\p{N}]/u.test(word));
  if (!words.length) return () => true;
  return (...fields) => {
    const keys = fields.map(compact);
    return words.every((word) => keys.some((key) => key.includes(word)));
  };
}
