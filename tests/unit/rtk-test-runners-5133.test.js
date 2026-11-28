import { describe, expect, it } from "vitest";
import { autoDetectFilter } from "../../open-sse/rtk/autodetect.js";
import { resolveFilter } from "../../open-sse/rtk/registry.js";
import { compressMessages, resolveTokenSaverEnabled } from "../../open-sse/rtk/index.js";

const tscFailure = "src/a.ts(2,3): error TS2322: bad type\n  Type 'a' is not assignable\n  to type 'b'.\n\n\nFound 1 error in src/a.ts:2\nExit code: 1";
const vitestFailure = " RUN  v2.1.0 /app\n ✓ src/pass.test.js (2 tests) 3ms\n FAIL  src/a.test.js > fails\nAssertionError: expected 1 to be 2\n\n- Expected\n+ Received\n\n ❯ src/a.test.js:4:5\n Test Files  1 failed | 1 passed (2)\n      Tests  1 failed | 2 passed (3)\nExit code: 1";
const phpFailure = "PHPUnit 10.5.0 by contributors.\n.... 4 / 4 (100%)\nThere was 1 failure:\n\n1) Tests\\MathTest::testAdd\nFailed asserting that 5 is 4.\n--- Expected\n+++ Actual\n/app/tests/MathTest.php:15\n\nFAILURES!\nTests: 4, Assertions: 4, Failures: 1.\nExit code: 1";

describe("#5133 runner filters", () => {
  it.each([
    ["tsc", tscFailure, "src/a.ts(2,3): error TS2322: bad type\n  Type 'a' is not assignable\n  to type 'b'.\n\nFound 1 error in src/a.ts:2\nExit code: 1"],
    ["vitest", vitestFailure, " RUN  v2.1.0 /app\n FAIL  src/a.test.js > fails\nAssertionError: expected 1 to be 2\n\n- Expected\n+ Received\n\n ❯ src/a.test.js:4:5\n Test Files  1 failed | 1 passed (2)\n      Tests  1 failed | 2 passed (3)\nExit code: 1"],
    ["phpunit", phpFailure, "PHPUnit 10.5.0 by contributors.\nThere was 1 failure:\n\n1) Tests\\MathTest::testAdd\nFailed asserting that 5 is 4.\n--- Expected\n+++ Actual\n/app/tests/MathTest.php:15\n\nFAILURES!\nTests: 4, Assertions: 4, Failures: 1.\nExit code: 1"]
  ])("detects and preserves %s failures", (name, input, expected) => {
    expect(autoDetectFilter(input)).toBe(resolveFilter(name));
    expect(resolveFilter(name)(input)).toBe(expected);
  });

  it("retains colored output and success totals", () => {
    const v = "\u001b[32m RUN  v2.1.0 /app\u001b[0m\n ✓ a.test.js (2 tests) 3ms\n Test Files  1 passed (1)\n Tests  2 passed (2)";
    const p = "PHPUnit 10.5.0 by contributors.\n.... 4 / 4 (100%)\n\u001b[32mOK (4 tests, 4 assertions)\u001b[0m";
    expect(resolveFilter("vitest")(v)).toBe("\u001b[32m RUN  v2.1.0 /app\u001b[0m\n Test Files  1 passed (1)\n Tests  2 passed (2)");
    expect(resolveFilter("phpunit")(p)).toBe("PHPUnit 10.5.0 by contributors.\n\u001b[32mOK (4 tests, 4 assertions)\u001b[0m");
    expect(resolveFilter("tsc")("Found 0 errors.")).toBe("Found 0 errors.");
  });

  it.each([
    `Notes on diagnostics:\n${tscFailure}`,
    `diff --git a/a b/a\n@@ -1 +1 @@\n+${tscFailure}`,
    `commit abcdef1234567\n\n    ${vitestFailure}`,
    `Example:\n\`\`\`\n${phpFailure}\n\`\`\``,
    `${vitestFailure}\n$ phpunit\n${phpFailure}`,
    `${phpFailure}\n$ npm test\n${vitestFailure}`
  ])("does not select a runner for embedded or mixed output", input => {
    expect(["tsc", "vitest", "phpunit"]).not.toContain(autoDetectFilter(input)?.filterName);
  });

  it("compresses eligible tool results in place and skips errors and bypass", () => {
    const input = `PHPUnit 10.5.0 by contributors.\n${".... 4 / 4 (100%)\n".repeat(35)}There was 1 failure:\n1) T::test\nFailure\n/app/test.php:4\nFAILURES!\nTests: 4, Assertions: 4, Failures: 1.`;
    const body = { messages: [{ role: "tool", content: input }, { role: "tool", is_error: true, content: input }] };
    const stats = compressMessages(body, true);
    expect(stats.hits[0].filter).toBe("phpunit");
    expect(body.messages[0].content).toContain("Failure\n/app/test.php:4\nFAILURES!");
    expect(body.messages[1].content).toBe(input);
    const bypassed = { messages: [{ role: "tool", content: input }] };
    expect(compressMessages(bypassed, resolveTokenSaverEnabled({ "x-durindoor-token-saver": "off" }))).toBeNull();
    expect(bypassed.messages[0].content).toBe(input);
  });
});
