# Validation Report

## Owner validation item: frozen-runner validation (2026-11-23)

- Frozen-runner validation **remains an owner item**. It is still outstanding: it was not run and not verified in this checkout.
- Heitor explicitly authorized shipment on `checks.full` **while waiving** the frozen-runner validation.
- This record does **not** claim that frozen-runner validation passed. The only claim is that shipment was authorized by the owner on the basis of `checks.full`, with frozen-runner validation explicitly waived and left open for the owner.

Status: open owner item — no frozen-runner validation evidence.

## DurinDoor V5 completion checklist and ownership handoff

### Verified `main` baseline

- Baseline commit: `72afa162a98b57ddfbfae5720676105dd2158da6` (PR `#2956`, `fix(cli-tools): escape hyphen in Codex profile name pattern`), following the `ad5df7b90a83debf3ecfc006003c108b757909d8` qualification baseline (`#2945`).
- Merged PR chain on `main` since `#2939` (`c65f84b55a9ac81c1e917c5d4485884e5b499638`), `#2941` (`5d6b0c5416a9ae5bed086c56e1cbb1ffc3b6b7ff`), and `#2942` (`bcc708e732b5b333c35a34e7aa866f3240c74015`):
  - `#2940` (`1a140214dda7102bf59ca226d4ca23788ba6521b`): `docs(v5): add completion checklist and sync 5.0.0 changelog`
  - `#2943` (`4da063b3374f9809ca755f0af62de662370d071c`): `chore(storybook): reconcile stale inventory hashes after #2938`
  - `#2944` (`e4e0962e5f9b02ceadec62cf70534048f725dd22`): `fix(tests): align Antigravity Responses usage test with #2927 accounting contract`
  - `#2945` (`ad5df7b90a83debf3ecfc006003c108b757909d8`): `fix(ui): resolve V5 Chrome evidence failures on login, endpoint modal, and provider models`
  - `#2946` (`ef31e3c611bc0659a7d68adfa234b51fdda15a25`): `docs(v5): record exact-head ad5df7b9 qualification results and 2026-12-10 audit`
  - `#2947` (`cb3228a401262bbec9da51f9facddcab23624510`): `chore(e2e): align Storybook coverage gate to Chrome-only matrix`
  - `#2948` (`396b2d86319bdb6a79fcf16738a27843bbc75eef`): `refactor(storybook): retire v5 review boundary plugins for S21`
  - `#2949` (`a458232e39d0b743edce42cd6d7736ab12916e57`): `fix(release): repair Dockerfile patches, release-gate deps and CLI tarball size`
  - `#2950` (`e251619f7c2742fe6bebb8e9a58e4637725bf154`): `test(storybook): add missing CSF stories for uncovered V5 surfaces`
  - `#2951` (`a48702a52b58ca5d1ce18a689e4a10b9f485dc21`): `refactor(ui): remove V5 switch from combos, model picker, usage and token saver`
  - `#2952` (`8b113ce36c8c5643888a05d80b9e34437b0b1ea3`): `refactor(ui): remove V5 switch from inspection, logs, tools and access routes`
  - `#2953` (`7a08fe3ecfddde8777e583df054167402e281204`): `refactor(ui): remove V5 switch from media, clients, settings and dialogs`
  - `#2955` (`e937a39d2932fc1ac9d1c42a4928665d41084cf7`): `refactor(ui): remove V5 switch from primitives, shell, login and auth modals`
  - `#2954` (`5301d834bdbf594564d399ff3885be423fa6f537`): `refactor(ui): remove V5 switch from providers, detail views and dialogs`
  - `#2956` (`72afa162a98b57ddfbfae5720676105dd2158da6`): `fix(cli-tools): escape hyphen in Codex profile name pattern`
  - Wave S21-B6-Final (branch `refactor/s21-b6-remove-ui-v5-switch`): retires `DURINDOOR_UI_V5`, `uiVersion.js`, `useUiV5.js`, and `v5-int-20-default.test.js`, and makes `<html data-ui="v5">` unconditional across production, website dashboard demo, and Storybook.
- Release version: `5.0.0` in root `package.json` and `cli/package.json` (bumped in PR `#2924`, commit `c32f7dd04301af2885a123ba6d98d633313840f9`).
- Coordination policy: `.orq` is retired and absent from the repository; remaining V5 delivery uses native T3 coordination only, with no new orchestration scripts or frameworks.

### Audited disposition of open GitHub issues on `origin/main`

