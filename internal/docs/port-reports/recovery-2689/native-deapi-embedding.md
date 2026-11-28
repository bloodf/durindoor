# #2689 native deAPI embeddings preparation disposition

Status: **already landed on current main; no recovery candidate branch created.** This is an evidence report only. It does not assert READY, merge eligibility, registration readiness, or live parity.

## Scope and source

Frozen source range: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b` through `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`. Current main at inventory read: `1f86b3852f74cf07c8e04f8c925235d4e3d684b8`.

Requested source-path union (8 paths):

- `open-sse/services/providerParity/native-deapi-embedding/adapter.js`
- `open-sse/services/providerParity/native-deapi-embedding/config.js`
- `open-sse/services/providerParity/native-deapi-embedding/http.js`
- `open-sse/services/providerParity/native-deapi-embedding/index.js`
- `open-sse/services/providerParity/native-deapi-embedding/registration.json`
- `open-sse/services/providerParity/native-deapi-embedding/request.js`
- `tests/unit/native-deapi-embedding.test.js`
- `internal/docs/port-reports/native-deapi-embedding.md`

The six module files and the pre-existing source report are byte-identical on current main to frozen source. The test is the sole requested path whose frozen blob differs from current main. Its frozen version asserts staging-only absence of registration; main replaced that block with positive adapter and registry identity assertions. This shows the isolated adapter itself is already landed and the shared registration work exists on main. The inventory assigns the test to `slice-022`; that is an inventory disposition, not an open-claim assertion. The recovery plan's verified open-claim list contains no claim for these requested paths. No separate candidate was warranted.

## Per-file frozen/current-main blobs

| Path | Frozen blob | Current main blob | Disposition |
| --- | --- | --- | --- |
| `open-sse/services/providerParity/native-deapi-embedding/adapter.js` | `b82adfad312cace53abd2846cdc56015e2f7ee54` | `b82adfad312cace53abd2846cdc56015e2f7ee54` | Exact match |
| `open-sse/services/providerParity/native-deapi-embedding/config.js` | `c9431de3fa680aa9aecb11e5df2c7c77b98d962a` | `c9431de3fa680aa9aecb11e5df2c7c77b98d962a` | Exact match |
| `open-sse/services/providerParity/native-deapi-embedding/http.js` | `772973d939992bdc064a2f2a8b18ebdca6cfe264` | `772973d939992bdc064a2f2a8b18ebdca6cfe264` | Exact match |
| `open-sse/services/providerParity/native-deapi-embedding/index.js` | `c3b04b12628964e1409be28572321071d7cdbb8d` | `c3b04b12628964e1409be28572321071d7cdbb8d` | Exact match |
| `open-sse/services/providerParity/native-deapi-embedding/registration.json` | `d1d7902c39a7ce67cdddadd19f5b76bbae0d3f3a` | `d1d7902c39a7ce67cdddadd19f5b76bbae0d3f3a` | Exact match |
| `open-sse/services/providerParity/native-deapi-embedding/request.js` | `262d6afcae0313d20e6308dd2709d9183ea60325` | `262d6afcae0313d20e6308dd2709d9183ea60325` | Exact match |
| `tests/unit/native-deapi-embedding.test.js` | `7706a4c2ed3eec31d8d4407fc3922c6fd0445657` | `8c582b3e7a8b45a49203635812608d683f5ed3e9` | Main has positive registration assertions; do not restore frozen staging assertions |
| `internal/docs/port-reports/native-deapi-embedding.md` | `98cac95fdb8836a7ce03a6a370721df365b35566` | `98cac95fdb8836a7ce03a6a370721df365b35566` | Exact match |

The frozen inventory rows for the test cite source commits `2a665d7161b317d5958dcdd985b122228654887d` and `7031d1d9230436c453fb44a2c3533d7bf15aa52a`. The module's source attribution is OmniRoute commit `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (MIT), recorded in its source headers and metadata. No Git author identity was used to infer model family. Native launch `usedFamily` and source-patch mapping evidence were unavailable in the checked private checkpoint material; opaque author set remains **unresolved**.

## Static import and integration boundaries

The adapter's static imports resolve to shared files already present on main: `open-sse/utils/error.js`, `open-sse/config/runtimeConfig.js`, `open-sse/handlers/mediaAccounting.js`, `open-sse/utils/proxyFetch.js`, `open-sse/services/oauthCredentialManager.js`, and `src/shared/utils/typeChecks.js`. Its local imports resolve within the six-file module. The focused test additionally imports the shared `open-sse/handlers/embeddingProviders/index.js`, `src/shared/utils/typeChecks.js`, and Vitest. The frozen test specifically checks the module remains unregistered; main's revised test additionally imports `open-sse/providers/registry/deapi.js` and checks shared `EMBEDDING_ADAPTERS` registration.

Shared integration paths outside this requested slice include the embedding adapter registry/core, provider registry entry, request handler accounting, generated registry index, and public provider catalog. They are integration dependencies/evidence only and were not copied, changed, or re-staged here. No registration gap was resolved by this preparation.

## Validation and candidate bookkeeping

No code was restored, no focused test was run, and no candidate branch or candidate commit exists. Therefore there are no candidate per-file blobs, candidate diff, candidate base/head/tree, or test execution counts to report. The frozen source test contains 52 tests, as recorded in the unchanged source report; this is a static source count, not a test run in this preparation. No empty-collection or pass claim is made.

The native worktree change is limited to this report. The preparation commit's exact base, head, tree, binary diff, and filepath union are recorded in the commit evidence and `git show` output; product source was not touched. No claim of READY or live-provider parity follows from the landing evidence.

Refs #2689
Refs #2034
