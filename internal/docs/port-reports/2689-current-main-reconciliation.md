# #2689 frozen recovery reconciliation against current main

Audit date: 2026-11-28. Read-only source audit; frozen inventory retained unchanged.

## Revision and inventory evidence

- Frozen range: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b..8f4fc37ee778aeb99f59e450de5ff932e95dae1b`.
- Frozen inventory: `2689-frozen-recovery-inventory.json`, 779 rows. It was not edited.
- Actual `origin/main` in this checkout: `c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492` (2026-11-28; #2736). The frozen plan and inventory instead recorded `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`. Thus their main comparisons are stale.
- Recomputed each inventory row against `origin/main:<path>`: 47/779 are exact frozen-blob matches; 732 are changed or absent. This is a conservative identity test, not an equivalence verdict. Main’s #2736 commit changes only `tests/unit/alibaba-video-registration-extended.test.js`; its blob is `02c5cf5a29f5b920fed456477a6e202e58185f89`, identical to the reported Alibaba candidate’s fixture blob. That fixture slice is landed by current-main blob evidence; it does not make its unrelated registration/provider work complete.
- Current GitHub status read on 2026-11-28: #2722 is MERGED at head `886df9aa50e47cf64e4ef7d9eacb3f049ba39326`; #2727 is OPEN at head `9bd0a92ac4221e439e9e84440db58e6c35e66198`, based on `auth/2034-antigravity-oauth-20261128-complete`. These statuses replace the frozen plan's stale OPEN labels. The PRs’ changed hunks still need comparison with current-main blobs before declaring any particular frozen path or residual landed. Keep the hunk-specific coverage cautions below.
- At current main, only five rows assigned `claimed` are still byte-identical to frozen blobs; other differences can include intervening fixes or superseding implementations. The 28/31 claim blob-coverage and three residual findings in the frozen plan are historical comparisons against its older base.

## Remaining vertical slices

| Priority / slice | Frozen/current evidence and existing ownership | Disposition and next useful work |
| --- | --- | --- |
| P0 sign-in provider parity (`slice-OAUTH-*`, `slice-UC_SIGNIN`, `slice-CLI-OAUTH`) | The inventory assigns provider implementations, registrations, reports and parity tests across the OAuth groups. Frozen plan names concrete slices, including Cursor and CLI OAuth. Current main has many absent frozen paths and changed shared OAuth service blobs. No single path or passing old candidate proves a provider flow. | Keep each provider’s service/flow, registration metadata, test and report together. Rebase the exact frozen behavior onto current main; trace same-provider replacement before calling any vanished path a drop. Record request/callback/refresh/error and credential persistence contracts with mocked network and storage. Do not dispatch duplicates while a provider slice/PR is active. |
| P0 auth/request lifecycle (`slice-099`, `slice-143`, `slice-018`, `slice-ACCOUNT-FALLBACK`, `slice-CLI-OAUTH`) | Frozen path inventory includes token refresh, provider credentials, auth service, account error handling, CLI OAuth and their tests/docs. These overlap provider sign-in and shared request flows. #2722 is merged and #2727 remains open, but status alone does not prove a given lifecycle hunk is present on current main. | Compare the exact PR hunks on shared files with current-main blobs before assigning overlapping lifecycle work. Then keep each remaining unit bounded across caller, helper, request semantics, regression test and operator doc. Preserve credential secrecy, refresh rejection and terminal-vs-retry assertions. |
| P0 shared routing and registration hunks from `slice-REGISTRATION-FINAL` | The frozen plan grouped 15 registry/final-registration paths and inferred broad prerequisite ordering from static import closure. That inference does not establish that all provider work must wait for the whole batch, nor authorize early activation of shared registrations. | Keep owner batch registration last, after 4–6 providers are staged. Before claiming a narrower prerequisite, identify the exact import cycle or runtime failure caused by the proposed registration order; transitive import presence alone is not a dependency. Reconcile only the overlapping registration hunks against current content. |
| P1 `chatCore.js` residual: `slice-CHATCORE-COMPRESSION-ACCOUNTING` | Plan explicitly attributes 26 #2727 claim paths as 28 blob-complete/3 partial at its historical comparison and records 19 compression (A) plus 7 accounting (B) residual hunks in shared `chatCore.js`. Current main blob is `505440f9b73b83d69a0d32fd275a1e8317de7442`; frozen differs. Plan dependencies include COMPRESSION, #2727, `slice-098` and closure groups; test `arch-2289-compression-pipeline` must follow the runtime residual. | Preserve current-main Zai proof normalization and any later fixes. Apply only the listed hunk groups after current claim/PR status and prerequisite closure are resolved; keep A and B separately reviewable but do not ship the test without its runtime hunk. |
| P1 speech recovery (Gladia/Mistral/RevAI STT; Soniox/NanoGPT/Hyperbolic TTS) | STT and speech stage reports record complete source+test+docs candidates. Current local refs: STT `84e48ffc` based on `6b7b428`; speech head `686dfca5` descends from STT; corrected speech assemblies `2109e113` and STT `9c55eef8` descend from old fixture prerequisite `911d99aa`. Current main is `c0ab5d52`, beyond all those bases. Reports say their gates/review are unexecuted. | These are existing candidates; do not duplicate the slices. Reconcile each candidate delta against current main and the corrected fixture prerequisite first. Then, if still needed, rebase as provider source + transport behavior + tests + report together; use mock transport tests for uncertain billable sends, free uploads, status GETs, accepted-job headers and 503 accounting. No old test counts qualify a rebased head. |
| P1 Antigravity sign-in/signature | Signature report candidate `57bcbd52` is based on `6b7b428`; OAuth candidate refs include `886df9aa`. Signature report explicitly leaves independent review and exact reduced gate pending. Current main advanced through #2734–#2736; candidate parent is not current main. | Do not mark READY. Existing candidate is active; update/compare its exact diff against `c0ab5d52`, preserve merged Zai and subsequent changes, then run its required current-head review/gates. Do not open another Antigravity slice for the same signature/writeback scope. |
| P2 provider adapters/media not otherwise listed | Most native adapter rows are still different from current main. Reports already split embeddings, STT, TTS and media into complete module+registration metadata+tests+reports slices, with shared fixture-isolation prerequisite. | Treat the named prepared/reviewed provider slices as owned work, not fresh requests. For remaining rows, first prove no current equivalent and no active candidate. Bundle provider source, focused tests and report; keep fixture isolation and transport/accounting prerequisites ahead of dependent adapter slices. |

The frozen plan’s shared-path table remains the hunk-level starting point for #2727 overlap: `chatCore.js` groups A/B above and `sseToJsonHandler.js` has the separate Codex billing terminal guard residual. The open PR status does not settle those hunks on current main. Do not replace either file with a frozen blob. Re-evaluate each overlap against current main and the stated PR head; identical file presence is not completion.

## Prepared candidates: current status from refs

| Candidate | Reported candidate / local ref | Current-main finding |
| --- | --- | --- |
| Antigravity signatures | `57bcbd52c9d4386a047f323cc0761e0af4432f0e`, parent `0136ca3e`; report base `6b7b428` | Stale base; current main is not an ancestor. Report itself says review and reduced gate pending. Not READY. |
| STT current-main recovery | `84e48ffc8527f891d478c82e878f006e9804c205`, parent `6b7b428` | Stale base; current main is not an ancestor. Report expressly says earlier test results do not qualify this head and current-head review/gate remain. |
| Speech stages | `686dfca52e8ef83eef3594322ae5a263f2e6307e`, parent is the STT candidate; corrected branch refs also descend from `911d99aa` | Stale ancestry and fixture prerequisite. Reports say unexecuted; preserve as existing work, reconcile before any reuse. |
| Alibaba fixture | `4d6511b4e436172e6ea081b2c1318d66cc18b090`, parent `6b7b428` | Fixture blob is already identical on current main after #2736. Drop this fixture-only task as landed; no claim that this completes provider registration or other Alibaba paths. |

These statuses use commit/tree ancestry and blob identities only. No Git author identity, historical test count, or report label was treated as qualification. No live-provider parity was assessed.

## Narrow next work orders and mock evidence

1. PR status was refreshed read-only: #2722 merged at `886df9aa50e47cf64e4ef7d9eacb3f049ba39326`; #2727 remains open at `9bd0a92ac4221e439e9e84440db58e6c35e66198`. Produce a hunk map for their changed auth/request files against `c0ab5d52`, including path, hunk, current-main blob, claimant head and disposition; keep each shared-file residual explicit.
2. Start with one P0 provider sign-in/auth lifecycle slice only after that overlap map: source flow + registration + tests + report. Mock token endpoint, redirect/callback, refresh, malformed/expired credential, rejection, persistence and request headers. Do not split its tests or documentation into separate deliveries.
3. Keep owner batch registration last after 4–6 providers are staged. For any earlier registration ordering claim, document the specific import cycle or actual break. Reconcile the specific OAuth/helper closure before dependent provider registration or CLI OAuth work. For compression/accounting, apply the plan’s A/B hunk groups only after their demonstrated dependencies; include mocked usage accounting, retry/fallback and terminal Codex-quota evidence.
4. Refresh the prepared Antigravity/STT/speech candidate diffs from their recorded refs onto exact current main, retaining the same complete source/test/report units. Do not call a refreshed candidate ready until its own required gate and independent review have evidence.
5. For any remaining native adapter: mocked default transport failure before/after acceptance, no-replay for uncertain billable POST, free upload and status/result GET behavior, provider-specific request/response contract, and terminal 503/accounting. Keep provider implementation, focused tests and source report in one slice.

Suggested evidence commands for future implementation/review work (not run in this audit):

```sh
# Exact main and frozen inventory blob identity
git rev-parse origin/main
git rev-parse origin/main:<path>
git rev-parse 8f4fc37ee778aeb99f59e450de5ff932e95dae1b:<path>

# Shared-path / active PR hunk accounting
git diff --no-ext-diff --unified=80 origin/main...<claim-head> -- <shared-path>
git diff --no-ext-diff --unified=80 origin/main -- <shared-path>
git merge-base --is-ancestor origin/main <candidate-head>

# Mock-only focused evidence after a candidate is rebased and authorized for implementation
cd tests && node node_modules/vitest/vitest.mjs run <explicit-provider-and-auth-files> --maxWorkers=2
# Scope/build/review gates are determined by the exact changed paths and contributor contract.
```

## What blocks closing #2689

#2689 remains open as an inventory/reconciliation task: 732 frozen rows are changed or absent by exact blob identity and have not all been individually classified as landed equivalent, active claimed work, remaining slice, or justified drop. The counts do not classify those 732 paths. #2722 is merged and #2727 is open at the recorded heads, while their specific shared auth/request hunk coverage still needs current-main accounting; `chatCore.js` A/B and the separate `sseToJsonHandler.js` residual cautions remain. Prepared Antigravity/STT/speech candidates have stale bases with required gates/reviews pending. The Alibaba fixture-only row is evidenced landed. This report does not close #2689 or assert runtime/provider qualification.
