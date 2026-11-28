# Qualification: frozen 9router observability and provider heads (#5093, #4818, #4776, #5343, #4929)

Status: qualification only. Read-only evidence gathering against the frozen upstream diffs. No product code, test, or documentation outside this file was modified.

## Scope and method

Each head was fetched as an immutable GitHub compare diff, never as a live pull-request head, so the reviewed bytes cannot drift under the analysis:

```
gh api -H "Accept: application/vnd.github.v3.diff" repos/decolua/9router/compare/{base}...{head}
```

Every hunk was then read against the local source tree and the local test suite on the local reference commit `4697907ce0b7563b720f70c60b11deecb3e4fd19` (`fix(test): restore V5 registry coverage for the credits reset dialog (#2745)`). Prior dispositions were treated as claims to test, not as proof. Where the local tree and the upstream head disagree, the report records the local file and line, the local test that pins the current behaviour, and the bounded next step.

The upstream base for #4776 and #5343 is the same commit, `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, which means those two heads are siblings and neither contains the other.

## Summary

| Head | Upstream PR | Immutable base | Immutable head | Classification | One-line verdict |
| --- | --- | --- | --- | --- | --- |
| #5093 | [#5093](https://github.com/decolua/9router/pull/5093) | `87a74e1bda3677193c6f71a7e2100c90311f0689` | `df2cf85a48d21c198ff07a10d11cf0df8846c7ae` | **actual gap** | Raw frame capture is env-only and unbounded locally; the runtime switch, retention window and size budget do not exist. Credential masking already exists. |
| #4818 | [#4818](https://github.com/decolua/9router/pull/4818) | `ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8` | `bdfdb914b96c75b530eb0310c238da8f1ec0fa55` | **actual gap** | The opt-in full-payload view does not exist, and it cannot be ported alone because the local tree never stores payloads in the first place. |
| #4776 | [#4776](https://github.com/decolua/9router/pull/4776) | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d` | `bcbb24ca9d2d9e76807d3ac340509bb062dc2972` | **actual gap** | Three separate sub-changes. One conflicts with a pinned local contract, one is a behaviour change on the Claude-to-OpenAI tool mapping, one is a missing MITM kill switch. |
| #5343 | [#5343](https://github.com/decolua/9router/pull/5343) | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d` | `4a7ff093b791e7e3a00bb3edfaac87bb14a9a6eb` | **actual gap** | HCNSec is already admitted locally, but only in a minimal form. The upstream expansion (dual transport, media lanes, capabilities table) is absent. |
| #4929 | [#4929](https://github.com/decolua/9router/pull/4929) | `3a978a631ad65529c06e48ce495092d5bba29f46` | `c263809fda1f4e5153ee5e1aee815226509f25a6` | **actual gap** | The custom JSON endpoint feature does not exist locally. The upstream base-URL handling is weaker than the local guard, so a verbatim port would weaken SSRF protection. |

Two heads carry a security or policy conflict that must not be waived by a plain code port:

- **#4776** redefines `ENABLE_REQUEST_LOGS` from a file-logging-only switch into a deployment-wide kill switch. The local tree pins the opposite scoping in `tests/unit/observability-enabled.test.js`.
- **#4929** adds an operator-supplied outbound endpoint whose creation path carries no URL guard upstream. The local tree guards every node base URL through `assertOutboundUrlAllowed`.

## #5093, runtime-controllable raw frame logging

**Immutable diff**: base `87a74e1bda3677193c6f71a7e2100c90311f0689`, head `df2cf85a48d21c198ff07a10d11cf0df8846c7ae`. Fifteen files changed.

**Local reference**: `4697907ce0b7563b720f70c60b11deecb3e4fd19`.

### What the upstream head adds

The head introduces three new modules and rewires the request logger:

