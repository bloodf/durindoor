# OmniRoute nov27 160-commit ledger, batch 3 (commit dispositions)

Status: **documentation only, read-only.** No product, test, script or website edits. No GitHub writes, PRs, issues, merges, installs, provider calls or head changes. The batch fills the per-commit ledger gap in [2026-11-27-provider-incremental-census.md](2026-11-27-provider-incremental-census.md), which recorded 160 commits but no per-SHA rows.

Coverage is **not 100%**. Of the 60 rows, 28 are `pending` gaps with no resolved disposition. They are listed separately below and are not counted as present.

## Scope and source

- Upstream compare: `cheaper-inference/OmniRoute` `c71f0065a7efe9230ec23b96a12253b050c4d7ad...5f8bc1e794e0b6cfc84445be1ffa77dcd943d345`, read with `gh api` pagination.
- Compare totals verified: `total_commits` 160, `commits` length 160, 160 unique SHAs, no duplicates, status `ahead`, `behind_by` 0.
- Selected slice: zero-based API `commits[100:160]`, 60 commits.
- First selected SHA: `00f1d7a7fb53bbf2f2988aaf37dadeb382f9752e`.
- Last selected SHA: `5f8bc1e794e0b6cfc84445be1ffa77dcd943d345`.
- Sibling batches own the other slices of the same compare order. This batch changes no other range.

## Method

1. Read the existing decision records for each selected PR and head, using the census, the [full parity refresh](2026-11-27-full-parity-refresh.md), the [post-2686 refresh](1072-1073-nov27-post-2686-provider-refresh.md), the [post-2690 dispositions](1072-1073-post-2690-dispositions.md), and the `1073-nov21`/`1073-nov25` open-ledger files.
2. Merge and sync commits: each row maps to its PR number and head from the merge subject, then to the recorded decision at that exact head. A decision recorded only for an earlier head is `pending`. A merge-only title is never treated as proof.
3. Non-merge commits: changed-file lists were fetched with `gh api repos/cheaper-inference/OmniRoute/commits/{sha}` and classified by path (changelog, docs, CI, quality tooling, UI, or runtime). Runtime `open-sse/` or `src/` paths without a recorded decision are `pending`.
4. The one `ported` row was checked in this worktree: `open-sse/providers/registry/paraloncloud.js` and `open-sse/config/providerModels.js:108-111` exist, and the upstream behavior (passthrough, 131072/32768 contexts, `openai-responses` transport) is present.
5. A read-only `gh pr list` search for ParalonCloud in `bloodf/durindoor` returned no PR. The link is taken from the landed commit subject instead (see row 135).
6. No provider was contacted, no agent was spawned, and no TypeScript source was read. The file list was enough for every classification.

## Counts

- Rows: 60 (one per selected commit, unique SHAs).
- `ported`: 1 (row 135).
- `already present`: 0. No row claims present behavior.
- `not applicable`: 31, each with a concrete reason (changelog fragment, release/CI/quality tooling, docs-only, UI-only, or out-of-lane policy).
- `pending`: 28. These are unresolved gaps and are not claimed as present.

Batch counts: ported 1, already present 0, not applicable 31, pending 28 (total 60).

## Unresolved gaps (pending, not present)

These 28 SHAs have no disposition at their current head. Each needs an owner decision or a port/review before it can be marked. Runtime-relevant items are noted.

Runtime-relevant (`open-sse/` or `src/` behavior):

- Semantic-cache original-cost reporting, PR #21342 (rows 107, 113, 149).
- Client request-ID retry dedupe, PR #21346 (rows 108, 111, 150).
- Playground selected-key refusal, PR #21352 (rows 114, 115, 122, 155).
- Translator history order, PR #21345 (rows 109, 123, 156).
- CORS origin validation, PR #21348 (rows 110, 151).
- Legacy reserved-name combo edits, PR #21330 (rows 104, 112, 147).
- Radar feed cache, PR #21210 (rows 124, 145).
- h2c cleartext bodies on Node 26, PR #20883 (row 140).
- Keenable domain filters (search provider), PR #20634 (row 129).

