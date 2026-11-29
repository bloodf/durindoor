# CheaperInference Claude cache TTL regression coverage

Coverage-only follow-up to `report4c606053821f`. OmniRoute #21262, source head
`bacea4356e06f06e95f6263c79b30ba5ae63ddd0`.

The previous pass established the source path but left the provider-specific
regression uncovered: no test under `tests/unit/claude-cache-ttl*.test.js`
mentioned `cheaperinference`, so nothing pinned the outbound Claude request
that Cheaper Inference actually receives. This pass adds that coverage on the
real routing/executor/translator path. No production file, no existing test and
no baseline file was edited; the only changes are
`tests/unit/cheaperinference-claude-cache-ttl.test.js` and this report.

## Pins

| Item | Value |
|---|---|
| Source PR | cheaper-inference/OmniRoute#21262, head `bacea4356e06f06e95f6263c79b30ba5ae63ddd0` |
| Prior scope report | [omni-21262-cheaper-claude-scope.md](omni-21262-cheaper-claude-scope.md) |
| Carried-forward commit | `0462d2b3ac` (`test: cover CheaperInference Claude cache TTL`), cherry-picked onto this branch as `abda0c7c8c` |
| Branch | `orq/tp5znk/test-cheaperinference-claude-cache-ttl-a1-l2` |
| Base | `e53badebc2` (`orq/tp5znk/integration`) |

The upstream head, the freeze state and the recorded ownership are unchanged by
this pass. `0462d2b3ac` is preserved in history; its test file was rewritten in
the working tree by this pass and is superseded by the file committed here.

## The path under test

Read on this tree, not assumed:

1. **Transport selection.** `cheaperinference` registers a `claude` transport
   with `baseUrl` `https://api.cheaperinference.com/v1/messages`,
   `nativeTokenCount: false` and bearer auth plus `anthropicVersion`
   ([cheaperinference.js](../../../open-sse/providers/registry/cheaperinference.js),
   lines 63-81). `resolveTransport` picks it from the model's `targetFormat`
   ([provider.js](../../../open-sse/services/provider.js), line 152), and
   `buildUrl` returns the transport base URL unchanged
   ([default.js](../../../open-sse/executors/default.js), line 740).
2. **Routing.** `handleChatCore` detects the client and decides passthrough with
   `isNativePassthrough` ([chatCore.js](../../../open-sse/handlers/chatCore.js),
   line 561). `NATIVE_PAIRS` maps the `claude` client to `claude`/`anthropic`
   only ([clientDetector.js](../../../open-sse/utils/clientDetector.js), lines
   8-13, 66), so **Cheaper Inference is not a native pair**. The
   `anchorClaudeCache` calls at chatCore lines 1185 and 1818 are
   passthrough-only and therefore never run for this provider. TTL reaches the
   wire through the translator instead.
3. **Translator.** The non-passthrough branch calls `translateRequest` with
   `claudeCacheTtl` in the translation context (chatCore line 857), and the
   Claude final step passes it to `prepareClaudeRequest` as `messageCacheTtl`
   ([translator/index.js](../../../open-sse/translator/index.js), line 457). The
   conversation anchor is chosen by `conversationCacheControl`
   ([claude.js](../../../open-sse/translator/formats/claude.js), line 137) and
   applied in `prepareClaudeRequest` (line 1024, marker computed at line 1071);
   the system and tool head anchors are always pinned to 1h.
4. **TTL resolution.** `resolveClaudeCacheTtl` ([runtimeConfig.js](../../../open-sse/config/runtimeConfig.js),
   lines 401-409) maps an absent setting to the environment default and any
   present setting through `parseClaudeCacheTtl`, where only `1h` is long and
   everything else is `5m`. The settings value reaches chatCore from
   `chatSettings.claudeCacheTtl`
   ([dispatch.js](../../../src/sse/handlers/chat/singleModel/dispatch.js), line 81).
5. **Executor.** The Claude wire is serialized with `stringifyWellFormed` and
   POSTed ([base.js](../../../open-sse/executors/base.js), lines 520-527); the
   bearer token and `anthropic-version` are applied from the transport auth
   descriptor ([default.js](../../../open-sse/executors/default.js), line 825),
   and the provider clamp (`stripBillingLine`) runs in `transformRequest`
   (default.js line 481).

## What the new test pins

[tests/unit/cheaperinference-claude-cache-ttl.test.js](../../../tests/unit/cheaperinference-claude-cache-ttl.test.js)
drives the real `handleChatCore` path with the network as the only mocked
boundary. The outbound request is captured where it leaves, and every
assertion is a literal value comparison on the parsed body or the headers.
There is no string search and no snapshot comparison.

| Case | Input | Pinned outbound result |
|---|---|---|
| explicit 5m | `claudeCacheTtl: "5m"` | `system` last block `cache_control: {type:"ephemeral", ttl:"1h"}`; assistant turn `cache_control: {type:"ephemeral"}` |
| explicit 1h | `claudeCacheTtl: "1h"` | assistant turn `cache_control: {type:"ephemeral", ttl:"1h"}`; system head still 1h |
| environment fallback | no persisted TTL (`getSettings().claudeCacheTtl` is `undefined`), `CLAUDE_CACHE_TTL=1h` | assistant turn `cache_control: {type:"ephemeral", ttl:"1h"}` |
| settings over environment | persisted `claudeCacheTtl: "5m"` with `CLAUDE_CACHE_TTL=1h` | assistant turn `cache_control: {type:"ephemeral"}` |
| explicit unsupported value | `claudeCacheTtl: "30m"` with `CLAUDE_CACHE_TTL=1h` | assistant turn `cache_control: {type:"ephemeral"}` (an explicit value never inherits the environment) |
| Claude Code client | `user-agent: claude-cli/2.0.0`, client marker `ttl:"1h"`, setting `5m` | `isNativePassthrough("claude","cheaperinference") === false`; billing line stripped from `system`; system head 1h; assistant turn keeps the client's own 1h |

