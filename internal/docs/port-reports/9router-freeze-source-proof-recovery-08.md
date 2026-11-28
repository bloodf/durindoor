# Frozen source-proof recovery 08

Freeze: 2026-11-27T23:49:25.752045+00:00, upstream master `5ae63d22847e07042e235b40e1d926b65e509013`. Downstream inspected at `1106e52b962913b4b44ba76bc56d03288c721eb3`. The exact base/head GitHub compare diffs below returned HTTP 200. They are historical source evidence, not current PR or live-provider evidence. This report does not establish overall parity. No runtime tests or live calls were performed; cited tests describe existing coverage, not a new pass.

## Row 663: #3879

[Primary row, line 21](9router-freeze-pr-dispositions-0651-0675.md) and [prior row, line 148](1073-nov26-midday.md). [Frozen comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...b75fcdd9737bab50621a153dacab07b849953422), base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, head `b75fcdd9737bab50621a153dacab07b849953422`.

The six-file diff changes independent model/account expiry checks, uses the later applicable expiry for auth retry timing, retains `delta.images`, and adds lock, image and trailing-image tests. Locally [accountFallback.js](../../../open-sse/services/accountFallback.js) implements both independent checks and the later expiry; [connectionLocks.js](../../../src/sse/services/auth/connectionLocks.js) consumes the latter. [streamHelpers.js](../../../open-sse/utils/streamHelpers.js) retains image deltas. Existing [lock tests](../../../tests/unit/model-lock-precedence.test.js) and [image tests](../../../tests/unit/port-3521-generated-image-stream.test.js) cover parts of that contract. The prior already-present claim remains partial: trailing image after a terminal chunk and the full auth retry behavior were not proven here.

**Disposition: unresolved behavior gap.** Compare the pinned trailing-image test and auth cases with the current streaming and selection paths before deciding parity; flag any root-owned auth claim rather than duplicate it.

## Row 670: #3869

[Primary row, line 28](9router-freeze-pr-dispositions-0651-0675.md) and [prior row, line 152](1073-nov26-midday.md). [Frozen comparison](https://github.com/decolua/9router/compare/eb712ca821f0ba6bc41043fbd14494c5af5daba5...b1107b86ff35495c7c7aa3bfeca732b611898ca6), base `eb712ca821f0ba6bc41043fbd14494c5af5daba5`, head `b1107b86ff35495c7c7aa3bfeca732b611898ca6`.

The ten-file diff adds the provider catalog, alias and baseline entries, model-specific capabilities and effort choices, opt-in thinking conversion, provider probe and validation, and provider tests. The local [registry](../../../open-sse/providers/registry/baseten.js) confirms registration only. The pinned metadata and conversion need comparison with [capabilities](../../../open-sse/providers/capabilities.js), [thinking levels](../../../open-sse/providers/thinkingLevels.js), [thinking conversion](../../../open-sse/translator/concerns/thinkingUnified.js), and the local probe and validation paths. The pinned test is source evidence; it was not run against a live provider.

**Disposition: unresolved behavior gap.** Compare each model's effort/opt-in behavior, validation and probe with the pinned test and local baselines; registration alone is insufficient.

## Row 672: #3866

[Primary row, line 30](9router-freeze-pr-dispositions-0651-0675.md) and [prior row, line 154](1073-nov26-midday.md). [Frozen comparison](https://github.com/decolua/9router/compare/eb712ca821f0ba6bc41043fbd14494c5af5daba5...0a5306b43f832265205b72c3ac3fc2acb44a08b2), base `eb712ca821f0ba6bc41043fbd14494c5af5daba5`, head `0a5306b43f832265205b72c3ac3fc2acb44a08b2`.

The four-file diff adds a 30-second per-kind and internal/full cache, stale-while-revalidate, in-flight sharing, retention of a nonempty stale result on empty refresh, retry after errors, and forced fresh exact lookup after a miss. It updates lookup tests and adds cache tests. Local [list](../../../src/app/api/v1/models/route.js) and [lookup](../../../src/app/api/v1/models/%5B...model%5D/route.js) filter the built list for the request; the prior report says settled results are deliberately not cached. Authorization and per-request discovery options must remain part of any comparison. The earlier performance exclusion does not establish equivalence, and no startup performance was measured.

**Disposition: explicit behavior gap.** Settled stale-result caching is not established locally; assess freshness, invalidation, authorization isolation and lookup behavior against the pinned tests before any root-coordinated work.

## Row 675: #3861

[Primary row, line 33](9router-freeze-pr-dispositions-0651-0675.md) and [prior row, line 83](1072-nov21-open-ledger-d.md). [Frozen comparison](https://github.com/decolua/9router/compare/f01fb909e37189008080632ddaf404f096345cde...fca6da4255ecf6c4970c9c204511ee19c55964c6), base `f01fb909e37189008080632ddaf404f096345cde`, head `fca6da4255ecf6c4970c9c204511ee19c55964c6`.

The eleven-file diff spans Qoder SSE role cleanup, streaming selection, forced SSE-to-JSON tool-name restoration, Qwen/Llama capability patterns, Kimi and Claude effort conversion, tool ID guards, the four-breakpoint cache cap, Gemini schema normalization, Claude translation/cloaking and reasoning injection. Local [Claude cache handling](../../../open-sse/translator/formats/claude.js) counts breakpoints and [SSE-to-JSON handling](../../../open-sse/handlers/chatCore/sseToJsonHandler.js) includes decloaking. These observations do not prove all branches equivalent. The prior patch-marker claim is retained only as partial evidence.

**Disposition: unresolved behavior gap.** Compare all eleven logical areas and existing translator, tool-identity and cache-breakpoint tests against the pinned changes, including response formats and malformed inputs.

## Row 838: #3206

[Primary row, line 19](9router-freeze-pr-dispositions-0826-0850.md). [Frozen comparison](https://github.com/decolua/9router/compare/15223724c3e1ad898e84ef6e0cc1686cbafc8290...f3ab6f4d09f0b2d1cc531276dbd274d0f8843954), base `15223724c3e1ad898e84ef6e0cc1686cbafc8290`, head `f3ab6f4d09f0b2d1cc531276dbd274d0f8843954`.

The 20-file diff adds an optional `API_PORT` listener defaulting to loopback, with exact-or-child path checks for `/v1`, `/v1beta`, `/responses`, and `/codex`. Its shared scope also changes key management UI and routes, schema/migration/repositories and usage, key policy and chat/auth enforcement, RPM limiting, provider reset cooldown, provider settings and an RPM test. Local [custom-server.js](../../../custom-server.js) has a gateway server but this inspection found no `API_PORT` or `API_HOSTNAME` listener. Local [auth](../../../src/sse/services/auth.js), [RPM limiter](../../../src/sse/services/rpmLimiter.js), and [account fallback](../../../open-sse/services/accountFallback.js) contain related controls; their existence does not prove the shared diff's policy or persistence contract.

**Disposition: explicit listener behavior gap, shared scope unresolved.** Flag listener ownership and existing root/auth/review claims; compare path isolation, key expiry/budget/allowlist, RPM, cooldown parsing and persistence with offline tests before proposing any implementation. Review lane retains merge lock and OmniRoute ownership.
