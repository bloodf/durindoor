// JS-native git-log filter, rules aligned with upstream filter_log_output
// (rtk/src/cmds/git/git_cmd.rs): per-commit header/meta/subject, up to
// GIT_LOG_BODY_LINES body lines, trailers dropped, omitted lines counted, and a
// hard cap of GIT_LOG_MAX_COMMITS commits. Output also stops at
// GIT_LOG_MAX_LINES so stat rows cannot grow with the input. File rows share
// status's small cap; the first three body lines stay.
import { GIT_LOG_MAX_COMMITS, GIT_LOG_MAX_LINES, GIT_LOG_BODY_LINES, STATUS_MAX_FILES } from "../constants.js";

const RE_COMMIT_HEADER = /^commit [0-9a-f]{7,40}(?:\s+[0-9a-f]{7,40})*(?:\s+\(.+\))?$/i;
const RE_COMMIT_HEADER_GRAPH = /^[*|/\\ ]+commit [0-9a-f]{7,40}(?:\s+[0-9a-f]{7,40})*(?:\s+\(.+\))?$/i;
const RE_TRAILER = /^(Signed-off-by|Co-authored-by):/i;
const RE_MERGE_LINE = /^Merge: /;
const RE_GRAPH_ONLY = /^[*|/\\ ]+$/;
const SUBJECT_PREFIX = "  Subject: ";

