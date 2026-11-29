# Provider upstream late-evening refresh, 2026-11-27

Read-only refresh. No product code, tests, scripts, registration, or GitHub writes. Only this report and the two inventory JSON files were written.

Capture: `2026-11-27T23:49:55Z` (first paginated PR call). Sequence: branch heads, then the 9router and OmniRoute open-PR collections, then the OmniRoute compare. Snapshots are sequential, not atomic.

## Sources and baselines

| Repo | Resolved default | Fixed baseline | Observed head | Result |
|---|---|---|---|---|
| decolua/9router | `master` `5ae63d22847e07042e235b40e1d926b65e509013` | `5ae63d22847e07042e235b40e1d926b65e509013` | same | `identical`, 0 commits. Unchanged. |
| cheaper-inference/OmniRoute (formerly `diegosouzapw/OmniRoute`, same repo id) | `release/v3.8.55` `3e23a8afe026a4980926c2fcab5b1fcfabb995c4` | `5f8bc1e794e0b6cfc84445be1ffa77dcd943d345` | `3e23a8af…` | `ahead`, 16 commits, 0 behind. |

The prior OmniRoute default head in the census (`c71f0065…`) and the night delta base (`b4ff3daa…`) are older pins. They are preserved as recorded and not used as the baseline here. `5f8bc1e7…` is the fixed baseline named in the request.

Private auth snapshot `8f4fc37ee778aeb99f59e450de5ff932e95dae1b` is not present in this checkout (`git cat-file` returned "not our ref"). It was not fetched. Its contents are not inspected here. Absence from this checkout is not evidence that the work is absent.

## Open PR inventories

Both files were written at `internal/docs/port-reports/`:

- `2026-11-27-9router-late-evening-inventory.json`: 1375 open PRs, 14 pages at `per_page=100`, numbers 1–5906, every `head` a full 40-character SHA, unique numbers and heads.
- `2026-11-27-omniroute-late-evening-inventory.json`: 628 open PRs, 7 pages, numbers 12816–21474, unique numbers and heads.

Count movement: the census recorded 626 OmniRoute open PRs at `c71f0065…`. The live count is 628 now. The 2-PR difference is not decomposed here. No prior inventory JSON exists for either repo, so there are no merged or closed source rows to group separately.

Each row carries `disposition_ref` = `<record file>:<line>` of the newest report that names the exact head SHA, or `pending:no-exact-head-record`. The same-head rule is applied: a row is referenced only when the full head string matches. `disposition_state` is an extra field. It is a keyword label on that record line (`pending-or-candidate`, `claimed`, `recorded-terminal`, `recorded-other`, or `pending` when no record exists). It is informational only. It does not upgrade or downgrade a record. The `disposition_ref` is the authority.

| Inventory | Rows | Keyword state on referenced record | Rows with pending-only ref |
|---|---:|---|---:|
| 9router | 1375 | recorded-terminal 998; recorded-other 320; pending-or-candidate 37; claimed 20 | 0 |
| OmniRoute | 628 | recorded-terminal 372; recorded-other 159; pending-or-candidate 9; pending (no record) 88 | 88 |

Unchanged counts: every 9router head is already named by some record, so no 9router row is unrecorded. Comparison with the census row counts was not performed.

## Changed default-branch commits since fixed baseline

Only OmniRoute moved. 16 commits, `5f8bc1e7…` → `3e23a8af…`. Each row names the exact commit SHA and a record or an explicit pending. The 160 commits in `c71f..5f8` are not repeated here; they already have three active ledger batches.

