import { describe, expect, it } from "vitest";
import { dedupLog } from "../../open-sse/rtk/filters/dedupLog.js";
import { ls } from "../../open-sse/rtk/filters/ls.js";
import { tree } from "../../open-sse/rtk/filters/tree.js";
import { readNumbered } from "../../open-sse/rtk/filters/readNumbered.js";
import { smartTruncate } from "../../open-sse/rtk/filters/smartTruncate.js";
import { autoDetectFilter } from "../../open-sse/rtk/autodetect.js";
import { compressMessages } from "../../open-sse/rtk/index.js";
import { safeApply } from "../../open-sse/rtk/applyFilter.js";

const repeat = (line, count) => Array(count).fill(line).join("\n");
const row = name => `-rw-r--r-- 1 user staff 100 Jan  1 12:00 ${name}`;

// Literal counts below intentionally do not derive from production constants.
describe("#5133 adjacent dedup and inventory boundaries", () => {
  it.each(["", "one", "one\n", "one\none", "\n\n\n", " \n \n ", "a\na\nb\na\na"])("preserves short, blank and separated runs: %j", input => {
    expect(dedupLog(input)).toBe(input);
  });
  it("retains existing whitespace normalization for qualifying runs", () => {
    expect(dedupLog("a\na \na")).toBe("a\n[x3]");
  });
  it("counts the entire nonblank run at three, preserves newline and ordering", () => {
    expect(dedupLog("a\na\na")).toBe("a\n[x3]");
    expect(dedupLog("a\na\na\n\n\nb\nb\nb\nb\n")).toBe("a\n[x3]\n\n\nb\n[x4]\n");
  });
  it("preserves local timestamp normalization without merging pairs or across blanks", () => {
    expect(dedupLog("12:00:01 INFO ok\n12:00:02 INFO ok")).toBe("12:00:01 INFO ok\n12:00:02 INFO ok");
    expect(dedupLog("12:00:01 INFO ok\n12:00:02 INFO ok\n12:00:03 INFO ok")).toBe("12:00:01 INFO ok\n[x3]");
    expect(dedupLog("12:00:01 INFO ok\n\n12:00:02 INFO ok\n12:00:03 INFO ok")).toBe("12:00:01 INFO ok\n\n12:00:02 INFO ok\n12:00:03 INFO ok");
  });
  it("retains exact hard-cap diagnostics, including the frozen zero-omission boundary", () => {
    const before = Array.from({ length: 1999 }, (_, i) => `unique ${i}`).join("\n");
    expect(dedupLog(before)).toBe(before);
    const at = `${before}\nunique 1999`;
    expect(dedupLog(at)).toBe(`${at}\n... (truncated at 2000 lines: 0 more lines omitted)`);
    expect(dedupLog(`${at}\nlast\n`)).toBe(`${at}\n... (truncated at 2000 lines: 1 more lines omitted)`);
  });
  it("caps after a counted run without losing its count", () => {
    const prefix = Array.from({ length: 1998 }, (_, i) => `unique ${i}`).join("\n");
    expect(dedupLog(`${prefix}\nr\nr\nr\nlast`)).toBe(`${prefix}\nr\n[x3]\n... (truncated at 2000 lines: 1 more lines omitted)`);
  });
  it("passes unknown and empty ls input through", () => {
    expect(ls("")).toBe("");
    expect(ls("unknown\ninput\n")).toBe("unknown\ninput\n");
    expect(ls("total 0\n")).toBe("total 0\n");
  });
  it("formats directories before files, sizes, symlinks and noise without a summary/newline", () => {
    const input = ["total 50", row("small"), "drwxr-xr-x 1 u g 64 Jan  1 12:00 src", "drwxr-xr-x 1 u g 64 Jan  1 12:00 node_modules", "drwxr-xr-x 1 u g 64 Jan  1 12:00 .", "drwxr-xr-x 1 u g 64 Jan  1 12:00 ..", "-rw-r--r-- 1 u g 1024 Jan  1 2026 name with spaces", "lrwxrwxrwx 1 u g 1048576 Jan  1 12:00 link -> dest", ""].join("\n");
    expect(ls(input)).toBe("src/\nsmall  100B\nname with spaces  1.0K\nlink -> dest  1.0M");
    expect(ls(row("one"))).toBe("one  100B");
  });
  it("keeps 50 inventory entries and counts the 51st", () => {
    const rows = Array.from({ length: 50 }, (_, i) => row(`file${i}`));
    const expected = Array.from({ length: 50 }, (_, i) => `file${i}  100B`).join("\n");
    expect(ls(rows.join("\n"))).toBe(expected);
    expect(ls([...rows, row("last")].join("\n"))).toBe(`${expected}\n... +1 more entries`);
  });
  it("uses a trailing newline for empty, ordinary and capped trees", () => {
    expect(tree("")).toBe("\n");
    expect(tree("\n.\n└── x\n\n0 directories, 1 file\n")).toBe(".\n└── x\n");
    const at = repeat("├── x", 200);
    expect(tree(at)).toBe(`${at}\n`);
    expect(tree(`${at}\n└── y\n`)).toBe(`${at}\n... +1 more lines\n`);
  });
});

