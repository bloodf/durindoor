# Live upstream census, November 28, 2026

Status: DONE_WITH_CONCERNS. Inventory collection is complete for the pinned snapshots. Behavioral parity remains unresolved for the objects listed in the JSON companion. No tracker comment was posted.

## Authority and preserved evidence

The live tracker snapshots show #1072 and #1073 closed. This report proposes comment text for bookkeeping only and does not reopen either issue. #2034 and #2331 are open; #1300 is closed.

The renewed work order requires a complete current inventory until the v5 release and supersedes the earlier frozen-only collection limit. The older freeze remains historical evidence, including its exact heads and prior dispositions. This report does not edit or discard those records, take implementation ownership, or authorize a merge.

Read AGENTS.md, internal/docs/README.md, internal/docs/ai-tooling.md, all captured #1072/#1073 comments, the #2034/#1300/Full Review tracker records, and the port-report SHA index. The writing pass used the unslop skill. No agents were started.

The canonical upstreams are decolua/9router and cheaper-inference/OmniRoute. The earlier diegosouzapw/OmniRoute name redirects to the latter, as recorded in [the prior census](2026-11-27-full-parity-refresh.md). The [freeze metadata](v5-upstream-freeze.json), [9router heads](v5-freeze-9router-open-prs.json), [OmniRoute heads](v5-freeze-omniroute-open-prs.json), and [frozen-only handoff](2026-11-28-current-upstream-refresh.md) are preserved.

## Collection and completeness

Live evidence was collected on 2026-11-28 from 10:55:10.903776 UTC through the final head recheck at 10:58:48.738713 UTC. Exact per-call timestamps are retained in the companion.

Local checkout at collection: `d7674709e54b137006fe6cd38c34ff0bc4ddd605`. Collection used authenticated read-only `gh api --paginate`, with `per_page=100`. The installed gh lacks `--slurp`; concatenated JSON objects were decoded without dropping pages. PR pagination output is coalesced by the installed command, so every numbered page was independently fetched through an empty terminal page. Those collections have identical PR-number/full-head sets. No inventory call failed after correcting the unsupported flag. Snapshots are sequential and are not an atomic GitHub view.

| Repository | Branch and exact observed head | Commits after tracker disposition pin | Open PRs |
| --- | --- | ---: | ---: |
| decolua/9router | master `5ae63d22847e07042e235b40e1d926b65e509013` | 0 | 1376 |
| cheaper-inference/OmniRoute | release/v3.8.55 `5c36ba1c90a680b715e65dff8d8ea2f9699edcf6` | 384 | 638 |

The 9router baseline is `5ae63d22847e07042e235b40e1d926b65e509013`. OmniRoute is deliberately collected from the tracker handoff pin `6d99c052a58d8de0771b211c1181bbc1e3e354ef`, rather than assuming a later inventory head closes every behavior. [The later complete ledger](1073-nov26-pm4.md) ends at `4de5c9b65f4cd1f966dbdf09c9d6ff510baa97a1`; a separate comparison from there has 354 commits. Thus the broad 384-row ledger includes 30 previously dispositioned overlap rows and misses no later commit. The [three November 27 batch ledgers](omni-nov27-160-commits-batch-1.md) record the later interval through `5f8bc1e794e0b6cfc84445be1ffa77dcd943d345`; batch 1 explicitly retains pending rows. Neither this pin nor the frozen `3e23a8afe026a4980926c2fcab5b1fcfabb995c4` is treated as a completed-parity baseline. A pinned comparison after that frozen head contains 20 commits.

- decolua/9router PR collection: 2026-11-28T10:55:16.721531+00:00 through 2026-11-28T10:55:40.450606+00:00. Explicit page counts: 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 76, 0. Commit comparison pages: [0]; total 0, unique SHAs verified. Head recheck at 2026-11-28T10:58:48.304639+00:00 was unchanged.
- cheaper-inference/OmniRoute PR collection: 2026-11-28T10:55:41.290513+00:00 through 2026-11-28T10:55:52.875093+00:00. Explicit page counts: 100, 100, 100, 100, 100, 100, 38, 0. Commit comparison pages: [100, 100, 100, 84]; total 384, unique SHAs verified. Head recheck at 2026-11-28T10:58:48.738713+00:00 was unchanged.

