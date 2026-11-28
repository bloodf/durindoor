# GLM read-only reset-card inventory, upstream #5269

## Frozen source and scope

Source is decolua/9router PR #5269 at `ee22ebbc44eec4221e5fdcf3117fff9a5bcdf89c`, compared with base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. The immutable change set contains these 16 files:

```text
CHANGELOG.md
open-sse/providers/registry/glm.js
open-sse/services/usage.js
open-sse/services/usage/glm.js
src/app/(dashboard)/dashboard/usage/components/ProviderLimits/ResetCredits.js
src/app/(dashboard)/dashboard/usage/components/ProviderLimits/glmResetCardsLogic.js
src/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js
src/app/(dashboard)/dashboard/usage/components/ProviderLimits/resetProviders/glm.js
src/app/api/usage/[connectionId]/glm-reset-cards/route.js
src/shared/components/Modal.js
tests/ui/glm-reset-cards.config.js
tests/ui/glm-reset-cards.smoke.jsx
tests/unit/glm-reset-cards-route.test.js
tests/unit/glm-reset-cards-transport.test.js
tests/unit/glm-reset-cards-ui-logic.test.js
tests/unit/glm-reset-cards.test.js
```

The earlier [admission and usage review](1072-admission-and-usage-residuals.md) entry for #5269 recorded no port in that track. This separately authorized backend slice implements inventory only. Existing GLM token-limit usage is not reset-inventory evidence. Auth handoff confirms no reset-inventory claim or candidate.

## Read-only contract

The provider-specific [helper](../../../open-sse/services/usage/glmResetCards.js) sends only `GET https://api.z.ai/api/biz/customer-package-reset/list?targetType=PERSONAL` with the saved coding-plan credential as Bearer authorization. HTTPS, strict TLS and redirect refusal protect the fixed destination. No caller URL or connection base URL selects this origin. The helper uses the existing proxy transport and the resolved connection proxy unchanged, including strict-proxy and environment-proxy policy. The existing shared timeout bounds headers and JSON-body reading to 15 seconds.

A valid reply requires `success: true`, numeric business code `0` or `200`, and both arrays `data.fiveHourResets` and `data.weekResets`. Their types become `FIVE_HOUR` and `WEEK`. A card requires `available === true` and a safe integer or nonblank string `recordId`. Used/unavailable cards, invalid identities and expired cards are excluded. Eligible cards with invalid expiry fail the read. Timezone-less `expireTime` means Beijing time, `+08:00`; explicit offsets are preserved, impossible dates are rejected, expiry at the current instant is excluded. Output contains only `{ availableCount, cards: [{ recordId, type, expiresAt }] }`, sorted by expiry with UTC ISO dates. Count comes from the filtered cards, never an upstream count field. IDs remain scoped by type, as in upstream.

The [GET route](../../../src/app/api/usage/[connectionId]/glm-reset-cards/route.js) checks canonical `canAccessManagementApi` authorization before reading the connection. It uses existing `getProviderConnectionById`, `connectionCredential(connection, "apiKey", "accessToken")`, and `resolveConnectionProxyConfig`. Only exact provider `glm` is supported; `glm-cn`, `zai` and other providers are refused. Existing OAuth and API-key credential spellings are accepted, including local `auth_token`. OAuth uses the stored plan credential without refresh or retry. Query parameters cannot override the account, key, origin or proxy. All route responses use `Cache-Control: no-store`.

Verified empty inventory returns 200 and zero cards. Missing connection returns 404, unsupported provider/auth returns 400, absent or rejected credential returns 401, permission denial returns 403, unavailable provider inventory returns 404, and provider rate limiting returns 429. Malformed inventory, provider failure and transport failure return 502 with distinct codes. Unexpected database/proxy failures return a fixed 500 response. Upstream error bodies, exceptions, credentials and extra card fields are never echoed or logged by this slice.

## Required followups and acceptance limits

Redemption, spending, purchase, credential auto-refresh, global usage-handler integration and all UI/Modal changes remain required followups after actual shared-file and Mac2305 primitive handoffs. This slice does not expose a POST or any redemption helper. The frozen upstream confirmation, card selection, pending-attempt recovery, single-attempt consuming transport, concurrent-redemption exclusion and refresh-after-redemption behavior still need implementation and independent review in those followups. Accounts do not waive those gates.

Account check: **not tested live; account access waived by Heitor on 2026-11-28**. No real provider service, account, settings, stored key, browser or visual acceptance was exercised. This report claims only the backend slice and the scoped checks below, not whole-head, visual or live acceptance. No baseline or protected provider-usage-route test was changed.

## Verification

The supplied evidence command ran unchanged in a private `/var/tmp/dd-orq.*` HOME, DATA_DIR, TMPDIR and cache with `env -i`, no provider or publisher credentials, a 295-second ceiling and at most two Vitest workers:

```sh
cd tests && test -f unit/glm-reset-card-inventory-5269.test.js && test -f unit/glm-reset-cards-route-5269.test.js && test -f unit/provider-usage-route.test.js && timeout 295 node node_modules/vitest/vitest.mjs run unit/glm-reset-card-inventory-5269.test.js unit/glm-reset-cards-route-5269.test.js unit/provider-usage-route.test.js --maxWorkers=2
```

Result after the final code change: three suites passed, 70 tests passed, exit 0. Both new suites call the real helper; the route suite also calls the real GET and canonical credential selector. Only authorization, database lookup, proxy resolution and outbound fetch boundaries use synthetic doubles. Cases cover empty/eligible/expired/used inventory, count and expiry normalization, malformed JSON/envelopes/dates, auth/permission/unavailable/provider/transport failures, missing connection, provider mismatch, unauthorized refusal before lookup, selected proxy, concurrent account isolation and secret redaction. A broken JSON response stream remains a transport failure rather than malformed JSON. All outbound calls are mocked. The seven protected provider-usage-route tests passed unchanged.

Additional checks used the same private, credential-stripped environment and 295-second command ceiling:

- Scoped Oxlint: `node node_modules/oxlint/dist/cli.js -c .oxlintrc.json --quiet open-sse/services/usage/glmResetCards.js 'src/app/api/usage/[connectionId]/glm-reset-cards/route.js'` passed with zero warnings and zero errors after replacing three raw string type checks with the existing `isString` helper.
- Documentation: `node scripts/check-docs.mjs` passed with the new report staged so it is included in the tracked documentation inventory.
- Scoped ESLint: `node node_modules/eslint/bin/eslint.js open-sse/services/usage/glmResetCards.js 'src/app/api/usage/[connectionId]/glm-reset-cards/route.js' tests/unit/glm-reset-card-inventory-5269.test.js tests/unit/glm-reset-cards-route-5269.test.js` exited 2 before linting because the existing shared `eslint-config-next` cannot resolve `next/dist/compiled/babel/eslint-parser`. This is an unresolved environment blocker, not a lint pass. Shared dependency repair is outside this worker's authorization.
- Commitlint could not execute because `@commitlint/cli` is absent from the existing installation. The commit uses the required `port(upstream): #5269 - ...` subject and supplied per-command identity. This does not claim a commitlint pass.
- `git diff --check` and the staged equivalent passed. Only the five owned paths are changed.

Dependency setup uses worktree-local ignored symlinks to the existing root/test installations. No shared dependency installation or repair was performed. No full suite, build or browser gate was run.
