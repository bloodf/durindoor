import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { compressMessages, formatRtkLog } from "../../open-sse/rtk/index.js";
import { gitDiff } from "../../open-sse/rtk/filters/gitDiff.js";
import { gitStatus } from "../../open-sse/rtk/filters/gitStatus.js";
import { grep } from "../../open-sse/rtk/filters/grep.js";
import { find } from "../../open-sse/rtk/filters/find.js";
import { dedupLog } from "../../open-sse/rtk/filters/dedupLog.js";
import { ls } from "../../open-sse/rtk/filters/ls.js";
import { tree } from "../../open-sse/rtk/filters/tree.js";
import { smartTruncate } from "../../open-sse/rtk/filters/smartTruncate.js";
import { readNumbered } from "../../open-sse/rtk/filters/readNumbered.js";
import { searchList } from "../../open-sse/rtk/filters/searchList.js";
import { gitLog } from "../../open-sse/rtk/filters/gitLog.js";
import { autoDetectFilter } from "../../open-sse/rtk/autodetect.js";
import { safeApply } from "../../open-sse/rtk/applyFilter.js";
import "../translator/registerAll.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";

import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";
function makeLongDiff() {
  const lines = ["diff --git a/foo.js b/foo.js", "index abc..def 100644", "--- a/foo.js", "+++ b/foo.js", "@@ -1,3 +1,200 @@"];
  for (let i = 0; i < 200; i++) lines.push(`+added line ${i} ${"x".repeat(20)}`);
  return lines.join("\n");
}

function makeGitStatus() {
  return [
    "On branch main",
    "Your branch is up to date with 'origin/main'.",
    "",
    "Changes not staged for commit:",
    "  (use \"git add <file>...\" to update what will be committed)",
    "\tmodified:   src/a.js",
    "\tmodified:   src/b.js",
    "\tnew file:   src/c.js",
    "\tdeleted:    src/old.js",
    "",
    "Untracked files:",
    "\tnotes.txt",
    "",
    "no changes added to commit"
  ].join("\n");
}

function makeGrepOutput() {
  const lines = [];
  for (let i = 1; i <= 40; i++) lines.push(`src/foo.js:${i}:const x${i} = "some value here with padding text padding text"`);
  for (let i = 1; i <= 10; i++) lines.push(`src/bar.js:${i}:const y${i} = "another value here with padding padding padding"`);
  return lines.join("\n");
}

function makeFindOutput() {
  const lines = [];
  for (let i = 0; i < 30; i++) lines.push(`./src/a/${i}.js`);
  for (let i = 0; i < 20; i++) lines.push(`./src/b/${i}.js`);
  for (let i = 0; i < 5; i++) lines.push(`./top${i}.md`);
  return lines.join("\n");
}

function makeGitLogOneline() {
  return [
    "abc1234 Add auth middleware",
    "def5678 Fix token refresh race",
    "fedcba9 Update docs",
  ].join("\n");
}

function makeGitLogDefault() {
  return [
    "commit abc1234def5678abc1234def5678abc1234def5",
    "Author: Dev One <dev1@example.com>",
    "Date:   Sun Jul 6 10:00:00 2026 +0700",
    "",
    "    Add auth middleware",
    "",
    "    More body detail should be dropped.",
    "    This is padding that consumes tokens.",
  ].join("\n");
}

function makeGitLogGraph() {
  return [
    "* abc1234 Add auth middleware",
    "| * def5678 Fix token refresh race",
    "|/",
    "* fedcba9 Update docs",
  ].join("\n");
}

function makeGitLogGraphDefault() {
  return [
    "*   commit abc1234def5678abc1234def5678abc1234def5",
    "|\\",
    "| * commit def5678abc1234def5678abc1234def5678abc1",
    "|/",
    "|",
    "* commit fedcba9abc1234fedcba9abc1234fedcba9abc1234",
    "Author: Dev One <dev1@example.com>",
    "Date:   Sun Jul 6 10:00:00 2026 +0700",
    "",
    "    Add auth middleware",
    ""
  ].join("\n");
}

function makeGitLogWithMerge() {
  return [
    "commit abc1234def5678abc1234def5678abc1234def5",
    "Merge: abc1234 def5678",
    "Author: Dev One <dev1@example.com>",
    "Date:   Sun Jul 6 10:00:00 2026 +0700",
    "",
    "    Merge branch 'feature'"
  ].join("\n");
}

function makeGitLogWithStats() {
  return [
    "commit abc1234def5678abc1234def5678abc1234def5",
    "Author: Dev One <dev1@example.com>",
    "Date:   Sun Jul 6 10:00:00 2026 +0700",
    "",
    "    Fix typo",
    "",
    " 2 files changed, 15 insertions(+), 3 deletions(-)"
  ].join("\n");
}

function makeGitLogWithEmbeddedDiff() {
  return [
    "commit abc1234def5678abc1234def5678abc1234def5",
    "Author: Dev One <dev1@example.com>",
    "Date:   Sun Jul 6 10:00:00 2026 +0700",
    "",
    "    Fix typo",
    "",
    "diff --git a/src/main.js b/src/main.js"
  ].join("\n");
}

function makeGitLogDecorated() {
  return [
    "commit abc1234def5678abc1234def5678abc1234def5 (HEAD -> main, origin/main)",
    "Author: Dev One <dev1@example.com>",
    "Date:   Sun Jul 6 10:00:00 2026 +0700",
    "",
    "    Add auth middleware",
    "",
    "    Body detail should be dropped."
  ].join("\n");
}

