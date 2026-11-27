# Verification: 9router #1636 search-control fidelity through Codex routing

Read-only offline behavior verification. No product code, test, script, workflow, baseline, issue, PR, or frozen head was changed. Probe files are private and untracked under `/var/tmp/probe1636.qzgK/`, outside the repository.

## Pins and target

| Item | Value |
| --- | --- |
| DurinDoor target head (this worktree at start) | `de463e2da47b46311f5a4ad439ba3cf09e025bfc` |
| Branch | `orq/tp5znk/verify-9r-1636-search-control-fidelity-a1` |
| Corrected census candidate evidence | `d6fd4eb45d8` (ancestor of target; section 4.4 is the scope here) |
| Local candidate commit cited by the census | `2cfd8256f5bb9524685072ee988a94fec5bc45ad` (ancestor of target; present) |
| Upstream #1636 corrected head | `af030cc1ed496376406ac7bab3c5e076fe0e9998`. **Not present in the local clone.** `git diff` against it attempted a lazy fetch and origin answered `not our ref`. No network fetch was retried. The head pin is therefore **unverified locally**. Recorded diff evidence is reused from the census section 4.4 and the 1072 ledgers, not re-read from source. |
| Upstream #1636 base | `0b3c794075dd2f4148f01fbc9cd561c8d6bbdb4c` (present locally) |

## Prior dispositions reused, not redone

- Census section 4.4 (`9router-provider-dispositions-1-1999-nov27.md`): search rows are "needs compatibility/route/control-fidelity verification"; no port order.
- `1072-close-v2-port-1.md:11`: `allowed_domains`→`filters` was **not ported** because Codex honoring it is unproven. Upstream silent drop of `blocked_domains`/`max_uses` was judged to widen restricted search. Explicit rejection of controls on the Codex route was kept.
- `1072-nov22-deferred-20.md`, `1072-nov22-port-1636.md`, `1072-nov21-open-ledger-b.md`: #1636 is split; prior disposition "superseded" for the master-level slice; the Claude Agent isolation stripping is a recorded intentional non-port and is not touched here.
- `1072-claude-native-search-codex.md` and `1072-9r-codex-claude-search-5496.md`: the Claude native-search route is already represented locally.

## Method and limits

- Real exported functions only, in the order `chatCore` uses them: `validateSearchRoute` (`open-sse/translator/concerns/searchRouting.js`, called from `open-sse/handlers/chatCore.js:689`), then `translateRequest` (`open-sse/translator/index.js`, called at `chatCore.js:845`), then `CodexExecutor.prototype.transformRequest` (`open-sse/executors/codex.js:1066`).
- No network: nothing is dispatched. No `fetch` was called. No credential or live provider was used.
- **Full `handleChatCore` was not executed.** The borrowed `node_modules` in the main checkout is entirely dangling pnpm symlinks (for example `uuid` points into a missing store), and `@aws-sdk/client-bedrock-runtime` is absent, so the executor registry cannot load. Repair or relinking was out of policy and was not done.
- Dependency doubles, for the packages that could not resolve only: `undici`, `uuid`, `socks-proxy-agent`, `https-proxy-agent`. They are inert stubs (`/var/tmp/probe1636.qzgK/shim.mjs`). None is on the request-transform path measured here, and none performs I/O.
- Protected vitest suites were **not executed** (vitest is not installed in the borrowed tree). They were read only.

## Probe command (private, reproducible)

```sh
P=/var/tmp/probe1636.qzgK
R=/home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-verify-9r-16-6e2585ee4396245a
M=/home/cortexos/Developer/github.com/bloodf/durindoor-sync
cd $P && env -i PATH=/usr/bin:/bin:$(dirname $(command -v node)) HOME=$P/home DATA_DIR=$P/data TMPDIR=$P/tmp \
  PROBE_REPO=$R PROBE_DEPS=$M PROBE_SHIM=$P/shim.mjs NODE_NO_WARNINGS=1 \
  timeout --kill-after=5 240 node --import $P/register.mjs $P/composite-probe.mjs
```

Single case: prefix `PROBE_CASE=<name>`. Observed output, verbatim (one line per case):

```
claude_plain_20250305 {"stage":"dispatch","routeError":null,"translatedTools":[{"type":"web_search"}],"upstreamTools":[{"type":"web_search"}]}
claude_dated_20260209 {"stage":"route","status":400,"error":"Native Anthropic web search is not supported on the codex route."}
claude_allowed_domains {"stage":"route","status":400,"error":"Codex native search cannot enforce the requested search controls."}
claude_blocked_domains {"stage":"route","status":400,"error":"Codex native search cannot enforce the requested search controls."}
claude_max_uses {"stage":"route","status":400,"error":"Codex native search cannot enforce the requested search controls."}
responses_dated_20260209 {"stage":"dispatch","routeError":null,"translatedTools":[{"type":"web_search_20260209"}],"upstreamTools":[]}
responses_hosted_allowed_filters {"stage":"dispatch","routeError":null,"translatedTools":[{"type":"web_search","filters":{"allowed_domains":["example.test"]}}],"upstreamTools":[{"type":"web_search","filters":{"allowed_domains":["example.test"]}}]}
responses_hosted_blocked_max {"stage":"dispatch","routeError":null,"translatedTools":[{"type":"web_search","blocked_domains":["example.test"],"max_uses":2}],"upstreamTools":[{"type":"web_search","blocked_domains":["example.test"],"max_uses":2}]}
```

