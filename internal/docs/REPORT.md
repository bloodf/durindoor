# Validation Report

## Owner validation item: frozen-runner validation (2026-11-23)

- Frozen-runner validation **remains an owner item**. It is still outstanding: it was not run and not verified in this checkout.
- Heitor explicitly authorized shipment on `checks.full` **while waiving** the frozen-runner validation.
- This record does **not** claim that frozen-runner validation passed. The only claim is that shipment was authorized by the owner on the basis of `checks.full`, with frozen-runner validation explicitly waived and left open for the owner.

Status: open owner item — no frozen-runner validation evidence.

## DurinDoor V5 completion checklist and ownership handoff

### Verified `main` baseline

- Baseline commit: `4678b65ad29d99c4dc08625973ab830bc6ece73a` (PR `#2959`, `fix(ui): resolve post-S21 model picker, auto-sync and test regressions`), following the pre-S21 `ad5df7b90a83debf3ecfc006003c108b757909d8` qualification baseline (`#2945`).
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
  - `#2957` (`828d3c1ce1596ef281063fb6f85346a4e7cc4e27`): `refactor(ui): remove DURINDOOR_UI_V5 switch and legacy runtime hooks` (retires `DURINDOOR_UI_V5`, `uiVersion.js`, `useUiV5.js`, and `v5-int-20-default.test.js`, making `<html data-ui="v5">` unconditional across production, website dashboard demo, and Storybook)
  - `#2958` (`d2f79a2f86e831ee975bd91a27f984557f0e7162`): `test(storybook): fix S21 story regressions and close #1067 coverage gaps`
  - `#2959` (`4678b65ad29d99c4dc08625973ab830bc6ece73a`): `fix(ui): resolve post-S21 model picker, auto-sync and test regressions`
- Release version: `5.0.0` in root `package.json` and `cli/package.json` (bumped in PR `#2924`, commit `c32f7dd04301af2885a123ba6d98d633313840f9`).
- Coordination policy: `.orq` is retired and absent from the repository; remaining V5 delivery uses native T3 coordination only, with no new orchestration scripts or frameworks.

### Audited disposition of open GitHub issues on `origin/main`

All 59 previously audited issues were verified against `origin/main` (`4678b65ad29d99c4dc08625973ab830bc6ece73a`) and the owner's `2026-12-10` scope decisions:

- Per the owner's `2026-12-10` directive, WCAG/accessibility certification and `#1067` `--mode final` Storybook AAA runtime sweeps are excluded from V5 scope, `#1067` was closed (`2026-12-10`), and browser E2E stays Chrome-only (Firefox and WebKit waived).
- Issue totals across the 59 previously audited issues: `38` previously landed issues closed (`2026-12-10`) + `#1067` closed (`2026-12-10`, `39` closed total); `18` completed V5 code/audit/parity epics and trackers (`#1057`-`#1066`, `#1068`-`#1071`, `#1074`, `#2020`, `#2034`, `#2331`) ready for post-qualification closure; `#1320` (`Dependency Dashboard`) permanently open; and `#1056` (`Roadmap`) held open solely pending owner unlock for `v5.0.0` release/deploy.
- `0` open non-owner-blocked code/doc sub-items remain on `4678b65ad29d99c4dc08625973ab830bc6ece73a`.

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

#### Scope-excluded issue closed (1 issue)

- `#1067` (closed `2026-12-10`): excluded from V5 scope per the owner's `2026-12-10` directive excluding WCAG/accessibility certification and `--mode final` Storybook AAA runtime sweeps.

#### Open tracking epics, roadmaps, and dashboards (20 issues)

- Completed V5 code/audit/parity epics and trackers ready for post-qualification closure (`18` issues): `#1057`-`#1066`, `#1068`-`#1071` (`14` completed epics; `#1067`, `#1072`, and `#1073` are closed), `#1074` (audit evidence inventory), `#2020` (Preserve-review triage), `#2034` (Provider sign-in parity), and `#2331` (Full product review tracking).
- Permanently open dashboard (`1` issue): `#1320` (`Dependency Dashboard`).
- Release-hold roadmap (`1` issue): `#1056` (`Roadmap`), held open solely pending owner unlock for `v5.0.0` release/deploy.

#### Remaining V5 code items and OmniRoute `#22372` disposition (0 open code issues)