describe("gitLog filter", () => {
  it("compresses git log --oneline without losing commit subjects", () => {
    const input = makeGitLogOneline();
    const out = gitLog(input);
    expect(out).toContain("abc1234");
    expect(out).toContain("Add auth middleware");
    expect(out.length).toBeLessThanOrEqual(input.length);
  });

  it("keeps commit header, subject and short body in default git log", () => {
    const input = makeGitLogDefault();
    const out = gitLog(input);
    expect(out).toContain("commit abc1234def5678abc1234def5678abc1234def5");
    expect(out).toContain("Add auth middleware");
    expect(out).toContain("More body detail should be dropped.");
    expect(out.length).toBeLessThan(input.length);
    expect(out).toBe([
      "commit abc1234def5678abc1234def5678abc1234def5",
      "Author: Dev One <dev1@example.com>",
      "Date:   Sun Jul 6 10:00:00 2026 +0700",
      "  Add auth middleware",
      "  More body detail should be dropped.",
      "  This is padding that consumes tokens.",
    ].join("\n"));
  });

  it("keeps decorated commit headers and short body", () => {
    const input = makeGitLogDecorated();
    const out = gitLog(input);
    expect(out).toContain("commit abc1234def5678abc1234def5678abc1234def5 (HEAD -> main, origin/main)");
    expect(out).toContain("Add auth middleware");
    expect(out).toContain("Body detail should be dropped.");
    expect(out.length).toBeLessThan(input.length);
    expect(out).toBe([
      "commit abc1234def5678abc1234def5678abc1234def5 (HEAD -> main, origin/main)",
      "Author: Dev One <dev1@example.com>",
      "Date:   Sun Jul 6 10:00:00 2026 +0700",
      "  Add auth middleware",
      "  Body detail should be dropped.",
    ].join("\n"));
  });

  it("handles git log --parents commit headers", () => {
    const input = [
      "commit abc1234def5678abc1234def5678abc1234def5 def5678abc1234def5678abc1234def5678a",
      "Author: Dev One <dev1@example.com>",
      "Date:   Sun Jul 6 10:00:00 2026 +0700",
      "",
      "    Merge branch",
      "",
      "    Body detail should be dropped.",
      "    More body detail should be dropped.",
      "    Even more body detail should be dropped.",
      "    Padding body detail should be dropped.",
    ].join("\n");
    const out = gitLog(input);
    expect(out).toContain("commit abc1234def5678abc1234def5678abc1234def5 def5678abc1234def5678abc1234def5678a");
    expect(out).toContain("Merge branch");
    expect(out).not.toContain("Padding body detail should be dropped.");
    expect(out).toContain("[+1 lines omitted]");
    expect(out).toContain("Body detail should be dropped.");
    expect(out).toBe([
      "commit abc1234def5678abc1234def5678abc1234def5 def5678abc1234def5678abc1234def5678a",
      "Author: Dev One <dev1@example.com>",
      "Date:   Sun Jul 6 10:00:00 2026 +0700",
      "  Subject: Merge branch",
      "  Body detail should be dropped.",
      "  More body detail should be dropped.",
      "  Even more body detail should be dropped.",
      "  [+1 lines omitted]",
    ].join("\n"));
  });

  it("preserves git log --pretty=fuller metadata", () => {
    const input = [
      "commit abc1234def5678abc1234def5678abc1234def5",
      "Author:     Dev One <dev1@example.com>",
      "AuthorDate: Sun Jul 6 10:00:00 2026 +0700",
      "Commit:     Dev Two <dev2@example.com>",
      "CommitDate: Sun Jul 6 11:00:00 2026 +0700",
      "",
      "    Fix typo",
    ].join("\n");
    const out = gitLog(input);
    expect(out).toContain("AuthorDate:");
    expect(out).toContain("Commit:");
    expect(out).toContain("CommitDate:");
  });

  it("strips graph-only decoration but keeps commit subjects", () => {
    const input = makeGitLogGraph();
    const out = gitLog(input);
    expect(out).toContain("abc1234 Add auth middleware");
    expect(out).toContain("def5678 Fix token refresh race");
    expect(out).not.toContain("|/");
  });

  it("returns empty string for empty input", () => {
    expect(gitLog("")).toBe("");
  });

  it("returns empty string for null/undefined input", () => {
    expect(gitLog(null)).toBe("");
    expect(gitLog(undefined)).toBe("");
  });

  it("handles git log --graph without --oneline (graph-prefixed commit headers)", () => {
    const input = makeGitLogGraphDefault();
    const out = gitLog(input);
    expect(out).toContain("commit abc1234def5678abc1234def5678abc1234def5");
    expect(out).toContain("Add auth middleware");
    // graph decoration dropped, pure-graph branch connectors dropped
    expect(out).not.toContain("|\\");
    expect(out).not.toContain("|/");
  });

  it("drops merge commit line ('Merge: abc1234 def5678')", () => {
    const input = makeGitLogWithMerge();
    const out = gitLog(input);
    expect(out).toContain("commit abc1234def5678abc1234def5678abc1234def5");
    expect(out).toContain("Merge branch 'feature'");
    // "Merge:" line should be dropped (not in output)
    expect(out).not.toContain("Merge:");
  });

  it("keeps stat-summary lines verbatim", () => {
    const input = makeGitLogWithStats();
    const out = gitLog(input);
    expect(out).toContain("2 files changed, 15 insertions(+), 3 deletions(-)");
  });

  it("keeps graph-prefixed stat-summary lines", () => {
    const input = [
      "commit abc1234def5678abc1234def5678abc1234def5",
      "Author: Dev One <dev1@example.com>",
      "Date:   Sun Jul 6 10:00:00 2026 +0700",
      "",
      "    Fix typo",
      "|  4 files changed, 20 insertions(+), 2 deletions(-)",
    ].join("\n");
    const out = gitLog(input);
    expect(out).toContain("4 files changed, 20 insertions(+), 2 deletions(-)");
  });

  it("keeps git log --stat file-level rows", () => {
    const input = [
      "commit abc1234def5678abc1234def5678abc1234def5",
      "Author: Dev One <dev1@example.com>",
      "Date:   Sun Jul 6 10:00:00 2026 +0700",
      "",
      "    Fix typo",
      "",
      " src/main.js | 3 ++-",
      " assets/logo.png | Bin 0 -> 123 bytes",
      " 2 files changed, 2 insertions(+), 1 deletion(-)",
    ].join("\n");
    const out = gitLog(input);
    expect(out).toContain("src/main.js | 3 ++-");
    expect(out).toContain("assets/logo.png | Bin 0 -> 123 bytes");
    expect(out).toContain("2 files changed, 2 insertions(+), 1 deletion(-)");
  });

  it("keeps graph-prefixed git log --stat file-level rows", () => {
    const input = [
      "* commit abc1234def5678abc1234def5678abc1234def5",
      "| Author: Dev One <dev1@example.com>",
      "| Date:   Sun Jul 6 10:00:00 2026 +0700",
      "|",
      "|     Fix typo",
      "|",
      "|     verbose body line omitted by RTK",
      "|  src/main.js | 3 ++-",
      "|  1 file changed, 2 insertions(+), 1 deletion(-)",
    ].join("\n");
    const out = gitLog(input);
    expect(out).not.toBe(input);
    expect(out).toContain("src/main.js | 3 ++-");
    expect(out).toContain("1 file changed, 2 insertions(+), 1 deletion(-)");
    expect(out).toContain("verbose body line omitted by RTK");
    expect(out).toBe([
      "* commit abc1234def5678abc1234def5678abc1234def5",
      "| Author: Dev One <dev1@example.com>",
      "| Date:   Sun Jul 6 10:00:00 2026 +0700",
      "  Subject: Fix typo",
      "  verbose body line omitted by RTK",
      "  src/main.js | 3 ++-",
      "  1 file changed, 2 insertions(+), 1 deletion(-)",
    ].join("\n"));
  });

  it("keeps git log --numstat file-level rows", () => {
    const input = [
      "commit abc1234def5678abc1234def5678abc1234def5",
      "Author: Dev One <dev1@example.com>",
      "Date:   Sun Jul 6 10:00:00 2026 +0700",
      "",
      "    Fix typo",
      "",
      "4\t0\tsrc/main.js",
      "-\t-\tassets/logo.png",
    ].join("\n");
    const out = gitLog(input);
    expect(out).toContain("4\t0\tsrc/main.js");
    expect(out).toContain("-\t-\tassets/logo.png");
  });

  it("keeps git log --name-only file lists", () => {
    const input = [
      "commit abc1234def5678abc1234def5678abc1234def5",
      "Author: Dev One <dev1@example.com>",
      "Date:   Sun Jul 6 10:00:00 2026 +0700",
      "",
      "    Fix typo",
      "",
      "src/main.js",
      "README.md",
    ].join("\n");
    const out = gitLog(input);
    expect(out).toContain("src/main.js");
    expect(out).toContain("README.md");
  });

  it("keeps git log --name-status file lists", () => {
    const input = [
      "commit abc1234def5678abc1234def5678abc1234def5",
      "Author: Dev One <dev1@example.com>",
      "Date:   Sun Jul 6 10:00:00 2026 +0700",
      "",
      "    Fix typo",
      "",
      "M\tsrc/main.js",
      "A\tREADME.md",
    ].join("\n");
    const out = gitLog(input);
    expect(out).toContain("M\tsrc/main.js");
    expect(out).toContain("A\tREADME.md");
  });

  it("replaces embedded diff markers with '... diff body omitted'", () => {
    const input = makeGitLogWithEmbeddedDiff();
    const out = gitLog(input);
    expect(out).toContain("diff body omitted");
    // Original diff line replaced
    expect(out).not.toContain("diff --git a/src/main.js b/src/main.js");
  });

  it("truncates beyond maxCommits and reports skipped count", () => {
    // Generate 50 commit lines but cap at 20
    const lines = [];
    for (let i = 0; i < 50; i++) {
      lines.push(`commit ${String(i).padStart(40, "0")}`);
    }
    const input = lines.join("\n");
    const out = gitLog(input, 20);
    const outLines = out.split("\n").filter(l => l.length > 0);
    expect(outLines.length).toBeLessThanOrEqual(21); // 20 commits + optional skipped note
    expect(out).toContain("... (30 more commits)");
    expect(out).toBe([
      "commit 0000000000000000000000000000000000000000",
      "commit 0000000000000000000000000000000000000001",
      "commit 0000000000000000000000000000000000000002",
      "commit 0000000000000000000000000000000000000003",
      "commit 0000000000000000000000000000000000000004",
      "commit 0000000000000000000000000000000000000005",
      "commit 0000000000000000000000000000000000000006",
      "commit 0000000000000000000000000000000000000007",
      "commit 0000000000000000000000000000000000000008",
      "commit 0000000000000000000000000000000000000009",
      "commit 0000000000000000000000000000000000000010",
      "commit 0000000000000000000000000000000000000011",
      "commit 0000000000000000000000000000000000000012",
      "commit 0000000000000000000000000000000000000013",
      "commit 0000000000000000000000000000000000000014",
      "commit 0000000000000000000000000000000000000015",
      "commit 0000000000000000000000000000000000000016",
      "commit 0000000000000000000000000000000000000017",
      "commit 0000000000000000000000000000000000000018",
      "commit 0000000000000000000000000000000000000019",
      "... (30 more commits)",
    ].join("\n"));
  });

  it("preserves input when compressed output inflates", () => {
    // Input shorter than output would be — e.g. tiny log
    const input = "abc\ndef";
    const out = gitLog(input, 10);
    expect(out).toBe(input);
  });
});

