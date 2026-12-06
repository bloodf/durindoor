# Review: OmniRoute PR #21033 commit dispositions

Ledger row: `parity-scope-069` / `H0548` in [2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md) (line 2891). The row had no implementation verdict and no SHA. This report resolves the PR's commits and records one disposition per commit.

## Upstream PR and freeze

- Upstream: [cheaper-inference/OmniRoute#21033](https://github.com/cheaper-inference/OmniRoute/pull/21033), "fix(security): remediate #20998 release gate — undici, Bun container auth, offline postinstall, and pinned CI markdownlint".
- Base: `release/v3.8.55`, base SHA `7a583d9ccb3f77ba12376157e7704df2f0bba53c`.
- State: merged 2026-11-25T22:51:13Z. Merge commit `176919ddb80754ad24922790dde53a85f21249d5`. Head at merge `2053851df4e9d359e149ac90260475a198d8bb97`.
- Freeze check: the PR's `updated_at` is 2026-11-25T22:51:33Z, before the 2026-11-27 freeze. The PR did not change after the freeze, so the frozen state is head `2053851df4e9`.
- The earlier note [1073-nov25-pm.md](1073-nov25-pm.md) (line 101) cites head `7e6164f257706df6e47f4c048c4457112c2445eb`. That SHA is an intermediate merge commit (row 7 below), not the final head.
- Changed files at head against base: 23 files, +1667 / -91 (`/pulls/21033/files`). Every file is mapped to a commit in the table below.

Method: commit list from `GET repos/cheaper-inference/OmniRoute/pulls/21033/commits`; per-commit diffs read by SHA (`commits/<sha>`, diff media type). Local side read with `git ls-files`, `git grep` and line-numbered reads. No product code, tests, lockfiles or the ledger were changed.

## Per-commit dispositions

Labels: **already present** = the behaviour exists locally with evidence. **missing** = the local code lacks it and it applies here. **deliberate divergence** = the upstream surface has no counterpart in this checkout (the label records the absence; it is not a verified design decision). **needs implementation** = a later unit must build something.

| # | Commit | Subject | Disposition | Local evidence (read) |
|---|---|---|---|---|
| 1 | `613c84cf458b6b9c699ae6d07d2299ec047122fc` | fix(deps,ci): upgrade vulnerable undici across scopes and pin markdownlint-cli2 (#20999, #21002) | **needs implementation** (undici floor). The markdownlint and docs-lint parts are deliberate divergence. | [package.json:86](../../../package.json) pins `"undici": "^7.30.1"`. [pnpm-lock.yaml:5268](../../../pnpm-lock.yaml) and `:10557` lock `undici@7.30.1`. The upstream commit raises the 7.x floor to 7.30.2 and moves the upstream root to 8.12.4. `git grep` finds no `markdownlint`, `lint:md` or `npx --yes` in tracked package.json or `.github/workflows/*.yml`. The upstream `electron/` and `@omniroute/opencode-plugin-v2/` manifests are not in the tree (`git ls-files` returns 0). |
| 2 | `55a212c951ba7e988e5579f389ac7994dc025cdf` | fix(cli,build): remove unpinned postinstall SQLite installs and ship offline rebuild planner (#21001) | **already present** for the offline no-install behaviour. The rebuild planner and npm-ci-retry parts are deliberate divergence. | [cli/hooks/postinstall.js:9](../../../cli/hooks/postinstall.js) calls `ensureSqliteRuntime({ allowInstall: false })`. Line `:15` does the same for the tray runtime. [cli/hooks/sqliteRuntime.js:130](../../../cli/hooks/sqliteRuntime.js) takes `allowInstall`. `:147` returns before `npmInstall` when `!allowInstall`. `:11` pins `BETTER_SQLITE3_VERSION = "12.11.1"`, the same version as [pnpm-lock.yaml:2826](../../../pnpm-lock.yaml). `:184` installs only with that exact version and `--save-exact`, from `installBetterSqliteInBackground` (`:165`), which `cli/hooks/postinstall.js` never calls. Regression test: [tests/unit/port-omniroute-21033-offline-postinstall.test.js:9](../../../tests/unit/port-omniroute-21033-offline-postinstall.test.js). Upstream `scripts/build/sqliteRebuildPlan.mjs`, `scripts/build/postinstall.mjs`, `bin/cli/runtime/` and `.github/actions/npm-ci-retry/` are not in the tree. |
| 3 | `5831b4f3043d25d61e7786bf886adb6bb5555c44` | fix(docker): enforce REQUIRE_API_KEY=true in Bun images and add #20998 security gate suite (#21000, #20998) | **deliberate divergence** (no Bun image). See concern 3. | `Dockerfile.bun` is not in the tree (`git ls-files` returns 0). [Dockerfile:46](../../../Dockerfile) to `:50` set `NODE_ENV`, `PORT`, `HOSTNAME`, `NEXT_TELEMETRY_DISABLED` and `DATA_DIR`. None of them sets an API-key default. `git grep REQUIRE_API_KEY` outside `internal/docs` and `tests` returns nothing. The gate suite `tests/unit/security-remediation-20998.test.mjs` is not in the tree. |
| 4 | `f4afd685285148816ddd6481b3de3ad8141b38fb` | fix(ci,build): run explicit better-sqlite3 source build on Android and keep Vale independent (#20998) | **deliberate divergence** (no counterpart) | No Android source-rebuild path. `git grep` for `build-from-source`, `npm rebuild` and `gypfile` in `cli/`, `scripts/` and `bin/` returns nothing. [cli/hooks/postinstall.js](../../../cli/hooks/postinstall.js) (20 lines) never rebuilds a driver. No Vale or docs-lint job exists in [.github/workflows/ci.yml](../../../.github/workflows/ci.yml) (`git grep -i vale` and `docs-lint` return nothing). |
| 5 | `84a4be5c5fa6ad799064b935f764ba0ba9e6f91f` | fix(build): guard rebuildCwd on plan.action === 'rebuild' in postinstall (#20998) | **deliberate divergence** (no counterpart) | The local postinstall has no rebuild working directory. [cli/hooks/postinstall.js](../../../cli/hooks/postinstall.js) and [cli/hooks/sqliteRuntime.js](../../../cli/hooks/sqliteRuntime.js) contain no `npm rebuild` or `cwd` for one. `scripts/build/postinstall.mjs` is not in the tree. |
| 6 | `c4e74c03f619e8084d5a3a8149ece0fdffd1bcce` | test(build): align the #17017 js-yaml pin with the version markdownlint-cli2 hoists | **deliberate divergence** (no counterpart) | `tests/unit/build/ref-parser-js-yaml-17017.test.ts` is not in the tree. `git grep json-schema-ref-parser` outside `internal/docs` returns nothing. [package.json](../../../package.json) and [cli/package.json](../../../cli/package.json) declare no `js-yaml` dependency. |
| 7 | `7e6164f257706df6e47f4c048c4457112c2445eb` | Merge remote-tracking branch 'origin/release/v3.8.55' into HEAD | **already present** (merge; no PR-net content of its own). Parents `84a4be5c` and `b4ff3daa`. | The first-parent diff carries release-branch content that is not in the PR's 23-file net list (for example `bin/cli/launch/*` and `docs/guides/LAUNCH*.md`). The PR-net effect is measured against base `7a583d9c`, and rows 1–6 account for every net file. |
| 8 | `7fc6ce9ebde2c948cebdaacd57e16824e3ed54cc` | Merge remote-tracking branch 'origin/release/v3.8.55' into HEAD | **already present** (merge; no PR-net content of its own). Parents `c4e74c03` and `a7000ec2`. | The first-parent diff carries `open-sse/`, `src/` and `Dockerfile` changes from the release branch. None of them is in the PR's 23-file net list. |
| 9 | `2053851df4e9d359e149ac90260475a198d8bb97` | Merge remote-tracking branch 'origin/release/v3.8.55' into HEAD | **already present** (merge; head at merge). Parents `7fc6ce9e` and base `7a583d9c`. | Same as row 8. The PR-net files are covered by rows 1–6. |

## Net PR file map (23 files, base `7a583d9c` to head `2053851d`)

| File | Commits |
|---|---|
| `.github/workflows/ci.yml` | 1, 4 |
| `.github/actions/npm-ci-retry/action.yml` | 2 |
| `@omniroute/opencode-plugin-v2/package.json`, `package-lock.json` | 1 |
| `Dockerfile.bun` | 3 |
| `bin/cli/runtime/index.mjs`, `bin/cli/runtime/sqliteRuntime.mjs` | 2 |
| `config/quality/dependency-allowlist.json`, `config/quality/gate-manifest.json` | 1 |
| `electron/package.json`, `electron/package-lock.json` | 1 |
| `package.json`, `package-lock.json` | 1, 2 |
| `scripts/build/pack-artifact-policy.ts` | 2 |
| `scripts/build/postinstall.mjs` | 2, 4, 5 |
| `scripts/build/sqliteRebuildPlan.mjs` (added) | 2 |
| `scripts/postinstall.mjs` | 2 |
| `tests/unit/build/npm-ci-retry-composite.test.ts` | 2 |
| `tests/unit/build/ref-parser-js-yaml-17017.test.ts` | 6 |
| `tests/unit/build/sqlite-rebuild-plan.test.mjs` (added) | 2 |
| `tests/unit/pack-artifact-policy.test.ts` | 2 |
| `tests/unit/runtime/postinstall-warmup-no-install.test.mjs` (added) | 2 |
| `tests/unit/security-remediation-20998.test.mjs` (added) | 3, 4, 5 |

## Needs implementation (later unit)

- **Row 1, undici floor.** Raise the `undici` floor in [package.json:86](../../../package.json) to the patched 7.x line (`^7.30.2`, per the commit) and update the pnpm lock entries at [pnpm-lock.yaml:5268](../../../pnpm-lock.yaml) and `:10557`. Confirm the advisory first (concern 1). The upstream 8.x move is a major-version change and is needed only if DurinDoor adopts that line.

Nothing else in this PR is missing locally. Rows 2 and 3 have a remaining question for a later unit; see concern 3.

## Concerns

1. **Advisory not verified.** The commit cites `GHSA-mqg3-3v4r-cm32`. `gh api advisories/GHSA-mqg3-3v4r-cm32` returned 404, and the CVE id in the commit message is not one I could confirm. The row 1 finding rests on the upstream commit's own claim, not on an advisory I read.
2. **Disagreement with an earlier note.** [1073-nov26-night.md](1073-nov26-night.md) (row 1) marks `613c84cf` as "Not applicable". This review finds a real gap: the local `undici` is `7.30.1`, below the `7.30.2` floor the upstream commit sets. The markdownlint part is not applicable, but the undici part is needed.
3. **Node image default posture.** The upstream Bun comment says the Node Dockerfile already defaults to requiring an API key via #13679. The local [Dockerfile](../../../Dockerfile) sets no such default, and `git grep REQUIRE_API_KEY` finds nothing outside docs and tests. This is outside PR #21033 and was not verified beyond the Dockerfile read. It should be a separate review item.
4. **Merge rows.** Rows 7–9 were judged from the PR-net file list, not by reviewing every line of their first-parent diffs, which carry release-branch content.
5. **Labels.** "Deliberate divergence" records that an upstream surface is absent from this checkout. It does not show that anyone chose the absence.
6. **Lockfile mismatch.** Upstream's `package-lock.json` (npm) changes were not compared. The local tree uses pnpm (`pnpm-lock.yaml`), so those hunks have no direct counterpart.

## Checks run

- `gh api repos/cheaper-inference/OmniRoute/pulls/21033` and `.../pulls/21033/commits`: 9 commits, state merged, head `2053851d`.
- `gh api repos/cheaper-inference/OmniRoute/commits/<sha>` for each of the 9 SHAs: parents and file lists.
- `gh api repos/cheaper-inference/OmniRoute/pulls/21033/files`: 23 changed files.
- Diff media type for rows 1–6 read at each SHA.
- `git ls-files` for upstream-only paths (`Dockerfile.bun`, `scripts/build`, `.github/actions`, `tests/unit/build`, `electron`, `@omniroute`, `bin/cli/runtime`): 0 files each.
- `git grep -i` for `markdownlint`, `npx --yes`, `REQUIRE_API_KEY`, `json-schema-ref-parser`, `build-from-source` and `npm rebuild`, excluding `internal/docs` and `tests`: no matches. `git grep -i vale` and `docs-lint` over `.github/workflows/*.yml`: no matches.
- Line-numbered reads of [cli/hooks/postinstall.js](../../../cli/hooks/postinstall.js), [cli/hooks/sqliteRuntime.js](../../../cli/hooks/sqliteRuntime.js) and [tests/unit/port-omniroute-21033-offline-postinstall.test.js](../../../tests/unit/port-omniroute-21033-offline-postinstall.test.js).