## Findings

### A. Route-level explicit rejection (Claude source → Codex). Present, not a gap

- Newer dated type `web_search_20260209` is rejected before dispatch with HTTP 400 and the literal message above. Explicit route rejection is preserved.
- `allowed_domains`, `blocked_domains` and `max_uses` on a Claude-source search are each rejected with 400 `Codex native search cannot enforce the requested search controls.` Requested controls are **not silently dropped**. This is the intended behavior. Upstream's silent drop of `blocked_domains`/`max_uses` is **not adopted**.
- The `allowed_domains`→`filters` mapping is not present for Claude source. That is the recorded #1072 decision. No gap is claimed.

### B. Native carry (Claude source). Present, intentional

- Plain `web_search_20250305` translates to hosted `{type:"web_search"}` and reaches the executor intact. This is the intentional native-tool carry.

### C. Responses-source dated search type silently dropped by the Codex executor. Candidate, runtime-confirmed at composite level

- For Responses-source requests the route validator does not apply (`source !== CLAUDE` returns null). The translator keeps `{type:"web_search_20260209"}`. `normalizeCodexTools` (`open-sse/executors/codex.js:412`) does not recognize the dated type (`CODEX_HOSTED_TOOL_TYPES` at `codex.js:346` lists only `web_search`/`web_search_preview`), so the tool is removed. The upstream body has `tools: []`. No error is returned to the client.
- This is inconsistent with section A: the same dated type is explicitly rejected when the source is Claude but silently removed when it is Responses. Upstream #1636 maps dated types to `web_search` instead.
- **Decision required, not decided here:** explicit rejection (consistent with section A) or mapping to hosted `web_search` (upstream). Either choice needs owner sign-off. No fix is proposed or implemented.
- Scope limit: confirmed through the translator and executor, the same calls `chatCore` makes. The full `handleChatCore` path for Responses source remains unverified (see Limits). `chatCore.js` contains no other `web_search` gate (grep verified).

### D. Responses-source hosted controls forwarded verbatim. Present locally; upstream acceptance unverified

- `{type:"web_search", filters:{allowed_domains}}`, `blocked_domains` and `max_uses` are passed through unchanged to the Codex body. Nothing is dropped locally.
- Whether the Codex backend honors or rejects these fields is **unverified offline**. Forwarding is the preserved behavior; no local restriction is claimed.

### E. Out of this unit

- Claude Agent `isolation`/schema fields: recorded intentional non-port; not stripped; not probed.
- Kiro retry/cooldown and other #1636 slices: not evaluated here (search-control fidelity only).
- Coordinator model routing: no product policy inferred.

## Protected controls (read, not executed)

- `tests/translator/claude-codex-native-search.test.js` (line 88: rejects unsupported routes and controls while preserving native routes). Its assertions match the observed behavior in A and B.
- `tests/unit/port9r-codex-search-4702.test.js` (two tests).
- `tests/unit/port9r-anthropic-native-search-tool-5496.test.js`.
- These are present and unchanged. None was executed in this run.

## Outcome register

| # | Behavior | Outcome | Scope limit |
| --- | --- | --- | --- |
| A1 | Claude newer dated search type → Codex | **present** (explicit 400, runtime composite) | full chatCore not executed |
| A2 | Claude controls (`allowed`/`blocked_domains`, `max_uses`) → Codex | **present** (explicit 400, runtime composite); upstream silent drop not adopted | full chatCore not executed |
| B | Claude plain `web_search_20250305` → Codex | **present** (intentional carry) | full chatCore not executed |
| C | Responses newer dated search type → Codex executor | **candidate, runtime-confirmed at composite level** (silent drop, `upstreamTools: []`) | owner decision on explicit reject vs. map; full chatCore unverified |
| D | Responses hosted `filters`/`blocked_domains`/`max_uses` → Codex | **present locally** (verbatim forward) | Codex acceptance unverified offline |
| E | `allowed_domains`→`filters` mapping | **not ported (recorded)**; no gap claimed | Codex honoring unproven |
| F | Full `handleChatCore` route for Responses source | **unverified** (harness blocked by dangling dependency links) | not a verified gap |
| G | Protected vitest suites | **unverified** (read only, not executed) | — |
| H | #1636 head `af030cc1ed49…` | **unverified locally** (absent; remote `not our ref`) | diff evidence reused from census §4.4 |

## Current ownership

- Route validator (`searchRouting.js`) and Codex search normalization (`codex.js`): owned by the existing #1072 native-search record (`1072-claude-native-search-codex.md`, `1072-close-v2-port-1.md:11`). No new owner is assigned here.
- Outcome C requires an owner decision before any change.

## What this does not establish

- No global parity claim with upstream 9router or OmniRoute.
- No claim that Codex honors `filters`, `blocked_domains` or `max_uses`.
- No claim about full `handleChatCore` behavior for Responses source.
- No claim that protected vitest suites pass in this run.
- No claim that the #1636 head pin resolves locally.
