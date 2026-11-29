# OpenCode session and project identity (#2034)

Source: decolua/9router #5381, frozen base
`1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, head
`ae46e3c2712bdf52efeef7cadc53fe388c487dd9`.
Read parent `.orq/orders/decision38-frozen-identity.md` in full and the cached
`.orq/orders/frozen-auth-packet-20261128/diffs/5381-ae46e3c2712bdf52efeef7cadc53fe388c487dd9.diff`
identity hunks. Refs #2034; Refs #1072. This implements the released Decision38
adaptation, with the shipped v2 compatibility constraints described below.

## Identity and trust boundary

The executor copies credentials and clones the body before dispatch. It preserves
non-enumerable tool-name restoration metadata. Client identifiers are bounded,
control-free hints, never authenticated identity. Priority is validated native
session, explicit body cache/session/conversation, recognized session headers,
forwarded provider session, existing metadata/envelope fallback, then context.
Every hint, including canonical native sessions and raw 40-hex project values,
is namespaced. JSON tuples keep namespace/agent delimiters unambiguous.

The namespace uses the selected connection/account and the separate server-owned
`apiKeyId` execute argument. The proof is:

- `src/sse/services/auth/clientApiKeys.js:102–112` looks up the stored key and
  supplies `record.id` only when active and unexpired. Batch admission performs
  the same validation at lines 65–69; CLI/local admission can omit this ID.
- `src/sse/handlers/chat.js:99` admits the request;
  `src/sse/handlers/chat/combo.js:305,321,369` forwards `apiKeyAuth.apiKeyId`;
  `src/sse/handlers/chat/singleModel/dispatch.js:69` forwards `ctx.apiKeyId`.
- `open-sse/handlers/chatCore.js:1572–1580` passes connectionId and apiKeyId
  separately to execute. Its `_cachePrincipalId` assignment at line 433 can
  fall back to a raw key, so the executor deliberately does not consume it.

No authenticated tenant identity is available in the captured context
(`chatCore.js:269–275`, extended at 1348). None is invented from body, raw keys,
headers or arbitrary principal fields. Callers omitting apiKeyId retain selected
connection isolation but have no proven per-principal/tenant isolation. CLI
operator admission at `clientApiKeys.js:72–73` is an explicit example of this gap.

Canonical sessions retain the recent inverted timestamp and memoized continuity.
Agent/subagent and client-tool dimensions separate sessions even when a higher
priority native hint is present. Projects are stable 40-hex namespace/workspace
hashes, independent of the conversation. Anonymous public peer IP also separates
session/project namespaces, retaining the existing peer-header trust boundary.
Identical hints behind NAT/VPN/CGNAT can still collide; private or unavailable
peer IP supplies no additional identity. These limits remain unresolved.

## Compatibility and override handling

Fresh `req_` plus 24 hex identifiers are generated in buildHeaders for every
outbound attempt, including overload retries. They use **x-request-id**, while
**x-opencode-request remains absent**. The frozen source adds the latter, but
the shipped v2 contract explicitly rejects it; the failed parent gate confirms
that constraint in `opencode-v2-free-tier.test.js`. This adaptation preserves the
v2 exclusion rather than claiming exact frozen wire parity.

Preparation that sees the body binds Responses prompt_cache_key to the resolved
canonical session, including explicit incoming cache hints. A private Symbol
marks this binding. Standalone transforms that have not prepared that body keep
usable caller cache keys, preserving `port9r-opencode-free-client-5776.test.js`.
Missing/blank keys still use the prepared session. Chat and Messages body formats
retain their existing semantics; no unsupported cache fields are added.

Incoming headers never spread over generated identity headers. Provider-local
mixed-case identity overrides are filtered on a copied providerOverrides object;
authentication, unrelated overrides and proxy options survive. No generic header
activation, BaseExecutor, proxyFetch, directFetch wrapper or egress fallback changed.
The existing BaseExecutor does not activate providerOverrides headers; this work
preserves that behavior and tests the retained argument boundary explicitly.

UA 2.4.1, endpoint/model selection, thinking/tools, admission, TLS fresh/pool and
stream lifecycle, retry policy, errors, abort/noReplay and strict proxy dispatch
remain unchanged. Protected files and failure baselines are unchanged.

## Fixture migration

All original cases remain. Only obsolete identity expectations changed:

| Fixture | Strict replacement |
| --- | --- |
| Official headers | Replace global project with a 40-hex digest. Retain request-header absence, UA/client/IP/auth/opt-out checks; add fresh x-request-id checks. Keep both hostile inputs, plus repeated-hint continuity, different-hint separation, cross-account/executor separation and project continuity. |
| Canonical session | Replace raw-native equality with canonical shape, raw-ID rejection, repeated continuity, cross-account separation and recent timestamp. |
| CLI synthesis | Replace global project with a 40-hex digest; reject global/client passthrough and check request identity. All five UA cases remain. |
| Free-tier cloak | Replace only raw-native equality with canonical shape, rejection, repeat continuity and executor separation. All caller-cache, tool and case/security assertions remain unchanged. |

The new exact filename is `tests/unit/opencode-session-project-5381.test.js`.
It retains all five cases from the earlier worker's misnamed test, adapting request
header checks to the shipped v2 contract, and adds three focused cases. It covers
prepared credentials, buildHeaders and real BaseExecutor execution with proxyFetch
mocked before import: two turns/sessions/accounts/principals/public IPs, identical
spoof hints, cache alignment, immutability, overrides, agent separation, hint
bounds/priority, timestamps and per-attempt retry freshness.

## Evidence

The literal evidence string from parent `.orq/plan.json`, unit
`finish-opencode-session-project-5381`, was extracted unchanged to
`/var/tmp/opencode-5381-evidence.sh` and executed with sh from this checkout.
All nine required existence guards remain. It uses timeout 300, maxWorkers=2,
a private HOME/DATA_DIR/TMPDIR/cache and env -i with no provider/publisher keys.

Initial invocation failed before collection because dependencies were absent.
After installing dependencies, the offline red reproduction against the original
executor/sessionManager yielded **5 failures / 93 passes across 9 suites**.
Log: `/var/tmp/opencode-5381-red.log`. The first implementation run exposed the
remaining raw-native fixture expectation (1 failure / 97 passes); that expectation
received the strict replacement above.

Final literal evidence: **9 suites / 101 tests passed**, no skips, exit 0.
Log: `/var/tmp/opencode-5381-green.log`. The unchanged TLS client/executor,
anonymous isolation and session-manager suites are all included. The two failed
parent-gate regression suites also pass unchanged: **2 suites / 23 tests**,
`/var/tmp/opencode-5381-regressions.log`, under the same private environment and
300-second/two-worker limits. Scoped ESLint on all seven changed JS files passes,
`/var/tmp/opencode-5381-lint.log`. `git diff --check` passes.

The previous worker reported two unintended anonymous HTTP 400 calls caused by a
captured transport bypassing its fetch spy. This is retained negative historical
evidence, not live acceptance. This run mocks proxyFetch before importing the
executor and makes no live provider calls. No live compatibility claim is made.

Root, tests and CLI dependencies were installed with frozen locks; no tracked
manifest/lockfile changed. Native orchestrator ALL lint/typecheck/related checks
remain the parent's exact-head gate, not claimed here. No duplicate broad gate,
full suite, build, browser/server/e2e/Docker, push, PR or merge was performed.
