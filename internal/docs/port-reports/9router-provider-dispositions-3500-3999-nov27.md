# 9router provider dispositions 3500–3999, November 27, 2026

Observed at `2026-11-27 17:03 UTC`. Source branch `orq/tp5znk/9router-disposition:3500:3999-a1`, head `ab387ffba56d618071a6a3c50384b554a1706571`.

## Bounded result

Read-only `gh api` enumeration returned 148 open PRs in range. All 148 live head SHAs matched pins in [the November 27 full-parity census](2026-11-27-full-parity-refresh.md); zero head mismatches. Changed-file screening selected 54 provider/connection candidates:

`3997, 3995, 3991, 3989, 3987, 3975, 3974, 3971, 3969, 3967, 3964, 3960, 3955, 3954, 3919, 3917, 3910, 3882, 3880, 3870, 3869, 3861, 3860, 3859, 3851, 3849, 3842, 3837, 3823, 3773, 3768, 3757, 3748, 3746, 3713, 3703, 3664, 3663, 3654, 3639, 3635, 3632, 3630, 3629, 3618, 3614, 3610, 3595, 3584, 3552, 3543, 3512, 3511, 3504`.

The bounded screen covers provider registration/execution, upstream authentication, connection configuration, provider probes, provider quota/routing and provider model catalogs. It does not claim global parity.

## Reused final outcomes

Unchanged source pins reuse prior dispositions in [the census](2026-11-27-full-parity-refresh.md) and its cited reports.

- **Ported:** #3997, #3975, #3919, #3917, #3910, #3880, #3860, #3746, #3663, #3630.
- **Already present:** #3989, #3974, #3987, #3967, #3960, #3955, #3954, #3861, #3869, #3859, #3851, #3823, #3618, #3552, #3511. For #3987, [the focused follow-up](1073-nov26-midday-port-1.md#L14) confirms the local OMP marker/telemetry behavior and cites `tests/unit/antigravity-omp-masking-port.test.js`.
- **Not applicable:** #3964 (Vertex video handler/provider absent); #3773 (gateway API-key access scoping is caller authorization, not upstream-provider connection behavior); #3595 (Claude-compatible ingress, model-context and statistics/dashboard bundle is gateway compatibility/UI scope); #3512 (the source's self-hosted TTS/STT registry identities are absent, and local `local-whisper` is a different adapter); #3757 (source uses `meta`, conflicting with the local Meta alias; [1149 revalidation](1149-revalidation.md) retains the distinct provider-sign-in decision and requires authenticated endpoint evidence).
- **Rechecked as already present:** #3748. `src/lib/db/repos/connectionGroupsRepo.js`, the `/api/connection-groups` routes, `src/lib/combos/comboManagement.js`, and `tests/unit/connection-groups-api.test.js` cover connection groups and membership. This supersedes the old feature-absent disposition.

## Verified gaps requiring bounded ports

These were historically excluded as additive features or “not applicable.” The live diffs touch existing provider/connection behavior, so those exclusions are reopened. No provider credentials or live endpoints were used. Each work order is a source-backed slice, not an implementation claim.

### #3614 — GLM ZCode OAuth/Coding Plan

