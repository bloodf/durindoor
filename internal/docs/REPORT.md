# Validation Report

## Owner validation item: frozen-runner validation (2026-11-23)

- Frozen-runner validation **remains an owner item**. It is still outstanding: it was not run and not verified in this checkout.
- Heitor explicitly authorized shipment on `checks.full` **while waiving** the frozen-runner validation.
- This record does **not** claim that frozen-runner validation passed. The only claim is that shipment was authorized by the owner on the basis of `checks.full`, with frozen-runner validation explicitly waived and left open for the owner.

Status: open owner item — no frozen-runner validation evidence.

## DurinDoor V5 completion checklist and ownership handoff

### Verified `main` baseline

- Baseline commit: `bcc708e732b5b333c35a34e7aa866f3240c74015` (PR `#2942`, `port(omniroute): add Amux AI connection and #22372 radar dispositions`), incorporating PR `#2941` (`5d6b0c5416a9ae5bed086c56e1cbb1ffc3b6b7ff`, `fix(tests): make procfs status test uid-independent and remove home networkidle waits`) merged onto `main` after PR `#2939` (`c65f84b55a9ac81c1e917c5d4485884e5b499638`).
- Release version: `5.0.0` in root `package.json` and `cli/package.json` (bumped in PR `#2924`, commit `c32f7dd04301af2885a123ba6d98d633313840f9`).
- Coordination policy: `.orq` is retired and absent from the repository; remaining V5 delivery uses native T3 coordination only, with no new orchestration scripts or frameworks.

### Audited disposition of open GitHub issues on `origin/main`

All 59 open GitHub issues were audited against `origin/main` (`bcc708e732b5b333c35a34e7aa866f3240c74015`) git history and repository files:

#### Already-landed issues awaiting owner closure (38 issues)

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

- Genuinely open V5 code issues remaining prior to post-implementation full CI, E2E, and `#1067` qualification: **0** (all 59 open GitHub issues are either landed and awaiting owner closure or open tracking epics, roadmaps, and dashboards).
- Upstream OmniRoute `#22372` disposition (complete on `origin/main`):
  - `apimart`, `crazyrouter`, and `siliconflow-cn` landed in PR `#2939` (`c65f84b55a9ac81c1e917c5d4485884e5b499638`).
  - `amux` landed in PR `#2942` (`bcc708e732b5b333c35a34e7aa866f3240c74015`) using `GET /v1/me` key verification (`quirks.validationChatFallback: false`, not a chat probe) and a server-side keyless discovery guard preserving `noAuth: true` and `authType: "optional"` / `"none"` providers via `registryAllowsKeylessCredential`.
  - Cloudflare-blocked dispositions (`dreamprompting`, `netwrck`, `rewind`) remain documented in `internal/docs/port-reports/omni-radar-22372.md` (PR `#2942`).

### V5 finalization lanes and ownership

- Lane 1 (`fix/v5-procfs-test-and-home-readiness`, PR `#2941`, merged to `main` at `5d6b0c5416a9ae5bed086c56e1cbb1ffc3b6b7ff`): `#2661` (`tests/unit/browser-shard-cleanup-procfs.test.js` host-UID determinism) and `#2794` (website Playwright homepage readiness without `networkidle`).
- Lane 2 (`port/amux-provider-radar-22372`, PR `#2942`, merged to `main` at `bcc708e732b5b333c35a34e7aa866f3240c74015`): OmniRoute `#22372` `amux` (`GET /v1/me` verification, `quirks.validationChatFallback: false`, `registryAllowsKeylessCredential` keyless discovery guard) and Cloudflare-blocked provider port report (`internal/docs/port-reports/omni-radar-22372.md`).
- Lane 3 (`docs/v5-checklist-and-changelog-sync`, PR `#2940`, open): this V5 completion checklist and ownership handoff in `internal/docs/REPORT.md`, discoverability update in `internal/docs/README.md`, and `CHANGELOG.md` `# 5.0.0` reconciliation (`#2925` through `#2942`).

### Mandatory remaining acceptance and release gates before claiming V5 complete

1. Independent different-model-family review and exact-head reduced gate on every PR before merge (Google-authored PRs require a non-Google reviewer).
2. Post-implementation full local CI (`cd tests && pnpm run test:ci`), full E2E suite, Firefox and WebKit browser matrix, and Storybook final coverage (`pnpm run check:storybook-coverage`) under `#1067`, resolving the exact-head attribution and multi-engine limits recorded in [V5 production integration plan (#1300)](./v5-production-integration.md).
3. S21 legacy UI switch cleanup (`DURINDOOR_UI_V5` flag-off branches, incumbents, and Storybook boundary plugin) only after `#1067` accepts the final V5 release candidate.
4. Frozen-runner owner validation item (recorded above in this report) plus owner-only npm (`durindoor` CLI) and GitHub Release publication, which remain strictly held until owner authorization.

### Storybook inventory reconciliation and `#1067` final-mode qualification findings

- Reconciled the 3 stale `pending` source hashes introduced after `#2920` by PR `#2938` (`src/app/(dashboard)/dashboard/providers/[id]/AddApiKeyModal.js` and `src/shared/components/EditConnectionModal.js`) using `node scripts/sync-storybook-inventory.mjs --write`. Affected rows: `src/app/(dashboard)/dashboard/providers/[id]/AddApiKeyModal.js#AddApiKeyModal`, `src/app/(dashboard)/dashboard/providers/[id]/AddApiKeyModal.js#ChatgptWebCookieSteps`, and `src/shared/components/EditConnectionModal.js#EditConnectionModal`, along with their scenario `sourceHashes` referencing those two files. Manifest totals remain `684` rows (`172` approved, `512` pending) and `1,545` `referenceStories` (`12` approved, `1,533` pending) with zero rows removed and zero approval status changes; `--mode inventory` passes with `0` truly unmapped built stories.
- Exact breakdown of the `2,403` `--mode final` orphan lines on `1a140214`: `870` stories belonging to `512` `reviewStatus: "pending"` production rows plus `1,533` `reviewStatus: "pending"` `referenceStories` (`0` unmapped); none are removed or auto-approved until reviewed.
- Real `--mode final` runtime harness requirements: `--artifact-dir` plus `DURINDOOR_CANDIDATE_SHA=<40-hex>` from container-hardened `tests/e2e/Dockerfile` and `tests/e2e/compose.yml` (`QA_IMAGE`, `QA_RUNS_HOST_DIR`, internal `qa` bridge network with `fake-upstream` and `app`). Docker and podman are absent on the local development host; the harness must run on an owner-authorized Docker host, alongside reconciling `scripts/check-storybook-coverage.mjs` hardcoded 3-engine `MATRIX` (`chromium`, `firefox`, `webkit`) with the owner's Chrome-only runtime direction.
- CLI and standalone artifact qualification (`pnpm run build`, `verify:static`, `verify:installed`, `cli build`, `npm pack`, `verify:packed`) passed cleanly on `1a140214dda7102bf59ca226d4ca23788ba6521b` (`TMPDIR` outside ancestor `node_modules`), producing `durindoor-5.0.0.tgz` (SHA256 `fe387392439493bcfa9fa3e58895692c1285b4272bbac8864d983a879edd750e`).
