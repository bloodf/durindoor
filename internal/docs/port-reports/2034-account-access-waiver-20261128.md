# #2034 account-only owner acceptance waiver — 2026-11-28

Refs #2034.

## Scope and method

This record classifies the live-acceptance residual that #2034 still carries for
the provider identities whose registry composition was checked in the recorded
`origin/main` snapshot. It is a disposition record, not a completion claim for
#2034 and not a test result.

- **Upstream intake is frozen** at the pins already recorded in
  [`provider-parity-refresh-2026-11-28.md`](../provider-parity-refresh-2026-11-28.md): CLIProxyAPI `dbe641f286a489ecb39e3c041c554371e6add864`, EasyCLIProxyAPI `29567ead8164a00724dfdc2087f02a23895636ee`, OmniRoute `5c36ba1c90a680b715e65dff8d8ea2f9699edcf6` (refresh rows at lines 11–13). No newer upstream revision was scanned and no upstream delta is re-asserted here.
- **DurinDoor side** was read from the checked-out integration branch
  `orq/tp47m5/correct-account-waiver-scope-links-2034-a1` at
  `6a1db9f9d849c21971c7119e4157871df5576545`, the merge of the waiver commit
  `e7ea1d5930a33651602728569b3e734a10acc492` (branch
  `orq/tp47m5/record-account-access-owner-waiver-2034-a1`) into
  `orq/tp47m5/integration`; that merge's other parent is
  `749214a626423dc5f0813ffb2ebc6439df5d9472`, the branch state the original
  record was read from. The parity refresh's recorded `origin/main` comparison
  baseline is `c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492` (refresh line 14);
  `origin/main` has since moved to `4697907ce0b7563b720f70c60b11deecb3e4fd19`.
  **Integration-checkout refs and `origin/main` refs are distinct throughout
  this record.** Every `file:line` reference below is a line position in the
  inspected integration checkout at `6a1db9f9d84`, unless the row says
  otherwise; `origin/main` is cited only where a claim depends on what main
  actually contains, and main line positions are not cited.
