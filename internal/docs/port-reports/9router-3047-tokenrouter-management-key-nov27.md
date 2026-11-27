# 9router #3047 — TokenRouter Management Key quota tracking (source review, 2026-11-27)

Observed: 2026-11-27 UTC. Source repository: `decolua/9router`. Local branch/head:
`orq/tp5znk/9router-3047-tokenrouter-management-scope-a1-l4` / `301f73fbeea`.

This is a read-only source review. No adapter, registry flag, secret field, UI, test or other product
edit was made, and none is authorized by this report. The #3047 product port is **not** assigned here.
The deliverable is this Markdown record only.

Prior disposition reused, not re-derived: the #3047 row in
[`9router-provider-dispositions-3000-3499-nov27.md`](9router-provider-dispositions-3000-3499-nov27.md)
(lines 42–48) already recorded the gap, the work order and the acceptance-test names. This report
verifies that row against the exact current upstream head and the local tree, and refines the storage
shape, the fork deviations and the security dependency. The unchanged dispositions in that census
(#3042, #3126, #3192, #3257, #3272, #3311, #3380) were **not** re-reviewed.

## Source

- [9router #3047](https://github.com/decolua/9router/pull/3047) — "feat(usage): TokenRouter quota
  tracker via optional Management Key". State `OPEN` (not merged). Head
  `c088ba7e1175b425f30e14227781aa80c750d719`, base `master` — identical to the pin recorded in the
  November 27 census. Verified with a read-only `gh pr view` on 2026-11-27; the pin can move while
  the PR stays open.
- Changed files at that head (8 files, +483/−20):

  | Source file | Change |
  | --- | --- |
  | `open-sse/providers/registry/tokenrouter.js` | +7: `transport.usage.url = "https://api.tokenrouter.com/api/management"`, `features: { usage: true, usageApikey: true }` |
  | `open-sse/services/usage.js` | +2: import and register `tokenrouter: (c) => getTokenRouterUsage(c.providerSpecificData, c.proxyOptions)` |
  | `open-sse/services/usage/tokenrouter.js` | +141 (new): Management API usage adapter |
  | `src/app/(dashboard)/dashboard/providers/[id]/AddApiKeyModal.js` | +20: optional Management Key input |
  | `src/shared/components/EditConnectionModal.js` | +33: Management Key edit field with "touched" semantics |
  | `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaTable.js` | +42/−20: currency row rendering, "Never expires" cell |
  | `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js` | +26: `parseQuotaData` `case "tokenrouter"` |
  | `tests/unit/tokenrouter-usage.test.js` | +212 (new): focused tests |

- Upstream adapter behavior, read from the head patch:
  - Reads `providerSpecificData.managementKey`; returns a `message` (never throws) when the key is
    absent, invalid/expired (`401`/`403`), or when the Management API errors.
  - Two authenticated GETs: `GET {base}/self/wallet` (best-effort, swallowed on failure) and
    `GET {base}/api-keys?page=1&page_size=100` (authoritative).
  - Emits one quota row per API key (`used_quota`, `remain_quota`, `unlimited_quota`, `status`,
    `expired_time`) plus an `Account Balance` wallet row carrying `unit: "USD"`.
  - Both endpoints are authenticated, read-only and non-billable. Upstream never issues an inference
    request to test the Management Key.
- Upstream derives its quota lists the same way this fork does: `src/shared/constants/providers.js`
  at the same head filters the registry on `features.usage` / `features.usageApikey` (confirmed by
  reading that file at `c088ba7e`), so the registry `features` block is the only gate upstream
  changed. Upstream's PR adds **no** new provider and touches no provider-registration list.

## Local evidence

Every claim below is a read of the local tree, or a runtime check of a pure module in this
worktree. No provider call, credential, install or GitHub write was involved.

### The provider exists; the usage path does not

- [`open-sse/providers/registry/tokenrouter.js`](../../../open-sse/providers/registry/tokenrouter.js)
  registers the inference provider: `id: "tokenrouter"` (line 2), `category: "freeTier"` (line 16),
  `transport.baseUrl` `https://api.tokenrouter.com/v1/chat/completions` (line 18),
  `validateUrl` `https://api.tokenrouter.com/v1/models` (line 19),
  `thinkingFormat: "openai"` (line 23). The entry has **no** `transport.usage` block and **no**
  `features` block.
- [`open-sse/providers/registry/index.js` (line 353)](../../../open-sse/providers/registry/index.js)
  already imports it (`import p351 from "./tokenrouter.js"`). No new provider registration is needed.
- [`open-sse/services/usage/`](../../../open-sse/services/usage/) contains 25 modules
  (`bailian.js` … `xiaomi-mimo.js`); there is **no** `tokenrouter.js`.
- [`open-sse/services/usage.js` (line 47)](../../../open-sse/services/usage.js) defines `USAGE_HANDLERS`
  with 37 provider entries; there is **no** `tokenrouter` entry. `getUsageForProvider`
  (line 94) therefore returns `{ message: "Usage API not implemented for tokenrouter" }` for a
  TokenRouter connection.
- [`src/shared/constants/providers.js` (line 258)](../../../src/shared/constants/providers.js) builds
  `USAGE_SUPPORTED_PROVIDERS` from `REGISTRY.filter(r => r.features?.usage)` and
  `USAGE_APIKEY_PROVIDERS` from `REGISTRY.filter(r => r.features?.usageApikey)` (lines 258–264).
  Runtime check of that exact derivation against the local registry: `tokenrouter` is in neither
  list (35 usage providers, 25 apikey-usage providers).
- [`src/app/api/usage/[connectionId]/route.js` (line 91)](../../../src/app/api/usage/[connectionId]/route.js)
  gates apikey usage on `USAGE_APIKEY_PROVIDERS.includes(connection.provider)` and otherwise
  answers `"Usage not available for this connection"` (line 94). TokenRouter connections are saved
  with `authType: "apikey"` by default
  ([`src/lib/providerRouteHandlers.js` (line 343)](../../../src/lib/providerRouteHandlers.js)), so the
  `features` block is the only blocker on this route.
- The quota dashboard only renders providers in `USAGE_SUPPORTED_PROVIDERS`
  (`src/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js`, line 1153),
  so TokenRouter connections never appear there today.

### The usage-endpoint mechanism the upstream patch relies on already exists here

- [`open-sse/services/usage/shared.js` (line 8)](../../../open-sse/services/usage/shared.js) exports
  `U = (id) => PROVIDERS[id]?.usage || {}`.
- [`open-sse/providers/index.js`](../../../open-sse/providers/index.js) spreads `entry.transport`
  into `PROVIDERS[id]`, so `transport.usage` reaches `PROVIDERS[id].usage`. Runtime check in this
  worktree: `PROVIDERS["deeprelay"].usage = {"url":"https://api.deeprelay.ai/v1/billing/balance"}`,
  `PROVIDERS["codebuddy-cn"].usage = {"url":"https://copilot.tencent.com/v2/billing/meter/get-user-resource"}`,
  `PROVIDERS.tokenrouter.usage = null`. Adding `transport.usage.url` to the TokenRouter entry is
  therefore sufficient for `U("tokenrouter").url` to resolve — the same mechanism the upstream patch
  uses.

### The Management Key credential has no local shape at all

- The identifier `managementKey` does not occur anywhere in `src/`, `open-sse/`, `tests/` or
  `internal/` in this tree. There is no TokenRouter Management Key field, no adapter, no probe and
  no dashboard input.
- The fork's existing convention for a provider-scoped management credential is the **xAI** path, not
  a `providerSpecificData` field:
  - [`src/lib/db/sensitiveConnectionFields.js` (line 5)](../../../src/lib/db/sensitiveConnectionFields.js)
    lists `managementApiKey` among `SENSITIVE_CONNECTION_FIELDS` — a top-level, AES-256-GCM
    encrypted connection field (line 8).
  - [`src/lib/db/repos/connectionsRepo.js` (line 184)](../../../src/lib/db/repos/connectionsRepo.js)
    states the rule in code: "Management credentials are top-level encrypted fields, never
    metadata", and deletes a nested `providerSpecificData.managementApiKey` copy on write
    (lines 186–189).
  - [`src/lib/providerRouteHandlers.js` (line 530)](../../../src/lib/providerRouteHandlers.js) and
    [`src/app/api/providers/[id]/route.js` (line 438)](../../../src/app/api/providers/[id]/route.js) accept
    `managementApiKey` only for the `xai` provider.
  - [`src/lib/usage/xaiQuotaAdapter.js` (line 20)](../../../src/lib/usage/xaiQuotaAdapter.js) states that
    management credentials are separate from inference credentials, and
    [`src/lib/usage/xaiQuotaAdapter.js` (line 25)](../../../src/lib/usage/xaiQuotaAdapter.js) reads
    `connection.managementApiKey`. It refuses operator-supplied endpoints so neither key can be
    sent to an arbitrary URL.
  - [`src/lib/providers/sanitizeProviderConnectionForClient.js` (line 12)](../../../src/lib/providers/sanitizeProviderConnectionForClient.js)
    exposes `providerSpecificData` to the browser through the `SAFE_PSD_FIELDS` allowlist only, so a
    `providerSpecificData` secret is never returned to the client.

### Probe, quota-row and edit surfaces

- The local TokenRouter probe is an authenticated, non-billable read of the model catalog:
  [`src/app/api/providers/[id]/test/testUtils.js` (line 964)](../../../src/app/api/providers/[id]/test/testUtils.js)
  issues `GET {baseUrl}/models` with the **inference** key. It never touches a Management Key and
  never sends an inference request.
- The local convention for "reachable but credential not proven" is
  `{ valid: false, skipped: true, error: "Model endpoint reachable; credentials not verified" }`
  (same file, lines 1002 and 1008).
- `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js`
  has no `case "tokenrouter"`; the last provider case is `deeprelay` (line 1051) and unknown
  providers fall to the generic `default` branch (line 1058). That branch forwards
  `remaining: quota.remaining !== undefined ? quota.remaining : undefined` (line 1066), so a
  `remaining: null` from an unlimited key would pass through, and
  `getRemainingPercentage` (line 484) would then compute `Math.round(null) === 0` (line 492) — the
  0 % bar the upstream patch explicitly avoids.
- The generic branch also drops `status`, `plan`, `expiresAt` and any currency marker, and the
  local table renders money rows through a different contract than upstream: `isCreditBalance` +
  `currency` (`src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaTable.js`, line 81),
  `neverExpires` for "Never expires" (lines 119 and 122), and `unit` merely appended to the used/total
  label (line 95). Upstream instead branches on `unit === "USD"` and renders `quota.unlimited` as
  "Never expires".
- The local edit modal builds `providerSpecificData` per provider
  ([`src/shared/components/EditConnectionModal.js` (line 180)](../../../src/shared/components/EditConnectionModal.js)),
  and the API deep-merges `providerSpecificData` on update (the same file, lines 168–171, and
  [`src/app/api/providers/[id]/route.js` (line 482)](../../../src/app/api/providers/[id]/route.js) merges
  the stored `providerSpecificData` with the incoming one), so
  "leave the stored key alone unless the field was touched" is expressible locally without the
  upstream `managementKeyTouched` flag.

### Fork deviations that must survive the port

| Item | Upstream at `c088ba7e` | This fork | Decision |
| --- | --- | --- | --- |
| `thinkingFormat` | `"tokenrouter"` | `"openai"` (registry line 23) | **Preserve `"openai"`.** The fork forces the OpenAI reasoning format because the gateway rejects the DeepSeek-native `thinking` field. |
| Registry `category` | `"apikey"` | `"freeTier"` (line 16) | Preserve. The usage lists are `features`-derived, not category-derived, so the free-tier placement does not block the quota path. |
| Management key home | `providerSpecificData.managementKey` | no field exists | Use the fork's encrypted top-level credential (see below), not the upstream shape. |
| Currency row | `unit: "USD"` branch in `QuotaTable` | `isCreditBalance` + `currency` | Express the wallet row in the local contract. |
| "Never expires" | `quota.unlimited` | `quota.neverExpires` | Express the unlimited key row in the local contract. |

## Actual missing behavior

1. **No TokenRouter quota read.** There is no Management API adapter and no `tokenrouter` entry in
   `USAGE_HANDLERS`, so a TokenRouter connection answers "Usage API not implemented for
   tokenrouter" ([`open-sse/services/usage.js` (line 47)](../../../open-sse/services/usage.js)).
2. **TokenRouter is absent from both quota provider lists.** The registry entry has no `features`
   block, so `USAGE_SUPPORTED_PROVIDERS`/`USAGE_APIKEY_PROVIDERS` exclude it
   ([`src/shared/constants/providers.js` (line 258)](../../../src/shared/constants/providers.js), runtime
   check: `false`/`false`). The usage route therefore refuses the connection before any handler
   runs ([`src/app/api/usage/[connectionId]/route.js` (line 91)](../../../src/app/api/usage/[connectionId]/route.js)),
   and the quota dashboard never lists TokenRouter
   (`src/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js`, line 1153).
3. **No Management Key credential field, anywhere.** No encrypted field, no storage path, no
   dashboard input, no edit path, no test. The upstream credential concept has no local counterpart.
4. **No TokenRouter quota-row mapping.** `parseQuotaData` has no `case "tokenrouter"`; the generic
   branch would drop `status`, `plan` and the expiry, and would turn an unlimited key's
   `remaining: null` into a 0 % bar.
5. **No rendering support for the two row kinds upstream introduces.** The local table has no
   currency-row branch and no `unlimited` reset cell; it has `isCreditBalance`/`currency` and
   `neverExpires` instead.

Nothing else in the upstream diff is missing locally: the usage-endpoint lookup mechanism exists,
the proxy-aware fetch helper exists (`open-sse/utils/proxyFetch.js`, used by every other usage
adapter), and the registry import exists.

## Proposed narrow split (not implemented here)

Four separable slices, each independently reviewable. This is a proposal for a future
implementation, not a description of work done.

**Slice A — quota read (no credential change).**
`open-sse/providers/registry/tokenrouter.js`: add `transport.usage.url =
"https://api.tokenrouter.com/api/management"` and `features: { usage: true, usageApikey: true }`;
keep `thinkingFormat: "openai"`. New `open-sse/services/usage/tokenrouter.js` exporting
`getTokenRouterUsage(connection, proxyOptions)`: read the management credential from the
connection, issue the two authenticated GETs through `proxyAwareFetch`, and return
`{ plan, quotas, message }` with a message (no throw) for every failure mode. Register it in
`open-sse/services/usage.js`. The registry entry is already imported, so no provider registration
and no registry-index regeneration is implied. Bounded files: 3.

**Slice B — Management Key credential (the security-gated slice).**
Reuse the fork's existing encrypted top-level credential instead of adding a `providerSpecificData`
field: register TokenRouter alongside `xai` in the provider-gated write paths
([`src/lib/providerRouteHandlers.js` (line 530)](../../../src/lib/providerRouteHandlers.js),
[`src/app/api/providers/[id]/route.js` (line 438)](../../../src/app/api/providers/[id]/route.js)), so the
value lands in the encrypted `managementApiKey` column. Dashboard: an optional password input in
`AddApiKeyModal` and an edit field in `EditConnectionModal` that writes the top-level field and
leaves the stored value untouched when the operator does not type a new one. The stored value is
never rendered back to the browser: top-level secrets are stripped from echoed connections
(`stripConnectionSecrets`,
[`src/lib/providerRouteHandlers.js` (line 89)](../../../src/lib/providerRouteHandlers.js)) and
`providerSpecificData` is allowlisted for the client. Bounded files: 4.

**Slice C — quota rows and rendering.**
`ProviderLimits/utils.js`: add `case "tokenrouter"` forwarding `unlimited`/`neverExpires`,
`currency`, `plan`, `status` and the expiry, and never forwarding a `null` `remaining` (the
upstream rationale applies to the local `getRemainingPercentage` too). `QuotaTable.js`: express the
wallet row through the existing `isCreditBalance`/`currency` contract and the unlimited key row
through `neverExpires`; do not port upstream's `unit === "USD"` branch. Bounded files: 2.

**Slice D — tests.**
Proposed file `tests/unit/port-3047-tokenrouter-management-key.test.js` (local naming follows
`tests/unit/port-3311-xiaomi-tokenplan-test-connection.test.js`), with the census's literal test
names adapted to the local shapes:
- `TokenRouter usage fetches account quota with an optional Management Key`
- `TokenRouter usage maps credit and quota windows`
- `TokenRouter quota table labels account usage and handles unavailable usage`
- `TokenRouter connection edits preserve the inference key when changing the Management Key`
- `TokenRouter management key is stored as an encrypted connection field, never in providerSpecificData`

The first four mirror the upstream test intent; the fifth is the fork-specific boundary
requirement. All use mocked Management API responses and test-only values — no live provider, no
real management credential.

## Security dependency: the Management Key secret must not land in `providerSpecificData`

A direct copy of the upstream shape would be a security regression in this fork, and the fork's
code says so explicitly.

- **At-rest encryption would not apply.** `encryptProviderSpecificData`
  ([`src/lib/db/helpers/providerSpecificDataSecrets.js` (line 165)](../../../src/lib/db/helpers/providerSpecificDataSecrets.js))
  encrypts only keys that `isSensitiveProviderSpecificDataKey` (line 88) accepts. That predicate
  consults `SENSITIVE_PSD_KEYS` (line 38) and the regex `/(secret|token|cookie|password)/i`
  (line 71). The key name `managementKey` matches neither, so it would be written to the
  connection row **in plaintext** and would not be covered by the per-row AAD
  (`${rowId}:psd:${key}`) that binds a secret to its connection.
- **Echoed connections would not strip it.** `pickSafeProviderSpecificData`
  ([`src/lib/providerRouteHandlers.js` (line 80)](../../../src/lib/providerRouteHandlers.js)) filters on
  `isSecretProviderSpecificKey` (line 62), whose regex (line 39) requires `api[-_]?key` and so
  does not match `managementKey` either. `omitMaskedProviderSecrets` (line 68) would likewise not
  protect a redacted placeholder for that key.
- **The fork's own rule forbids the nested shape.** `connToRow`
  ([`src/lib/db/repos/connectionsRepo.js` (line 184)](../../../src/lib/db/repos/connectionsRepo.js))
  discards a nested `providerSpecificData.managementApiKey` copy on write: "Management credentials
  are top-level encrypted fields, never metadata."
- **The correct local home already exists.** `managementApiKey` is already a top-level
  AES-256-GCM encrypted connection field
  ([`src/lib/db/sensitiveConnectionFields.js` (line 8)](../../../src/lib/db/sensitiveConnectionFields.js)),
  already decrypted on read
  ([`src/lib/db/repos/connectionsRepo.js` (line 155)](../../../src/lib/db/repos/connectionsRepo.js)),
  already provider-gated on write, and already read by a quota adapter
  ([`src/lib/usage/xaiQuotaAdapter.js` (line 25)](../../../src/lib/usage/xaiQuotaAdapter.js)).

So the dependency is: **the Management Key must reuse the encrypted top-level credential channel,
extended from `xai` to `tokenrouter`, and must never be added to `SAFE_PSD_FIELDS` or
`SAFE_PSD_EXPORT_FIELDS`** (the client allowlist at
[`sanitizeProviderConnectionForClient.js` (line 12)](../../../src/lib/providers/sanitizeProviderConnectionForClient.js)
and the export allowlist at
[`providerSpecificDataSecrets.js` (line 18)](../../../src/lib/db/helpers/providerSpecificDataSecrets.js)).
If a future decision prefers a `providerSpecificData` field instead, then `managementKey` must be
added explicitly to `SENSITIVE_PSD_KEYS` **and** `SENSITIVE_PROVIDER_SPECIFIC_FIELDS` in the same
change, or the value is stored unencrypted. Either way the choice must be made once, before any
adapter or UI work.

## What requires future #2034 coordination

#2034 is the provider sign-in parity workstream
([`internal/docs/claude-signin-parity-2034.md`](../claude-signin-parity-2034.md); the November
quota-share prerequisites record calls it "provider sign-in parity", see
[`1073-quota-share-prerequisites.md` (line 46)](1073-quota-share-prerequisites.md)). #3047 touches three
surfaces that workstream owns, so implementation must be coordinated with it **before** any code
lands. The overlap is recorded here as a finding, not as a blocker to this report.

1. **Registry and shared-constant mutation.** Slice A edits a registry entry and flips
   `features.usage`/`features.usageApikey`, which publishes TokenRouter in the quota surfaces
   through [`src/shared/constants/providers.js` (line 258)](../../../src/shared/constants/providers.js).
   That constant is derived from the same registry that #2034 sign-in work edits, and the registry
   is a shared file across those workstreams.
2. **Second credential on the shared connection surfaces.** Slice B adds a credential input to
   `AddApiKeyModal`/`EditConnectionModal` and a field to the shared create/update routes. The
   credential ownership rule (which field, which provider, which encryption channel) is exactly
   what #2034 governs for provider sign-in material; two owners adding two fields for the same
   concept is the failure mode to avoid.
3. **The shared probe path.** `src/app/api/providers/[id]/test/testUtils.js` is used by provider
   probe work across the parity refresh. A Management Key check must not change the semantics of
   the existing TokenRouter probe (which validates the inference key against `/v1/models`), and must
   not turn the shared "Test" button into a management-credential flow for other providers.

Coordination required before implementation:

- Agree one canonical shape for a provider-scoped management credential (top-level encrypted
  `managementApiKey` vs a `providerSpecificData` field) and one owner for it, so #2034 and #3047 do
  not each introduce a field. The fork's existing evidence (xAI) favors the top-level encrypted
  channel.
- Land the credential and registry slices under the auth owner's change principal. The repository
  contract treats auth/credential changes as full-mode local CI and requires a reviewer from a
  different model family ([`AGENTS.md`](../../../AGENTS.md)); a docs-and-usage slice does not, so the
  slices cannot be split to dodge that gate — the credential slice must be reviewed as a credential
  change.
- Sequence the registry `features` flip after the credential decision, so TokenRouter is never
  published in the quota surfaces while the credential it depends on has no agreed storage.

## Validation constraints for any future implementation

- **Authenticated non-billable read only.** The Management API endpoints the upstream adapter uses
  (`GET /api/management/self/wallet`, `GET /api/management/api-keys`) are read-only and
  non-billable. A Management Key must never be validated by issuing an inference request, and the
  inference key must never be sent to the Management API.
- **Unsupported stays saved-unverified.** When the key is missing, invalid, expired, or the
  Management API shape is unknown, the adapter returns a message instead of throwing, matching the
  xAI adapter's `outcome: "unknown"` contract
  ([`src/lib/usage/xaiQuotaAdapter.js` (line 28)](../../../src/lib/usage/xaiQuotaAdapter.js)) and the
  route's "Usage not available for this connection" answer
  ([`src/app/api/usage/[connectionId]/route.js` (line 94)](../../../src/app/api/usage/[connectionId]/route.js)).
  A provider whose Management API cannot be authenticated stays saved-unverified; it is never
  dropped, and it is never marked verified by inference.
- **Reachability is not credential proof.** The local probe convention
  (`valid: false, skipped: true, "credentials not verified"`,
  [`testUtils.js` (line 1002)](../../../src/app/api/providers/[id]/test/testUtils.js)) applies to a
  management-key check as well.
- **No credential material in evidence.** This review used no provider account, no management key,
  and no live call. A future live check must be an authenticated read of the operator's own
  TokenRouter account, run with a private `HOME`/`DATA_DIR`/`TMPDIR`, no publisher or provider
  credentials in the child environment, and each command under the five-minute ceiling.

## Evidence limits and out of scope

- The upstream PR is **open**, not merged. The head `c088ba7e1175b425f30e14227781aa80c750d719`
  was verified on 2026-11-27 and matches the recorded pin, but the patch can move.
- Field names in the upstream adapter (`used_quota`, `remain_quota`, `unlimited_quota`,
  `expired_time`, `topUpBalance`, `voucherEfficientAmount`) come from the upstream implementation.
  This repository contains no TokenRouter Management API contract, so those names are reported as
  upstream claims, not as verified provider behavior.
- CodeGraph 1.6.2 was initialized in this worktree (6,887 files, 77,961 nodes) for symbol and
  ownership retrieval. Graph retrieval is not runtime proof: the load-bearing claims above were
  re-verified by direct source reads and by running the pure registry→provider-list derivations
  locally under `env -i` with a private `HOME`/`TMPDIR`.
- Not assessed, and not part of this review: upstream's own dashboard build and test infrastructure,
  the TokenRouter account model, upstream's `passthroughModels` flag (present upstream, absent in the
  local registry entry, unrelated to #3047), and the upstream registry's newer model catalogue.
- No code, test, registry flag, secret field, UI change, install, provider call or GitHub write was
  performed for this review.
