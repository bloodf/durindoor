# 4850 production fixture fidelity

This note records the F5 fixture correction on parent `e25d7d0239adcab0342a87c3f9951c6a0f7ce2b3`. It does not change production helpers, the resolver, the #5802 test, compact fixtures, or affinity fixtures. It does not qualify any later head.

## Source convention

`resolvedModelHeaders(provider, model)` in `open-sse/utils/routeResponseHeaders.js` writes `x-durindoor-model` as `<provider>/<model>` when the provider is a safe header token, otherwise the bare model. It adds `x-durindoor-context-window` only when capability lookup reports a known positive finite window.

Successful chatCore responses spread that object:

- `open-sse/handlers/chatCore/streamingHandler.js` success SSE headers
- `open-sse/handlers/chatCore/nonStreamingHandler.js` native Gemini, synthetic SSE, and JSON success headers
- `open-sse/handlers/chatCore/sseToJsonHandler.js` Responses and Chat Completions success headers

`createErrorResult` in `open-sse/utils/error.js` does not set those headers. `buildChatCoreOptions` passes `modelInfo` as `{ provider, model }` for the attempt that actually runs.

`withRouteResponseHeaders` returns the same response when the response is not ok, or when `DURINDOOR_ROUTE_HEADERS` matches `/^(?:0|false)$/i`. On that opt-out it adds no `x-durindoor-provider` and no `x-durindoor-attempts`. When the switch is on and the response already has `x-durindoor-model` equal to the bare model or `<provider>/<model>`, it keeps that value.

Pure native probe, from `tests/`, private `HOME`/`DATA_DIR`/`TMPDIR`/`XDG_CACHE_HOME`:

```text
resolvedModelHeaders("openai", "gpt-4o")
{"x-durindoor-model":"openai/gpt-4o","x-durindoor-context-window":"128000"}
resolvedModelHeaders("openai", "gpt-4o-mini")
{"x-durindoor-model":"openai/gpt-4o-mini","x-durindoor-context-window":"128000"}
resolvedModelHeaders("codex", "gpt-5.3-codex")
{"x-durindoor-model":"codex/gpt-5.3-codex","x-durindoor-context-window":"400000"}
```

## F5

Accepted. The production fixture mocked `handleChatCore` and never applied `resolvedModelHeaders`. Success assertions therefore pinned bare models (`gpt-4o`, `gpt-4o-mini`, `gpt-5.3-codex`). Those strings are what `withRouteResponseHeaders` records when the core header is absent, not what production chatCore serves.

Rejected as a source defect. The enabled path already keeps a qualified core header. Operator opt-out already keeps that pre-existing served model and context window, and it does not add provider, attempts, the new trace headers, or a new CORS expose list. The blanket expectation that a successful opt-out response has zero `x-durindoor-*` headers was the inaccurate fixture claim. Failed mock results stay undecorated, matching `createErrorResult`.

F6 and F7 remain source notes outside this order. No production file was edited. `identity01644` paths were not edited.

## Historical e25 pass

The review of `e25d7d0239adcab0342a87c3f9951c6a0f7ce2b3` recorded that the production assertions passed while expecting the bare model. That scoped pass is a historical execution of the old expectations. It is not this fixture-fidelity correction, and it is not qualification of a later head.

## Red, then green

On that parent, with only the literal assertion `x-durindoor-model === "openai/gpt-4o"` added to the direct success case, the mock still returned `gpt-4o`.

`/var/tmp/dd-orq.f5fix/red-direct.log`, exit 1. One failed, 25 skipped. Assertion at `tests/unit/route-attribution-production-4850.test.js:164`: expected `gpt-4o` to be `openai/gpt-4o`.

The mock now calls the real helper with that attempt's `modelInfo.provider` and `modelInfo.model` and sets the returned headers on the existing success `Response`. It does not stamp `success: false` results. It does not replace a planted `x-durindoor-model`, so the legacy spoof, forged opt-out, and registered-header negative cases still see the header they planted. Expected public values in the test are literals, not a second call to the helper.

Opt-out success for `openai/gpt-4o` keeps `x-durindoor-model: openai/gpt-4o` and `x-durindoor-context-window: 128000`, and it has no provider, attempts, trace headers, or `access-control-expose-headers`. Opt-out 502 still has no route headers. Fallback and nested success expect `openai/gpt-4o-mini`. Compact success expects `codex/gpt-5.3-codex` and context `400000`. Vision success expects the resolved `openai/gpt-4o` header and context `128000`, not the requested MiniMax window.

`/var/tmp/dd-orq.f5fix/evidence.log`, exit 0. Five files, 58 tests:

- `unit/route-attribution-production-4850.test.js`: 26
- `unit/route-attribution-contract-4850.test.js`: 13
- `unit/port9r-5802-resolved-model-headers.test.js`: 8
- `unit/codex-compact-chatcore.test.js`: 10
- `unit/codex-compact-route.test.js`: 1

Command, from `tests/`, `timeout 295`, private `HOME`/`DATA_DIR`/`TMPDIR`/`XDG_CACHE_HOME`, `--maxWorkers=2`. No full suite, build, browser, network provider, or service run.

## Lint and docs

`pnpm exec eslint tests/unit/route-attribution-production-4850.test.js` with private `HOME`/`DATA_DIR`/`TMPDIR`/`XDG_CACHE_HOME`: exit 0, no diagnostics. Log: `/var/tmp/dd-orq.f5fix/eslint-pnpm.log`.

A direct `node node_modules/eslint/bin/eslint.js` invocation could not resolve `next/dist/compiled/babel/eslint-parser` from the pnpm store link of `eslint-config-next`. That is the install layout, not a fixture diagnostic. Log: `/var/tmp/dd-orq.f5fix/eslint.log`.

Repository oxlint excludes tests. No production file changed, so oxlint was not pointed at source.

`node scripts/check-docs.mjs` with the same private directories and `timeout 295`: exit 0, documentation integrity checks passed. Log: `/var/tmp/dd-orq.f5fix/docs.log`. `git diff --check`: exit 0. Log: `/var/tmp/dd-orq.f5fix/diff-check.log`.
