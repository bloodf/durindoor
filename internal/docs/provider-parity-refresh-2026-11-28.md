# Provider source comparison refresh — 2026-11-28 (#2034)

This is a source inventory refresh for provider sign-in, request, catalog and quota
flows only. It is not a parity-completion claim. Public source was read without
provider requests, credentials, sign-in or live acceptance.

## Revisions

| Project / ref | Exact revision | Resolved |
|---|---|---|
| router-for-me/CLIProxyAPI `main` | [`dbe641f286a489ecb39e3c041c554371e6add864`](https://github.com/router-for-me/CLIProxyAPI/commit/dbe641f286a489ecb39e3c041c554371e6add864) | Public `refs/heads/main`, 2026-11-28; v8.1.8. |
| router-for-me/EasyCLIProxyAPI `main` | [`29567ead8164a00724dfdc2087f02a23895636ee`](https://github.com/router-for-me/EasyCLIProxyAPI/commit/29567ead8164a00724dfdc2087f02a23895636ee) | Public `refs/heads/main`, 2026-11-28; unchanged from prior pin. |
| cheaper-inference/OmniRoute `release/v3.8.55` | [`5c36ba1c90a680b715e65dff8d8ea2f9699edcf6`](https://github.com/cheaper-inference/OmniRoute/commit/5c36ba1c90a680b715e65dff8d8ea2f9699edcf6) | Public release branch, 2026-11-28. |
| DurinDoor comparison baseline | [`c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492`](https://github.com/bloodf/durindoor/commit/c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492) | Local `origin/main`, 2026-11-28. |

Prior pins: CLIProxyAPI `47f18e4d82bd72f7d2b5ecf5ede93e4837a4625e`,
EasyCLIProxyAPI `29567ead8164a00724dfdc2087f02a23895636ee`, OmniRoute
`c71f0065a7efe9230ec23b96a12253b050c4d7ad`.
The older inventory reports remain the detailed snapshots: [CLIProxyAPI](./provider-parity-cliproxyapi.md),
[EasyCLIProxyAPI](./provider-parity-easycliproxyapi.md), [OmniRoute](./provider-parity-omniroute.md),
and the [current identity dispositions](./provider-parity-current-dispositions.md).

## Delta and disposition against `origin/main`

| Upstream evidence since prior pin | Provider / effect | DurinDoor counterpart and disposition | Candidate scope / closed mock command |
|---|---|---|---|
| CLIProxyAPI commit [`b2e331626229f4bff380545303077596e0fe10df`](https://github.com/router-for-me/CLIProxyAPI/commit/b2e331626229f4bff380545303077596e0fe10df): `internal/runtime/executor/codex_executor_stream.go`, `codex_executor_terminal.go`, `codex_websockets_errors.go`, `codex_websockets_stream.go`; structured `insufficient_quota` / `credit_balance_exhausted` errors can become credential-scoped 429s and buffered pre-output billing failures can fail over before stream commitment. | `codex`; API-key/OAuth account routing and streaming requests avoid replay after visible output but can retry an eligible sibling credential for a bootstrap billing rejection. | **New gap versus `origin/main`; owned queued work.** Current branch commit [`287f64e2629`](https://github.com/bloodf/durindoor/commit/287f64e2629) implements the Codex-specific classification, safe error propagation, account-scoped lock, SSE-to-JSON failure handling and no-replay boundary. It does not add WebSocket failover: DurinDoor's Codex credential executor uses HTTP/SSE. Details and limits: [owned port report](./port-reports/cpa-codex-quota-dbe641f.md). | Scope is confined to Codex credential billing errors and pre-output account selection. Mock command: `cd tests && node node_modules/vitest/vitest.mjs run unit/cpa-codex-quota-parity.test.js --maxWorkers=2`. Mock only; not live quota acceptance. |
| CLIProxyAPI commit [`13e06420`](https://github.com/router-for-me/CLIProxyAPI/commit/13e06420): Gemini request conversion groups and aligns split `functionResponse` turns. | Gemini request/tool continuation semantics. | **Already covered in current `origin/main` translator contract** for grouping/pairing tool results and preserving turn boundaries; see `tests/translator/v5-conformance-matrix-gemini.test.js` and `tests/translator/port-3055-gemini-turn-normalization.test.js`. No provider-specific gap identified. | Existing mock commands: `cd tests && node node_modules/vitest/vitest.mjs run translator/v5-conformance-matrix-gemini.test.js translator/port-3055-gemini-turn-normalization.test.js --maxWorkers=2`. Not run for this report. |
| CLIProxyAPI commit [`6021aba9`](https://github.com/router-for-me/CLIProxyAPI/commit/6021aba9): atomic credential-file replacement for Claude, Kimi, xAI, Vertex and shared token storage. | Sign-in credential persistence resilience; avoids truncating the prior credential on an interrupted write. | **No provider-contract delta identified.** This is a generic upstream persistence hardening change, not a new sign-in method, request, catalog or quota contract. No provider port proposed. | No candidate implementation assigned by this comparison. |
| CLIProxyAPI commits [`402d4586`](https://github.com/router-for-me/CLIProxyAPI/commit/402d4586) and [`91619936`](https://github.com/router-for-me/CLIProxyAPI/commit/91619936): isolate empty model-header overrides in the registry. | Generic model-header selection, not a provider login/catalog/request/quota addition. | **No provider-specific gap identified** in this scope. | No candidate implementation assigned. |
| EasyCLIProxyAPI: no source delta; current exact `main` remains the prior pin. Its setup UI/runtime boundary remains as described in the existing report; the bundled core is not independently versioned by this desktop source. | No new guided provider identity or source-visible provider flow. | **Already covered / unchanged.** Do not infer runtime parity or a new missing provider from the UI-only comparison. | No new candidate. |
| OmniRoute commit [`5c36ba1c`](https://github.com/cheaper-inference/OmniRoute/commit/5c36ba1c): only provider-scope file change since the pin is `open-sse/config/providers/registry/paraloncloud/index.ts`, adding `/v1/responses`, `passthroughModels`, and seeded context lengths. | `paraloncloud`; supports live GPU catalog ids for both Chat Completions and Responses. | **Already shipped on `origin/main`** in `open-sse/providers/registry/paraloncloud.js`, with both transports and passthrough models. Existing test `tests/unit/portor-paraloncloud-passthrough-20794.test.js` asserts unknown live ids, context lengths and both request formats. No gap remains from this delta. | Mock command: `cd tests && node node_modules/vitest/vitest.mjs run unit/portor-paraloncloud-passthrough-20794.test.js --maxWorkers=2`. Not run for this report. |
| No new identity was added, removed or renamed in the inspected OmniRoute registry delta. | Provider registration/catalog identity set. | **No newly missing provider identity** from these release changes. Existing unmatched identities and their dispositions remain in the linked bulk report and current disposition record; this refresh does not duplicate provider registrations or reopen closed decisions. | No new registration candidate. |

CLIProxyAPI's other commits in the scoped range touched auth token formats, Codex retry/stream error handling, Vertex credentials, Kimi/XAI tokens, registry model headers and Gemini request translation. The table records the provider-flow changes; build, container, inbound gateway and non-provider changes were excluded. No inaccessible or deleted source was encountered. The EasyCLIProxyAPI desktop source does not establish the exact bundled runtime build, so runtime claims remain limited as stated in its prior report.

## Missing-provider table requested by #2034

“New in this refresh” means introduced by the upstream changes from the cited prior pins and absent from `origin/main`. An empty result is meaningful here: the OmniRoute registry identity set did not change, EasyCLIProxyAPI did not move, and the only concrete new provider behavior found is either already shipped or owned queued work.

| Identity / surface | Current disposition | Evidence and next scope |
|---|---|---|
| New missing provider identities in these source ranges | **None found.** | OmniRoute changed only ParalonCloud's existing registry entry; its new behavior is shipped and mock-covered. EasyCLIProxyAPI has no source delta. |
| `codex` credential-scoped bootstrap billing failover | **Missing on `origin/main`; owned queued implementation on this branch.** | See the first delta row and [Codex quota port report](./port-reports/cpa-codex-quota-dbe641f.md). Do not duplicate its provider or registration unit. |
| `chatgpt` plan OAuth / Responses contract | **Previously identified supported still-missing contract; not new in this refresh.** | Existing disposition records the auth scope, refresh, plan usage and `/v1/responses` gap. It remains tracked by #2034; no duplicate provider or registration work is proposed. Future mock command: `cd tests && node node_modules/vitest/vitest.mjs run unit/chatgpt-plan-provider.test.js --maxWorkers=2`. |
| `freebuff`, `minimax-code`, `zed-hosted` | **Previously identified still-unverified flows; not new in this refresh.** | Authorization and source limitations are recorded in [current identity dispositions](./provider-parity-current-dispositions.md). Do not implement or claim runtime parity from registry presence alone. Their acceptance outlines remain in that report; no test was run here. |
| Other older unmatched OmniRoute contracts | **Previously inventoried; not new in this refresh.** | Use [provider-parity-omniroute.md](./provider-parity-omniroute.md), [provider-parity-omni-keys.md](./provider-parity-omni-keys.md), and [provider-parity-current-dispositions.md](./provider-parity-current-dispositions.md) for source, issue disposition, and ownership. No extra provider implementation is proposed here. |

## Guarded-provider dispositions

| Provider | Current source-backed disposition | Mock boundary and limitation |
|---|---|---|
| Muse Spark Web (`muse-spark-web`) | The route is registered in `origin/main`; session dispatch is explicitly opt-in (`enableSessionDispatch`). Without it, dispatch fails closed. It is separate from `muse-code` device sign-in and Meta Model API keys. | Closed fixtures may verify saved-cookie lifecycle, guarded dispatch and parser behavior. They do not prove Meta session validity, live catalog discovery, or live acceptance. See [Muse Spark Web report](./muse-spark-web-2034.md). |
| HuggingChat (`huggingchat`) | The route is registered, but unsupported conversation creation is guarded; the saved-cookie flow must not create a conversation as a validation side effect. No usable inference dispatch is claimed by this report. | Mocks assert refusal without outbound traffic and ensure the 501 path does not quarantine the account or trigger sibling fallback. See [HuggingChat comparison](./huggingchat-signin-parity-2034.md). |
| ZCode (`zcode`) | A local app-server route exists in `origin/main` and dispatch is opt-in. It follows the documented local V4 stdio contract, which differs from OmniRoute's upstream contract; it is not evidence of parity with the upstream binary/protocol. | Mock subprocess fixtures exercise local message framing, refusal/error handling and the opt-in gate. They do not prove an installed ZCode runtime or provider acceptance. See [ZCode compatibility note](./zcode-2034.md) and `tests/unit/zcode-provider.test.js`. |

No live provider, credential, browser sign-in, provider API, or production service was used. No test was run for this report. Mock success is not live acceptance.
