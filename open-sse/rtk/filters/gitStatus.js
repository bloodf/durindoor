// Port of upstream git-status output rules (rtk/src/cmds/git/git_cmd.rs):
//
// - `format_status_output` (porcelain): the `## branch` header becomes
//   `* branch`, every other porcelain line passes through unchanged, and a
//   branch-only status gains a `clean — nothing to commit` marker. Upstream no
//   longer groups entries into Staged/Modified/Untracked buckets.
// - `filter_status_with_args` (plain `git status`): drop empty lines and git's
//   own standalone hint lines (`(use "git ...`), retain clean context,
//   and answer `ok` when nothing is left.
//
// Known file rows stop at STATUS_MAX_FILES / STATUS_MAX_UNTRACKED. Raw rows
// stay raw. Unknown lines and error text are kept, and a dirty tree is never
// reported clean just because later rows were omitted.
import { STATUS_MAX_FILES, STATUS_MAX_UNTRACKED } from "../constants.js";

// Only complete standalone Git instructions are hints; paths and inline text
// containing similar words must survive. Unknown rows never imply cleanliness.
const RE_GIT_HINT = /^\((?:use "git [^"]+" .+|create\/copy files .+)\)$/;
const RE_PORCELAIN_FILE = /^[ MADRCU?!][ MADRCU?!] /;
const RE_PLAIN_FILE = /^\t\S/;

function porcelainKind(line) {
  if (!RE_PORCELAIN_FILE.test(line)) return null;
  return line.startsWith("??") ? "untracked" : "files";
}

function boundKnownFiles(entries) {
  const tally = new Map();
  for (const entry of entries) {
    if (!entry.key) continue;
    let row = tally.get(entry.key);
    if (!row) {
      row = { kept: 0, omitted: 0, limit: entry.limit };
      tally.set(entry.key, row);
    }
    if (row.kept < row.limit) {
      entry.keep = true;
      row.kept += 1;
    } else row.omitted += 1;
  }

  const left = new Map();
  for (const [key, row] of tally) left.set(key, row.kept);
  const out = [];
  for (const entry of entries) {
    if (!entry.key || entry.keep) out.push(entry.line);
    if (!entry.key || !entry.keep) continue;
    const remain = left.get(entry.key) - 1;
    left.set(entry.key, remain);
    const row = tally.get(entry.key);
    if (remain === 0 && row.omitted > 0) out.push(`... +${row.omitted} more`);
  }
  return out;
}

function fileEntry(line, key, limit) {
  return { line, key, limit };
}

function formatStatusOutput(input) {
  // Rust: .lines().filter(|line| !line.trim().is_empty())
  const lines = input.split("\n").filter(line => line.trim().length > 0);
  if (lines.length === 0) return "Clean working tree";

  const entries = lines.map(line => {
    if (line.startsWith("## ")) return { line: `* ${line.replace(/^(## )+/, "")}` };
    const kind = porcelainKind(line);
    if (!kind) return { line };
    const limit = kind === "untracked" ? STATUS_MAX_UNTRACKED : STATUS_MAX_FILES;
    return fileEntry(line, kind, limit);
  });
  const out = boundKnownFiles(entries);

  if (lines.length === 1 && lines[0].startsWith("## ")) out.push("clean — nothing to commit");
  return out.join("\n");
}

function filterStatusWithArgs(input) {
  const entries = [];
  let section = 0;
  let limit = STATUS_MAX_FILES;

  for (const line of input.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || RE_GIT_HINT.test(trimmed)) continue;

    const kind = porcelainKind(line);
    if (kind) {
      entries.push(fileEntry(line, kind, kind === "untracked" ? STATUS_MAX_UNTRACKED : STATUS_MAX_FILES));
      continue;
    }
    if (RE_PLAIN_FILE.test(line)) {
      entries.push(fileEntry(line, `plain:${section}`, limit));
      continue;
    }

    section += 1;
    limit = /^untracked files:/i.test(trimmed) ? STATUS_MAX_UNTRACKED : STATUS_MAX_FILES;
    entries.push({ line });
  }

  return entries.length === 0 ? "ok" : boundKnownFiles(entries).join("\n");
}

export function gitStatus(input) {
  if (!input || !input.trim()) return "Clean working tree";

  // Porcelain (`git status --porcelain -b`) starts with the `## branch` header;
  // plain `git status` starts with `On branch …` / state text.
  const firstLine = input.split("\n").find(line => line.trim().length > 0) || "";
  return firstLine.startsWith("## ")
    ? formatStatusOutput(input)
    : filterStatusWithArgs(input);
}

gitStatus.filterName = "git-status";
