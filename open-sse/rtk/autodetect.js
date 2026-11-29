// Port of auto_detect_filter (rtk/src/cmds/system/pipe_cmd.rs:132-188) + JS extras
// Detection order: git-diff-vs-log disambiguation → git-status → build-output → grep → find → tree → ls → search-list
//                  → read-numbered → dedup-log → smart-truncate → null
import { DETECT_WINDOW, GREP_MIN_HIT_RATIO, READ_NUMBERED_MIN_HIT_RATIO, READ_NUMBERED_MIN_LINES, SMART_TRUNCATE_MIN_LINES } from "./constants.js";
import { gitDiff } from "./filters/gitDiff.js";
import { gitStatus } from "./filters/gitStatus.js";
import { gitLog } from "./filters/gitLog.js";
import { buildOutput } from "./filters/buildOutput.js";
import { grep, parseGrepLine } from "./filters/grep.js";
import { find } from "./filters/find.js";
import { dedupLog } from "./filters/dedupLog.js";
import { ls } from "./filters/ls.js";
import { tree } from "./filters/tree.js";
import { smartTruncate } from "./filters/smartTruncate.js";
import { readNumbered, READ_NUMBERED_LINE_RE } from "./filters/readNumbered.js";
import { searchList, SEARCH_LIST_HEADER_RE } from "./filters/searchList.js";

import { tsc, isTscOutput } from "./filters/tsc.js";
import { vitest, isVitestOutput } from "./filters/vitest.js";
import { phpunit, isPhpunitOutput } from "./filters/phpunit.js";

// Unified and combined headers share the existing first-match log/diff ordering.
const RE_GIT_DIFF = /^diff --(git|cc|combined) /m;
const RE_GIT_DIFF_HUNK = /^@@ /m;
const RE_GIT_DIFF_HUNK_COMBINED = /^@@@ /m;
const RE_GIT_STATUS = /^On branch |^nothing to commit|^Changes (not |to be )|^Untracked files:/m;
const RE_GIT_LOG = /^(?:commit [0-9a-f]{7,40}(?:\s+[0-9a-f]{7,40})*(?:\s+\(.+\))?|[*|/\\][*|/\\ ]*commit [0-9a-f]{7,40}(?:\s+[0-9a-f]{7,40})*(?:\s+\(.+\))?)$/m;
const RE_GIT_LOG_ONELINE = /^(?:(?=[0-9a-f]{7,40}\s)(?=[0-9a-f]*[a-f][0-9a-f]*\s)[0-9a-f]{7,40}\s+\S|[*|/\\][*|/\\ ]*(?=[0-9a-f]{7,40}\s)(?=[0-9a-f]*[a-f][0-9a-f]*\s)[0-9a-f]{7,40}\s+\S)/m;
const RE_PORCELAIN = /^[ MADRCU?!][ MADRCU?!] \S/m;
const RE_BUILD_OUTPUT = /^(npm (warn|error|ERR!)|yarn (warn|error)|\s*Compiling\s+\S+|\s*Downloading\s+\S+|added \d+ package|\[ERROR\]|BUILD (SUCCESS|FAILED)|\s*Finished\s+|Successfully (installed|built))/im;
// A lone "Error:" line also opens ordinary documents; the build filter deletes
// unrecognized lines, so this weak signal needs a second hit.
const RE_BUILD_ERROR = /^ERROR:/im;
const RE_TREE_GLYPH = /[├└]──|│  /;
const RE_LS_ROW = /^[-dlbcps][rwx-]{9}/m;
const RE_LS_TOTAL = /^total \d+$/m;