// The optional second argument counts commits, including oneline entries.
export function gitLog(text, maxCommits = GIT_LOG_MAX_COMMITS) {
  if (!text) return "";

  const input = String(text);
  const out = [];
  const subjectAt = new Set();
  let commits = 0;
  let dropped = 0;
  let looseOmitted = 0;

  // Pending commit block
  let inCommit = false;
  let header = null;
  const meta = [];
  let subject = null;
  const body = [];
  let bodyOmitted = 0;
  const stats = [];
  let rowOmitted = 0;
  let diffOmitted = false;

  const reset = () => {
    inCommit = false;
    header = null;
    meta.length = 0;
    subject = null;
    body.length = 0;
    bodyOmitted = 0;
    stats.length = 0;
    rowOmitted = 0;
    diffOmitted = false;
  };

  const pushRow = (row) => {
    if (stats.length < STATUS_MAX_FILES) stats.push(row);
    else rowOmitted += 1;
  };

  const flush = () => {
    if (!inCommit) return;
    const lines = [header, ...meta];
    if (subject) lines.push(`${SUBJECT_PREFIX}${subject}`);
    for (const b of body) lines.push(`  ${b}`);
    if (bodyOmitted > 0) lines.push(`  [+${bodyOmitted} lines omitted]`);
    for (const s of stats) lines.push(`  ${s}`);
    if (rowOmitted > 0) lines.push(`  [+${rowOmitted} rows omitted]`);
    if (diffOmitted) lines.push("  ... diff body omitted");

    if (commits >= maxCommits || out.length + lines.length > GIT_LOG_MAX_LINES) {
      dropped += 1;
    } else {
      const subjectIndex = subject ? lines.indexOf(`${SUBJECT_PREFIX}${subject}`) : -1;
      if (subjectIndex !== -1) subjectAt.add(out.length + subjectIndex);
      out.push(...lines);
      commits += 1;
    }
    reset();
  };

  const pushCommitLine = (line) => {
    if (commits >= maxCommits || out.length >= GIT_LOG_MAX_LINES) dropped += 1;
    else {
      out.push(line);
      commits += 1;
    }
  };

  for (const raw of input.split("\n")) {
    const line = raw.trimEnd();
    const trimmed = line.trim();

    // commit <sha> header — starts a new commit block. Also matched with leading
    // graph decoration (`*   commit abc1234…` — --graph without --oneline).
    if (RE_COMMIT_HEADER.test(trimmed) || RE_COMMIT_HEADER_GRAPH.test(trimmed)) {
      flush();
      inCommit = true;
      header = line;
      continue;
    }

    if (inCommit) {
      // Once a patch starts, its payload is represented by one marker.
      if (diffOmitted) continue;
      // Author / Date (and other header meta) — keep as-is, bounded like file rows.
      if (/^[*|/\\ ]*(Author|AuthorDate|Commit|CommitDate|Date):/i.test(trimmed)) {
        if (meta.length < STATUS_MAX_FILES) meta.push(trimmed);
        else rowOmitted += 1;
        continue;
      }
      if (trimmed === "") continue;
      // merge parents line — no value to a reader
      if (RE_MERGE_LINE.test(trimmed.replace(/^[*|/\\ ]+/, ""))) continue;

      // indented subject (4 spaces, optionally preceded by graph decoration)
      if (!subject && /^[*|/\\ ]*    \S/.test(line)) {
        subject = trimmed.replace(/^[*|/\\ ]+/, "");
        continue;
      }

      const graphStripped = trimmed.replace(/^[*|/\\ ]+/, "");

      // stat summary: "N file(s) changed, N insertions(+), N deletions(-)"
      if (/^\d+ file\w* changed/.test(graphStripped) || isStatFileLine(graphStripped) ||
          isNameOnlyPath(graphStripped) || isNameStatusLine(graphStripped)) {
        pushRow(graphStripped);
        continue;
      }

      // embedded diff header — one-line marker
      if (/^diff --git /.test(graphStripped)) {
        diffOmitted = true;
        continue;
      }

      // graph decoration inside a commit block
      if (RE_GRAPH_ONLY.test(trimmed) && /[*|/\\]/.test(trimmed)) continue;

      // commit body: keep the first few lines (upstream keeps 3), drop trailers,
      // count the rest
      if (RE_TRAILER.test(graphStripped)) continue;
      // Diff payload never consumes the commit-message budget. Unrecognized
      // non-message rows survive rather than being counted as omitted prose.
      if (/^[*|/\\ ]*    \S/.test(line)) {
        if (body.length < GIT_LOG_BODY_LINES) body.push(graphStripped);
        else bodyOmitted += 1;
      } else pushRow(trimmed);
      continue;
    }

    // Not in a commit block (--oneline / --graph modes):

    // Graph decoration + sha + subject: "*|/\ <sha7> <subject>"
    const graphMatch = trimmed.match(/^[*|/\\ ]+([0-9a-f]{7,40}\s+.+)/i);
    if (graphMatch) {
      pushCommitLine(graphMatch[1]);
      continue;
    }

    // Plain oneline: "<sha7> <subject>"
    if (/^[0-9a-f]{7,40}\s+/.test(trimmed)) {
      pushCommitLine(trimmed);
      continue;
    }

    // Pure graph decoration (no sha) — drop
    if (RE_GRAPH_ONLY.test(trimmed) && /[*|/\\]/.test(trimmed)) continue;

    // Unknown text retains its original whitespace.
    if (out.length >= GIT_LOG_MAX_LINES) looseOmitted += 1;
    else out.push(raw);
  }

  flush();

  if (dropped > 0) out.push(`... (${dropped} more commits)`);
  if (looseOmitted > 0) out.push(`... (${looseOmitted} more lines)`);

  let result = out.join("\n");
  // The "Subject:" label saves nothing on a short default log. Drop only that
  // label when the labeled render does not shrink, and keep the subject text.
  if (subjectAt.size > 0 && result.length >= input.length) {
    const compact = out.map((line, index) => (
      subjectAt.has(index) ? `  ${line.slice(SUBJECT_PREFIX.length)}` : line
    )).join("\n");
    if (compact.length < input.length) result = compact;
  }
  if (!result && input) return input;
  if (result.length > input.length) return input;
  return result;
}

function isNameStatusLine(line) {
  return /^(?:[ACDMRTUXB]|\?\?|!!)(?:\d+)?\s+\S/.test(line);
}

function isStatFileLine(line) {
  return /^(?:\d+|-)\t(?:\d+|-)\t\S/.test(line) ||
    /^.+\s+\|\s+(?:\d+(?:\s+[+\-]+)?|Bin\s+\d+\s+->\s+\d+\s+bytes)$/.test(line);
}

function isNameOnlyPath(line) {
  if (!line || /\s/.test(line)) return false;
  if (/^(?:commit|Author:|Date:|diff|index)$/i.test(line)) return false;
  return line.includes("/") || /\.[^/.]+$/.test(line);
}

gitLog.filterName = "git-log";
