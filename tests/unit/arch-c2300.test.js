import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const files = [
  "rtk.e2e.test.js",
  "rtk.multi-provider.e2e.test.js",
  "db-concurrent.test.js",
  "chatgpt-web-browser-session.test.js",
];

// Waits of at least this many milliseconds are fixed waits.
const FIXED_WAIT_MS = 100;

// A fixed wait is forbidden when it paces the test: the test waits a constant
// time and hopes the condition it needs has become ready by then.
//
// A bounded failure deadline is a different animal. It is the watchdog half of
// a Promise.race: it resolves a unique sentinel so an operation that never
// settles fails the test instead of hanging it. The deadline never gates
// progress, so its duration bounds a failure instead of pacing the test.
//
// The deadline is recognised structurally, never by name. The scanned file has
// to declare the sentinel as a unique Symbol and has to compare that sentinel
// against the raced result. Every other long wait stays forbidden: a pacing
// `sleep(...)` call, a timer that resolves a plain callback, a timer that
// resolves an undeclared identifier, and a timer that resolves a value the
// file never compares are all fixed waits.
const FIXED_WAIT = /(?:setTimeout\s*\(([^;]*?),\s*|sleep\s*\(\s*)(\d[\d_]*)\s*\)/g;
const SENTINEL_DECLARATION = /\b(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*Symbol\s*\(/g;
const RESOLVED_IDENTIFIER = /\bresolve\s*\(\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\)/g;

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Sentinel names the scanned file declares as unique markers. */
function declaredSentinels(source) {
  return new Set([...source.matchAll(SENTINEL_DECLARATION)].map((match) => match[1]));
}

/** True when the scanned file compares the sentinel against a raced result. */
function comparesSentinel(source, sentinel) {
  const name = escapeRegExp(sentinel);
  return new RegExp(
    `(?:===|!==)\\s*${name}\\b`
    + `|\\b${name}\\s*(?:===|!==)`
    + `|\\b(?:notEqual|notStrictEqual|equal|strictEqual|toBe|toEqual|toStrictEqual)`
    + `\\s*\\([^)]*\\b${name}\\b`
  ).test(source);
}

/** True when the timer callback resolves one of the sentinels. */
function resolvesSentinel(callback, sentinels) {
  if (!callback) return false;
  return [...callback.matchAll(RESOLVED_IDENTIFIER)].some((match) => sentinels.has(match[1]));
}

/** Fixed waits that pace the test instead of bounding a failure. */
function forbiddenWaits(source) {
  const sentinels = new Set([...declaredSentinels(source)]
    .filter((sentinel) => comparesSentinel(source, sentinel)));
  return [...source.matchAll(FIXED_WAIT)]
    .filter((match) => Number(match[2].replaceAll("_", "")) >= FIXED_WAIT_MS)
    .filter((match) => !resolvesSentinel(match[1], sentinels));
}

describe("c2300 synchronization", () => {
  it("detects long sleeps", () => {
    expect(forbiddenWaits("setTimeout(resolve, 100); sleep(200)")).toHaveLength(2);
    expect(forbiddenWaits("setTimeout(resolve, 50)")).toHaveLength(0);
    expect(forbiddenWaits("setTimeout(\n  resolve,\n  1000\n)")).toHaveLength(1);
  });
  it("separates a bounded failure deadline from a synchronization wait", () => {
    // Positive: the watchdog idiom - a declared unique sentinel, a timer that
    // resolves it, and a comparison against the raced result.
    expect(forbiddenWaits(
      'const timeoutMarker = Symbol("abort-timeout");\n'
      + "timer = setTimeout(() => resolve(timeoutMarker), 200);\n"
      + 'assert.notEqual(observed, timeoutMarker, "the abort never settled");'
    )).toHaveLength(0);
    // Positive: the sentinel name is irrelevant, the structure is what counts.
    expect(forbiddenWaits(
      'const deadline = Symbol("deadline");\n'
      + "timer = setTimeout(() => resolve(deadline), 1_000);\n"
      + 'assert.notEqual(observed, deadline, "the turn never settled");'
    )).toHaveLength(0);
    // Negative: an undeclared identifier is not a sentinel.
    expect(forbiddenWaits(
      "timer = setTimeout(() => resolve(timeoutMarker), 200);\n"
      + 'assert.notEqual(observed, timeoutMarker, "the abort never settled");'
    )).toHaveLength(1);
    // Negative: a declared but never compared value is not a deadline marker.
    expect(forbiddenWaits(
      'const timeoutMarker = Symbol("abort-timeout");\n'
      + "timer = setTimeout(() => resolve(timeoutMarker), 200);"
    )).toHaveLength(1);
    // Negative: a plain value is not a unique marker.
    expect(forbiddenWaits(
      'const deadline = "deadline";\n'
      + "timer = setTimeout(() => resolve(deadline), 1_000);\n"
      + 'assert.notEqual(observed, deadline, "the turn never settled");'
    )).toHaveLength(1);
    // Negative: a pacing wait stays forbidden beside a declared sentinel.
    expect(forbiddenWaits(
      'const deadline = Symbol("deadline");\n'
      + "await sleep(500);\n"
      + 'assert.notEqual(observed, deadline, "the turn never settled");'
    )).toHaveLength(1);
  });
  for (const file of files) {
    it(`${file} avoids fixed synchronization sleeps and port`, () => {
      const source = readFileSync(fileURLToPath(new URL(file, import.meta.url)), "utf8");
      expect(forbiddenWaits(source)).toHaveLength(0);
      expect(source).not.toMatch(/\b20128\b/);
    });
  }
});