Every case also pins the endpoint `https://api.cheaperinference.com/v1/messages`,
`authorization: Bearer test-key`, `x-api-key` absent,
`anthropic-version: 2023-06-01`, `model: claude-sonnet-4.6`, `max_tokens: 64`
and `stream: false`, plus the full `messages` array by deep equality.

Two contract details are worth naming explicitly:

- The **head anchors stay 1h** for every setting. Only the conversation anchor
  follows the TTL.
- The **client's own 1h request wins** over a 5m setting
  (`clientMessageCacheControl`, claude.js line 132). The Claude Code case pins
  that behaviour on this route.

The test is hermetic: `DATA_DIR` is redirected to a fresh directory under
`TMPDIR` before the settings store is imported, so a run cannot write to the
host data directory, and `vi.unstubAllEnvs()` in `afterAll` returns the
worker's `DATA_DIR` and `CLAUDE_CACHE_TTL` to their original values.

## Evidence

Command (the unit's payload, run through the task-owned isolated runner that
replaces the environment with a private `HOME`, `DATA_DIR`, `TMPDIR` and
caches, and carries no credentials):

```text
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f unit/cheaperinference-claude-cache-ttl.test.js && timeout 300 node node_modules/vitest/vitest.mjs run unit/cheaperinference-claude-cache-ttl.test.js unit/claude-cache-ttl.test.js --maxWorkers=2'
```

Result: exit code `0`.

```text
 ✓ unit/claude-cache-ttl.test.js (22 tests) 1164ms
 ✓ unit/cheaperinference-claude-cache-ttl.test.js (6 tests) 319ms

 Test Files  2 passed (2)
      Tests  28 passed (28)
```

The runner log shows the real route, for example:

```text
[DBG:FETCH] CHEAPERINFERENCE → https://api.cheaperinference.com/v1/messages | model=claude-sonnet-4.6 | body=389B
[DBG:FETCH] CHEAPERINFERENCE ← 200 | ttft=1ms | ct=application/json
```

A wider related batch was also green, to confirm the new file does not leak
state into its neighbours:

```text
timeout 300 node node_modules/vitest/vitest.mjs run unit/cheaperinference-claude-cache-ttl.test.js unit/port-omniroute-21262-cinf-claude-messages.test.js unit/claude-cache-ttl-order.test.js unit/review-x-claude-ttl.test.js unit/claude-cache-ttl-control.test.js --maxWorkers=2
 Test Files  5 passed (5)
      Tests  14 passed (14)
```

### Worker dependency situation, stated honestly

This worker checkout ships **no local test dependency install**: `tests/node_modules`
was absent, so the command above could not start from the worktree alone. No
install was performed, and no source-only dependency was added, because the
unit forbids it.

To execute the suite rather than ship an unverified test, the repository's own
pinned install was linked in from the primary checkout
(`/home/cortexos/Developer/github.com/bloodf/durindoor-sync`): the gitignored
`tests/node_modules` and `node_modules` paths in the worktree were symlinks to
the primary checkout's installs (`vitest 4.1.12`, matching
`tests/package.json` `devDependencies` and the committed lockfile). No
lockfile, manifest or source file was changed, and nothing was downloaded.
Both symlinks were removed again after the run, so this worktree stays
dependency-free and no later `pnpm install` can write through a link into the
primary checkout.

Consequences the reader must weigh:

- The gate still owns the authoritative run. It should re-execute the command
  above with its own provisioned pinned dependencies. This pass does not
  substitute for that run.
- The passing result above is real evidence for the assertions, and the
  absence of a local install is **not** a product blocker.

### Host side effect found and reverted

An early local run of the carried-forward `0462d2b3ac` test file (which wrote
settings through the default data directory) created the settings row
`{"claudeCacheTtl":"5m"}` in the host's `~/.9router/db/data.sqlite`. That row
was removed again in the same session, restoring the empty settings blob
verified against the `schema-37-to-38` backup, which also has no settings row.
The new test file does not repeat this: it redirects `DATA_DIR` to a temporary
directory before importing the settings store.

## Coverage limits

- The **network is mocked**. There is no live provider call, no real upstream
  acceptance, and no proof that the gateway honours a 1h breakpoint. The
  synthetic upstream response is fabricated by the test.
- The mock covers the **outbound request only**. Cache lifetime, cache hit
  accounting and the provider's own TTL validation are out of scope and
  unproven.
- No browser and no dashboard surface was exercised. The settings precedence is
  proven at the store and the dispatcher contract, not in the UI.
- The environment default is exercised with `CLAUDE_CACHE_TTL=1h`, which is the
  value the source treats as the long TTL. The short environment default
  (`5m`) is already covered by
  [claude-cache-ttl.test.js](../../../tests/unit/claude-cache-ttl.test.js).
- `cheaperinference` has no native client pair, so this file asserts the
  **absence** of a native bypass. No native passthrough for this provider is
  claimed anywhere.

## Not done, out of scope

- No upstream or OmniRoute source was changed; no port was attempted.
- The recorded deferrals from the prior scope report (upstream default
  thinking, dedup key, connection format override, the Chat/Responses gzip
  path) are untouched and still need an owner decision.
- No GitHub write, merge, release, service restart, port 11434, Caddy or health
  endpoint was touched. No production setting on this host was changed by the
  final state of the tree.
