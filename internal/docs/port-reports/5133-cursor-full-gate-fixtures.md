# #5133 full-gate fixture qualification

Base `2f9a954966601d6e98cc39f40053fb61412c99ee` on `orq/tpa3rp/fix-full-cursor-rtk-fixtures-a1`. Production source was not edited.

Frozen source is decolua/9router `f39d8f07481ae8518e93175f0ecaaafa61573c6c`..`27277a06a962ee2d411163668617f1c1509f7e99`. Local `open-sse/rtk/filters/gitDiff.js` matches that head byte for byte, SHA-256 `383e65cdbcd4bc6c542ea30d13278be1490cd06d62faee87b2da28ab39a3184c`. Local `open-sse/rtk/constants.js` is not byte-identical, but `GIT_DIFF_HUNK_MAX_LINES` is 100, `GIT_DIFF_MAX_LINES` is 500, `GIT_DIFF_CONTEXT_KEEP` is 3, and `GIT_DIFF_CONTEXT_BUDGET_DIVISOR` is 10 on both sides. The 200-addition `foo.js` fixture and the 180-addition `src/app.js` fixture both match that filter's literal output, including a shorter body. The legacy `lines truncated` marker is not a production defect.

## README line

`internal/docs/README.md` gains one line immediately after the `2305-dashboard-cleanup` bullet:

`- [#2305 original 19: evidence gap packet](./2305-original19-disposition-evidence.md)`

The line is byte-identical to the hunk in `334c5fa5497fc8fc3522dac30bd8694ef7b7b3d1`, whose parent is `49065633959b4c6df535da5f20b2f1e6a9050f10`. No other README text changed. `internal/docs/2305-original19-disposition-evidence.md` was not edited.

## Fixture contract

Cursor `foo.js`, 200 additions. The translated payload keeps one `<tool_result>` and one `<result>` body: `foo.js`, `@@ -1,3 +1,200 @@`, additions 0..99, `  ... (100 additions truncated)`, `  +200 -0`, and `[full diff: rtk git diff --no-compact]`. `UNIQUE_PADDING_100` and `UNIQUE_PADDING_150` are absent. The raw `diff --git a/foo.js b/foo.js` header is absent. The tool slot does not still carry the source diff. Dispatch and RTK hits stay one. The compacted text is shorter than `longDiff()`.

Resolved-flag off and the token-saver header bypass still carry the raw header plus `UNIQUE_PADDING_0`, `UNIQUE_PADDING_150`, and `UNIQUE_PADDING_199`. They still reject `lines truncated`, and they also reject the frozen note and the recovery hint. Both uncompressed payloads are longer than the compressed payload.

Gemini/Vertex `contents[2]` and Antigravity/Gemini-CLI `request.contents[0].parts[0]` keep their wrappers. Each diff result equals the frozen 180-addition body: `src/app.js`, `@@ -1,3 +1,180 @@`, markers 0..99, `  ... (80 additions truncated)`, `  +180 -0`, and the same recovery hint. Markers 100, 150, and 179 are absent. The note appears once. Byte and string lengths drop. The Antigravity build part still contains `added 42 packages` and does not contain the diff note. Hit counts stay 1 and 2, with layouts `gemini-tool-result` and `git-diff` plus `build-output`. Translated, error, JSON, bypass, and disabled cases in that file were not rewritten.

## Evidence

This checkout had no `node_modules`. Frozen lockfile installs used the existing store `/srv/biwin/home-cortexos/pnpm-store/v11`, private `HOME`, `DATA_DIR`, `TMPDIR`, and cache under `/var/tmp/dd-orq.NgeGPb`, and `timeout 295`. Root, `tests/`, and `cli/` each exited 0. Logs: `install-root.log`, `install-tests.log`, `install-cli.log`. Lockfiles were not modified.

RED, before edits, from `tests/`:

```sh
timeout 295 node node_modules/vitest/vitest.mjs run unit/compression/rtk-stack.test.js unit/trusted-combo-prompt-key-saver-runtime.test.js unit/rtkGemini.test.js unit/review-a-contrib-docs.test.js --maxWorkers=2
```

Exit 1. Log `red-frozen-vitest.log`. Start 02:08:50, duration 21.51s. 4 files failed. 5 tests failed and 31 passed, 36 total. Failures: `review-a-contrib-docs.test.js:35` missing only `2305-original19-disposition-evidence.md`; `rtkGemini.test.js:58` and `:106`; `trusted-combo-prompt-key-saver-runtime.test.js:289`; `rtk-stack.test.js:142`.

GREEN, after the fixture and README edits, same command and private environment. Exit 0. Log `green-frozen-final-vitest.log`. Start 02:13:34, duration 21.67s. 4 files passed. 36 tests passed.

No independent acceptance of this delta is claimed. No push, merge, or production edit was made.