Earlier-head-only or CI/test residuals with no current-head disposition:

- PR #20715 (row 131), PR #20722 (row 132), PR #20746 (row 134), PR #20882 (row 139), PR #20884 (row 141), PR #20964 (row 144).

Pending SHAs in compare order (also marked `pending` in the table):

- `3fcd530044f08fa473f4297429a452aae793d2cf` (row 104)
- `2959655c655b448d2cb23793017739fdd77afe28` (row 107)
- `c84b7a83a55b6f36480fc5a7bf805f25c9a9de58` (row 108)
- `7d0aef02a07df7ea20147e3c043e9c92756c72f2` (row 109)
- `d4d974f651bb85eb17bcda8979949bb5785e9ad3` (row 110)
- `a21607ce66b2a136768b351bd708c5ab8353afdc` (row 111)
- `d17538418ea642750c055ab2298a254f75847d40` (row 112)
- `2c5ad0985c72272fb9c7309d14c46fcf7d1a184f` (row 113)
- `4b7311443bfaaac5b27ed918c09a5f7c10edda07` (row 114)
- `c6fae0a9f3c7256dee5244f734485b295b3ce1a6` (row 115)
- `2e71918927684659060561614ccab39660f4b1be` (row 122)
- `8fbe4785be1d6be723bf7e2e0a58bfa04ff27cde` (row 123)
- `c97c66d583da59ab66d8a0091543e4fcc1881437` (row 124)
- `2774bd95bf7ffa314aa72e2951d007cd6e024971` (row 129)
- `925ffcaef1518026bf15953ff6ec7b6d1cfe86db` (row 131)
- `9b7be4b24c22198e81ebf1b1daa204db24933241` (row 132)
- `e3b2053e2a10b138e842da6cfb176c3e8bdb488b` (row 134)
- `1fe7ccce35e5d7ad6a4b1bd740cdaebcd422384c` (row 139)
- `57443cc8f4fabc71d3bf7ea7520a2777667b0424` (row 140)
- `32fbd98a25652973b08937325a19717f18006b0e` (row 141)
- `92f06a61682c2f2546eb19730f5ee4bc70bbbd77` (row 144)
- `931723cfd6c026eccae671ae90d4b4ea0d2f936d` (row 145)
- `ff4c2d67da0586761f7d741306bda7ebe2174857` (row 147)
- `5cf29c92f0e5b2e3ed5d4f733d246eee0dda2ec2` (row 149)
- `e03746ef61c050f2320a87e707a892f55d5770c5` (row 150)
- `b686e1bb2a086499863ba75fe8a608b0155d351e` (row 151)
- `4074e1de8a84a4df1597595b1dfa305d7cebbe8d` (row 155)
- `490e5651c3c589b7bbf376f342f6a3e9160c173b` (row 156)

## Notes for owners

- **#20794 ParalonCloud (row 135, `ported`).** The commit subject cites DurinDoor #2355 (commit `535ab94158f`). Read-only search found no GitHub PR for that number. Confirm the landed PR before the link is relied on.
- **Sync merges (rows 112, 121, 122, 123, 124).** Each maps to a PR row in this batch. Branch-sync merges are not standalone decisions.
- **Source-only classifications (rows 125, 152, 153, 116, 118).** Classified by changed paths (scripts, docs, quality tooling, dev runner), not by line review. No runtime path changed in those files.
- **Active owners.** No owner or claim was changed. Pending rows stay with their current lanes.

## Verification

Acceptance checks (run from the worktree root):

- `test -s internal/docs/port-reports/omni-nov27-160-commits-batch-3.md`
- exactly 60 rows matching `^\| \`([0-9a-f]{40})\` \|`
- 60 unique SHAs
- `git diff --check`

## Ledger

Columns: full SHA, index in compare order (`commits[i]`), subject, disposition, evidence. Index 100 is the first selected commit and index 159 the last.

