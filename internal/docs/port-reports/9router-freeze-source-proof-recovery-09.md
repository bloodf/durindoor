# Frozen source-proof recovery 09

Freeze: `2026-11-27T23:49:25.752045+00:00`. Frozen 9router `master`: `5ae63d22847e07042e235b40e1d926b65e509013`. Downstream source inspected at `1106e52b962913b4b44ba76bc56d03288c721eb3`. This report recovers source evidence for five assigned rows; it does not claim complete parity. All five retain bounded unresolved behavior or acceptance gaps. No product or test changes are authorized here.

The two primary reports were read first: [0826–0850:20 and :22](9router-freeze-pr-dispositions-0826-0850.md) and [0926–0950:11, :17 and :26](9router-freeze-pr-dispositions-0926-0950.md). Their referenced [open-prs-nov25-17.md:8, :11 and :18](open-prs-nov25-17.md) was read, together with the earlier [open-prs-nov25-15.md:16 and :18](open-prs-nov25-15.md). The old feature-only NA for #3205, absence-based NA for #2824, presentation-only NA for #2847 and test-only NA for #2798 remain insufficient. The earlier #3203 already-present claim proves less than the complete frozen comparison. Inventories are not implementation receipts.

## Retrieval and evidence limits

Reused `/var/tmp/9r-0926-cache/{2847,2824,2798}.diff`, whose exact comparisons and successful immutable fallback were recorded at primary report lines 41–43. No network fetch was needed for those three. No identifiable #3205/#3203 diff cache was found in the bounded cache locations inspected. The initial local `git cat-file -t f224d658ca4762ec3638481ed8f87efec1f84b4d` failed with `fatal: remote error: upload-pack: not our ref f224d658ca4762ec3638481ed8f87efec1f84b4d` (the partial clone attempted lazy retrieval); no Git fetch retry followed.

For #3205 and #3203, one public immutable `.diff` request each succeeded: `urllib.request.urlopen("https://github.com/decolua/9router/compare/" + base + "..." + head + ".diff", timeout=25).read()`. Both used base `15223724c3e1ad898e84ef6e0cc1686cbafc8290` and the exact heads below. No REST request, current-head query, PR revision lookup, repository download or post-freeze source was used. The command ran under `env -i`, private `/var/tmp/dd-proof09.e0xmIEh5/{home,data,tmp,cache}`, no provider credentials, and `timeout 295`. Source artifacts are private inspection aids, not committed runtime receipts. Checksums and full changed-path accounting appear below.

Source inspection and existing test assertions are distinguished throughout. No focused test, mock probe, live provider call, install, browser session or full CI run was performed. Existing test files demonstrate coverage intent, not a fresh passing receipt. Root/auth/review ownership and the review lane merge lock remain in force; none of the gaps below authorizes duplicate implementation or OmniRoute work.

## Row 839 — 9router #3205

