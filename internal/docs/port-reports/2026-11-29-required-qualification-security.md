# Required qualification: security, observability and key-boundary frozen rows

This report reconciles six named still-open frozen qualification rows against the current integrated code: 9router #5425, #5240, #5200, #5093, #4818 and #4776. It reuses the stored census pins, the cited E12/E13/E14 sections and the prior per-ID qualification reports. It does not port or redo credited work, does not open implementation requests, and does not claim whole-head parity for any composite head. The review lane keeps the merge lock, the November 27 freeze holds, and no product, test, script, manifest, service, setting, issue or pull request was changed.

## Scope and method

| Item | Value |
| --- | --- |
| Assigned IDs | #5425, #5240, #5200, #5093, #4818, #4776 |
| Local product baseline | `26f1b6b750d95770b4bad80f07431fa8d9fdc583` |
| Worktree HEAD | `aea0e1c2e1a54f39314f7b88c20a011e6bf46f65` |
| Delta from baseline to HEAD | 1 file, documentation only: `internal/docs/port-reports/2026-11-29-shutdown-5131-proof.md` |
| Product baseline ancestry | `26f1b6b7` and `907abff52f635f50582d2240a25716a219bea8c7` are both ancestors of HEAD; no product source changed since either |
| Freeze owner record | `2026-11-27T23:49:25.752045+00:00` in [v5-upstream-freeze.json](v5-upstream-freeze.json) |
| Census source | [2026-11-28-live-upstream-census.json](2026-11-28-live-upstream-census.json), generated `2026-11-28T10:58:30.393823+00:00` |

Source content was compared at the pinned base and head only. Each pinned comparison was fetched from the immutable base-to-head URL recorded in the census and in the E12/E13/E14 sections, and the fetched byte counts and file counts matched the stored records exactly. Where a SHA256 was already stored in a prior report, the recomputed digest matched it exactly:

| PR | Frozen head | Frozen base | Paths | Bytes | SHA256 | Digest source |
| --- | --- | --- | ---: | ---: | --- | --- |
| #5425 | `b00efd95562dd38fb74f8c108e80b60ea9b568e8` | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d` | 14 | 122,478 | `8a6282638f97f1f08b0399931464800dd71b9beb230f591adbc610cb8c4976f2` | recomputed here; E12 stores base, head and 14 paths |
| #5240 | `3753db1d68f15224de21f5e47daf9c2b67e42cd9` | `3a978a631ad65529c06e48ce495092d5bba29f46` | 82 | 715,753 | `bd0b5ccf1f6e7cb559bd277d0a87b1ca26abe3f878cf76a292367016b5c00590` | stored in E13 line 92; matched |
| #5200 | `e3df0912a7ba4e8803a7607824504a20d20c3de1` | `f39d8f07481ae8518e93175f0ecaaafa61573c6c` | 16 | 59,988 | `2483f948651836501401b3e7724f28a06ed611e50c2c8a6140042be8f2fd01a5` | stored in E13 line 176; matched |
| #5093 | `df2cf85a48d21c198ff07a10d11cf0df8846c7ae` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | 15 | 95,897 | `dc3164e1aee06d5674d13f1621d737a5147f5eafbbca50db46c44b1f913c4fa4` | stored in E13 line 308; matched |
| #4818 | `bdfdb914b96c75b530eb0310c238da8f1ec0fa55` | `ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8` | 3 | 4,480 | `ab4337dd805e8c270fcc75ef3f49ee143ef76427447476594740c0a0bf5894f3` | stored in [9router-freeze-unresolved-evidence-21.md](9router-freeze-unresolved-evidence-21.md) line 11; matched |
| #4776 | `bcbb24ca9d2d9e76807d3ac340509bb062dc2972` | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d` | 15 | 28,567 | `137d1f04b8e19ba1bc0467a54e55d6d4b090843cdef030c630a50dddbafcec89` | recomputed here; E14 stores base, head, 15 files and 28,567 bytes |

Every census row for these six IDs carries `freeze_relation=same_frozen_head` and a `frozen_head` equal to the pinned head. No row is a later addition and no row moved past the freeze.

## Disposition summary

All six rows remain REQUIRED. None of the six resolves to ported, already present or not applicable at this baseline, and none is closed by the owner account waiver, which only applies where a live account check is the sole remaining acceptance.

| PR | Class at freeze | Disposition now | Blocking fact |
| --- | --- | --- | --- |
| #5425 | REQUIRED qualification | REQUIRED, unresolved | Retention and isolation policy for on-disk provider payloads does not exist |
| #5240 | REQUIRED qualification | REQUIRED, unresolved | Durable delivery outbox and event vocabulary are unmapped |
| #5200 | REQUIRED qualification | REQUIRED, unresolved | Rolling 5-hour USD budget window and public limits contract absent |
| #5093 | REQUIRED qualification | REQUIRED, unresolved | Raw frame capture and settings-authoritative control absent |
| #4818 | REQUIRED qualification | REQUIRED, unresolved | Raw-payload opt-in needs an owner decision against metadata-only storage |
| #4776 | REQUIRED qualification | REQUIRED, unresolved | Unified logging switch and MITM DNS opt-out conflict with local policy |

