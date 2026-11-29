# OmniRoute #20403 SenseNova quota scope (2026-11-27)

Read-only source parity review of cheaper-inference/OmniRoute#20403 against the local DurinDoor tree. No product or test edits, no ports, no GitHub writes, no provider or console calls. This is a scoped usage follow-up record, not global parity and not a completed port.

## Pins

| Item | Value |
| --- | --- |
| Source PR | cheaper-inference/OmniRoute#20403, title "feat(quota): read the SenseNova Token Plan balance through a refreshed console session" |
| Verified open head | `cb67bb6521980b8a2c1d5a28fa2bbd0e5667fca0` (GitHub API read on 2026-11-27, state `open`, not merged, not draft) |
| Source base | `b15b2ee6ac0f57af254be4a3cc60ba8a6cc9a523` |
| Source size at head | 18 files, +2432 / -41, `updated_at` 2026-11-27T18:42:08Z |
| Local branch | `orq/tp5znk/omni-20403-sensenova-quota-scope-a1` at `2d2e6cb0b9ffa72884ccb971ca1d1500f3957225`, clean worktree at start |
| Recorded earlier source heads | `5fe584ef42dd` (dispositioned "ported", [1073-nov22-port-20403.md](1073-nov22-port-20403.md)); `56db790bda86` (dispositioned "Not applicable", [1073-nov26-midday.md](1073-nov26-midday.md) line 107); `cb67bb652198` (census "changed head", [2026-11-27-provider-incremental-census.md](2026-11-27-provider-incremental-census.md) line 57) |

Head drift: `5fe584` → `56db790` → `cb67bb65`. The current head is a different architecture from the `5fe584` design that was ported. The `56db790` "Not applicable" disposition rested on the premise that the file `open-sse/services/sensenovaQuotaFetcher.ts` was absent locally. That premise is true, but the feature is present locally under a different path (see below), so the recorded disposition is wrong in its reasoning. This report does not edit those older reports.

Prior recorded dispositions were checked against code, not titles or SHA drift. The prior `ported` record covers `5fe584`; it still holds for the local tree as code, and its "not ported" list is re-checked item by item below.

## Source change summary (cb67bb65)

Read from the PR diff (private fetch, no checkout of the source repo):

- `open-sse/services/sensenovaQuotaFetcher.ts` (new, 724 lines): console-session fetcher registered through `registerQuotaFetcher`, `registerMonitorFetcher`, `registerQuotaCacheInvalidator`; in-process single-flight refresh; full-`providerSpecificData` CAS through `updateProviderConnection(..., { expectedProviderSpecificData })`; 60s positive cache, 5s auth and 30s transient negative cache; `registerSensenovaFetchersForNodes` for custom nodes under `token.sensenova.cn`.
- `open-sse/services/usage/sensenovaTokenPlan.ts` (new): host recognition for custom nodes (`isSensenovaQuotaConnection`).
- `open-sse/services/usage.ts`: routes `sensenova` and `openai-compatible-*` / `anthropic-compatible-*` connections on the console host to the fetcher.
- `open-sse/services/quotaMonitor.ts`, `quotaPreflight.ts`: monitor getter, optional `used`/`total` on window info.
- `src/lib/db/providers.ts`: `expectedProviderSpecificData` guard inside `updateProviderConnection`.
- `src/lib/db/providers/providerSpecificDataSecrets.ts`: explicit `sensenovaRefreshToken` and `sensenovaAccessToken` secret fields.
- `src/lib/usage/providerLimits.ts`, `providerLimitsSync.ts` (new), `src/shared/utils/providerQuotaVisibility.ts`, `src/instrumentation-node.ts`: custom-node visibility, auto-sync support, cadence settings moved out of the sweep module, startup registration.
- Tests: `sensenova-quota-fetcher.test.ts`, `sensenova-quota-persist.test.ts`, `sensenova-token-plan.test.ts`, `provider-connection-cas.test.ts`, `provider-limits-node-fetcher.test.ts`, `provider-quota-visibility.test.ts`, `hard-session-lease-bypass-inventory.test.ts`. These were read by name only; no test was run.

No file in the head performs cookie capture, password capture, PKCE, or an interactive console login. The only login-related text is a doc comment describing the platform's own login, and an error message string ("re-enter the account password") that names a flow this code does not implement.

## Local pins (cited paths)

