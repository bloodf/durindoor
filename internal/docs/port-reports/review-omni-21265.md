# OmniRoute PR #21265 review: manage local resources across coding clients

Reconciles ledger row H0550 (`parity-scope-069`, "No row-level implementation verdict located; review required") in [2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md). The earlier verdict for the same PR is row O0100 in that refresh, cited from [1073-nov26-am.md:85](1073-nov26-am.md) as "Not applicable", on the ground that `src/lib/cli-helper` and `src/app/api/local` are absent. This review keeps that absence finding and does not treat absence as non-applicability; see the verdict below.

This is a read-only review. No product code, test, ledger row or upstream object was changed.

## Scope and freeze

- Upstream PR: [cheaper-inference/OmniRoute#21265](https://github.com/cheaper-inference/OmniRoute/pull/21265), "feat(cli): manage local resources across coding clients". Base `release/v3.8.55`. Read via `gh api` on 2026-12-06.
- The PR head is a moving branch. The PR endpoint reported head `549b32c5a32b11ebb34d29548ed1c87dafb21de6` and `updated_at` 2026-12-02. That head is not reviewed here.
- Upstream intake is frozen at 2026-11-27. The PR has 13 commits. Four are dated before the freeze (committer dates 2026-11-26). The other nine are dated 2026-12-01 to 2026-12-02, after the freeze, so the PR changed after the freeze.
- The frozen state reviewed here ends at `5bf5b154fde5a57868a4d1e690b4a2dde26af323`. That is the last pre-freeze commit and the SHA ledger row O0100 cites. The four frozen commits were read at their own SHAs (`repos/cheaper-inference/OmniRoute/commits/<sha>` and the raw commit patch). The nine post-freeze commits were only listed (subject and date) from the PR commit list; they were not read.
- Local comparison is against this worktree's HEAD. The worktree does not contain any upstream commit, so every local statement below is a read of the local tree at the time of review.

## Verdicts by commit

Disposition values: **already present**, **missing**, **deliberate divergence**, **needs implementation**, or **unreviewed** (with reason). "Needs implementation" means the local tree lacks the surfaces the commit touches and the local equivalents differ in shape, so a later unit must build the behaviour in DurinDoor's structure rather than cherry-pick the commit.

| # | Commit (frozen) | Date (UTC) | Subject | Disposition |
|---:|---|---|---|---|
| 1 | `fe7761f126be1249c8920fccb28f27bb0c9bed71` | 2026-11-26 04:24 | feat(dashboard): manage local client libraries | needs implementation |
| 2 | `508b21a582f7aa22d2f9b406dd2a6a8c1047fa7a` | 2026-11-26 04:26 | docs(changelog): describe local client management | needs implementation (see decision note) |
| 3 | `ab03afb7baa7cbba63c787cb0e3434b47ca4cf87` | 2026-11-26 04:27 | fix(dashboard): point skill action type at its schema | needs implementation (fold into unit U1) |
| 4 | `5bf5b154fde5a57868a4d1e690b4a2dde26af323` | 2026-11-26 05:08 | refactor(cli): simplify client library operations | needs implementation (fold into units U1 to U3) |

No frozen commit is already present. No frozen commit is a documented deliberate divergence.

### Post-freeze commits (not dispositioned)

These commits are after the 2026-11-27 freeze. They are recorded here and are not part of the frozen intake, so they receive no disposition in this report. A later review must pin them explicitly before any of them can be ported.

| Commit | Date (UTC) | Subject | Status |
|---|---|---|---|
| `bb07d101ecfeae18c10992aa1d9eab07cc52500f` | 2026-12-01 14:53 | chore(cli): sync local client libraries with release base (merge) | unreviewed: post-freeze |
| `1575e937c5efadf2e25256edc64060dccdb3eec4` | 2026-12-01 15:10 | fix(cli): address local client management review | unreviewed: post-freeze |
| `00846b95b23bede9cf721b87bef38864ab7a3ed8` | 2026-12-01 17:34 | feat(ui): add IDE and CLI clients to the sidebar | unreviewed: post-freeze |
| `c38e10603249787857f6de19ce06cac46060bc5e` | 2026-12-01 18:30 | fix(cli): qualify client settings and native resources | unreviewed: post-freeze |
| `b68490adeddaf73d4031aa3323c1cf63ed74cee3` | 2026-12-01 21:16 | fix(cli): restore client library import and assignments | unreviewed: post-freeze |
| `023436722c420b9c6faac0fb13913640ceaa7436` | 2026-12-01 21:35 | fix(cli): preserve imported MCP settings and group duplicate skills | unreviewed: post-freeze |
| `26608412889c49e3ca58b911ea0636d1b3ba6d97` | 2026-12-02 02:11 | fix(cli): toggle shared Codex skills per client | unreviewed: post-freeze |
| `f6716a3769f244f7ff50fb15834c7d77af178c47` | 2026-12-02 02:21 | fix(cli): guard shared skill assignment conflicts | unreviewed: post-freeze |
| `549b32c5a32b11ebb34d29548ed1c87dafb21de6` | 2026-12-02 02:26 | fix(cli): honor Codex native skill restrictions | unreviewed: post-freeze (current PR head at review time) |

## Evidence per frozen commit

### 1. `fe7761f1` feat(dashboard): manage local client libraries — needs implementation

Upstream, at this SHA (file list and hunks of modified files read from the commit patch):

- New surfaces: `src/app/(dashboard)/dashboard/cli-code/manage/{page.tsx,ClientResourceMatrix.tsx}`; seven `src/app/api/local/client-*` routes; seven `src/lib/cli-helper/client*.ts` modules; `codexSkillConfig.ts` is not in this commit; tests under `tests/unit/cli-helper/`, `tests/unit/ui/`.
- Modified: `package.json` adds dependency `"yaml": "2.9.1"` (hunk `@@ -448`); `CliCodePageClient.tsx` adds a link to `/dashboard/cli-code/manage`; `CodexToolCard.tsx` adds a `keepOfficialLogin` checkbox and disables cloud API-key selection when it is set; `api/cli-tools/codex-settings/route.ts` adds `keepOfficialLogin` to GET, a local-endpoint guard, and `env_key: "OMNIROUTE_API_KEY"` when the official login is kept; `api/cli-tools/codex-profiles/route.ts` adds a `PUT` activation path that respects the same flag; `src/i18n/messages/en.json` adds 69 lines.

Local, at HEAD (read):

- No `src/app/(dashboard)/dashboard/cli-code/`, `src/lib/cli-helper/`, or `src/app/api/local/` exists (`git ls-files` returns zero entries for each).
- `package.json` has no `yaml` entry (`git grep yaml -- package.json` returns nothing).
- `src/app/api/cli-tools/codex-settings/route.js:180` GET has no keep-login field. `:210` POST has no keep-login branch. `:307-310` writes `model_providers.9router` with `name: "DurinDoor"`, `wire_api: "responses"`, and no `env_key`. `:351` DELETE has no keep-login branch.
- `src/app/api/cli-tools/codex-profiles/route.js` exports only `GET` (`:22`), `POST` (`:43`) and `DELETE` (`:74`). It has no `PUT` activation path.
- `src/app/(dashboard)/dashboard/cli-tools/components/CodexToolCard.js:33` component signature has no keep-login prop; `keepOfficialLogin` appears nowhere under `src/` or `tests/`.
- `src/app/(dashboard)/dashboard/cli-tools/CLIToolsPageClient.js:10` imports only `MitmLinkCard`; there is no client-library link.
- No `clientManagement` or `codexKeepOfficialLogin` message key exists (`git grep` over `src/` returns nothing).
- Upstream helpers the commit depends on are absent: `src/lib/api/requireCliToolsAuth`, `src/lib/db/cliToolState`, `src/shared/services/cliRuntime`, `src/shared/services/backupService`, `src/shared/services/apiKeyResolver`, `src/lib/dataPaths`, `src/shared/validation/schemas/cli` (each has zero tracked files).
- Route policy: `src/lib/auth/routePolicy.js:155` puts `/api/cli-tools` under the `local-only` gate. No `/api/local` entry exists, so the seven upstream `/api/local` routes would be unprotected by policy until one is added.

Build required by a later unit (U1 to U3 below): the backend libraries, the `/api/local` routes with a `local-only` policy entry, the keep-official-login branch in the Codex settings and profiles routes, the checkbox, the manage page and the copy. The `yaml` dependency is needed only if the ported libraries use it. Whether DurinDoor keeps the `9router` provider key is a decision the unit must make first (see concerns).

### 2. `508b21a5` docs(changelog): describe local client management — needs implementation (decision note)

Upstream adds `changelog.d/features/21265-local-client-libraries.md` (one line).

Local: no `changelog.d/` directory exists (`git ls-files changelog.d` is empty). The repository keeps `CHANGELOG.md` at the root (1794 lines). `AGENTS.md` contains no changelog rule (`grep -i changelog AGENTS.md` returns nothing).

This is not evidence of a deliberate divergence, because no document records a decision to avoid fragments. Whether DurinDoor adopts fragments is a maintainer decision. Until it is made, the entry belongs in `CHANGELOG.md` with the feature unit.

### 3. `ab03afb7` fix(dashboard): point skill action type at its schema — needs implementation (fold into U1)

Upstream renames a local constant in `src/lib/cli-helper/clientSkillLibrary.ts` from `action` to `skillAction` (the `z.enum` at line 20) to fix a type-name collision that breaks the production type check. Only three lines change in that file.

Local: `src/lib/cli-helper/clientSkillLibrary.ts` does not exist. The fix has no standalone meaning and must be applied when U1 introduces that module.

### 4. `5bf5b154` refactor(cli): simplify client library operations — needs implementation (fold into U1 to U3)

Upstream touches 11 files: `ClientResourceMatrix.tsx`, `manage/page.tsx`, `codex-settings/route.ts`, seven `src/lib/cli-helper/client*.ts` modules, and one test. I read the file list and the `codex-settings/route.ts` hunks. The changes to the seven `cli-helper` modules were reviewed at file level only, not line by line.

The `codex-settings/route.ts` hunk changes the provider section. Upstream moves it into `mergeCodexSettings`, writes provider key `omniroute` with display name `OmniRoute`, and sets `env_key` to `OMNIROUTE_API_KEY` or `OPENAI_API_KEY` depending on the flag. It also adds `isLocalCodexEndpoint`.

Local, at HEAD: the provider key is `model_providers.9router` (`src/app/api/cli-tools/codex-settings/route.js:307`), with no `env_key` and no `isLocalCodexEndpoint`. The local `getCodexDir` uses `os.homedir()` (`:21`), not a config-home helper. All other touched files are absent locally.

## Build units (for a later worker, not this one)

- **U1, client library backend.** Add `src/lib/cli-helper/client*.ts` (or DurinDoor's JS equivalent), `codexSkillConfig`, and the `/api/local/client-*` routes. Add a `local-only` entry for `/api/local` in `src/lib/auth/routePolicy.js`. Decide the Codex provider key first.
- **U2, keep official Codex login.** Extend `codex-settings/route.js` GET/POST/DELETE, add the `PUT` activation to `codex-profiles/route.js`, and add the checkbox to `CodexToolCard.js`, with the local-endpoint guard.
- **U3, manage page and copy.** Add `cli-tools/manage` (or the chosen path), the resource matrix, the sidebar link and the message keys.
- **U4, release note.** Decide the changelog convention, then add the entry.

## Verdict

- Frozen commits: none is already present. Four are needs-implementation. Upstream's `codex-settings` change touches code that exists locally in a different shape, so a cherry-pick will not apply.
- The prior "Not applicable" verdict (O0100, [1073-nov26-am.md:85](1073-nov26-am.md)) is correct about absence but mislabels it. Whether DurinDoor wants the feature is a product decision. The technical state is that the feature is missing.

## Concerns

- **Provider key.** Local writes `model_providers.9router` (`codex-settings/route.js:307`). `CLAUDE.md` says the default identity is DurinDoor and that `9router` is accepted only at the input boundary, for read-only support. Writing the legacy key is a divergence from that convention that this review did not verify against a recorded decision. It needs an owner decision before U1.
- **Auth model.** Upstream relies on `requireCliToolsAuth` with `alwaysRequireAuth`. Local has no such helper. Its gate is the global `local-only` policy (`routePolicy.js:155`). U1 must choose one model and apply it to `/api/local` as well.
- **Unverified.** Nothing was built, run or tested, per worker rules. Upstream code was not executed. The seven `cli-helper` modules and the test files in commit 4 were reviewed at file level only.