- Actionable non-owner-blocked code/doc sub-items remaining on `origin/main` (`4678b65ad29d99c4dc08625973ab830bc6ece73a`): **0** (`38` landed issues + `#1067` closed `2026-12-10`; `18` completed epics/trackers ready for post-qualification closure; `#1320` permanently open; `#1056` held solely pending owner release/deploy unlock; S21 and post-S21 regressions completed across `#2948`, `#2951`-`#2955`, `#2957`, `#2958`, and `#2959`).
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
- Wave S21, Storybook coverage, release prep, and post-S21 fixes merged on `main` (`#2947`-`#2959`): `#2947` aligned `scripts/check-storybook-coverage.mjs` to Chrome-only matrix; `#2948` retired the Storybook `v5-review` boundary plugins; `#2949` repaired Dockerfile patches, release-gate deps, and CLI tarball size; `#2950` added missing CSF stories for uncovered V5 surfaces; `#2951`-`#2955` removed `useUiV5`/`uiVersion` conditionals and flag-off branches across all production surfaces; `#2956` fixed Codex profile name regex escaping; `#2957` (`828d3c1ce1596ef281063fb6f85346a4e7cc4e27`) retired `DURINDOOR_UI_V5`, `uiVersion.js`, `useUiV5.js`, and `tests/unit/v5-int-20-default.test.js`, making `<html data-ui="v5">` unconditional in production, website demo, and Storybook; `#2958` (`d2f79a2f86e831ee975bd91a27f984557f0e7162`) fixed S21 Storybook regressions; and `#2959` (`4678b65ad29d99c4dc08625973ab830bc6ece73a`) resolved post-S21 model picker, auto-sync, and test regressions.
- Post-S21 final qualification documentation (`docs/v5-final-qualification-post-s21`): records post-S21 final exact-head qualification on `4678b65ad29d99c4dc08625973ab830bc6ece73a`, the `2026-12-10` owner scope directives, `CHANGELOG.md` sync (`#2946`-`#2959`), and the owner-exclusive release/deploy hold.

### Completion status vs pending owner-exclusive release and deployment hold

- **Code & Functional Qualification Status**: COMPLETE on `4678b65ad29d99c4dc08625973ab830bc6ece73a`.
  - S21 legacy UI switch removal (`#2948`, `#2951`-`#2955`, `#2957`) and post-S21 Storybook, model picker, auto-sync, and test regression fixes (`#2958`, `#2959`) are merged on `main`.
  - Post-S21 final exact-head qualification Tracks Q1, Q2, and Q3 passed on `4678b65ad29d99c4dc08625973ab830bc6ece73a`.
  - Per the owner's `2026-12-10` directive, WCAG/accessibility certification and `#1067` `--mode final` Storybook AAA runtime sweeps are excluded from V5 scope (`#1067` closed `2026-12-10`), and browser E2E stays Chrome-only (Firefox and WebKit waived).
  - `0` open non-owner-blocked code/doc sub-items remain, and `18` completed V5 code/audit/parity epics and trackers (`#1057`-`#1066`, `#1068`-`#1071`, `#1074`, `#2020`, `#2034`, `#2331`) are ready for post-qualification closure.
- **Pending Owner-Exclusive Release & Deployment Hold**: STRICTLY BLOCKED awaiting explicit owner authorization:
  - Creating the `v5.0.0` git tag and publishing the GitHub Release;
  - Re-enabling disabled GitHub release workflows;
  - Rotating or re-checking `NPM_TOKEN` (last updated `2026-07-04`; npm publish has failed with `E404` since `v4.10.0`) and running `npm publish` (`durindoor` CLI);
  - Publishing the GHCR container image;
  - Resuming Vercel production deploy (held pending owner authorization);
  - Keeping `#1056` (`Roadmap`) open until release/deploy unlock (`#1320` remains permanently open);
  - Waived frozen-runner owner validation item (recorded at the top of this report).

### Storybook inventory state (`4678b65ad29d99c4dc08625973ab830bc6ece73a`) and `#1067` exclusion