- `open-sse/services/usage/sensenova.js`: the ported adapter. Constants `PSD_REFRESH`, `PSD_ACCESS`, `PSD_ACCESS_EXPIRES`, `PSD_LEASE` at lines 22-25; `exchange` at 144; lease release at 161; `refreshOnce` at 167 with lease claim at 181-183, row write at 199-202, memory fallback at 218; pool read status mapping at 244; `getSensenovaUsage` at 255.
- `open-sse/services/usage.js`: import at 39, dispatch `sensenova: (c) => getSensenovaUsage(c.connection, c.proxyOptions)` at 91.
- `open-sse/providers/registry/sensenova.js` line 122: `features: { usage: true, usageApikey: true }`.
- `src/lib/db/repos/connectionsRepo.js`: `compareAndSwapProviderSpecificData` at 690 (writer-locked transaction, compares only the named fields); `rowToConn` decrypts providerSpecificData at 166; `connToRow` encrypts it at 212 before `upsert`.
- `src/lib/db/helpers/providerSpecificDataSecrets.js`: `SECRET_LIKE_PSD_KEY = /(secret|token|cookie|password)/i` at 71; `isSensitiveProviderSpecificDataKey` at 88; `encryptProviderSpecificData` at 165.
- `src/lib/providers/sanitizeProviderConnectionForClient.js`: allowlist `SAFE_PSD_FIELDS` at 12, applied at 44.
- `src/app/api/providers/client/route.js`: `isUsageEligible` uses `USAGE_SUPPORTED_PROVIDERS` and `USAGE_APIKEY_PROVIDERS` (derived from registry feature flags at `src/shared/constants/providers.js` 258-264).
- `tests/unit/portor-sensenova-token-plan-20403.test.js` (262 lines): parsing, dispatch wiring, rotation persist-before-use, in-process and cross-process lease, failure fallback, memory rotation on write failure, mid-exchange replacement, real-sqlite CAS. Read by name only; not run here.

Local layout differences that matter: there is no `src/lib/usage/providerLimits.ts`, no `open-sse/services/quotaPreflight.ts` fetcher registry, and no `registerQuotaFetcher`. Quota preflight is snapshot-driven in `src/shared/services/providerQuotaPreflight.js`.

## Item classification

Status key: **already present** = local code covers the behavior; **verified gap** = head behavior missing locally and wanted; **unresolved** = needs a decision or evidence; **intentional exclusion** = carried from the `1073-nov22-port-20403` exclusion list and still valid; **not applicable** = depends on a layout or subsystem this tree does not have.

| # | Area | Head (cb67bb65) | Local | Classification |
| --- | --- | --- | --- | --- |
| 1 | Single-use refresh rotation, persist before use | `persistTokens` CAS on the whole PSD inside `startRefresh` | `refreshOnce` writes via `deps.swap` (CAS on refresh token + lease) before returning the access token, usage/sensenova.js:199-202 | **already present** (local is stricter) |
| 2 | Cross-process spend guard | None. The head removed the `5fe584` row lease. Only in-process single-flight (`inflightRefresh`) and the write-time CAS remain. Two processes can both spend the same refresh token before either writes. | Row lease `sensenovaRefreshLease`, claimed by CAS at 181-183, released at 161 | **already present** locally; do **not** port the head's weaker model |
| 3 | Rotated token kept in memory when the write fails | `memoryAccessTokens` / `latestRefreshTokens` | `memoryRotations` keyed by `basedOn`, usage/sensenova.js:218 and `memoryFor` | **already present** |
| 4 | Operator replaces credential mid-exchange | `invalidationSeq` fence, `invalidateSensenovaQuotaCache` | `written.applied === false` → `replaced`; `memoryFor` drops stale basedOn | **already present** (different mechanism, same outcome) |
| 5 | Rotate only on 401; 403 does not rotate | `requestPoolUsage` 401 → unauthorized | status mapping at usage/sensenova.js:244 (401 unauthorized, 403 forbidden) | **already present** |
| 6 | Token-endpoint failure classification | 400/401 → `auth`; all other non-OK → `transient` | non-OK except 5xx/408/429 → `auth` (exchange at 144) | **unresolved**: 403, 404, and other 4xx differ between the two. Needs a policy decision and a mock test (see R2). |
| 7 | Quota read freshness | 60s positive cache, 5s auth / 30s transient negative cache, `throttleQuotaFetch` | No cache. `usage.js:91` does not pass `force`; every usage request calls the console | **intentional exclusion** (negative caches were excluded in `1073-nov22-port-20403`). Becomes a **verified gap** only if an automatic or routing consumer is added. |
| 8 | Quota preflight and monitor fetcher registration | `registerQuotaFetcher`, `registerMonitorFetcher`, window registration | Preflight is snapshot-driven (`src/shared/services/providerQuotaPreflight.js`); no per-provider fetcher registry | **intentional exclusion** still valid. The recorded reason "no equivalent subsystem" is imprecise: a preflight subsystem exists, but it has no fetcher registry. |
| 9 | Custom-node routing for `token.sensenova.cn` under `openai-compatible-*` / `anthropic-compatible-*` ids | `isSensenovaQuotaConnection`, `registerSensenovaFetchersForNodes`, visibility and sync gates | Not present. Only the built-in `sensenova` id is dispatched. | **unresolved**. Needs product evidence that accounts sit on custom nodes. No such evidence is in the repo. If it exists, split as a usage-only follow-up. |
| 10 | `providerLimits` auto-sync support and cadence move | `providerLimits.ts`, new `providerLimitsSync.ts` | No `src/lib/usage/providerLimits` module in this tree | **not applicable** |
| 11 | Dashboard field to enter the refresh token | None | None. The error text points at `providerSpecificData.sensenovaRefreshToken`. | **intentional exclusion** (auth or UI owner) |
| 12 | Secret storage at rest for the refresh and access tokens | Explicit `sensenovaRefreshToken` and `sensenovaAccessToken` in the secret field list | Covered by `SECRET_LIKE_PSD_KEY` matching both names (helpers/providerSpecificDataSecrets.js:71). Numeric `sensenovaAccessTokenExpiresAt` is skipped by `encryptPsdValue`. `sensenovaRefreshLease` is plaintext and is not a credential. The CAS path re-encrypts through `connToRow`. | **already present**, verified by reading only (see R3) |
| 13 | Client-facing exposure of the tokens | Not changed in the head diff | `SAFE_PSD_FIELDS` allowlist (sanitize…js:12, 44) hides keys not on the list | **already present** |
| 14 | Cookie capture, password capture, PKCE, login flow | None | None | **not applicable**. Nothing to port, and none should be added in this usage follow-up. |
| 15 | Refresh-token fetch error text "re-enter the account password" | Present in head | Different text ("update the console refresh token") | Not ported. The head text names a flow that does not exist. |
| 16 | `expectedProviderSpecificData` option on `updateProviderConnection` | Added | Not needed. A dedicated CAS helper exists (connectionsRepo.js:690). | **already present** (different mechanism) |

