const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]/g;

/** Require a PHPUnit banner and a complete result before selecting this filter. */
export function isPhpunitOutput(input) {
  const clean = input.replace(ANSI, "").trim();
  return /^PHPUnit \d[^\n]*\n/.test(clean) && /^(?:OK \(\d+ tests?, \d+ assertions?\)|Tests:\s+\d+,\s+Assertions:\s+\d+)/m.test(clean) &&
    !/```|~~~|^\s*(?:\$ |diff --|commit [0-9a-f]{7}|RUN\s+v\d)/m.test(clean);
}

/** Remove dot progress only, retaining every failure block and result line. */
export function phpunit(input) {
  if (!isPhpunitOutput(input)) return input;
  return input.split("\n").filter(line => !/^\s*[.]+\s+\d+\s*\/\s*\d+\s+\(\s*\d+%\)\s*$/.test(line.replace(ANSI, ""))).join("\n");
}
phpunit.filterName = "phpunit";
