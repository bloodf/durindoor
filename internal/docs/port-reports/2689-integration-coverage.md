# #2689 frozen-path coverage against launch integration

Audit date: 2026-11-28. Inventory-only source reconciliation; no product files changed.

## Frozen comparison points

- Frozen source range: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b..8f4fc37ee778aeb99f59e450de5ff932e95dae1b`.
- Launch integration snapshot: `f0e94904bfb6f6fee33bfa3738e251684d26e353`.
- `origin/main` snapshot: `c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492`.
- Frozen path union: exactly 779 unique paths, one row per path in `2689-integration-coverage.json`.

The JSON records source, main, and launch integration blob IDs (or `ABSENT`), source behavior group, separate main/integration dispositions, existing slice/source-commit pointers, evidence, and remaining action. The frozen source inventory remains unchanged.

## What the blob comparison establishes

- `origin/main`: 47 frozen source blobs are exact matches; 197 paths have changed blobs; 535 are absent. Exact identity establishes content identity, not behavioral qualification. Changed and absent rows are not automatically gaps.
- Launch integration: 714 frozen source blobs are present unchanged; 65 paths are present with changed blobs; none are absent. The 714 establish authored source presence in the launch tree, including when main lacks the file. The 65 changed blobs require narrow hunk accounting before they can be called fixed, equivalent, or unrecovered.
- Current main `c0ab5d52` contains the Alibaba fixture blob `02c5cf5a`; that is fixture-only evidence and does not complete Alibaba provider work.
- #2722 was verified MERGED at `886df9aa`; #2727 was verified OPEN at `9bd0a92` on an old parent. These are historical status references in the path rows, not proof that a particular path/hunk is on current main.

No row is labeled READY, ship-qualified, live, or runtime-qualified. No Git identity is used for model/author family attribution.

## Priority interpretation and next exact work

1. **P0 shared auth/request/refresh/CLI/token/account fallback**: Rows retain their frozen slice and source commit references. The native integration tree already contains most authored source blobs, and existing slice reports include unit/source/test/doc closure. Do not create duplicate units. The necessary next slice is a path-by-path hunk map of the shared request, refresh serializer, provider token, OAuth/CLI client, account fallback/credit and affected tests/docs against launch integration and `c0ab5d52`, followed by only uncovered hunks. Preserve early Zai proofs, OAuth/client binding, signatures, credit/quota and no-replay guards, plus source attribution. Do not move registration earlier because a source imports an existing registry; owner batches registration last after 4–6 providers.
2. **P0 compression and chatCore**: Compare the frozen A/B compression and accounting hunks in `open-sse/handlers/chatCore.js` against the launch blob and `505440f9…` main blob; retain Zai proof normalization and subsequent fixes. The separate `sseToJsonHandler.js` Codex billing terminal guard remains a separate residual. The inventory's existing `slice-CHATCORE-COMPRESSION-ACCOUNTING` and `slice-SSE-TO-JSON-CODEX-BILLING` remain the exact next slices; do not duplicate their existing test closure.
3. **Prepared private candidate paths**: STT `84e48ffc`, speech `686dfca5`, and Antigravity signature `57bcbd52` are prepared branch evidence only. Their bases are stale and the reports leave current-head gates/review unqualified. Reconcile each candidate against `c0ab5d52` and the corrected fixture prerequisite before reuse. No candidate is READY.
4. **Other provider/media slices**: Use each row's existing named slice as the next-slice boundary. Keep provider source, transport/accounting behavior, focused tests, and report together. Do not infer a broad unrecovered gap from a missing main file; verify native integration source and hunk content first.

## Per-path audit ledger

The JSON is the authoritative exact 779-row ledger. Its state vocabulary is deliberately conservative:

- `MAIN_LANDED_EXACT_SOURCE_BLOB`: source blob identity on snapshot main; no behavioral qualification implied.
- `MAIN_CHANGED_HUNK_ACCOUNTING_REQUIRED` / `ABSENT_ON_MAIN`: inspect launch integration and evidence before deciding whether work remains.
- `INTEGRATION_SOURCE_BLOB_PRESENT`: frozen source is present in launch integration; count it as prepared/authored coverage, not shipped coverage.
- `INTEGRATION_CHANGED_HUNK_ACCOUNTING_REQUIRED`: source path exists but content differs; record each retained, fixed, replaced, or dropped source hunk before classification.

The exact next action for every row is recorded individually in `remainingNecessaryAction`; no catchall is used to declare unexplained fragments recovered. Rows in `claimed` retain PR status as historical context only; path-level claimed hunk coverage is unresolved until the hunk map is completed.

## Scope and qualification

This report does not close #2689. No tests, builds, browser/e2e, network discovery, GitHub writes, pushes, merges, candidate rewrites, or production actions were performed. It does not assert provider parity, live behavior, or ship readiness.