// The original RTK module exposed a global `setRtkEnabled` toggle
// that wrapped the entire compressMessages call. The rebrand removed
// the global toggle — enabled is now passed per-call to
// compressMessages. The "flag" describe now exercises the per-call
// switch rather than a process-wide one.
describe("RTK flag", () => {
  it("disabled: returns null when enabled=false", () => {
    const out = compressMessages({ messages: [{ role: "user", content: "x" }] }, false);
    expect(out).toBeNull();
  });

  it("enabled: returns stats when enabled=true and body has content", () => {
    const out = compressMessages({ messages: [{ role: "user", content: makeLongDiff() }] }, true);
    expect(out).not.toBeNull();
    expect(out).toHaveProperty("bytesBefore");
  });
});

describe("RTK filters", () => {
  it("gitDiff truncates hunks beyond 100 lines and preserves file header", () => {
    const input = makeLongDiff();
    const out = gitDiff(input, 500);
    expect(out).toContain("foo.js");
    expect(out).toContain("  ... (100 additions truncated)");
    expect(out.length).toBeLessThan(input.length);
  });

  it("gitStatus preserves plain sections and removes Git hints", () => {
    const input = makeGitStatus();
    const out = gitStatus(input);
    expect(out).toContain("On branch main");
    expect(out).toContain("Changes not staged for commit:");
    expect(out).toContain("\tmodified:   src/a.js");
    expect(out).toContain("\tnotes.txt");
    expect(out).not.toContain('(use "git add');
    expect(out).toContain("src/a.js");
    expect(out.length).toBeLessThan(input.length);
    expect(out).toBe([
      "On branch main",
      "Your branch is up to date with 'origin/main'.",
      "Changes not staged for commit:",
      "\tmodified:   src/a.js",
      "\tmodified:   src/b.js",
      "\tnew file:   src/c.js",
      "\tdeleted:    src/old.js",
      "Untracked files:",
      "\tnotes.txt",
      "no changes added to commit",
    ].join("\n"));
  });

  it("grep groups matches by file and caps per-file lines (Rust format)", () => {
    const input = makeGrepOutput();
    const out = grep(input);
    expect(out).toContain("50 matches in 2F:");
    expect(out).toContain("[file] src/foo.js (40):");
    expect(out).toContain("[file] src/bar.js (10):");
    expect(out).toMatch(/\+\d+/); // overflow marker
    expect(out.length).toBeLessThan(input.length);
  });

  it("find groups paths by parent dir, shows basenames (Rust format)", () => {
    const input = makeFindOutput();
    const out = find(input);
    expect(out).toContain("55 files in 3 dirs:");
    expect(out).toContain("./src/a/  (30)");
    expect(out).toContain("./src/b/  (20)");
    expect(out).toContain("./  (5)");
    expect(out.length).toBeLessThan(input.length);
  });

  it("dedupLog counts adjacent runs of at least three", () => {
    const input = Array(20).fill("repeated log line A").join("\n") + "\nunique\n" + Array(10).fill("another dup").join("\n");
    const out = dedupLog(input);
    expect(out).toContain("repeated log line A");
    expect(out).toBe("repeated log line A\n[x20]\nunique\nanother dup\n[x10]");
    expect(out.split("\n")).toEqual(["repeated log line A", "[x20]", "unique", "another dup", "[x10]"]);
    expect(out.length).toBeLessThan(input.length);
  });
});

