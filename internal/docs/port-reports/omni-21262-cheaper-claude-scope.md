# OmniRoute #21262 source parity: Cheaper Inference Claude scope

Read-only source parity pass, 2026-11-27. No product, test, or script edits. No GitHub writes, provider calls, credentials, installs, or full suites. This is not global parity and not a completed port.

## Pins

| Side | Pin | Source |
|---|---|---|
| Source PR | [cheaper-inference/OmniRoute#21262](https://github.com/cheaper-inference/OmniRoute/pull/21262), open, live head `bacea4356e06f06e95f6263c79b30ba5ae63ddd0` | Public `api.github.com` read, unauthenticated, 2026-11-27. Head `updated_at` 2026-11-27T19:06:42Z, base `44812b66fdff9e420d92aee4645a61546fe89f43`, 9 commits. |
| Recorded head | `0b39f717b1c99d3c5b3fa463b00fa7641ba319af` | [1073-nov26-am.md](1073-nov26-am.md) row 7, verdict Ported. |
| Recorded CI-only head | `339a65dc2bd6346a91053c0d669486c4846f4316` | [1073-nov26-midday.md](1073-nov26-midday.md) row 2, verdict Already present. |
| Local | branch `orq/tp5znk/omni-21262-cheaper-claude-scope-a1`, HEAD `2d2e6cb0b9ffa72884ccb971ca1d1500f3957225` at start | `git rev-parse`, worktree clean at start. |

The live `gh` CLI had no credentials under the stripped environment. The head and file reads were therefore made unauthenticated against public endpoints, using a private HOME under `/var/tmp`.

## Source drift since the recorded head

The commits on the PR after `0b39f717` are `339a65dc2bd6` (CI retrigger), `db88a2dd39cc` (merge of base release, 293 base commits), and `bacea4356e06` (one test-file commit). The compare of `0b39f717...bacea435` is dominated by base-branch history and is not used as evidence.

The PR-touched paths were fetched at both heads with the contents API and diffed:

| PR-touched path | Recorded `0b39f717` vs live `bacea435` | Finding |
|---|---|---|
| `changelog.d/fixes/cinf-claude-native-messages-prompt-cache.md` | identical | none |
| `open-sse/config/providers/registry/cheaperinference/index.ts` | identical | none |
| `open-sse/executors/cheaperinference.ts` | identical | none |
| `open-sse/handlers/chatCore/executionCredentials.ts` | identical | none |
| `open-sse/handlers/chatCore/upstreamBody.ts` | identical | none |
| `tests/unit/chatcore-upstream-body.test.ts` | identical | none |
| `tests/unit/cheaperinference-claude-native-messages.test.ts` | identical | none |
| `tests/unit/suffix-effort-propagation.test.ts` | identical | none |
| `open-sse/handlers/chatCore.ts` | differs by one hunk around `#20969` model-lock echo | Base drift. The same lines exist verbatim in base blob `44812b66`. Not PR-owned. |
| `tests/unit/kea-9625-effort-variant-catalog.test.ts` | absent at recorded head, present at live head | Test-only, arriving through the base merge and then edited by `bacea4356e06` (28 additions, 11 deletions). No source behavior. |

Result: no PR-owned source behavior changed since the recorded disposition. The recorded "Ported" verdict for the native-route port stands. The head pin is updated here, and no port work is redone.

## Classification

### Already present (verified by reading local source)

1. **Native `/v1/messages` route for Cheaper Inference Claude models.** The Claude transport is `format: "claude"` at `baseUrl` `https://api.cheaperinference.com/v1/messages`, with `nativeTokenCount: false` and bearer auth plus `anthropicVersion: true`. See [cheaperinference.js](../../../open-sse/providers/registry/cheaperinference.js) (transports block, around lines 63–82). Thirteen model entries carry `targetFormat: "claude"`. Consumers: `anthropicVersion` in [default.js](../../../open-sse/executors/default.js) lines 292 and 299; `nativeTokenCount === false` skips the `count_tokens` preflight in [countTokensCore.js](../../../open-sse/handlers/countTokensCore.js) line 70.

2. **Billing line stripped on the Messages route.** `BILLING_LINE` and `stripBillingLine` in [cheaperinference.js](../../../open-sse/providers/registry/cheaperinference.js); `clampCheaperInferenceBody` is wired as `clampRequestBody` (line 61) and applied in [default.js](../../../open-sse/executors/default.js) line 481. Responses-shaped bodies get `store:false` instead.

3. **Local test coverage of the native route.** [port-omniroute-21262-cinf-claude-messages.test.js](../../../tests/unit/port-omniroute-21262-cinf-claude-messages.test.js): cache_control kept and billing line dropped (line 60; assertions at 81–82), OpenAI Chat client sent to the same Messages route (line 86), non-Claude model stays on Chat Completions (line 99). Not executed in this pass.

4. **Translator pivot untouched.** The non-same-format branch opens at [translator/index.js](../../../open-sse/translator/index.js) line 300. The Claude final step (`targetFormat === FORMATS.CLAUDE`, lines 437–468) sits outside that branch and has no early return between lines 280 and 470. Same-format return is at lines 508–509. No fragile pair was changed.

5. **Cache TTL injection (current TTL work).** Present at HEAD, not a gap:
   - Setting and env parsing: `CLAUDE_CACHE_TTL` default, `parseClaudeCacheTtl`, `resolveClaudeCacheTtl` in [runtimeConfig.js](../../../open-sse/config/runtimeConfig.js) lines 400–409.
   - Conversation and head anchors: `conversationCacheControl` and `raiseConversationCacheTtl` in [claude.js](../../../open-sse/translator/formats/claude.js) (lines 138, 142, 394), `anchorClaudeCache` (line 350), and `prepareClaudeRequest` with `messageCacheTtl` (lines 1024, 1071, 1255).
   - Translator path for Claude targets: [translator/index.js](../../../open-sse/translator/index.js) line 457 passes `messageCacheTtl: translationContext?.claudeCacheTtl` into `prepareClaudeRequest`. [chatCore.js](../../../open-sse/handlers/chatCore.js) line 857 supplies `claudeCacheTtl` in the translation context.
   - Settings feed: [dispatch.js](../../../src/sse/handlers/chat/singleModel/dispatch.js) line 81 and [settingsSchema.js](../../../src/lib/settings/settingsSchema.js) line 276.
   - Ancestry: `59c4cfb6b84` (port #5884 backend) and `35b34515140` (dashboard control) are ancestors of local HEAD.

   **Path for Cheaper Inference.** `cheaperinference` is not in `NATIVE_PAIRS` ([clientDetector.js](../../../open-sse/utils/clientDetector.js) lines 8–13), so `passthrough` is false at [chatCore.js](../../../open-sse/handlers/chatCore.js) line 561. The chatCore-level `anchorClaudeCache` calls at lines 1185 and 1818 are passthrough-only and do not run for this provider. TTL reaches Cheaper Inference Claude requests through the translator's `prepareClaudeRequest` call, for both translated and same-format Claude requests.

6. **No Cheaper Inference-specific response or handler code.** Grep for `cheaper` under `open-sse/handlers` hits only unrelated provider ports (renderhour, aihorde). Responses use the generic Claude translator path.

### Verified gap, not Claude-scope or recorded as deferred

7. **Recorded deferrals (verified absent).** Upstream default-thinking, dedup-key, and connection format-override behavior for Cheaper Inference has no local counterpart. Local `open-sse/handlers/chatCore/` contains no `executionCredentials` or `upstreamBody` modules, and grep finds no Cheaper Inference hook there. The recorded disposition already excludes these; porting them needs an owner decision.

8. **Upstream gzip/upload path for Chat and Responses (absent, not Claude).** The upstream executor's `sendCIPayload` applies only to Chat and Responses; Messages uses plain JSON, and the executor sets `anthropic-version` on the Messages URL (upstream `open-sse/executors/cheaperinference.ts`, around lines 85–86 and 133–136, fetched read-only). No local Cheaper Inference gzip path exists. This is outside the Claude scope.

### Unresolved (reason stated)

9. **PR commit `578f15a` "preserve Cheaper Inference Claude effort".** Local registry has zero `effort` hits (`cheaperinference.js`). The upstream effort tests (`kea-9625-effort-variant-catalog`, `suffix-effort-propagation`) have no local equivalents under those names. Whether local generic effort or suffix handling already covers the Claude models is not verified here; that needs a read of the effort-suffix path, which is outside this pass's source set.

10. **Cheaper Inference-specific TTL test.** TTL code is present on the Cheaper Inference path (item 5), but no test under `tests/unit/claude-cache-ttl*.test.js` mentions `cheaperinference`. Coverage is verified absent for this route. Whether it is a bug is not established; the code path reads correct.

## Stale record

[2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md) line 73 says no `claudeCacheTtl` setting or `CLAUDE_CACHE_TTL` default exists locally. That is contradicted by HEAD (item 5, commits `59c4cfb6b84` and `35b34515140`). It is recorded here only. It is outside this unit's allowed paths and was not edited.

## Active ownership

- This unit owns this report only. Ownership of the Cheaper Inference route after the recorded port is not named in the repository. Unresolved.
- No unreviewed patches from other workers were used. Only public source reads and local reads were used.

## Proposed future mock regressions (not written)

- Cheaper Inference Claude, translated path, `claudeCacheTtl` `"1h"`: conversation breakpoint 1h, system and tool heads 1h. Also `"5m"`: conversation 5m, heads stay 1h. Mock with stubbed global `fetch`, as well as the proxy fetch.
- Claude Code client on `cheaperinference` (same-format, no passthrough): billing line stripped, client markers kept, TTL applied by the translator path.
- Keep the existing non-Claude guard (test line 99) unchanged.

## Verification

Evidence command for this unit: `test -s internal/docs/port-reports/omni-21262-cheaper-claude-scope.md && timeout 300 node scripts/check-docs.mjs && git diff --check`. Result is recorded in the final message of the pass.