- Reconciled source and scenario hashes in `tests/e2e/storybook-surfaces.json` across PR `#2943` (`4da063b33`), PR `#2945` (`ad5df7b90`), PR `#2950` (`e251619f7`, adding missing CSF stories), S21 PRs (`#2948`, `#2951`-`#2955`, `#2957`), PR `#2956` (`72afa162a`), PR `#2958` (`d2f79a2f8`), and PR `#2959` (`4678b65ad`).
- Exact manifest and build totals on `4678b65ad29d99c4dc08625973ab830bc6ece73a`: `684` rows (`172` retained approved, `512` pending) and `1,610` `referenceStories` (`12` approved, `1,598` pending) across `2,714` built stories (`2,714` story entries, `0` docs, `0` unmapped built stories), `builtIndexSha256` `2b8198ae27b9fc5671fa00e193a07715b539c72325d5589059efc2e4a9d6036c`, `sourceCensusSha256` `b67a2080c88844650542bd2af57fe32068c4897a1537023f5a2d55e29df59472`, `runtimeStatus: "pending"`.
- `scripts/sync-storybook-inventory.mjs --check` and `scripts/check-storybook-coverage.mjs --mode inventory` PASS on `4678b65ad29d99c4dc08625973ab830bc6ece73a`.
- `--mode final` (`512` pending rows + `1,598` pending `referenceStories`, and container-hardened `tests/e2e/compose.yml` AAA runtime sweeps) is excluded/deferred out of V5 per the owner's `2026-12-10` WCAG/a11y exclusion directive (`#1067` closed `2026-12-10`). `tests/unit/1300-v5-storybook-inventory.test.js` pins `pendingRows.length > 0` and `pendingReferences.length > 0` and requires `--mode final` to reject unreviewed rows/references, so no rows or references were removed or auto-approved.
- Post-S21 CLI and standalone artifact qualification passed on `4678b65ad29d99c4dc08625973ab830bc6ece73a` (Track Q2 below; historical pre-S21 `ad5df7b90a83debf3ecfc006003c108b757909d8` Track C3 and `1a140214dda7102bf59ca226d4ca23788ba6521b` dry-run `durindoor-5.0.0.tgz` SHA-256 `fe387392439493bcfa9fa3e58895692c1285b4272bbac8864d983a879edd750e` retained below).

### Exact-head post-S21 final qualification results (`4678b65ad29d99c4dc08625973ab830bc6ece73a`)

All three post-S21 final qualification tracks passed on exact `origin/main` head `4678b65ad29d99c4dc08625973ab830bc6ece73a`:

- **Track Q1 (Full local CI)**: PASS across all full-CI checks:
  - `pnpm run lint`: ESLint `0` errors (`374` warnings across `2,013` files), `check-anti-slop` `0` diagnostics across `4,088` files.
  - `check:docs`, `check:v5-stories`, `check:agent-index`, `check:registry-index`, `check:provider-catalog`, `check:postgres-migrations` (`43` files), `test:projects` (`4,146` files: `1,044` unit / `3,102` integration): ALL PASS.
  - `(cd tests && pnpm run test:ci)` (with frozen `website/` and `cli/` deps installed per `local-ci.mjs`): `12/12` sequential batches PASS (`4,146` test files: `4,128` passed, `18` skipped, `0` failed; `12,185` Vitest suites passed; `56,009` tests: `55,887` passed, `0` failed, `122` skipped, `0` todo; `0` runtime/unhandled errors).
  - `verify-no-regression.mjs`: `0` raw failures, `tests/__baseline__/known-fails.txt` empty (`0` lines).
  - `storybook:build` (`2,714` stories, `0` docs) + `sync-storybook-inventory --check` + `check-storybook-coverage --mode inventory`: PASS.
- **Track Q2 (App/CLI build and packed artifact smoke)**: PASS:
  - `pnpm run build`: `192/192` static pages, `.next/standalone` `253M` (`216,467,484` bytes), `verify:static` (`35` assets) PASS, `verify:installed` (`better-sqlite3`, `37` static assets) PASS.
  - `pnpm -C cli run build`: `192/192` static pages, `cli/app` `238M` (`199,267,841` bytes), `smoke-installed-artifact.mjs cli/app/custom-server.js` (`node:sqlite`, `37` static assets) PASS.
  - `npm pack ./cli`: `durindoor-5.0.0.tgz` `53,332,741` bytes (`53.33 MB` / `50.86 MiB`, under `80 MB`), `13,317` tar entries, SHA-256 `0a5eb5ecc351261d0e9a42a2a0c026a68d9285fc38ca87a248fdfca8d71accb6`, `smoke-npm-pack.mjs` (`node:sqlite`, migrations `#1`-`#42`, `37` static assets) PASS.