describe("autoDetectFilter", () => {
  it("detects git diff", () => {
    expect(autoDetectFilter("diff --git a/x b/x\n@@ -1 +1 @@\n+a").filterName).toBe("git-diff");
  });
  it("detects git status", () => {
    expect(autoDetectFilter("On branch main\n  modified:   x.js\n").filterName).toBe("git-status");
  });
  it("detects grep", () => {
    expect(autoDetectFilter("a.js:1:hello\nb.js:2:world\nc.js:3:foo").filterName).toBe("grep");
  });
  it("detects find", () => {
    expect(autoDetectFilter("./a/b.js\n./a/c.js\n./a/d.js").filterName).toBe("find");
  });
  it("detects git log via commit header", () => {
    expect(autoDetectFilter(makeGitLogDefault()).filterName).toBe("git-log");
  });
  it("detects decorated git log commit headers", () => {
    expect(autoDetectFilter(makeGitLogDecorated()).filterName).toBe("git-log");
  });
  it("detects git log --oneline", () => {
    expect(autoDetectFilter(makeGitLogOneline()).filterName).toBe("git-log");
  });
  it("does not treat date-prefixed logs as git log --oneline", () => {
    const input = [
      "20260706 INFO event started",
      "20260706 INFO event continued",
      "20260706 INFO event finished",
      "20260706 INFO event archived",
      "20260706 INFO event flushed",
    ].join("\n");
    expect(autoDetectFilter(input).filterName).toBe("dedup-log");
  });
  it("does not treat a single hex request id as git log --oneline", () => {
    const input = [
      "a1b2c3d INFO request failed",
      "next log line",
      "another log line",
      "more log line",
      "final log line",
    ].join("\n");
    expect(autoDetectFilter(input).filterName).toBe("dedup-log");
  });
  it("falls back to dedupLog for generic text", () => {
    const txt = "line1\nline2\nline3\nline4\nline5\nline6\n";
    expect(autoDetectFilter(txt).filterName).toBe("dedup-log");
  });
});

