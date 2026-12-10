# Validation Report

## Owner validation item: frozen-runner validation (2026-11-23)

- Frozen-runner validation **remains an owner item**. It is still outstanding: it was not run and not verified in this checkout.
- Heitor explicitly authorized shipment on `checks.full` **while waiving** the frozen-runner validation.
- This record does **not** claim that frozen-runner validation passed. The only claim is that shipment was authorized by the owner on the basis of `checks.full`, with frozen-runner validation explicitly waived and left open for the owner.

Status: open owner item — no frozen-runner validation evidence.

## DurinDoor V5 completion checklist and ownership handoff

### Verified `main` baseline

- Baseline commit: `c65f84b55a9ac81c1e917c5d4485884e5b499638` (PR `#2939`, `port(omniroute): add three authenticated chat provider connections`).
- Release version: `5.0.0` in root `package.json` and `cli/package.json` (bumped in PR `#2924`, commit `c32f7dd04301af2885a123ba6d98d633313840f9`).
- Coordination policy: `.orq` is retired and absent from the repository; remaining V5 delivery uses native T3 coordination only, with no new orchestration scripts or frameworks.

### Audited disposition of open GitHub issues on `origin/main`

All 59 open GitHub issues were audited against `origin/main` (`c65f84b55a9ac81c1e917c5d4485884e5b499638`) git history and repository files:

#### Already-landed issues awaiting owner closure (36 issues)

- Review, correctness, and upstream parity fixes (18 issues):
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

#### Genuinely remaining implementation items (2 open GitHub issues plus 1 upstream intake remainder)

- `#2661`: macOS procfs test failure in `tests/unit/browser-shard-cleanup-procfs.test.js` (`keeps unreadable or malformed stat and status uncertain for a possibly relevant process`) and browser-shard cleanup portability.
- `#2794`: residual `waitUntil: "networkidle"` calls in `website/tests/marketing.spec.mjs` and `website/tests/docs.spec.mjs` that can time out before assertions even after partial readiness helpers landed in PR `#2841`.
- Upstream OmniRoute `#22372` remainder (after PR `#2939` landed `apimart`, `crazyrouter`, and `siliconflow-cn`): `amux` authenticated chat-probe intake plus recorded Cloudflare-blocked dispositions for `dreamprompting`, `netwrck`, and `rewind`.

### Active disjoint PR lanes and ownership

- Lane 1 (`fix/v5-procfs-test-and-home-readiness`): `#2661` and `#2794` (`tests/unit/browser-shard-cleanup-procfs.test.js` and website Playwright readiness checks).
- Lane 2 (`port/amux-provider-radar-22372`): OmniRoute `#22372` `amux` authenticated chat-probe intake and Cloudflare-blocked provider port report (`dreamprompting`, `netwrck`, `rewind`).
- Lane 3 (`docs/v5-checklist-and-changelog-sync`): V5 completion checklist and ownership handoff in `internal/docs/REPORT.md`, discoverability update in `internal/docs/README.md`, and `CHANGELOG.md` `# 5.0.0` reconciliation (`#2925` through `#2939`).

### Mandatory remaining acceptance and release gates before claiming V5 complete

1. Independent different-model-family review and exact-head reduced gate on every PR before merge (Google-authored PRs require a non-Google reviewer).
2. Post-implementation full local CI (`cd tests && pnpm run test:ci`), full E2E suite, Firefox and WebKit browser matrix, and Storybook final coverage (`pnpm run check:storybook-coverage`) under `#1067`, resolving the exact-head attribution and multi-engine limits recorded in [V5 production integration plan (#1300)](./v5-production-integration.md).
3. S21 legacy UI switch cleanup (`DURINDOOR_UI_V5` flag-off branches, incumbents, and Storybook boundary plugin) only after `#1067` accepts the final V5 release candidate.
4. Frozen-runner owner validation item (recorded above in this report) plus owner-only npm (`durindoor` CLI) and GitHub Release publication, which remain strictly held until owner authorization.
