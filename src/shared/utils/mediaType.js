import { isString } from "./typeChecks.js";

/**
 * Parse a bounded HTTP media type, including token/quoted parameters. Policy
 * handlers must inspect the body they forward; substring matches are unsafe.
 * Returns null for missing, malformed, duplicate-parameter or oversized values.
 */
export function parseMediaType(value) {
  if (!isString(value) || value.length > 8192) return null;
  const token = "[!#$%&'*+.^_`|~0-9A-Za-z-]+";
  const match = new RegExp(`^(${token})/(${token})`).exec(value.trim());
  if (!match) return null;
  let rest = value.trim().slice(match[0].length);
  const parameters = new Set();
  const parameter = /^[ \t]*;[ \t]*([!#$%&'*+.^_`|~0-9A-Za-z-]+)[ \t]*=[ \t]*([!#$%&'*+.^_`|~0-9A-Za-z-]+|"(?:[^"\\\r\n]|\\[\t -~])*")/;
  while (rest.trim()) {
    const part = parameter.exec(rest);
    if (!part || parameters.has(part[1].toLowerCase())) return null;
    parameters.add(part[1].toLowerCase());
    rest = rest.slice(part[0].length);
  }
  return `${match[1]}/${match[2]}`.toLowerCase();
}
