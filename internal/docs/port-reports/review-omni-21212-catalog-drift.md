# Review: OmniRoute PR 21212 catalog drift detector

Status: per-row dispositions recorded. No product code, tests, lockfiles or the parity refresh ledger were changed. Nothing upstream was opened, commented on or modified.

## Refs

| Ref | Value |
| --- | --- |
| Upstream PR | [cheaper-inference/OmniRoute#21212](https://github.com/cheaper-inference/OmniRoute/pull/21212), `feat(quality): daily free-tier catalog drift detector (report only)`, base `release/v3.8.55`, merged 2026-11-26, merge commit `3be0e516321a` (ledger row C160) |
| Upstream read rule | Each commit was read at its own SHA from the ledger row. No branch head was used. |
| DurinDoor base | Current worktree `HEAD`, branch `orq/tpm3jb/parity-omni-21212-catalog-drift-a1` |
| Ledger | `internal/docs/port-reports/2026-11-27-full-parity-refresh.md`, rows C045-C058, C060, C061, C069, C102 |

## Method and depth

- Upstream: commit metadata and file lists for every row SHA were read with `gh api repos/cheaper-inference/OmniRoute/commits/<sha>`. Source bodies were read at the SHA for `manifest.mjs`, `jsonPath.mjs`, `normalize.mjs`, `fetchSource.mjs`, `catalog.mjs` (head), `state.mjs` (head), `issues.mjs` (head), `evidence-age.mjs` (head), `run.mjs` (head), `probes.mjs` (head), the workflow `catalog-drift.yml` at `4dbedae`, and the package script list at `005ca44`. Test bodies, fixture data and the 363-line probe manifest at `66ebd88` were not read in full.
- Local: `ls` and `grep` sweeps over `src/`, `open-sse/`, `scripts/`, `tests/unit/`, `.github/workflows/`, `config/`, `changelog.d/` and `package.json`. A zero-hit sweep is recorded as absence with the command used.

## Disposition key

- **already present**: the behaviour exists locally with matching semantics. No row qualified.
- **missing**: no local counterpart, and the behaviour is wanted.
- **needs implementation**: a local counterpart exists or a dependency is needed, and a later unit must adapt or decide before the row can close.
- **deliberate divergence**: a documented local policy contradicts the upstream change. This is a proposal until the owner confirms it.

## Rows

| Row | Commit | Upstream subject | Disposition | Local evidence read | What a later unit would build |
| --- | --- | --- | --- | --- | --- |
| C045 | `081c00ef` | feat(quality): add catalog drift probe manifest and validation | missing | `ls scripts/quality` and `ls config/quality` fail. `package.json` has no `zod` dependency (grep, no hits). | A probe manifest schema and validator, with the social-host denylist and probe-id rules from upstream `scripts/quality/catalog-drift/manifest.mjs`. Needs `zod` added through a lockfile change. |
| C046 | `bf761961` | feat(quality): add text normalization and json path helpers for catalog drift | missing | Sweep over `src`, `open-sse`, `scripts`, `tests/unit` for `parse5`, `htmlToText`, `selectPath`, `extractExcerpt`: no hits. `parse5` is not a local dependency. | `htmlToText`, `normalizeForMatch`, `extractExcerpt`, `shortHash` and `selectPath` helpers. Needs `parse5` added through a lockfile change. |
| C047 | `74bd2f5d` | feat(quality): add rate-limited public fetch for catalog drift probes | missing | Sweep for `createHostThrottle` and `fetchSource`: no hits. `src/lib/providerProbe.js` is a runtime provider health probe, a different component, and is not evidence of parity. | A host-throttled public fetch: 3 s minimum interval per host, 20 s timeout, 5 MB cap, 404 or 410 reported as `gone`. |
| C048 | `8e9a3576` | fix(ci): rewrite stale free-token figures in the docs from the facts | needs implementation | Not a PR 21212 commit. The ledger ties it to PR 21161. It edits `scripts/check/check-docs-counts-sync.mjs`, and `ls scripts/check` fails locally. The local docs gate is `scripts/docs-claims-check.mjs`. | Nothing in this PR. If a docs unit takes the row, it re-derives the stale figures from `FREE_MODEL_BUDGETS` in `open-sse/config/freeModelCatalog.data.js:19`. |
| C049 | `82e48988` | docs(readme): mark the AgentRouter link as a referral link next to the official site | needs implementation (owner decision) | Not a PR 21212 commit. `README.md` has no `agentrouter` hit. `docs/providers/catalog.mdx` and `docs/providers/claude-code.mdx` do mention AgentRouter. Upstream adds a referral link at `README.md:336-339` at that SHA. | Whether to carry a referral link is a product and marketing choice. The owner decides. Nothing to build from this PR. |
| C050 | `9ed976da` | feat(quality): evaluate catalog drift probes against the free catalog | needs implementation | `open-sse/config/freeModelCatalog.data.js:19-21` exports `FREE_MODEL_BUDGETS` with the same row fields (`provider`, `modelId`, `monthlyTokens`, `freeType`, `poolKey`). `freeType` values `one-time-initial` and `discontinued` are defined in lines 15 and 20. `open-sse/config/freeModelCatalog.js:25` already filters `discontinued`. Upstream `catalog.mjs` was read only in its head, so its import path was not verified. | `probes.mjs` evaluation (`ids-missing`, `assertion-failed`, `phrase-missing`, `anchor-missing` and related kinds) plus a catalog reader over `FREE_MODEL_BUDGETS` through a `.js` import. |
| C051 | `005ca441` | test(quality): reproduce the four November free-tier drops in the drift detector | needs implementation | `ls config` fails, so `config/quality/gate-manifest.json` is absent. `tests/fixtures/catalog-drift` is absent. | `run.mjs`, `report.mjs`, the `quality:catalog-drift` script and the November reproduction test. The fixtures are upstream data and need an owner review before they are copied. |
| C052 | `66ebd888` | feat(quality): add the initial public probe manifest for catalog drift | needs implementation | No local manifest. The row adds 363 lines of public-source probe entries, each with a dated `addedAt`. | Entries reviewed one provider at a time against local providers. Intake stays frozen at this SHA. |
| C053 | `5ca19f87` | feat(quality): require two consecutive runs before reporting catalog drift | missing | No `state.mjs` locally. Upstream constants at that SHA: `FETCH_FAILURE_THRESHOLD = 2`, `DRIFT_CONFIRMATION_RUNS = 2`. | A persisted state file with consecutive-failure and fingerprint counters. Depends on C045's `zod` decision. |
| C054 | `75208bbc` | feat(quality): plan one catalog-drift issue per provider with dedup markers | missing | No `issues.mjs` locally. A repo-wide `catalog-drift` / `catalog drift` grep finds hits only under `internal/docs`. | A planner returning `create`, `update`, `close` or `none` per provider from the state file. Issue writes stay opt-in. |
| C055 | `4dbedae7` | ci(quality): run the catalog drift detector daily with opt-in issue writing | deliberate divergence (proposed) | `.github/workflows/nightly.yml:3-4`: manual only, because explicit cloud spend is required. `.github/workflows/upstream-watch.yml:2-4`: `workflow_dispatch` only, with no schedule. `CLAUDE.md` "Branch model": `main` is the release source, and the nightly schedule is disabled. Upstream runs on cron `41 6 * * *` and resolves a `release/vX.Y.Z` branch, which has no equivalent here. | The recommendation is a `workflow_dispatch`-only workflow with no cron, because the local policy rules out scheduled cloud spend. The owner confirms this. |
| C056 | `0f42bd7d` | feat(quality): weekly evidence age report and monthly scoreboard reminder | needs implementation | No `evidence-age.mjs` locally. Upstream imports `open-sse/config/freeModelCatalog.data.ts`, but the local file is `.js` (`open-sse/config/freeModelCatalog.data.js`). No local evidence ledger with `checkedAt` rows in the free-catalog domain: the grep hits are unrelated docs and UI. | An age report with a 30-day window and JSON and Markdown outputs, using the local `.js` catalog. The monthly reminder is a workflow decision, tied to C055. |
| C057 | `c4e8da94` | Merge remote-tracking branch 'origin/release/v3.8.55' into feat/catalog-drift-detector | missing (out of drift scope) | The merge's catalog-named files are `@omniroute/opencode-plugin-v2/src/catalog-freshness.ts` and `catalog.ts`, a 90-day model-freshness window. `ls @omniroute` fails locally. The merge carries release content unrelated to the detector. | Nothing for the detector. The plugin freshness behaviour belongs to its own ledger row. |
| C058 | `3e14abc2` | chore(changelog): add fragment for #21212 | needs implementation | No `changelog.d/` directory locally (`ls changelog.d` fails). The fragment text is one feature line for the detector. | A changelog fragment, added only if the implementation units ship. |
| C060 | `d729acdd` | fix(ci): resolve the release commit in its own job and check it out by sha | missing (depends on C055) | No `.github/workflows/catalog-drift.yml` locally. | Only meaningful if C055 keeps a workflow. Decide with C055. |
| C061 | `b8ee6246` | fix(ci): turn off the setup-node package manager cache in catalog drift jobs | missing (depends on C055) | No `.github/workflows/catalog-drift.yml` locally. | Same as C060. Decide with C055. |
| C069 | `5ec67f3b` | Merge remote-tracking branch 'origin/release/v3.8.55' into feat/catalog-drift-detector | missing (out of drift scope) | The merge's catalog-named file is `tests/unit/ui/combo-manual-entry-empty-catalog.test.tsx`, a combo UI test. `tests/unit/ui` does not exist locally, and `find` finds no combo-manual file. The rest is release content (Dockerfiles, changelog fragments). | Nothing for the detector. |
| C102 | `fbde3ed9` | test(quality): keep the evidence age CLI test independent of how complete the shipped evidence is | missing (depends on C056) | No `evidence-age.mjs` or its test locally. | Only meaningful after C056. |

## PR commits outside the requested rows

The upstream PR's commit list (`gh api repos/cheaper-inference/OmniRoute/pulls/21212/commits`) has 19 commits. The 16 requested row SHAs are covered above. The other three are not in the requested rows. Their ledger entries are quoted, not re-reviewed here.

| Commit | Ledger row | Subject | Ledger disposition (not re-reviewed here) |
| --- | --- | --- | --- |
| `b9ad7c7e` | C059 | fix(ci): drop the npm cache from catalog drift jobs that check out a release branch | Not applicable, citing `1073-nov25-pm.md:73` |
| `af98274c` | C074 | fix(quality): sort catalog drift ids and keys with an explicit code-unit comparator | Not applicable, citing `1073-nov26-night.md:165` |
| `d18861a9` | C103 | Merge remote-tracking branch 'origin/release/v3.8.55' into feat/catalog-drift-detector | Not applicable, citing `1073-nov26-late.md:95` |

C059 is the sister of C061 and touches the same release-branch CI jobs. Its ledger disposition should be checked against C055 and C061 when those rows are reconciled.

## Earlier disposition

`internal/docs/port-reports/omni-review-catalog.md:118` marks #21212 **Not applicable**, because upstream's `scripts/quality/catalog-drift/` is a QA crawler. This review does not confirm that. The detector is absent locally, and its behaviour is missing rather than out of scope. The "Not applicable" label should not be read as parity.

## Concerns

1. **Dependencies.** The detector needs `zod`, `parse5` and `tsx`. None is a local dependency (`package.json` grep, no hits). Adding them changes `pnpm-lock.yaml`, which this unit must not touch.
2. **File type.** Upstream imports `freeModelCatalog.data.ts`. The local source is `freeModelCatalog.data.js`. The detector needs a `.js` import or a documented adapter.
3. **Schedule policy.** C055 conflicts with the local manual-only policy (see C055 above). Until the owner decides, C060, C061 and C102 stay open.
4. **Merge rows.** The four-category key does not cleanly fit merge rows C057 and C069. Both are recorded as "missing (out of drift scope)" because their catalog-named files are unrelated to the detector.
5. **Unreviewed depth.** Test bodies, fixtures and the 363-line probe manifest at `66ebd88` were not read in full. Dispositions for C051, C052 and the test-related parts of C045 rest on file lists and first lines, not on full reads.
6. **Ledger.** C160 is the PR merge row and is not among the requested rows. The ledger row for the PR's merge commit is left unchanged, as required.