| Date | Commit | Subject | Full SHA | Disposition |
|---|---|---|---|---|
| 2026-11-24 | [`dbe1e1f9abb7`](https://github.com/cheaper-inference/OmniRoute/commit/dbe1e1f9abb7904971b9cc5ff9edc7961067e3eb) | fix(sse): count in-flight requests for the connection cap | `dbe1e1f9abb7904971b9cc5ff9edc7961067e3eb` | pending:no-exact-commit-record |
| 2026-11-24 | [`6019655f2477`](https://github.com/cheaper-inference/OmniRoute/commit/6019655f24770f900b9e43d8a60dd8f5f497d15c) | chore(sse): add the changelog fragment for the connection cap fix | `6019655f24770f900b9e43d8a60dd8f5f497d15c` | 2026-11-25-morning-upstream-delta.md:340 |
| 2026-11-25 | [`ef91fd917b07`](https://github.com/cheaper-inference/OmniRoute/commit/ef91fd917b078c4810d5a80a620941b2929bd221) | fix(sse): free the connection slot when a request aborts early | `ef91fd917b078c4810d5a80a620941b2929bd221` | pending:no-exact-commit-record |
| 2026-11-25 | [`46f38e4b0817`](https://github.com/cheaper-inference/OmniRoute/commit/46f38e4b0817ca11cf031c583cfb02fdcc5ea69f) | Merge remote-tracking branch 'origin/release/v3.8.55' into fix/backpressure-in-flight-21157 | `46f38e4b0817ca11cf031c583cfb02fdcc5ea69f` | pending:no-exact-commit-record |
| 2026-11-25 | [`98be226999f5`](https://github.com/cheaper-inference/OmniRoute/commit/98be226999f5cdceb2f3f85295896657142aa5ee) | refactor(sse): hold the connection slot in runWithConnectionSlot | `98be226999f5cdceb2f3f85295896657142aa5ee` | 1073-nov25-am-prs.md:49 |
| 2026-11-25 | [`aff99c555bde`](https://github.com/cheaper-inference/OmniRoute/commit/aff99c555bde24454ddbe7d010e096f9101c3ab9) | fix(api): keep custom headers when a node save omits them | `aff99c555bde24454ddbe7d010e096f9101c3ab9` | pending:no-exact-commit-record |
| 2026-11-26 | [`c7f38e8b256f`](https://github.com/cheaper-inference/OmniRoute/commit/c7f38e8b256f0b94c7ddd6f75f0056ce11b88002) | Merge release/v3.8.55 into fix/node-edit-keeps-custom-headers-21227 | `c7f38e8b256f0b94c7ddd6f75f0056ce11b88002` | pending:no-exact-commit-record |
| 2026-11-26 | [`1b2c183518ab`](https://github.com/cheaper-inference/OmniRoute/commit/1b2c183518ab843fd1a4137acd864bf79e9f3014) | fix(api): preserve connection header overrides on explicit node edits | `1b2c183518ab843fd1a4137acd864bf79e9f3014` | 2026-11-27-full-parity-refresh.md:1779 |
| 2026-11-26 | [`12dc8dd68462`](https://github.com/cheaper-inference/OmniRoute/commit/12dc8dd6846262ebc333b897df9597f610e1c08a) | Merge release/v3.8.55 into fix/backpressure-in-flight-21157 | `12dc8dd6846262ebc333b897df9597f610e1c08a` | 2026-11-27-full-parity-refresh.md:1801 |
| 2026-11-26 | [`b7592faf1eb6`](https://github.com/cheaper-inference/OmniRoute/commit/b7592faf1eb620c020afe2e85f732e7dbe030bf6) | docs: trim AGENTS.md and CLAUDE.md to what an agent cannot derive | `b7592faf1eb620c020afe2e85f732e7dbe030bf6` | pending:no-exact-commit-record |
| 2026-11-26 | [`96d930fa00dd`](https://github.com/cheaper-inference/OmniRoute/commit/96d930fa00ddc170988e59c698ecac501f86480c) | docs: qualify per-route checks and pass the confirmed worktree base | `96d930fa00ddc170988e59c698ecac501f86480c` | pending:no-exact-commit-record |
| 2026-11-27 | [`303d02750bce`](https://github.com/cheaper-inference/OmniRoute/commit/303d02750bce1ffb4ecf61c0c12966b4d186bc6e) | docs: restore the AUTO-COMBO reference row that the strategy docs test guards | `303d02750bce1ffb4ecf61c0c12966b4d186bc6e` | pending:no-exact-commit-record |
| 2026-11-27 | [`9acd2215083c`](https://github.com/cheaper-inference/OmniRoute/commit/9acd2215083c960885f47d94ea059aefb9672db3) | Merge branch 'release/v3.8.55' of https://github.com/cheaper-inference/OmniRoute into docs/agents-md-prompt-audit | `9acd2215083c960885f47d94ea059aefb9672db3` | 2026-11-27-full-parity-refresh.md:1722 |
| 2026-11-27 | [`d43552dc8400`](https://github.com/cheaper-inference/OmniRoute/commit/d43552dc84002c2a513492637776f513cc7e0cc9) | Merge PR #21163: fix(sse): count in-flight requests for the connection cap (@AyhamJo7) | `d43552dc84002c2a513492637776f513cc7e0cc9` | pending:no-exact-commit-record |
| 2026-11-27 | [`8cfdd4def808`](https://github.com/cheaper-inference/OmniRoute/commit/8cfdd4def8083eaefbabbf7b10a549dc0d5b7f4b) | Merge PR #21358: docs: trim AGENTS.md and CLAUDE.md to what an agent cannot derive (@diegosouzapw) | `8cfdd4def8083eaefbabbf7b10a549dc0d5b7f4b` | pending:no-exact-commit-record |
| 2026-11-27 | [`3e23a8afe026`](https://github.com/cheaper-inference/OmniRoute/commit/3e23a8afe026a4980926c2fcab5b1fcfabb995c4) | Merge PR #21228: fix(api): keep custom headers when a node save omits them (@AyhamJo7) | `3e23a8afe026a4980926c2fcab5b1fcfabb995c4` | pending:no-exact-commit-record |

Pending commits: 11. Recorded commits: 5. Pending means no exact-commit record yet. It does not mean the work is absent.

## Scope diff of changed default-branch files

Compare file list, 14 paths. Mapped against existing records by path name:

- SSE connection cap / backpressure: `src/sse/utils/backpressure.ts`, `src/sse/handlers/chat.ts`, plus tests under `tests/unit`. The path `backpressure` appears in 14 existing records (e.g. `open-prs-nov25-24-port-1.md`, `1073-heartbeat-and-circuit-lifecycle.md`). This is the in-flight / slot-release change from PR #21163 and #21157 work. Record coverage exists. No new behavior gap is asserted here.
- Node custom-header preservation: `src/app/api/provider-nodes/[id]/route.ts`, `src/app/api/providers/[id]/route.ts`, `src/lib/providers/compatibleNodeCreation.ts`, `src/lib/providers/compatibleNodeHeaders.ts` (added), `src/lib/db/providers/providerSpecificDataSecrets.ts`. This is PR #21228. `compatibleNodeHeaders` is named in `9router-5731-custom-headers-scope.md` and `1073-nov26-night.md`. `provider-nodes` appears in 45 records.
- Docs / changelog only: `AGENTS.md`, `CLAUDE.md`, `changelog.d/fixes/*`.

Head merges (`d43552dc`, `8cfdd4de`, `3e23a8af`) are not behavioral gaps by themselves. Behavior sits in the underlying PR commits listed above.

## New or changed behavioral intake

Only the two source-owned areas above changed behavior: SSE connection cap / slot release (PR #21163) and explicit node edits preserving connection headers (PR #21228). PR #21358 is docs-only. Both behavior areas already have record coverage. Ownership: not reassigned by this refresh. No candidate is marked ported or implemented by this report.

## Claims carried in the request (not re-decided here)

These are stated as claims and are not verified by this census:

- Auth owns qwen/qwOAuth, Gemini/Antigravity 21439/21440/21441, private Bedrock embedding/public registration.
- QwenCloud qwc2034 API-key region/discovery: temporary sync claim, stays with cortex.
- SenseNova and SigV4 discovery: returned to auth after 0 launches. Auth-only continuations `finish-sensenova-session-boundaries-local` and `stage-bedrock-sigv4-discovery-local`. Root original IDs dropped, not duplicated.
- Sync also holds TokenRouter 3047 dormant adapter, GapGPT request/usage/staging, BytePlus / Nara / xKiro / OpenRouter free catalog, TTL, visibility, usage, refresh. Review lane carries other provider claims. No implementation from this census.
- Scribe STT stage `open-sse/services/providerParity/native-elevenlabs-stt/**` with new test/report/manifest, source `3a17f7e`, is an auth claim. Final ElevenLabs registration batch owns alias / yieldToBareIds versus Kie `elevenlabs/speech-to-text` proof before activation. MUSIC/TTS unchanged.
- Moonshot 130fd / f86e unchanged, opt-in. `ai`→`.cn` intentional non-port reaffirmed. Absence not reopened.
- Nous 2707 landed as staging, not full public activation.

Local checkout evidence for these claims: `native-elevenlabs-stt`, `finish-sensenova-session-boundaries-local`, `stage-bedrock-sigv4-discovery-local`, `qwc2034`, and `130fd` appear in zero local records. The commit `3a17f7e` resolves locally. The auth-side branches were not readable from this checkout. Their absence from this tree is "missing or unreadable private auth commits", not "absent implementation".

Honored corrected reports (Obscurify / SenseNova / Bedrock / Qwen) rather than the stale blanket N/A or absence-as-N/A classifications. No blanket N/A was applied.

## Not done

- No source re-review of unchanged files and no re-implementation.
- No provider, live-account, probe, install, GitHub write, issue or PR action, test, generator, or registration.
- No merge, promotion, or fetch of the auth snapshot `8f4fc37e`.
- Root lint and 12-batch Vitest are not full clean-main CI or readiness.

## Validation

See the commands and results in the final report message for this unit.
