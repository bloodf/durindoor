# 9router provider dispositions #3000–3499 (2026-11-27)

Observed: 2026-11-27 17:01 UTC. Source repository: `decolua/9router`. Local source branch/head: `orq/tp5znk/9router-disposition-3000-3499-a1` / `ab387ffba56d618071a6a3c50384b554a1706571`.

This is a bounded provider and connection review, not a global parity claim. I queried the read-only open-pull-request API for #3000–3499; it returned no open PR heads in range. For recorded source rows I compared current head pins and changed files where needed. The exact source heads below match the pins in the November 25 inventory or November 27 census. PR #3350's actual changed files and patch were used because its title and body do not describe the provider changes present at its head.

## Dispositions

### Verified gaps requiring port

#### #3350 — GapGPT provider integration

- Source: [9router #3350](https://github.com/decolua/9router/pull/3350), head `1f45c0e7b29bede1693ca0df613da957d67826bf` (unchanged from the recorded pin). The current PR file list adds `open-sse/providers/registry/gapgpt.js`, OAuth exchange/mapping in `src/lib/oauth/providers/gapgpt.js`, `open-sse/services/usage/gapgpt.js`, executor and usage registration, and GapGPT-specific proxy handling. The registry entry describes a Responses API/Codex-compatible transport and OAuth-only auth. This is a real provider integration despite the unrelated PR title/body.
- Local evidence: no GapGPT registry, OAuth, usage, or proxy implementation exists under `open-sse/providers/registry/`, `src/lib/oauth/providers/`, `open-sse/services/usage/`, or `src/lib/oauth/utils/`. The existing `codex` executor and OAuth dispatch in `src/lib/oauth/providers.js` are concrete reusable integration points, but do not serve GapGPT or its API endpoints.
- Work order: add the provider registry entry and index import through the registry generator; implement its PKCE exchange/token mapping and refresh handling; register its shared Codex/Responses executor; add its quota usage adapter and route; implement proxy-aware upstream calls and connection test handling. Keep credentials in the existing encrypted connection flow.
- Acceptance tests (literal test names to add): `GapGPT registry exposes OAuth-only Responses transport`; `GapGPT OAuth maps API key and refresh token`; `GapGPT executor sends forced-stream Responses requests to the configured endpoint`; `GapGPT usage parses session and weekly reset windows`; `GapGPT provider probe reports authentication and upstream failures`.
- Simulator plan: use mocked OAuth token and usage/inference HTTP responses in unit tests; no provider credentials or live requests are needed.

#### #3363 — Nous Research catalog, probe, and thinking enhancements

- Source: [9router #3363](https://github.com/decolua/9router/pull/3363), head `b08f006324ebc5e355a871fb46f8f5bd34f1acce` (same recorded pin). The source adds model-catalogue handling, API-key probing, and thinking-format capabilities alongside its provider registration and focused tests.
- Local evidence: the canonical provider already exists at [`open-sse/providers/registry/nous-research.js`](../../../open-sse/providers/registry/nous-research.js): `id: "nous-research"`, alias `"nous"`, API-key auth, the `https://inference-api.nousresearch.com/v1/chat/completions` endpoint, and Hermes 4 405B/70B seeds. [`open-sse/providers/registry/index.js`](../../../open-sse/providers/registry/index.js) imports it. The upstream `id: "nous"` maps to this existing canonical provider; a missing `nous.js` basename is not evidence of a missing provider. The source's additional catalogue normalization/discovery, authenticated API-key probe, and nested reasoning-field mapping remain enhancement candidates; this correction does not claim those behaviors are already present.
- Work order: retain canonical ID, alias, endpoint, legacy Hermes seeds, and existing connection ownership. Track source-specific catalogue/probe/thinking enhancements with `stormtrooperreviewlane9router-nous-provider` (enhancing `nous-research`) and `authregister-auth06promotion`. Stage data only in `open-sse/providers/staging/nous.json` and `9router-3363-nous-registration-manifest.json`; do not add JavaScript staging, expand inventory, or publicly advertise a duplicate provider.
- Acceptance coverage for any later enhancement should check chat-only model discovery, API-key probe success/failure, and nested reasoning-field mapping without duplicating provider identity or routing. No implementation or tests were changed in this disposition correction.

#### #3366 — Antigravity drops empty messages after thought filtering

- Source: [9router #3366](https://github.com/decolua/9router/pull/3366), head `829f2a88ea2069d2455ef0004bf29e70e793b3c8` (same recorded pin). The patch filters transformed content entries with `parts?.length > 0` after thought filtering.
- Local evidence: `open-sse/executors/antigravity.js` transforms request contents but does not remove entries that become empty. This can send an empty provider message when thought filtering removes every part. Existing coverage is in `tests/unit/antigravity-current-source-parity.test.js` and adjacent Antigravity executor tests; none asserts this empty-message case.
- Work order: drop transformed request messages with zero remaining parts at the post-filter boundary, preserving ordering and role for all non-empty messages.
- Acceptance tests (literal test names to add): `Antigravity drops messages whose parts become empty after thought filtering`; `Antigravity preserves messages with remaining text or function parts`; `Antigravity preserves the order and roles of surviving messages`.
- Simulator plan: exercise the executor transformation with synthetic request parts; no provider credentials or network calls are needed.

#### #3376 — Custom JSON/JS provider adapters

- Source: [9router #3376](https://github.com/decolua/9router/pull/3376), head `6dc2440060e7fff9282d3c87f846c1674d03fa8e` (same recorded pin). The source adds an adapter loader and transformer, executor registration, persisted adapters, CRUD/test routes, and a dashboard for defining provider request/response transforms.
- Local evidence: `open-sse/custom-adapters/`, `open-sse/executors/customAdapter.js`, `src/app/api/custom-adapters/`, and a custom-adapter persistence model are absent. Local custom model records and custom media provider nodes do not let an operator define a chat provider's JSON/JS request and response adapter.
- Work order: implement the adapter data model and CRUD/test lifecycle; add declarative JSON transformations and a constrained scripted adapter execution boundary; register an executor that routes adapter-backed connections; expose operator configuration and provider discovery. Preserve existing provider credential and proxy handling. Review the upstream script execution boundary before porting; do not execute arbitrary stored code in the main server process.
- Acceptance tests (literal test names to add): `custom adapter CRUD persists and isolates adapter records`; `declarative adapter transforms request and response bodies`; `scripted adapter transforms requests and responses within its execution boundary`; `custom adapter test route reports upstream status and transform failures`; `adapter-backed connection dispatch uses the selected adapter`.
- Simulator plan: use fixture adapters and a local mocked upstream in unit tests; do not execute a live provider or require credentials.

#### #3047 — TokenRouter Management Key quota tracking

- Source: [9router #3047](https://github.com/decolua/9router/pull/3047), head `c088ba7e1175b425f30e14227781aa80c750d719` (same recorded pin). Its changed files add a TokenRouter usage adapter and Management Key input/display flow, plus quota table integration and focused tests.
- Local evidence: `open-sse/providers/registry/tokenrouter.js` registers the inference provider, but there is no `open-sse/services/usage/tokenrouter.js` or TokenRouter Management Key quota path. The local provider quota table does not fetch TokenRouter account usage. This is provider-specific connection and quota behavior, not a generic UI-only preference.
- Work order: add optional Management Key storage on TokenRouter connections, fetch and normalize quota/credit data through the existing proxy-aware usage path, and display the resulting quota rows without confusing the Management Key with the inference API key.
- Acceptance tests (literal test names to add): `TokenRouter usage fetches account quota with an optional Management Key`; `TokenRouter usage maps credit and quota windows`; `TokenRouter quota table labels account usage and handles unavailable usage`; `TokenRouter connection edits preserve the inference key when changing the Management Key`.
- Simulator plan: mock the TokenRouter account usage API and exercise key persistence with test-only values; no real management credential is needed.

### Already present

- #3311 — Xiaomi Token Plan regional connection probe. Source head `b25e2f45b6361ddb9e10a830a3a93f0f40d71d7f`. `resolveXiaomiTokenplanBaseUrl(connection)` is used by `src/app/api/providers/[id]/test/testUtils.js`; `tests/unit/port-3311-xiaomi-tokenplan-test-connection.test.js` covers the behavior. Reused the exact local implementation and test evidence; no additional port is needed.

## Prior dispositions reused

The November 27 census and November 25 ledger were used to locate bounded sources and exact pins. Final unchanged records reused here include:

- #3042 — not applicable: combo test/diagnostic subsystem; see `1072-nov22-verify-9d02.md`.
- #3126 — not applicable: deployment mode; see `1072-nov22-deferred-10.md` and `1072-close-ledger-d.md`.
- #3192 — ported: provider model search and batch model test; see `1072-nov22-port-3192.md`.
- #3257 — not applicable: CodeBuddy device fingerprint/telemetry feature; see `1072-nov22-verify-9d03.md`.
- #3272 — not applicable: CLI tool integration; see `1072-nov22-verify-9d03.md`.
- #3380 — not applicable: dashboard SSO mode, not provider sign-in; see `1072-nov22-verify-9d03.md`.

Historical #3363 and #3376 “not applicable” outcomes in `open-prs-nov25-14.md` and `1072-nov22-verify-9d03.md` were reopened under the parity refresh instruction: these are provider-scope additions, so absence of a same-named local subsystem does not make them out of scope. #3047's earlier not-applicable census label was likewise reopened because the actual diff adds a provider-specific connection credential and quota path.

## Covered source list and remaining work

Covered source PRs: #3042, #3047, #3126, #3192, #3257, #3272, #3311, #3350, #3363, #3366, #3376, #3380.

Verified port work remains for #3047, #3350, #3366, and #3376. #3363 is a bounded enhancement candidate against an existing canonical provider, not a missing-provider port; neither it nor the other work orders are completed ports. No provider credentials were available or used; all listed acceptance plans use deterministic mocks. This batch does not claim complete global parity.