| SHA | Index | Subject | Disposition | Evidence |
| --- | --- | --- | --- | --- |
| `00f1d7a7fb53bbf2f2988aaf37dadeb382f9752e` | 100 | chore(changelog): add the fragment for #21210 | not applicable | Changelog fragment only (`changelog.d/fixes/21210-radar-freshness-optout.md`); feature lands in row 145 (#21210, pending). |
| `daaed890d7f313946d713cb37936894063c80d62` | 101 | fix(release): export the public real free-token total to the Radar | not applicable | Upstream release export: `scripts/release/radar-export.mjs`; `scripts/release` is absent here ([1073-nov26-late.md](1073-nov26-late.md):91, [2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md) O0096). |
| `18c61f36575b91707316867da26bce13e5f57474` | 102 | docs(changelog): add the fragment for #21273 | not applicable | Changelog fragment for #21273; PR #21273 recorded not applicable at [1073-nov26-late.md](1073-nov26-late.md):91. |
| `988db478634b2d5174053959b214942bb0a7f9fe` | 103 | chore(quality): add the live-mode merge-train rule to the merge-gates template | not applicable | Source-only merge-train quality template (`config/quality/skill-templates/_shared/merge-gates.md`); PR #21301 out of lane at [1072-1073-nov27-post-2686-provider-refresh.md](1072-1073-nov27-post-2686-provider-refresh.md):48. |
| `3fcd530044f08fa473f4297429a452aae793d2cf` | 104 | fix(api): allow edits that keep a legacy reserved combo name (KEA-9516) | pending | Part of PR #21330 (KEA-9516 legacy reserved-name edits); head `d17538418ea6` has no disposition, see [2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md) O0074. Gap. |
| `6581f6ad2e1e849fdb9e787bc59ff62486c93deb` | 105 | feat(release): sum both Docker Hub repositories into a docker-pulls badge file | not applicable | Release badge: `scripts/release/lib/docker-pulls-badge.mjs`, `scripts/release/refresh-derived.mjs`, docs and tests only; no `open-sse/` or `src/` runtime path in changed files. |
| `2d37de663de2675fa89556908ea6e3d723a7aa42` | 106 | docs(checks): flag only OmniRoute version claims and drop manual Last updated stamps | not applicable | Docs-only change (`docs/**`); no runtime path in changed files. Version-check docs carry no gateway behavior per [1072-1073-post-2690-dispositions.md](1072-1073-post-2690-dispositions.md):25. |
| `2959655c655b448d2cb23793017739fdd77afe28` | 107 | fix(sse): preserve original cost on semantic cache hits | pending | Semantic-cache original-cost reporting on Messages/Responses (KEA-9624): touches `open-sse/handlers/chatCore/*`, `open-sse/services/cache/*`, a new migration; no disposition at this head (O0067). Gap. |
| `c84b7a83a55b6f36480fc5a7bf805f25c9a9de58` | 108 | fix(sse): deduplicate retries with client request IDs | pending | Client request-ID retry dedupe (KEA-9623): touches `open-sse/handlers/chatCore.ts`, `chatCore/idempotency.ts`, `src/server/authz/pipeline.ts`; no disposition at this head (O0063). Gap. |
| `7d0aef02a07df7ea20147e3c043e9c92756c72f2` | 109 | fix(translator): list recent translations newest first (KEA-9583) | pending | Translator history ordering (KEA-9583): `src/lib/translatorEvents.ts`; no disposition at this head (O0064). Gap. |
| `d4d974f651bb85eb17bcda8979949bb5785e9ad3` | 110 | fix(settings): validate the CORS allowed origins list (KEA-9580) | pending | CORS origin validation (KEA-9580): `src/shared/validation/corsOrigins.ts`, settings UI; no disposition at this head (O0062). Gap. |
| `a21607ce66b2a136768b351bd708c5ab8353afdc` | 111 | fix(sse): only preserve a valid client X-Request-Id (KEA-9623) | pending | Preserve only a valid client `X-Request-Id` (KEA-9623): `src/server/authz/pipeline.ts`; same unrecorded PR as row 108 (#21346). Gap. |
| `d17538418ea642750c055ab2298a254f75847d40` | 112 | Merge remote-tracking branch 'origin/release/v3.8.55' into fix/kea-9516-legacy-reserved-edit | pending | Branch-sync merge into `fix/kea-9516-legacy-reserved-edit`; maps to PR #21330 (row 147). Decision follows that PR, which is pending. |
| `2c5ad0985c72272fb9c7309d14c46fcf7d1a184f` | 113 | test(sse): align cache characterization with the original-cost argument (KEA-9624) | pending | Test-only characterization of the original-cost argument (`tests/unit/guardrail-pipeline-characterization.test.ts`); paired with row 107, pending. |
| `4b7311443bfaaac5b27ed918c09a5f7c10edda07` | 114 | fix(api): refuse a selected Playground key that is gone instead of running without its policy (KEA-9523) | pending | Refuse a removed selected Playground key (KEA-9523), `src/shared/utils/apiKeyPolicy.ts`; PR #21352 unrecorded at this head (O0059). Gap. |
| `c6fae0a9f3c7256dee5244f734485b295b3ce1a6` | 115 | fix(api): explain why a selected Playground key needs a dashboard session (KEA-9523) | pending | Explain why a selected Playground key needs a dashboard session (KEA-9523); same PR #21352 as row 114. Gap. |
| `05f1bfb91c299520e8f633d948e4dbc4f1375458` | 116 | chore(quality): resync catalog drift probes with the audited catalog | not applicable | Quality catalog-drift manifest and tests only (`scripts/quality/catalog-drift/*`); no gateway runtime per [1072-1073-post-2690-dispositions.md](1072-1073-post-2690-dispositions.md):25 for PR #21360. |
| `ae06a1eb1acaf0ec661a2049b86eefc0944ba139` | 117 | chore(changelog): add fragment for #21360 | not applicable | Changelog fragment for #21360. |
| `9e12d599f471afea28f8f1c06591e4f8b1af16ef` | 118 | feat(quality): report registry model listing differences | not applicable | Quality tooling only (`scripts/quality/catalog-drift/*`, `tests/unit/catalog-drift-registry.test.ts`); no `open-sse/` or `src/` path changed. |
| `01799546706342d7715b9a0d99542d7de78c8324` | 119 | chore(changelog): add fragment for #21363 | not applicable | Changelog fragment for #21363. |
| `01f78c7dc221705e9062c8bacbc87ef97b7b01b3` | 120 | fix(dashboard): announce the remaining quota bars as meters | not applicable | Dashboard UI accessibility only (ProviderLimits components, tests); no gateway, provider or routing change in changed files. |
| `8bdfdfb91a24a151cec700fd4c471127a2229e7e` | 121 | Merge commit '9671192011beb2d7f83979f40be488c5da8772b9' into docs/tune-deprecated-versions | not applicable | Docs-branch sync merge at head `8bdfdfb91a24`, which is PR #21331 ([2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md) O0073); docs-only, see row 154. |
| `2e71918927684659060561614ccab39660f4b1be` | 122 | Merge remote-tracking branch 'origin/release/v3.8.55' into fix/kea-9523-reject-removed-selected-key | pending | Branch-sync merge into `fix/kea-9523-reject-removed-selected-key`; maps to PR #21352 (row 155). Pending. |
| `8fbe4785be1d6be723bf7e2e0a58bfa04ff27cde` | 123 | Merge remote-tracking branch 'origin/release/v3.8.55' into fix/kea-9583-translator-history-order | pending | Branch-sync merge into `fix/kea-9583-translator-history-order`; maps to PR #21345 (row 156). Pending. |
| `c97c66d583da59ab66d8a0091543e4fcc1881437` | 124 | Merge remote-tracking branch 'origin/release/v3.8.55' into fix/radar-freshness-optout-cadence | pending | Branch-sync merge into `fix/radar-freshness-optout-cadence`; maps to PR #21210 (row 145). Pending. |
| `dbb20a593f677dc1c3361ed5923704dfb5a3f3c7` | 125 | chore(deps): replace the archived cross-env with a local with-env runner | not applicable | Dev-only runner swap (`scripts/dev/with-env.mjs`, package and knip config); no `open-sse/` or `src/` runtime path changed. PR #21416 unrecorded in the parity refresh (O0006), so this is a source-only classification by path. |
| `44812b66fdff9e420d92aee4645a61546fe89f43` | 126 | Merge PR #21360: chore(quality): resync catalog drift probes with the audited catalog (@diegosouzapw) | not applicable | Merge of PR #21360 (catalog drift probes); no gateway runtime per [1072-1073-post-2690-dispositions.md](1072-1073-post-2690-dispositions.md):25. |
| `a84ae4da81dfea08bee13dad772395d7a359ff13` | 127 | chore(changelog): name the merge-train template fragment by its PR number | not applicable | Changelog fragment for the merge-train template (#21301). |
| `1b686571bdaa455976733efe149707ed6a256dc7` | 128 | Merge #20582 (head 79af3cee) into the diegosouzapw-all train | not applicable | PR #20582 at head `79af3ceea432`: not applicable ([open-prs-nov25-21.md](open-prs-nov25-21.md):43; [2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md) O0341). CSV batch parser absent locally. |
| `2774bd95bf7ffa314aa72e2951d007cd6e024971` | 129 | Merge #20634 (head 17fd31d4) into the diegosouzapw-all train | pending | PR #20634 (Keenable domain filters, search provider) at head `17fd31d4504c`: recorded as pending, not evaluated ([1073-nov25-pm.md](1073-nov25-pm.md):325). Gap. |
| `a596a55d5182dc701341b34d846b81369f8760cd` | 130 | Merge #20713 (head ffac1a87) into the diegosouzapw-all train | not applicable | PR #20713 at head `ffac1a872f32`: not applicable, CI observer workflow ([1073-nov21-open-ledger-a.md](1073-nov21-open-ledger-a.md):54). |
| `925ffcaef1518026bf15953ff6ec7b6d1cfe86db` | 131 | Merge #20715 (head 3cd6e687) into the diegosouzapw-all train | pending | PR #20715 at head `3cd6e687bc43`: only an earlier head is dispositioned ([1073-nov25-pm.md](1073-nov25-pm.md):294). Gap. |
| `9b7be4b24c22198e81ebf1b1daa204db24933241` | 132 | Merge #20722 (head 31195d5b) into the diegosouzapw-all train | pending | PR #20722 at head `31195d5bab8f`: only an earlier head is dispositioned ([1073-nov25-pm.md](1073-nov25-pm.md):292). Gap. |
| `a32a5b3cc2b88424778aa3c2f30630bc72eb996b` | 133 | Merge #20737 (head 38955ba1) into the diegosouzapw-all train | not applicable | PR #20737 at head `38955ba189e6`: not applicable, CI CLI translation gate ([1073-nov21-open-ledger-a.md](1073-nov21-open-ledger-a.md):59). |
| `e3b2053e2a10b138e842da6cfb176c3e8bdb488b` | 134 | Merge #20746 (head 517e26f4) into the diegosouzapw-all train | pending | PR #20746 at head `517e26f4a317`: earlier-head-only disposition ([2026-11-25-pending-open-prs.md](2026-11-25-pending-open-prs.md):815). Gap. |
| `eab580fc43d3820981086332e4461a7492311d84` | 135 | Merge #20794 (head 804b085d) into the diegosouzapw-all train | ported | DurinDoor commit `535ab94158f` (subject cites #2355) ports `open-sse/providers/registry/paraloncloud.js` (passthrough, contexts 131072/32768, `openai-responses` transport) and `open-sse/config/providerModels.js:108-111`. Recorded at [1073-nov22-verify-ob01.md](1073-nov22-verify-ob01.md):16 and [1073-nov25-pm.md](1073-nov25-pm.md):268. Read-only search found no GitHub PR for #2355; link to be confirmed. |
| `9297bec4863e5b2cf6152a338d6aac3144605aad` | 136 | Merge #20845 (head c31b34dc) into the diegosouzapw-all train | not applicable | PR #20845 at head `c31b34dc2459`: not applicable, CI translation-ledger classification ([1073-nov21-open-ledger-b.md](1073-nov21-open-ledger-b.md):60). |
| `1ba06eb20ad3137b9d878f1fc9b072221b77bf3b` | 137 | Merge #20859 (head 7ece0224) into the diegosouzapw-all train | not applicable | PR #20859 at head `7ece0224796d`: not applicable, CI evidence gate ([1073-nov21-open-ledger-c.md](1073-nov21-open-ledger-c.md):10). |
| `eb47292baced208bfef4331a9774f732efd3136b` | 138 | Merge #20871 (head 0319cfb2) into the diegosouzapw-all train | not applicable | PR #20871 at head `0319cfb2a066`: not applicable, CI release gate ([1073-nov21-open-ledger-c.md](1073-nov21-open-ledger-c.md):17). |
| `1fe7ccce35e5d7ad6a4b1bd740cdaebcd422384c` | 139 | Merge #20882 (head e424db97) into the diegosouzapw-all train | pending | PR #20882 at head `e424db97c123`: only earlier head `597199cff182` dispositioned ([1073-nov25-pm.md](1073-nov25-pm.md):229). Gap. |
| `57443cc8f4fabc71d3bf7ea7520a2777667b0424` | 140 | Merge #20883 (head 2fd20cc6) into the diegosouzapw-all train | pending | PR #20883 at head `2fd20cc62093`: runtime h2c body fix in `open-sse/index.js`; only earlier head `3bd43cfc004a` is dispositioned ([1073-nov21-open-ledger-c.md](1073-nov21-open-ledger-c.md):27). Gap, runtime-relevant. |
| `32fbd98a25652973b08937325a19717f18006b0e` | 141 | Merge #20884 (head 1cdb7552) into the diegosouzapw-all train | pending | PR #20884 at head `1cdb75526847`: only earlier head dispositioned ([1073-nov25-pm.md](1073-nov25-pm.md):227). Gap. |
| `8f283d3ef1b45b5c6a46624b7316652283f7d3ab` | 142 | Merge #20943 (head 9450b479) into the diegosouzapw-all train | not applicable | PR #20943 at head `9450b479eac8`: not applicable, CI test determinism ([1073-nov21-open-ledger-c.md](1073-nov21-open-ledger-c.md):44). |
| `db4c3537091d33c69d9d917facfc860a3b3bed06` | 143 | Merge #20954 (head c092ce1d) into the diegosouzapw-all train | not applicable | PR #20954 at head `c092ce1ddb77`: not applicable, CI test clock ([1073-nov21-open-ledger-c.md](1073-nov21-open-ledger-c.md):52). |
| `92f06a61682c2f2546eb19730f5ee4bc70bbbd77` | 144 | Merge #20964 (head f5b23044) into the diegosouzapw-all train | pending | PR #20964 at head `f5b230444b34`: only earlier head `bf353a0c2bfa` dispositioned ([1073-nov21-open-ledger-c.md](1073-nov21-open-ledger-c.md):60). Gap. |
| `931723cfd6c026eccae671ae90d4b4ea0d2f936d` | 145 | Merge #21210 (head c97c66d5) into the diegosouzapw-all train | pending | PR #21210 (radar feed cache) at head `c97c66d583da`: unrecorded at this head, O0119 in [2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md). Gap. |
| `a3c895878ad41a307a0ce6d5c135f1cfecfbe663` | 146 | Merge #21301 (head a84ae4da) into the diegosouzapw-all train | not applicable | PR #21301 at head `a84ae4da81df`: out of lane, CI/quality template ([1072-1073-nov27-post-2686-provider-refresh.md](1072-1073-nov27-post-2686-provider-refresh.md):48). |
| `ff4c2d67da0586761f7d741306bda7ebe2174857` | 147 | Merge #21330 (head d1753841) into the diegosouzapw-all train | pending | PR #21330 (KEA-9516 legacy reserved-name edits) at head `d17538418ea6`: unrecorded at this head, O0074. Gap. |
| `d1f6b01cb7f2b4d8e4628cced5de33555df4d2ab` | 148 | Merge #21333 (head 6581f6ad) into the diegosouzapw-all train | not applicable | PR #21333 at head `6581f6ad2e1e`: docker-pulls release badge, same path evidence as row 105. |
| `5cf29c92f0e5b2e3ed5d4f733d246eee0dda2ec2` | 149 | Merge #21342 (head 2c5ad098) into the diegosouzapw-all train | pending | PR #21342 (KEA-9624) at head `2c5ad0985c72`: unrecorded at this head, O0067. Gap. |
| `e03746ef61c050f2320a87e707a892f55d5770c5` | 150 | Merge #21346 (head a21607ce) into the diegosouzapw-all train | pending | PR #21346 (KEA-9623) at head `a21607ce66b2`: unrecorded at this head, O0063. Gap. |
| `b686e1bb2a086499863ba75fe8a608b0155d351e` | 151 | Merge #21348 (head d4d974f6) into the diegosouzapw-all train | pending | PR #21348 (KEA-9580) at head `d4d974f651bb`: unrecorded at this head, O0062. Gap. |
| `180bc42dddcbd273e0f17a8703784218d632ba89` | 152 | Merge #21363 (head 01799546) into the diegosouzapw-all train | not applicable | PR #21363 at head `017995467063`: quality registry tooling only, same path class as row 118. |
| `6042543264c15f2ca1a22b6d91ded459b1feb519` | 153 | Merge #21416 (head dbb20a59) into the diegosouzapw-all train | not applicable | PR #21416 at head `dbb20a593f67`: dev-only runner swap, same path evidence as row 125. |
| `b15b2ee6ac0f57af254be4a3cc60ba8a6cc9a523` | 154 | Merge PR #21331: docs(checks): flag only OmniRoute version claims and drop manual Last updated stamps (@diegosouzapw) | not applicable | PR #21331 at head `b15b2ee6ac0f`: docs version checks, no runtime per [1072-1073-post-2690-dispositions.md](1072-1073-post-2690-dispositions.md):25. |
| `4074e1de8a84a4df1597595b1dfa305d7cebbe8d` | 155 | Merge PR #21352: fix(api): refuse a selected Playground key that is gone instead of running without its policy (KEA-9523) (@diegosouzapw) | pending | PR #21352 (KEA-9523) at head `2e7189276846`: unrecorded at this head, O0059. Gap. |
| `490e5651c3c589b7bbf376f342f6a3e9160c173b` | 156 | Merge PR #21345: fix(translator): list recent translations newest first (KEA-9583) (@diegosouzapw) | pending | PR #21345 (KEA-9583) at head `8fbe4785be1d`: unrecorded at this head, O0064. Gap. |
| `d7c69c39b9aa3fec92291fc82f6ae446ceb1d635` | 157 | Merge PR #21428: chore(release): diegosouzapw-all train of 26 PRs for v3.8.55 (2026-11-27) (@diegosouzapw) | not applicable | Release-train merge PR #21428 (`6042543264c1`): release automation ([1072-1073-post-2690-dispositions.md](1072-1073-post-2690-dispositions.md):33). |
| `cd7db7b599b241e629d6a33895a104d3f32bf65b` | 158 | Merge PR #21384: fix(dashboard): announce the remaining quota bars as meters (@diegosouzapw) | not applicable | PR #21384 at head `01f78c7dc221`: dashboard meter accessibility only, same path evidence as row 120. |
| `5f8bc1e794e0b6cfc84445be1ffa77dcd943d345` | 159 | Merge PR #21273: fix(release): export the public real free-token total to the Radar (@diegosouzapw) | not applicable | PR #21273 at head `18c61f36575b`: not applicable, release Radar export ([1073-nov26-late.md](1073-nov26-late.md):91). |
