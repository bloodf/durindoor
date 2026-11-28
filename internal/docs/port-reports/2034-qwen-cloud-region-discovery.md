# #2034 — Qwen Cloud (qwc) regional request and model discovery

## Pins and scope

- Unit: `2034-qwen-cloud-regional-request-discovery`. Temporary narrow implementation transfer from the auth lane; auth owns every other provider sign-in and the shared activation work.
- Upstream source: OmniRoute PR [#21443](https://github.com/cheaper-inference/OmniRoute/pull/21443), exact head [`1ef0cc746eb9933c255d9efc53de4dfb124457a0`](https://github.com/cheaper-inference/OmniRoute/commit/1ef0cc746eb9933c255d9efc53de4dfb124457a0), PR base `490e5651c3c589b7bbf376f342f6a3e9160c173b`. The upstream patch was read as a SHA-pinned compare (`490e5651...1ef0cc74`), so the diff below is the frozen head and not whatever the pull request points at now.
- Sync scope report: `internal/docs/port-reports/omni-21443-qwen-discovery-scope.md` at head `bd38d253dffd0b7d588c3cbd2228851d59513078`.
- Upstream licence: MIT. Ported logic carries a short MIT attribution in the file header of each ported module. No AI or model attribution anywhere.
- The upstream patch itself was **not** applied. It targets the upstream `qwen-cloud-token-plan` discovery path and the upstream `qwen-cloud` config. The local port is a separate, narrow implementation for the local `qwen-cloud` (qwc) API-key provider, written against the upstream regional mechanism that already existed at the pinned base.

## Provider identities kept apart

Three different things share the DashScope surface. They are not interchangeable and this unit does not merge them:

| Identity | Local id | Origin family | In scope |
| --- | --- | --- | --- |
| Qwen Cloud API key (alias `qwc`) | `qwen-cloud` | DashScope OpenAI-compatible | yes, this unit |
| Qwen Cloud Token Plan | `qwen-cloud-token-plan` | `token-plan.*.maas.aliyuncs.com` | no, separate provider, untouched |
| Native DashScope media (AIGC) | `alibaba`, `alibaba-cn`, video and image registries | DashScope AIGC | no, private media, untouched |

The upstream `ALIBABA_PROVIDER_MEDIA_OVERRIDES` and every upstream media root were left out. `open-sse/services/alibabaVideo/job.js` keeps its own media origins and was not wired into a Qwen Cloud connection. The only thing taken from that module is the fact that its two DashScope origins are the same pair this unit uses, which the new test asserts.

## The local gap this unit closes

The `qwen-cloud` registry notice already promised "select its Global or Beijing region", but nothing implemented it:

- `open-sse/providers/registry/qwen-cloud.js` hardcoded `https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions` as the chat base URL, the same host as `validateUrl`, and the same host as `modelsFetcher`.
- The registry declared no `regions` and no `defaultRegion`, so the shared connection form never offered a region field.
- `src/lib/providerProbe.js` validated the key against the international `/models` endpoint, with the generic OpenAI chat fallback that would run inference to verify a key.
- Model discovery went through the registry `modelsFetcher` fallback, so it always read the international catalog and never carried the caller's abort signal.

## Source-backed regional mechanism

From upstream `src/shared/constants/alibabaProviderRegions.ts` at the pinned head:

- `ALIBABA_PROVIDER_REGION_VALUES = ["global-sg", "china-beijing"]`.
- `ALIBABA_PROVIDER_ENDPOINTS["qwen-cloud"]["global-sg"] = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1"` and `["china-beijing"] = "https://dashscope.aliyuncs.com/compatible-mode/v1"`.
- `normalizeAlibabaProviderRegion` accepts `global-sg`, `global`, `international`, `singapore`, `ap-southeast-1` for the international region and `china-beijing`, `china`, `cn`, `beijing`, `cn-beijing` for the Beijing region, and falls back to `global-sg` for anything else.
- `resolveAlibabaProviderModelsUrl` appends `/models` to the regional root; the upstream discovery entry (`DASHSCOPE_TEXT_MODELS_CONFIG`) declares a Bearer token and a static international model URL. Regional repair of the separate local gateway listing remains outside this unit.

The local port is `open-sse/config/qwenCloud.js`. It holds the two roots, the alias map, the normalizer and the DashScope chat filter, and nothing else. The two roots are the same values the native DashScope region pair in `open-sse/services/alibabaVideo/job.js` uses, so the module documents the parity instead of inventing a third host. That module was not imported: `open-sse/services/alibabaVideo/job.js` pulls `oauthCredentialManager`, which imports `open-sse/providers/index.js`, and the registry imports the qwen-cloud entry. Importing it from the config module would close that cycle, so the parity is asserted by a test rather than by an import.

## What was implemented

- **Region surface.** `open-sse/providers/registry/qwen-cloud.js` declares `regions` (`global-sg`, `china-beijing`) and `defaultRegion` (`global-sg`). The shared provider entry is built from the registry, so the existing region picker in the connection form starts working with no change to `src/shared/constants/providers.js`.
- **Default compatibility.** `transport.baseUrl` and `transport.validateUrl` are unchanged, so a connection saved before the region field existed keeps the international origin. `node scripts/gen-agent-index.mjs` regenerates `open-sse/AGENT-INDEX.md` with no diff.
- **Inference.** `open-sse/executors/default.js` sends a Qwen Cloud request to the chat URL of the connection's selected region. The branch is the same narrow shape as the existing `heroku` branch, and no new executor or routing layer was added.
- **Validation.** `src/lib/providerProbe.js` probes the selected region's authenticated `/models` endpoint. The probe has no chat fallback, so a key is never verified by running inference. Listing models is not billable.
- **Discovery.** `src/app/api/providers/[id]/models/modelsConfig.js` gains a `qwen-cloud` entry in the existing `PROVIDER_MODELS_CONFIG` map. Its resolver reads the connection's regional `/models` URL, sends `Authorization: Bearer <the connection's own key>`, refuses a redirect (`redirect: "manual"`), carries an 8 second deadline, and uses the connection's selected proxy through the existing `proxyAwareFetch` path. An unreadable body is reported as an upstream failure, never as an empty catalog.
- **Abort.** `src/app/api/providers/[id]/models/fetchConnectionModels.js` forwards the caller's request signal into the existing custom resolver invocation as an added fourth argument. The selected proxy options are unchanged, and a resolver that ignores the extra argument is unaffected. This is the AUTH59 scope grant: no separate discovery path, no changed default origin, no changed credential lookup, no signature redesign, no other-provider behavior change.

## Deliberate deviation from upstream

Upstream `resolveAlibabaProviderBaseUrl` lets a genuinely custom `providerSpecificData.baseUrl` win over the regional root. This port does not: for `qwen-cloud` the origin is only ever the regional root.

Reason: #2034 requires rejecting arbitrary origin injection. The local `qwen-cloud` provider exposes no base URL field to the operator (the registry entry has no `hasProviderSpecificData`, and the shared connection form only writes `providerSpecificData.region`), so there is no legitimate custom base URL for this provider that the upstream rule would protect. Honoring a stored `baseUrl` would let a hand-edited record aim a key at an arbitrary host. The new test pins this behavior.

Second deviation: upstream `isDashscopeTextModelId` uses a vendor-prefix allowlist and a combined `DASHSCOPE_NON_TEXT_MODEL_TOKEN` regex, plus `DASHSCOPE_VISION_MODEL_PREFIXES` and `DASHSCOPE_VISION_MODEL_TOKEN`. Separate source classifiers use `DASHSCOPE_AUDIO_PREFIXES`, `DASHSCOPE_AUDIO_MODEL_TOKEN` and `DASHSCOPE_MULTIMODAL_MODEL_TOKEN`. These are text-only routing heuristics, not proof that vision or omni models cannot serve compatible chat.

The local adaptation uses `DASHSCOPE_NON_CHAT_MODEL_TOKEN`, `DASHSCOPE_VISION_MODEL_PREFIXES`, `DASHSCOPE_VISION_MODEL_TOKEN`, `DASHSCOPE_AUDIO_MODEL_PREFIXES` and the exact `auto` routing keyword. It drops the vendor allowlist and broad ambiguous tokens, including `vl`, `omni`, `audio`, `realtime`, `s2s`, `speech`, `captioner` and `livetranslate`. It preserves `qwen-vl-max`, `qwen3-vl-plus`, `qwen3-omni-flash` and uncertain audio rows. Remaining exclusions identify generation, transcription, embedding, rerank and OCR tasks. No capability, price, limit or live availability is inferred from a name.

## Bounded review correction

The earlier regional probe accepted status-only HTTP 200. It now has a Qwen-only catalog acceptance mode requiring a pinned OpenAI-compatible `{data: [...]}` or `{models: [...]}` shape with nonempty string row IDs. Empty arrays remain valid. Error envelopes, HTML, missing lists and malformed rows cannot verify credentials. Body reading races the existing eight-second signal, including an uncooperative reader. HTTP 401/403 remain credential rejections; malformed or stalled verification is unavailable with status 502. Generic probe caller-signal forwarding remains an existing limitation, with no signature or route expansion here.

Dashboard discovery now validates the same shape before normalization and returns sanitized 502 for malformed catalogs. It retains its selected connection, proxy, request abort and deadline controls. Other providers retain their generic parsing and probe behavior.

The pinned source was re-read from the local Git object at `1ef0cc746eb9933c255d9efc53de4dfb124457a0`. A web retrieval of that source and the current official model catalog failed with `network error: error decoding response body`. Earlier official-document attempts also failed twice. No successful official-contract or current live-catalog verification is claimed. Classification uncertainty remains explicit rather than excluding rows solely on `vl`/`omni` naming.

The separate gateway live-resolver repair in `modelCatalogSources.js` awaits cross-lane scope clearance. Neither it nor `modelListCore.js` was edited, and this report does not claim all gateway live listings are regional.

Correction gate: the first command below failed with `MODULE_NOT_FOUND` for this worktree's absent `tests/node_modules/vitest/vitest.mjs`. Existing root and test dependencies were then linked read-only without installation. The credential-stripped private `/var/tmp` evidence runner ran the exact focused command, with two workers and the prescribed timeout. Result before the additional metadata control: 2 files passed, 47 tests passed. Final reduced gate: 2 files passed, 49 tests passed (39 Qwen controls and the unchanged 10-test protected live-discovery suite). Scoped ESLint on the four changed JavaScript files and `git diff --check` both exited 0. No full CI, full-unit, browser or e2e run was performed for this correction. The pinned `providerModelsConfig.ts:parseDashscopeTextModels` explicitly recognizes both `data` and `models` arrays; the validator preserves both shapes.

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f unit/qwen-cloud-region-discovery-2034.test.js && test -f unit/provider-live-discovery.test.js && timeout 300 node node_modules/vitest/vitest.mjs run unit/qwen-cloud-region-discovery-2034.test.js unit/provider-live-discovery.test.js --maxWorkers=2'
```

## Historical implementation verification

The following results predate this correction and were not rerun as broad gates.

Source and mock only. Every request in the new test runs the real route, the real resolver, the real probe and the real executor with the network mocked. **No live provider call was made, so the regional correctness of a real Qwen Cloud account is not verified by this unit.**

Command, from `tests/`:

```
node node_modules/vitest/vitest.mjs run unit/qwen-cloud-region-discovery-2034.test.js unit/provider-live-discovery.test.js --maxWorkers=2
```

Result: 2 files passed, 32 tests passed (22 in the new file, 10 in the protected `unit/provider-live-discovery.test.js`, which was not modified).

The new file covers two regional accounts, the default connection, a hostile region value, per-account key isolation, the selected origin, header and proxy, the non-chat exclusion, an HTML catalog, an upstream error status, a redirect, a stalled body with a request abort, the absence of inference in discovery and in validation, the other-provider resolver control, and the executor URL per region.

Focused neighboring suites, same environment, `--maxWorkers=2`: `unit/api-providers-id-models.test.js`, `unit/provider-model-listing.test.js`, `unit/provider-test-unavailable-contract.test.js`, `unit/provider-registration-special-batch-d-routes.test.js` — 4 files passed, 40 tests passed.

A wider sweep of every test file that imports a module this unit touched (199 files) was run in the same environment with `--maxWorkers=2`: 199 files passed, 2332 tests passed. One failure was found on the first pass, `unit/v5-login-provider-redesign.test.js`, and was the companion story list described in the scope note below; it was a consequence of this unit's own change, not a pre-existing failure, and it passes after the companion line was added.

The repository check step was reproduced with the repository's own script, `sh scripts/checks.sh unit`, with `ORQ_BASE_SHA` set to this unit's base: exit 0. It selects the changed files, runs eslint over them, runs `pnpm run lint:anti-slop` over the repository source and runs the selected test batches (78 files, 1060 tests passed).

The first attempt at that step failed on three `anti-slop(no-runtime-typeof)` diagnostics in `open-sse/config/qwenCloud.js`: the rule rejects a runtime `typeof` check in favour of a domain predicate. The module now uses `isString` from `src/shared/utils/typeChecks.js`, the repository's own predicate for that boundary, at all three sites. The semantics are unchanged, because `isString` reproduces the `typeof` tag rules for primitives and rejects a boxed `String` exactly as `typeof` does. `scripts/checks.sh` and `scripts/checks-select.mjs` were not touched; the fix is in this unit's own source.

The test environment was installed into a private tree (`/var/tmp/orq-2034-env`, `HOME`, `DATA_DIR`, `TMPDIR`, cache and store redirected, `env -i`, `CI=true`, explicit `PATH` and `LANG`) with `pnpm install --frozen-lockfile` for the repository root and for `tests/`. No provider, publisher or repository credentials were used, and no shared or borrowed dependency was modified.

## Scope note: two files outside the declared paths

Both expansions below are one-line, mechanical consequences of the change, and both were made only after the exact evidence was captured.

### `docs/providers/meta.json`

`docs/providers/qwen-cloud.mdx` cannot exist in a passing state without its page being registered. `scripts/check-docs.mjs` reads `git ls-files`, and for a registered section every `.mdx` in the directory must appear in the section's `meta.json` pages list and must be reachable from `docs/index.mdx` through it.

Exact evidence, with the new page staged and before the registration line was added:

```
docs/providers/qwen-cloud.mdx: not listed in docs/providers/meta.json pages
docs/providers/qwen-cloud.mdx: public document is not reachable from docs/index.mdx through meta.json
```

`docs/providers/meta.json` is outside the declared path list. It was expanded by exactly one line, `"qwen-cloud"`, appended to `pages`, after the evidence above was captured. The file is hand maintained; no generator writes it. After that line, `node scripts/check-docs.mjs` reports no issue for any file touched by this unit.

### `src/app/(dashboard)/dashboard/providers/[id]/page.stories.jsx`

The story file carries a browser-side copy of the provider list and states its own contract: "Kept aligned with PROVIDER_MODELS_CONFIG by the focused redesign test." `tests/unit/v5-login-provider-redesign.test.js` parses both files and asserts the two lists are identical, so adding `qwen-cloud` to `PROVIDER_MODELS_CONFIG` requires adding it to the story list.

Exact evidence, with the `PROVIDER_MODELS_CONFIG` entry in place and before the story list was updated:

```
FAIL unit/v5-login-provider-redesign.test.js > Storybook login and provider redesign > keeps the browser eligibility IDs aligned with the actual server model-list configuration
AssertionError: expected [ 'adobe-firefly-api', 'agy', …(73) ] to deeply equal [ 'adobe-firefly-api', 'agy', …(74) ]
    "qwen",
-   "qwen-cloud",
```

The story list was expanded by exactly one entry, `"qwen-cloud"`, placed next to `"qwen"`. The list only decides whether the Storybook fixture shows the model auto-sync toggle as eligible, and `qwen-cloud` now does have a model-list API, so the alignment is also the correct value. The test passes again.

The remaining `check-docs` failures are pre-existing and untouched by this unit: 67 issue lines, all against `internal/docs/port-reports/omni-nov27-160-commits-batch-2.md`, a file this unit did not modify. Its broken link resolves to `internal/docs/port-reports/internal/docs/port-reports/open-prs-nov25-20.md`, a doubled path introduced by commit `58ec2b3ccd`.

## Boundaries kept

- `open-sse/providers/registry/index.js` was not hand-edited; the generated `open-sse/AGENT-INDEX.md` regenerates without a diff.
- `tests/unit/provider-live-discovery.test.js` is byte-for-byte unchanged.
- `tests/__baseline__/known-fails.txt` was not extended.
- No production gateway, service, release, Docker, Vercel, Actions, browser, end-to-end or live account path was touched. No push, merge, branch deletion or pull request watch was performed.
- No credential, proxy or account state is shared between connections: each connection's key and proxy stay on that connection, and a key is only ever sent to the origin of its own region.