describe("#5133 independent numbered and structural windows", () => {
  it("passes empty/short numbered input through and truncates at 250 split lines", () => {
    expect(readNumbered("")).toBe("");
    expect(readNumbered("1|x\n")).toBe("1|x\n");
    const below = repeat("1|x", 249);
    expect(readNumbered(below)).toBe(below);
    expect(readNumbered(`${below}\n1|x`)).toBe(`${repeat("1|x", 120)}\n... +70 lines truncated (file continues)\n${repeat("1|x", 60)}`);
    expect(readNumbered(`${below}\n1|x\n`)).toBe(`${repeat("1|x", 120)}\n... +71 lines truncated (file continues)\n${repeat("1|x", 59)}\n`);
  });
  it("keeps actual numbered head and tail positions", () => {
    const input = Array.from({ length: 250 }, (_, i) => `${i + 1}|x`).join("\n");
    const head = Array.from({ length: 120 }, (_, i) => `${i + 1}|x`).join("\n");
    const tail = Array.from({ length: 60 }, (_, i) => `${i + 191}|x`).join("\n");
    expect(readNumbered(input)).toBe(`${head}\n... +70 lines truncated (file continues)\n${tail}`);
  });
  it("handles zero, one and default smart budgets with the frozen head-biased counts", () => {
    expect(smartTruncate("anything", 0)).toBe("");
    expect(smartTruncate("a", 1)).toBe("a");
    expect(smartTruncate("a\nb", 1)).toBe("[2 more lines]");
    expect(smartTruncate("a\nb\nc", 2)).toBe("a\n[2 more lines]");
    expect(smartTruncate("")).toBe("");
    const at = repeat("ordinary", 300);
    expect(smartTruncate(at)).toBe(at);
    expect(smartTruncate(`${at}\nordinary`)).toBe(`${repeat("ordinary", 150)}\n[151 more lines]`);
    expect(smartTruncate(`${at}\n`)).toBe(`${repeat("ordinary", 150)}\n[151 more lines]`);
  });
  it.each([-1, NaN, Infinity, 1.5, "2", null])("does not coerce invalid budgets: %j", budget => {
    expect(smartTruncate("a\nb\nc", budget)).toBe("a\nb\nc");
  });
  it("preserves imports, signatures, exports and lone braces after the soft head", () => {
    const important = ["use lib;", "import x", "from lib import x", "require('x')", "#include <x>", "pub async fn go()", "async function work()", "def run():", "func Go()", "class A", "struct A", "enum A", "trait A", "interface A", "type A", "pub const X = 1;", "export const X = 1;", "{", "}"];
    const input = [repeat("ordinary", 30), ...important, "ordinary"].join("\n");
    expect(smartTruncate(input, 40)).toBe(`${repeat("ordinary", 20)}\n${important.join("\n")}\n[11 more lines]`);
  });
  it("stops at the hard budget even with many important lines", () => {
    expect(smartTruncate(repeat("export const x = 1;", 8), 4)).toBe("export const x = 1;\nexport const x = 1;\nexport const x = 1;\n[5 more lines]");
  });
  it.each([
    ["--- a ---", "--- b ---", "--- c ---"],
    ["=== a ===", "=== b ===", "=== c ==="],
    ['<file path="a">', '<file path="b">', '<file path="c">']
  ])("retains a visible slice of every concatenated file: %j", (a, b, c) => {
    const headers = [a, b, c];
    const input = headers.map(h => `${h}\n${repeat("1|x", 300)}`).join("\n");
    const smartExpected = headers.map(h => `${h}\n${repeat("1|x", 40)}\n... +240 lines truncated\n${repeat("1|x", 20)}`).join("\n");
    const numberedExpected = headers.map(h => `${h}\n${repeat("1|x", 40)}\n... +240 lines truncated (file continues)\n${repeat("1|x", 20)}`).join("\n");
    expect(smartTruncate(input)).toBe(smartExpected);
    expect(readNumbered(input)).toBe(numberedExpected);
    expect(autoDetectFilter(input).filterName).toBe("read-numbered");
    const body = { messages: [{ role: "tool", content: input }] };
    expect(compressMessages(body, true).hits[0].filter).toBe("read-numbered");
    expect(body.messages[0].content).toBe(numberedExpected);
    // The local concatenated-file window overrides the single-file budget.
    expect(smartTruncate(input, 1)).toBe(smartExpected);
  });
  it("retains literal heads and tails in a compact four-file result", () => {
    const input = ["a", "b", "c", "d"].flatMap(name => [`=== ${name}.ts ===`, ...Array.from({ length: 100 }, (_, i) => `${name}-${i}`)]).join("\n");
    const expected = ["a", "b", "c", "d"].map(name => [
      `=== ${name}.ts ===`,
      ...Array.from({ length: 30 }, (_, i) => `${name}-${i}`),
      "... +55 lines truncated",
      ...Array.from({ length: 15 }, (_, i) => `${name}-${i + 85}`)
    ].join("\n")).join("\n");
    expect(smartTruncate(input)).toBe(expected);
    expect(smartTruncate(input).split("\n")).toHaveLength(188);
  });
});

