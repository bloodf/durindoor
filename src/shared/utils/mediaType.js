import { isString } from "./typeChecks.js";

/**
 * Parse a bounded HTTP media type, including token/quoted parameters. Policy
 * handlers must inspect the body they forward; substring matches are unsafe.
 * Only HTTP whitespace and quoted-string characters are accepted; parameter
 * equals signs do not allow surrounding whitespace. Returns null
 * for missing, malformed, duplicate-parameter or oversized values.
 */
export function parseMediaType(value) {
  if (!isString(value) || value.length > 8192) return null;
  const token = "[!#$%&'*+.^_`|~0-9A-Za-z-]+";
  const input = value.replace(/^[ \t]+|[ \t]+$/g, "");
  const match = new RegExp(`^(${token})/(${token})`).exec(input);
  if (!match) return null;
  let rest = input.slice(match[0].length);
  const parameters = new Set();
  const parameter = /^[ \t]*;[ \t]*([!#$%&'*+.^_`|~0-9A-Za-z-]+)=([!#$%&'*+.^_`|~0-9A-Za-z-]+|"(?:[\t\x20-\x21\x23-\x5b\x5d-\x7e\x80-\xff]|\\[\t\x20-\x7e\x80-\xff])*")/;
  while (rest.replace(/[ \t]/g, "")) {
    const part = parameter.exec(rest);
    if (!part || parameters.has(part[1].toLowerCase())) return null;
    parameters.add(part[1].toLowerCase());
    rest = rest.slice(part[0].length);
  }
  return `${match[1]}/${match[2]}`.toLowerCase();
}