describe("RTK filters (extras)", () => {
  it("ls: compact_ls strips perms/owner, keeps name + size", () => {
    const input = [
      "total 48",
      "drwxr-xr-x  2 user staff   64 Jan  1 12:00 .",
      "drwxr-xr-x  2 user staff   64 Jan  1 12:00 ..",
      "drwxr-xr-x  2 user staff   64 Jan  1 12:00 src",
      "-rw-r--r--  1 user staff 1234 Jan  1 12:00 Cargo.toml",
      "-rw-r--r--  1 user staff 5678 Jan  1 12:00 README.md"
    ].join("\n");
    const out = ls(input);
    expect(out).toContain("src/");
    expect(out).toContain("Cargo.toml");
    expect(out).toContain("1.2K");
    expect(out).toContain("5.5K");
    expect(out).not.toContain("drwx");
    expect(out).toBe("src/\nCargo.toml  1.2K\nREADME.md  5.5K");
    expect(out).not.toContain("Summary:");
    expect(out.endsWith("\n")).toBe(false);
  });

  it("ls: filters noise dirs", () => {
    const input = [
      "total 8",
      "drwxr-xr-x  2 user staff 64 Jan  1 12:00 node_modules",
      "drwxr-xr-x  2 user staff 64 Jan  1 12:00 .git",
      "drwxr-xr-x  2 user staff 64 Jan  1 12:00 src",
      "-rw-r--r--  1 user staff 100 Jan  1 12:00 main.js"
    ].join("\n");
    const out = ls(input);
    expect(out).not.toContain("node_modules");
    expect(out).not.toContain(".git");
    expect(out).toContain("src/");
    expect(out).toContain("main.js");
  });

  it("tree: removes summary, keeps structure", () => {
    const input = ".\n├── src\n│   └── main.rs\n└── Cargo.toml\n\n2 directories, 3 files\n";
    const out = tree(input);
    expect(out).not.toContain("directories");
    expect(out).toContain("├──");
    expect(out).toContain("main.rs");
  });

  it("smartTruncate: keeps a soft head and counts omitted ordinary lines", () => {
    const input = Array.from({ length: 400 }, (_, i) => `line ${i}`).join("\n");
    const out = smartTruncate(input);
    expect(out).toContain("line 0");
    expect(out).not.toContain("line 399");
    expect(out).toBe(Array.from({ length: 150 }, (_, i) => `line ${i}`).join("\n") + "\n[250 more lines]");
    expect(out.split("\n")).toHaveLength(151);
    expect(out).toContain("line 149\n[250 more lines]");
    expect(out.length).toBeLessThan(input.length);
  });

  it("smartTruncate: passes through small input", () => {
    const input = Array.from({ length: 10 }, (_, i) => `line ${i}`).join("\n");
    expect(smartTruncate(input)).toBe(input);
  });

  it("readNumbered: compacts very long line-numbered dump", () => {
    const lines = [];
    for (let i = 1; i <= 400; i++) lines.push(`  ${i}|content ${i}`);
    const input = lines.join("\n");
    const out = readNumbered(input);
    expect(out).toContain("1|content 1");
    expect(out).toContain("400|content 400");
    expect(out).toContain("lines truncated");
    expect(out.length).toBeLessThan(input.length);
  });

  it("searchList: groups Cursor Glob output by parent dir", () => {
    const paths = [];
    for (let i = 0; i < 30; i++) paths.push(`- src/a/f${i}.js`);
    for (let i = 0; i < 10; i++) paths.push(`- src/b/g${i}.js`);
    const input = [
      "Result of search in '/Users/x' (total 40 files):",
      ...paths
    ].join("\n");
    const out = searchList(input);
    expect(out).toContain("Result of search in");
    expect(out).toContain("40 files in 2 dirs:");
    expect(out).toContain("src/a/ (30):");
    expect(out).toContain("src/b/ (10):");
    expect(out).toMatch(/\+\d+/);
    expect(out.length).toBeLessThan(input.length);
  });
});

describe("autoDetectFilter (extras)", () => {
  it("detects tree via box-drawing glyphs", () => {
    expect(autoDetectFilter(".\n├── src\n│   └── main.rs\n└── Cargo.toml\n").filterName).toBe("tree");
  });
  it("detects ls via total + perms rows", () => {
    const input = [
      "total 48",
      "drwxr-xr-x  2 user staff   64 Jan  1 12:00 src",
      "-rw-r--r--  1 user staff 1234 Jan  1 12:00 main.js",
      "-rw-r--r--  1 user staff 5678 Jan  1 12:00 README.md"
    ].join("\n");
    expect(autoDetectFilter(input).filterName).toBe("ls");
  });
  it("detects Cursor search list", () => {
    const input = "Result of search in '/x' (total 3 files):\n- a/b.js\n- a/c.js\n- a/d.js";
    expect(autoDetectFilter(input).filterName).toBe("search-list");
  });
});

