import { describe, expect, it } from "vitest";
import { gitLog } from "../../open-sse/rtk/filters/gitLog.js";
import { gitStatus } from "../../open-sse/rtk/filters/gitStatus.js";

// Worked bounds, independent of the filter:
// content budget 200 lines, then one commit-omission line;
// 10 kept file rows per commit; a fitting commit is
// header + author + date + subject + 10 rows + row marker = 15 lines.
// floor(200 / 15) = 13 commits. 60 - 13 = 47 omitted commits.
// 200 stat rows - 10 kept = 190 omitted rows on each emitted commit.
const COMMITS = 60;
const STAT_ROWS = 200;
const KEPT_COMMITS = 13;
const OMITTED_COMMITS = 47;
const KEPT_ROWS = 10;
const OMITTED_ROWS = 190;
const OUTPUT_LINES = KEPT_COMMITS * 15 + 1;

function largeStatLog() {
  const commits = [];
  for (let c = 0; c < COMMITS; c++) {
    const sha = c.toString(16).padStart(40, "0");
    const rows = [`commit ${sha}`, "Author: A", "Date: D", "", "    subject", ""];
    for (let f = 0; f < STAT_ROWS; f++) rows.push(`src/f${f}.js | 1 +`);
    commits.push(rows.join("\n"));
  }
  return commits.join("\n");
}

describe("git log output bounds", () => {
  it("caps a 60x200 stat log and counts omitted rows and commits", () => {
    const out = gitLog(largeStatLog());
    const lines = out.split("\n");
    const headers = lines.filter(line => line.startsWith("commit "));
    expect(headers).toHaveLength(KEPT_COMMITS);
    expect(lines).toHaveLength(OUTPUT_LINES);
    expect(lines.at(-1)).toBe(`... (${OMITTED_COMMITS} more commits)`);
    expect(lines.filter(line => line === `  [+${OMITTED_ROWS} rows omitted]`)).toHaveLength(KEPT_COMMITS);
    expect(out).toContain("  Subject: subject");
    expect(out).toContain("  src/f0.js | 1 +");
    expect(out).toContain("  src/f9.js | 1 +");
    expect(out).not.toContain("src/f10.js | 1 +");
    expect(out).not.toContain("src/f199.js | 1 +");
  });

  it("counts leftover body lines and leftover stat rows separately", () => {
    const input = [
      "commit abc1234",
      "Author: A",
      "",
      "    Subject",
      "",
      "    b0",
      "    b1",
      "    b2",
      "    b3",
      ...Array.from({ length: 10 }, (_, i) => `src/${i}.js | 1 +`),
      `src/${"n".repeat(40)}-a.js | 1 +`,
      `src/${"n".repeat(40)}-b.js | 1 +`,
    ].join("\n");
    expect(gitLog(input)).toBe([
      "commit abc1234",
      "Author: A",
      "  Subject: Subject",
      "  b0",
      "  b1",
      "  b2",
      "  [+1 lines omitted]",
      ...Array.from({ length: KEPT_ROWS }, (_, i) => `  src/${i}.js | 1 +`),
      "  [+2 rows omitted]",
    ].join("\n"));
  });

  it("shortens a 162-byte default log without dropping subject, body, or metadata", () => {
    const input = [
      "commit abc1234def5678abc1234def5678abc1234def5",
      "Author: Dev One <dev1@example.com>",
      "Date:   Sun Jul 6 10:00:00 2026 +0700",
      "",
      "    Add auth middleware",
      "",
      "    xy",
      "",
      "    tail",
    ].join("\n");
    expect(Buffer.byteLength(input)).toBe(162);
    const out = gitLog(input);
    expect(Buffer.byteLength(out)).toBeLessThan(162);
    expect(out).toBe([
      "commit abc1234def5678abc1234def5678abc1234def5",
      "Author: Dev One <dev1@example.com>",
      "Date:   Sun Jul 6 10:00:00 2026 +0700",
      "  Add auth middleware",
      "  xy",
      "  tail",
    ].join("\n"));
  });

  it("passes a genuinely irreducible oneline through", () => {
    expect(gitLog("abc1234 Subject")).toBe("abc1234 Subject");
  });
});

describe("git status known-file bounds", () => {
  it("caps 500 porcelain rows under a branch header and counts the omission", () => {
    const input = ["## main", ...Array.from({ length: 500 }, (_, i) => `?? u${i}.js`)].join("\n");
    expect(input.split("\n")).toHaveLength(501);
    const lines = gitStatus(input).split("\n");
    expect(lines[0]).toBe("* main");
    expect(lines.slice(1, 11)).toEqual(Array.from({ length: 10 }, (_, i) => `?? u${i}.js`));
    expect(lines[11]).toBe("... +490 more");
    expect(lines).toHaveLength(12);
    expect(lines.join("\n")).not.toContain("clean");
    expect(lines.join("\n")).not.toContain("Untracked:");
  });

  it("keeps three porcelain rows verbatim", () => {
    expect(gitStatus(" M src/a.js\n M src/b.js\n D src/c.js")).toBe(" M src/a.js\n M src/b.js\n D src/c.js");
  });

  it("caps each plain section, keeps the diagnostic, and still drops a complete hint", () => {
    const modified = Array.from({ length: 12 }, (_, i) => `\tmodified:   src/${i}.js`);
    const untracked = Array.from({ length: 12 }, (_, i) => `\tnotes-${i}.txt`);
    const input = [
      "On branch main",
      "Changes not staged for commit:",
      '  (use "git add <file>..." to update what will be committed)',
      ...modified,
      "Untracked files:",
      ...untracked,
      "fatal: left this diagnostic",
    ].join("\n");
    expect(gitStatus(input)).toBe([
      "On branch main",
      "Changes not staged for commit:",
      ...modified.slice(0, 10),
      "... +2 more",
      "Untracked files:",
      ...untracked.slice(0, 10),
      "... +2 more",
      "fatal: left this diagnostic",
    ].join("\n"));
  });

  it("keeps an unknown porcelain row and does not call a capped dirty tree clean", () => {
    const files = Array.from({ length: 12 }, (_, i) => ` M f${i}.js`);
    expect(gitStatus(["## main", ...files, "ERROR: not a status row"].join("\n"))).toBe([
      "* main",
      ...files.slice(0, 10),
      "... +2 more",
      "ERROR: not a status row",
    ].join("\n"));
  });
});