All 59 previously audited issues were verified against `origin/main` (`ad5df7b90a83debf3ecfc006003c108b757909d8`, with subsequent S21 and release fixes through `72afa162a98b57ddfbfae5720676105dd2158da6`): the 38 already-landed issues are now **closed** (closed `2026-12-10`), `21` tracking/roadmap/dashboard issues remain open (`#1056`-`#1071`, `#1074`, `#1320`, `#2020`, `#2034`, `#2331`), S21 switch removal completes with this PR (`refactor/s21-b6-remove-ui-v5-switch`), and `0` actionable non-owner-blocked code/doc sub-items remain open outside `#1067`, post-S21 final exact-head qualification on merged `main`, and owner-exclusive holds:

#### Landed V5 issues closed (38 issues)

- Review, correctness, and upstream parity fixes (20 issues):
  - `#2661`: fixed host-UID determinism in `tests/unit/browser-shard-cleanup-procfs.test.js` in PR `#2941` (`5d6b0c5416a9ae5bed086c56e1cbb1ffc3b6b7ff`); native macOS `/proc` support remains documented as Linux-only and fail-closed in `internal/docs/local-ci.md`.
  - `#2691`: single `## OpenAI batch input limits` heading verified in `docs/reference/environment.mdx` (PR `#2793`).
  - `#2698`: negative Responses stream receipt totals rejected with regression coverage in `tests/unit/issue-2698-negative-response-total.test.js` (PR `#2793`).
  - `#2699`: bare Responses EOF usage projection landed with `tests/unit/issue-2699-response-eof-projection.test.js` (PR `#2793`).
  - `#2701`: final Claude stream text preserved in call-log snapshots at EOF with `tests/unit/issue-2701-claude-eof-snapshot.test.js` (PR `#2793`).
  - `#2704`: Claude cache-read precedence aligned across streaming and JSON with `tests/unit/issue-2704-cache-read-precedence.test.js` (PR `#2793`).
  - `#2740`: keyless registry search redirects validated against private targets with `tests/unit/search-keyless-redirect-2740.test.js` (PR `#2793`).
  - `#2744`: Azure OpenAI deployment-pool add/edit controls, Storybook stories, and accessibility sizing landed (PRs `#2909`, `#2910`, `#2911`).
  - `#2760`: `internal/docs/port-reports/qual-5250.md` attributes truncated-stream safety to the gateway incomplete-upstream guard rather than `finalizeOnFlush` (PR `#2845`).
  - `#2763`: fusion judge preserves the original prompt and appends the judge turn for string Responses input in `open-sse/services/combo.js` (PR `#2793`).
  - `#2766`: empty-body combo retry re-enters normal response error classification in `open-sse/services/combo.js` (PR `#2793`).
  - `#2768`: standalone `omp-extension/` no longer imports `../src/shared/utils/typeChecks.js` outside the copied artifact (PR `#2793`).
  - `#2769`: `docker-compose.postgres.yml` `postgres18` profile passes `-c io_method=worker` and `-c io_workers=8` on the server command line and mounts `durindoor-pg18-data:/var/lib/postgresql` (PR `#2892`, proofs in PR `#2899`).
  - `#2774`: `typescript` (`6.0.3`) is declared in root `devDependencies` in `package.json` (PR `#2793`).
  - `#2779`: `jsconfig.json` removes deprecated `baseUrl` and configures valid no-emit typechecking (PR `#2793`).
  - `#2781`: CLI menu and tray modules import package-local `../../shared/utils/typeChecks.cjs` rather than parent paths outside `cli/` (PRs `#2833`, `#2848`).
  - `#2790`: `tests/unit/adobe-firefly-api-onboarding.test.js` and `tests/unit/adobe-firefly-web-registration.test.js` isolate `DATA_DIR` per fixture in private temp directories (PR `#2916`).
  - `#2794`: removed residual homepage `waitUntil: "networkidle"` waits in `website/tests/marketing.spec.mjs`, `website/tests/docs.spec.mjs`, `website/tests/public-verification.spec.mjs`, and `website/tests/home-readiness.mjs` with regression coverage in `tests/unit/website-home-readiness-2794.test.js` (PR `#2941`, `5d6b0c5416a9ae5bed086c56e1cbb1ffc3b6b7ff`).
  - `#2806`: failed strict-proxy pool tests stay fail-closed with regressions `tests/unit/strict-pool-unavailable-2806.test.js` and `tests/unit/health-probe-strict-pool-2806.test.js` (PR `#2853`).
  - `#2814`: MiniMax `get_voice` and voice ownership isolation landed with `tests/unit/minimax-voice-ownership-2814.test.js` and sibling ownership tests (PRs `#2853`, `#2891`).
