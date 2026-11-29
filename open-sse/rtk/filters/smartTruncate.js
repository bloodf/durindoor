// Frozen text::smart_truncate: head-biased structural selection, exact omitted count.
// Concatenated files retain the existing per-file head AND tail windows.
import { SMART_TRUNCATE_MAX_LINES } from "../constants.js";
import { fileSegments, headTail } from "./headTail.js";

const RE_IMPORT = /^(use |import |from |require\(|#include)/;
const RE_FUNC_SIGNATURE = /^(pub\s+)?(async\s+)?(fn|def|function|func|class|struct|enum|trait|interface|type)\s+\w+/;

function isImportantLine(line) {
  const trimmed = line.trim();
  return RE_IMPORT.test(trimmed) || RE_FUNC_SIGNATURE.test(trimmed) ||
    trimmed.startsWith("pub ") || trimmed.startsWith("export ") ||
    trimmed === "}" || trimmed === "{";
}

function truncate(lines, maxLines) {
  if (lines.length <= maxLines) return lines;
  const result = [];
  const softHead = Math.floor(maxLines / 2);
  for (const line of lines) {
    if (isImportantLine(line) || result.length < softHead) result.push(line);
    if (result.length >= maxLines - 1) break;
  }
  result.push(`[${lines.length - result.length} more lines]`);
  return result;
}

export function smartTruncate(input, maxLines = SMART_TRUNCATE_MAX_LINES) {
  // Reject nonsensical scalar budgets rather than silently coercing them.
  if (!Number.isInteger(maxLines) || maxLines < 0) return input;
  if (maxLines === 0) return "";
  const lines = input.split("\n");
  if (lines.length <= maxLines) return input;
  const segments = fileSegments(lines);
  // The local multi-file contract includes tails, omission markers and its compact
  // shared window. Keep that stronger contract instead of spending a soft head
  // independently in each file and hiding every file ending.
  if (segments) return headTail(input);
  return truncate(lines, maxLines).join("\n");
}

smartTruncate.filterName = "smart-truncate";