describe("#5133 real selection and in-place compression", () => {
  it("selects numbered reads at the independent threshold", () => {
    expect(autoDetectFilter(repeat("1|", 249)).filterName).toBe("dedup-log");
    expect(autoDetectFilter(repeat("1|", 250)).filterName).toBe("read-numbered");
    const input = repeat("1|", 250);
    const body = { messages: [{ role: "tool", content: input }] };
    expect(compressMessages(body, true).hits).toEqual([{ layout: "openai-tool", filter: "read-numbered", saved: input.length - body.messages[0].content.length }]);
    expect(body.messages[0].content).toBe(`${repeat("1|", 120)}\n... +70 lines truncated (file continues)\n${repeat("1|", 60)}`);
  });
  it("keeps generic dedup precedence and compresses counted runs", () => {
    const input = repeat("long ordinary output with details", 30);
    expect(autoDetectFilter(input).filterName).toBe("dedup-log");
    const body = { messages: [{ role: "tool", content: input }] };
    expect(compressMessages(body, true).hits[0].filter).toBe("dedup-log");
    expect(body.messages[0].content).toBe("long ordinary output with details\n[x30]");
  });
  it("selects and executes the last-resort structural filter", () => {
    const lead = "x".repeat(1100);
    const input = `${lead}\n${repeat("ordinary", 398)}\nexport function last() {`;
    expect(autoDetectFilter(input).filterName).toBe("smart-truncate");
    const body = { messages: [{ role: "tool", content: input }] };
    expect(compressMessages(body, true).hits[0].filter).toBe("smart-truncate");
    expect(body.messages[0].content).toBe(`${lead}\n${repeat("ordinary", 149)}\nexport function last() {\n[249 more lines]`);
  });
  it("selects and executes capped ls and newline-correct trees", () => {
    const listing = ["total 500", ...Array.from({ length: 51 }, (_, i) => row(`f${i}`))].join("\n");
    expect(autoDetectFilter(listing).filterName).toBe("ls");
    const body = { messages: [{ role: "tool", content: listing }] };
    expect(compressMessages(body, true).hits[0].filter).toBe("ls");
    expect(body.messages[0].content).toBe(`${Array.from({ length: 50 }, (_, i) => `f${i}  100B`).join("\n")}\n... +1 more entries`);
    const treeBody = { messages: [{ role: "tool", content: `${repeat("├── x", 201)}\n201 directories, 0 files\n` }] };
    expect(autoDetectFilter(treeBody.messages[0].content).filterName).toBe("tree");
    expect(compressMessages(treeBody, true).hits[0].filter).toBe("tree");
    expect(treeBody.messages[0].content).toBe(`${repeat("├── x", 200)}\n... +1 more lines\n`);
  });
  it("preserves bypass, errors, JSON/scalar fields and failed filters", () => {
    const input = repeat("long ordinary output with details", 30);
    const body = { messages: [{ role: "tool", content: input }] };
    expect(compressMessages(body, false)).toBeNull();
    expect(body.messages[0].content).toBe(input);
    const protectedBody = { messages: [{ role: "tool", is_error: true, content: input }, { role: "tool", content: 123 }, { role: "tool", content: JSON.stringify({ text: input }) }] };
    const before = structuredClone(protectedBody);
    expect(compressMessages(protectedBody, true).hits).toEqual([]);
    expect(protectedBody).toEqual(before);
    expect(safeApply(() => 123, input)).toBe(input);
    expect(safeApply(() => { throw new Error("fixture failure"); }, input)).toBe(input);
  });
});
