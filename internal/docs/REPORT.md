# Validation Report

## Owner validation item: frozen-runner validation (2026-11-23)

- Frozen-runner validation **remains an owner item**. It is still outstanding: it was not run and not verified in this checkout.
- Heitor explicitly authorized shipment on `checks.full` **while waiving** the frozen-runner validation.
- This record does **not** claim that frozen-runner validation passed. The only claim is that shipment was authorized by the owner on the basis of `checks.full`, with frozen-runner validation explicitly waived and left open for the owner.

Status: open owner item — no frozen-runner validation evidence.

## DurinDoor V5 completion checklist and ownership handoff

### Verified `main` baseline

- Baseline commit: `ad5df7b90a83debf3ecfc006003c108b757909d8` (PR `#2945`, `fix(ui): resolve V5 Chrome evidence failures on login, endpoint modal, and provider models`).
- Merged PR chain on `main` since `#2939` (`c65f84b55a9ac81c1e917c5d4485884e5b499638`), `#2941` (`5d6b0c5416a9ae5bed086c56e1cbb1ffc3b6b7ff`), and `#2942` (`bcc708e732b5b333c35a34e7aa866f3240c74015`):
  - `#2940` (`1a140214dda7102bf59ca226d4ca23788ba6521b`): `docs(v5): add completion checklist and sync 5.0.0 changelog`
  - `#2943` (`4da063b3374f9809ca755f0af62de662370d071c`): `chore(storybook): reconcile stale inventory hashes after #2938`
  - `#2944` (`e4e0962e5f9b02ceadec62cf70534048f725dd22`): `fix(tests): align Antigravity Responses usage test with #2927 accounting contract`
  - `#2945` (`ad5df7b90a83debf3ecfc006003c108b757909d8`): `fix(ui): resolve V5 Chrome evidence failures on login, endpoint modal, and provider models`
- Release version: `5.0.0` in root `package.json` and `cli/package.json` (bumped in PR `#2924`, commit `c32f7dd04301af2885a123ba6d98d633313840f9`).
- Coordination policy: `.orq` is retired and absent from the repository; remaining V5 delivery uses native T3 coordination only, with no new orchestration scripts or frameworks.

### Audited disposition of open GitHub issues on `origin/main`

All 59 previously audited issues were verified against `origin/main` (`ad5df7b90a83debf3ecfc006003c108b757909d8`): the 38 already-landed issues are now **closed** (closed `2026-12-10`), `21` tracking/roadmap/dashboard issues remain open (`#1056`-`#1071`, `#1074`, `#1320`, `#2020`, `#2034`, `#2331`), `0` open PRs exist, and `0` actionable non-owner-blocked code/doc sub-items remain open outside `#1067`, S21, and owner-exclusive holds:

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

- Actionable non-owner-blocked code/doc sub-items remaining on `origin/main` (`ad5df7b90a83debf3ecfc006003c108b757909d8`) outside `#1067`, S21, and owner-exclusive holds: **0** (`38` landed issues closed `2026-12-10`, `21` open tracking epics/roadmaps/dashboards, `0` open PRs).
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
- Wave 3 final documentation and qualification audit (`docs/v5-final-qualification-report-20261210`): records exact-head `ad5df7b90a83debf3ecfc006003c108b757909d8` Tracks A4, B2, C3, and D in `internal/docs/REPORT.md`, adds [2026-12-10 production Chrome audit](./audits/v5-production-2026-12-10/README.md), updates `internal/docs/README.md`, and syncs `#2943`, `#2944`, and `#2945` in `CHANGELOG.md`.

### Mandatory remaining acceptance and release gates before claiming V5 complete

1. Independent different-model-family review and exact-head reduced gate on every PR before merge (Google-authored PRs require a non-Google reviewer).
2. Exact-head `ad5df7b90a83debf3ecfc006003c108b757909d8` qualification tracks (Tracks A4, B2, C3, and D below) passed; `#1067` `--mode final` closure (`512` pending rows + `1,533` pending `referenceStories`, container-hardened `tests/e2e/compose.yml` runtime harness, and resolving `scripts/check-storybook-coverage.mjs` 3-engine `MATRIX` vs Chrome-only owner direction) remains **open for owner decision** (Firefox and WebKit explicitly waived per owner Chrome-only direction).
3. S21 legacy UI switch cleanup (`DURINDOOR_UI_V5` flag-off branches, incumbents, and Storybook boundary plugin) remains **open for owner decision**, gated on `#1067` acceptance.
4. Frozen-runner owner validation item (recorded above in this report), closure of the `21` open tracking/roadmap/dashboard issues (`#1056`-`#1071`, `#1074`, `#1320`, `#2020`, `#2034`, `#2331`), and owner-exclusive deploy, `npm publish` (`durindoor` CLI), git tag, and GitHub Release publication remain **open for owner decision** and strictly held until explicit owner authorization.

### Storybook inventory reconciliation and `#1067` final-mode qualification findings

