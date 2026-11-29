# OmniRoute #20103 Moonshot region probe scope

Status: read-only source comparison. Documentation-only report. No product code, tests, CI, dependencies, provider calls, or key validation were run or changed. This report makes no global parity claim and no completed-port claim. The Moonshot region probe is recorded as a verified gap that is not claimed here. Shared validation and probe ownership stays with the Auth lane.

## Pins

| Item | Value | Evidence |
|---|---|---|
| Upstream PR | [cheaper-inference/OmniRoute#20103](https://github.com/cheaper-inference/OmniRoute/pull/20103), open, base `release/v3.8.55`, not draft | `gh pr view 20103 --json headRefOid,state`, read at run time |
| Live source head | `3a17f7e908308a217887a7617c2c793b95ea83c0` (updated 2026-11-27T17:08:15Z) | Same `gh` read. Matches the census head in [2026-11-27-provider-incremental-census.md](2026-11-27-provider-incremental-census.md), row 3 |
| Earlier recorded head | `f86e7cab9978aacc4f33005534a43b5509798c8f` | [open-prs-nov25-24-port-3.md](open-prs-nov25-24-port-3.md), section "#20103 members other than the Azure check" |
| Live PR diff at pin | 46 files, +1918/-164. Includes `src/lib/providers/validation/moonshotRegionProbe.ts` and the wrapper change in `src/lib/providers/validation.ts` | `gh pr diff 20103` |
| Local checkout | branch `orq/tp5znk/omni-20103-moonshot-probe-scope-a1`, HEAD `003cd48cf3e` | `git rev-parse --short HEAD` |
| Auth-asserted integration | `34171a4e7791a17fa442d0867aac4fe0e66adbf2` | Not present in this clone. Fetch by object id was refused by the remote. Recorded only as Auth's claim, not verified here |

## Upstream slice exists in the bundle

The Moonshot slice is present in the PR at both pins. Blob ids were read with `gh api repos/cheaper-inference/OmniRoute/contents/<path>?ref=<sha>`.

| Upstream path | Blob at `f86e7cab` | Blob at `3a17f7e` | Result |
|---|---|---|---|
| `src/lib/providers/validation/moonshotRegionProbe.ts` | `9d19492c…` | `9d19492c…` | identical |
| `src/lib/providers/validation.ts` | `f444eb38…` | `f444eb38…` | identical |
| `tests/unit/moonshot-region-probe.test.ts` | `701a501f…` | `701a501f…` | identical |
| `changelog.d/features/20103-moonshot-region-probe.md` | `b14cbe3c…` | `b14cbe3c…` | identical |
| `docs/reference/ENVIRONMENT.md` | `49243d61…` | `373d2562…` | differs. The `MOONSHOT_REGION_PROBE` row is present at both pins. The rest of the file was not diffed because the flag row is the only Moonshot-specific content |

Behavior of the upstream slice, from the module and tests at the live head:

- Gated by `MOONSHOT_REGION_PROBE`. Default off. Enabled only by `1`, `true`, `yes`, or `on`.
- Applies only when the provider is `moonshot`.
- After the default host `api.moonshot.ai` rejects the key, it retries the single entry in `REGION_BASE_URLS`, `https://api.moonshot.cn/v1`.
- The rejection test is a 401/403-style key rejection on the error text. A 5xx or network error does not trigger the retry.
- If the CN host accepts, the returned result carries `providerSpecificData.baseUrl` set to the CN base URL. A custom `baseUrl` supplied by the caller is never rewritten.
- `validateProviderApiKey` in `validation.ts` wraps `validateProviderApiKeyOnce` and calls `probeMoonshotRegions`.

Upstream tests at the same pin cover six cases: CN accepted with its base URL returned; default host accepted with no second host tried; no host accepted, still invalid; flag off, no second host; custom base URL left alone; non-moonshot providers not probed; 5xx on default host does not probe.

Not established: whether upstream's generic moonshot path in `validateProviderApiKeyOnce`, which has no moonshot-specific branch, honors `providerSpecificData.baseUrl`. The trace was not completed past line 260 of the upstream file.

## Local comparison

Checked with `test -e` and `grep`. None of these hits was edited.

- `src/lib/providers/validation.ts` is absent locally. So is `src/lib/providers/validation/moonshotRegionProbe.ts`. So is `tests/unit/moonshot-region-probe.test.ts`. So is `changelog.d/features/20103-moonshot-region-probe.md`.
- `MOONSHOT_REGION_PROBE` has zero matches in `src`, `open-sse`, `tests`, `docs`, or `internal`.
- `api.moonshot.cn` has zero matches in `src`, `open-sse`, `tests`, or `docs`. The only `moonshot.cn` text in `internal` is an unrelated static-asset URL in `internal/docs/provider-expansion-audit.json`.
- Kimi validation on the route: [route.js](../../../src/app/api/providers/validate/route.js) case `"kimi"` makes one GET to `providerInfo.modelsFetcher.url` with the bearer key and sets `isValid = res.ok`. That fetcher is `https://api.moonshot.ai/v1/models` ([kimi.js](../../../open-sse/providers/registry/kimi.js), `modelsFetcher`). It is a non-billable authenticated read. There is no CN host and no `baseUrl` persistence.
- Registry probe: [providerProbe.js](../../../src/lib/providerProbe.js), `buildRegistryProviderProbe` and `probeRegistryProvider`. For `kimi` it uses `cfg.baseUrl` from the registry, `https://api.moonshot.ai/anthropic/v1/messages`. `providerSpecificData.baseUrl` is not read for kimi. Only the cerebrium and `{accountId}` placeholder paths read it. Probe shape by code reading: a GET to the messages URL, where 401/403 is invalid and 2xx is valid. On any other non-5xx status it falls back to a POST one-token chat request with `max_tokens: 1`, which is inference and therefore billable. This was not executed.
- Platform key routing on `api.moonshot.ai` is already present. See [1072-nov25-port-5844.md](1072-nov25-port-5844.md) and [moonshot-provider.test.js](../../../tests/unit/moonshot-provider.test.js).

## Prior dispositions

- [open-prs-nov25-24-port-3.md](open-prs-nov25-24-port-3.md), line 18: Moonshot region probe, "not applicable. New opt-in upstream feature." The recorded fact was that `src/lib/providers/validation/moonshotRegionProbe.ts` is absent locally. That local-absence fact is still true. The upstream bytes were already identical at `f86e7cab`, so nothing in the slice supersedes the recorded disposition.
- [2026-11-27-provider-incremental-census.md](2026-11-27-provider-incremental-census.md), row 3 and work order 3: split #20103 into per-provider slices, including the Moonshot region probe, before any claim.
- Sibling lanes `omni-20103-bedrock-iam`, `omni-20103-elevenlabs-scribe`, and `omni-20103-vertex-embeddings` carry the same "not applicable" row. None of them claims the Moonshot probe.

## Dispositions

| Item | Disposition | Basis |
|---|---|---|
| Moonshot platform key routing on `api.moonshot.ai` | Already present | Local kimi registry and [1072-nov25-port-5844.md](1072-nov25-port-5844.md) |
| Default-host Kimi validation via GET models | Already present | Local route case `"kimi"` |
| Opt-in CN re-validation on 401/403 with saved `baseUrl`, plus `MOONSHOT_REGION_PROBE` | Verified gap, not claimed. Behavior absent locally. Default off upstream | Upstream blobs above; zero local matches |
| Prior "not applicable" disposition | Retained as the scope decision. Not superseded | No delta in the slice between pins |
| Whether upstream's generic moonshot path honors `providerSpecificData.baseUrl` | Unresolved | Trace not completed |
| Auth's private integration `34171a4e…`, and whether it holds a source-specific Moonshot probe claim | Unresolved, Auth-asserted only | Object not in this clone |
| Whether `api.moonshot.cn` is an intended product target | Unresolved. Product and security decision | Not established by source |
| `docs/reference/ENVIRONMENT.md` differences beyond the flag row | Unresolved, not analyzed | Flag row present at both pins |

## Ownership and overlap

- Shared validation and probe code is [providerProbe.js](../../../src/lib/providerProbe.js) and the validate route. Auth owns probes and registration. No edit is made or proposed here.
- No current lane claims the Moonshot region probe in this repo's records. Sibling `omni-20103` lanes only record the same not-applicable row.
- Auth's integration `34171a4e…` is unverified here. Any claim it holds must be confirmed by Auth.

## Proposed future offline tests

Only for the verified gap above. Not implemented. Prerequisites:

1. Auth approves the change to shared validation and probe code.
2. A product decision to support the CN host.
3. A security review of the new outbound host under the existing SSRF guard in `providerProbe.js`.
4. A matching `docs/reference/ENVIRONMENT.md` row, because behavior changes need a doc update.
5. Fetch stubs only. No real key and no network.

Proposed file: `tests/unit/moonshot-region-probe-omni-20103.test.js`, with these cases:

- `moonshot-region-cn-accepted-returns-base-url`
- `moonshot-region-default-host-accepted-skips-cn`
- `moonshot-region-no-host-accepts-stays-invalid`
- `moonshot-region-flag-off-by-default`
- `moonshot-region-custom-base-url-not-rewritten`
- `moonshot-region-non-moonshot-not-probed`
- `moonshot-region-5xx-does-not-probe`

The cases target the local validate route and registry probe. The upstream file names do not map to local paths.

## Checks

Run by the contract in the isolated environment:

- `test -s internal/docs/port-reports/omni-20103-moonshot-probe-scope.md && timeout 300 node scripts/check-docs.mjs && git diff --check`
