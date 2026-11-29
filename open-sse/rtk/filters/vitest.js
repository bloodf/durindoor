const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]/g;

/** Require a Vitest banner and totals, not a summary embedded in a document. */
export function isVitestOutput(input) {
  const clean = input.replace(ANSI, "").trim();
  return /^RUN\s+v\d[^\n]*\n/.test(clean) && /^\s*Test Files\s+.+/m.test(clean) &&
    /^\s*Tests\s+.+/m.test(clean) && !/```|~~~|^\s*(?:\$ |diff --|commit [0-9a-f]{7}|PHPUnit \d|RUN\s+v\d.*\n.*RUN\s+v\d)/m.test(clean);
}

/** Remove passing file progress while retaining all failure details and totals. */
export function vitest(input) {
  if (!isVitestOutput(input)) return input;
  return input.split("\n").filter(line => !/^\s*[✓✔] \S.*\(\d+ tests?\)/.test(line.replace(ANSI, ""))).join("\n");
}
vitest.filterName = "vitest";