- Reconciled stale source and scenario hashes in `tests/e2e/storybook-surfaces.json` across PR `#2943` (`4da063b33`, reconciling `#2938` changes to `AddApiKeyModal.js` and `EditConnectionModal.js`) and PR `#2945` (`ad5df7b90`, reconciling `/login`, `ApiKeyModelAccessModal.js`, `CompatibleModelsSection.js`, and `PassthroughModelsSection.js`). Manifest totals remain `684` rows (`172` approved, `512` pending) and `1,545` `referenceStories` (`12` approved, `1,533` pending) with `0` unmapped built stories (`builtIndexSha256` `3de33a6b6c99ca4c39f9f2c1f1cbf9eeb2fb6e3cbfc07ba347788672f1bdc613`, `sourceCensusSha256` `1153596deb260d8efd07ad2a80b0595518da666119a6c53c39a0cab856065209`). `tests/unit/1300-v5-storybook-inventory.test.js` pins `pendingRows.length > 0` and `pendingReferences.length > 0` and requires `--mode final` to reject unreviewed rows/references.
- `--mode final` (`pnpm run check:storybook-coverage`) remains **open for owner decision** under `#1067` with `512` pending rows + `1,533` pending `referenceStories` (`0` unmapped); none are removed or auto-approved until reviewed.
- Real `--mode final` runtime harness requirements remain **open for owner decision**: `--artifact-dir` plus `DURINDOOR_CANDIDATE_SHA=<40-hex>` from container-hardened `tests/e2e/Dockerfile` and `tests/e2e/compose.yml` (`QA_IMAGE`, `QA_RUNS_HOST_DIR`, internal `qa` bridge network with `fake-upstream` and `app`), alongside reconciling `scripts/check-storybook-coverage.mjs` hardcoded 3-engine `MATRIX` (`chromium`, `firefox`, `webkit`) with the owner's Chrome-only direction.
- CLI and standalone artifact qualification passed on `ad5df7b90a83debf3ecfc006003c108b757909d8` (Track C3 below; prior `1a140214dda7102bf59ca226d4ca23788ba6521b` dry-run produced `durindoor-5.0.0.tgz` SHA256 `fe387392439493bcfa9fa3e58895692c1285b4272bbac8864d983a879edd750e`).

### Exact-head qualification results (`ad5df7b90a83debf3ecfc006003c108b757909d8`)

All four post-implementation qualification tracks passed on exact `origin/main` head `ad5df7b90a83debf3ecfc006003c108b757909d8`:

- **Track A4 (Full local CI)**: `14/14` checks PASS: `lint` `0` errors (`0` anti-slop diagnostics across `4,067` files), `check:docs`, `check:v5-stories`, `check:agent-index`, `check:registry-index`, `check:provider-catalog`, `check:postgres-migrations` (`43` files), `test:projects` (`4,148` files: `1,049` unit / `3,099` integration), `(cd tests && pnpm run test:ci)` `12/12` batches (`4,148/4,148` files passed, `12,218` suites, `56,172` tests: `56,050` passed, `0` failed, `122` skipped, `0` todo, `0` collection/runtime/unhandled errors), `verify-no-regression.mjs` `0` raw failures, `tests/__baseline__/known-fails.txt` empty, and `storybook:build` + `sync-storybook-inventory --check` + `check-storybook-coverage --mode inventory` PASS.
- **Track B2 (Website build and Playwright E2E, Chrome-only per owner decision)**: `pnpm -C website run build` PASS (`196/196` static pages); 4-shard Chrome Playwright E2E **`113/113`** passed (`33/33`, `24/24`, `28/28`, `28/28`), `0` failed, `0` skipped, `0` flaky, `0` missing/extra/duplicate cases, and `cleanup.ok: true` (`procfs`). Firefox and WebKit are explicitly waived per owner Chrome-only direction.
- **Track C3 (App/CLI build and packed artifact smoke)**: `pnpm run build` (`.next/standalone` `865M`), `verify:static` (`35` assets), `verify:installed` (`37` static assets), `pnpm -C cli run build` (`cli/app` `830M`), `npm pack ./cli` (`durindoor-5.0.0.tgz`, `204,544,727` bytes, `39,335` files, SHA256 `a01165af757cb65ac7cb0eaf369f264ecda03b8c4e080bd6884b0f8ce1f0d733`), and `smoke-npm-pack.mjs` PASS (`node:sqlite`, migrations `#1`-`#42`, `37` static assets).
- **Track D (V5 Chrome production route evidence)**: **`1,832/1,832`** cases passed across `82` distinct surfaces / `84` registry files / `458` `(route, story)` pairs (`431` unique story IDs) in 4 balanced shards (`460/460`, `460/460`, `456/456`, `456/456`), `0` failures, `0` console errors, `0` Axe serious/critical violations, `0px` max overflow; itemized surface ledger recorded in [2026-12-10 production Chrome audit](./audits/v5-production-2026-12-10/README.md).
- Remaining items **open for owner decision** before V5 closure/release: `#1067` `--mode final` (`512` pending rows + `1,533` pending `referenceStories`, container-hardened `tests/e2e/compose.yml`, 3-engine `MATRIX` vs Chrome-only direction), S21 (`DURINDOOR_UI_V5` removal gated on `#1067`), frozen-runner validation item, closing the `21` open tracking issues, and owner-held deploy, `npm publish`, git tag, and GitHub Release actions.
