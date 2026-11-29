// Collapse adjacent nonblank runs of at least three; preserve shorter/blank runs.
import { DEDUP_LINE_MAX, DEDUP_MIN_RUN } from "../constants.js";

// A leading timestamp makes otherwise identical log lines look distinct:
// "2026-10-31T12:00:00Z INFO ok" repeated with a new second on every line is a
// heartbeat, not 40 distinct records. Compare the line without its timestamp so
// the run collapses into one line plus a duplicate marker — the recorded lossy
// behaviour for RTK on heartbeat logs.
const TIMESTAMP_PREFIX_RE =
  /^\s*(?:\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?|\d{2}:\d{2}:\d{2}(?:[.,]\d+)?)\s+/;

function dedupKey(line) {
  return line.replace(TIMESTAMP_PREFIX_RE, "").trim();
}

export function dedupLog(input) {
  const lines = input.split("\n");
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = dedupKey(line);
    let run = 1;
    // Retain local timestamp normalization, but never merge across blank lines.
    while (line.trim() !== "" && i + run < lines.length &&
           lines[i + run].trim() !== "" && dedupKey(lines[i + run]) === key) run++;
    const kept = run >= DEDUP_MIN_RUN ? [line, `[x${run}]`] : lines.slice(i, i + run);
    out.push(...kept);
    i += run;
    if (out.length >= DEDUP_LINE_MAX) {
      const tailBlank = lines[lines.length - 1] === "" ? 1 : 0;
      const omitted = Math.max(0, lines.length - i - tailBlank);
      out.push(`... (truncated at ${DEDUP_LINE_MAX} lines: ${omitted} more lines omitted)`);
      return out.join("\n");
    }
  }
  return out.join("\n");
}

dedupLog.filterName = "dedup-log";