Primary row: [0826–0850.md:20](9router-freeze-pr-dispositions-0826-0850.md). Base `15223724c3e1ad898e84ef6e0cc1686cbafc8290`; head `f224d658ca4762ec3638481ed8f87efec1f84b4d`. [Exact source comparison](https://github.com/decolua/9router/compare/15223724c3e1ad898e84ef6e0cc1686cbafc8290...f224d658ca4762ec3638481ed8f87efec1f84b4d).

Recovered logical scopes, including inherited #3203 work:

- Key API and dashboard: GET attaches live RPM/TPM/spend snapshots; PUT accepts controls; endpoint UI loads model access, edits limits, budget period, allowlist and expiry and displays consumption. These are product behavior, not grounds for NA.
- Persistence: schema, migration 002, migration registration and repository store `rpm`, `tpm`, `maxBudget`, `budgetPeriod`, `spend`, `budgetStartedAt`, `models` and `expiresAt`; model lists serialize as JSON. Budget windows accept positive integer hours/days/weeks/months (`m`/`mo` = 30 days), are rolling from a stored start, and can be open-ended. Changing budget/period restarts the window; changing maxBudget also resets spend. Usage persistence calls best-effort key accounting.
- Admission/accounting: upstream `src/sse/services/keyPolicy.js` rejects missing/disabled/expired keys, exact nonempty model allowlists, exhausted budget and RPM/TPM before chat dispatch; RPM counts at admission and tokens/cost at completion. `keyUsageSnapshot` reports current counters. The shared limiter supports weighted token hits.
- Account fallback, reset parsing, settings and provider UI are the overlapping #3203 scope described next; upstream's limiter fixture covers the account window, not the full key policy or UI.

Current counterpart evidence is concrete but adapted: [apiKeyPolicy.js:23, :62 and :148](../../../src/sse/services/apiKeyPolicy.js) handles allowlists, response accounting and policy admission; [apiKeyLimits.js:43 and :202](../../../src/lib/apiKeyLimits.js) uses stable-id usage windows, RPM/TPM and daily/weekly/monthly budgets. [apiKeysRepo.js:12 and :130](../../../src/lib/db/repos/apiKeysRepo.js) persists expiry and policy JSON. [api-key-limits.test.js:81, :103 and :119](../../../tests/unit/api-key-limits.test.js) asserts RPM, TPM and monthly budgets; [api-key-policy.test.js:74 and :109](../../../tests/unit/api-key-policy.test.js) asserts allowlist/cost rejection; [api-key-expiry.test.js:12 and :28](../../../tests/unit/api-key-expiry.test.js) asserts canonical expiry and boundary handling. These assertions were inspected, not rerun.

**Disposition — unresolved behavior/acceptance gap.** Existing controls must not be reimplemented. Downstream calendar windows and policy fields do not establish upstream arbitrary rolling/open-ended `budgetPeriod` semantics or edit/reset behavior. Root/auth owners must decide that adaptation and verify key API/UI snapshot and persistence behavior plus completion accounting across the frozen scope; the #3203 policy differences remain included. No existing downstream PR receipt for the complete contract was established here.

## Row 841 — 9router #3203

Primary row: [0826–0850.md:22](9router-freeze-pr-dispositions-0826-0850.md). Base `15223724c3e1ad898e84ef6e0cc1686cbafc8290`; head `5c9163950b1d4b3a86acbb6f47638c3cb3c2be53`. [Exact source comparison](https://github.com/decolua/9router/compare/15223724c3e1ad898e84ef6e0cc1686cbafc8290...5c9163950b1d4b3a86acbb6f47638c3cb3c2be53).

Recovered scopes: a process-local 60-second sliding counter per connection; NVIDIA default 40, provider overrides and zero/unlimited behavior; filtering capped accounts, counting only the chosen account and returning the earliest reset in the all-rate-limited response. Provider UI reads/saves RPM overrides and retry-delay options, settings repositories supply defaults. Auth prefers provider reset evidence, applies configurable retry delay and caps static cooldowns for free-tier providers at 60 seconds. `accountFallback.js` parses fractional RetryInfo seconds, reset epochs in seconds/milliseconds and Retry-After integers, chooses at least static backoff and caps at six hours. The source `rpmLimiter.test.js` covers unlimited behavior, window/reset and independent keys; it does not prove all settings/UI/auth behavior.

The account-cap subset is already implemented: [providers.js:204 and :208](../../../src/shared/constants/providers.js) defines NVIDIA 40 and resolves overrides; [auth.js:214, :245 and :319](../../../src/sse/services/auth.js) counts chosen connections and uses the cap in selection. [account-rpm-limit-3203.test.js:103](../../../tests/unit/account-rpm-limit-3203.test.js) contains existing offline assertions for request 40/41, non-NVIDIA unlimited defaults, account isolation, settings API/repository round trips, override zero, counter pruning and authoritative-reset precedence/static cooldown. No fresh pass is claimed.

**Disposition — unresolved policy/acceptance gap for the whole row; account-RPM subset already present.** [errorConfig.js:72](../../../open-sse/config/errorConfig.js) retains a seven-day cap versus frozen six hours, and [accountFallback.js:360 and :383](../../../open-sse/services/accountFallback.js) uses structured evidence and different cooldown precedence. Preserve earlier limitations: obtain an owner decision on cap/precedence and check the precise reset fixtures and UI/settings behavior before closing the complete comparison. Flag the existing auth implementation and tests for review; do not build another limiter.

## Row 930 — 9router #2847

Primary row: [0926–0950.md:11](9router-freeze-pr-dispositions-0926-0950.md). Base `90b52e06ffd666b7929554211474d01588f6b1f8`; head `5e2d86ce65a874333eb813e8c0301ac9c595d68d`. [Exact source comparison](https://github.com/decolua/9router/compare/90b52e06ffd666b7929554211474d01588f6b1f8...5e2d86ce65a874333eb813e8c0301ac9c595d68d).

The complete two-path diff changes models/info and adds six fixtures. Comparison against current [models/info route.js:33, :60 and :68](../../../src/app/api/v1/models/info/route.js) and [model-metadata-resolution.test.js:33, :47, :200 and :273](../../../tests/unit/model-metadata-resolution.test.js):

| Frozen fixture | Current source/test comparison |
| --- | --- |
| Runtime LLM capabilities/context | Current route materializes scoped request metadata and projects it; existing tests cover materialization and real info endpoint metadata. No fresh assertion of the exact frozen Claude model values. |
| Object override retains runtime fields/customFlag | Current resolver has provider-scoped shared/operator precedence and safe discovery projection; existing false-flag/override fixtures provide related coverage, not proof that arbitrary `customFlag` survives. |
| Legacy capability array with derived context | Frozen response keeps the array at `capabilities`; current route puts arrays at `operations` and resolves an object at `capabilities` (lines 60–63). Concrete contract difference. |
| Explicit top-level context before runtime context | Frozen order is model.contextWindow, then model.capabilities.contextWindow, then runtime. Current route publishes resolved positive limits and explicitly avoids stale registry/generic floors (lines 66–69); existing stale-capacity fixture demonstrates deliberate different precedence. |
| Non-LLM unchanged | Frozen preserves array capabilities and context 42 for image; current route materializes every kind and moves arrays to operations. The same non-LLM output shape is not preserved. |
| GET exposes frozen Claude context/maxOutput | Current GET uses scoped snapshot/lookup; existing real-info test uses an operator thinking range, not this exact source fixture. |

**Disposition — unresolved acceptance/contract gap.** Runtime metadata is present, but legacy array location, non-LLM preservation, arbitrary override projection and context precedence differ. Root/model owners must accept these specific adaptations or assign a separate fix and fixture reconciliation. The old presentation-only NA remains rejected; no duplicate route is needed.

## Row 936 — 9router #2824

Primary row: [0926–0950.md:17](9router-freeze-pr-dispositions-0926-0950.md). Base `79918c7830695bbca4a45c9fea4a42c3e9fd73d1`; head `f39e8ee4d115b34275683a9fde6e723e17385b14`. [Exact source comparison](https://github.com/decolua/9router/compare/79918c7830695bbca4a45c9fea4a42c3e9fd73d1...f39e8ee4d115b34275683a9fde6e723e17385b14).

The complete four-path source diff registers `ollamaLocal`, uses resolved host with trailing-slash stripping plus `/v1/embeddings`, no auth, forwards input and truthy `encoding_format`, coerces positive finite dimensions with `Number`, and passes OpenAI response through unchanged. Registry adds three embedding models (`embeddinggemma`, `nomic-embed-text`, `bge-m3`), embedding service kind and config; embeddingsCore tests cover default, custom and trailing-slash hosts.

Current [ollama-local.js:7, :12 and :19](../../../open-sse/handlers/embeddingProviders/ollama-local.js) instead uses resolved `/api/embed`, optional bearer auth, numeric-only positive finite dimensions and normalizes native arrays/prompt token counts. It omits `encoding_format` entirely; dimensions `"256"` are forwarded as 256 upstream but omitted downstream. These are observed source differences, not live-provider failures. [ollama-local-embeddings-adapter.test.js:47, :108 and :126](../../../tests/unit/ollama-local-embeddings-adapter.test.js) checks native normalization, numeric dimensions and host suffix resolution; its auth/array/error fixtures cover additional local behavior. [ollama-local-embedding-modality.test.js:42 and :166](../../../tests/unit/ollama-local-embedding-modality.test.js) checks live-catalog-shaped mocked discovery and explicit bge-m3 classification. “Live” in that fixture title is mocked discovery, not an actual provider run. Registry presence alone is not parity.

**Disposition — unresolved concrete request-contract/acceptance gap.** Existing native adapter must be reused. Root must decide encoding_format/base64 behavior and numeric-string dimensions, then reconcile default/custom/trailing host and catalog/service-kind fixtures with the native endpoint adaptation. `/api/embed` normalization is an implementation difference, not sufficient justification for NA or a complete port claim.

## Row 945 — 9router #2798

Primary row: [0926–0950.md:26](9router-freeze-pr-dispositions-0926-0950.md). Base `79918c7830695bbca4a45c9fea4a42c3e9fd73d1`; head `6584cf35436c8b6ad225bcc04e06d4d4436384ad`. [Exact source comparison](https://github.com/decolua/9router/compare/79918c7830695bbca4a45c9fea4a42c3e9fd73d1...6584cf35436c8b6ad225bcc04e06d4d4436384ad).

The complete single-file diff changes the runtime relay probe default from 10,000 to 30,000 ms, target from httpbin to `https://api.ipify.org`, and path from `/get` to `/?format=json`. Current [proxy-pools test route.js:17, :29, :32 and :80](../../../src/app/api/proxy-pools/[id]/test/route.js) has all three source values, schedules controller abort, forwards its signal through guarded fetch, clears its timer and is called by POST for relay pools, with added secret and URL guards. Existing relay/strict-proxy tests inspected by bounded target/timeout searches did not provide the exact POST target/path plus 30-second abort receipt requested by the primary report.

**Disposition — unresolved behavioral receipt only; source values already present.** Preserve the prior requirement: find an existing exact offline POST/abort receipt or have root authorize that focused proof separately. Do not change the runtime route or classify this runtime probe as test-only NA. No live relay was contacted.

## Complete source inventories

Each path below was accounted for in the logical scopes above. Candidate-only names are plain references inside the exact comparison; they are not links to nonexistent local files. Hashes identify the reused/recovered diff bytes and are inspection identifiers, not CI or runtime attestations.

### #3205: 19 paths, 50313 bytes

SHA-256 `505c33792ac9bbbe936dcad058af1c9a46f42746f7c906aac3ca1d835a13ccd5`.

- `open-sse/config/errorConfig.js`
- `open-sse/services/accountFallback.js`
- `src/app/(dashboard)/dashboard/endpoint/EndpointPageClient.js`
- `src/app/(dashboard)/dashboard/providers/[id]/page.js`
- `src/app/api/keys/[id]/route.js`
- `src/app/api/keys/route.js`
- `src/lib/db/index.js`
- `src/lib/db/migrations/002-api-key-controls.js`
- `src/lib/db/migrations/index.js`
- `src/lib/db/repos/apiKeysRepo.js`
- `src/lib/db/repos/settingsRepo.js`
- `src/lib/db/repos/usageRepo.js`
- `src/lib/db/schema.js`
- `src/shared/constants/providers.js`
- `src/sse/handlers/chat.js`
- `src/sse/services/auth.js`
- `src/sse/services/keyPolicy.js`
- `src/sse/services/rpmLimiter.js`
- `tests/unit/rpmLimiter.test.js`

### #3203: 8 paths, 25528 bytes

SHA-256 `ca203935e48268baeace396577edda9cd9dbc490a5e996ece5caab2498368ab6`.

- `open-sse/config/errorConfig.js`
- `open-sse/services/accountFallback.js`
- `src/app/(dashboard)/dashboard/providers/[id]/page.js`
- `src/lib/db/repos/settingsRepo.js`
- `src/shared/constants/providers.js`
- `src/sse/services/auth.js`
- `src/sse/services/rpmLimiter.js`
- `tests/unit/rpmLimiter.test.js`

### #2847: 2 paths, 4789 bytes

SHA-256 `dc3c890fa8c8cdb84cb98454786198d811e540b5925fd505ec6a90fb7d9da100`.

- `src/app/api/v1/models/info/route.js`
- `tests/unit/models-info-capabilities.test.js`

### #2824: 4 paths, 4780 bytes

SHA-256 `1565a5a9d00709f27238cd06e0b92962d48bd985d859f30d6088b8292d279280`.

- `open-sse/handlers/embeddingProviders/index.js`
- `open-sse/handlers/embeddingProviders/ollamaLocal.js`
- `open-sse/providers/registry/ollama-local.js`
- `tests/unit/embeddingsCore.test.js`

### #2798: 1 paths, 1089 bytes

SHA-256 `f588de7dbc798a42678c71ef610fc3aa1bbb67a9c7cc035a02d30a04f8049427`.

- `src/app/api/proxy-pools/[id]/test/route.js`

## Validation

Validation is documentation-only under the owner reduced contract. No product/test files, baseline, provider data, secrets, registration, issues, PRs, public comments or merge state were changed, and no branch switch occurred. This commit contains only this report. Review lane retains merge lock and OmniRoute implementation ownership.

The exact authorized isolated docs command was:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'umask 077
p=$(mktemp -d /var/tmp/dd-stream-boundary.XXXXXXXX) || exit 1
trap '\''rm -rf -- "$p"'\'' EXIT
mkdir -p "$p/home" "$p/data" "$p/tmp" "$p/cache" || exit 1
env -i PATH="$PATH" HOME="$p/home" DATA_DIR="$p/data" TMPDIR="$p/tmp" XDG_CACHE_HOME="$p/cache" LANG=C.UTF-8 CI=true timeout 300 node scripts/check-docs.mjs'
```

Result: exit 0, `Documentation integrity checks passed.` `git diff --check` also passed. An offline link scan verified that every local Markdown destination exists and every visible cited line is within its file. These checks validate the report only and do not close any behavior gap.