All exact endpoint strings, observation intervals, compare merge bases, previous frozen PR heads, current PR bases, draft flags and full object rows are in [the JSON companion](2026-11-28-live-upstream-census.json). The 384 compare commits are unique and equal the API total; compare pagination covers 100, 100, 100 and 84 commits. The separate 354-row comparison covers 100, 100, 100 and 54.

Relative to the freeze, 9router has 1 new PR, 1 revised head and 1,374 unchanged heads. OmniRoute has 15 new PRs, 20 revised heads, 603 unchanged heads, and 5 formerly open PRs no longer in the open collection: #21078, #21209, #21356, #21404 and #21411. Absence from the open list does not prove a merge.

## Per-object dispositions and unresolved evidence

The companion contains 2,398 upstream rows: 384 commits and 2,014 currently open PRs. Every row has an exact identity, status and reason. Existing dispositions quote their original wording and cite the exact report line. Evidence excerpts are stored once in evidence_catalog and referenced by path and line from each row. A citation means the prior disposition exists; it does not claim that this census reran its tests or proved the whole patch at current main.

| Repository | Object type | Existing disposition recorded | Pending evidence |
| --- | --- | ---: | ---: |
| decolua/9router | pull_request | 845 | 531 |
| cheaper-inference/OmniRoute | pull_request | 144 | 494 |
| cheaper-inference/OmniRoute | commit | 177 | 207 |

There are 1,232 pending objects: 531 9router PRs, 494 OmniRoute PRs and 207 OmniRoute commits. This is an evidence-reconciliation count, not a count of missing features. The exact exhaustive list is unresolved_objects in the companion. Each has a reason and any matching evidence. It includes explicit candidate/unresolved verdicts, provider-only scope exclusions, objects without an exact-SHA disposition row, and every new or revised live head. Abbreviated-only references can remain pending. Inventory matches, title similarity and file-path overlap never establish parity. Two preferred exact-SHA excerpts plus the selected disposition citation per object are retained; evidence_match_count records the full match count.

Historical ported/already-present/not-applicable wording is retained as existing_disposition_recorded, not upgraded into a fresh acceptance claim. Scope exclusions and pending revisions require owner review. A report saying a worker ported a slice is not proof that its local PR merged. The 37 changed/new PRs have complete paginated file lists in their rows, used only to bound proposed review units.

## Live new and revised PR heads