- **No provider service, credential, browser sign-in, container, end-to-end surface or deployment surface was exercised.** No live account was used. No test file, product file, issue, or upstream pin was modified by this record.
- The tracked residual this record addresses is the live-account acceptance list in [#2034](https://github.com/bloodf/durindoor/issues/2034) ("Remaining provider verification"), which names the opt-in providers and the new web-session providers, plus the per-provider live residuals recorded in the #2034 provider tables.

## What the waiver says, and what it does not

The owner waived **account access only** for the live acceptance conditions listed
in Table A. For each such condition the disposition is recorded verbatim as:

> DONE BY OWNER WAIVER — not tested live; account access waived by Heitor on 2026-11-28

This is a waiver of the requirement to obtain account access. It is **not** a
statement that the waived test passed, that the provider accepts DurinDoor's
client identity, that a catalog is live, or that a route is production-qualified.
It is also not a parity finding and not a shipping finding: an account-access
waiver does not make the waived contract equivalent to its upstream contract, and
it does not make the waived route or the branch ready.
Every negative finding, defect, unfinished implementation, unverified mock
behaviour and required non-account check listed in Table B is unchanged by this
waiver and remains open.

#2034 itself remains open. Registration, reconciliation, proof minting/TTL and
release qualification are not covered by this waiver.

## Table A — account-only acceptance waived

Each identity below is implemented in the inspected integration checkout — a
registry entry plus a dedicated executor — and each was checked individually
for composition in the recorded `origin/main` snapshot. The composition check
was made against two main refs: the recorded comparison baseline
`c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492` and the current `origin/main`
`4697907ce0b7563b720f70c60b11deecb3e4fd19`. In both, all fourteen identities
are imported **and** composed in the registry barrel
([`open-sse/providers/registry/index.js`](../../../open-sse/providers/registry/index.js)),
not merely imported.

What that establishes is narrow: these registry entries are present in main.
Composition in main is a presence fact about the barrel, not a parity fact
about the contract, not a live-acceptance fact, and not a readiness fact for
the route or for the branch. The `file:line` refs in the second column are
integration-checkout line positions; the main copies of the same files were
confirmed present, and where a file's content differs between main and this
checkout its main line positions were not re-cited here.

The condition waived by the owner is the **live account condition** in the
fifth column only. Every other open item is carried separately in the last
column and stays open; none of it is waived, and this table makes no
branch-wide readiness claim.

| Provider | Implemented source (integration checkout `6a1db9f9d84`) | Guard state | Offline evidence | Live condition (waived) | Disposition | Other open items (not waived) |
| --- | --- | --- | --- | --- | --- | --- |
| `huggingchat` | Registry [`huggingchat.js:40`](../../../open-sse/providers/registry/huggingchat.js); executor [`huggingchat.js:136`](../../../open-sse/executors/huggingchat.js) (conversation create → message → JSONL stream) | Guarded: per-connection opt-in only, [`session-dispatch-gate.js:8`](../../../open-sse/executors/session-dispatch-gate.js), [`session-dispatch-gate.js:24`](../../../open-sse/executors/session-dispatch-gate.js); default path stays fail-closed | `tests/unit/huggingchat-guarded-dispatch.test.js`, `tests/unit/huggingchat-signin-parity.test.js`, `tests/unit/huggingchat-jsonl-bounds.test.js` | Live HuggingChat session acceptance (sign-in, expiry, live model discovery, request parity) | DONE BY OWNER WAIVER — not tested live; account access waived by Heitor on 2026-11-28 | Guarded dispatch stays off by default. Upstream-contract equivalence question stays open per [`provider-parity-refresh-2026-11-28.md:56`](../provider-parity-refresh-2026-11-28.md) |
| `muse-spark-web` | Registry [`muse-spark-web.js:13`](../../../open-sse/providers/registry/muse-spark-web.js); executor [`muse-spark-web.js:851`](../../../open-sse/executors/muse-spark-web.js) (browser token refresh → Meta WebSocket) | Guarded: per-connection opt-in only, [`session-dispatch-gate.js:9`](../../../open-sse/executors/session-dispatch-gate.js); without opt-in the route returns `provider_port_pending` | `tests/unit/muse-spark-web-guarded-dispatch.test.js`, `tests/unit/muse-spark-web-browser-dispatch.test.js`, `tests/unit/muse-spark-web-signin-parity.test.js`, `tests/unit/cookie-flow-muse-spark-web-2034.test.js` | Live Meta session validity, live catalog discovery and live acceptance | DONE BY OWNER WAIVER — not tested live; account access waived by Heitor on 2026-11-28 | Guarded dispatch stays off by default. Static catalog is not proof of live model discovery; upstream-contract equivalence stays open per [`provider-parity-refresh-2026-11-28.md:55`](../provider-parity-refresh-2026-11-28.md) |
| `zcode` | Registry [`zcode.js:20`](../../../open-sse/providers/registry/zcode.js) (opt-in key), [`zcode.js:33`](../../../open-sse/providers/registry/zcode.js) (status text), [`zcode.js:39`](../../../open-sse/providers/registry/zcode.js) (base URL); executor [`zcode.js:67`](../../../open-sse/executors/zcode.js) (local ZCode app-server, V4 stdio, tools disabled) | Guarded: dispatch denied unless the connection sets the exact boolean opt-in | `tests/unit/zcode-provider.test.js`, `tests/unit/provider-registration-zcode.test.js`, `tests/unit/zcode-unregistered-guard.test.js` | Live acceptance against an installed, signed-in ZCode runtime | DONE BY OWNER WAIVER — not tested live; account access waived by Heitor on 2026-11-28 | Guarded dispatch stays off by default and tools stay disabled. The local V4 stdio contract differs from OmniRoute's upstream contract and is not parity evidence, per [`provider-parity-refresh-2026-11-28.md:57`](../provider-parity-refresh-2026-11-28.md) |
| `freebuff` | Registry [`freebuff.js:18`](../../../open-sse/providers/registry/freebuff.js) (opt-in key), [`freebuff.js:95`](../../../open-sse/providers/registry/freebuff.js) (transport base URL); executor [`freebuff.js:42`](../../../open-sse/executors/freebuff.js) (device-session login) | Guarded: per-connection opt-in only | `tests/unit/freebuff-provider.test.js`, `tests/unit/port-20655-freebuff-session-fallback.test.js` | Live Freebuff device-session acceptance | DONE BY OWNER WAIVER — not tested live; account access waived by Heitor on 2026-11-28 | Upstream-contract authorization remains unverified and the provider issue stays open, per [`provider-parity-refresh-2026-11-28.md:46`](../provider-parity-refresh-2026-11-28.md) and #2034 "Missing in DurinDoor" |
| `zed-hosted` | Registry [`zed-hosted.js:21`](../../../open-sse/providers/registry/zed-hosted.js) (opt-in key), [`zed-hosted.js:28`](../../../open-sse/providers/registry/zed-hosted.js) (status text), [`zed-hosted.js:42`](../../../open-sse/providers/registry/zed-hosted.js) (transport base URL); executor [`zed-hosted.js:316`](../../../open-sse/executors/zed-hosted.js) | Guarded: dispatch and discovery off until opt-in | `tests/unit/zed-hosted-provider.test.js`, `tests/unit/zed-hosted-oauth-route.test.js`, `tests/unit/zed-hosted-quota.test.js`, `tests/unit/zed-hosted-followup.test.js` | Live Zed-hosted account acceptance | DONE BY OWNER WAIVER — not tested live; account access waived by Heitor on 2026-11-28 | The upstream authorization question is unchanged and remains the operator's to settle, per [`zed-hosted-contract.md`](../zed-hosted-contract.md) and [`provider-parity-current-dispositions.md:295`](../provider-parity-current-dispositions.md) |
| `minimax-code` | Registry [`minimax-code.js:34`](../../../open-sse/providers/registry/minimax-code.js) (opt-in key), [`minimax-code.js:49`](../../../open-sse/providers/registry/minimax-code.js) (status text), [`minimax-code.js:63`](../../../open-sse/providers/registry/minimax-code.js) (gateway base URL); executor [`minimax-code.js:97`](../../../open-sse/executors/minimax-code.js) | Guarded: per-connection opt-in only | `tests/unit/minimax-code-provider.test.js`, `tests/unit/minimax-code-budget.test.js`, `tests/unit/provider-signin-minimax-code-parity.test.js` | Live MiniMax Code account acceptance | DONE BY OWNER WAIVER — not tested live; account access waived by Heitor on 2026-11-28 | Upstream client-binding authorization stays open and the local contract is not described as equivalent, per [`minimax-code-2034.md`](../minimax-code-2034.md) and [`provider-parity-refresh-2026-11-28.md:47`](../provider-parity-refresh-2026-11-28.md) |
| `workbuddy` | Registry [`workbuddy.js:22`](../../../open-sse/providers/registry/workbuddy.js) (device authorization, `/v2/chat/completions`, forced stream); executor [`workbuddy.js:11`](../../../open-sse/executors/workbuddy.js) | Guarded: returns HTTP 403 `WorkBuddy dispatch requires enableSessionDispatch on this connection` without the opt-in | `tests/unit/workbuddy-provider.test.js`, `tests/unit/review-w-workbuddy-proxy.test.js` | Live WorkBuddy account acceptance | DONE BY OWNER WAIVER — not tested live; account access waived by Heitor on 2026-11-28 | Authorization for the chat wire contract remains unverified, per the #2034 "Missing in DurinDoor" row for WorkBuddy |
| `devin-desktop` | Registry [`devin-desktop.js:90`](../../../open-sse/providers/registry/devin-desktop.js) (opt-in key), [`devin-desktop.js:102`](../../../open-sse/providers/registry/devin-desktop.js) (status text), [`devin-desktop.js:111`](../../../open-sse/providers/registry/devin-desktop.js) (transport base URL); executor [`devin-desktop.js:65`](../../../open-sse/executors/devin-desktop.js) | Guarded: per-connection opt-in only; session tokens do not refresh | `tests/unit/devin-desktop-provider.test.js`, `tests/unit/fleet-provider-devin-desktop-acceptance.test.js` | Live Devin desktop-session acceptance | DONE BY OWNER WAIVER — not tested live; account access waived by Heitor on 2026-11-28 | Desktop inference authorization remains unverified and the upstream transport is undocumented, per [`devin-desktop-2034.md:3`](../devin-desktop-2034.md) and the #2034 "Missing in DurinDoor" row |
| `cursor-api` | Registry [`cursor-api.js:25`](../../../open-sse/providers/registry/cursor-api.js) (opt-in key), [`cursor-api.js:39`](../../../open-sse/providers/registry/cursor-api.js) (status text); executor [`cursor-api.js:72`](../../../open-sse/executors/cursor-api.js) (`crsr_` key → session token) | Guarded: per-connection opt-in only | `tests/unit/cursor-api-provider.test.js`, `tests/unit/fleet-provider-cursor-api-acceptance.test.js` | Live Cursor API-key account acceptance | DONE BY OWNER WAIVER — not tested live; account access waived by Heitor on 2026-11-28 | The upstream key-exchange variant was retired for DurinDoor and the service terms prohibit reverse engineering, per [`provider-parity-current-dispositions.md:191`](../provider-parity-current-dispositions.md). This waiver grants no authorization |
| `inner-ai-web` | Registry [`inner-ai-web.js:74`](../../../open-sse/providers/registry/inner-ai-web.js); executor [`inner-ai-web.js`](../../../open-sse/executors/inner-ai-web.js) | Registered session provider; credential is the operator's own imported session | `tests/unit/inner-ai-web-provider.test.js`, `tests/unit/inner-ai-web-sse.test.js`, `tests/unit/cookie-flow-inner-ai-web-2034.test.js` | Live Inner.ai Web session acceptance | DONE BY OWNER WAIVER — not tested live; account access waived by Heitor on 2026-11-28 | The optional email binding remains privately bound by the dashboard pairing, per the #2034 "Missing in DurinDoor — current follow-up" row |
| `poe-web` | Registry [`poe-web.js:31`](../../../open-sse/providers/registry/poe-web.js); executor [`poe-web.js`](../../../open-sse/executors/poe-web.js) | Registered session provider, distinct from the `poe` API-key entry | `tests/unit/poe-web-provider.test.js`, `tests/unit/cookie-flow-poe-web-2034.test.js` | Live Poe Web session acceptance | DONE BY OWNER WAIVER — not tested live; account access waived by Heitor on 2026-11-28 | None beyond the waived live condition |
| `venice-web` | Registry [`venice-web.js:59`](../../../open-sse/providers/registry/venice-web.js); executor [`venice-web.js`](../../../open-sse/executors/venice-web.js) | Registered session provider, distinct from the `venice` API-key entry | `tests/unit/venice-web-provider.test.js`, `tests/unit/cookie-flow-venice-web-2034.test.js` | Live Venice Web session acceptance | DONE BY OWNER WAIVER — not tested live; account access waived by Heitor on 2026-11-28 | None beyond the waived live condition |
| `v0-vercel-web` | Registry [`v0-vercel-web.js:17`](../../../open-sse/providers/registry/v0-vercel-web.js); executor [`v0-vercel-web.js`](../../../open-sse/executors/v0-vercel-web.js) | Registered session provider, distinct from the `v0` API-key entry | `tests/unit/v0-vercel-web-provider.test.js`, `tests/unit/cookie-flow-v0-vercel-web-2034.test.js` | Live v0 Web session acceptance | DONE BY OWNER WAIVER — not tested live; account access waived by Heitor on 2026-11-28 | None beyond the waived live condition |
| `udio` | Registry [`udio.js:2`](../../../open-sse/providers/registry/udio.js), [`udio.js:13`](../../../open-sse/providers/registry/udio.js); music route [`musicGenerationCore.js:71`](../../../open-sse/handlers/musicGenerationCore.js), [`musicGenerationCore.js:203`](../../../open-sse/handlers/musicGenerationCore.js) | Registered media session provider; dispatch is not opt-in-gated | `tests/unit/provider-cookie-lifecycle-suno-udio-zenmux.test.js` | Live Udio session, entitlement and audio-delivery acceptance | DONE BY OWNER WAIVER — not tested live; account access waived by Heitor on 2026-11-28 | Live upstream schema and provider availability remain unestablished, per [`udio-signin-parity-2034.md:11`](../udio-signin-parity-2034.md) |

**Scope note on the waived set.** Table A is bounded by the live-acceptance
residual that #2034 actually records. Identities whose #2034 rows already read
"shipped" — the tracker's wording in those rows, not a shipping claim made here —
with mock coverage and no live residual (for example ChatGPT Web,
Copilot Web and Microsoft 365 Copilot Web, Grok Web, Kimi Web, Perplexity Web,
Adapta Web, T3 Chat Web, Yuanbao Web, Suno, ZenMux Free) are not listed here,
because this record must not manufacture a residual for them. Where such a row
does name a live residual, it is carried here — `udio` is the case in this
refresh.

## Table B — still OPEN, not covered by this waiver

| Item | Evidence | Why it stays open |
| --- | --- | --- |
| iFlow oversized OAuth body acceptance defect | Unbounded successful-body reads at [`src/lib/oauth/providers.js:1184`](../../../src/lib/oauth/providers.js) (token exchange) and [`src/lib/oauth/providers.js:1203`](../../../src/lib/oauth/providers.js) (profile lookup); failing guard [`tests/translator/bugs-iflow-adverse-body-2034.test.js:19`](../../../tests/translator/bugs-iflow-adverse-body-2034.test.js) (`it.fails.each(["token","profile"])` proves a 2 MiB valid token and profile body resolve successfully instead of rejecting). Both reads are still unbounded in the inspected source | A proven acceptance defect. It is not an account-access condition and cannot be waived. The guard rows are still expected failures on the inspected source, so the defect stands as recorded. No bounded, abort-aware read is present in the inspected source, and this record claims neither that a fix has landed nor that one is pending or scheduled. Report: [`verify-iflow-adverse-body-contracts.md`](./verify-iflow-adverse-body-contracts.md) |
| iFlow in-flight cancellation | The dispatcher supplies the optional caller signal: `exchangeAndSaveAuthorizationCode` takes `signal` and forwards it to `exchangeTokens` ([`src/lib/oauth/flowCompletion.js:159`](../../../src/lib/oauth/flowCompletion.js), [`src/lib/oauth/flowCompletion.js:164`](../../../src/lib/oauth/flowCompletion.js)). `exchangeTokens` checks the signal at its pre-abort ([`src/lib/oauth/providers.js:2153`](../../../src/lib/oauth/providers.js)) and passes it to `provider.postExchange` as a trailing argument ([`src/lib/oauth/providers.js:2167`](../../../src/lib/oauth/providers.js)). The iFlow callbacks drop it: `exchangeToken` ([`src/lib/oauth/providers.js:1156`](../../../src/lib/oauth/providers.js)) declares no signal parameter and neither of its `fetch` calls carries a `signal`, and `postExchange` ([`src/lib/oauth/providers.js:1186`](../../../src/lib/oauth/providers.js)) accepts only `(tokens, proxyOptions)` and ignores the trailing argument | Untested evidence debt. The signal reaches the dispatcher and the pre-abort check, and is then dropped at the iFlow provider callbacks, so no in-flight cancellation of the iFlow token exchange or profile lookup is established. No cancellation contract is claimed. Remains open |
| #2689 frozen-path reconciliation | [`2689-integration-coverage.md`](./2689-integration-coverage.md): 779 frozen paths, and 65 paths present with changed blobs in the historical launch-integration snapshot `f0e94904bfb6f6fee33bfa3738e251684d26e353` that require narrow hunk accounting — 65 is that launch snapshot's figure, not the current unresolved count. The current comparison is [`2689-hunk-adjudication.md`](./2689-hunk-adjudication.md), whose exact partition contains 82 unique input paths (frozen `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`, gating candidate `22e408d7d63ce171613cd259da79aff7e6bd741c`, main `c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492`), and where unresolved spans stay evidence debt. No row is READY or runtime-qualified | Reconciliation is not an account condition. Remains open |
| Pending registrations | #2034 "Serial registration batches register-native-01 through register-native-19"; cookie capture/import registration and proof lifecycle open at `991a4794f52`; proof minting/TTL and release qualification open in the #2034 "Current qualification — 2026-11-28" block | Registration and qualification are not account conditions. Remains open |
| Guarded-dispatch default state | `huggingchat` and `muse-spark-web` fail closed without the per-connection opt-in ([`session-dispatch-gate.js:24`](../../../open-sse/executors/session-dispatch-gate.js)); `zcode`, `freebuff`, `zed-hosted`, `minimax-code`, `workbuddy`, `devin-desktop`, `cursor-api` refuse dispatch without their opt-in keys | The waiver removes no guard. Guarded providers stay guarded and are not activated by this record |
| Upstream-contract authorization and parity questions | `freebuff` [`provider-parity-refresh-2026-11-28.md:46`](../provider-parity-refresh-2026-11-28.md); `minimax-code` [`provider-parity-refresh-2026-11-28.md:47`](../provider-parity-refresh-2026-11-28.md); `zed-hosted` [`provider-parity-current-dispositions.md:295`](../provider-parity-current-dispositions.md); `zed-hosted` [`zed-hosted-contract.md`](../zed-hosted-contract.md); `cursor-api` retirement [`provider-parity-current-dispositions.md:191`](../provider-parity-current-dispositions.md); `devin-desktop` [`devin-desktop-2034.md:3`](../devin-desktop-2034.md); `workbuddy` and `devin-desktop` authorization rows in #2034 | These are authorization and upstream-parity questions, not account access. They are unaffected by the waiver and remain open |
| Unverified mock behaviour and release qualification | #2034 "Current qualification — 2026-11-28": Antigravity signatures exact-head gate (#2727), Bedrock discovery/deadline (#2719, #2725), STT/speech/antigravity prepared candidates with stale bases, main/auth reconciliation gate | Mock and gate results are not account conditions. They remain open |
| #2034 as a whole | The tracker states in every current block that it remains open | This record classifies one residual class. It does not close, complete or narrow #2034 |

## Preserved negative evidence

Nothing in this record removes a negative finding. The following stay exactly as
recorded:

- The iFlow oversized-body defect and its failing guard tests.
- The iFlow in-flight cancellation evidence debt.
- The unresolved #2689 hunk spans, the 65 changed-blob paths of the historical
  launch-integration snapshot, and the 82-path current adjudication comparison.
- The guarded-dispatch state of every Table A provider that declares a guard.
- The upstream-contract authorization gaps listed in Table B.
- Every statement in the existing reports that mock success is not live
  acceptance, including [`provider-parity-refresh-2026-11-28.md:59`](../provider-parity-refresh-2026-11-28.md) and
  [`provider-parity-current-dispositions.md:109`](../provider-parity-current-dispositions.md).

## Verification performed

- Source-only inspection of the checked-out branch, the recorded parity reports and
  the #2034 tracker body. No provider endpoint, credential, browser or container
  was contacted; no live account was used.
- **Link syntax corrections.** The previous revision of this record carried 20
  malformed links: each was written as a code-span label followed directly by an
  opening parenthesis, with the closing `]` of the link text missing, so those
  links did not render as links at all. All 20 were corrected to the standard
  link-text form in this revision. The earlier validation pass checked
  link *targets* but not link *syntax*, so its link validation was not correct;
  this revision states the syntax defects instead of implying a clean link check.
- **Link targets and cited lines, re-checked by source read.** Every internal link
  target for a cited file path was confirmed to exist in the tree, and every cited
  source line was opened and confirmed to hold the referenced statement — the
  registry, executor and handler lines in Table A, the `src/lib/oauth/providers.js`
  and `src/lib/oauth/flowCompletion.js` lines in Table B, the cited lines of
  [`provider-parity-refresh-2026-11-28.md`](../provider-parity-refresh-2026-11-28.md),
  [`provider-parity-current-dispositions.md`](../provider-parity-current-dispositions.md),
  [`zed-hosted-contract.md`](../zed-hosted-contract.md),
  [`minimax-code-2034.md`](../minimax-code-2034.md),
  [`devin-desktop-2034.md`](../devin-desktop-2034.md),
  [`udio-signin-parity-2034.md`](../udio-signin-parity-2034.md),
  [`2689-integration-coverage.md`](./2689-integration-coverage.md) and
  [`2689-hunk-adjudication.md`](./2689-hunk-adjudication.md), and the cited test
  files under `tests/unit/` and `tests/translator/` (existence only; none was
  executed).
- **Registry composition, checked in the integration checkout.** Composition
  (composed, not merely imported) confirmed for every Table A identity in
  [`open-sse/providers/registry/index.js`](../../../open-sse/providers/registry/index.js)
  at `6a1db9f9d84`: `cursor-api` slot `p92`, `devin-desktop` `p107`,
  `freebuff` `p135`, `huggingchat` `p176`, `inner-ai-web` `p185`, `minimax-code` `p234`,
  `muse-spark-web` `p245`, `poe-web` `p292`, `udio` `p363`, `v0-vercel-web` `p368`,
  `venice-web` `p370`, `workbuddy` `p386`, `zcode` `p402`, `zed-hosted` `p403`.
- **Registry composition, checked in `origin/main`.** The same fourteen
  identities were checked individually in
  [`open-sse/providers/registry/index.js`](../../../open-sse/providers/registry/index.js)
  at the recorded comparison baseline `c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492`
  and at the current `origin/main` `4697907ce0b7563b720f70c60b11deecb3e4fd19`.
  In both refs the barrel composes a contiguous `p0`–`p407` array, and all
  fourteen identities appear in it, at main slots `cursor-api` `p92`,
  `devin-desktop` `p106`, `freebuff` `p134`, `huggingchat` `p175`,
  `inner-ai-web` `p184`, `minimax-code` `p233`, `muse-spark-web` `p244`,
  `poe-web` `p291`, `udio` `p362`, `v0-vercel-web` `p367`, `venice-web` `p369`,
  `workbuddy` `p385`, `zcode` `p401`, `zed-hosted` `p402`. The registry and
  executor files cited in Table A were confirmed present in main; five of them
  (`open-sse/executors/muse-spark-web.js`, `open-sse/executors/zed-hosted.js`,
  `open-sse/executors/minimax-code.js`, `open-sse/executors/poe-web.js`,
  `open-sse/handlers/musicGenerationCore.js`) differ in content between main and
  the inspected checkout, so only their main presence is claimed, not their main
  line positions. This is a presence check, not a parity, live or readiness check.
- `git diff --check HEAD^ HEAD` on the committed documentation change.
- The waiver string is reproduced verbatim 14 times in the Table A disposition
  column, once per waived live condition, plus once as the quoted definition.

No browser, end-to-end, full-suite or live-account run was performed, and none is
claimed.

## Out of scope

No issue was edited or closed, no pull request was opened, pushed or merged, no
watch was registered, no worker was started, no external message was sent and no
production surface was changed. Tracking-issue updates for #2034 remain with the
orchestrator.