- Architecture review slices (13 issues): `#2255`, `#2259`, `#2261`, `#2287`, `#2289`, `#2291`, `#2292`, `#2300`, `#2302`, `#2305`, `#2309`, `#2313`, `#2314` (completed across the architecture refactor series culminating in PRs `#2912`, `#2916`, `#2917`, `#2922`).
- Backlog, provider, and deployment deliverables (5 issues):
  - `#1113`: opt-in Entra inference authentication landed in PR `#2887`.
  - `#1114`: research and design record landed in `internal/docs/auth/organizations-cost-centers-design.md` (PR `#2892`); remains a design document only, with no multi-tenant runtime implementation authorized.
  - `#1147`: reproducible Nix packaging under `nix/` and isolated build proofs landed in PRs `#2898` and `#2899`.
  - `#1234`: `syntx` provider registered in `open-sse/providers/registry/syntx.js` and indexed in `open-sse/providers/registry/index.js` (PR `#2337` and subsequent media activation).
  - `#1241`: `uc` consumer provider registered in `open-sse/providers/registry/uc.js` behind `DURINDOOR_UC_CONSUMER_SIGNIN=1` and indexed in `open-sse/providers/registry/index.js` (PRs `#2882`, `#2892`).

#### Open tracking epics, roadmaps, and dashboards (21 issues)

- Roadmap, audit inventory, and V5 epics (17 issues): `#1056` (roadmap), `#1057` through `#1071` (15 active epics; `#1072` and `#1073` are already closed), and `#1074` (audit evidence inventory).
- Ongoing trackers (4 issues): `#1320` (Dependency Dashboard), `#2020` (Preserve-review triage), `#2034` (Provider sign-in parity), and `#2331` (Full product review tracking).

#### Remaining V5 code items and OmniRoute `#22372` disposition (0 open code issues)

- Actionable non-owner-blocked code/doc sub-items remaining on `origin/main` (`72afa162a98b57ddfbfae5720676105dd2158da6`) outside `#1067`, post-S21 final exact-head qualification, and owner-exclusive holds: **0** (`38` landed issues closed `2026-12-10`, `21` open tracking epics/roadmaps/dashboards, S21 completed across `#2948`, `#2951`-`#2955`, and the final S21 switch-removal PR).
- Upstream OmniRoute `#22372` disposition (complete on `origin/main`):
  - `apimart`, `crazyrouter`, and `siliconflow-cn` landed in PR `#2939` (`c65f84b55a9ac81c1e917c5d4485884e5b499638`).
  - `amux` landed in PR `#2942` (`bcc708e732b5b333c35a34e7aa866f3240c74015`) using `GET /v1/me` key verification (`quirks.validationChatFallback: false`, not a chat probe) and a server-side keyless discovery guard preserving `noAuth: true` and `authType: "optional"` / `"none"` providers via `registryAllowsKeylessCredential`.
  - Cloudflare-blocked dispositions (`dreamprompting`, `netwrck`, `rewind`) remain documented in `internal/docs/port-reports/omni-radar-22372.md` (PR `#2942`).

### V5 finalization lanes and ownership

- Lane 1 (`fix/v5-procfs-test-and-home-readiness`, PR `#2941`, merged to `main` at `5d6b0c5416a9ae5bed086c56e1cbb1ffc3b6b7ff`): `#2661` (`tests/unit/browser-shard-cleanup-procfs.test.js` host-UID determinism) and `#2794` (website Playwright homepage readiness without `networkidle`).
- Lane 2 (`port/amux-provider-radar-22372`, PR `#2942`, merged to `main` at `bcc708e732b5b333c35a34e7aa866f3240c74015`): OmniRoute `#22372` `amux` (`GET /v1/me` verification, `quirks.validationChatFallback: false`, `registryAllowsKeylessCredential` keyless discovery guard) and Cloudflare-blocked provider port report (`internal/docs/port-reports/omni-radar-22372.md`).
- Lane 3 (`docs/v5-checklist-and-changelog-sync`, PR `#2940`, merged to `main` at `1a140214dda7102bf59ca226d4ca23788ba6521b`): initial V5 completion checklist and ownership handoff in `internal/docs/REPORT.md`, discoverability update in `internal/docs/README.md`, and `CHANGELOG.md` `# 5.0.0` reconciliation (`#2925` through `#2942`).
- Wave 3 qualification fixes merged on `main`:
  - PR `#2943` (`4da063b3374f9809ca755f0af62de662370d071c`): reconciled stale Storybook inventory source hashes after `#2938`.
  - PR `#2944` (`e4e0962e5f9b02ceadec62cf70534048f725dd22`): aligned Antigravity Responses usage test with the `#2927` accounting contract.
  - PR `#2945` (`ad5df7b90a83debf3ecfc006003c108b757909d8`): resolved V5 Chrome evidence failures on `/login`, `ApiKeyModelAccessModal`, and `/dashboard/providers/[id]` model sections (`CompatibleModelsSection` and `PassthroughModelsSection`).
