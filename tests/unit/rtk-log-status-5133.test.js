import { describe, expect, it } from "vitest";
import { gitLog } from "../../open-sse/rtk/filters/gitLog.js";
import { gitStatus } from "../../open-sse/rtk/filters/gitStatus.js";

describe("frozen #5133 log with local metadata", () => {
  it("retains three body lines, drops trailers, counts excess message lines", () => {
    expect(gitLog("commit abc1234\nAuthor: A\n\n    Subject\n\n    first\n    Signed-off-by: A\n    second\n    Co-authored-by: B\n    third\n    fourth\n    fifth\n\n\n"))
      .toBe("commit abc1234\nAuthor: A\n  Subject: Subject\n  first\n  second\n  third\n  [+2 lines omitted]");
  });
  it("resets the body budget and keeps unrecognized trailers", () => {
    expect(gitLog("commit abc1234\n\n    First\n\n    Reviewed-by: A\n    Signed-off-by: B\n\ncommit def5678\n\n    Second\n\n    detail\n\n\n"))
      .toBe("commit abc1234\n  Subject: First\n  Reviewed-by: A\ncommit def5678\n  Subject: Second\n  detail");
  });
  it("counts complete commits rather than metadata and body lines", () => {
    expect(gitLog("commit abc1234\nAuthor: A\n\n    First\n\ncommit def5678\nAuthor: B\n\n    Second\n\ncommit fedcba9\n\n    Third", 1))
      .toBe("commit abc1234\nAuthor: A\n  Subject: First\n... (2 more commits)");
  });
  it("counts graph and oneline entries with the same argument", () => {
    expect(gitLog("* abc1234 First\n|/\n* def5678 Second\nfedcba9 Third", 1)).toBe("abc1234 First\n... (2 more commits)");
  });
  it("defaults to fifty commits", () => {
    expect(gitLog(Array(52).fill("abc1234 Subject").join("\n")))
      .toBe(`abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
abc1234 Subject
... (2 more commits)`);
  });
  it("preserves decorated parent headers, graph fuller metadata, stats and names", () => {
    expect(gitLog([
      "* commit abc1234 def5678 fedcba9 (HEAD -> main)", "| Merge: def5678 fedcba9",
      "| Author: A", "| AuthorDate: yesterday", "| Commit: B", "| CommitDate: today",
      "|", "|     Subject", "|", "|     body", "|     Signed-off-by: A",
      "|  src/a.js | 3 ++-", "|  image.png | Bin 0 -> 12 bytes", "|  4\t0\tsrc/a.js",
      "|  -\t-\timage.png", "|  src/a.js", "|  README.md", "|  M\tsrc/a.js",
      "|  R100\told.js\tnew.js", "|  2 files changed, 3 insertions(+)", "|/", "",
    ].join("\n"))).toBe([
      "* commit abc1234 def5678 fedcba9 (HEAD -> main)",
      "| Author: A", "| AuthorDate: yesterday", "| Commit: B", "| CommitDate: today",
      "  Subject: Subject", "  body", "  src/a.js | 3 ++-", "  image.png | Bin 0 -> 12 bytes",
      "  4\t0\tsrc/a.js", "  -\t-\timage.png", "  src/a.js", "  README.md", "  M\tsrc/a.js",
      "  R100\told.js\tnew.js", "  2 files changed, 3 insertions(+)",
    ].join("\n"));
  });
  it("marks omitted diffs once and preserves unexplained non-message rows", () => {
    expect(gitLog("commit abc1234\n\n    Subject\n\nUNKNOWN ROW\ndiff --git a/a b/a\n@@ -1 +1 @@\n-old\n+new\n"))
      .toBe("commit abc1234\n  Subject: Subject\n  UNKNOWN ROW\n  ... diff body omitted");
  });
  it.each(["unknown input", "abc\ndef", "commit not-a-sha\nunknown row", "  unknown text  "])("passes unknown text through: %s", input => {
    expect(gitLog(input)).toBe(input);
  });
});

describe("frozen #5133 status with unknown-row protection", () => {
  it.each(["", "\n  \n", null, undefined])("handles empty input %s", input => {
    expect(gitStatus(input)).toBe("Clean working tree");
  });
  it("marks only branch-only porcelain clean", () => {
    expect(gitStatus("\n## main...origin/main\n")).toBe("* main...origin/main\nclean — nothing to commit");
  });
  it("preserves dirty porcelain, conflicts, ignored paths and unknown rows", () => {
    expect(gitStatus("## main\n M a.js\nAM b.js\n?? new file\nUU clash\n!! ignored\nunknown row\n"))
      .toBe("* main\n M a.js\nAM b.js\n?? new file\nUU clash\n!! ignored\nunknown row");
    expect(gitStatus(" M a.js\n?? b.js\n")).toBe(" M a.js\n?? b.js");
  });
  it("keeps plain sections and paths, removing standalone hints and blanks", () => {
    expect(gitStatus('On branch main\n\nChanges to be committed:\n  (use "git restore --staged <file>..." to unstage)\n\tmodified: a.js\nUntracked files:\n  (use "git add <file>..." to include in what will be committed)\n\tnew.txt\n'))
      .toBe("On branch main\nChanges to be committed:\n\tmodified: a.js\nUntracked files:\n\tnew.txt");
  });
  it("keeps context and unexplained rows around an explicit clean marker", () => {
    expect(gitStatus("On branch main\nnothing to commit, working tree clean\nUNKNOWN ROW"))
      .toBe("On branch main\nnothing to commit, working tree clean\nUNKNOWN ROW");
  });
  it("never infers clean from unknown text", () => {
    expect(gitStatus("unexpected output\n  unexplained path")).toBe("unexpected output\n  unexplained path");
    expect(gitStatus("## main\nUNKNOWN")).toBe("* main\nUNKNOWN");
    expect(gitStatus("##not-a-status")).toBe("##not-a-status");
  });
  it("removes complete hints only, preserving inline and partial lookalikes", () => {
    expect(gitStatus('(use "git add" to stage)\n(create/copy files and use "git add" to track)')).toBe("ok");
    expect(gitStatus('?? (use "git add" to stage)\npath (use "git restore" to undo)\n(use "git add" to stage) suffix\n(use "git add"'))
      .toBe('?? (use "git add" to stage)\npath (use "git restore" to undo)\n(use "git add" to stage) suffix\n(use "git add"');
  });
});
