// Match terminal colors for recognition only; retained lines keep their original bytes.
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const DIAGNOSTIC = /^(?:[^\s].*\(\d+,\d+\):|[^\s].*:\d+:\d+\s+-)\s+(?:error|warning) TS\d+:/;

/** Detect a standalone TypeScript diagnostic stream, avoiding embedded examples. */
export function isTscOutput(input) {
  const clean = input.replace(ANSI, "").trim();
  const first = clean.split("\n")[0];
  return DIAGNOSTIC.test(first) && !/```|~~~|^\s*(?:\$ |diff --|commit [0-9a-f]{7}|PHPUnit \d|RUN\s+v\d)/m.test(clean);
}

/** Preserve full diagnostics, locations and totals; remove only empty repeated lines. */
export function tsc(input) {
  if (!isTscOutput(input)) return input;
  return input.replace(/\n{3,}/g, "\n\n");
}
tsc.filterName = "tsc";
