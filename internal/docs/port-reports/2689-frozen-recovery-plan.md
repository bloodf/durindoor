# #2689 frozen recovery plan

Frozen range `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b`..`8f4fc37ee778aeb99f59e450de5ff932e95dae1b`: 779 exact paths. Current main reread: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`. Preparation report only; it makes no READY, merge, or qualification claim.

Correction (this revision): the earlier validation counted only five PR-claimed rows and placed the 26 #2727 claimed rows in the slice union. Corrected: 31 PR-claimed paths = 28 blob-complete + 3 partial residual. No product, candidate, PR, or head was edited. Nothing is READY, landed, or qualified by this revision.

## Verified ownership

- #2722 OPEN, base `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b`, head `886df9aa50e47cf64e4ef7d9eacb3f049ba39326`; five exact frozen paths claimed.
- #2727 OPEN/READY signature child, base `886df9aa50e47cf64e4ef7d9eacb3f049ba39326`, head `9bd0a92ac4221e439e9e84440db58e6c35e66198`; 26 exact frozen paths claimed. No merge claim.
- #2719 OPEN discovery PR, base `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b`, head `bf9b826e3ec31f301c582b39ef83b8ae47eedbd3`; 11 PR paths, zero frozen overlap.
- #2725 OPEN timeout child, base `bf9b826e3ec31f301c582b39ef83b8ae47eedbd3`, head `1d128e86e052397affee4f75af269ee2d4cf28b9`; three PR paths, zero frozen overlap.
- Zai commit `9493964d31eb0b058e9ef36d304831569c33513` on `dc624113` remains localcandidate; its two changed tests are outside the inventory.
- Ancestry (checked): neither claim head is an ancestor of the frozen tip or of main; 0 of 18 claimed source SHAs are reachable from either head; frozen tip is not an ancestor of main. Coverage is therefore per-path blob equality (see Claim coverage detail).

## Workorders

The following are concrete source-preserving preparation units, not READY slices. Every workorder retains exact frozen paths below. Before dispatch: resolve private author set from native launch `usedFamily` and source-patch identity; rebase on then-current main; the exact static closure of each slice is given in its Prerequisite line (no open-ended "imports identified later"); scope the related gate; obtain an exact outside-family review. Keep all tests/assertions/guards and MIT attribution; add no source newer than the freeze.

### slice-COMPRESSION

- `internal/docs/compression-pipeline-2289.md`
- `open-sse/handlers/chatCore/compressionHook.js`
- `open-sse/services/compression/engines/headroomAdapter.js`
- `open-sse/services/compression/fidelityGate.js`
- `open-sse/services/compression/stage.js`
- `open-sse/services/compression/telemetry.js`
- `src/shared/utils/compressionConfig.js`
- `tests/unit/arch-2289-compression-pipeline.test.js`

Test selectors: `tests/unit/arch-2289-compression-pipeline.test.js`
Docs: `internal/docs/compression-pipeline-2289.md`
Prerequisite (exact frozen static-import closure from 8f4fc37). Source files (six code files: compressionHook, headroomAdapter, fidelityGate, stage, telemetry, compressionConfig): 538 closure files; in-779 externals: claimed 1 (`open-sse/translator/formats/gemini.js`, #2727), slice-REGISTRATION-FINAL 13 (reached via compressionHook -> services/compression/index.js -> engines/headroomAdapter.js -> rtk/headroom.js -> translator/request/claude-to-openai.js -> providers/capabilities.js -> providers/registry/index.js); 0 outside-779 closure files differ from main. The arch-2289 test is a separate gate: its closure reaches `open-sse/handlers/chatCore.js` (claimed #2727, residual slice-CHATCORE-COMPRESSION-ACCOUNTING), so the test lands after that residual, never before it. Opening gate: #2727 landed, slice-REGISTRATION-FINAL landed (or explicitly re-ordered, see Dependencies), then COMPRESSION sources, then chatCore residual, then the test.

### slice-FAL_REALTIME

- `internal/docs/port-reports/native-fal-realtime.md`
- `open-sse/services/providerParity/native-fal-realtime/config.js`
- `open-sse/services/providerParity/native-fal-realtime/index.js`
- `open-sse/services/providerParity/native-fal-realtime/msgpack.js`
- `open-sse/services/providerParity/native-fal-realtime/realtime.js`
- `open-sse/services/providerParity/native-fal-realtime/realtimeSchema.json`
- `open-sse/services/providerParity/native-fal-realtime/registration.json`
- `open-sse/services/providerParity/native-fal-realtime/schema.js`
- `open-sse/services/providerParity/native-fal-realtime/socket.js`
- `tests/unit/native-fal-realtime.test.js`

Test selectors: `tests/unit/native-fal-realtime.test.js`
Docs: `internal/docs/port-reports/native-fal-realtime.md`
Prerequisite (exact frozen static-import closure from 8f4fc37, seeds = this slice's code and test files, 12 closure files; in-779 dependencies outside this slice: slice-REGISTRATION-FINAL (1); 0 closure files outside the 779 union differ from main 1f86b38). Opening gate: every listed disposition has landed with main blob proof. Only open residual is the registry file `open-sse/providers/registry/fal-ai.js` (slice-REGISTRATION-FINAL), which the closure reaches through the shared provider capability graph.

### slice-LMARENA_IMAGE

- `internal/docs/port-reports/native-lmarena-image.md`
- `open-sse/services/providerParity/native-lmarena-image/adapter.js`
- `open-sse/services/providerParity/native-lmarena-image/config.js`
- `open-sse/services/providerParity/native-lmarena-image/contract.js`
- `open-sse/services/providerParity/native-lmarena-image/index.js`
- `open-sse/services/providerParity/native-lmarena-image/registration.json`
- `tests/unit/native-lmarena-image.test.js`

Test selectors: `tests/unit/native-lmarena-image.test.js`
Docs: `internal/docs/port-reports/native-lmarena-image.md`
Prerequisite (exact frozen static-import closure from 8f4fc37, seeds = this slice's code and test files, 1143 closure files; 63 in-779 members outside the seeds: claimed by open PR paths (8); slice-002 (1); slice-020 (3); slice-022 (1); slice-030 (1); slice-036 (1); slice-050 (2); slice-051 (1); slice-073 (1); slice-089 (1); slice-095 (1); slice-098 (1); slice-099 (2); slice-105 (3); slice-121 (2); slice-131 (5); slice-143 (2); slice-ACCOUNT-FALLBACK (2); slice-COMPRESSION (1); slice-OAUTH-CLAUDE (1); slice-OAUTH-CODEX (1); slice-OAUTH-COPILOT (3); slice-OAUTH-GEMINI_CLI (1); slice-OAUTH-GITLAB (1); slice-OAUTH-KIRO (1); slice-OAUTH-MINIMAX_CODE (1); slice-OAUTH-QODER (1); slice-OAUTH-XAI_GROK_CLI (1); slice-REGISTRATION-FINAL (13); 0 closure files outside the 779 union differ from main 1f86b38). Opening gate: every listed disposition has landed with main blob proof. Not ready: the closure reaches the claimed #2722/#2727 paths and most open groups.

### slice-OAUTH-CURSOR

- `internal/docs/port-reports/provider-signin-cursor-parity.md`
- `src/lib/oauth/providerParity/cursor/index.js`
- `src/lib/oauth/providerParity/cursor/registration.json`
- `src/lib/oauth/services/cursor.js`
- `src/lib/oauth/services/cursorLogin.js`
- `tests/unit/provider-signin-cursor-parity.test.js`

Test selectors: `tests/unit/provider-signin-cursor-parity.test.js`
Docs: `internal/docs/port-reports/provider-signin-cursor-parity.md`
Prerequisite (exact frozen static-import closure from 8f4fc37, seeds = this slice's code and test files, 652 closure files; 18 in-779 members outside the seeds: slice-020 (2); slice-095 (1); slice-099 (1); slice-COMPRESSION (1); slice-REGISTRATION-FINAL (13); 0 closure files outside the 779 union differ from main 1f86b38). Opening gate: every listed disposition has landed with main blob proof. Blocked on slice-REGISTRATION-FINAL ordering (see Dependencies).

### slice-CLI-OAUTH

- `cli/src/cli/api/client.js`
- `cli/src/cli/utils/oauthFlow.js`
- `internal/docs/cli-oauth-flow-ownership-2034.md`
- `tests/unit/cli-provider-flow-ownership.test.js`

Test selectors: `tests/unit/cli-provider-flow-ownership.test.js`
Docs: `internal/docs/cli-oauth-flow-ownership-2034.md`
Prerequisite (exact frozen static-import closure from 8f4fc37, seeds = this slice's code and test files, 718 closure files; 32 in-779 members outside the seeds: slice-020 (2); slice-095 (1); slice-099 (1); slice-105 (2); slice-143 (2); slice-ACCOUNT-FALLBACK (2); slice-COMPRESSION (1); slice-OAUTH-CLAUDE (1); slice-OAUTH-CODEX (1); slice-OAUTH-COPILOT (3); slice-OAUTH-GEMINI_CLI (1); slice-OAUTH-MINIMAX_CODE (1); slice-OAUTH-QODER (1); slice-REGISTRATION-FINAL (13); 0 closure files outside the 779 union differ from main 1f86b38). Opening gate: every listed disposition has landed with main blob proof. Not ready: depends on the OAuth and registry groups listed.

### slice-ACCOUNT-FALLBACK

- `docs/features/error-rules-and-egress-cooldown.mdx`
- `open-sse/services/accountFallback.js`
- `open-sse/services/anthropicAccountCredit.js`
- `src/sse/services/auth/accountErrors.js`

Test selectors: none in frozen paths; preserve existing applicable tests and identify selectors during import audit.
Docs: `docs/features/error-rules-and-egress-cooldown.mdx`
Prerequisite (exact frozen static-import closure from 8f4fc37, seeds = this slice's code and test files, 660 closure files; 20 in-779 members outside the seeds: slice-020 (2); slice-095 (1); slice-099 (1); slice-121 (2); slice-COMPRESSION (1); slice-REGISTRATION-FINAL (13); 0 closure files outside the 779 union differ from main 1f86b38). Opening gate: every listed disposition has landed with main blob proof. Blocked on slice-REGISTRATION-FINAL ordering (see Dependencies).

### slice-CHATCORE-COMPRESSION-ACCOUNTING (residual of claimed #2727 path)

- `open-sse/handlers/chatCore.js`

Coverage: #2727 head `9bd0a92` differs from frozen in 26 hunks (+81/-32). Claim coverage is partial; this residual owns the rest, after #2727 lands.
Patch recipe: start from the post-#2727 (and post-Zai-proof-normalization) `chatCore.js` on main, then apply hunk groups A (19 hunks, compression wiring, with the import/usage plumbing they need) and B (7 hunks, accounting). Do not overwrite the file with the frozen version: the #2727 signature hunks in the claim head and the later Zai proof normalization must survive. Group B needs `saveRequestUsage` from `src/lib/usageDb.js` (main content identical to frozen).
Dependencies (exact closure, 1244 files): claimed (14); slice-002 (1); slice-020 (3); slice-030 (1); slice-036 (1); slice-050 (2); slice-051 (1); slice-073 (1); slice-089 (1); slice-095 (1); slice-098 (1); slice-099 (2); slice-105 (3); slice-121 (2); slice-131 (5); slice-143 (2); slice-ACCOUNT-FALLBACK (2); slice-COMPRESSION (6); slice-OAUTH-CLAUDE (1); slice-OAUTH-CODEX (1); slice-OAUTH-COPILOT (3); slice-OAUTH-GEMINI_CLI (1); slice-OAUTH-GITLAB (1); slice-OAUTH-KIRO (1); slice-OAUTH-MINIMAX_CODE (1); slice-OAUTH-QODER (1); slice-OAUTH-XAI_GROK_CLI (1); slice-REGISTRATION-FINAL (13). Group B's producer `minimaxOutcomeUnknown` lives in `open-sse/executors/minimax-code.js` (slice-098). The compression part requires the six COMPRESSION sources first.
Gate: #2727 landed; COMPRESSION sources landed; slice-REGISTRATION-FINAL landed (or re-ordered, see Dependencies); slice-098 landed; the other closure groups in `closureChecks.CHATCORE` landed. Status: not-ready.
Test selectors: `tests/unit/arch-2289-compression-pipeline.test.js` (group A, lands after this slice); `tests/unit/minimax-code-budget.test.js`, `tests/unit/minimax-code-provider.test.js`, `tests/unit/port9r-5889-minimax-header-timeout.test.js`, `tests/unit/provider-signin-minimax-code-parity.test.js` (group B).
Docs: `internal/docs/compression-pipeline-2289.md`, `internal/docs/minimax-code-2034.md`, `internal/docs/port-reports/provider-signin-minimax-code-parity.md`.
Hunk groups (frozen 8f4fc37 line numbers, from the candidate-to-frozen diff):

| frozen lines | group | change | origin commit(s) | reachable from claim head |
|---|---|---|---|---|
| 1-1 | A | -0 +1 | `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false |
| 36-36 | B | -1 +1 | `59d3d2678e` fix(minimax): prevent replay of uncertain accepted work | false |
| 69-69 | A | -1 +1 | `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false |
| 83-84 | A | -1 +2 | `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false |
| 133-134 | A | -10 +2 | `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false |
| 397-397 | A | -1 +1 | `8a6ec64bd0` fix(compression): preserve low-level RTK invocation compatibility | false |
| 763-776 | A | -0 +14 | `8a6ec64bd0` fix(compression): preserve low-level RTK invocation compatibility; `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false, false |
| 783-786 | A | -1 +4 | `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false |
| 799-799 | A | -1 +1 | `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false |
| 801-801 | A | -1 +1 | `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false |
| 1030-1030 | A | -1 +1 | `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false |
| 1091-1091 | A | -1 +1 | `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false |
| 1144-1148 | A | -2 +5 | `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false |
| 1153-1157 | A | -2 +5 | `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false |
| 1164-1164 | A | -1 +1 | `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false |
| 1169-1169 | A | -1 +1 | `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false |
| 1176-1176 | A | -1 +1 | `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false |
| 1180-1180 | A | -1 +1 | `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false |
| 1181-1181 | A | -1 +0 | (removed-only hunk) | n/a |
| 1218-1225 | A | -1 +8 | `9df8363de9` fix(compression): unify runtime config and guarded pipeline | false |
| 1470-1470 | B-whitespace | -1 +1 | `317aab1bb5` fix(minimax): veto operator retries of uncertain work and harden receipts | false |
| 1472-1472 | B-whitespace | -1 +1 | `317aab1bb5` fix(minimax): veto operator retries of uncertain work and harden receipts | false |
| 1612-1630 | B | -0 +19 | `317aab1bb5` fix(minimax): veto operator retries of uncertain work and harden receipts; `59d3d2678e` fix(minimax): prevent replay of uncertain accepted work | false, false |
| 1663-1663 | B | -0 +1 | `59d3d2678e` fix(minimax): prevent replay of uncertain accepted work | false |
| 1695-1697 | B | -1 +3 | `59d3d2678e` fix(minimax): prevent replay of uncertain accepted work | false |
| 1716-1719 | B | -0 +4 | `59d3d2678e` fix(minimax): prevent replay of uncertain accepted work | false |

Checks: related tests for changed files; commitlint range/title; exact outside-family review. Zai 9493964d is a local candidate on dc624113 and is not in the frozen tip; its later proof normalization must be preserved, not replaced.

### slice-SSE-TO-JSON-CODEX-BILLING (residual of claimed #2727 path)

- `open-sse/handlers/chatCore/sseToJsonHandler.js`

Coverage: #2727 head differs in 2 hunks (+20). The residual is the codex billing-quota terminal guard from `287f64e262` (fix(codex): scope billing quota failures to credentials), which is not in the claim head. Patch recipe: add the import of `codexBillingQuotaCode` and the codex terminal guard block only; keep the claim head's other lines.
Dependencies (exact closure, 761 files): claimed (8); slice-020 (2); slice-095 (1); slice-099 (1); slice-COMPRESSION (1); slice-REGISTRATION-FINAL (13). The import needs `open-sse/shared/codexQuotaWindow.js` and `open-sse/utils/error.js` (slice-020).
Gate: #2727 landed; slice-020 landed; slice-099 and slice-095 closure members landed; slice-REGISTRATION-FINAL landed (or re-ordered). Status: not-ready.
Test selectors: `tests/unit/cpa-codex-quota-parity.test.js` (slice-020). Docs: `internal/docs/port-reports/cpa-codex-quota-dbe641f.md` (slice-020).

| frozen lines | group | change | origin commit(s) | reachable from claim head |
|---|---|---|---|---|
| 1-1 | C | -0 +1 | `287f64e262` fix(codex): scope billing quota failures to credentials | false |
| 521-539 | C | -0 +19 | `287f64e262` fix(codex): scope billing quota failures to credentials | false |

### slice-AGY-SIGNATURE-STORE-RESIDUAL (residual of claimed #2727 path)

- `open-sse/services/thoughtSignatureStore.js`

Coverage: #2727 head differs in 12 hunks (+18/-26). Frozen carries `e67f61331e` (fix(antigravity): keep cold signature writes through a locked adapter open), a #2727 source SHA whose content is absent from the claim head. The claim head is not a superset of the frozen file. Its closure is self-contained (125 files; no in-779 member outside this path).
Unresolved decisions before any patch: (1) whether #2727 intentionally supersedes `e67f61331e`'s locked-adapter behavior or the content was dropped; (2) hunk S4 removes the unpersisted pending-entry read in `getKeyedThoughtSignature`, which the claim head keeps. Neither may be resolved by overwriting the file.
Gate: #2727 landed; both decisions recorded with exact test evidence. Status: not-ready-unresolved.
Test selectors: `tests/unit/antigravity-signature-isolation-completion.test.js`, `tests/unit/antigravity-thought-signature-family.test.js` (both #2727 claims). Docs: `internal/docs/port-reports/2034-agy-signature-isolation-completion.md` (#2727 claim).

| frozen lines | group | change | origin commit(s) | reachable from claim head |
|---|---|---|---|---|
| 172-173 | S1 | -2 +2 | `9a8ebd9e6e` refactor(services): share catalog cache, signature store, media path (#2503); `e67f61331e` fix(antigravity): keep cold signature writes through a locked adapter open | true, false |
| 175-175 | S1 | -4 +0 | (removed-only hunk) | n/a |
| 177-181 | S1 | -0 +5 | `9a8ebd9e6e` refactor(services): share catalog cache, signature store, media path (#2503); `e67f61331e` fix(antigravity): keep cold signature writes through a locked adapter open | true, false |
| 182-182 | S1 | -1 +0 | (removed-only hunk) | n/a |
| 203-203 | S2 | -5 +1 | `e67f61331e` fix(antigravity): keep cold signature writes through a locked adapter open | false |
| 208-211 | S3 | -0 +4 | `e67f61331e` fix(antigravity): keep cold signature writes through a locked adapter open | false |
| 217-217 | S2 | -1 +1 | `e67f61331e` fix(antigravity): keep cold signature writes through a locked adapter open | false |
| 220-220 | S2 | -2 +1 | `e67f61331e` fix(antigravity): keep cold signature writes through a locked adapter open | false |
| 224-224 | S2 | -4 +1 | `e67f61331e` fix(antigravity): keep cold signature writes through a locked adapter open | false |
| 226-226 | S2 | -2 +1 | `e67f61331e` fix(antigravity): keep cold signature writes through a locked adapter open | false |
| 230-230 | S2 | -4 +1 | `e67f61331e` fix(antigravity): keep cold signature writes through a locked adapter open | false |
| 442-442 | S4 | -1 +1 | `9a8ebd9e6e` refactor(services): share catalog cache, signature store, media path (#2503) | true |


## Claim coverage detail (31 claimed paths)

Counts are from `git diff` between blobs at 8f4fc37 (frozen), the claim head (886df9aa for #2722, 9bd0a92 for #2727) and main 1f86b38. Hunks count the candidate-to-frozen diff; "main" is the current main blob.

| path | claim | state | frozen vs claim head (hunks, +/-) | claim head vs main (hunks) | disposition |
|---|---|---|---|---|---|
| `internal/docs/port-reports/2034-agy-signature-isolation-completion.md` | #2727 | blob-equal | 0 (+0/-0) | 1 | `claimed` |
| `internal/docs/port-reports/2034-agy-signature-scope-21439-3366.md` | #2727 | blob-equal | 0 (+0/-0) | 1 | `claimed` |
| `internal/docs/port-reports/cpa-gemini-replay-dbe641f.md` | #2727 | blob-equal | 0 (+0/-0) | 1 | `claimed` |
| `internal/docs/port-reports/cpa-gemini-replay-retained-2034.md` | #2727 | blob-equal | 0 (+0/-0) | 1 | `claimed` |
| `internal/docs/port-reports/provider-signin-antigravity-parity.md` | #2722 | blob-equal | 0 (+0/-0) | 1 | `claimed` |
| `open-sse/executors/antigravity.js` | #2727 | blob-equal | 0 (+0/-0) | 8 | `claimed` |
| `open-sse/executors/vertex.js` | #2727 | blob-equal | 0 (+0/-0) | 2 | `claimed` |
| `open-sse/handlers/chatCore.js` | #2727 | partial (residual) | 26 (+81/-32) | 1 | `slice-CHATCORE-COMPRESSION-ACCOUNTING` |
| `open-sse/handlers/chatCore/antigravityGeminiNative.js` | #2727 | blob-equal | 0 (+0/-0) | 1 | `claimed` |
| `open-sse/handlers/chatCore/emptyStreamGuard.js` | #2727 | blob-equal | 0 (+0/-0) | 8 | `claimed` |
| `open-sse/handlers/chatCore/nonStreamingHandler.js` | #2727 | blob-equal | 0 (+0/-0) | 4 | `claimed` |
| `open-sse/handlers/chatCore/sseToJsonHandler.js` | #2727 | partial (residual) | 2 (+20/-0) | 4 | `slice-SSE-TO-JSON-CODEX-BILLING` |
| `open-sse/services/thoughtSignatureStore.js` | #2727 | partial (residual) | 12 (+18/-26) | 18 | `slice-AGY-SIGNATURE-STORE-RESIDUAL` |
| `open-sse/translator/concerns/geminiTrailingModelTurn.js` | #2727 | blob-equal | 0 (+0/-0) | 1 | `claimed` |
| `open-sse/translator/formats/gemini.js` | #2727 | blob-equal | 0 (+0/-0) | 6 | `claimed` |
| `open-sse/translator/request/openai-to-gemini.js` | #2727 | blob-equal | 0 (+0/-0) | 6 | `claimed` |
| `open-sse/translator/response/gemini-to-claude.js` | #2727 | blob-equal | 0 (+0/-0) | 4 | `claimed` |
| `open-sse/translator/response/gemini-to-openai.js` | #2727 | blob-equal | 0 (+0/-0) | 6 | `claimed` |
| `open-sse/utils/antigravityGeminiNative.js` | #2727 | blob-equal | 0 (+0/-0) | 2 | `claimed` |
| `open-sse/utils/stream.js` | #2727 | blob-equal | 0 (+0/-0) | 4 | `claimed` |
| `src/app/api/v1beta/models/[...path]/geminiBridge.js` | #2727 | blob-equal | 0 (+0/-0) | 19 | `claimed` |
| `src/app/api/v1beta/models/[...path]/route.js` | #2727 | blob-equal | 0 (+0/-0) | 3 | `claimed` |
| `src/lib/oauth/services/antigravity.js` | #2722 | blob-equal | 0 (+0/-0) | 14 | `claimed` |
| `tests/unit/antigravity-cli-onboarding-wire.test.js` | #2722 | blob-equal | 0 (+0/-0) | 1 | `claimed` |
| `tests/unit/antigravity-signature-isolation-completion.test.js` | #2727 | blob-equal | 0 (+0/-0) | 1 | `claimed` |
| `tests/unit/antigravity-signature-scope-21439-3366.test.js` | #2727 | blob-equal | 0 (+0/-0) | 1 | `claimed` |
| `tests/unit/antigravity-thought-signature-family.test.js` | #2727 | blob-equal | 0 (+0/-0) | 3 | `claimed` |
| `tests/unit/cpa-gemini-replay-parity.test.js` | #2727 | blob-equal | 0 (+0/-0) | 1 | `claimed` |
| `tests/unit/cpa-gemini-replay-retained.test.js` | #2727 | blob-equal | 0 (+0/-0) | 1 | `claimed` |
| `tests/unit/port9r-141-antigravity-onboarding-mode.test.js` | #2722 | blob-equal | 0 (+0/-0) | 2 | `claimed` |
| `tests/unit/provider-signin-antigravity-parity.test.js` | #2722 | blob-equal | 0 (+0/-0) | 1 | `claimed` |

## Exhaustive disposition map

All 779 rows are listed exactly once below: 28 `claimed` rows (blob-equal to their claim head), 3 residual rows owned by new residual slices, and 748 non-claimed rows. Each heading's count is verified against the inventory. Blob IDs, source commits and per-path evidence are in the inventory JSON.

### claimed (28 paths, blob-equal to claim head; not landed)

- `internal/docs/port-reports/2034-agy-signature-isolation-completion.md`
- `internal/docs/port-reports/2034-agy-signature-scope-21439-3366.md`
- `internal/docs/port-reports/cpa-gemini-replay-dbe641f.md`
- `internal/docs/port-reports/cpa-gemini-replay-retained-2034.md`
- `internal/docs/port-reports/provider-signin-antigravity-parity.md`
- `open-sse/executors/antigravity.js`
- `open-sse/executors/vertex.js`
- `open-sse/handlers/chatCore/antigravityGeminiNative.js`
- `open-sse/handlers/chatCore/emptyStreamGuard.js`
- `open-sse/handlers/chatCore/nonStreamingHandler.js`
- `open-sse/translator/concerns/geminiTrailingModelTurn.js`
- `open-sse/translator/formats/gemini.js`
- `open-sse/translator/request/openai-to-gemini.js`
- `open-sse/translator/response/gemini-to-claude.js`
- `open-sse/translator/response/gemini-to-openai.js`
- `open-sse/utils/antigravityGeminiNative.js`
- `open-sse/utils/stream.js`
- `src/app/api/v1beta/models/[...path]/geminiBridge.js`
- `src/app/api/v1beta/models/[...path]/route.js`
- `src/lib/oauth/services/antigravity.js`
- `tests/unit/antigravity-cli-onboarding-wire.test.js`
- `tests/unit/antigravity-signature-isolation-completion.test.js`
- `tests/unit/antigravity-signature-scope-21439-3366.test.js`
- `tests/unit/antigravity-thought-signature-family.test.js`
- `tests/unit/cpa-gemini-replay-parity.test.js`
- `tests/unit/cpa-gemini-replay-retained.test.js`
- `tests/unit/port9r-141-antigravity-onboarding-mode.test.js`
- `tests/unit/provider-signin-antigravity-parity.test.js`

### slice-002 (1 paths)

- `open-sse/executors/trae.js`

### slice-004 (1 paths)

- `tests/unit/native-dashscope-region-parity.test.js`

### slice-005 (1 paths)

- `tests/unit/pollinations-audio-original-contract.test.js`

### slice-010 (1 paths)

- `tests/unit/syntx-upscale-options.test.js`

### slice-018 (30 paths)

- `docs/providers/haiper.md`
- `docs/providers/kie-audio.md`
- `docs/providers/leonardo.md`
- `docs/providers/web-cookie.mdx`
- `extensions/provider-cookie-capture/manifest.json`
- `open-sse/handlers/imageEditCore.js`
- `src/app/(dashboard)/dashboard/providers/[id]/hooks/useProviderDetail.js`
- `src/app/(dashboard)/dashboard/providers/[id]/sections/ProviderDetailSections.jsx`
- `src/shared/models/modelListCore.js`
- `src/sse/handlers/chat/singleModel/resolveModel.js`
- `src/sse/handlers/imageEdit.js`
- `src/sse/handlers/stt.js`
- `src/sse/handlers/video.js`
- `src/sse/services/auth.js`
- `tests/unit/media-async-usage.test.js`
- `tests/unit/media-direct-video-usage.test.js`
- `tests/unit/native-haiper-video-image.test.js`
- `tests/unit/native-kie-tts-stt.test.js`
- `tests/unit/native-kie-video-image.test.js`
- `tests/unit/native-leonardo-image-edits.test.js`
- `tests/unit/native-leonardo-video-image.test.js`
- `tests/unit/native-veoaifree-web-video.test.js`
- `tests/unit/omni-existing-image-model-kind.test.js`
- `tests/unit/omniroute-batch-c-provider-fixes.test.js`
- `tests/unit/omniroute-simple-c-providers.test.js`
- `tests/unit/omniroute-websession-runtime.test.js`
- `tests/unit/provider-cookie-import-contracts.test.js`
- `tests/unit/register-native-02-original-contract.test.js`
- `tests/unit/register-native-03.test.js`
- `tests/unit/veoaifree-web-session-selection.test.js`

### slice-020 (5 paths)

- `internal/docs/port-reports/cpa-codex-quota-dbe641f.md`
- `open-sse/executors/codex.js`
- `open-sse/shared/codexQuotaWindow.js`
- `open-sse/utils/error.js`
- `tests/unit/cpa-codex-quota-parity.test.js`

### slice-022 (16 paths)

- `docs/providers/api-key-providers.mdx`
- `docs/providers/deapi.md`
- `docs/providers/novita-video.md`
- `open-sse/AGENT-INDEX.md`
- `open-sse/handlers/embeddingProviders/index.js`
- `open-sse/handlers/embeddingsCore.js`
- `open-sse/handlers/imageProviders/index.js`
- `open-sse/handlers/sttCore.js`
- `open-sse/handlers/ttsProviders/index.js`
- `open-sse/handlers/videoProviders/index.js`
- `src/sse/handlers/tts.js`
- `tests/unit/native-deapi-embedding.test.js`
- `tests/unit/native-deapi-tts-stt.test.js`
- `tests/unit/native-deapi-video-image.test.js`
- `tests/unit/native-novita-video.test.js`
- `tests/unit/register-native-05.test.js`

### slice-025 (2 paths)

- `docs/providers/minimax-code.mdx`
- `tests/unit/minimax-code-budget.test.js`

### slice-026 (2 paths)

- `internal/docs/port-reports/provider-signin-windsurf-parity.md`
- `tests/unit/provider-signin-windsurf-parity.test.js`

### slice-027 (3 paths)

- `internal/docs/port-reports/provider-signin-kimchi-parity.md`
- `src/lib/oauth/services/kimchi.js`
- `tests/unit/provider-signin-kimchi-parity.test.js`

### slice-030 (1 paths)

- `open-sse/executors/gitlab.js`

### slice-031 (1 paths)

- `internal/docs/media-credential-verification-2034.md`

### slice-035 (1 paths)

- `tests/unit/uc-chat-attachments.test.js`

### slice-036 (1 paths)

- `open-sse/executors/base.js`

### slice-041 (2 paths)

- `docs/providers/vertex-media.md`
- `tests/unit/vertex-retired-transcription.test.js`

### slice-045 (2 paths)

- `internal/docs/windsurf-2034.md`
- `tests/unit/windsurf-combo-replay-2034.test.js`

### slice-046 (3 paths)

- `tests/helpers/README.md`
- `tests/helpers/upscale-staging-guard.js`
- `tests/unit/upscale-staging-runtime-strings.test.js`

### slice-047 (2 paths)

- `internal/docs/port-reports/provider-signin-zed-parity.md`
- `tests/unit/provider-signin-zed-parity.test.js`

### slice-048 (1 paths)

- `tests/unit/uc-chat-stream-integrity.test.js`

### slice-050 (4 paths)

- `docs/providers/connecting-accounts.mdx`
- `open-sse/executors/ghe-copilot.js`
- `open-sse/executors/github.js`
- `tests/unit/ghe-origin-completion-2034.test.js`

### slice-051 (2 paths)

- `open-sse/services/combo.js`
- `tests/unit/minimax-code-provider.test.js`

### slice-054 (1 paths)

- `tests/unit/private-audio-503-replay.test.js`

### slice-063 (3 paths)

- `internal/docs/port-reports/register-native-02-coverage.md`
- `tests/unit/native-fal-ai-music.test.js`
- `tests/unit/native-fal-ai-video.test.js`

### slice-069 (4 paths)

- `internal/docs/parity-omni-c71f006-refresh.md`
- `internal/docs/port-reports/provider-native-capabilities-1127.md`
- `open-sse/handlers/musicGenerationCore.js`
- `src/sse/handlers/music.js`

### slice-072 (11 paths)

- `docs/providers/deepinfra.md`
- `docs/providers/runwayml.md`
- `docs/providers/segmind.md`
- `open-sse/handlers/rerankCore.js`
- `src/sse/handlers/embeddings.js`
- `src/sse/handlers/rerank.js`
- `tests/unit/native-deepinfra-embedding-rerank.test.js`
- `tests/unit/native-deepinfra-video.test.js`
- `tests/unit/native-runwayml-video.test.js`
- `tests/unit/native-segmind-video.test.js`
- `tests/unit/register-native-04.test.js`

### slice-073 (1 paths)

- `src/lib/oauth/services/xai.js`

### slice-076 (3 paths)

- `src/lib/providers/cookieImport/README.md`
- `src/lib/providers/cookieImport/handlers.js`
- `src/shared/utils/cookieImportParser.js`

### slice-077 (2 paths)

- `internal/docs/port-reports/native-audio-503-contract.md`
- `tests/unit/native-audio-503-contract.test.js`

### slice-087 (1 paths)

- `internal/docs/README.md`

### slice-089 (3 paths)

- `open-sse/executors/windsurf.js`
- `src/sse/handlers/chat/singleModel/postProcess.js`
- `tests/unit/windsurf-gateway-accounting-2034.test.js`

### slice-092 (4 paths)

- `internal/docs/port-reports/media-registration-clock-isolation.md`
- `tests/unit/provider-media-registration-1127.test.js`
- `tests/unit/register-native-01.test.js`
- `tests/unit/register-native-02.test.js`

### slice-093 (1 paths)

- `src/lib/oauth/services/github.js`

### slice-094 (1 paths)

- `tests/unit/native-search-shared-sse.test.js`

### slice-095 (6 paths)

- `src/app/api/pxpipe/status/route.js`
- `src/app/api/settings/route.js`
- `src/instrumentation.node.js`
- `src/lib/auth/settingsReauth.js`
- `src/lib/db/repos/settingsRepo.js`
- `src/sse/handlers/chat/singleModel/dispatch.js`

### slice-098 (3 paths)

- `internal/docs/minimax-code-2034.md`
- `open-sse/executors/minimax-code.js`
- `tests/unit/port9r-5889-minimax-header-timeout.test.js`

### slice-099 (7 paths)

- `internal/docs/port-reports/cpa-auth-lifecycle-dbe641f.md`
- `open-sse/services/refreshSerializer.js`
- `src/lib/db/repos/connectionsRepo.js`
- `src/shared/services/initializeApp.js`
- `src/shared/services/providerCredentials.js`
- `src/sse/services/backgroundTokenRefresh.js`
- `tests/unit/cpa-auth-lifecycle-parity.test.js`

### slice-104 (2 paths)

- `tests/unit/windsurf-error-boundary.test.js`
- `tests/unit/windsurf-runtime.test.js`

### slice-105 (8 paths)

- `docs/providers/zed-hosted.mdx`
- `internal/docs/zed-hosted-followup-2034.md`
- `open-sse/executors/zed-hosted.js`
- `open-sse/shared/zedHostedAuth.js`
- `src/lib/oauth/zedHostedProvider.js`
- `tests/unit/zed-hosted-followup.test.js`
- `tests/unit/zed-hosted-oauth-route.test.js`
- `tests/unit/zed-hosted-provider.test.js`

### slice-108 (1 paths)

- `tests/unit/gemini-live-audio-inputs.test.js`

### slice-109 (1 paths)

- `tests/unit/uc-keepalive-fragments.test.js`

### slice-111 (1 paths)

- `tests/unit/uc-chat-reauth-contract.test.js`

### slice-115 (3 paths)

- `internal/docs/port-reports/register-auth-01-parity.md`
- `tests/unit/api-providers-id-models.test.js`
- `tests/unit/gemini-cli-signin-parity.test.js`

### slice-116 (1 paths)

- `tests/unit/uc-signin-source-contract.test.js`

### slice-121 (16 paths)

- `docs/providers/cookie-capture-extension.mdx`
- `docs/providers/veoaifree-web.md`
- `extensions/provider-cookie-capture/README.md`
- `extensions/provider-cookie-capture/capture.js`
- `extensions/provider-cookie-capture/providers.js`
- `internal/docs/provider-cookie-capture-extension-2034.md`
- `src/app/(dashboard)/dashboard/providers/[id]/CookieImportModal.js`
- `src/app/(dashboard)/dashboard/providers/[id]/CookieImportModal.stories.jsx`
- `src/lib/providers/cookieImport/contract.js`
- `src/shared/constants/providers.js`
- `src/shared/utils/cookieImportContract.js`
- `tests/unit/provider-cookie-capture-extension.test.js`
- `tests/unit/veoaifree-capture-completeness.test.js`
- `tests/unit/veoaifree-cookie-name-contract.test.js`
- `tests/unit/veoaifree-existing-session-picker.test.js`
- `tests/unit/veoaifree-web-session-capture.test.js`

### slice-130 (1 paths)

- `tests/unit/mistral-stt-source-contract.test.js`

### slice-131 (7 paths)

- `internal/docs/combo-runtime-2266.md`
- `open-sse/services/combo/affinity.js`
- `open-sse/services/combo/planning.js`
- `open-sse/services/combo/rotation.js`
- `open-sse/services/combo/runtimeState.js`
- `open-sse/services/combo/scoring.js`
- `tests/unit/arch-2266-combo-runtime.test.js`

### slice-134 (1 paths)

- `src/app/api/oauth/kiro/api-key/route.js`

### slice-136 (1 paths)

- `tests/unit/upscale-staging-reference-boundary.test.js`

### slice-137 (2 paths)

- `cli/README.md`
- `cli/src/cli/menus/providers.js`

### slice-141 (1 paths)

- `tests/unit/nanogpt-native-audio-formats.test.js`

### slice-142 (1 paths)

- `tests/unit/fireworks-image-source-contract.test.js`

### slice-143 (10 paths)

- `docs/providers/claude-code.mdx`
- `docs/providers/codex.mdx`
- `docs/providers/gemini-cli.mdx`
- `open-sse/services/tokenRefresh/providers.js`
- `src/app/api/oauth/[provider]/[action]/route.js`
- `src/app/api/providers/[id]/models/modelsConfig.js`
- `src/lib/oauth/providers.js`
- `tests/e2e/storybook-surfaces.json`
- `tests/unit/codex-refresh-token.test.js`
- `tests/unit/register-auth-01-parity.test.js`

### slice-144 (6 paths)

- `docs/operations/provider-test-unavailable.md`
- `src/app/(dashboard)/dashboard/providers/[id]/AddApiKeyModal.js`
- `src/app/(dashboard)/dashboard/providers/components/ConnectionsCard.js`
- `src/app/api/providers/validate/route.js`
- `src/shared/components/EditConnectionModal.js`
- `tests/unit/media-credential-validation-contract.test.js`

### slice-145 (1 paths)

- `tests/unit/ideogram-native-request-contract.test.js`

### slice-146 (2 paths)

- `internal/docs/anthropic-usage-limit-2034.md`
- `tests/unit/anthropic-credit-quota-21440.test.js`

### slice-148 (1 paths)

- `tests/unit/xiaomi-503-replay.test.js`

### slice-150 (1 paths)

- `tools/oxlint/anti-slop/index.bundle.js`

### slice-ACCOUNT-FALLBACK (4 paths)

- `docs/features/error-rules-and-egress-cooldown.mdx`
- `open-sse/services/accountFallback.js`
- `open-sse/services/anthropicAccountCredit.js`
- `src/sse/services/auth/accountErrors.js`

### slice-AGY-SIGNATURE-STORE-RESIDUAL (1 paths)

- `open-sse/services/thoughtSignatureStore.js`

### slice-BEDROCK_EMBEDDING (9 paths)

- `internal/docs/port-reports/native-bedrock-embedding.md`
- `open-sse/services/providerParity/native-bedrock-embedding/adapter.js`
- `open-sse/services/providerParity/native-bedrock-embedding/config.js`
- `open-sse/services/providerParity/native-bedrock-embedding/discovery.js`
- `open-sse/services/providerParity/native-bedrock-embedding/http.js`
- `open-sse/services/providerParity/native-bedrock-embedding/index.js`
- `open-sse/services/providerParity/native-bedrock-embedding/registration.json`
- `open-sse/services/providerParity/native-bedrock-embedding/request.js`
- `tests/unit/native-bedrock-embedding.test.js`

### slice-CHATCORE-COMPRESSION-ACCOUNTING (1 paths)

- `open-sse/handlers/chatCore.js`

### slice-CLI-OAUTH (4 paths)

- `cli/src/cli/api/client.js`
- `cli/src/cli/utils/oauthFlow.js`
- `internal/docs/cli-oauth-flow-ownership-2034.md`
- `tests/unit/cli-provider-flow-ownership.test.js`

### slice-CLOVA_STUDIO_EMBEDDING (8 paths)

- `internal/docs/port-reports/native-clova-studio-embedding.md`
- `open-sse/services/providerParity/native-clova-studio-embedding/adapter.js`
- `open-sse/services/providerParity/native-clova-studio-embedding/config.js`
- `open-sse/services/providerParity/native-clova-studio-embedding/http.js`
- `open-sse/services/providerParity/native-clova-studio-embedding/index.js`
- `open-sse/services/providerParity/native-clova-studio-embedding/registration.json`
- `open-sse/services/providerParity/native-clova-studio-embedding/request.js`
- `tests/unit/native-clova-studio-embedding.test.js`

### slice-CODEX_SEARCH_SEARCH (7 paths)

- `internal/docs/port-reports/native-codex-search-search.md`
- `open-sse/services/providerParity/native-codex-search-search/adapter.js`
- `open-sse/services/providerParity/native-codex-search-search/config.js`
- `open-sse/services/providerParity/native-codex-search-search/index.js`
- `open-sse/services/providerParity/native-codex-search-search/registration.json`
- `open-sse/services/providerParity/native-codex-search-search/service.js`
- `tests/unit/native-codex-search-search.test.js`

### slice-COMPRESSION (8 paths)

- `internal/docs/compression-pipeline-2289.md`
- `open-sse/handlers/chatCore/compressionHook.js`
- `open-sse/services/compression/engines/headroomAdapter.js`
- `open-sse/services/compression/fidelityGate.js`
- `open-sse/services/compression/stage.js`
- `open-sse/services/compression/telemetry.js`
- `src/shared/utils/compressionConfig.js`
- `tests/unit/arch-2289-compression-pipeline.test.js`

### slice-DASHSCOPE_IMAGE (8 paths)

- `internal/docs/port-reports/native-dashscope-image.md`
- `open-sse/services/providerParity/native-dashscope-image/config.js`
- `open-sse/services/providerParity/native-dashscope-image/http.js`
- `open-sse/services/providerParity/native-dashscope-image/image.js`
- `open-sse/services/providerParity/native-dashscope-image/index.js`
- `open-sse/services/providerParity/native-dashscope-image/regions.js`
- `open-sse/services/providerParity/native-dashscope-image/registration.json`
- `tests/unit/native-dashscope-image.test.js`

### slice-DASHSCOPE_TTS (7 paths)

- `internal/docs/port-reports/native-dashscope-tts.md`
- `open-sse/services/providerParity/native-dashscope-tts/config.js`
- `open-sse/services/providerParity/native-dashscope-tts/http.js`
- `open-sse/services/providerParity/native-dashscope-tts/index.js`
- `open-sse/services/providerParity/native-dashscope-tts/registration.json`
- `open-sse/services/providerParity/native-dashscope-tts/tts.js`
- `tests/unit/native-dashscope-tts.test.js`

### slice-DASHSCOPE_VIDEO (8 paths)

- `internal/docs/port-reports/native-dashscope-video.md`
- `open-sse/services/providerParity/native-dashscope-video/adapter.js`
- `open-sse/services/providerParity/native-dashscope-video/config.js`
- `open-sse/services/providerParity/native-dashscope-video/index.js`
- `open-sse/services/providerParity/native-dashscope-video/job.js`
- `open-sse/services/providerParity/native-dashscope-video/registration.json`
- `open-sse/services/providerParity/native-dashscope-video/request.js`
- `tests/unit/native-dashscope-video.test.js`

### slice-DEEPGRAM_TTS (8 paths)

- `internal/docs/port-reports/native-deepgram-tts.md`
- `open-sse/services/providerParity/native-deepgram-tts/config.js`
- `open-sse/services/providerParity/native-deepgram-tts/discovery.js`
- `open-sse/services/providerParity/native-deepgram-tts/http.js`
- `open-sse/services/providerParity/native-deepgram-tts/index.js`
- `open-sse/services/providerParity/native-deepgram-tts/registration.json`
- `open-sse/services/providerParity/native-deepgram-tts/tts.js`
- `tests/unit/native-deepgram-tts.test.js`

### slice-DUCKDUCKGO_SEARCH_SEARCH (7 paths)

- `internal/docs/port-reports/native-duckduckgo-search-search.md`
- `open-sse/services/providerParity/native-duckduckgo-search-search/adapter.js`
- `open-sse/services/providerParity/native-duckduckgo-search-search/config.js`
- `open-sse/services/providerParity/native-duckduckgo-search-search/index.js`
- `open-sse/services/providerParity/native-duckduckgo-search-search/registration.json`
- `open-sse/services/providerParity/native-duckduckgo-search-search/service.js`
- `tests/unit/native-duckduckgo-search-search.test.js`

### slice-ELEVENLABS_MUSIC (6 paths)

- `internal/docs/port-reports/native-elevenlabs-music.md`
- `open-sse/services/providerParity/native-elevenlabs-music/config.js`
- `open-sse/services/providerParity/native-elevenlabs-music/index.js`
- `open-sse/services/providerParity/native-elevenlabs-music/registration.json`
- `open-sse/services/providerParity/native-elevenlabs-music/transport.js`
- `tests/unit/native-elevenlabs-music.test.js`

### slice-FAL_HTTP_WEBSOCKET (10 paths)

- `internal/docs/port-reports/native-fal-http-websocket.md`
- `open-sse/services/providerParity/native-fal-http-websocket/config.js`
- `open-sse/services/providerParity/native-fal-http-websocket/endpoint.js`
- `open-sse/services/providerParity/native-fal-http-websocket/httpWebsocket.js`
- `open-sse/services/providerParity/native-fal-http-websocket/index.js`
- `open-sse/services/providerParity/native-fal-http-websocket/realtimeAlias.js`
- `open-sse/services/providerParity/native-fal-http-websocket/registration.json`
- `open-sse/services/providerParity/native-fal-http-websocket/reply.js`
- `open-sse/services/providerParity/native-fal-http-websocket/schema.js`
- `tests/unit/native-fal-http-websocket.test.js`

### slice-FAL_REALTIME (10 paths)

- `internal/docs/port-reports/native-fal-realtime.md`
- `open-sse/services/providerParity/native-fal-realtime/config.js`
- `open-sse/services/providerParity/native-fal-realtime/index.js`
- `open-sse/services/providerParity/native-fal-realtime/msgpack.js`
- `open-sse/services/providerParity/native-fal-realtime/realtime.js`
- `open-sse/services/providerParity/native-fal-realtime/realtimeSchema.json`
- `open-sse/services/providerParity/native-fal-realtime/registration.json`
- `open-sse/services/providerParity/native-fal-realtime/schema.js`
- `open-sse/services/providerParity/native-fal-realtime/socket.js`
- `tests/unit/native-fal-realtime.test.js`

### slice-FIRECRAWL_SEARCH (7 paths)

- `internal/docs/port-reports/native-firecrawl-search.md`
- `open-sse/services/providerParity/native-firecrawl-search/adapter.js`
- `open-sse/services/providerParity/native-firecrawl-search/config.js`
- `open-sse/services/providerParity/native-firecrawl-search/index.js`
- `open-sse/services/providerParity/native-firecrawl-search/registration.json`
- `open-sse/services/providerParity/native-firecrawl-search/service.js`
- `tests/unit/native-firecrawl-search.test.js`

### slice-FIREWORKS_IMAGE (6 paths)

- `internal/docs/port-reports/native-fireworks-image.md`
- `open-sse/services/providerParity/native-fireworks-image/config.js`
- `open-sse/services/providerParity/native-fireworks-image/image.js`
- `open-sse/services/providerParity/native-fireworks-image/index.js`
- `open-sse/services/providerParity/native-fireworks-image/registration.json`
- `tests/unit/native-fireworks-image.test.js`

### slice-FISHAUDIO_TTS (8 paths)

- `internal/docs/port-reports/native-fishaudio-tts.md`
- `open-sse/services/providerParity/native-fishaudio-tts/config.js`
- `open-sse/services/providerParity/native-fishaudio-tts/http.js`
- `open-sse/services/providerParity/native-fishaudio-tts/index.js`
- `open-sse/services/providerParity/native-fishaudio-tts/registration.json`
- `open-sse/services/providerParity/native-fishaudio-tts/tts.js`
- `open-sse/services/providerParity/native-fishaudio-tts/voices.js`
- `tests/unit/native-fishaudio-tts.test.js`

### slice-GLADIA_STT (7 paths)

- `internal/docs/port-reports/native-gladia-stt.md`
- `open-sse/services/providerParity/native-gladia-stt/config.js`
- `open-sse/services/providerParity/native-gladia-stt/http.js`
- `open-sse/services/providerParity/native-gladia-stt/index.js`
- `open-sse/services/providerParity/native-gladia-stt/registration.json`
- `open-sse/services/providerParity/native-gladia-stt/stt.js`
- `tests/unit/native-gladia-stt.test.js`

### slice-GOOGLE_MUSIC (7 paths)

- `internal/docs/port-reports/native-google-music.md`
- `open-sse/services/providerParity/native-google-music/config.js`
- `open-sse/services/providerParity/native-google-music/discovery.js`
- `open-sse/services/providerParity/native-google-music/index.js`
- `open-sse/services/providerParity/native-google-music/registration.json`
- `open-sse/services/providerParity/native-google-music/transport.js`
- `tests/unit/native-google-music.test.js`

### slice-GOOGLE_STT (9 paths)

- `internal/docs/port-reports/native-google-stt.md`
- `open-sse/services/providerParity/native-google-stt/config.js`
- `open-sse/services/providerParity/native-google-stt/convert.js`
- `open-sse/services/providerParity/native-google-stt/index.js`
- `open-sse/services/providerParity/native-google-stt/registration.json`
- `open-sse/services/providerParity/native-google-stt/request.js`
- `open-sse/services/providerParity/native-google-stt/socket.js`
- `open-sse/services/providerParity/native-google-stt/stt.js`
- `tests/unit/native-google-stt.test.js`

### slice-HUGGINGFACE_TTS (7 paths)

- `internal/docs/port-reports/native-huggingface-tts.md`
- `open-sse/services/providerParity/native-huggingface-tts/config.js`
- `open-sse/services/providerParity/native-huggingface-tts/http.js`
- `open-sse/services/providerParity/native-huggingface-tts/index.js`
- `open-sse/services/providerParity/native-huggingface-tts/registration.json`
- `open-sse/services/providerParity/native-huggingface-tts/tts.js`
- `tests/unit/native-huggingface-tts.test.js`

### slice-HYPERBOLIC_TTS (7 paths)

- `internal/docs/port-reports/native-hyperbolic-tts.md`
- `open-sse/services/providerParity/native-hyperbolic-tts/config.js`
- `open-sse/services/providerParity/native-hyperbolic-tts/http.js`
- `open-sse/services/providerParity/native-hyperbolic-tts/index.js`
- `open-sse/services/providerParity/native-hyperbolic-tts/registration.json`
- `open-sse/services/providerParity/native-hyperbolic-tts/tts.js`
- `tests/unit/native-hyperbolic-tts.test.js`

### slice-IDEOGRAM_IMAGE (7 paths)

- `internal/docs/port-reports/native-ideogram-image.md`
- `open-sse/services/providerParity/native-ideogram-image/config.js`
- `open-sse/services/providerParity/native-ideogram-image/http.js`
- `open-sse/services/providerParity/native-ideogram-image/image.js`
- `open-sse/services/providerParity/native-ideogram-image/index.js`
- `open-sse/services/providerParity/native-ideogram-image/registration.json`
- `tests/unit/native-ideogram-image.test.js`

### slice-IMAGE_UPSCALE (13 paths)

- `internal/docs/port-reports/native-image-upscale.md`
- `open-sse/services/providerParity/native-image-upscale/adobeFirefly.js`
- `open-sse/services/providerParity/native-image-upscale/config.js`
- `open-sse/services/providerParity/native-image-upscale/http.js`
- `open-sse/services/providerParity/native-image-upscale/index.js`
- `open-sse/services/providerParity/native-image-upscale/media.js`
- `open-sse/services/providerParity/native-image-upscale/registration.json`
- `open-sse/services/providerParity/native-image-upscale/request.js`
- `open-sse/services/providerParity/native-image-upscale/result.js`
- `open-sse/services/providerParity/native-image-upscale/stability.js`
- `open-sse/services/providerParity/native-image-upscale/syntx.js`
- `open-sse/services/providerParity/native-image-upscale/topaz.js`
- `tests/unit/native-image-upscale.test.js`

### slice-JINA_SEARCH_SEARCH (7 paths)

- `internal/docs/port-reports/native-jina-search-search.md`
- `open-sse/services/providerParity/native-jina-search-search/adapter.js`
- `open-sse/services/providerParity/native-jina-search-search/config.js`
- `open-sse/services/providerParity/native-jina-search-search/index.js`
- `open-sse/services/providerParity/native-jina-search-search/registration.json`
- `open-sse/services/providerParity/native-jina-search-search/service.js`
- `tests/unit/native-jina-search-search.test.js`

### slice-KIMI_SEARCH_SEARCH (7 paths)

- `internal/docs/port-reports/native-kimi-search-search.md`
- `open-sse/services/providerParity/native-kimi-search-search/adapter.js`
- `open-sse/services/providerParity/native-kimi-search-search/config.js`
- `open-sse/services/providerParity/native-kimi-search-search/index.js`
- `open-sse/services/providerParity/native-kimi-search-search/registration.json`
- `open-sse/services/providerParity/native-kimi-search-search/service.js`
- `tests/unit/native-kimi-search-search.test.js`

### slice-LMARENA_CHAT_CATALOG (7 paths)

- `internal/docs/port-reports/native-lmarena-chat-catalog.md`
- `open-sse/services/providerParity/native-lmarena-chat-catalog/config.js`
- `open-sse/services/providerParity/native-lmarena-chat-catalog/contract.js`
- `open-sse/services/providerParity/native-lmarena-chat-catalog/index.js`
- `open-sse/services/providerParity/native-lmarena-chat-catalog/registration.json`
- `open-sse/services/providerParity/native-lmarena-chat-catalog/resolver.js`
- `tests/unit/native-lmarena-chat-catalog.test.js`

### slice-LMARENA_IMAGE (7 paths)

- `internal/docs/port-reports/native-lmarena-image.md`
- `open-sse/services/providerParity/native-lmarena-image/adapter.js`
- `open-sse/services/providerParity/native-lmarena-image/config.js`
- `open-sse/services/providerParity/native-lmarena-image/contract.js`
- `open-sse/services/providerParity/native-lmarena-image/index.js`
- `open-sse/services/providerParity/native-lmarena-image/registration.json`
- `tests/unit/native-lmarena-image.test.js`

### slice-MISTRAL_STT (7 paths)

- `internal/docs/port-reports/native-mistral-stt.md`
- `open-sse/services/providerParity/native-mistral-stt/config.js`
- `open-sse/services/providerParity/native-mistral-stt/http.js`
- `open-sse/services/providerParity/native-mistral-stt/index.js`
- `open-sse/services/providerParity/native-mistral-stt/registration.json`
- `open-sse/services/providerParity/native-mistral-stt/stt.js`
- `tests/unit/native-mistral-stt.test.js`

### slice-MIXEDBREAD_EMBEDDING (8 paths)

- `internal/docs/port-reports/native-mixedbread-embedding.md`
- `open-sse/services/providerParity/native-mixedbread-embedding/adapter.js`
- `open-sse/services/providerParity/native-mixedbread-embedding/config.js`
- `open-sse/services/providerParity/native-mixedbread-embedding/http.js`
- `open-sse/services/providerParity/native-mixedbread-embedding/index.js`
- `open-sse/services/providerParity/native-mixedbread-embedding/registration.json`
- `open-sse/services/providerParity/native-mixedbread-embedding/request.js`
- `tests/unit/native-mixedbread-embedding.test.js`

### slice-NANOGPT_EMBEDDING (8 paths)

- `internal/docs/port-reports/native-nanogpt-embedding.md`
- `open-sse/services/providerParity/native-nanogpt-embedding/adapter.js`
- `open-sse/services/providerParity/native-nanogpt-embedding/config.js`
- `open-sse/services/providerParity/native-nanogpt-embedding/http.js`
- `open-sse/services/providerParity/native-nanogpt-embedding/index.js`
- `open-sse/services/providerParity/native-nanogpt-embedding/registration.json`
- `open-sse/services/providerParity/native-nanogpt-embedding/request.js`
- `tests/unit/native-nanogpt-embedding.test.js`

### slice-NANOGPT_IMAGE (7 paths)

- `internal/docs/port-reports/native-nanogpt-image.md`
- `open-sse/services/providerParity/native-nanogpt-image/config.js`
- `open-sse/services/providerParity/native-nanogpt-image/http.js`
- `open-sse/services/providerParity/native-nanogpt-image/image.js`
- `open-sse/services/providerParity/native-nanogpt-image/index.js`
- `open-sse/services/providerParity/native-nanogpt-image/registration.json`
- `tests/unit/native-nanogpt-image.test.js`

### slice-NANOGPT_TTS_STT (10 paths)

- `internal/docs/port-reports/native-nanogpt-tts-stt.md`
- `open-sse/services/providerParity/native-nanogpt-tts-stt/config.js`
- `open-sse/services/providerParity/native-nanogpt-tts-stt/http.js`
- `open-sse/services/providerParity/native-nanogpt-tts-stt/index.js`
- `open-sse/services/providerParity/native-nanogpt-tts-stt/pcm.js`
- `open-sse/services/providerParity/native-nanogpt-tts-stt/registration.json`
- `open-sse/services/providerParity/native-nanogpt-tts-stt/stt.js`
- `open-sse/services/providerParity/native-nanogpt-tts-stt/subtitles.js`
- `open-sse/services/providerParity/native-nanogpt-tts-stt/tts.js`
- `tests/unit/native-nanogpt-tts-stt.test.js`

### slice-OAUTH-CLAUDE (4 paths)

- `internal/docs/port-reports/provider-signin-claude-parity.md`
- `src/lib/oauth/providerParity/claude/exchange.js`
- `src/lib/oauth/providerParity/claude/registration.json`
- `tests/unit/provider-signin-claude-parity.test.js`

### slice-OAUTH-CLINE (5 paths)

- `internal/docs/port-reports/provider-signin-cline-parity.md`
- `src/lib/oauth/providerParity/cline/exchange.js`
- `src/lib/oauth/providerParity/cline/headers.js`
- `src/lib/oauth/providerParity/cline/registration.json`
- `tests/unit/provider-signin-cline-parity.test.js`

### slice-OAUTH-CLINEPASS (4 paths)

- `internal/docs/port-reports/provider-signin-clinepass-parity.md`
- `src/lib/oauth/providerParity/clinepass/exchange.js`
- `src/lib/oauth/providerParity/clinepass/registration.json`
- `tests/unit/provider-signin-clinepass-parity.test.js`

### slice-OAUTH-CODEBUDDY (4 paths)

- `internal/docs/port-reports/provider-signin-codebuddy-parity.md`
- `src/lib/oauth/providerParity/codebuddy/registration.json`
- `src/lib/oauth/providerParity/codebuddy/state.js`
- `tests/unit/provider-signin-codebuddy-parity.test.js`

### slice-OAUTH-CODEX (8 paths)

- `internal/docs/port-reports/provider-signin-codex-exchange-parity.md`
- `internal/docs/port-reports/provider-signin-codex-parity.md`
- `internal/docs/port-reports/provider-signin-codex-restoration.md`
- `src/lib/oauth/codexImportRecord.js`
- `src/lib/oauth/providerParity/codex/index.js`
- `src/lib/oauth/providerParity/codex/registration.json`
- `tests/unit/provider-signin-codex-exchange-parity.test.js`
- `tests/unit/provider-signin-codex-parity.test.js`

### slice-OAUTH-COPILOT (6 paths)

- `internal/docs/port-reports/provider-signin-copilot-parity.md`
- `src/lib/oauth/gheCopilotProvider.js`
- `src/lib/oauth/providerParity/copilot/gheConnection.js`
- `src/lib/oauth/providerParity/copilot/index.js`
- `src/lib/oauth/providerParity/copilot/registration.json`
- `tests/unit/provider-signin-copilot-parity.test.js`

### slice-OAUTH-CURSOR (6 paths)

- `internal/docs/port-reports/provider-signin-cursor-parity.md`
- `src/lib/oauth/providerParity/cursor/index.js`
- `src/lib/oauth/providerParity/cursor/registration.json`
- `src/lib/oauth/services/cursor.js`
- `src/lib/oauth/services/cursorLogin.js`
- `tests/unit/provider-signin-cursor-parity.test.js`

### slice-OAUTH-DEVIN (4 paths)

- `internal/docs/port-reports/provider-signin-devin-parity.md`
- `src/lib/oauth/providerParity/devin/import.js`
- `src/lib/oauth/providerParity/devin/registration.json`
- `tests/unit/provider-signin-devin-parity.test.js`

### slice-OAUTH-GAPGPT (7 paths)

- `internal/docs/port-reports/provider-signin-gapgpt-parity.md`
- `src/lib/oauth/providerParity/gapgpt/config.js`
- `src/lib/oauth/providerParity/gapgpt/index.js`
- `src/lib/oauth/providerParity/gapgpt/loopback.js`
- `src/lib/oauth/providerParity/gapgpt/provider.js`
- `src/lib/oauth/providerParity/gapgpt/registration.json`
- `tests/unit/provider-signin-gapgpt-parity.test.js`

### slice-OAUTH-GEMINI_CLI (4 paths)

- `internal/docs/port-reports/provider-signin-gemini-cli-parity.md`
- `src/lib/oauth/providerParity/gemini-cli/index.js`
- `src/lib/oauth/providerParity/gemini-cli/registration.json`
- `tests/unit/provider-signin-gemini-cli-parity.test.js`

### slice-OAUTH-GITLAB (5 paths)

- `internal/docs/port-reports/provider-signin-gitlab-parity.md`
- `src/lib/oauth/providerParity/gitlab/directAccess.js`
- `src/lib/oauth/providerParity/gitlab/oauthBinding.js`
- `src/lib/oauth/providerParity/gitlab/registration.json`
- `tests/unit/provider-signin-gitlab-parity.test.js`

### slice-OAUTH-IFLOW (4 paths)

- `internal/docs/port-reports/provider-signin-iflow-parity.md`
- `src/lib/oauth/providerParity/iflow/cookie.js`
- `src/lib/oauth/providerParity/iflow/registration.json`
- `tests/unit/provider-signin-iflow-parity.test.js`

### slice-OAUTH-KILOCODE (4 paths)

- `internal/docs/port-reports/provider-signin-kilocode-parity.md`
- `src/lib/oauth/providerParity/kilocode/errors.js`
- `src/lib/oauth/providerParity/kilocode/registration.json`
- `tests/unit/provider-signin-kilocode-parity.test.js`

### slice-OAUTH-KIMI (6 paths)

- `internal/docs/port-reports/provider-signin-kimi-parity.md`
- `src/lib/oauth/providerParity/kimi/config.js`
- `src/lib/oauth/providerParity/kimi/identity.js`
- `src/lib/oauth/providerParity/kimi/index.js`
- `src/lib/oauth/providerParity/kimi/registration.json`
- `tests/unit/provider-signin-kimi-parity.test.js`

### slice-OAUTH-KIRO (8 paths)

- `internal/docs/port-reports/provider-signin-kiro-parity.md`
- `src/lib/oauth/kiroExternalIdp.js`
- `src/lib/oauth/kiroRefreshFailure.js`
- `src/lib/oauth/providerParity/kiro/index.js`
- `src/lib/oauth/providerParity/kiro/registration.json`
- `src/lib/oauth/services/kiro.js`
- `tests/unit/provider-signin-kiro-continuity.test.js`
- `tests/unit/provider-signin-kiro-parity.test.js`

### slice-OAUTH-MINIMAX_CODE (5 paths)

- `internal/docs/port-reports/provider-signin-minimax-code-parity.md`
- `src/lib/oauth/providerParity/minimax-code/registration.json`
- `src/lib/oauth/providerParity/minimax-code/web.js`
- `src/lib/oauth/services/minimax-code.js`
- `tests/unit/provider-signin-minimax-code-parity.test.js`

### slice-OAUTH-MUSE_CODE (4 paths)

- `internal/docs/port-reports/provider-signin-muse-code-parity.md`
- `src/lib/oauth/providerParity/muse-code/device.js`
- `src/lib/oauth/providerParity/muse-code/registration.json`
- `tests/unit/provider-signin-muse-code-parity.test.js`

### slice-OAUTH-QODER (5 paths)

- `internal/docs/port-reports/provider-signin-qoder-parity.md`
- `src/lib/oauth/providerParity/qoder/modes.js`
- `src/lib/oauth/providerParity/qoder/registration.json`
- `src/lib/oauth/services/qoder.js`
- `tests/unit/provider-signin-qoder-parity.test.js`

### slice-OAUTH-QWEN (5 paths)

- `internal/docs/port-reports/provider-signin-qwen-parity.md`
- `src/lib/oauth/providerParity/qwen/index.js`
- `src/lib/oauth/providerParity/qwen/registration.json`
- `src/lib/oauth/services/qwen.js`
- `tests/unit/provider-signin-qwen-parity.test.js`

### slice-OAUTH-TRAE (4 paths)

- `internal/docs/port-reports/provider-signin-trae-parity.md`
- `src/lib/oauth/providerParity/trae/callback.js`
- `src/lib/oauth/providerParity/trae/registration.json`
- `tests/unit/provider-signin-trae-parity.test.js`

### slice-OAUTH-XAI_GROK_CLI (7 paths)

- `internal/docs/port-reports/provider-signin-xai-grok-cli-parity.md`
- `src/lib/oauth/providerParity/xai-grok-cli/device.js`
- `src/lib/oauth/providerParity/xai-grok-cli/discovery.js`
- `src/lib/oauth/providerParity/xai-grok-cli/index.js`
- `src/lib/oauth/providerParity/xai-grok-cli/oauthError.js`
- `src/lib/oauth/providerParity/xai-grok-cli/registration.json`
- `tests/unit/provider-signin-xai-grok-cli-parity.test.js`

### slice-OAUTH-ZED_HOSTED (1 paths)

- `src/lib/oauth/providerParity/zed-hosted/registration.json`

### slice-OCR_AZURE_DOCUMENT_INTELLIGENCE (6 paths)

- `internal/docs/port-reports/native-ocr-azure-document-intelligence.md`
- `open-sse/services/providerParity/native-ocr-azure-document-intelligence/adapter.js`
- `open-sse/services/providerParity/native-ocr-azure-document-intelligence/config.js`
- `open-sse/services/providerParity/native-ocr-azure-document-intelligence/index.js`
- `open-sse/services/providerParity/native-ocr-azure-document-intelligence/registration.json`
- `tests/unit/native-ocr-azure-document-intelligence.test.js`

### slice-OCR_FOUNDATION (9 paths)

- `internal/docs/port-reports/native-ocr-foundation.md`
- `open-sse/services/providerParity/native-ocr-foundation/adapter.js`
- `open-sse/services/providerParity/native-ocr-foundation/config.js`
- `open-sse/services/providerParity/native-ocr-foundation/core.js`
- `open-sse/services/providerParity/native-ocr-foundation/http.js`
- `open-sse/services/providerParity/native-ocr-foundation/index.js`
- `open-sse/services/providerParity/native-ocr-foundation/registration.json`
- `open-sse/services/providerParity/native-ocr-foundation/request.js`
- `tests/unit/native-ocr-foundation.test.js`

### slice-OCR_MISTRAL (6 paths)

- `internal/docs/port-reports/native-ocr-mistral.md`
- `open-sse/services/providerParity/native-ocr-mistral/adapter.js`
- `open-sse/services/providerParity/native-ocr-mistral/config.js`
- `open-sse/services/providerParity/native-ocr-mistral/index.js`
- `open-sse/services/providerParity/native-ocr-mistral/registration.json`
- `tests/unit/native-ocr-mistral.test.js`

### slice-OCR_VERTEX_DEEPSEEK_OCR (8 paths)

- `internal/docs/port-reports/native-ocr-vertex-deepseek-ocr.md`
- `open-sse/services/providerParity/native-ocr-vertex-deepseek-ocr/adapter.js`
- `open-sse/services/providerParity/native-ocr-vertex-deepseek-ocr/auth.js`
- `open-sse/services/providerParity/native-ocr-vertex-deepseek-ocr/config.js`
- `open-sse/services/providerParity/native-ocr-vertex-deepseek-ocr/index.js`
- `open-sse/services/providerParity/native-ocr-vertex-deepseek-ocr/ocr.js`
- `open-sse/services/providerParity/native-ocr-vertex-deepseek-ocr/registration.json`
- `tests/unit/native-ocr-vertex-deepseek-ocr.test.js`

### slice-POLLINATIONS_TTS_STT (8 paths)

- `internal/docs/port-reports/native-pollinations-tts-stt.md`
- `open-sse/services/providerParity/native-pollinations-tts-stt/config.js`
- `open-sse/services/providerParity/native-pollinations-tts-stt/http.js`
- `open-sse/services/providerParity/native-pollinations-tts-stt/index.js`
- `open-sse/services/providerParity/native-pollinations-tts-stt/registration.json`
- `open-sse/services/providerParity/native-pollinations-tts-stt/stt.js`
- `open-sse/services/providerParity/native-pollinations-tts-stt/tts.js`
- `tests/unit/native-pollinations-tts-stt.test.js`

### slice-REGISTRATION-FINAL (15 paths)

- `docs/providers/catalog.mdx`
- `docs/providers/meta.json`
- `open-sse/providers/registry/codex.js`
- `open-sse/providers/registry/deapi.js`
- `open-sse/providers/registry/deepinfra.js`
- `open-sse/providers/registry/fal-ai.js`
- `open-sse/providers/registry/haiper.js`
- `open-sse/providers/registry/index.js`
- `open-sse/providers/registry/kie.js`
- `open-sse/providers/registry/leonardo.js`
- `open-sse/providers/registry/novita.js`
- `open-sse/providers/registry/runwayml.js`
- `open-sse/providers/registry/segmind.js`
- `open-sse/providers/registry/veoaifree-web.js`
- `open-sse/providers/registry/vertex.js`

### slice-REVAI_STT (7 paths)

- `internal/docs/port-reports/native-revai-stt.md`
- `open-sse/services/providerParity/native-revai-stt/config.js`
- `open-sse/services/providerParity/native-revai-stt/http.js`
- `open-sse/services/providerParity/native-revai-stt/index.js`
- `open-sse/services/providerParity/native-revai-stt/registration.json`
- `open-sse/services/providerParity/native-revai-stt/stt.js`
- `tests/unit/native-revai-stt.test.js`

### slice-SENSENOVA_IMAGE (7 paths)

- `internal/docs/port-reports/native-sensenova-image.md`
- `open-sse/services/providerParity/native-sensenova-image/config.js`
- `open-sse/services/providerParity/native-sensenova-image/http.js`
- `open-sse/services/providerParity/native-sensenova-image/image.js`
- `open-sse/services/providerParity/native-sensenova-image/index.js`
- `open-sse/services/providerParity/native-sensenova-image/registration.json`
- `tests/unit/native-sensenova-image.test.js`

### slice-SILICONFLOW_RERANK (7 paths)

- `internal/docs/port-reports/native-siliconflow-rerank.md`
- `open-sse/services/providerParity/native-siliconflow-rerank/adapter.js`
- `open-sse/services/providerParity/native-siliconflow-rerank/config.js`
- `open-sse/services/providerParity/native-siliconflow-rerank/index.js`
- `open-sse/services/providerParity/native-siliconflow-rerank/registration.json`
- `open-sse/services/providerParity/native-siliconflow-rerank/service.js`
- `tests/unit/native-siliconflow-rerank.test.js`

### slice-SONIOX_TTS_STT (8 paths)

- `internal/docs/port-reports/native-soniox-tts-stt.md`
- `open-sse/services/providerParity/native-soniox-tts-stt/config.js`
- `open-sse/services/providerParity/native-soniox-tts-stt/http.js`
- `open-sse/services/providerParity/native-soniox-tts-stt/index.js`
- `open-sse/services/providerParity/native-soniox-tts-stt/registration.json`
- `open-sse/services/providerParity/native-soniox-tts-stt/stt.js`
- `open-sse/services/providerParity/native-soniox-tts-stt/tts.js`
- `tests/unit/native-soniox-tts-stt.test.js`

### slice-SPEECHMATICS_STT (7 paths)

- `internal/docs/port-reports/native-speechmatics-stt.md`
- `open-sse/services/providerParity/native-speechmatics-stt/config.js`
- `open-sse/services/providerParity/native-speechmatics-stt/http.js`
- `open-sse/services/providerParity/native-speechmatics-stt/index.js`
- `open-sse/services/providerParity/native-speechmatics-stt/registration.json`
- `open-sse/services/providerParity/native-speechmatics-stt/stt.js`
- `tests/unit/native-speechmatics-stt.test.js`

### slice-SSE-TO-JSON-CODEX-BILLING (1 paths)

- `open-sse/handlers/chatCore/sseToJsonHandler.js`

### slice-SYNTX_CHAT_AUTH (12 paths)

- `internal/docs/port-reports/native-syntx-chat-auth.md`
- `open-sse/services/providerParity/native-syntx-chat-auth/auth.js`
- `open-sse/services/providerParity/native-syntx-chat-auth/chat.js`
- `open-sse/services/providerParity/native-syntx-chat-auth/config.js`
- `open-sse/services/providerParity/native-syntx-chat-auth/executor.js`
- `open-sse/services/providerParity/native-syntx-chat-auth/images.js`
- `open-sse/services/providerParity/native-syntx-chat-auth/index.js`
- `open-sse/services/providerParity/native-syntx-chat-auth/models.js`
- `open-sse/services/providerParity/native-syntx-chat-auth/registration.json`
- `open-sse/services/providerParity/native-syntx-chat-auth/sessions.js`
- `open-sse/services/providerParity/native-syntx-chat-auth/transport.js`
- `tests/unit/native-syntx-chat-auth.test.js`

### slice-SYNTX_MEDIA (11 paths)

- `internal/docs/port-reports/native-syntx-media.md`
- `open-sse/services/providerParity/native-syntx-media/adapters.js`
- `open-sse/services/providerParity/native-syntx-media/auth.js`
- `open-sse/services/providerParity/native-syntx-media/config.js`
- `open-sse/services/providerParity/native-syntx-media/download.js`
- `open-sse/services/providerParity/native-syntx-media/http.js`
- `open-sse/services/providerParity/native-syntx-media/index.js`
- `open-sse/services/providerParity/native-syntx-media/job.js`
- `open-sse/services/providerParity/native-syntx-media/providerOptions.js`
- `open-sse/services/providerParity/native-syntx-media/registration.json`
- `tests/unit/native-syntx-media.test.js`

### slice-TOGETHER_RERANK (7 paths)

- `internal/docs/port-reports/native-together-rerank.md`
- `open-sse/services/providerParity/native-together-rerank/adapter.js`
- `open-sse/services/providerParity/native-together-rerank/config.js`
- `open-sse/services/providerParity/native-together-rerank/index.js`
- `open-sse/services/providerParity/native-together-rerank/registration.json`
- `open-sse/services/providerParity/native-together-rerank/service.js`
- `tests/unit/native-together-rerank.test.js`

### slice-TOPAZ_IMAGE (7 paths)

- `internal/docs/port-reports/native-topaz-image.md`
- `open-sse/services/providerParity/native-topaz-image/config.js`
- `open-sse/services/providerParity/native-topaz-image/http.js`
- `open-sse/services/providerParity/native-topaz-image/image.js`
- `open-sse/services/providerParity/native-topaz-image/index.js`
- `open-sse/services/providerParity/native-topaz-image/registration.json`
- `tests/unit/native-topaz-image.test.js`

### slice-TTOKEN (7 paths)

- `open-sse/services/providerParity/native-ttoken/README.md`
- `open-sse/services/providerParity/native-ttoken/config.js`
- `open-sse/services/providerParity/native-ttoken/discovery.js`
- `open-sse/services/providerParity/native-ttoken/index.js`
- `open-sse/services/providerParity/native-ttoken/registration.json`
- `tests/unit/native-ttoken-provider.test.js`
- `tests/unit/native-ttoken-staged.test.js`

### slice-UC_CHAT (13 paths)

- `internal/docs/port-reports/native-uc-chat.md`
- `open-sse/services/providerParity/native-uc-chat/attachmentExecutor.js`
- `open-sse/services/providerParity/native-uc-chat/attachments.js`
- `open-sse/services/providerParity/native-uc-chat/catalog.js`
- `open-sse/services/providerParity/native-uc-chat/config.js`
- `open-sse/services/providerParity/native-uc-chat/executor.js`
- `open-sse/services/providerParity/native-uc-chat/index.js`
- `open-sse/services/providerParity/native-uc-chat/protocol.js`
- `open-sse/services/providerParity/native-uc-chat/registration.json`
- `open-sse/services/providerParity/native-uc-chat/stream.js`
- `open-sse/services/providerParity/native-uc-chat/toolDialect.js`
- `open-sse/services/providerParity/native-uc-chat/ws.js`
- `tests/unit/native-uc-chat.test.js`

### slice-UC_SIGNIN (9 paths)

- `internal/docs/port-reports/native-uc-signin.md`
- `open-sse/services/providerParity/native-uc-signin/config.js`
- `open-sse/services/providerParity/native-uc-signin/cookieImport.js`
- `open-sse/services/providerParity/native-uc-signin/index.js`
- `open-sse/services/providerParity/native-uc-signin/registration.json`
- `open-sse/services/providerParity/native-uc-signin/session.js`
- `open-sse/services/providerParity/native-uc-signin/signin.js`
- `open-sse/services/providerParity/native-uc-signin/transport.js`
- `tests/unit/native-uc-signin.test.js`

### slice-UPSTAGE_EMBEDDING (8 paths)

- `internal/docs/port-reports/native-upstage-embedding.md`
- `open-sse/services/providerParity/native-upstage-embedding/adapter.js`
- `open-sse/services/providerParity/native-upstage-embedding/config.js`
- `open-sse/services/providerParity/native-upstage-embedding/http.js`
- `open-sse/services/providerParity/native-upstage-embedding/index.js`
- `open-sse/services/providerParity/native-upstage-embedding/registration.json`
- `open-sse/services/providerParity/native-upstage-embedding/request.js`
- `tests/unit/native-upstage-embedding.test.js`

### slice-VERTEX_TTS_STT (4 paths)

- `internal/docs/port-reports/native-vertex-tts-stt.md`
- `open-sse/services/providerParity/native-vertex-tts-stt/config.js`
- `open-sse/services/providerParity/native-vertex-tts-stt/registration.json`
- `tests/unit/native-vertex-tts-stt.test.js`

### slice-XIAOMI_TTS (7 paths)

- `internal/docs/port-reports/native-xiaomi-tts.md`
- `open-sse/services/providerParity/native-xiaomi-tts/config.js`
- `open-sse/services/providerParity/native-xiaomi-tts/http.js`
- `open-sse/services/providerParity/native-xiaomi-tts/index.js`
- `open-sse/services/providerParity/native-xiaomi-tts/registration.json`
- `open-sse/services/providerParity/native-xiaomi-tts/tts.js`
- `tests/unit/native-xiaomi-tts.test.js`

### slice-XQUIK_SEARCH (7 paths)

- `internal/docs/port-reports/native-xquik-search.md`
- `open-sse/services/providerParity/native-xquik-search/adapter.js`
- `open-sse/services/providerParity/native-xquik-search/config.js`
- `open-sse/services/providerParity/native-xquik-search/index.js`
- `open-sse/services/providerParity/native-xquik-search/registration.json`
- `open-sse/services/providerParity/native-xquik-search/service.js`
- `tests/unit/native-xquik-search.test.js`

### slice-ZAI_SEARCH_SEARCH (7 paths)

- `internal/docs/port-reports/native-zai-search-search.md`
- `open-sse/services/providerParity/native-zai-search-search/adapter.js`
- `open-sse/services/providerParity/native-zai-search-search/config.js`
- `open-sse/services/providerParity/native-zai-search-search/index.js`
- `open-sse/services/providerParity/native-zai-search-search/registration.json`
- `open-sse/services/providerParity/native-zai-search-search/service.js`
- `tests/unit/native-zai-search-search.test.js`

## Dependencies, provenance, gates

Recovery order: account/replay/database/CLI/compression/logging architecture foundations first; dependent providers next; central registration/catalog/routing/import residuals last. Preserve queued registration owners. When import edges create a cycle, merge the smallest coherent groups and update each path once. The final registration/catalog/routing/import residual batch remains last.

Private checkpoint records inspected for this task did not expose a native launch `usedFamily` joined to frozen source-patch identity. Accordingly author families remain unresolved where that exact evidence is absent; Git identity is not used. Any private reference stays under `~/checkpoint-evidence`; tracked reports contain only opaque author-set IDs. Unknown provenance is not READY.

Required gates for eventual candidate dispatch remain: source-preserving preparation, scoped related gate against the exact changed paths, docs/catalog/inventory checks when applicable, commitlint range/title, and exact outside-family review. This report task did not run installs, tests, builds, browser checks, or full inventory.


## Corrections from exact-closure and coverage audit

- Claim count: 31 paths are claimed by open PRs (#2722: 5, #2727: 26). 28 are byte-identical to their claim-head blob (`claimCoverage`, `claimKind: blob-equal`). 3 are partial (`partialClaimCoverage`) and now carry residual slice dispositions: `slice-CHATCORE-COMPRESSION-ACCOUNTING`, `slice-SSE-TO-JSON-CODEX-BILLING`, `slice-AGY-SIGNATURE-STORE-RESIDUAL`. The prior validation (`claimedRows` 5, `sliceRows` 774) miscounted the #2727 rows; the corrected counts are in `validation`.
- Coverage basis: claim heads 886df9aa and 9bd0a92 are not ancestors of the frozen tip or of main, and none of the 18 claimed source SHAs is reachable from either head (`claimSourceCommitReachability`). Coverage is therefore per-path blob equality, not SHA ancestry or pathname. None of the 779 rows is marked landed; no frozen blob equals its main blob.
- Ordering conflict (open decision, not resolved here): `slice-REGISTRATION-FINAL` (13 code files) is recorded as last, but its own exact closure is closed (445 files, no in-779 member outside its 13 files, 0 drift). Exact closures show that COMPRESSION, FAL_REALTIME, LMARENA_IMAGE, OAUTH-CURSOR, CLI-OAUTH, ACCOUNT-FALLBACK, and the chatCore and SSE residual slices import the provider registry and therefore need it first. The signature-store residual does not. Options: (a) promote the 13 registry code files ahead of those groups (closure-safe); (b) keep registration last and mark those groups not-ready. No group is READY under either option until a maintainer picks one.
- Test cycle: COMPRESSION's arch-2289 test reaches chatCore.js, and the chatCore residual needs COMPRESSION sources. This is not a source cycle: COMPRESSION sources land first, chatCore residual second, the test last.
- Zai: local candidate 9493964d (on dc624113) is not an ancestor of the frozen tip, so none of its content is in the frozen tree by SHA. Keep the later Zai proof normalization (held locally pending the client-proof cross-provider fix) when the chatCore residual lands; do not overwrite it.
- Resolver note: the one unresolved closure entry is a comment-only example in `src/lib/oauth/services/minimax-code.js` line 5; it is not a runtime edge.
- Private provenance remains unresolved; authors are opaque. This revision adds no model or execution names.