Each row below records the frozen pins, the prior credit, the current local production wiring with literal fixture coverage, the disposition and the smallest remaining verifiable unit with its owner.

## #5425: raw filesystem block compression and full response caches

Frozen pins: head `b00efd95562dd38fb74f8c108e80b60ea9b568e8`, base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, 14 paths. Source: [PR #5425](https://github.com/decolua/9router/pull/5425).

Prior credit: none. The census records `Unresolved` at [9router-freeze-pr-dispositions-0176-0200.md](9router-freeze-pr-dispositions-0176-0200.md) line 20 and `1073-nov25-pm.md` line 778. [qual-5425.md](qual-5425.md) reached verdict `unresolved` at local main `4697907c` and is retained, not discarded. That report's three blockers stand: disk persistence of provider payloads is a product decision, the change alters RTK core semantics, and the upstream PR ships no response-cache test.

Pinned source contract, verified at the pinned head:

- New `open-sse/rtk/fsCache.js`: a block cache keyed by a SHA-256 of compressed tool_result and context blocks, plus a full response cache for JSON and SSE payloads keyed by a canonical request hash, with a 24 hour TTL, a 500 MB ceiling and fail-open on filesystem error.
- `open-sse/rtk/index.js`: `compressMessages(body, enabled)` becomes `compressMessages(body, enabled, cacheOpts = null)`, adds a `blockCacheOnly` path so a block cache can run with compression disabled, and threads cache options into every branch, including the Kiro and Gemini shapes.
- New `src/app/api/token-cache/route.js` with GET, POST and DELETE cache surfaces, plus a `/api/token-cache` entry in the protected path list of `src/dashboardGuard.js`.
- `src/lib/db/repos/settingsRepo.js`: `blockCacheEnabled`, `responseCacheEnabled`, `fsCacheTtlHours` defaulting to 24, and `fsCacheMaxSizeMb` defaulting to 500.
- New `tests/unit/fs-token-cache.test.js` covering the block cache only.

Current local wiring at `26f1b6b7`:

- `open-sse/rtk/` holds no `fsCache.js`. The directory holds `index.js`, `headroom.js`, `headroomCircuit.js` and the filter and prompt modules, and no filesystem cache module.
- `src/app/api/token-cache` does not exist, and `src/dashboardGuard.js` carries no `/api/token-cache` entry.
- No `blockCacheEnabled`, `responseCacheEnabled`, `fsCacheTtlHours` or `fsCacheMaxSizeMb` key exists in `src/`, `open-sse/` or `tests/`.
- [open-sse/rtk/index.js:55](../../../open-sse/rtk/index.js) is still `export function compressMessages(body, enabled)`, returning `null` when disabled. There is no cache-options parameter, so no raw-cache isolation exists to prove or disprove.
- The Token Saver dashboard at `src/app/(dashboard)/dashboard/token-saver/` has no raw-cache panel; its components are `CavemanOutputPreview` and `TokenSaverOverview`.
- No `fs-token-cache.test.js` fixture exists.

Literal fixture coverage: none for this head. The fork has compression fixtures such as `tests/unit/compression-chatcore-f1b.test.js` and `tests/unit/compression-header.test.js`, but they assert the pre-cache compression contract and cannot stand in for cache isolation.

Disposition: REQUIRED, unresolved. Nothing of this head is present at this baseline. The absence is not the blocker; the blocker is that the head cannot be ported or refused on merit until the policy fact exists.

Smallest remaining verifiable unit: an owner decision, recorded in the report lane, on (a) whether a raw filesystem cache of provider payloads is permitted at all, (b) the retention window, exclusion list and key and account namespace if it is, (c) whether the full response cache is opt-in, and (d) sign-off on the `compressMessages` signature change that threads cache options through every branch. Only after that decision does an `fs-token-cache` fixture set exist to write: fail-open unchanged bodies, JSON and SSE replay, accounting, and Cursor single compression. Owner: Compression/security owner, coordinated with #2627. No implementation start is implied by this row.

## #5240: operational webhook alerts

Frozen pins: head `3753db1d68f15224de21f5e47daf9c2b67e42cd9`, base `3a978a631ad65529c06e48ce495092d5bba29f46`, 82 paths. Source: [PR #5240](https://github.com/decolua/9router/pull/5240).

Prior credit: the signed operator webhook is credited. The census records `Unresolved` at [9router-freeze-pr-dispositions-0226-0250.md](9router-freeze-pr-dispositions-0226-0250.md) line 29 and `1073-nov25-pm.md` line 840; E13 line 84 retains that wording and supersedes the earlier inventory-only exclusion. [qual-5240.md](qual-5240.md) is the current per-ID qualification and is retained.

Credited facet, verified still present at `26f1b6b7`:

- [src/lib/webhooks/index.js](../../../src/lib/webhooks/index.js) is the fork-native implementation. Line 35 defines `SIGNATURE_HEADER` as `X-DurinDoor-Signature`, line 49 signs with HMAC-SHA256 over `${timestamp}.${body}`, and line 66 compares digests with `crypto.timingSafeEqual`.
- The module header at lines 1 to 16 records the fork's deliberate storage boundary: destinations live in the settings JSON row, so there is no DB migration, and delivery is off by default.
- Delivery reuses `open-sse/utils/outboundUrlGuard.js` in public-only mode, which validates every DNS answer used by the socket and never follows redirects. Payload data is redacted with the observability redactor, and repeated identical events are throttled.
- Literal fixtures: `tests/unit/operator-webhooks.test.js` and `tests/unit/operator-webhooks-routes.test.js`.

Residual, verified absent at `26f1b6b7`:

- No durable outbox. `claimNextWebhookDelivery`, `webhookDeliveriesRepo`, `WEBHOOK_EVENT_CATALOG` and `enqueueWebhookEvent` have no match anywhere in `src/` or `open-sse/`. `src/lib/db/repos/` and `src/lib/db/migrations/` contain no webhook file at all. Delivery is in-process only, with no outbox row, no lease or claim and no retry or recovery after a restart, so a delivery in flight when the process stops is lost and never retried. One point is stated precisely here because it refines, and does not discard, the earlier characterization in [qual-5240.md](qual-5240.md): the delivery history itself does survive a restart. `src/lib/webhooks/index.js` line 132 initialises a new destination with an empty `history` array, and `mutateWebhook` at line 148 persists the delivery result, history included, into the settings row through `updateSettings` at line 150. The gap is the durable queue and its lease, retry and recovery semantics, not history persistence.
- No upstream event vocabulary. The pinned catalog is `request.failed`, `account.unavailable` and `token.refresh_failed`, with `request.failed` subscribed by default and fired once per admitted proxy request after the final outcome. The local catalog at `src/lib/webhooks/index.js` lines 28 to 33 is `account.cooldown`, `account.reauth_required`, `quota.exhausted`, `provider.unavailable` and `test.ping`. There is no local `request.failed` and no local `token.refresh_failed`, so the upstream default subscription and its fallback-exhaustion semantics have no counterpart.
- No destination adapters, DNS-pinning transport, envelope validation, correlation context or transient sink. The pinned `src/lib/webhooks/` module set (`adapters.js`, `api.js`, `dispatcher.js`, `events.js`, `handlerRoot.js`, `transport.js`, `validation.js`) and `src/shared/constants/webhooks.js` are all absent.
- No webhook management API or dashboard UI at the pinned paths. The local management routes live under `src/app/api/settings/webhooks/`, a different path set, and are not part of the pinned head.

Incomplete hunk ledger, preserved. This is a composite head of 82 paths and it is not fully behaviour-mapped. The ledger below is the partition verified at this baseline, by same-path local counterpart:

| Partition | Pinned paths | Local state | Mapped |
| --- | ---: | --- | --- |
| Signed delivery core (fork-native `src/lib/webhooks/index.js`) | 1 local file not in the pinned set | Present, credited | Yes |
| Durable storage: `003-webhook-destinations.js`, `004-webhook-deliveries.js`, `webhooksRepo.js`, `webhookDeliveriesRepo.js`, `dispatcher.js`, `api/webhooks/deliveries/route.js` | 6 | Absent | Yes |
| Event catalog, adapters, transport, validation, correlation, transient sink: `src/lib/webhooks/{adapters,api,events,handlerRoot,transport,validation}.js`, `src/shared/constants/webhooks.js`, `src/sse/services/webhookTransient.js` | 8 | Absent | Yes |
| Management API and dashboard UI: `api/webhooks/route.js`, `api/webhooks/[id]/route.js`, `api/webhooks/[id]/test/route.js`, `dashboard/webhooks/{WebhookForm.js,WebhooksClient.js,page.js}` | 6 | Absent at pinned paths | Yes |
| Pinned webhook tests: 15 `tests/unit/webhook-*.test.js`, 3 `tests/fixtures/webhooks/*.mjs`, `tests/webhook-ui.mjs` | 19 | Absent | Yes |
| Remaining absent: `src/sse/handlers/videoGeneration.js`, `docs/WEBHOOKS.md`, `open-sse/AGENTS.md` | 3 | Absent | Yes |
| Shared surfaces touched by the head, all 40 with a same-path local counterpart: 4 `open-sse/handlers/chatCore*` files, 8 present `src/sse/handlers/*` files, 2 `tokenRefresh.js` files, `open-sse/utils/{stream,streamHandler}.js`, `open-sse/transformer/streamToJsonConverter.js`, 4 DB adapters, `src/lib/db/{backup,index,schema}.js`, `src/lib/db/migrations/index.js`, `src/lib/localDb.js`, `src/app/api/settings/route.js`, `src/app/api/shutdown/route.js`, `src/app/api/version/shutdown/route.js`, `src/app/(dashboard)/dashboard/profile/page.js`, `src/instrumentation.js`, `src/shared/components/{Header,Sidebar}.js`, `src/shared/services/{initializeApp,quotaAutoPing}.js`, `src/sse/services/{auth,backgroundTokenRefresh}.js`, `tests/unit/dashboard-guard.test.js`, `README.md`, `.gitignore` | 40 | Present at path | No: per-hunk behaviour not reconciled |

40 of the 82 pinned paths have a same-path local counterpart and 42 are absent. The 40 present paths are shared surfaces where the pinned head adds producers and correlation wiring; presence at path is not proof of the producer contract, and that partition remains unmapped.

Next unmapped partition: the event vocabulary and producer coverage first, matching the E13 ordering, because it is the cheapest slice that bounds the rest. Concretely, map the pinned `request.failed` producer onto the admitted-request lifecycle in `src/sse/handlers/chat.js` and the fallback-exhaustion path, decide whether the local catalog absorbs or replaces it, then reconcile the per-request correlation context across the 13 handler files the pinned head touches, which are the 4 `open-sse/handlers/chatCore*` files and the 9 `src/sse/handlers/*` files, of which `src/sse/handlers/videoGeneration.js` has no local counterpart. Only after that, the durable enqueue, lease, retry and backup semantics in a separate storage slice. Owner: Webhook/security/storage owner, Full Review #2331; UI #1300. The 82-path closure is not claimed and the local policy of public-only destinations, secret redaction and DNS-rebinding protection stays in force.

## #5200: per-API-key budgets, expiry and usage reports

Frozen pins: head `e3df0912a7ba4e8803a7607824504a20d20c3de1`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, 16 paths. Source: [PR #5200](https://github.com/decolua/9router/pull/5200).

Prior credit: expiry and the windowed ledger are credited, and the census records `port candidate` at [9router-freeze-pr-dispositions-0251-0275.md](9router-freeze-pr-dispositions-0251-0275.md) line 14 and `1073-nov25-pm.md` line 850. E13 line 168 retains that wording. [qual-5200.md](qual-5200.md) is the current per-ID qualification and is retained. Its findings are confirmed below at the newer baseline.

Credited facets, verified still present at `26f1b6b7`:

- Hard expiry is enforced per request: [src/shared/utils/apiKeyExpiry.js:38](../../../src/shared/utils/apiKeyExpiry.js) exports `isApiKeyExpired`, and the routes `src/app/api/keys/route.js`, `src/app/api/keys/[id]/route.js` and `src/sse/handlers/chat.js` consume it.
- The windowed ledger exists. [src/lib/apiKeyLimits.js:44](../../../src/lib/apiKeyLimits.js) declares day, week and month rows for token, input-token, output-token and budget metrics. `periodBounds` at line 153 starts the week on Monday and the month on the first calendar day, matching the pinned upstream semantics.
- Enforcement is wired to production callers, not a helper: `src/sse/handlers/chat.js` line 172 calls `enforceApiKeyLimits`, and `src/sse/services/apiKeyPolicy.js` lines 198 and 199 call it on the authenticated key record.
- Currency is USD. `src/lib/db/repos/pricingRepo.js` line 121 declares `unit: "USD_per_million_tokens"` and line 155 declares `currency: "USD"`; `src/lib/db/repos/usageRepo.js` line 762 states that explicit cost is USD.
- The budget surface is a dashboard component, `src/app/(dashboard)/dashboard/endpoint/components/ApiKeyLimits.js`, which exposes `dailyBudget`, `weeklyBudget` and `monthlyBudget` as USD inputs, renders a usage meter per window, and states the Monday reset and the first-of-month reset in the field hints. This is the local counterpart of the pinned `KeyBudgetFields.js`, `KeyBudgetMeters.js`, `KeyLimitsSummary.js` and `KeyUsageModal.js` set, under a different name. It carries no 5-hour window.
- Literal fixtures: `tests/unit/api-key-limits.test.js`, `tests/unit/api-key-expiry.test.js`, `tests/unit/api-key-auth-expiry.test.js` and `tests/unit/api-key-policy-fields-usage.test.js`.

Comparison of the three named residuals:

- Period: the calendar week and calendar month match. The pinned upstream adds a rolling 5-hour USD budget window, `FIVE_HOURS_MS` and the `quota5hUsd` field in the new `src/shared/utils/keyQuota.js`. The local fork has no counterpart: there is no `src/shared/utils/keyQuota.js`, and `src/lib/apiKeyLimits.js` contains no `5h`, `FIVE_HOURS` or `quota5h` occurrence. The shortest local monetary window is the daily budget at line 47.
- Currency: equivalent. Both sides budget in USD.
- Report shape: different. The pinned upstream returns a machine-readable public status object from `GET /v1/limits` and `GET /api/keys/[id]/usage`, with `object`, `expires_at`, `expired`, `blocked` and a `limits` array carrying `period`, `limit_usd`, `used_usd`, `remaining_usd`, `utilization`, `resets_at` and `blocked`. The local fork has no `/api/v1/limits` route at all, and `src/app/api/keys/[id]/` holds only `route.js`, `reveal/` and `rotate/`, so the pinned per-key usage route is absent there as well. The local report is the dashboard-facing `GET /api/keys/usage`, whose [route handler](../../../src/app/api/keys/usage/route.js) returns `{usage: {<keyId>: status}}` and whose [status builder](../../../src/lib/apiKeyLimits.js) line 290 returns `rpm`, `tpm`, a `limits` array of `{field, label, money, always, used, limit, resetAt}`, and `today`, `week`, `month`.

Additional residual, verified: the pinned upstream rejects an over-budget key with an Anthropic-shaped body carrying `x-should-retry: false` so Claude Code stops retrying, and ships an optional Claude status-line client at `scripts/claude-statusline.mjs`. The local fork emits no `x-should-retry` header anywhere in `src/` or `open-sse/` and has no `scripts/claude-statusline.mjs`. The pinned `src/sse/services/keyAccess.js` is absent; the local counterpart is `src/sse/services/apiKeyPolicy.js`, which carries the stricter existing key-identity, reservation and restricted-key policy.

Disposition: REQUIRED, unresolved. Three of the named residual facets are confirmed still open at this baseline, and the refusal contract is a fourth.

Smallest remaining verifiable unit: a rolling 5-hour USD budget window per API key, enforced beside the existing day, week and month windows and reported with its own reset time, expressed over the same usage ledger rather than as another calendar key. The concrete decision to settle first is whether a rolling spend aggregate over `usageHistory` is acceptable beside the existing calendar buckets, because the local aggregation at `src/lib/apiKeyLimits.js` lines 168 to 176 buckets by calendar day, week and month and a rolling window needs a different aggregate, not a new calendar key. The public `/v1/limits` contract and the `x-should-retry` refusal shape are separate slices and must not be silently bundled into the window work. Owner: API-key budgets and accounting owner, Full Review #2331; UI #1300. The existing reservation, unknown-cost and no-raw-key-persistence policies stay in force.

## #5093: runtime-controllable raw frame logging with retention and credential masking

Frozen pins: head `df2cf85a48d21c198ff07a10d11cf0df8846c7ae`, base `87a74e1bda3677193c6f71a7e2100c90311f0689`, 15 paths. Source: [PR #5093](https://github.com/decolua/9router/pull/5093).

Prior credit: none. The census records `unresolved` at [9router-freeze-pr-dispositions-0276-0300.md](9router-freeze-pr-dispositions-0276-0300.md) line 11 and `1073-nov25-pm.md` line 872. [9router-freeze-unresolved-evidence-16.md](9router-freeze-unresolved-evidence-16.md) holds the frozen comparison and is retained.

Pinned source contract, verified at the pinned head:

- New `src/lib/observability/config.js`: a single resolver where the stored setting is authoritative and the environment supplies only an initial default for a key that was never written. The pinned file states explicitly that the previous env short-circuit, which made `ENABLE_REQUEST_LOGS=false` override an operator choice, is removed.
- New `src/lib/observability/frameLogs.js`: raw upstream SSE frame capture under `$DATA_DIR/logs/frames`, with three simultaneous guards, an age window, a rolling size budget charged on write and a free-disk floor, plus destructive-code fencing through a marker file, symlink skipping and a re-check that the joined child path stays inside the target directory.
- `open-sse/utils/requestLogger.js`: the module-level import-time `LOGGING_ENABLED` constant is replaced by a per-call resolution of the master switch combined with the frame switch, cached for 5 seconds.
- `src/lib/db/repos/requestDetailsRepo.js` moves to the shared resolver, and `src/lib/db/repos/settingsRepo.js`, `src/app/api/settings/route.js` and the profile page carry the runtime toggle.
- Three new test files: `observability-config-cache.test.js`, `observability-frame-logging.test.js` and `request-logger-masking.test.js`.

Current local wiring at `26f1b6b7`:

- `src/lib/observability/` exists but holds only `redact.js`, which is a header and value redaction module. There is no `config.js` and no `frameLogs.js`. The `redact.js` module is not the pinned frame-capture or frame-retention module and does not stand in for it.- [open-sse/utils/requestLogger.js:6](../../../open-sse/utils/requestLogger.js) is still the import-time constant `const LOGGING_ENABLED = ... process.env?.ENABLE_REQUEST_LOGS === 'true'`, evaluated once at import. That is precisely the property the pinned head describes as the defect. The logger writes metadata only: `createRequestLogger` returns a no-op logger when the constant is false, and the client request body is stored through `payloadMetadata(body)` rather than verbatim.
- [src/lib/db/repos/requestDetailsRepo.js:23](../../../src/lib/db/repos/requestDetailsRepo.js) exports `resolveObservabilityEnabled(settings, env)`, where an explicit `OBSERVABILITY_ENABLED` environment value overrides the stored setting. That is the opposite precedence from the pinned settings-authoritative rule.
- No frame-logging setting or environment key exists: `observabilityFrameLogging`, `observabilityRetentionHours`, `observabilityMaxLogSizeMb` and `OBSERVABILITY_FRAME` have no match in `src/`, `open-sse/`, `tests/` or `.env.example`.
- The observability toggle lives in `src/app/(dashboard)/dashboard/profile/SystemSettingsSection.jsx`, which PATCHes `enableObservability` and reads no request-log environment state. It carries no frame switch, so the pinned runtime frame toggle has no counterpart in the settings route, the settings repository or the dashboard.
- Retention is database-only: `src/lib/dataRetention/runner.js` prunes database records and does not prune frame directories.

Literal fixture coverage, and it asserts the opposite of the pinned contract:

- `tests/unit/observability-enabled.test.js` line 20 asserts, by name, that `ENABLE_REQUEST_LOGS` stays scoped to file logging: `resolveObservabilityEnabled(OFF, { ENABLE_REQUEST_LOGS: "true" })` is false, and `resolveObservabilityEnabled(ON, { ENABLE_REQUEST_LOGS: "false" })` is true.
- `tests/unit/settings-observability-route.test.js` line 67 asserts that the settings GET does not expose `enableRequestLogs` and does not leak arbitrary environment state.
- `tests/unit/request-logger-redaction.test.js` asserts that payload canaries are excluded from logged output.

Disposition: REQUIRED, unresolved. The raw-frame subsystem is absent, and the control-precedence change is a direct contradiction of a local policy that is deliberate and tested rather than accidental. The metadata-only boundary stays in force until an owner chooses otherwise.

Smallest remaining verifiable unit: an owner decision on whether an opt-in raw-body or raw-frame artifact is compatible with the fork diagnostic boundary at all. If it is accepted, the first bounded proof is the control precedence and credential redaction on disposable fixtures, with the write budgets, marker-file pruning and symlink-safe retention qualified separately. The pinned source's own reasoning is the strongest argument to preserve: frame logs share a volume with `data.sqlite`, which holds combos, connections and API keys, so a troubleshooting feature must not be able to take out the gateway's own configuration. Never weaken current metadata-only logging, and never use real payloads or secrets as test data. Owner: Observability/redaction/security owner, Full Review #2331; settings UI #1300.

## #4818: opt-in full payload view in request details

Frozen pins: head `bdfdb914b96c75b530eb0310c238da8f1ec0fa55`, base `ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8`, 3 paths. Source: [PR #4818](https://github.com/decolua/9router/pull/4818).

Prior credit: none. The census records `unresolved` at [9router-freeze-pr-dispositions-0351-0375.md](9router-freeze-pr-dispositions-0351-0375.md) line 21 and `1073-nov25-pm.md` line 957. [9router-freeze-unresolved-evidence-21.md](9router-freeze-unresolved-evidence-21.md) line 8 holds the frozen comparison, and [nov28-9router-existing-evidence-05.md](nov28-9router-existing-evidence-05.md) line 163 carries it forward. Both are retained.

Pinned source contract, verified at the pinned head: three paths only. `CHANGELOG.md` gains the feature line, `src/app/api/usage/request-details/route.js` gains an `ENABLE_PROMPT_LOGGING === "true"` branch that returns the stored payloads verbatim instead of replacing them with a redaction marker, and `tests/unit/request-details-redaction.test.js` gains two cases for that branch, including null and empty details. The pinned head adds neither storage sanitization nor a viewer.

Current local wiring at `26f1b6b7`:

- [src/app/api/usage/request-details/route.js:23](../../../src/app/api/usage/request-details/route.js) defines `redactPayloads(result)`, which replaces all four payload fields, `request`, `providerRequest`, `providerResponse` and `response`, with a stable metadata sentinel `{redacted: true, version: 1, present, type}`. The `GET` handler calls it unconditionally at line 79. There is no branch on any environment variable.
- `ENABLE_PROMPT_LOGGING` has no match anywhere in `src/`, `open-sse/`, `tests/` or `docs/`. The opt-in is absent, not merely disabled.
- The stronger finding, verified at this baseline: the local fork does not persist the raw payloads in the first place. In `src/lib/db/repos/requestDetailsRepo.js`, `payloadMetadata(value)` at line 69 builds the content-free sentinel, and the four payload fields are written through it at lines 121 to 124, with a single insert at line 128. No other writer of the `requestDetails` row exists. A read-side opt-in alone would therefore return only the metadata sentinel, not a raw payload. The pinned source's own justification, that `sanitizeHeaders()` strips credentials before the SQLite write so unredacting cannot expose provider credentials, does not transfer to the fork, because the fork never writes the body at all. The local equivalent of the pinned opt-in is a storage change, not a read-route change, and that raises the bar rather than lowering it.

Literal fixture coverage, and it asserts the opposite of the pinned contract:

- `tests/unit/usage-request-details-redaction.test.js` line 41 asserts that each of the four payload fields equals exactly `{redacted: true, version: 1, present: true, type: "object"}` and that the serialized detail does not match `/secret prompt|secret upstream body|secret upstream response|secret reply/`; line 70 asserts that a stored `RAW-CANARY` key is not exposed.
- `tests/unit/request-details-metadata-ui.test.js` line 70 asserts that the drawer shows "Payloads intentionally redacted", names all four redacted stages with their byte counts, and exposes no raw payload copy or view path.

Disposition: REQUIRED, unresolved. The opt-in is absent and the local metadata-only storage and display boundary is deliberate, tested behaviour rather than accidental absence. This is not a security exclusion and it is not an account-waiver case: the missing fact is an owner decision.

Smallest remaining verifiable unit: an explicit owner decision to accept or reject the opt-in against the metadata-only storage contract. If it is accepted, the acceptance needs storage and header sanitization work plus real-route and display proof, not a viewer, because the fork would have to persist raw payloads to make the opt-in meaningful, which widens the security surface beyond the pinned head's own risk argument. If it is rejected, the row closes with the decision recorded, without any code change. Owner: existing observability/security owner, root planning. Do not restore raw secrets and do not infer a blanket exclusion from the local policy.

## #4776: unified request-logging switch, forced tool strict, MITM DNS opt-out

Frozen pins: head `bcbb24ca9d2d9e76807d3ac340509bb062dc2972`, base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, 15 paths. Source: [PR #4776](https://github.com/decolua/9router/pull/4776).

Prior credit: none. The census records `unresolved` at [9router-freeze-pr-dispositions-0351-0375.md](9router-freeze-pr-dispositions-0351-0375.md) line 29 and `1073-nov25-pm.md` line 965. The earlier inventory exclusion at `open-prs-nov25-06.md` line 13, "not applicable" on the agent-spawn title, is superseded by [9router-freeze-unresolved-evidence-22.md](9router-freeze-unresolved-evidence-22.md) line 7, which records the full 15-path scope, and by E14 line 175. Both are retained; the earlier title-based exclusion is not used here.

Pinned source contract, verified at the pinned head, 15 paths:

- New `open-sse/utils/requestLogging.js` with `getRequestLoggingEnv()` and `isRequestLoggingEnabled(defaultEnabled)`. An unset variable preserves the caller's default; any configured value is explicit, and only a trimmed, case-insensitive `true` enables.
- `open-sse/utils/requestLogger.js` switches from the import-time constant to `isRequestLoggingEnabled(false)`, so deep request files stay opt-in when the environment override is absent.
- `src/app/api/settings/route.js` exposes `enableRequestLogs` computed through the helper and a new `requestLogsEnvConfigured` flag.
- `src/lib/consoleLogBuffer.js` gates every captured console level, including operational warnings, through `isRequestLoggingEnabled()`.
- `src/lib/db/repos/requestDetailsRepo.js` uses `getRequestLoggingEnv()` for the observability configuration.
- `src/lib/db/repos/usageRepo.js` returns early from `trackPendingRequest` and `saveRequestUsage` when request logging is explicitly disabled, so live activity stays idle and the pending SSE push goes silent.
- `src/sse/utils/logger.js` gates `line`, `errorLine`, `debug`, `info`, `warn`, `error`, `request`, `response` and `stream`.
- `src/app/(dashboard)/dashboard/profile/page.js` shows the environment-controlled value and disables the toggle when the environment is configured.
- `open-sse/translator/request/claude-to-openai.js` forces `strict: false` onto every translated function tool.
- `open-sse/utils/proxyFetch.js` adds an explicit opt-out: `MITM_DNS_BYPASS === "false"` returns false from `shouldBypassMitmDns`.
- New `tests/unit/request-logging-toggle.test.js` asserting console suppression, logger suppression, persistence enable and disable, the unset fallback and live-activity enable and disable.

Current local wiring at `26f1b6b7`:

- `open-sse/utils/requestLogging.js` does not exist.
- `MITM_DNS_BYPASS` has no match anywhere in `open-sse/`, `src/` or `.env.example`. [open-sse/utils/proxyFetch.js:383](../../../open-sse/utils/proxyFetch.js) is `shouldBypassMitmDns(url)`, which matches the bypass host list with no opt-out branch, and it is called at line 1133. The DNS opt-out is absent.
- The translator preserves explicit booleans. [open-sse/translator/request/claude-to-openai.js:133](../../../open-sse/translator/request/claude-to-openai.js) is `if (isBoolean(tool.strict)) fn.strict = tool.strict;`, so an unspecified `strict` stays absent and an explicit `strict: true` survives. The pinned head instead forces `strict: false` on every tool, which would overwrite an explicit `true`.
- `src/app/api/settings/route.js` exposes `enableObservability` at line 163, computed by `resolveObservabilityEnabled`, and exposes no `enableRequestLogs` and no `requestLogsEnvConfigured`.
- The observability toggle lives in `src/app/(dashboard)/dashboard/profile/SystemSettingsSection.jsx`, which PATCHes `enableObservability` and reads no request-log environment state. It has no frame-logging switch and no environment-configured lockout.
- `src/lib/consoleLogBuffer.js`, `src/sse/utils/logger.js` and `src/lib/db/repos/usageRepo.js` carry no request-logging gate. `trackPendingRequest` is at `src/lib/db/repos/usageRepo.js` line 434 and `saveRequestUsage` at line 778, both ungated.
- [src/lib/db/repos/requestDetailsRepo.js:23](../../../src/lib/db/repos/requestDetailsRepo.js) keeps `ENABLE_REQUEST_LOGS` out of the persistence decision entirely, which is the opposite of the pinned unification.

Literal fixture coverage, and it asserts the opposite of the pinned contract:

- `tests/unit/observability-enabled.test.js` line 20, named "keeps ENABLE_REQUEST_LOGS scoped to file logging", asserts the independence in both directions.
- `tests/unit/settings-observability-route.test.js` line 67 asserts the settings GET does not expose `enableRequestLogs`, and lines 53 to 56 assert that an `ENABLE_REQUEST_LOGS=false` environment value does not leak into the response.
- `tests/unit/codex-tool-normalization.test.js` line 28 asserts, for both `true` and `false`, that an explicit `strict` is preserved for flat and nested function tools, and line 38 asserts that an unspecified `strict` stays absent on native Responses tools.

Disposition: REQUIRED, unresolved. The pinned unified switch is a direct contradiction of a local separation that is deliberate, named and tested, and the MITM DNS opt-out is absent. This is not a missing subsystem that can be marked not applicable: the local policy is a constraint on how the source behaviour would be expressed, and the E14 grouped slice 2 already requires an owner-backed disposition for exactly this row.

Smallest remaining verifiable unit: the logging-policy disposition first, covering console, deep files, request details, usage persistence, pending live activity and the settings override as one contract rather than one file at a time, since the pinned head gates them together. The `MITM_DNS_BYPASS=false` branch is a separate, cheap decision that must be settled before any DNS-resolution change, because the local public-only outbound guard is load-bearing for the DNS-rebinding protection and a new bypass path must not weaken it. The forced `strict: false` needs its own disposition, because the local translator preserves explicit caller values on purpose and the pinned behaviour would change the wire shape for tools that explicitly request `strict: true`. Owner: existing translator plus observability/security owners, root planning. Do not port only the title's tool change, and do not weaken the local outbound guard while deciding.

## Cross-row boundaries

These six rows stay inside their stated owners. #2331 holds the merge lock and Full Review, and is not a second implementer. #2627 owns compression and probe-error retirement; #2034 owns provider activation; #1300 owns the dashboard surfaces. No row in this report claims a shared slice, and no row authorizes a second worker on the same files.

The owner account waiver of 2026-11-28 does not close any row here. Each of the six is blocked by a missing policy or design fact or by absent source behaviour, not by a live account check.

## Limits

No product, test, script, manifest, service, setting, issue or pull request was changed. No upstream enumeration, PR creation, issue creation, live provider call, browser session, host signal, service change, push or merge was performed. The only upstream access was the six immutable base-to-head comparison URLs recorded above, whose base and head were taken from the stored census and matched against the stored digests.

This report reconciles a scoped slice per ID. It does not classify the whole of any head. For #5240 the hunk ledger is explicitly incomplete on the 40 present shared-surface paths, and the next unmapped partition is named. For the other five heads every pinned path was read and classified as present, absent or a different local counterpart, but per-hunk equivalence of the shared surfaces inside #5425 and #5093 was not attempted, because both heads are blocked on a policy fact before implementation would be meaningful.

The full gate passed on `907abff52f635f50582d2240a25716a219bea8c7` only. That is historical test evidence from a different commit. No test was executed in this unit, and no source equivalence is inferred from a test title or from a prior report's verdict. Every local path and assertion cited above was read in this checkout at `26f1b6b7`.

One prior characterization was refined by direct reading. [qual-5240.md](qual-5240.md) describes the webhook delivery history as in-memory. The history is persisted: `mutateWebhook` at `src/lib/webhooks/index.js` line 148 writes it into the settings row through `updateSettings` at line 150. The prior disposition is not discarded, because the row stays unresolved for the same reason; only the wording of the gap is corrected, and the durable queue, lease, retry and recovery semantics remain the missing contract.

## Validation

`timeout 295 node scripts/check-docs.mjs` exited 0 with `Documentation integrity checks passed.` The checker reads tracked markdown through `git ls-files`, so the report was staged before the check was run and was covered by it. That coverage was confirmed by inserting a deliberately broken relative link into this file, observing the check fail with `missing target internal/docs/port-reports/does-not-exist-9999.md`, then restoring the file and observing the check pass again. Every relative link in this report therefore resolves.

`git diff --cached --check` passed. No other check was run.