## Owners and split

- **Usage follow-up (ours):** items 6, 7, 9 and any future port of the custom-node path. Route to the usage owner named in [2026-11-27-provider-incremental-census.md](2026-11-27-provider-incremental-census.md) line 87.
- **Auth / credential owner:** items 1, 2, 12, 13 and 16. These are the credential and session surfaces. Nothing here needs a port. Any change to CAS or to `SECRET_LIKE_PSD_KEY` belongs to auth and must not ride in a usage PR.
- **UI / dashboard:** item 11. Out of scope.
- **Routing / preflight:** item 8. Out of scope for this follow-up. Excluded as recorded.

Usage-only split, if product later asks for it: custom-node routing (item 9) plus the exchange-failure policy (item 6). Both are separate from the auth-owned credential surfaces.

## Recommended action now

No port is recommended in this unit. The local tree already covers the credential, rotation, lease and secret behavior that #20403 is about, with a stronger cross-process guard than the current head. Open decisions:

1. Item 9 (custom nodes): needs product evidence.
2. Item 6 (exchange failure classes): needs a policy choice.
3. Item 7 (freshness): revisit only if an automatic consumer appears.

Recorded dispositions to correct in a later pass, not here: `1073-nov26-midday.md` line 107 and `2026-11-27-full-parity-refresh.md` O0395 both say "Not applicable" for #20403. The feature is present locally in `open-sse/services/usage/sensenova.js`.

## Proposed future mock regressions (not written)

Each is narrow and would be added only if the matching item is taken up. None is required now.

- **R1 (item 9, only if ported):** a connection with provider `openai-compatible-x` and `baseUrl` `https://token.sensenova.cn/...` and a mocked console fetch must return the SenseNova usage through `getUsageForProvider`. A `baseUrl` on `api.sensenova.cn` must not. Assert that no real network call is made.
- **R2 (item 6):** mock the token endpoint to return 403, 404, 429 and 503 in turn. Assert the chosen failure class for each and assert that the stored refresh token is never cleared. This documents the divergence before any change.
- **R3 (item 12, auth-owned):** `encryptProviderSpecificData({ sensenovaRefreshToken, sensenovaAccessToken, sensenovaAccessTokenExpiresAt, sensenovaRefreshLease })` must return encrypted blobs for the first two, a numeric value for the third, and plaintext for the lease. The client sanitizer output must contain none of the three token-related keys.
- **R4 (item 7, only with an automatic consumer):** two reads inside the freshness window must make one console request. The mock must count fetch calls.

Suggested test location for any of these: `tests/unit/` with the existing `portor-sensenova-token-plan-20403.test.js` as the pattern. Do not add entries to `tests/__baseline__/known-fails.txt`.

## Evidence and limits

- Source head and state: GitHub REST `repos/cheaper-inference/OmniRoute/pulls/20403` and `/files`, read-only, on 2026-11-27. The full diff was fetched to a private directory under `/var/tmp` and read there. The source was not checked out and no PR was modified.
- Local code: read with `git grep` and `sed` from this worktree. No installs, no test runs, no full suites, no provider or console calls.
- Not verified: runtime behavior of either implementation. Test files were read by name only. The classification is by code reading.
- Credentials: a read-only GitHub CLI config was used for the source reads. No provider or publisher credential was placed in any child environment.
