import { describe, expect, it } from "vitest";
import { gitDiff } from "../../open-sse/rtk/filters/gitDiff.js";

const hint = "[full diff: rtk git diff --no-compact]";

describe("frozen #5133 git diff behavior", () => {
  it("keeps unified headers, adjacent context and UTF-8 while stopping at declared exhaustion", () => {
    expect(gitDiff("diff --git a/é.js b/é.js\n--- a/é.js\n+++ b/é.js\n@@ -1,3 +1,3 @@ fn\n before\n-old\n+新\n after\n+outside\n\\ No newline at end of file"))
      .toBe("\né.js\n@@ -1,3 +1,3 @@ fn\n before\n-old\n+新\n after\n  +1 -1");
  });

  it("charges combined columns to each parent and the result independently", () => {
    expect(gitDiff("diff --cc merge.js\n@@@ -1,2 -1,2 +1,2 @@@ fn\n- old-one\n -old-two\n++新\n  same\n++outside\ndiff --combined next.js\n@@@ -0,0 -0,0 +1 @@@\n++next"))
      .toBe("\nmerge.js\n@@@ -1,2 -1,2 +1,2 @@@ fn\n- old-one\n -old-two\n++新\n  same\n  +1 -2\n\nnext.js\n@@@ -0,0 -0,0 +1 @@@\n++next\n  +1 -0");
  });

  it.each([
    ["diff --git a/src/a.js b/src/a.js", "src/a.js"],
    ["diff --git src/a.js src/a.js", "src/a.js"],
    ["diff --git old/src/a.js new/src/a.js", "src/a.js"],
    ["diff --git a/old name b/new name", "new name"],
    ['diff --git "a/old" "b/new name"', "b/new name"],
    [String.raw`diff --git "a/\303\251.txt" "b/\303\251.txt"`, "é.txt"],
    [String.raw`diff --cc "dir/é\t\"\\.txt"`, 'dir/é\t"\\.txt'],
    [String.raw`diff --cc "bad\999.txt"`, String.raw`bad\999.txt`],
    ["diff --unknown path", "path"],
    ["diff --broken", "unknown"],
  ])("decodes the frozen path form %s", (header, path) => {
    expect(gitDiff(header)).toBe(`\n${path}`);
  });

  it("keeps only the last three leading context lines", () => {
    expect(gitDiff("diff --git a/x b/x\n@@ -1,5 +1,5 @@\n one\n two\n three\n four\n-old\n+new"))
      .toBe("\nx\n@@ -1,5 +1,5 @@\n two\n three\n four\n-old\n+new\n  +1 -1");
  });

  it("shares leading context budget across hunks without charging it to the output budget", () => {
    expect(gitDiff("diff --git a/x b/x\n@@ -1,2 +1,2 @@\n first\n-old\n+new\n@@ -5,2 +5,2 @@\n second\n-before\n+after", 10))
      .toBe("\nx\n@@ -1,2 +1,2 @@\n first\n-old\n+new\n@@ -5,2 +5,2 @@\n-before\n+after\n  +2 -2");
  });

  it("checks the source line budget after hunks but lets file headers continue", () => {
    expect(gitDiff("diff --git a/x b/x\ndiff --git a/y b/y\n@@ -0,0 +1,2 @@\n+a\n+b", 2))
      .toBe(`\nx\n\ny\n@@ -0,0 +1,2 @@\n\n... (more changes truncated)\n${hint}`);
  });

  it.each([
    ["-old\n+new", "1 deletion, 1 addition", "101 -1"],
    ["+new", "1 addition", "101 -0"],
    ["-old", "1 deletion", "100 -1"],
  ])("reports skipped signs for %s", (tail, note, totals) => {
    const kept = Array(100).fill("+x").join("\n");
    expect(gitDiff(`diff --git a/x b/x\n@@ -1,200 +1,200 @@\n${kept}\n${tail}`))
      .toBe(`\nx\n@@ -1,200 +1,200 @@\n${kept}\n  ... (${note} truncated)\n  +${totals}\n${hint}`);
  });

  it("counts trailing context against the hunk cap and flushes notes at the next file", () => {
    const kept = Array(99).fill("+x").join("\n");
    expect(gitDiff(`diff --git a/x b/x\n@@ -1,2 +1,101 @@\n${kept}\n same\n+last\ndiff --cc next`))
      .toBe(`\nx\n@@ -1,2 +1,101 @@\n${kept}\n same\n  ... (1 addition truncated)\n  +100 -0\n\nnext\n${hint}`);
  });

  it("rejects invalid counts and ignores unknown text outside a hunk", () => {
    expect(gitDiff("preamble\n@@ -1,no +1 @@\n+ignored\ndiff --git a/x b/x\n@@ -1,-1 +1 @@\n+ignored"))
      .toBe("\nx");
  });

  it("keeps the source unbounded-parent fallback for missing ranges", () => {
    expect(gitDiff("diff --git a/x b/x\n@@ +1 @@\n+one\n+two\ndiff --broken\n+outside"))
      .toBe("\nx\n@@ +1 @@\n+one\n+two\n  +2 -0\n\nunknown");
  });

  it("ignores newline annotations without consuming budgets", () => {
    expect(gitDiff("diff --git a/x b/x\n@@ -1 +1 @@\n-old\n\\ No newline at end of file\n+new\n+outside"))
      .toBe("\nx\n@@ -1 +1 @@\n-old\n+new\n  +1 -1");
  });
});
