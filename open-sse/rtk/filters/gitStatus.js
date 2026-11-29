// Port of upstream git-status output rules (rtk/src/cmds/git/git_cmd.rs):
//
// - `format_status_output` (porcelain): the `## branch` header becomes
//   `* branch`, every other porcelain line passes through unchanged, and a
//   branch-only status gains a `clean — nothing to commit` marker. Upstream no
//   longer groups entries into Staged/Modified/Untracked buckets.
// - `filter_status_with_args` (plain `git status`): drop empty lines and git's
//   own standalone hint lines (`(use "git ...`), retain clean context,
//   and answer `ok` when nothing is left.

// Only complete standalone Git instructions are hints; paths and inline text
// containing similar words must survive. Unknown rows never imply cleanliness.
const RE_GIT_HINT = /^\((?:use "git [^"]+" .+|create\/copy files .+)\)$/;

function formatStatusOutput(input) {
  // Rust: .lines().filter(|line| !line.trim().is_empty())
  const lines = input.split("\n").filter(line => line.trim().length > 0);
  if (lines.length === 0) return "Clean working tree";

  const out = [];
  const first = lines[0];
  if (first.startsWith("## ")) {
    // Rust: trim_start_matches("## ")
    out.push(`* ${first.replace(/^(## )+/, "")}`);
  } else {
    out.push(first);
  }
  for (let i = 1; i < lines.length; i++) out.push(lines[i]);

  if (lines.length === 1 && first.startsWith("## ")) {
    out.push("clean — nothing to commit");
  }

  return out.join("\n");
}

function filterStatusWithArgs(input) {
  const result = [];

  for (const line of input.split("\n")) {
    const trimmed = line.trim();

    if (trimmed.length === 0) continue;
    if (RE_GIT_HINT.test(trimmed)) continue;

    result.push(line);
  }

  return result.length === 0 ? "ok" : result.join("\n");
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