Source [`#3614`](https://github.com/decolua/9router/pull/3614), head `18e4bcc3db1128e98a64cd5748c1cf730943c37a`. Local `open-sse/providers/registry/glm.js` is API-key-only; local `open-sse/executors/index.js` has no GLM OAuth executor path and `src/lib/zcode/oauth.js` / `/api/oauth/zai/` do not exist. Add OAuth as a separate auth mode on the existing GLM connection; preserve API-key behavior; wire refresh, request-local credentials, bounded CAPTCHA retry, Coding Plan usage and connection test UI.

Paths to change: `open-sse/providers/registry/glm.js`, `open-sse/executors/index.js`, `open-sse/services/tokenRefresh.js`, `open-sse/services/tokenRefresh/providers.js`, `open-sse/services/usage.js`, `open-sse/services/usage/misc.js`, `src/app/api/providers/[id]/test/testUtils.js`, provider connection UI under `src/app/(dashboard)/dashboard/providers/[id]/`.

Acceptance: `tests/unit/glm-zcode-oauth.test.js` — `registers GLM OAuth alongside API-key auth`; `expired credentials refresh once and persist rotated tokens`; `CAPTCHA retry is bounded and request-local`; `usage reports Coding Plan quota without exposing tokens`. `tests/unit/glm-zcode-oauth-routes.test.js` — `init rejects invalid state`; `poll completes only the matching state`.

Simulator plan without credentials: local fake OAuth/Coding Plan server, deterministic CAPTCHA fixture, stubbed browser and clock. Assert state binding, refresh rotation, header choice and retry cap. No Z.AI call; live interoperability remains unverified.

### #3849 — OpenCode Go coding-agent identity header

Source [`#3849`](https://github.com/decolua/9router/pull/3849), head `d70b1945211980c4d0b0a000df333347f20c71ee`. The local `open-sse/executors/opencode-go.js` emits session affinity but does not select the upstream coding-agent `User-Agent` from this diff. Implement bounded request-local identity selection: preserve recognized coding-agent identities and replace generic library identities with a sanitized synthetic one.

Paths: `open-sse/executors/opencode-go.js`, `open-sse/executors/default.js`, `open-sse/handlers/chatCore.js`, `tests/unit/opencode-go-session.test.js`.

Acceptance cases in the existing test file: `preserves a recognized coding-agent user agent`; `replaces a generic library user agent with the client-tool identity`; `bounds the forwarded user agent`; `keeps user-agent and session headers request-local under concurrent calls`.

Simulator: executor fetch mock; inspect headers for recognized, generic and overlong inputs. No provider call.

### #3632 — global and per-provider connect timeout

Source [`#3632`](https://github.com/decolua/9router/pull/3632), head `b437655ffee97546bb0ab5b5d429978221013f12`. Local `src/lib/providers/requestTimeout.js` and `providerSpecificData.timeoutMs` implement response/stall timeout, consumed in `open-sse/handlers/chatCore.js` and `streamingHandler.js`; they do not pass a connect/header deadline into `BaseExecutor.execute`. Add persisted global/per-provider connect timeout, thread it through standard and Qoder executors and credential-refresh retries, and keep it distinct from response/stall timeout.

Paths: `open-sse/executors/base.js`, `open-sse/executors/qoder.js`, `open-sse/handlers/chatCore.js`, `src/sse/handlers/chat.js`, `src/lib/db/repos/settingsRepo.js`, `src/app/(dashboard)/dashboard/profile/page.js`, `src/app/(dashboard)/dashboard/providers/[id]/page.js`.

Acceptance: `tests/unit/provider-connect-timeout.test.js` cases `global setting reaches standard executor`; `per-provider value overrides global setting`; `credential-refresh retry reuses the resolved timeout`; `Qoder honors the same timeout precedence`. Simulator: fake timers and abort-aware hanging fetch for standard and Qoder executors; no provider call.

### #3842 — explicit native Responses capability probe

Source [`#3842`](https://github.com/decolua/9router/pull/3842), head `2951b66518119f077465c03802fc7e2ca3b7f1b6`; the live diff changes both `src/lib/formatProbe.js` and `open-sse/providers/registry/opencode-go.js`. The prior [on-demand probe review](1072-on-demand-model-capability-probe.md) rejected an unsafe partial probe: gateway dispatch can refresh, retry or fall back. Local provider testing has no explicit connection-pinned native Responses probe or saved per-connection verdict. Design a user-initiated one-attempt/no-fallback probe with bounded bytes/time, explicit cost/side-effect notice and outcomes `supported`, `unsupported`, `inconclusive`. Do not classify generic 400/415/422 as unsupported or feed a result into routing until its contract is tested.

Paths: `src/lib/providerProbe.js`, `src/app/api/providers/[id]/test/route.js`, `src/app/api/providers/[id]/test/testUtils.js`, `open-sse/handlers/chatCore.js`, `open-sse/executors/base.js`, `src/shared/components/EditConnectionModal.js`, `open-sse/config/providerModels.js`, `open-sse/providers/registry/opencode-go.js`.

Acceptance: `tests/unit/native-responses-probe.test.js` cases `requires an authorized explicit connection pin`; `sends at most one request without credential refresh or fallback`; `classifies only a Responses-specific rejection as unsupported`; `network and auth failures are inconclusive`; `does not alter routing until a supported result is explicitly saved`. Simulator: local mock HTTP endpoint returns Chat-only, Responses-success, auth-failure, timeout and ambiguous-400 fixtures; assert exactly one request and no external traffic.

### #3971 — CodeBuddy check-in

Source [`#3971`](https://github.com/decolua/9router/pull/3971), head `753bc8fe432bcf21a151afc939812d83a41564c3`. Local CodeBuddy CN registry/executor exist, but the source's `src/app/api/usage/[connectionId]/checkin/route.js` and equivalent action do not. Port the connection-scoped check-in eligibility/result contract first; review the remaining provider model/usage changes separately before claiming those covered.

Paths: `open-sse/providers/registry/codebuddy-cn.js`, `open-sse/executors/codebuddy-cn.js`, `open-sse/services/usage.js`, `src/app/api/usage/[connectionId]/route.js`, `src/app/api/usage/`.

Acceptance: `tests/unit/codebuddy-checkin-3971.test.js` cases `rejects a connection owned by another caller`; `rejects non-CodeBuddy connections`; `does not check in when provider reports ineligible`; `records success once`; `returns a sanitized provider failure`. Simulator: in-memory connection plus mocked API; no real reward/check-in call and no duplicate mutation.

### #3969 — Antigravity family quota locks/routing

Source [`#3969`](https://github.com/decolua/9router/pull/3969), head `219c9e94123474cebae4a9f172a582baef92a321`. Local quota parsing is in `open-sse/services/usage/google.js`; request admission handles quota signals in `src/sse/handlers/chat/singleModel/providerHooks.js`. Those paths do not establish persistent family-scoped locks or sibling-family selection. Map the upstream behavior to the local quota snapshot/admission path; port only after a fixture demonstrates a depleted family can still be selected locally.

Paths: `open-sse/services/usage/google.js`, `src/shared/services/providerQuotaTracker.js`, `src/sse/handlers/chat/singleModel/providerHooks.js`, `src/sse/handlers/chat/singleModel/admission.js`, `open-sse/services/combo.js`.

Acceptance: `tests/unit/antigravity-family-quota-routing.test.js` cases `persists a family lock from provider quota evidence`; `routes to an unlocked compatible family`; `does not lock sibling families for account-wide quota`; `expires a lock at provider reset`. Simulator: injected quota fixture and two model-family fixtures through local admission/selection; no Google account or network call.

### #3654 — selective provider/connection transfer

Source [`#3654`](https://github.com/decolua/9router/pull/3654), head `a334e4dc67b90904900475b5af9555606c76d244`. The source adds selective provider/combo transfer routes and UI. Local whole-database selective-transfer coverage is not equivalent: `tests/unit/database-selective-transfer.test.js` does not exercise provider/combo selection, and `src/app/api/settings/transfer/` plus the provider/combo transfer modal are absent. Port selective export/preview/import at the existing database transfer boundary; preserve secret redaction and make preview non-mutating.

Paths: `src/lib/db/index.js`, `src/lib/db/repos/connectionsRepo.js`, `src/app/(dashboard)/dashboard/profile/page.js`, existing transfer code under `src/app/api/settings/` and `src/lib/db/`.

Acceptance: `tests/unit/provider-connection-selective-transfer.test.js` cases `exports only selected providers and combos`; `preview leaves database unchanged`; `import preserves unselected records`; `rejects duplicate connection identities`; `redacts secrets by default`. Simulator: in-memory database with synthetic key/OAuth records, testing redaction and rollback only.

### #3635 — Antigravity connection verification affordance

Source [`#3635`](https://github.com/decolua/9router/pull/3635), head `3f75dac1e4d67664955eeff4b189a37d374929c9`. The source adds an account-verification link/action to provider connection UI; the local project-ID verification flow has no matching account link. Port the external affordance and connection context; do not add credential or browser automation.

Paths: `src/app/(dashboard)/dashboard/providers/[id]/ConnectionRow.js`, `src/app/(dashboard)/dashboard/providers/[id]/page.js`, existing Antigravity OAuth/project-ID UI.

Acceptance: `tests/unit/antigravity-account-verification-link.test.js` cases `shows link only for Antigravity`; `uses documented destination`; `opening link does not mutate credentials`. Simulator: synthetic provider page fixture asserts visibility/target; no login.

### #3584 — configurable quota pause threshold

Source [`#3584`](https://github.com/decolua/9router/pull/3584), head `6e18f708f1a77f38dc88793a0aef417f4e5b600a`. Local `quotaPaused` in `src/app/api/providers/client/route.js` is derived from `below_routing_floor`; it is not the source's configurable per-connection threshold or request-selection enforcement. Port a bounded threshold against the canonical quota snapshot, separate from the existing routing-floor signal, and define unknown/resetting quota behavior.

Paths: `src/shared/services/providerQuotaTracker.js`, `src/app/api/providers/client/route.js`, `src/sse/handlers/chat/singleModel/admission.js`, `src/app/(dashboard)/dashboard/providers/[id]/ConnectionRow.js`, `src/lib/db/repos/connectionsRepo.js`.

Acceptance: `tests/unit/provider-quota-pause-threshold.test.js` cases `pauses at or below configured percentage`; `resumes above threshold`; `does not pause when quota is unknown`; `manual disable remains independent`; `persists and validates threshold`. Simulator: injected snapshots around threshold through admission with fake time; no quota call.

### #3991 — staggered provider quota polling

Source [`#3991`](https://github.com/decolua/9router/pull/3991), head `6c6b64a1b08b77b7ee554aa2686955a8e76da501`. Local `src/shared/services/quotaPingSchedule.js` schedules explicit quota pings but does not configure group offsets for routine provider quota refresh. Compare with `quotaAutoPing` and port only deterministic opt-in offsets, stable per-connection assignment and unchanged manual refresh.

Paths: `src/shared/services/quotaPingSchedule.js`, `src/shared/services/quotaAutoPing.js`, `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js`, `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js`.

Acceptance: `tests/unit/provider-quota-stagger-groups.test.js` cases `assigns a stable stagger slot per connection`; `spreads a group across the configured window`; `manual refresh bypasses the stagger`; `disabled staggering preserves current cadence`; `changing a group does not duplicate a scheduled request`. Simulator: fake clock and mocked fetcher assert timestamps and one call per connection.

## Split and unresolved source slices

- **#3995:** DeepSeek ID/alias is already present in `open-sse/providers/registry/deepseek.js` and `tests/unit/deepseek-v41-flash-upstream-id.test.js`. Adapter-pool scope is unresolved; the alias does not prove pool behavior. Compare source pool selection with local combo/quota capacity calls before disposition.
- **#3768:** `gemini-3.7-flash` exists in `open-sse/providers/registry/gemini.js`, `open-sse/providers/capabilities.js` and `open-sse/executors/gemini-web.js`; replacement/removal of `gemini-3.5-flash` is not proven equivalent. Verify current upstream availability and local callers before retirement. Combo weights are outside scope.
- **#3971:** remaining model/usage changes beyond check-in remain unreviewed.
- **#3629:** mixed performance changes; no provider-specific semantic verdict.
- **#3870:** Codex image/quota stream validation retains the follow-up in [1073-nov26-midday-port-1.md](1073-nov26-midday-port-1.md).
- **#3837:** Kiro native-credit calibration remains evidence-only in [the census](2026-11-27-full-parity-refresh.md).
- **#3543:** OAuth callback cleanup remains evidence-only in [the census](2026-11-27-full-parity-refresh.md).

## Prior records and verification

Reused reports: [full-parity census](2026-11-27-full-parity-refresh.md), [1072 provider verification](1072-nov22-verify-9d04.md), [1072 open ledger](1072-nov21-open-ledger-d.md), [1073 November dispositions](1073-nov25-pm.md), [1073 midday review](1073-nov26-midday.md), [OMP follow-up](1073-nov26-midday-port-1.md), [on-demand probe review](1072-on-demand-model-capability-probe.md), [1149 revalidation](1149-revalidation.md), and [provider next-gap scope](provider-next-gap-scope-nov27.md). Existing local claims #2672–2680, #2633, #2670, #2688, #2689 and #2696 were preserved; no duplicate implementation claim was created.

Focused tests run from `tests/`: `node node_modules/vitest/vitest.mjs run unit/connection-groups-api.test.js unit/antigravity-omp-masking-port.test.js unit/deepseek-v41-flash-upstream-id.test.js --maxWorkers=2` — 3 files, 14 tests passed. All paths cited as existing implementation/test evidence were checked present; paths labeled absent were checked absent. `git diff --check` passes. No live provider calls, credential access, browser/device simulator, production service, or product/test edits.