describe("safeApply", () => {
  it("returns input if filter throws", () => {
    const out = safeApply(() => { throw new Error("boom"); }, "hello");
    expect(out).toBe("hello");
  });
  it("returns input if filter returns non-string", () => {
    const out = safeApply(() => 42, "hello");
    expect(out).toBe("hello");
  });
});

// Per the upstream rebrand (PR #7), `compressMessages` takes `enabled`
// as a per-call parameter rather than reading a global toggle. The
// `enabled: false` test asserts the no-op path explicitly.
describe("compressMessages (disabled)", () => {
  it("returns null when disabled", () => {
    const body = { messages: [{ role: "tool", tool_call_id: "x", content: makeLongDiff() }] };
    expect(compressMessages(body, false)).toBeNull();
  });
});

describe("compressMessages (enabled)", () => {
  it("compresses OpenAI tool message (string content)", () => {
    const big = makeLongDiff();
    const body = { messages: [{ role: "tool", tool_call_id: "call_1", content: big }] };
    const stats = compressMessages(body, true);
    expect(stats.hits.length).toBeGreaterThan(0);
    expect(body.messages[0].content.length).toBeLessThan(big.length);
    expect(stats.bytesBefore).toBeGreaterThan(stats.bytesAfter);
  });

  it("compresses Claude string-form tool_result", () => {
    const big = makeLongDiff();
    const body = {
      messages: [{
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "toolu_1", content: big }]
      }]
    };
    const stats = compressMessages(body, true);
    expect(stats.hits.length).toBeGreaterThan(0);
    expect(body.messages[0].content[0].content.length).toBeLessThan(big.length);
  });

  it("compresses Claude array-form tool_result text parts", () => {
    const big = makeLongDiff();
    const body = {
      messages: [{
        role: "user",
        content: [{
          type: "tool_result",
          tool_use_id: "toolu_1",
          content: [{ type: "text", text: big }, { type: "text", text: "unchanged short" }]
        }]
      }]
    };
    const stats = compressMessages(body, true);
    expect(stats.hits.length).toBeGreaterThan(0);
    expect(body.messages[0].content[0].content[0].text.length).toBeLessThan(big.length);
    // short part unchanged
    expect(body.messages[0].content[0].content[1].text).toBe("unchanged short");
  });

  it("skips is_error tool_result", () => {
    const big = makeLongDiff();
    const body = {
      messages: [{
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "toolu_1", content: big, is_error: true }]
      }]
    };
    const stats = compressMessages(body, true);
    expect(stats.hits.length).toBe(0);
    expect(body.messages[0].content[0].content).toBe(big);
  });

  it("skips OpenAI tool message flagged is_error:true (string and array forms)", () => {
    const big = makeLongDiff();
    const body = {
      messages: [
        { role: "tool", tool_call_id: "e1", is_error: true, content: big },
        { role: "tool", tool_call_id: "e2", is_error: true, content: [{ type: "text", text: big }] },
      ]
    };
    const stats = compressMessages(body, true);
    expect(stats.hits.length).toBe(0);
    expect(body.messages[0].content).toBe(big);
    expect(body.messages[1].content[0].text).toBe(big);
  });

  it("preserves bridged failure content through spread clones while compressing success", () => {
    const big = makeLongDiff();
    const translated = translateRequest(FORMATS.CLAUDE, FORMATS.OPENAI, "m", {
      messages: [
        { role: "assistant", content: ["error", "success"].map((id) => ({ type: "tool_use", id, name: "run", input: {} })) },
        { role: "user", content: [
          { type: "tool_result", tool_use_id: "error", is_error: true, content: big },
          { type: "tool_result", tool_use_id: "success", content: big },
        ] },
      ],
    }, false);
    const body = { ...translated, messages: translated.messages.map((message) => ({ ...message })) };
    compressMessages(body, true);
    const failed = body.messages.find((message) => message.tool_call_id === "error");
    const success = body.messages.find((message) => message.tool_call_id === "success");
    expect(failed.content).toBe(big);
    expect(success.content).not.toBe(big);
    expect(success.content).toContain("foo.js");
    const native = translateRequest(FORMATS.OPENAI, FORMATS.CLAUDE, "m", body, false);
    const results = native.messages.flatMap((message) => Array.isArray(message.content) ? message.content : [])
      .filter((block) => block.type === "tool_result");
    expect(results.find((block) => block.tool_use_id === "error")).toMatchObject({ is_error: true, content: big });
  });

  it("still compresses OpenAI tool message with is_error:false", () => {
    const big = makeLongDiff();
    const body = { messages: [{ role: "tool", tool_call_id: "ok", is_error: false, content: big }] };
    const stats = compressMessages(body, true);
    expect(stats.hits.length).toBeGreaterThan(0);
    expect(body.messages[0].content.length).toBeLessThan(big.length);
  });

  it("skips below MIN_COMPRESS_SIZE (<500 bytes)", () => {
    const small = "diff --git a/x b/x\n@@ -1 +1 @@\n+a";
    const body = { messages: [{ role: "tool", tool_call_id: "x", content: small }] };
    const stats = compressMessages(body, true);
    expect(stats.hits.length).toBe(0);
    expect(body.messages[0].content).toBe(small);
  });

  it("never produces empty content (R14 guard)", () => {
    const input = "a".repeat(1000);
    const body = { messages: [{ role: "tool", tool_call_id: "x", content: input }] };
    compressMessages(body, true);
    expect(body.messages[0].content.length).toBeGreaterThan(0);
  });

  it("skips when body has no messages", () => {
    expect(compressMessages({}, true)).toBeNull();
    expect(compressMessages({ messages: null }, true)).toBeNull();
  });

  it("handles mix of messages without crashing", () => {
    const body = {
      messages: [
        { role: "system", content: "you are" },
        { role: "user", content: "hi" },
        { role: "assistant", content: null, tool_calls: [{ id: "c1", function: { name: "x", arguments: "{}" } }] },
        { role: "tool", tool_call_id: "c1", content: makeGrepOutput() },
        { role: "user", content: [{ type: "text", text: "next" }] }
      ]
    };
    const stats = compressMessages(body, true);
    expect(stats).not.toBeNull();
    expect(stats.hits.length).toBeGreaterThan(0);
  });
});