- **Track Q3 (Website build and 4-shard Chrome-only Playwright E2E)**: PASS:
  - `pnpm -C website run build`: `196/196` static pages (`59.31s`).
  - 4-shard Chrome Playwright E2E (`docs.spec.mjs`, `marketing.spec.mjs`, `public-verification.spec.mjs`): **`113/113`** passed (`33/33`, `24/24`, `28/28`, `28/28`), `0` failed, `0` skipped, `0` flaky, `0` leaked processes/ports (Firefox and WebKit waived per owner Chrome-only direction).
- Disposition summary on `4678b65ad29d99c4dc08625973ab830bc6ece73a`: **Code & Functional Qualification Status** is COMPLETE; **Pending Owner-Exclusive Release & Deployment Hold** remains STRICTLY BLOCKED awaiting explicit owner authorization (`v5.0.0` git tag, re-enabling disabled GitHub release workflows, rotating or re-checking `NPM_TOKEN` (last updated `2026-07-04`; `E404` on npm publish since `v4.10.0`), `npm publish`, GHCR image publish, Vercel production deploy (held pending owner authorization), keeping `#1056` open until release/deploy unlock, and waived frozen-runner owner item).

### Historical pre-S21 exact-head qualification results (`ad5df7b90a83debf3ecfc006003c108b757909d8`)

All four post-implementation qualification tracks passed on exact `origin/main` head `ad5df7b90a83debf3ecfc006003c108b757909d8`:

- **Track A4 (Full local CI)**: `14/14` checks PASS: `lint` `0` errors (`0` anti-slop diagnostics across `4,067` files), `check:docs`, `check:v5-stories`, `check:agent-index`, `check:registry-index`, `check:provider-catalog`, `check:postgres-migrations` (`43` files), `test:projects` (`4,148` files: `1,049` unit / `3,099` integration), `(cd tests && pnpm run test:ci)` `12/12` batches (`4,148/4,148` files passed, `12,218` suites, `56,172` tests: `56,050` passed, `0` failed, `122` skipped, `0` todo, `0` collection/runtime/unhandled errors), `verify-no-regression.mjs` `0` raw failures, `tests/__baseline__/known-fails.txt` empty, and `storybook:build` + `sync-storybook-inventory --check` + `check-storybook-coverage --mode inventory` PASS.
- **Track B2 (Website build and Playwright E2E, Chrome-only per owner decision)**: `pnpm -C website run build` PASS (`196/196` static pages); 4-shard Chrome Playwright E2E **`113/113`** passed (`33/33`, `24/24`, `28/28`, `28/28`), `0` failed, `0` skipped, `0` flaky, `0` missing/extra/duplicate cases, and `cleanup.ok: true` (`procfs`). Firefox and WebKit are explicitly waived per owner Chrome-only direction.
- **Track C3 (App/CLI build and packed artifact smoke)**: `pnpm run build` (`.next/standalone` `865M`), `verify:static` (`35` assets), `verify:installed` (`37` static assets), `pnpm -C cli run build` (`cli/app` `830M`), `npm pack ./cli` (`durindoor-5.0.0.tgz`, `204,544,727` bytes, `39,335` files, SHA256 `a01165af757cb65ac7cb0eaf369f264ecda03b8c4e080bd6884b0f8ce1f0d733`), and `smoke-npm-pack.mjs` PASS (`node:sqlite`, migrations `#1`-`#42`, `37` static assets).
- **Track D (V5 Chrome production route evidence)**: **`1,832/1,832`** cases passed across `82` distinct surfaces / `84` registry files / `458` `(route, story)` pairs (`431` unique story IDs) in 4 balanced shards (`460/460`, `460/460`, `456/456`, `456/456`), `0` failures, `0` console errors, `0` Axe serious/critical violations, `0px` max overflow; itemized surface ledger recorded in [2026-12-10 production Chrome audit](./audits/v5-production-2026-12-10/README.md).
- Historical note: this pre-S21 `ad5df7b90a83debf3ecfc006003c108b757909d8` qualification baseline is superseded by the post-S21 final exact-head qualification on `4678b65ad29d99c4dc08625973ab830bc6ece73a` above and the owner's `2026-12-10` scope decisions.
