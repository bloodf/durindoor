# Bedrock discovery prerequisite research

Status: **public seam wired on 2026-12-03; see "Public integration" at the end.**
The sections before that one are the earlier research record and describe the
tree before the wiring. Its status then was: **RESEARCH COMPLETE; no activation
or completed CODE claim.** This report
describes the immutable input `0d4536d3fc125ba8eccd02d62d60fcc0b1e9fe06` as
present in this worktree (the checkout itself is `dafa780c7fcef0b616ad89af9ea0d42c173a46ce`).
The private SigV4 discovery implementation is already in that input. The open
question is its public integration and acceptance, not whether discovery code
exists. No provider request, OAuth flow, browser or fetched code execution was
performed.

## Source lineage and evidence

| Subject | Pin and evidence | Finding |
| --- | --- | --- |
| Native Bedrock discovery source | OmniRoute (`cheaper-inference/OmniRoute`), MIT, commit `3a17f7e908308a217887a7617c2c793b95ea83c0`; source files `open-sse/services/bedrock.ts` (`discoverBedrockNativeModels`) and `open-sse/config/bedrock.ts` (`normalizeBedrockDiscoveredModels`, URL and auth helpers). The exact pin is recorded in `native-bedrock-discovery/manifest.json` and source headers. | The source uses bearer auth or locally signed static IAM keys; no profile mode. Its discovery calls are described below. Primary snapshots: [services/bedrock.ts at pin](https://raw.githubusercontent.com/cheaper-inference/OmniRoute/3a17f7e908308a217887a7617c2c793b95ea83c0/open-sse/services/bedrock.ts), [config/bedrock.ts at pin](https://raw.githubusercontent.com/cheaper-inference/OmniRoute/3a17f7e908308a217887a7617c2c793b95ea83c0/open-sse/config/bedrock.ts). |
| Bedrock embedding comparison | The local `native-bedrock-embedding/registration.json` names OmniRoute `c71f0065a7efe9230ec23b96a12253b050c4d7ad`; `auth-parity-2034.json` and local discovery source instead record `3a17f7e908308a217887a7617c2c793b95ea83c0`. The discovery manifest separately and explicitly pins the SigV4 discovery port to `3a17f7e…`. | These are distinct records with conflicting local embedding lineage. Do not silently make `c71f…` the discovery source pin. The public `c71f…` `handlers/embeddings.ts` is an embedding implementation, not evidence of a separate SigV4 discovery contract: [embeddings.ts at c71f pin](https://raw.githubusercontent.com/cheaper-inference/OmniRoute/c71f0065a7efe9230ec23b96a12253b050c4d7ad/open-sse/handlers/embeddings.ts). |
| MaxAI session work | The staged MaxAI session README and `stage-maxai-session-refresh-2034.md` provide per-file upstream SHAs for credentials, refresh, signing, protocol and login, while the surrounding report describes a frozen comparison. No single immutable source commit for the whole MaxAI session unit is declared in the inspected local metadata. | Provenance is file-level and mixed, not one commit-level pin. It is unrelated to Bedrock and provides no Bedrock source evidence. Keep that distinction; do not invent a consolidated MaxAI pin. |

The OmniRoute source calls `GET https://bedrock.<region>.amazonaws.com/foundation-models?byOutputModality=TEXT`, then pages `GET /inference-profiles?maxResults=100&typeEquals=SYSTEM_DEFINED` until no token. Static keys sign service `bedrock` with SigV4; otherwise the API key is `Authorization: Bearer …`. Foundation-list failure is fatal. Inference-profile auth failure is fatal, while other profile errors become warnings and foundation results are retained. The source has no page, token-length, body-size, redirect, cancellation or deadline cap in these functions; pagination continues while a token exists. Source error objects retain URL/body and source response parsing reads full text. These are source facts, not recommended safety semantics.

The private DurinDoor port intentionally differs. Its actual code is
[`index.js`](../../../open-sse/services/providerParity/native-bedrock-discovery/index.js)
and [`normalize.js`](../../../open-sse/services/providerParity/native-bedrock-discovery/normalize.js).
`index.js:257-389` makes the two read-only control-plane SDK calls, fixes the
regional control-plane origin, and returns normalized models plus warnings. It
uses the AWS `BedrockClient`, SDK auth and serializer. Static IAM and bearer
identities are mutually guarded (`index.js:291-327`); static session material
comes from the existing encrypted top-level `sessionToken` contract, not the
source's provider-specific plaintext `awsSessionToken`. Profile credentials
are a local extension through the existing `fromIni` helper, allowed only when
the selected action route is direct. The source has no profile mode.

Local action transport has one total 30-second default / 60-second maximum,
caller abort, 2 MiB response bound, exact origin check, manual redirects and
one SDK attempt (`index.js:38-42, 130-197, 329-389`). Profile resolution has a
separate SDK/process/network boundary: the deadline bounds caller wait but
cannot cancel those processes or guarantee their selected proxy, body cap or
transport (`index.js:257-265, 381-382`; correction report
`internal/docs/port-reports/fix-bedrock-discovery-profile-boundary-2034.md`).
The profile mode therefore refuses effective proxy, relay and strict routes
before resolving credentials. Static and bearer action calls use the selected
proxy-aware transport. There is no quota dispatch ticket or replay: the calls
are read-only list operations, and the local SDK client is configured for one
attempt. A successful response does not prove account IAM permissions.

Local pagination is at most ten 100-item profile pages, with tokens limited to
4096 characters and duplicates rejected (`index.js:237-255`). Invalid or
missing list shapes fail closed. Profile auth/refusal/abort/timeout failures
are fatal; other profile failures become sanitized warnings. Errors are
redacted into fixed categories (`index.js:57-69, 201-231`). Normalization
validates identifiers and rows, sorts and de-duplicates, and does not invent
token limits/prices or profile streaming support (`normalize.js:15-23,
57-83, 95-139`). Tests described in `internal/docs/port-reports/2034-bedrock-sigv4-discovery.md`
used mocked network and profile resolver; they are not captured AWS/provider
proof and no independent SigV4 oracle or live permissions were established.

## Local wiring and auth-owned prerequisite

At the supplied base, the SigV4 discovery manifest says `staged-unregistered`,
with empty `publicImports` and `registryEntries` and `uiActivation: false`.
Bounded symbol/text search found no production import or caller of
`discoverBedrockModels`; the only named invocation evidence is its private
unit test. Thus the private helper is not demonstrated as reachable through a
public catalog or provider-model route.

There is an existing equivalent only for a narrower contract:
`native-bedrock-embedding/discovery.js:9-52` performs bearer-only discovery,
filters discoveries through the embedding allowlist, and never widens that
execution allowlist. Its adapter is imported for `bedrock` and `br` in
`open-sse/handlers/embeddingProviders/index.js:12,43-44`. It explicitly rejects
IAM/profile credentials (`native-bedrock-embedding/http.js:22-33`) and cannot
replace the separate SigV4 model catalog discovery. Registration metadata
describes the embedding models route as a possible caller, not proof that its
public caller invokes this separate helper.

The concrete local auth-owned target is recorded as `auth native14` in the
discovery manifest and handoff (`internal/docs/port-reports/2034-bedrock-discovery-handoff.json:76-82`).
Related registration evidence says the owner must preserve canonical provider
identity/aliases and existing service kinds and make catalog/discovery changes
at the handler, catalog and docs seams; see
`internal/docs/port-reports/native-vertex-embedding-2034.md:127-128` for the
explicit registration-owner contract and the Bedrock embedding
`registration.json` integration targets. For Bedrock specifically, the
minimum prerequisite is to keep `bedrock` identity and `br` alias behavior,
preserve existing LLM service kind and current bearer/static/profile credential
semantics, add only the intended discovery/catalog route, and never turn a
discovered ID into an executable model automatically. Public path, response
shape, error behavior, and exact registration set still require the auth owner
to confirm against its active native14 contract: no native14 implementation or
approval artifact is present in the inspected base. Do not treat the phrase
“auth native14” as proof that the work has shipped or is approved.

## Compatibility boundaries and unresolved facts

- AWS control-plane list operations and runtime invocation are separate
  origins/services. Discovery does not invoke a model, establish runtime
  reachability, infer billing, or grant IAM permissions.
- Bearer API key, static IAM key pair, and named profile are different identity
  modes. Never reinterpret a secret access key as a bearer token or infer a
  profile from a missing token. Embedding discovery currently supports bearer
  only; the private catalog discovery supports all three under its documented
  constraints.
- Discovery must be descriptive. It must not broaden embedding execution's
  known-model allowlist or activate any model. Discovered profile IDs are not
  proof that runtime invocation is permitted.
- No actual public route/caller for `discoverBedrockModels` was found. The
  precise remaining integration unknown is the native14-owned catalog route
  signature and caller lifecycle (including credential selection, route
  visibility and error mapping), not the private helper's transport contract.
- The local embedding registration source pin (`c71f…`) conflicts with the
  embedding auth parity pin (`3a17f…`). Resolve only if that embedding lineage
  affects the selected integration; it does not change the explicit discovery
  manifest pin.
- MaxAI's file-level provenance is not a Bedrock dependency and is not
  reducible to one upstream SHA from current local evidence.
- No live AWS docs/account access was performed. The exact AWS API behavior,
  account-specific IAM authorization, current region/model visibility, and
  external control-plane response guarantees remain unverified here.

## Smallest genuine CODE successor

The discovery implementation itself is already present, so do not author a
second discovery client. After the native14 coordinator supplies the required
path/contract ACK, the smallest possible successor is one bounded public
catalog/discovery integration unit:

1. The exact auth-owned route/catalog registration file(s) that connect the
   existing `discoverBedrockModels` export to a user-visible catalog, preserving
   current provider identity, aliases, service kinds and credential selection.
2. The exact physical unit test file(s) changed with those registration
   seam(s), using mocked SDK/network and existing private contract fixtures;
   tests must assert no activation/replay and preserve bearer/static/profile
   boundaries. Do not replay unchanged broad suites.
3. A short update to the owning provider/route documentation describing the
   public discovery behavior and its limits.

The exact route file and response contract cannot be named safely until the
native14 owner ACKs its active path and the public compatibility contract.
If that owner confirms an existing equivalent is already wired, the successor
write set is empty. Until then the private code is a prerequisite candidate,
not public functionality. No code or tests are changed by this research task.

## Public integration (2026-12-03)

The owner acknowledged the paths for one integration unit. The "auth native14"
label named a legacy prerequisite, resolved by the existing helper and a real
caller seam; there is no active native14 owner.

Wired:

- `fetchConnectionModels` has a `bedrock` branch that calls
  `discoverBedrockModels` with the selected connection, its resolved proxy
  configuration and the caller's signal. `GET /api/providers/[id]/models` serves
  it as `{ provider, connectionId, models, source, warning? }`; failures are
  `{ error, code }` with the helper's status. `region` and `mode` are not
  published.
- `canDiscoverModels` has a `bedrock` branch that reuses the credential helper
  and, for profiles, the proxy route resolution. It makes no request, database
  read or profile resolution, so a pool-bound profile outside the `direct` and
  `legacy` modes reports `false` even where a non-strict unusable pool would
  fall back to a direct route.

Compatibility and unchanged state:

- No auth helper, credential schema, executor, registry entry, alias, service
  kind or embedding allowlist changed. Discovered IDs are not registered.
- Model auto-sync shares `fetchConnectionModels`, but its eligibility gate does
  not include Bedrock, so nothing syncs or prunes a Bedrock catalog.
- Connections with a `true` flag are now queried by the dashboard playground.
- `native-bedrock-discovery/manifest.json` and the helper's header comment were
  outside this unit's write set and are unchanged. Their private/unregistered
  wording records the private port and no longer describes its imports.

Evidence: `tests/unit/bedrock-model-discovery-integration.test.js` runs the real
dispatcher, route handlers, proxy resolution and SDK signing with a mocked
database, network transport and `fromIni`.

Still unverified: the upstream and AWS limits above. No request was sent to AWS,
and live IAM permissions, region visibility, an independent SigV4 oracle, real
SSO/profile resolution and real proxy or relay transport are not proven. The
`c71f...` versus `3a17f...` embedding lineage conflict is unchanged and does not
affect the discovery pin.