| Source | PR | Exact current head | Relation to freeze |
| --- | ---: | --- | --- |
| decolua/9router | [#5912](https://github.com/decolua/9router/pull/5912) | `3e094d7e9ff37f3da94786bda981d8018def64b0` | new_since_freeze |
| decolua/9router | [#5571](https://github.com/decolua/9router/pull/5571) | `fe020436ca014b07172c9ae43d8ffb1a0b368e15` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#21491](https://github.com/cheaper-inference/OmniRoute/pull/21491) | `0906b38dba376f209f935804b01a3972459cb83f` | new_since_freeze |
| cheaper-inference/OmniRoute | [#21490](https://github.com/cheaper-inference/OmniRoute/pull/21490) | `d07328beccfc20a19c91904972a1dbfa1aee325f` | new_since_freeze |
| cheaper-inference/OmniRoute | [#21489](https://github.com/cheaper-inference/OmniRoute/pull/21489) | `c61d88330e8bf074851559c2e779b2380b90502e` | new_since_freeze |
| cheaper-inference/OmniRoute | [#21488](https://github.com/cheaper-inference/OmniRoute/pull/21488) | `84900b668df7e54744fff06d86217907120b4c0d` | new_since_freeze |
| cheaper-inference/OmniRoute | [#21487](https://github.com/cheaper-inference/OmniRoute/pull/21487) | `551ed9f7139ed1f31eacedb111b864cadcdd97b6` | new_since_freeze |
| cheaper-inference/OmniRoute | [#21486](https://github.com/cheaper-inference/OmniRoute/pull/21486) | `ace844d24b5eca34b17cc9a6fa7d5a69b6027a99` | new_since_freeze |
| cheaper-inference/OmniRoute | [#21485](https://github.com/cheaper-inference/OmniRoute/pull/21485) | `5dc5fe7285b9201eba3dbf886e81048837822707` | new_since_freeze |
| cheaper-inference/OmniRoute | [#21484](https://github.com/cheaper-inference/OmniRoute/pull/21484) | `f8c22909830c0c57ab0f0adc57da3c1701084149` | new_since_freeze |
| cheaper-inference/OmniRoute | [#21483](https://github.com/cheaper-inference/OmniRoute/pull/21483) | `a8bff36933d02e5354cb2f6b17a9691387d09007` | new_since_freeze |
| cheaper-inference/OmniRoute | [#21480](https://github.com/cheaper-inference/OmniRoute/pull/21480) | `c981a587ff5777927814219dd47eaaa0340ec636` | new_since_freeze |
| cheaper-inference/OmniRoute | [#21479](https://github.com/cheaper-inference/OmniRoute/pull/21479) | `47156b40128e53ac3ef0e26053325e4ee8bccb5f` | new_since_freeze |
| cheaper-inference/OmniRoute | [#21478](https://github.com/cheaper-inference/OmniRoute/pull/21478) | `98793ec139d6d413a0ddbdbfbc6705395d0497e4` | new_since_freeze |
| cheaper-inference/OmniRoute | [#21477](https://github.com/cheaper-inference/OmniRoute/pull/21477) | `3b4cc03a2285f0ef02b0c67140de61c64a3a70de` | new_since_freeze |
| cheaper-inference/OmniRoute | [#21476](https://github.com/cheaper-inference/OmniRoute/pull/21476) | `5d329b40964a636eb0f613c26b78ed2585f740c2` | new_since_freeze |
| cheaper-inference/OmniRoute | [#21475](https://github.com/cheaper-inference/OmniRoute/pull/21475) | `e42e272740735fa00088a07f127f4b5edbeabad9` | new_since_freeze |
| cheaper-inference/OmniRoute | [#21474](https://github.com/cheaper-inference/OmniRoute/pull/21474) | `0feadb3e806e92e413b521a1a797b609219b4db9` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#21473](https://github.com/cheaper-inference/OmniRoute/pull/21473) | `c78a12d471d281d4e79ca60a0d8f005397c7304c` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#21466](https://github.com/cheaper-inference/OmniRoute/pull/21466) | `52082251dc526607b96bc12f2055ea8ad9ecd0ad` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#21465](https://github.com/cheaper-inference/OmniRoute/pull/21465) | `5daffe25eb38459eea3bc913480390cbbdebc7eb` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#21462](https://github.com/cheaper-inference/OmniRoute/pull/21462) | `a5a8dd73552fd277c04a216a1718e3a943690ad2` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#21450](https://github.com/cheaper-inference/OmniRoute/pull/21450) | `1fc7176a97cd890a0dda01309fd313e94bf9de6d` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#21449](https://github.com/cheaper-inference/OmniRoute/pull/21449) | `3cc9d09ddef7f50d72283fef00e3db673c4f4628` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#21442](https://github.com/cheaper-inference/OmniRoute/pull/21442) | `10a63864948afdfa162ac546418932253e665449` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#21437](https://github.com/cheaper-inference/OmniRoute/pull/21437) | `b508fe132345ad0fb1b9989d3a76b6c5aa8f3b7f` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#21412](https://github.com/cheaper-inference/OmniRoute/pull/21412) | `3e10deb5d582d5f964722bf74dadb45e6fb353a4` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#21407](https://github.com/cheaper-inference/OmniRoute/pull/21407) | `db3bbf4265be4684c6c19a2a10bfc3e3218167a4` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#21405](https://github.com/cheaper-inference/OmniRoute/pull/21405) | `e2abb53d35be62ca06c68675ff1293dd4edd3ac3` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#21106](https://github.com/cheaper-inference/OmniRoute/pull/21106) | `f810f0e70a71f378590be4ed974bbcd0f5c43674` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#20868](https://github.com/cheaper-inference/OmniRoute/pull/20868) | `d5998389afc94cd4ecd3682e8a1947ff20c60596` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#20844](https://github.com/cheaper-inference/OmniRoute/pull/20844) | `b3244226fbce0d0fa3440f440789646644fcb02a` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#20796](https://github.com/cheaper-inference/OmniRoute/pull/20796) | `67d7d523043b88ed4b5113fd91ff86d1bfd91c5b` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#20678](https://github.com/cheaper-inference/OmniRoute/pull/20678) | `56d563529209720577a1f33bdb1464e6e122957a` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#20549](https://github.com/cheaper-inference/OmniRoute/pull/20549) | `e783a12faeefe5503fbbd8e1f825719f3054f045` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#20391](https://github.com/cheaper-inference/OmniRoute/pull/20391) | `5c36ba1c90a680b715e65dff8d8ea2f9699edcf6` | changed_since_freeze |
| cheaper-inference/OmniRoute | [#19679](https://github.com/cheaper-inference/OmniRoute/pull/19679) | `4cbcf6430f5f49d3f67c631da2356ce71e4151d3` | changed_since_freeze |

Every row above is pending exact-head evidence. Its prior frozen head remains in the JSON when one exists. New CI/docs/translation rows are not declared inapplicable from their titles; their owners must verify the changed paths and local equivalent.

## Ownership and merge lock

The [#1072 freeze comment](https://github.com/bloodf/durindoor/issues/1072#issuecomment-7230442320) assigns 9router to sync; [#1073](https://github.com/bloodf/durindoor/issues/1073#issuecomment-7230442456) assigns OmniRoute to review. The renewed inventory changes the collection boundary, not these assignments. The review lane retains the sole merge lock. No proposal below is a claim or permission to bypass it.

The [#1073 correction](https://github.com/bloodf/durindoor/issues/1073#issuecomment-7227691558) explicitly preserves auth ownership of #21439, #21440, #21441 and any #21443 implementation. Keep 9router #3366 with auth. Preserve the prior Nous, TrustedRouter, Cursor, Liquid, OpenRouter discovery, Devin and reasoning claims. Catalog #21435/#21432, refresh #21427, TTL, visibility #21433 and usage follow-ups retain their existing owners. Read [the provider incremental census](2026-11-27-provider-incremental-census.md) together with the later tracker correction; its earlier “no active claim” wording does not revoke a later claim.

Provider activation, credential capture and private-stage recovery remain under [#2034](https://github.com/bloodf/durindoor/issues/2034). Its [latest captured checkpoint](https://github.com/bloodf/durindoor/issues/2034#issuecomment-7237239768) records Train 8/9 progress and further unqualified recovery. Mocked or staged adapters do not establish public registration or live acceptance. #2689 remains a recovery source. #2719/#2725 Bedrock and #2727 signatures remain separately owned.

[#1300](https://github.com/bloodf/durindoor/issues/1300) is closed. Its [acceptance comment](https://github.com/bloodf/durindoor/issues/1300#issuecomment-7081474750) names bloodf as owner and carries Firefox/WebKit, Storybook backlog and S21 legacy removal to #1067. Do not reopen upstream UI integration as a duplicate. [Full Review #2331](https://github.com/bloodf/durindoor/issues/2331) is open; the [latest captured review record](https://github.com/bloodf/durindoor/issues/2331#issuecomment-7188556293) is bounded at `fe4b550e2` and lists findings and active fixes. It does not prove newer main changes reviewed.

The [#2696 correction](https://github.com/bloodf/durindoor/issues/1072#issuecomment-7227691269) supersedes the earlier ready notice. This census does not count its historical draft as landed from a report reference. Its absence from the live open-PR set does not settle its outcome.

### Current DurinDoor open PRs

Older tracker comments are retained as URL/timestamp/body-hash/excerpt records; each tracker's last seven comments remain in full. Full raw API collections remain in private scratch.

All 18 PR bodies and exact API heads were read and preserved in local_open_prs in the companion. The API head wins over stale head text in a PR body. Existing authors and stack ordering are preserved. These snapshots do not constitute review approval.

| PR | Exact API head | Existing scope |
| --- | --- | --- |
| [#2738](https://github.com/bloodf/durindoor/pull/2738) | `35a0f3c71bff769c0b33527f901eaba6ca84a56e` | refactor(dashboard): split combos and playground, move three web executors onto the session base |
| [#2737](https://github.com/bloodf/durindoor/pull/2737) | `e53e9650a6e4e14819540ad5ebc4023b609c815b` | docs: index Z.ai request proof isolation notes |
| [#2727](https://github.com/bloodf/durindoor/pull/2727) | `9bd0a92ac4221e439e9e84440db58e6c35e66198` | fix(antigravity): isolate signature replay and preserve failed writes |
| [#2725](https://github.com/bloodf/durindoor/pull/2725) | `1d128e86e052397affee4f75af269ee2d4cf28b9` | fix(bedrock): classify discovery body deadlines consistently |
| [#2724](https://github.com/bloodf/durindoor/pull/2724) | `a5110a8dcfaa4174760b52948f8a855240233720` | test: split the vitest suite into unit and integration projects |
| [#2719](https://github.com/bloodf/durindoor/pull/2719) | `bf9b826e3ec31f301c582b39ef83b8ae47eedbd3` | feat(bedrock): stage bounded credential-isolated model discovery |
| [#2716](https://github.com/bloodf/durindoor/pull/2716) | `47876e55f5fa049e27ce7b036825e691d1fdeb08` | perf(stream): decode SSE frames once for observing stages |
| [#2708](https://github.com/bloodf/durindoor/pull/2708) | `5722701a01da2921cf94b37117d511ff58df7180` | fix(auth): validate refresh persistence on background and request paths |
| [#2705](https://github.com/bloodf/durindoor/pull/2705) | `ed59fcc83423fef742e20886dad928bf8fc53955` | refactor: architecture review part 3 for provider pages and catalogs |
| [#2695](https://github.com/bloodf/durindoor/pull/2695) | `c862b331c653458a2c4a03e24f000688818efb87` | fix(storybook): reconcile Firefly review story inventory |
| [#2692](https://github.com/bloodf/durindoor/pull/2692) | `c82c529ffcea55bae8216bd83a95afe7977892fc` | docs: remove duplicate OpenAI batch input limits section |
| [#2689](https://github.com/bloodf/durindoor/pull/2689) | `8f4fc37ee778aeb99f59e450de5ff932e95dae1b` | fix(providers): restore sign-in flows and stage native provider parity |
| [#2683](https://github.com/bloodf/durindoor/pull/2683) | `b7b31f1cdabaf0c101bc8d5daa662523ff28d349` | fix(ci): tighten browser checkpoint isolation |
| [#2680](https://github.com/bloodf/durindoor/pull/2680) | `c9be0660eb3ea88bf770bea245101340256b089c` | fix(thinking): reject reasoning on none-only models |
| [#2635](https://github.com/bloodf/durindoor/pull/2635) | `485a3ba0d2add5200a0fc1f86551094179d1943a` | fix: retain reasoning for unlisted OpenAI models |
| [#2633](https://github.com/bloodf/durindoor/pull/2633) | `f2ced2b0c44c6e13ed8bc877cc4e557735ed87f8` | fix: propagate client cancellation through media and Gemini |
| [#2632](https://github.com/bloodf/durindoor/pull/2632) | `8f472d883efd894dc0fe0d116e2b5ed0b973e9f7` | docs: regenerate provider catalog model counts |
| [#2627](https://github.com/bloodf/durindoor/pull/2627) | `dac6def1d98bba811a217f41f4f570032fecfcc5` | fix: resolve upstream port review findings |

### Proposed bounded units, not started

L01–L08 below cover disjoint source PR objects. File-list evidence scopes the review; it is not an implementation verdict. Existing owner confirmation and exact patch comparisons come first. Shared local paths must be serialized by the review lane.

| Unit | Source object | Owner to consult | Boundary |
| --- | --- | --- | --- |
| L01 | decolua/9router:PR#5912 | durindoor-sync; security/SSRF owner consultation | Deployment-configured internal search endpoint. Search dispatch and SSRF policy only. Do not weaken generic user-supplied destination protections; inspect deployment trust boundary and add no product work in this census. |
| L02 | decolua/9router:PR#5571 | #2034 provider/sign-in owner, coordinated with sync | MartLLM revised provider head. Provider identity, chat/image contract and admission only. Compare old frozen head with current head; do not duplicate private provider staging. |
| L03 | cheaper-inference/OmniRoute:PR#21486 | durindoor-review existing Nous claim | Nous live model listing and routing. Existing Nous provider discovery and routing only. Reconcile 9router #3363 disposition before a port. No new provider identity or credential flow. |
| L04 | cheaper-inference/OmniRoute:PR#21484 | #2034 auth owner | OIDC Secure single-use cookie deletion. OIDC callback cookie attributes only. Keep provider browser-cookie capture and unrelated session activation outside this unit. |
| L05 | cheaper-inference/OmniRoute:PR#21478 | #2034 embedding owner with review-lane coordination | Lemonade embedding model discovery and dimension metadata. Listing and inferred dimensions for embedding models only. Preserve staged Bedrock #2719/#2725 and private embedding activation ownership. |
| L06 | cheaper-inference/OmniRoute:PR#21477 | #2034 Antigravity transport owner | Opt-in Antigravity Go TLS sidecar. Sidecar transport feasibility/evidence only. Do not alter signature persistence owned by #2727 or endpoint classification owned by L07. No sidecar, install or service in this census. |
| L07 | cheaper-inference/OmniRoute:PR#21476 | durindoor-review routing owner, consult #2034 | Endpoint format precedence. Only /v1beta versus /antigravity classification. Keep transport, signatures and provider onboarding outside this unit. |
| L08 | cheaper-inference/OmniRoute:PR#21485 | durindoor-review existing gateway/compression owner | Oversized combo payload and CJK estimate. Only payload rejection and CJK estimation. Check #2627 adaptive-budget/combo scope before authorizing a port; no generic gateway refactor. |

The companion also defines 51 disjoint read-only evidence batches of at most 25 unresolved objects. Together with L01–L08, they cover all 1,232 pending identities exactly once. These are proposed evidence units, not new port jobs. Commit and PR identities can describe the same behavior; commit-to-PR association and overlap checks are required before creating implementation work. No merge or branch-sync commit is declared covered merely from its title.

## Proposed tracker comments, not posted

### #1072

> Live upstream inventory refreshed on 2026-11-28 under the renewed current-inventory request. 9router master remains at `5ae63d22847e07042e235b40e1d926b65e509013`; the commit interval is empty. All 1,376 open PRs are recorded at full heads, with explicit numbered-page verification. Relative to the frozen snapshot, #5912 is new and #5571 changed head. Both remain pending exact-diff evidence. Existing dispositions are preserved; 531 PR rows require evidence reconciliation or scope review, not 531 confirmed product gaps. Proposed search-endpoint and MartLLM reviews preserve sync/auth ownership. No comments, product changes, push or merge were made. Report: internal/docs/port-reports/2026-11-28-live-upstream-census.md and its JSON companion. The review lane keeps the merge lock.

### #1073

> Live upstream inventory refreshed on 2026-11-28 under the renewed current-inventory request. OmniRoute release/v3.8.55 is pinned at `5c36ba1c90a680b715e65dff8d8ea2f9699edcf6`. The census includes all 384 commits after the last tracker disposition pin, including 30 later-dispositioned overlap rows, and all 638 currently open PRs at exact heads. The separate comparison after the frozen head contains 20 commits. Explicit numbered PR pages agree with the paginated collection. Compared with the freeze, 15 PRs are new and 20 heads changed; all remain pending exact-head reconciliation. There are 494 pending PR evidence rows and 207 pending commit evidence rows, not confirmed missing-feature counts. Existing auth/provider, catalog, TTL, refresh, visibility, usage and review claims are preserved. Disjoint proposed review units and the full unresolved list are in internal/docs/port-reports/2026-11-28-live-upstream-census.md and its JSON companion. No tracker posts, product changes, push or merge were made. The review lane retains the merge lock.

## Validation and limits

The requested check is `timeout 295 node scripts/check-docs.mjs`, run with a stripped environment and private per-run HOME, DATA_DIR, TMPDIR and cache. Passed with exit code 0. The exact command, timestamps and private log directory are recorded in the companion. Only this report and its JSON companion are authorized changes. No install, provider request, service, machine setting, runtime data, .orq, product code, tests, scripts, manifests or existing report was changed. No global parity or v5 completion claim is made.