- Wave 3 final documentation and qualification audit (`docs/v5-final-qualification-report-20261210`, PR `#2946`): records exact-head `ad5df7b90a83debf3ecfc006003c108b757909d8` Tracks A4, B2, C3, and D in `internal/docs/REPORT.md`, adds [2026-12-10 production Chrome audit](./audits/v5-production-2026-12-10/README.md), updates `internal/docs/README.md`, and syncs `#2943`, `#2944`, and `#2945` in `CHANGELOG.md`.
- Wave S21, Storybook coverage, and release prep on `main` (`#2947`-`#2956` and `refactor/s21-b6-remove-ui-v5-switch`): `#2947` aligned `scripts/check-storybook-coverage.mjs` to Chrome-only matrix; `#2948` retired the Storybook `v5-review` boundary plugins; `#2949` repaired Dockerfile patches, release-gate deps, and CLI tarball size; `#2950` added missing CSF stories for uncovered V5 surfaces; `#2951`-`#2955` removed `useUiV5`/`uiVersion` conditionals and flag-off branches across all production surfaces; `#2956` fixed Codex profile name regex escaping; and Wave S21-B6-Final removes `DURINDOOR_UI_V5`, `uiVersion.js`, `useUiV5.js`, and `tests/unit/v5-int-20-default.test.js`, making `<html data-ui="v5">` unconditional in production, website demo, and Storybook.

### Mandatory remaining acceptance and release gates before claiming V5 complete

1. Independent different-model-family review and exact-head reduced gate on every PR before merge (Google-authored PRs require a non-Google reviewer), followed by post-S21 final exact-head qualification on merged `main`.
2. Pre-S21 exact-head `ad5df7b90a83debf3ecfc006003c108b757909d8` qualification tracks (Tracks A4, B2, C3, and D below) passed; post-S21 final exact-head qualification on merged `main` and `#1067` `--mode final` closure (`512` pending rows + `1,574` pending `referenceStories` review and container-hardened `tests/e2e/compose.yml` runtime harness; `scripts/check-storybook-coverage.mjs` aligned to Chrome-only in `#2947`) remain **open for owner decision**.
3. S21 legacy UI switch cleanup is **completed** across `#2948` (Storybook boundary plugins), `#2951`-`#2955` (flag-off branches and incumbents), and Wave S21-B6-Final (`DURINDOOR_UI_V5`, `uiVersion.js`, `useUiV5.js`, `v5-int-20-default.test.js` retired; `<html data-ui="v5">` unconditional).
4. Frozen-runner owner validation item (recorded above in this report), closure of the `21` open tracking/roadmap/dashboard issues (`#1056`-`#1071`, `#1074`, `#1320`, `#2020`, `#2034`, `#2331`), and owner-exclusive deploy, `npm publish` (`durindoor` CLI), git tag (`v5.0.0`), and GitHub Release publication remain **open for owner decision** and strictly held until explicit owner authorization.

### Storybook inventory reconciliation and `#1067` final-mode qualification findings

