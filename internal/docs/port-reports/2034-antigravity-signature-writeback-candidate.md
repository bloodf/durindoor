# Complete signature overwrite standalone candidate (#2034)

Status: the stale-signature writeback fix has been transplanted onto the complete signature candidate and passed the scoped checks below. This is a local candidate result. It does not assert parent reduced-gate completion, independent review, merge readiness, or live provider parity.

## Frozen inputs and candidate identity

Source freeze: `2026-11-27T23:49:25.752045Z`. Common main base: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b`. OAuth dependency: `886df9aa50e47cf64e4ef7d9eacb3f049ba39326`. The signature prerequisite branch remains at its original head `5dc663bd0676a26f7a97cf29e3b5f460c96f7fbd`; that head is the first parent of this candidate. No upstream fetch was performed.

| Candidate | Local branch | Head | Tree | Base |
| --- | --- | --- | --- | --- |
| signature writeback | `auth/2034-antigravity-signatures-writeback-20261128-complete` | `9bd0a92ac4221e439e9e84440db58e6c35e66198` | `db950f9ea5640ce3749eb53bb3c44a9fb060e5c1` | `5dc663bd0676a26f7a97cf29e3b5f460c96f7fbd` |

The only new commits are the two source feature commits, mechanically cherry-picked in order:

| Source commit | Candidate commit | Source/candidate stable patch ID |
| --- | --- | --- |
| `5bd6409c94c0f5124c7936774ea495fa0c2c1566` | `45a83a8fc9efaed18c7a97163cc98d466e0a51e2` | `051b05f6616e40ae9a85d3c5dcb20a8eb1fe3969` |
| `786410e15553e33e4bf757811829fe26edcc5c78` | `9bd0a92ac4221e439e9e84440db58e6c35e66198` | `89ea6fe753a0982b3b18fadbf0660b4cb0e8a19a` |

Both picks applied without conflict. Each source patch ID equals its candidate patch ID. The candidate changes only `internal/docs/port-reports/2034-antigravity-stale-signature-writeback.md`, `open-sse/services/thoughtSignatureStore.js`, and the new `tests/unit/antigravity-signature-stale-writeback-2034.test.js`. Per-file source-parent/source-commit/candidate-parent/candidate-commit blobs, patch hashes, and binary diff hashes are recorded in the private evidence archive. Binary diff SHA256 against prerequisite `5dc663b…`: `093cbe64c9bc6d8463cccfc1d0db03b800dbe95da52191d7eefe13b095cfe95e`. Against OAuth `886df9a…`: `745cb9f81d4f6c1583fce6311c8c2a788f9dd39e0b40ea1cb8f46993a984f6fb`.

The original nine signature patches remain in the unchanged prerequisite ancestry; their source/candidate patch and blob accounting is retained from the predecessor evidence. The protected 17-case replay, 29-case replay-retained, 20-case scope, isolation, and thought-signature-family suites have byte-identical blobs to the prerequisite. Only the new stale-writeback regression file was added to that suite inventory. Existing source attribution and MIT licensing are retained.

## Scoped checks

Commands ran in the candidate's own clean worktree with `env -i`, private `HOME`, `DATA_DIR`, `TMPDIR`, cache, and a unique explicit pnpm store at `/var/tmp/agy2034-writeback-store`. Each command had a 300-second ceiling. The frozen root and tests installs completed successfully. Vitest used two workers and the exact 16-file predecessor inventory plus the new regression file.

| Check | Result |
| --- | --- |
| Focused Vitest | 17 files; 205 passed, 0 failed, 0 pending; 58 nested suites passed |
| Direct root ESLint (`node node_modules/eslint/bin/eslint.js src`) | exit 0; 0 errors, 349 warnings |
| Direct anti-slop (`node scripts/check-anti-slop.mjs`) | exit 0; 0 diagnostics across 3406 files |
| `git diff --check` against prerequisite | pass |

The native run evidence did not include verifiable runtime model-family provenance for the two source commits. Git author or committer identity was not used as a proxy, and no family-qualified authorship claim is made. Parent policy still requires the exact reduced gate on a clean main checkout and an independent outside-family review. A reviewer's claim of a source-blob table error was checked against parent Git objects and is not confirmed: the entry at blob `cef5afbc` is already correct. The parent verification note is held privately, and the original private archive is unchanged.

## Evidence and scope

Private evidence archive: `/home/stormtrooper/checkpoint-evidence/agy-writeback-2034-20261128`. It contains the source/candidate patch files, per-file blob map and diff hashes, candidate binary diffs, Vitest JSON and logs, lint logs, check manifest, and predecessor nine-patch preservation accounting. The archive checksum manifest is verified after creation.

This native branch changes only this report. No push, GitHub action, merge, READY claim, live provider call, credential access, production data access, full inventory, build, browser, e2e, Docker, or baseline edit was performed. The standalone candidate worktree and its private dependencies are removed only after evidence verification; candidate branch and Git objects are retained.
