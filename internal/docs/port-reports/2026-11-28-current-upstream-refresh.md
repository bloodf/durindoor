# Upstream refresh handoff, November 28, 2026

Status: **DONE_WITH_CONCERNS**. This is a freeze-bounded handoff, not a new live census and not a parity-complete claim. No product code, tests, scripts, generated files, package files, host state, or tracker comments were changed.

## Authority and boundary

The synchronization orchestrator restored sole ownership of the finite v5 freeze. That instruction supersedes the earlier rolling-refresh wording in this work order. The applicable boundary remains the owner freeze at `2026-11-27T23:49:25.752045+00:00`; upstream commits and PR revisions after that boundary are post-v5 backlog only. Do not create work units or issues for them before v5 ships.

This report uses the already captured freeze metadata, frozen PR snapshots, tracker comments, and existing census. It does not enumerate or disposition post-freeze commits or current upstream PR heads. It does not copy either frozen PR inventory into another census.

## Frozen source evidence

| Repository | Frozen default branch and head | Frozen open-PR inventory | Tracker ownership |
| --- | --- | --- | --- |
| [decolua/9router](https://github.com/decolua/9router) | `master` — `5ae63d22847e07042e235b40e1d926b65e509013` | 1,375 PRs; [captured snapshot](v5-freeze-9router-open-prs.json), SHA-256 `b69a288048a9467df5df26eb80b197fac0d4fc1e9fec3d046b68a2986315027a` | [#1072](https://github.com/bloodf/durindoor/issues/1072), sync lane |
| [cheaper-inference/OmniRoute](https://github.com/cheaper-inference/OmniRoute) | `release/v3.8.55` — `3e23a8afe026a4980926c2fcab5b1fcfabb995c4` | 628 PRs; [captured snapshot](v5-freeze-omniroute-open-prs.json), SHA-256 `1fd027b16e1a944d0e3d7a3ab90f608e0ec4671fa07d0fb44bce2e51eb559734` | [#1073](https://github.com/bloodf/durindoor/issues/1073), review lane |

The frozen metadata is [v5-upstream-freeze.json](v5-upstream-freeze.json), SHA-256 `ce6b01848234837de06ab0de4ab24c3c8b573c36147634718b4625d73584fad2`. The exact frozen tracker records are [#1072 comment 7230442320](https://github.com/bloodf/durindoor/issues/1072#issuecomment-7230442320) and [#1073 comment 7230442456](https://github.com/bloodf/durindoor/issues/1073#issuecomment-7230442456). Both preserve the same boundary and assign 9router to sync and OmniRoute to review.

## Existing dispositions and remaining frozen gaps

- 9router's frozen default-head commit interval is closed: [v5-9router-frozen-commit-coverage.md](v5-9router-frozen-commit-coverage.md) verifies the exact interval from `5ae63d...` to itself contains zero commits. It cites the separate disposition for the boundary release commit. This resolves only the frozen default-branch commit interval, not every historical PR or global parity.
- The [November 27 full parity census](2026-11-27-full-parity-refresh.md) remains the prior evidence ledger. It records its own source snapshots and dispositions; it does not supersede the later freeze pins. Do not transplant its moving-head findings onto a different frozen head or treat an inventory row as a disposition.
- The frozen OmniRoute snapshot has 628 open PR rows. The November 27 census has 626 OmniRoute open-PR rows; a local comparison of those captured records finds 45 frozen PR numbers absent from that census table. Those rows remain **unverified against existing dispositions** and are already enumerated in the frozen JSON. This handoff does not reproduce that inventory or claim the rows are gaps in product behavior. The review lane owns their freeze-bound reconciliation, using existing reports and tracker comments before assigning any work.
- The 27 November census records 188 OmniRoute commit rows against its own comparison baseline. That count is not a substitute for proving coverage through the frozen `3e23a8...` head. Existing report references and frozen pins must be reconciled by the review lane; this handoff does not claim complete frozen-commit disposition.

Use [v5-upstream-freeze.md](v5-upstream-freeze.md) as the procedural boundary and the two snapshot JSON files as the complete frozen PR inventories. Keep every unresolved result unresolved until its exact frozen SHA has evidence. No new port units are proposed here; the freeze owner explicitly defers new work to the post-v5 backlog.

## Existing DurinDoor ownership boundaries

- **Provider Sign-in, #2034:** provider registration, sign-in, credential capture, and related provider compatibility remain in the sign-in lane. The existing [Claude sign-in comparison](../claude-signin-parity-2034.md) and other #2034 reports are evidence, not authority to duplicate active sign-in work. Keep provider/auth files with that lane and reconcile any existing claimed paths before assignment.
- **V5 UI integration, #1300:** the tracker is closed. [The integration plan](../v5-production-integration.md) records S20 done, the integrated work in PRs #2324 and #2347, S21 deferred until #1067 accepts the release candidate, and remaining Firefox/WebKit acceptance under #1067. Do not reopen or duplicate product UI implementation from upstream inventory; UI-related source work remains subject to the existing V5 acceptance owner and gate.
- **Full Review, #2331 / OmniRoute review lane:** the tracker remains the broad review record; frozen ownership explicitly gives OmniRoute parity to the review lane. This handoff establishes no additional file-level claim for #2331. Preserve any claim documented in its tracker history and do not treat this report as a reassignment or as permission to duplicate the review lane's frozen census.

## Post-v5 handling

Any upstream objects already seen beyond the frozen heads or captured PR states are excluded from v5 disposition. They belong only in the single post-v5 backlog on #1072/#1073 after v5 ships. Do not publish later heads as frozen evidence, infer parity from title/path matches, or convert missing evidence into “not applicable.”

## Validation

The freeze JSON records the exact heads, PR counts, capture intervals, and snapshot hashes. Existing local evidence referenced above was read from the checked-in reports. No live provider behavior or application tests were run. The only required validation for this documentation-only handoff is `timeout 300 node scripts/check-docs.mjs`.