- Reconciled source and scenario hashes in `tests/e2e/storybook-surfaces.json` across PR `#2943` (`4da063b33`), PR `#2945` (`ad5df7b90`), PR `#2950` (`e251619f7`, adding missing CSF stories), S21 PRs (`#2948`, `#2951`-`#2955`), PR `#2956` (`72afa162a`), and Wave S21-B6-Final. Manifest totals are `684` rows (`172` retained approved, `512` pending) and `1,586` `referenceStories` (`12` approved, `1,574` pending) across `2,674` built stories with `0` unmapped built stories (`builtIndexSha256` `0b4f788dbdf18bea1b922d8c298a02f1b3fdd86048d61822c5bf941fbef42921`, `sourceCensusSha256` `b7caf0e713b02275f7e3002acfb96d04eb003a1447826592d7e1b0d2a01aed5d`). `tests/unit/1300-v5-storybook-inventory.test.js` pins `pendingRows.length > 0` and `pendingReferences.length > 0` and requires `--mode final` to reject unreviewed rows/references.
- `--mode final` (`pnpm run check:storybook-coverage`) remains **open for owner decision** under `#1067` with `512` pending rows + `1,574` pending `referenceStories` (`0` unmapped); none are removed or auto-approved until reviewed.
- Real `--mode final` runtime harness requirements remain **open for owner decision**: `--artifact-dir` plus `DURINDOOR_CANDIDATE_SHA=<40-hex>` from container-hardened `tests/e2e/Dockerfile` and `tests/e2e/compose.yml` (`QA_IMAGE`, `QA_RUNS_HOST_DIR`, internal `qa` bridge network with `fake-upstream` and `app`, using the 4-cell Chrome-only `MATRIX` aligned in PR `#2947`).
- CLI and standalone artifact qualification passed on `ad5df7b90a83debf3ecfc006003c108b757909d8` (Track C3 below; prior `1a140214dda7102bf59ca226d4ca23788ba6521b` dry-run produced `durindoor-5.0.0.tgz` SHA256 `fe387392439493bcfa9fa3e58895692c1285b4272bbac8864d983a879edd750e`).

### Exact-head qualification results (`ad5df7b90a83debf3ecfc006003c108b757909d8`)

All four post-implementation qualification tracks passed on exact `origin/main` head `ad5df7b90a83debf3ecfc006003c108b757909d8`:

- **Track A4 (Full local CI)**: `14/14` checks PASS: `lint` `0` errors (`0` anti-slop diagnostics across `4,067` files), `check:docs`, `check:v5-stories`, `check:agent-index`, `check:registry-index`, `check:provider-catalog`, `check:postgres-migrations` (`43` files), `test:projects` (`4,148` files: `1,049` unit / `3,099` integration), `(cd tests && pnpm run test:ci)` `12/12` batches (`4,148/4,148` files passed, `12,218` suites, `56,172` tests: `56,050` passed, `0` failed, `122` skipped, `0` todo, `0` collection/runtime/unhandled errors), `verify-no-regression.mjs` `0` raw failures, `tests/__baseline__/known-fails.txt` empty, and `storybook:build` + `sync-storybook-inventory --check` + `check-storybook-coverage --mode inventory` PASS.
- **Track B2 (Website build and Playwright E2E, Chrome-only per owner decision)**: `pnpm -C website run build` PASS (`196/196` static pages); 4-shard Chrome Playwright E2E **`113/113`** passed (`33/33`, `24/24`, `28/28`, `28/28`), `0` failed, `0` skipped, `0` flaky, `0` missing/extra/duplicate cases, and `cleanup.ok: true` (`procfs`). Firefox and WebKit are explicitly waived per owner Chrome-only direction.
- **Track C3 (App/CLI build and packed artifact smoke)**: `pnpm run build` (`.next/standalone` `865M`), `verify:static` (`35` assets), `verify:installed` (`37` static assets), `pnpm -C cli run build` (`cli/app` `830M`), `npm pack ./cli` (`durindoor-5.0.0.tgz`, `204,544,727` bytes, `39,335` files, SHA256 `a01165af757cb65ac7cb0eaf369f264ecda03b8c4e080bd6884b0f8ce1f0d733`), and `smoke-npm-pack.mjs` PASS (`node:sqlite`, migrations `#1`-`#42`, `37` static assets).
- **Track D (V5 Chrome production route evidence)**: **`1,832/1,832`** cases passed across `82` distinct surfaces / `84` registry files / `458` `(route, story)` pairs (`431` unique story IDs) in 4 balanced shards (`460/460`, `460/460`, `456/456`, `456/456`), `0` failures, `0` console errors, `0` Axe serious/critical violations, `0px` max overflow; itemized surface ledger recorded in [2026-12-10 production Chrome audit](./audits/v5-production-2026-12-10/README.md).
- Remaining items **open for owner decision** before V5 closure/release: post-S21 final exact-head qualification on merged `main`, `#1067` `--mode final` (`512` pending rows + `1,574` pending `referenceStories` review and container-hardened `tests/e2e/compose.yml` runtime harness), frozen-runner validation item, closing the `21` open tracking issues, and owner-held deploy, `npm publish`, git tag (`v5.0.0`), and GitHub Release actions. (S21 switch removal is complete in `refactor/s21-b6-remove-ui-v5-switch`.)