describe("formatRtkLog", () => {
  it("returns null when no hits", () => {
    expect(formatRtkLog({ bytesBefore: 0, bytesAfter: 0, hits: [] })).toBeNull();
  });
  it("formats savings line with percentage", () => {
    const line = formatRtkLog({ bytesBefore: 1000, bytesAfter: 400, hits: [{ filter: "git-diff" }] });
    expect(line).toContain("saved 600B");
    expect(line).toContain("60.0%");
    expect(line).toContain("git-diff");
  });
});

// Port of decolua/9router #2562 — aggregate Token Saver persistence + stats.
// Nested describe carries its own DB setup/teardown so the pure-filter tests
// above are untouched. Local Date constructors throughout: the repo keys rows
// by local calendar date, keeping the tests timezone-independent.
// Each test boots a fresh temp SQLite DB and runs the full migration chain;
// under parallel-agent machine load a single boot can exceed the 5s default,
// so the suite gets a 20s per-test/hook timeout (margin, not a logic change).
describe("token-saver aggregate repo (port of 9router #2562)", { timeout: 20000 }, () => {
  let tempDir;
  let originalDataDir;
  let originalHome;

  beforeEach(() => {
    originalDataDir = process.env.DATA_DIR;
    originalHome = process.env.HOME;
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-token-saver-"));
    process.env.DATA_DIR = path.join(tempDir, "data");
    process.env.HOME = path.join(tempDir, "home");
    fs.mkdirSync(process.env.HOME, { recursive: true });
    delete global._dbAdapter;
    vi.resetModules();
  });

  afterEach(async () => {
    await disposeLoadedRequestDetailsRepo();
    try { global._dbAdapter?.instance?.close?.(); } catch {}
    delete global._dbAdapter;
    delete global._statsEmitTimers;
    if (originalDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = originalDataDir;
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  async function loadRepo() {
    await import("@/lib/db/index.js"); // run migrations / schema bootstrap
    return await import("@/lib/db/repos/usageRepo.js");
  }

  async function readRows() {
    const { getAdapter } = await import("@/lib/db/driver.js");
    const db = await getAdapter();
    return db.all(`SELECT timestamp, dateKey, data FROM tokenSaverEvents ORDER BY id`);
  }

  it("stores only the canonical normalized event (no raw diagnostics/URLs)", async () => {
    const { recordTokenSaverEvent } = await loadRepo();
    await recordTokenSaverEvent({
      rtk: { bytesSaved: 120, hits: 1, requestsWithHits: 1, requestsObserved: 1 },
      headroom: {
        state: "skipped",
        diagnostic: "https://evil.internal:9443/proxy unexpected error details leak",
        tokensSaved: -50, // garbage must be clamped by the normalizer
        injected: "arbitrary-field",
      },
      pxpipe: { tokensSavedEst: 10, applied: 1, imageCount: 2 },
    }, new Date(2026, 6, 14, 10));

    const rows = await readRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].data).not.toContain("evil.internal");
    expect(rows[0].data).not.toContain("injected");
    const data = JSON.parse(rows[0].data);
    expect(data.rtk.bytesSaved).toBe(120);
    expect(data.headroom.state).toBe("skipped");
    expect(data.headroom.tokensSaved).toBe(0); // clamped
  });

  it("rejects events with invalid timestamps (no misdated rows)", async () => {
    const { recordTokenSaverEvent } = await loadRepo();
    await recordTokenSaverEvent({ rtk: { bytesSaved: 1 } }, new Date("not-a-date"));
    expect(await readRows()).toHaveLength(0);
  });

  it("serializes concurrent persists without losing rows", async () => {
    const { recordTokenSaverEvent } = await loadRepo();
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        recordTokenSaverEvent({ rtk: { bytesSaved: i } }, new Date(2026, 6, 14, 10))
      )
    );
    expect(await readRows()).toHaveLength(20);
  });

  async function seed(repo) {
    const mk = (d, ev) => repo.recordTokenSaverEvent(ev, d);
    await mk(new Date(2026, 6, 13, 9),  { rtk: { bytesSaved: 100, hits: 1, requestsWithHits: 1, requestsObserved: 1 }, headroom: { state: "compressed", tokensSaved: 40, bodyBytesBefore: 500, bodyBytesAfter: 300 } });
    await mk(new Date(2026, 6, 13, 18), { rtk: { bytesSaved: 60, hits: 1, requestsWithHits: 1, requestsObserved: 1 } });
    await mk(new Date(2026, 6, 14, 8),  { rtk: { bytesSaved: 20, hits: 1, requestsWithHits: 1, requestsObserved: 1 }, headroom: { state: "skipped", diagnostic: "missing-proxy-url" }, pxpipe: { tokensSavedEst: 15, applied: 1, imageCount: 1 } });
    await mk(new Date(2026, 6, 15, 0),  { rtk: { bytesSaved: 999, requestsObserved: 1 } }); // future
    await mk(new Date(2026, 5, 1, 0),   { rtk: { bytesSaved: 7, requestsObserved: 1 } }); // far past
  }

  it("throws RangeError on an invalid period", async () => {
    const { getTokenSaverStats } = await loadRepo();
    await expect(getTokenSaverStats("nonsense")).rejects.toBeInstanceOf(RangeError);
  });

  it("aggregates multi-source rows and derives contiguous dailyPoints", async () => {
    const repo = await loadRepo();
    await seed(repo);
    const stats = await repo.getTokenSaverStats("7d", new Date(2026, 6, 14, 12));

    // Future row (07-15) excluded from a bounded window.
    expect(stats.requestsObserved).toBe(3);
    expect(stats.rtk.bytesSaved).toBe(180);
    // actual = RTK bytes + non-negative Headroom body shrink only.
    expect(stats.totals.actualBytesSaved).toBe(180 + 200);
    expect(stats.headroom.compressed).toBe(1);
    expect(stats.headroom.tokensSaved).toBe(40);
    expect(stats.headroom.skipReasons["missing-proxy-url"]).toBe(1);
    // pxpipe stays a separate estimate.
    expect(stats.pxpipe.tokensSavedEst).toBe(15);

    // 7d window zero-filled from cutoff (07-08) through today (07-14).
    expect(stats.dailyPoints.map((p) => p.dateKey)).toEqual([
      "2026-07-08", "2026-07-09", "2026-07-10", "2026-07-11",
      "2026-07-12", "2026-07-13", "2026-07-14",
    ]);
    const byKey = Object.fromEntries(stats.dailyPoints.map((p) => [p.dateKey, p]));
    expect(byKey["2026-07-13"].actualBytesSaved).toBe(100 + 60 + 200);
    expect(byKey["2026-07-14"].actualBytesSaved).toBe(20);
    expect(byKey["2026-07-10"].actualBytesSaved).toBe(0);
  });

  it("today window covers only today; 24h is a fixed 2-day window", async () => {
    const repo = await loadRepo();
    await seed(repo);
    const now = new Date(2026, 6, 14, 12);
    const today = await repo.getTokenSaverStats("today", now);
    expect(today.dailyPoints.map((p) => p.dateKey)).toEqual(["2026-07-14"]);
    expect(today.rtk.bytesSaved).toBe(20);

    const last24 = await repo.getTokenSaverStats("24h", now);
    expect(last24.dailyPoints.map((p) => p.dateKey)).toEqual(["2026-07-13", "2026-07-14"]);
  });

  it("all window returns observed keys only (excludes future rows)", async () => {
    const repo = await loadRepo();
    await seed(repo);
    const stats = await repo.getTokenSaverStats("all", new Date(2026, 6, 14, 12));
    expect(stats.dailyPoints.map((p) => p.dateKey)).toEqual(["2026-06-01", "2026-07-13", "2026-07-14"]);
    expect(stats.rtk.bytesSaved).toBe(100 + 60 + 20 + 7);
  });

  it("never counts Headroom savings on skipped/disabled (positive deltas zeroed)", async () => {
    const { recordTokenSaverEvent, getTokenSaverStats } = await loadRepo();
    const now = new Date(2026, 6, 14, 12);
    // Malformed: skipped/disabled events claiming positive savings must persist
    // with zeroed Headroom deltas — a skip is observed, never saved.
    await recordTokenSaverEvent({
      headroom: { state: "skipped", tokensSaved: 500, tokensBefore: 1000, tokensAfter: 500, bodyBytesBefore: 900, bodyBytesAfter: 400, phantomSavings: true, diagnostic: "timeout" },
    }, now);
    await recordTokenSaverEvent({
      headroom: { state: "disabled", tokensSaved: 300, bodyBytesBefore: 800, bodyBytesAfter: 200 },
    }, now);
    await recordTokenSaverEvent({
      headroom: { state: "compressed", tokensSaved: 40, bodyBytesBefore: 500, bodyBytesAfter: 300 },
    }, now);

    const rows = await readRows();
    expect(JSON.parse(rows[0].data).headroom.tokensSaved).toBe(0);
    expect(JSON.parse(rows[0].data).headroom.bodyBytesBefore).toBe(0);
    expect(JSON.parse(rows[0].data).headroom.phantomSavings).toBe(0);
    expect(JSON.parse(rows[1].data).headroom.tokensSaved).toBe(0);

    const stats = await getTokenSaverStats("today", now);
    expect(stats.headroom.skipped).toBe(1);
    expect(stats.headroom.disabled).toBe(1);
    expect(stats.headroom.compressed).toBe(1);
    expect(stats.headroom.tokensSaved).toBe(40); // only the compressed event
    expect(stats.headroom.skipReasons.timeout).toBe(1);
    expect(stats.totals.actualBytesSaved).toBe(200); // only compressed body shrink
  });

  it("returns a zeroed aggregate with empty dailyPoints when no rows exist", async () => {
    const repo = await loadRepo();
    const stats = await repo.getTokenSaverStats("30d", new Date(2026, 6, 14, 12));
    expect(stats.requestsObserved).toBe(0);
    expect(stats.totals.actualBytesSaved).toBe(0);
    expect(stats.dailyPoints.every((p) => p.actualBytesSaved === 0)).toBe(true);
  });
});
