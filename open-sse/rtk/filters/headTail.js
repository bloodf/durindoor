// Head+tail elision shared by smart-truncate and read-numbered. A result that
// concatenates several files (`--- path ---`, `=== path ===`, `<file path=…>`)
// splits the line budget per file, so no file disappears without a trace.
import { READ_NUMBERED_HEAD, READ_NUMBERED_TAIL, READ_NUMBERED_MIN_LINES } from "../constants.js";

const RE_FILE_HEADER = /^(?:--- \S.* ---|=== \S.* ===|<file path=.+>)\s*$/;

function elide(lines, headCount, tailCount, note) {
  const cut = lines.length - headCount - tailCount;
  if (cut <= 1) return lines;
  return [...lines.slice(0, headCount), `... +${cut} lines truncated${note}`, ...lines.slice(lines.length - tailCount)];
}

export function headTail(input, note = "") {
  const lines = input.split("\n");
  if (lines.length < READ_NUMBERED_MIN_LINES) return input;

  const segments = fileSegments(lines);
  if (!segments) return elide(lines, READ_NUMBERED_HEAD, READ_NUMBERED_TAIL, note).join("\n");

  const budget = Math.max(6, Math.floor((READ_NUMBERED_HEAD + READ_NUMBERED_TAIL) / segments.length));
  const head = Math.ceil(budget * 2 / 3);
  return segments.flatMap(segment => elide(segment, head + 1, budget - head, note)).join("\n");
}

// Shared by both truncators: allocate a visible slice to every concatenated file.
export function fileSegments(lines) {
  const starts = lines.flatMap((line, index) => RE_FILE_HEADER.test(line) ? [index] : []);
  if (starts.length < 2) return null;
  const cuts = [...new Set([0, ...starts])];
  return cuts.map((start, index) => lines.slice(start, cuts[index + 1] ?? lines.length));
}
