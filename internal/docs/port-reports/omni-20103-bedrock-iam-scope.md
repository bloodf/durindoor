# OmniRoute #20103 Bedrock IAM scope, November 27, 2026

Status: read-only source comparison. No product, test, CI, or script changes. No credentials, live AWS calls, provider probes, or inference were used. This report covers only the Bedrock IAM, auth signing, credential field, region/service binding, and existing local executor surface of [cheaper-inference/OmniRoute #20103](https://github.com/cheaper-inference/OmniRoute/pull/20103). It makes no global parity claim and no completed-port claim for #20103.

## Pins and drift

| Item | Pin |
| --- | --- |
| Upstream PR | cheaper-inference/OmniRoute [#20103](https://github.com/cheaper-inference/OmniRoute/pull/20103), state open, base `release/v3.8.55` |
| Upstream head compared | `3a17f7e908308a217887a7617c2c793b95ea83c0` (live check, updated 2026-11-27T17:08:15Z) |
| Earlier recorded head | `f86e7cab9978aacc4f33005534a43b5509798c8f` ([open-prs-nov25-24.md](open-prs-nov25-24.md), [open-prs-nov25-24-port-3.md](open-prs-nov25-24-port-3.md)) |
| Census head | `3a17f7e90830`, recorded as changed head in [2026-11-27-provider-incremental-census.md](2026-11-27-provider-incremental-census.md) row 3 |
| Local checkout | branch `orq/tp5znk/omni-20103-bedrock-iam-scope-a1`, base commit `003cd48cf3e` at worktree start |

Drift: the head moved from the recorded `f86e7cab…` to `3a17f7e9…`. The changed file list (46 files) is larger than the Bedrock scope. This report reads only the Bedrock and auth-adjacent files listed below. The changed Bedrock-relevant upstream files at `3a17f7e9…` are:

- `open-sse/config/bedrock.ts` (+29)
- `open-sse/executors/bedrock.ts` (+21/-5)
- `open-sse/services/bedrock.ts` (+31/-9)
- `src/shared/validation/schemas/provider.ts` (+19; Azure endpoint check, not Bedrock)
- `tests/unit/bedrock-iam-static-keys.test.ts` (+120, new)
- `changelog.d/features/20103-bedrock-iam-static-keys.md` (+1)

The upstream `open-sse/utils/awsSigV4.ts` is imported by `open-sse/services/bedrock.ts` at this head. The upstream Vertex and Moonshot changes are out of scope here.

Recorded dispositions reviewed first: [open-prs-nov25-24-port-3.md](open-prs-nov25-24-port-3.md) marks Bedrock IAM static keys as "already present" for the earlier head, and [2026-11-27-provider-incremental-census.md](2026-11-27-provider-incremental-census.md) row 3 and its work order 3 call for a per-provider split of #20103 before any claim. [omniroute-open-prs-1073.md](../omniroute-open-prs-1073.md) marks the PR as "maybe" with the note that Bedrock IAM may duplicate the AWS SSO and static-key port. The earlier "already present" disposition stays authoritative for runtime credential selection. The head delta below is evaluated against it.

## Upstream IAM surface at `3a17f7e9…`

- Credential selection: a connection is IAM when `providerSpecificData.awsAccessKeyId` is non-empty. The secret is the connection `apiKey`. The session token is `providerSpecificData.awsSessionToken`, which is plaintext (`open-sse/config/bedrock.ts`, `getBedrockIamKeys`).
- Runtime client: `createClient` passes `credentials: iam` to `BedrockRuntimeClient` and omits the bearer `token`. The client cache key adds the key id and session token to the secret fingerprint (`open-sse/executors/bedrock.ts`).
- Logged header: `buildHeaders` labels IAM connections `AWS4-HMAC-SHA256 ***`, otherwise `Bearer ***`.
- Model discovery: `discoverBedrockNativeModels` in `open-sse/services/bedrock.ts` signs the control-plane foundation-model and inference-profile requests with SigV4 for IAM connections, using `service: "bedrock"` and the resolved region.
- Test names in `tests/unit/bedrock-iam-static-keys.test.ts` cover runtime static-key signing, optional session token, bearer fallback without the key id, the logged header label, SigV4 discovery, secret non-leak in signed headers, and client cache separation by key id.

## Local surface

- Credential modes: `detectBedrockCredentialMode` in [open-sse/shared/awsCredentials.js](../../../open-sse/shared/awsCredentials.js) returns profile, static, or API key. Static mode is selected by `providerSpecificData.accessKeyId`. The secret is the connection `apiKey`. The session token is read only from the top-level encrypted `credentials.sessionToken`, and plaintext `providerSpecificData` is never read for it. A profile wins over static keys. Profile mode uses `fromIni` directly, not the default chain.
- Runtime client: `BedrockExecutor.createClient` in [open-sse/executors/bedrock.js](../../../open-sse/executors/bedrock.js) builds a new `BedrockRuntimeClient` per call with `region: resolveBedrockRegion(providerSpecificData)` and `...buildBedrockClientAuth(credentials)`. It keeps no client cache, so the upstream cache-key concern does not arise here.
- Logged header: `buildHeaders` in the same file returns `Bearer ***` whenever `credentials.apiKey` is set. For static mode that key is the AWS secret, so the logged header claims a bearer token.
- Route surface: [src/lib/providerRouteHandlers.js](../../../src/lib/providerRouteHandlers.js) uses `checkBedrockProfileInput`, refuses profile binding for non-operator requests, and lifts a nested `providerSpecificData.sessionToken` into the encrypted field. [src/app/api/providers/validate/route.js](../../../src/app/api/providers/validate/route.js) also references the same credential helper.
- Tests: [tests/unit/bedrock-aws-credentials.test.js](../../../tests/unit/bedrock-aws-credentials.test.js) covers mode selection, static key pairs, `ASIA` session-token requirement, profile validation, 401 tagging, no secret in error messages, profile-mode client construction, SDK credential-failure mapping, and the top-level-only session token rule. No test covers the logged `buildHeaders` output for static mode.
- Native model discovery: no Bedrock control-plane discovery module exists locally. `buildBedrockNativeModelsUrl`, `buildBedrockNativeInferenceProfilesUrl`, `discoverBedrockNative*`, and `buildBedrockNativeHeaders` have no matches under `src/`, `open-sse/`, or `tests/`. `open-sse/config/bedrock.js` only re-exports region, URL-for-converse, credential mode, and profile pattern helpers from [open-sse/providers/registry/bedrock.js](../../../open-sse/providers/registry/bedrock.js).

## Disposition per item

| Item | Disposition | Evidence |
| --- | --- | --- |
| Static AWS key pair for runtime requests (secret in `apiKey`, key id in `providerSpecificData`) | **Already present** (behavior). Field name differs. | Local `accessKeyId` in `providerSpecificData` vs upstream `awsAccessKeyId`. [open-sse/shared/awsCredentials.js](../../../open-sse/shared/awsCredentials.js), tests in [bedrock-aws-credentials.test.js](../../../tests/unit/bedrock-aws-credentials.test.js). |
| Optional session token for temporary keys | **Already present, stricter.** | Local reads the session token only from the encrypted top-level field and rejects `ASIA…` keys without one. Upstream reads `providerSpecificData.awsSessionToken` (plaintext). The local rule is intentional and must not be changed to match upstream. |
| Profile-mode credential resolution (local-only feature here) | **Present locally, absent upstream in this head.** | Upstream `#20103` diff does not add profile mode; it is local work. Not a gap. |
| Runtime SDK signing with static keys (no bearer token) | **Already present.** | `buildBedrockClientAuth` returns `{ credentials }` for static mode and no `token`. Upstream `createClient` at this head produces the same shape. |
| Region and service binding for runtime | **Already present.** | Local `region` from `resolveBedrockRegion(providerSpecificData)` on the client config. Upstream uses the same resolver. Service is implicit in the SDK client. |
| Client cache keyed by key id and session token | **Not applicable.** | Local `createClient` does not cache clients. |
| Logged request header says `AWS4-HMAC-SHA256` for IAM connections | **Verified gap (diagnostic only).** | Local `buildHeaders` returns `Bearer ***` when `apiKey` is set, which is always true for static mode. Upstream test "the logged request header does not claim a bearer token" at this head covers the difference. No local test covers static-mode header output. The delta is in logging, not in signing. |
| SigV4 control-plane model discovery (`services/bedrock.ts`) | **Not applicable locally; absent surface.** | No local Bedrock discovery code exists (see Local surface). Whether discovery is wanted is unresolved. |
| `open-sse/utils/awsSigV4.ts` signing helper | **Not applicable locally.** | Required only by the discovery path above. No local equivalent. |
| Azure endpoint required at create (`provider.ts`) | **Out of this scope.** | Recorded in [open-prs-nov25-24-port-3.md](open-prs-nov25-24-port-3.md) as ported. |
| Native `bedrock-embedding` unit `c1b8ba77aa877b6bc938bb025af9095020f5ffb9` | **Not evidence.** | Per brief, unit-gated private and unregistered. No path or string matching it was found in `internal/docs`, `src`, `open-sse`, or `tests`. It does not prove full IAM or #20103 parity. |
| Private integration `34171a4e7791a17fa442d0867aac4fe0e66adbf2` | **Not evidence.** | Per brief, unqualified and unpublished. Not inspected. |

## Auth staging and overlap (auth2034 lane)

- Credential capture, profile binding, validation probe, and registration in `providerRouteHandlers.js` and `validate/route.js` are auth-lane work. This report does not change them.
- Upstream adds a plaintext `awsSessionToken` and a different key-id field. A future IAM-compat unit that accepts upstream field names would touch credential capture and the validation probe. That is auth-owned and must not be claimed from this report.
- Whether the auth lane has staged any Bedrock IAM field changes cannot be confirmed from this checkout. The private integration and the `c1b8ba77…` unit are not readable here. Auth staging is therefore recorded as unresolved, not as absent and not as complete.
- The brief asked not to infer absent staging without code inspection. This checkout shows no staged or claimed Bedrock IAM work outside the files above.

## Unresolved

1. Whether discovery must be added. Upstream SigV4 discovery has no local target. Decision belongs to the owner of Bedrock model listing, which is not identified in this checkout.
2. Whether upstream field names (`awsAccessKeyId`, plaintext `awsSessionToken`) must be accepted for compatibility. The local design rejects plaintext session tokens on purpose. Adopting upstream names is a security and auth decision, and it is auth-owned.
3. Whether the auth lane's private staging already covers the static-mode header label.

## Proposed future offline fixtures (only confirmed gap)

Only the logged-header delta is a confirmed missing behavior. Proposed name, not created here:

- `tests/unit/bedrock-static-header-label-omni-20103.test.js`: static-mode connection (`providerSpecificData.accessKeyId`, secret in `apiKey`) must produce a logged header that does not claim `Bearer`. Offline, no AWS call, no real key material; use placeholder values.

Prerequisites: the auth lane confirms it does not own `buildHeaders` output; the label text is chosen to match the SigV4 scheme name; no change to the static-key signing path.

No fixture is proposed for SigV4 discovery, `awsSigV4`, `awsAccessKeyId`, or plaintext session tokens. Those depend on unresolved decisions above and on auth-owned credential handling.

## Not claimed

- No global parity claim.
- No completed-port claim for OmniRoute #20103.
- No claim that Bedrock IAM is fully ported. Runtime static keys are present; discovery and header label are not closed.
- No claim about the private `34171a4e…` integration or the `c1b8ba77…` unit.

## Superseding correction — November 27, 2026

The upstream pins and earlier local observations above are preserved. “Not applicable locally; absent surface” for SigV4 model discovery is superseded: missing local implementation alone does not establish NA. Record source-scope verification as **pending / auth-owned** and retain the exact static evidence that the upstream head contains SigV4 control-plane model and inference-profile discovery bound to the resolved region and `bedrock` service. Do not infer private auth staging is absent because its commits are unreadable.

The logged `Bearer ***` diagnostic-header discrepancy above is static code evidence only. No runtime reproduction was performed, so do not describe it as reproduced. No new product or security contract is adopted.