export function autoDetectFilter(text) {
  // Rust: floor_char_boundary to avoid UTF-8 split — JS .slice() by char is safe
  const head = text.length > DETECT_WINDOW ? text.slice(0, DETECT_WINDOW) : text;

  const gitLogIndex = gitLogDetectionIndex(head);
  const gitDiffIndex = firstMatchIndex(head, RE_GIT_DIFF, RE_GIT_DIFF_HUNK, RE_GIT_DIFF_HUNK_COMBINED);
  if (gitDiffIndex !== -1 && (gitLogIndex === -1 || gitDiffIndex < gitLogIndex)) return gitDiff;
  if (gitLogIndex !== -1) return gitLog;
  if (RE_GIT_STATUS.test(head)) return gitStatus;

  if (isTscOutput(text)) return tsc;
  if (isVitestOutput(text)) return vitest;
  if (isPhpunitOutput(text)) return phpunit;

  // Build output BEFORE porcelain check: prevents cargo "Compiling" misdetection as git-status
  if (RE_BUILD_OUTPUT.test(head) || countMatches(head, RE_BUILD_ERROR) >= 2) return buildOutput;

  if (isMostlyPorcelain(head)) return gitStatus;

  const lines = head.split("\n");
  const nonEmpty = lines.filter(l => l.trim().length > 0);

  // Grep rule: a clear majority of non-empty lines must be real
  // "path:line:content" hits. The old ANY-of-first-5 rule matched timestamped
  // log lines ("2026-11-10 12:30:45 INFO ...") and let the grep filter delete
  // every line that was not shaped like a hit.
  if (nonEmpty.length > 0) {
    const grepHits = nonEmpty.filter((line) => parseGrepLine(line) !== null).length;
    if (grepHits / nonEmpty.length >= GREP_MIN_HIT_RATIO) return grep;
  }

  // Rust find rule: ALL non-empty lines path-like (no ':'), >=3 lines
  if (nonEmpty.length >= 3 && nonEmpty.every(isPathLike)) return find;

  // Tree: contains box-drawing glyphs typical of `tree` command
  if (RE_TREE_GLYPH.test(head)) return tree;

  // ls -la: has "total N" header or >=3 rows starting with perms string
  if (RE_LS_TOTAL.test(head) || countMatches(head, RE_LS_ROW) >= 3) return ls;

  // Cursor Glob search list header
  if (SEARCH_LIST_HEADER_RE.test(head)) return searchList;

  // Line-numbered file dump ("  N|content") — fire only if many lines match
  if (lines.length >= READ_NUMBERED_MIN_LINES && isLineNumbered(lines)) {
    return readNumbered;
  }

  // Fallback: dedupLog for generic multi-line noise with duplicates
  if (nonEmpty.length >= 5) return dedupLog;

  // Last resort: big blob with no structure — smart truncate
  if (text.split("\n").length >= SMART_TRUNCATE_MIN_LINES) return smartTruncate;

  return null;
}

function isPathLike(line) {
  const t = line.trim();
  if (t.length === 0) return false;
  // A drive-letter prefix (e.g. "C:\Users\me" or "C:/Users/me") marks a
  // Windows absolute path, so treat the whole line as path-like. Trailing
  // colons (e.g. "C:\path\file.js:10") are tolerated, matching grep-style
  // suffixes on Windows dumps.
  if (/^[A-Za-z]:[\\/]/.test(t)) return true;
  if (t.includes(":")) return false;
  return t.startsWith(".") || t.startsWith("/") || t.includes("/");
}

function isMostlyPorcelain(head) {
  const lines = head.split("\n").filter(l => l.trim());
  if (lines.length < 3) return false;
  const hits = lines.filter(l => RE_PORCELAIN.test(l)).length;
  return hits / lines.length >= 0.6;
}

function isLineNumbered(lines) {
  let hits = 0;
  let nonEmpty = 0;
  const sample = lines.slice(0, 100);
  for (const l of sample) {
    if (l.length === 0) continue;
    nonEmpty++;
    if (READ_NUMBERED_LINE_RE.test(l)) hits++;
  }
  if (nonEmpty < 5) return false;
  return hits / nonEmpty >= READ_NUMBERED_MIN_HIT_RATIO;
}

function countMatches(text, re) {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  return (text.match(g) || []).length;
}

function gitLogDetectionIndex(text) {
  const headerIndex = firstMatchIndex(text, RE_GIT_LOG);
  if (headerIndex !== -1) return headerIndex;

  let first = -1;
  let count = 0;
  let offset = 0;
  for (const line of text.split("\n")) {
    RE_GIT_LOG_ONELINE.lastIndex = 0;
    if (RE_GIT_LOG_ONELINE.test(line)) {
      if (first === -1) first = offset;
      count++;
      if (count >= 2) return first;
    }
    offset += line.length + 1;
  }
  return -1;
}

function firstMatchIndex(text, ...patterns) {
  let first = -1;
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    pattern.lastIndex = 0;
    if (!match) continue;
    if (first === -1 || match.index < first) first = match.index;
  }
  return first;
}