- `src/lib/observability/config.js` (new): one resolver, `resolveObservabilityConfig`, that reads the raw settings row for key presence and the merged snapshot for values. Precedence is settings first, environment second as an initial default, built-in default last. It adds `observabilityFrameLogging`, `observabilityRetentionHours` and `observabilityMaxLogSizeMb`, clamps retention to 1 hour through 30 days and the size budget to 1 MiB through 64 GiB, and caches the resolved value for five seconds.
- `src/lib/observability/frameLogs.js` (new): location and retention for raw frames. Frames move from `process.cwd()/logs` to `$DATA_DIR/logs/frames`, guarded by three simultaneous limits (age, a running byte total charged on write, and a free-disk floor). Deletion is fenced by an absolute-path check, a symlink check, a marker file that only the application writes, and a session-name pattern. Over budget, writes are suppressed and traffic continues.
- `open-sse/utils/requestLogger.js`: the module-level `const LOGGING_ENABLED = process.env.ENABLE_REQUEST_LOGS === 'true'` is replaced by a per-call resolve against the shared gate. Credential masking is re-enabled for the on-disk headers, keeping the last four characters of a value so an operator can still tell which credential was used.

### Local state

| Upstream behaviour | Local state | Evidence |
| --- | --- | --- |
| Runtime-resolved frame switch | Absent. The logger is gated by a module-level constant evaluated once at import. | [requestLogger.js#L6](../../../open-sse/utils/requestLogger.js#L6) (`const LOGGING_ENABLED = ... process.env?.ENABLE_REQUEST_LOGS === 'true'`), consumed at [requestLogger.js#L230](../../../open-sse/utils/requestLogger.js#L230) |
| Shared observability resolver | Absent. The local tree keeps its own resolver inside the request-details repo. | [requestDetailsRepo.js#L22-L50](../../../src/lib/db/repos/requestDetailsRepo.js#L22-L50) |
| `observabilityFrameLogging` setting | Absent from the whole tree. | No match for `observabilityFrameLogging`, `observabilityRetentionHours`, `observabilityMaxLogSizeMb` or `OBSERVABILITY_FRAME` anywhere under `src/`, `open-sse/`, `tests/` |
| Frame retention and size budget | Absent. No frame-log directory, no janitor, no byte accounting. | `src/lib/observability/` contains only [redact.js](../../../src/lib/observability/redact.js) |
| Frames under `$DATA_DIR/logs/frames` | Absent. Local writes to `process.cwd()/logs`. | [requestLogger.js#L18](../../../open-sse/utils/requestLogger.js#L18) |
| Credential masking on disk | **Already implemented.** The local logger masks sensitive header values and query parameters before anything reaches disk. | [requestLogger.js#L98-L107](../../../open-sse/utils/requestLogger.js#L98-L107) (`maskSensitiveHeaders`), [requestLogger.js#L117-L143](../../../open-sse/utils/requestLogger.js#L117-L143) (`maskSensitiveUrl`), pinned by [request-logger-redaction.test.js](../../../tests/unit/request-logger-redaction.test.js) |
| Dashboard switch for raw frames | Absent. The local dashboard has one observability toggle for request details and nothing for frames. | `src/app/(dashboard)/dashboard/profile/SystemSettingsSection.jsx:163` (the toggle lives in an extracted component, not in the upstream `profile/page.js` target) |

The local tree also keeps a deliberate separation that the upstream head dissolves. [observability-enabled.test.js#L22-L27](../../../tests/unit/observability-enabled.test.js#L22-L27) asserts that `ENABLE_REQUEST_LOGS` stays scoped to file logging and never reaches the SQLite capture, which is governed by `OBSERVABILITY_ENABLED` or the `enableObservability` setting. [settings-observability-route.test.js](../../../tests/unit/settings-observability-route.test.js) pins the same split at the settings route, and [requestDetailsRepo.js#L22-L26](../../../src/lib/db/repos/requestDetailsRepo.js#L22-L26) is the implementation the test covers.

### Classification: actual gap

Runtime-controllable raw frame logging, the retention window, the size budget, the free-disk floor and the frame-log directory relocation are all absent. Masking is the one sub-behaviour that is already implemented, and it is implemented more strictly than upstream: the local logger replaces the value outright, while upstream keeps the last four characters.

### Held-path overlap

The upstream head rewrites `src/app/(dashboard)/dashboard/profile/page.js` to add the frame-logging controls. The local tree has split that page into sections, with the observability toggle in `SystemSettingsSection.jsx`. Porting the upstream hunks verbatim would land in a file that no longer owns the control. No local held path was modified by this qualification.

### Bounded next step

Port the resolver and the frame-log module as two separate units. The resolver must read the raw settings row for key presence, because the merged snapshot cannot distinguish an operator choosing `false` from a key that was never written. The frame-log module must keep the local marker-file and path fences, and must charge bytes on write rather than only on the janitor timer. The existing local masking stays as is.

## #4818, request-details redaction and the opt-in full-payload view

**Immutable diff**: base `ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8`, head `bdfdb914b96c75b530eb0310c238da8f1ec0fa55`. Three files changed: the changelog, one route and one test.

**Local reference**: `4697907ce0b7563b720f70c60b11deecb3e4fd19`.

### What the upstream head adds

The head adds an escape hatch to `src/app/api/usage/request-details/route.js`. When `ENABLE_PROMPT_LOGGING=true`, the route returns the stored request, provider request, provider response and response payloads verbatim instead of replacing each with `{ redacted: true }`. The upstream comment states that auth headers are never at risk either way because `sanitizeHeaders()` strips them before the SQLite write. The companion test `tests/unit/request-details-redaction.test.js` adds two cases for the enabled branch.

### Local state

The local tree redacts at two independent layers, and the upstream hunk only reaches one of them.

1. **Write layer.** [requestDetailsRepo.js#L68-L87](../../../src/lib/db/repos/requestDetailsRepo.js#L68-L87) replaces every payload with content-free metadata at write time: `redacted: true`, `version: 1`, `present`, a type name and, when computable, a byte length. The payload body is never serialised into the row.
2. **Read layer.** [request-details/route.js#L8-L31](../../../src/app/api/usage/request-details/route.js#L8-L31) normalises every payload field through `safePayloadMetadata`. A field that is not already stored metadata is coerced into metadata rather than passed through, so a raw payload in the database would still not leak. Unknown stored keys are dropped, which the local test checks explicitly with a `RAW-CANARY` probe.

Local evidence: [usage-request-details-redaction.test.js](../../../tests/unit/usage-request-details-redaction.test.js) asserts that the serialized detail contains none of `secret prompt`, `secret upstream body`, `secret upstream response` or `secret reply`, and that a stored extra key never reaches the response.

There is no `ENABLE_PROMPT_LOGGING` anywhere in the local tree.

### Classification: actual gap

The opt-in full-payload view does not exist locally. The gap is deeper than a missing flag: the upstream head assumes the payloads are already stored and merely redacts them on the way out, while the local tree never stores them. Enabling the upstream flag over the local storage layer would return the metadata envelope, not the payload, so the upstream hunk cannot be applied alone.

### Held-path overlap

The local write-time redaction is a deliberate policy, not an accident, and the read-layer coercion is a second, independent barrier. Any port that reverts the write layer to store full payloads changes the at-rest data class of the `requestDetails` table, which is wider than the upstream change. That is a separate decision and it does not follow from this head.

### Bounded next step

Treat the opt-in payload view as a separate proposal from the upstream change, and decide the storage layer first. If the view is wanted, the storage layer has to gain a payload-bearing write path under an explicit operator setting, and the read layer needs a matching unredacted branch that still applies the metadata validation for every field it does not unredact. The local test file is `tests/unit/usage-request-details-redaction.test.js`, not the upstream path.

## #4776, Claude-to-OpenAI strict parameter, request-logging toggle and MITM bypass

**Immutable diff**: base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, head `bcbb24ca9d2d9e76807d3ac340509bb062dc2972`. Sixteen files changed. This head mixes three unrelated changes, so it is qualified in three parts.

**Local reference**: `4697907ce0b7563b720f70c60b11deecb3e4fd19`.

### Part A, the `strict` parameter on translated tools

Upstream adds `strict: false` to every function object produced from a Claude tool definition, unconditionally.

Local code does something different: [claude-to-openai.js#L126-L135](../../../open-sse/translator/request/claude-to-openai.js#L126-L135) builds the function object and then copies `strict` only when the incoming tool declares it as a boolean (`if (isBoolean(tool.strict)) fn.strict = tool.strict;`). The local tree also normalises the schema through `normalizeToolSchema`, which the upstream base does not have.

Behaviour difference: for a Claude tool that declares no `strict`, upstream sends `strict: false` and the local tree omits the key. For a Claude tool that declares `strict: true`, both send `true`. The local behaviour is a pass-through and the upstream behaviour is a forced default.

There is no local test file for `claude-to-openai`, so this mapping is currently unpinned by a dedicated unit.

### Part B, the request-logging toggle

Upstream adds `open-sse/utils/requestLogging.js` with `getRequestLoggingEnv()` and `isRequestLoggingEnabled(defaultEnabled)`. An unset `ENABLE_REQUEST_LOGS` preserves the caller default; any set value is explicit, and only a trimmed case-insensitive `true` enables logs. The module then gates five things:

| Gated path | Upstream hunk | Local state |
| --- | --- | --- |
| Console capture | `src/lib/consoleLogBuffer.js` returns early from the console override when logging is disabled | Absent. [consoleLogBuffer.js](../../../src/lib/consoleLogBuffer.js) has no such check. |
| SSE logger helpers | `src/sse/utils/logger.js` gates `line`, `errorLine`, `debug`, `info`, `warn`, `error` | Absent. [logger.js](../../../src/sse/utils/logger.js) has no such check. |
| Request-detail persistence | `src/lib/db/repos/requestDetailsRepo.js` | Absent, and deliberately so: [observability-enabled.test.js#L22-L27](../../../tests/unit/observability-enabled.test.js#L22-L27) pins that `ENABLE_REQUEST_LOGS` does not reach the SQLite capture. |
| Usage persistence | `src/lib/db/repos/usageRepo.js` gates `saveRequestUsage` | Absent. [usageRepo.js](../../../src/lib/db/repos/usageRepo.js) has no such check. |
| Live activity tracking | `src/lib/db/repos/usageRepo.js` gates `trackPendingRequest` | Absent. [usageRepo.js#L434](../../../src/lib/db/repos/usageRepo.js#L434) has no such check. |
| Deep request files | `open-sse/utils/requestLogger.js` uses the shared helper | Partly present, but env-only. The local gate is the module-level constant at [requestLogger.js#L6](../../../open-sse/utils/requestLogger.js#L6). |

This is the policy conflict of the head. The upstream semantics make `ENABLE_REQUEST_LOGS=false` a deployment-wide switch that also silences usage accounting and live activity. The local tree assigns that variable to file logging only and lets `OBSERVABILITY_ENABLED` and `enableObservability` own the capture gate. Porting the upstream semantics verbatim would break [observability-enabled.test.js](../../../tests/unit/observability-enabled.test.js) and [settings-observability-route.test.js](../../../tests/unit/settings-observability-route.test.js), and it would turn off usage accounting as a side effect of a request-logging flag.

### Part C, the MITM DNS bypass kill switch

Upstream adds three lines to `shouldBypassMitmDns` so that `MITM_DNS_BYPASS=false` returns `false` immediately and forces the request through the MITM DNS redirect.

Local code has no such switch: [proxyFetch.js#L356-L360](../../../open-sse/utils/proxyFetch.js#L356-L360) tests the hostname against the `MITM_BYPASS_HOSTS` list with no environment override, and the list itself is at [proxyFetch.js#L203-L210](../../../open-sse/utils/proxyFetch.js#L203-L210). `MITM_DNS_BYPASS` does not appear anywhere in the local tree.

### Classification: actual gap

All three parts are absent locally. Part A is a behaviour difference rather than a missing feature, Part B is a missing feature that conflicts with a pinned local contract, and Part C is a missing operator override.

### Held-path overlap

Part B touches the meaning of an existing variable that a local test holds in place. The scoping asserted by [observability-enabled.test.js#L22-L27](../../../tests/unit/observability-enabled.test.js#L22-L27) and by [settings-observability-route.test.js](../../../tests/unit/settings-observability-route.test.js) is the held contract. Porting Part B requires either changing that contract deliberately or adding a separate variable for the deployment-wide switch, which upstream does not do. Nothing in this qualification touched it.

### Bounded next step

Split the head into three units and do not merge them. Part C is the smallest: add the environment override to `shouldBypassMitmDns` with a test that the bypass list is skipped when it is `false`. Part A needs a decision on which behaviour is correct for providers that reject an explicit `strict`, and it needs a dedicated `claude-to-openai` test file, which the local tree does not have. Part B needs an explicit decision on whether a request-logging flag should silence usage accounting, and the answer has to be written into the existing test before any code moves.

## #5343, HCNSec provider registry and media lanes

**Immutable diff**: base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, head `4a7ff093b791e7e3a00bb3edfaac87bb14a9a6eb`. Nineteen files changed.

**Local reference**: `4697907ce0b7563b720f70c60b11deecb3e4fd19`.

### What the upstream head adds

The head creates `open-sse/providers/registry/hcnsec.js` and registers it. It is a large expansion of the provider:

- A two-transport registry entry: an OpenAI lane on `/v1/chat/completions` and an Anthropic lane on `/v1/messages` with `thinkingFormat: "claude-budget"` and bearer auth, plus a provider-wide `thinkingFormat: "openai"` and a retry policy for 429.
- A nineteen-model live catalogue with bare ids, each chat model declaring the formats it actually serves, and media models tagged with `kind: "embedding"`, `"stt"` and `"tts"`.
- `serviceKinds: ["llm", "embedding", "tts"]`, an `embeddingConfig` on `/v1/embeddings`, and a `ttsConfig` on `/v1/audio/speech` whose `defaultVoice` is `cixingnansheng`, chosen because the relay rejects the OpenAI-only `alloy` id with `voice_id_invalid`. There is no `sttConfig`, because the upstream author found `/v1/audio/transcriptions` broken on the relay.
- A `PROVIDER_CAPABILITIES["hcnsec"]` table in `open-sse/providers/capabilities.js` with the multimodal limits read from the gateway pricing page.
- Supporting changes: `hcnsec` added to the OpenAI-compatible embedding provider list, an `hcnsec` entry in `src/shared/constants/ttsProviders.js` with a free-text voice field, an `hcnsec` entry in the models-discovery route, and an `hcnsec` case in the connection test utility.

### Local state

**HCNSec is already admitted in the local tree.** The prior disposition that admission was deferred does not hold against the code. [hcnsec.js](../../../open-sse/providers/registry/hcnsec.js) exists and is registered at [registry/index.js#L172](../../../open-sse/providers/registry/index.js#L172). The provider also already appears in the model-discovery configuration at [modelsConfig.js#L788](../../../src/app/api/providers/[id]/models/modelsConfig.js#L788) and [providerModelsConfig.js#L244](../../../src/app/api/providers/[id]/models/providerModelsConfig.js#L244), in the suggested-models filters at [filters.js#L54](../../../src/app/api/providers/suggested-models/filters.js#L54) and [filters.js#L68](../../../src/app/api/providers/suggested-models/filters.js#L68), in the icon maps, and in both model-select modals.

What differs is the scope of the local entry:

| Upstream #5343 | Local state | Evidence |
| --- | --- | --- |
| Dual transport with an Anthropic lane | Single OpenAI transport only | [hcnsec.js](../../../open-sse/providers/registry/hcnsec.js) |
| Provider-wide `thinkingFormat: "openai"`, retry on 429 | Absent | [hcnsec.js](../../../open-sse/providers/registry/hcnsec.js) |
| Nineteen-model live catalogue with `supportedFormats` | `models: []`, discovery is live | [hcnsec.js](../../../open-sse/providers/registry/hcnsec.js) |
| `serviceKinds: ["llm", "embedding", "tts"]` | `serviceKinds: ["llm"]` | [hcnsec.js](../../../open-sse/providers/registry/hcnsec.js) |
| `embeddingConfig` on `/v1/embeddings` | Absent | [hcnsec.js](../../../open-sse/providers/registry/hcnsec.js) |
| `ttsConfig` with `defaultVoice: "cixingnansheng"` | Absent | [hcnsec.js](../../../open-sse/providers/registry/hcnsec.js) |
| `PROVIDER_CAPABILITIES["hcnsec"]` | Absent from the capabilities table | [capabilities.js](../../../open-sse/providers/capabilities.js) has no `hcnsec` entry |
| `hcnsec` in the OpenAI-compatible embedding list | Absent | [embeddingProviders/index.js#L11-L16](../../../open-sse/handlers/embeddingProviders/index.js#L11-L16) |
| `hcnsec` in `TTS_PROVIDER_CONFIG` | Absent | [ttsProviders.js](../../../src/shared/constants/ttsProviders.js) has no `hcnsec` entry |
| `hcnsec` case in the connection test utility | Absent. The local switch falls through to the generic registry probe | [testUtils.js#L1226](../../../src/app/api/providers/[id]/test/testUtils.js#L1226) (`default:` branch) |
| `hcnsec` in the models-discovery route | **Present** under a different file. The local route was refactored to consume `fetchConnectionModels.js`, and the entry lives in `modelsConfig.js` and `providerModelsConfig.js` | [modelsConfig.js#L788](../../../src/app/api/providers/[id]/models/modelsConfig.js#L788), [providerModelsConfig.js#L244](../../../src/app/api/providers/[id]/models/providerModelsConfig.js#L244) |

### The default-voice mechanism, qualified separately

Upstream threads a `defaultVoice` through the TTS dispatcher: `synthesizeViaConfig` passes `cfg.defaultVoice` into `parseModelVoice` and hands the same value to the format handler, and `openaiCompat` falls back to `voiceId || defaultVoice || "alloy"`.

The local tree already resolves a configured default voice, through a different route. [ttsProviders/index.js#L44-L48](../../../open-sse/handlers/ttsProviders/index.js#L44-L48) calls `parseModelVoice(resolvedModel, defaultModel, cfg.defaultVoice || "", ttsModels)`, and [\_base.js#L37-L47](../../../open-sse/handlers/ttsProviders/_base.js#L37-L47) returns that third argument as `voiceId` whenever the model matches a known id. The local [genericFormats.js#L168-L179](../../../open-sse/handlers/ttsProviders/genericFormats.js#L168-L179) then sends `voice: voice || voiceId || "alloy"`. The net effect for a bare `provider/model` request is the same as upstream's.

Two smaller differences remain: the local dispatcher derives `defaultModel` from the first entry of the provider's TTS model list and does not honour a `cfg.defaultModel` override, and the local `openaiCompat` has no `defaultVoice` parameter of its own. Upstream's extra parameter is redundant given the local wiring, while the `cfg.defaultModel` override is genuinely missing.

### Classification: actual gap

HCNSec admission itself is done, so the head is not a fresh admission. Every expansion it carries is absent: the Anthropic lane, the thinking-format policy, the explicit catalogue, the embedding lane, the TTS lane and its voice default, the capabilities table, and the two provider-list entries. The models-discovery part of the head is already implemented locally under a refactored file layout.

### Held-path overlap

The local entry declares `hasFree: true`, which is surfaced as a provider flag at [providers.js#L32](../../../src/shared/constants/providers.js#L32). The upstream entry does not declare it. Any expansion that keeps the local free-provider flag and adds the upstream media lanes has to keep the two consistent, and the upstream catalogue includes an embedding and a TTS id, which a free-tier reader may not expect on a free provider. The upstream `tests/__baseline__/providers-baseline.json` has no local counterpart, because the local baseline set is [alias-baseline.json](../../../tests/__baseline__/alias-baseline.json) plus the verify scripts, so the upstream baseline edit does not apply.

### Bounded next step

Split the head by lane. The Anthropic transport and the thinking-format policy are one unit and need a `supportedFormats` guard, because the local `chatCore` honours a source-format-matched transport only when the model declares that format, and an undeclared id keeps the matched transport. The media lanes are a second unit and need the embedding and TTS list entries together with the provider config, otherwise the lane renders without a working adapter. The capabilities table is a third unit and must list only the models the upstream table actually covers. The upstream `modelsFetcher` type changes from `openai-compatible` to `openai`; the local suggested-models filters map `openai-compatible` for this provider, so that mapping has to be checked before it changes.

## #4929, arbitrary custom JSON API endpoint mapping

**Immutable diff**: base `3a978a631ad65529c06e48ce495092d5bba29f46`, head `c263809fda1f4e5153ee5e1aee815226509f25a6`. Thirty-eight files changed, roughly 1100 added lines.

**Local reference**: `4697907ce0b7563b720f70c60b11deecb3e4fd19`.

### What the upstream head adds

The head adds a new `apiType` value, `custom-json`, on an OpenAI-compatible provider node. An operator declares a base URL, a JSON request template, a response field path, an HTTP method, an auth type and optional headers, and the gateway maps an OpenAI-shaped chat request onto that endpoint.

New modules: `open-sse/config/customJson.js` (defaults and constants), `open-sse/utils/customJson.js` (template resolution), `open-sse/executors/custom-json.js` (the executor), `open-sse/services/customJson.js` (the probe), `src/shared/utils/customJsonForm.js` and a `CustomJsonFields` dashboard component, plus a `CUSTOM_JSON_API.md` guide and five test files.

Existing paths are rewired: `apiType` accepts `custom-json` in the node create and update routes, the provider create and validate routes, and `resolveOpenAICompatibleApiType` in [provider.js](../../../open-sse/services/provider.js). The executor is selected in [default.js](../../../open-sse/executors/default.js), `BaseExecutor` gains a `buildMethod` hook, `chatCore` forces non-streaming for the custom JSON lane, and the chat and combo layers stop retrying or failing over after an ambiguous business response.

Upstream's own hardening is real and worth keeping: `__proto__`, `prototype` and `constructor` are blocked as template keys and field-path segments, the template size is capped at 64 KB and the nesting depth at 32, a fixed list of headers such as `host`, `content-length` and `authorization` cannot be configured, the auth header value is redacted in the request log, the retry policy is zero attempts because a business request may have side effects, and a no-fallback marker stops account and combo replay.

### Local state

The feature does not exist locally at all. `customJson` and `custom-json` appear nowhere under `src/`, `open-sse/` or `tests/`. None of `open-sse/config/customJson.js`, `open-sse/executors/custom-json.js`, `open-sse/services/customJson.js`, `open-sse/utils/customJson.js`, `src/shared/utils/customJsonForm.js`, the `CustomJsonFields` component or `CUSTOM_JSON_API.md` exists.

The local node system is stricter, and this is the security finding of the head:

- **Node creation.** [provider-nodes/route.js#L14-L19](../../../src/app/api/provider-nodes/route.js#L14-L19) restricts node types to `openai-compatible`, `custom-embedding`, `anthropic-compatible` and `systemone-compatible`. Every create, update and repository write goes through [validateNode.js](../../../src/lib/providerNodes/validateNode.js), which calls `assertOutboundUrlAllowed` on the base URL before and after normalisation.
- **The guard itself.** [outboundUrlGuard.js](../../../open-sse/utils/outboundUrlGuard.js) resolves the mode from `OMNIROUTE_ALLOW_PRIVATE_PROVIDER_URLS` and `OMNIROUTE_ALLOW_LOCAL_PROVIDER_URLS`. Mode `block-metadata` is the default and rejects cloud-metadata hosts and IPv4 link-local addresses while allowing LAN and loopback, mode `public-only` rejects every private and LAN host, and mode `none` is the explicit full opt-in. The guard also installs an Undici dispatcher that validates every DNS answer used by the socket, which closes the rebinding path.
- **Node probing.** [provider-nodes/validate/route.js](../../../src/app/api/provider-nodes/validate/route.js) uses `guardedProbeFetch` with `redirect: "manual"` and a ten-second bound, rather than a bare fetch.
- **Operator authorisation.** Node creation and update require an operator session through `canManageAccessConfig`.

The upstream head has no equivalent on the creation path. The upstream base version of `src/app/api/provider-nodes/route.js` stores `baseUrl.trim()` with no URL guard of any kind, and the upstream `normalizeCustomJsonConfig` only checks that the URL parses, that the scheme is `http:` or `https:`, that it carries no embedded credentials and that it has no fragment. The upstream `provider-nodes/validate` route does call `assertPublicUrl`, and the custom JSON probe is inserted after that check, so the probe path is guarded upstream. The runtime path is not: `CustomJsonExecutor` inherits `BaseExecutor`, which calls `proxyAwareFetch` at [base.js](../../../open-sse/executors/base.js), and the local `proxyAwareFetch` at [proxyFetch.js#L1023](../../../open-sse/utils/proxyFetch.js#L1023) applies no outbound URL guard. The local runtime fetch path is not guarded either, but locally the guard already ran at node creation, so a cloud-metadata or private address cannot be stored in the first place.

### Classification: actual gap

The feature is absent, and the upstream base URL handling is weaker than the local guard. A verbatim port would add an operator-supplied outbound endpoint whose stored URL is never passed through `assertOutboundUrlAllowed`, which is exactly the shape that turns a gateway into an SSRF pivot against cloud metadata or an internal service.

### Held-path overlap

This is the head with the sharpest conflict. The local SSRF guard at node creation is a security control, and the upstream hunks for `src/app/api/provider-nodes/route.js` and `src/app/api/provider-nodes/[id]/route.js` would introduce a base URL that skips it. Landing those hunks as written would weaken an existing control and must not be treated as a neutral port. No account-access waiver applies to this head, and none was used.

### Bounded next step

Port in three units, in this order. First, the configuration layer: the constants and the template resolver, which are pure functions and carry the upstream hardening forward unchanged, including the blocked keys, the blocked headers, the size cap, the depth cap and the field whitelist. Second, the executor and the node plumbing, with the custom JSON base URL routed through the existing `validateProviderNode` path so that `assertOutboundUrlAllowed` runs on creation and on update, and with the upstream no-fallback and zero-retry semantics preserved. Third, the dashboard form and the probe, with the probe using `guardedProbeFetch` rather than the bare `fetch` the upstream service uses. The upstream `apiType` list in [validateNode.js](../../../src/lib/providerNodes/validateNode.js) is `["chat", "responses"]` locally and must gain `custom-json` only alongside the guard, never before it.

## Method notes and limits

- Every claim above rests on the immutable compare diff and the local tree at `4697907ce0b7563b720f70c60b11deecb3e4fd19`. No live pull-request head was consulted.
- The upstream provider behaviour claims for HCNSec (voice ids, the broken transcription endpoint, the `voice_id_invalid` rejection) are the upstream author's own probe results, quoted as such and not re-verified from this machine.
- The local suite was not executed for this report. The test references cited are the tests that exist in the tree and that pin the current behaviour; they were read, not run.
- Classification `unresolved` was not used for any head: each of the five produced a determinate answer from the diff and the local source.
