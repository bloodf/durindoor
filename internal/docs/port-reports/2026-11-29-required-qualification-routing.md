# Required qualification routing for six still-open frozen rows

This report reconciles six named still-open frozen qualification rows against the
current integrated code: #5277, #5206, #5161, #5096, #4945, #4937. It routes each
row to a disposition and to the smallest remaining verifiable unit. It ports
nothing, redoes no credited work, and opens no implementation request.

Baseline: local integration head `aea0e1c2e1`. The product baseline
`26f1b6b750d95770b4bad80f07431fa8d9fdc583` is an ancestor of that head, and the
only change since it is the documentation file
`internal/docs/port-reports/2026-11-29-shutdown-5131-proof.md`. No product, test,
script, manifest, website, CLI, `open-sse/` or setting was read as writable or
changed.

Source authority: [2026-11-28-frozen-release-blockers.md](2026-11-28-frozen-release-blockers.md)
and its cited E12/E13/E14 sections, read for these six IDs only:
[nov28-9router-existing-evidence-03.md](nov28-9router-existing-evidence-03.md)
(#5277), [nov28-9router-existing-evidence-04.md](nov28-9router-existing-evidence-04.md)
(#5206, #5161, #5096), [nov28-9router-existing-evidence-05.md](nov28-9router-existing-evidence-05.md)
(#4945, #4937).

## Method

Every existing disposition found for these IDs was carried forward as evidence and
was not discarded. The newest local records for the six IDs are the qualification
reports [qual-5277.md](qual-5277.md), [qual-5161.md](qual-5161.md),
[qual-4945.md](qual-4945.md), the two landed #5206 slices
[5206-smart-router-contract.md](5206-smart-router-contract.md) and
[5206-systemone-choice-adapter.md](5206-systemone-choice-adapter.md), the two
landed #5096 slices [5096-measured-speed-foundation.md](5096-measured-speed-foundation.md)
and [5096-completion-speed-observation.md](5096-completion-speed-observation.md),
and the four landed #4937 slices [4937-checkin-config.md](4937-checkin-config.md),
[4937-checkin-reservations.md](4937-checkin-reservations.md),
[4937-checkin-dashboard.md](4937-checkin-dashboard.md) and
[checkin-api-composition-4937.md](checkin-api-composition-4937.md).

Pinned source content was compared at the stored pins, never at a newer head. The
immutable compare diffs were re-fetched and matched against the byte counts and
SHA-256 values already recorded in the stored census
[2026-11-28-live-upstream-census.json](2026-11-28-live-upstream-census.json) and in
[frozen-sync-b-recovered-source.md](frozen-sync-b-recovered-source.md). All six
matched byte-for-byte, so the pinned source content below is the same content the
prior reports read.

## Frozen pins, verified against the stored census

| PR | Base | Head | Pinned diff | Files | SHA-256 of the pinned diff | Stored record matched |
| --- | --- | --- | ---: | ---: | --- | --- |
| #5277 | `3a978a631ad65529c06e48ce495092d5bba29f46` | `ca882a2cd6f41d5bd46f1997b587f98c405e769b` | 18,298 B | 8 | not recorded locally | E12 `8 changed paths` |
| #5206 | `f39d8f07481ae8518e93175f0ecaaafa61573c6c` | `a78f3f454aab5a99eb025aa8819dc3c13284a1f5` | 9,998 B | 5 | `f93db47fc78ec966d3cf333db80f0d3e688cad5a7d10a0044ae04a0acbda0370` | [frozen-sync-b-recovered-source.md:15](frozen-sync-b-recovered-source.md) |
| #5161 | `1855aa44473e88feac9d3f131b9c0c5fc9706b68` | `884f5be9bf2d71f19d1d19a44833ecc99947172a` | 37,082 B | 10 | `29f92e3fe9af6b7d58a613d55e05d73c0a362e6c4c929fcd36463ba9c0e641bc` | E13 `nov28-9router-existing-evidence-04.md:200` |
| #5096 | `f39d8f07481ae8518e93175f0ecaaafa61573c6c` | `eb851bb218b25bd9d0faa18ea3d13a9528f294c4` | 31,159 B | 8 | `c1a419e92ca524f4566db98852c0b4573c04b5f3b7f9dbc0d0edf672174ae41f` | [frozen-sync-b-recovered-source.md:17](frozen-sync-b-recovered-source.md) and [5096-measured-speed-foundation.md:9](5096-measured-speed-foundation.md) |
| #4945 | `87a74e1bda3677193c6f71a7e2100c90311f0689` | `923a176a0c3817caab84236bbe303d79e5f6bb34` | 76,167 B | 30 | not recorded locally | E14 `30 files, 76167 bytes` |
| #4937 | `87a74e1bda3677193c6f71a7e2100c90311f0689` | `15033ed69e2ad74de82e7b5e033de10dbd3f790c` | 127,201 B | 14 | not recorded locally | E14 `14 files, 127201 bytes` |

The census records `freeze_relation=same_frozen_head` for all six, and each census
`head` equals its `frozen_head` and equals the evidence-report head. No head here
is a later addition.

## Dispositions

| PR | Prior disposition, carried forward | Current disposition | Smallest remaining verifiable unit | Owner |
| --- | --- | --- | --- | --- |
| #5277 | Port candidate ([0226-0250.md:20](9router-freeze-pr-dispositions-0226-0250.md)); gap ([qual-5277.md](qual-5277.md)) | REQUIRED, unresolved | Owner decision on strategy scope, then the per-day score plus strategy branch plus soft best-account preference, with the connection allow-list preserved | Combo/quota owner with auth and UI #1300; Full Review #2331 |
| #5206 | Port candidate ([0251-0275.md:12](9router-freeze-pr-dispositions-0251-0275.md)); helper and adapter slices landed | REQUIRED, unresolved | Persist `smartInstructions`, propagate it through both combo dispatch paths, and call the landed adapter from the combo caller | Combo/Jev routing owner, Full Review #2331; UI #1300 |
| #5161 | Port candidate ([0251-0275.md:19](9router-freeze-pr-dispositions-0251-0275.md)); strategy-select facet credited, gap ([qual-5161.md](qual-5161.md)) | REQUIRED, unresolved | Express the reserve share over the existing resource/dimension floors, including the all-held fallback, before any new cache | Quota/account-selection owner, Full Review #2331; provider UI #1300; sign-in #2034 |
| #5096 | Unresolved ([0276-0300.md:8](9router-freeze-pr-dispositions-0276-0300.md)); state, ranking and recording slices landed | REQUIRED, unresolved | Wire the speed tier into the combo strategy planner, thread the client speed mode, and add the dashboard strategy option | Combo ranking/accounting owner, Full Review #2331; UI #1300 |
| #4945 | Unresolved ([0301-0325.md:28](9router-freeze-pr-dispositions-0301-0325.md)); equivalent for the named contract ([qual-4945.md](qual-4945.md)) | Already present with direct evidence for the named contract; whole head not claimed | None for the named contract. A separate unit only if whole-head parity is wanted | Quota/auth owner #2034 with root coordination |
| #4937 | Unresolved ([0326-0350.md:8](9router-freeze-pr-dispositions-0326-0350.md)); four landed slices | REQUIRED, unresolved | A long-lived controller owner on the startup seam that runs a delayed round, ticks, persists the proved day, and stops on revocation | Workflow/provider owner retained by [9router-freeze-source-proof-recovery-02.md:29](9router-freeze-source-proof-recovery-02.md); root coordinates |

Five of the six rows remain open. Only #4945 closes its named contract, and only
for that contract.

---

## #5277

Frozen: base `3a978a631ad65529c06e48ce495092d5bba29f46`, head
`ca882a2cd6f41d5bd46f1997b587f98c405e769b`, 8 changed paths.

Prior credit carried forward: Port candidate at
[0226-0250.md:20](9router-freeze-pr-dispositions-0226-0250.md); pending inventory
row at [1073-nov25-pm.md:831](1073-nov25-pm.md); residual at
[nov28-9router-existing-evidence-03.md:236](nov28-9router-existing-evidence-03.md);
gap analysis with credited facets at [qual-5277.md](qual-5277.md).

Pinned source contract, read from the pinned diff: new
`open-sse/services/tokenmaxxing.js` and `src/sse/services/tokenmaxxing.js`;
`scoreQuotas` divides the anchor window's remaining percentage by the days until
its monthly reset, pins an exhausted quota to 0, and `orderByScore` sorts known
scores descending, unknown scores in the middle, exhausted last; `src/sse/services/auth.js`
adds a soft `preferBestConnectionId` preference; `open-sse/services/combo.js` and
`src/sse/handlers/chat.js` add the strategy branch; the dashboard combos page adds
the strategy option; upstream tests `tests/unit/combo-tokenmaxxing.test.js` and
`tests/unit/auth-prefer-best.test.js`.

Current local evidence:

- `grep -rn "tokenmaxxing|Tokenmaxxing|preferBestConnectionId|resolveQuotaOrder|bestConnectionId" src/ open-sse/ cli/`
  returns no match. The upstream strategy branch, the soft best-account preference
  and both upstream modules are absent.
- The fork's score is a flat weighted sum of quota ratio, reservation pressure,
  health and priority at [open-sse/services/quota/scoring.js:76](../../../open-sse/services/quota/scoring.js)
  to [open-sse/services/quota/scoring.js:85](../../../open-sse/services/quota/scoring.js).
  There is no per-day normalisation and no strategy selector.
- Credit confirmed for the overlap facets: combo members are already quota
  reordered, `rankComboModelsByQuota` at
  [src/sse/handlers/chat/combo.js:88](../../../src/sse/handlers/chat/combo.js) is passed as
  the `quotaRanker` at
  [src/sse/handlers/chat/combo.js:368](../../../src/sse/handlers/chat/combo.js) and
  [src/sse/handlers/chat/combo.js:524](../../../src/sse/handlers/chat/combo.js).
- Key isolation is confirmed and must survive any port: the connection pool is
  restricted to the combo allow-list at
  [src/sse/handlers/chat/combo.js:119](../../../src/sse/handlers/chat/combo.js) to
  [src/sse/handlers/chat/combo.js:120](../../../src/sse/handlers/chat/combo.js). The upstream
  resolver scans every provider connection, so an unfiltered port would bypass
  this filter.
- Fixtures exist and are cited by prior report only:
  [tests/unit/chat-quota-fallback.test.js](../../../tests/unit/chat-quota-fallback.test.js)
  and [tests/unit/quota-scoring.test.js](../../../tests/unit/quota-scoring.test.js).

Disposition: REQUIRED, unresolved. The upstream head is absent, not merely
unproved, so no parity claim is possible.

Smallest remaining verifiable unit: first, an owner product decision on whether a
second user-selectable combo strategy is wanted at all; the upstream strategy is a
user-facing option on the combos page and the fork has no equivalent, which is a
scope decision rather than a port. If it is wanted, the unit is the per-day
score, the strategy branch and the soft best-account preference, landed together
with one literal fixture that proves exhausted, unknown and expiry ordering,
unavailable and key-excluded accounts, sticky switching and the dashboard option,
and that proves the allow-list at
[src/sse/handlers/chat/combo.js:119](../../../src/sse/handlers/chat/combo.js) is still
applied. Upstream's 60-second score cache and 10-second error TTL have no fork
counterpart, because the fork scores from persisted snapshots.

Owner: Combo/quota owner with auth and UI #1300, under Full Review #2331.

## #5206

Frozen: base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, head
`a78f3f454aab5a99eb025aa8819dc3c13284a1f5`, 5 changed paths.

Prior credit carried forward: Port candidate at
[0251-0275.md:12](9router-freeze-pr-dispositions-0251-0275.md); pending inventory
row at [1073-nov25-pm.md:848](1073-nov25-pm.md); residual at
[nov28-9router-existing-evidence-04.md:142](nov28-9router-existing-evidence-04.md);
two landed slices, the helper at
[5206-smart-router-contract.md](5206-smart-router-contract.md) and the runtime
adapter at [5206-systemone-choice-adapter.md](5206-systemone-choice-adapter.md),
both of which record themselves as incomplete whole head.

Pinned source contract, read from the pinned diff: new
`src/shared/components/SmartPolicyModal.js`; the dashboard combos page edits the
per-combo instructions; `src/sse/handlers/chat.js` propagates
`smartInstructions: comboCfg.smartInstructions` at two sites, the top-level combo
path and the nested combo path; `src/sse/services/systemoneRouter.js` substitutes
the instructions into a System One choice question; upstream test
`tests/unit/smart-router-instructions.test.js`.

Current local evidence:

- The helper slice is landed: [open-sse/services/systemoneRouter.js](../../../open-sse/services/systemoneRouter.js)
  exports `orderModelsByChoice` at
  [open-sse/services/systemoneRouter.js:134](../../../open-sse/services/systemoneRouter.js)
  and `buildSystemOneRouteRequest` at
  [open-sse/services/systemoneRouter.js:160](../../../open-sse/services/systemoneRouter.js),
  which reads the per-combo instruction at
  [open-sse/services/systemoneRouter.js:170](../../../open-sse/services/systemoneRouter.js).
- The adapter slice is landed: `routeSystemOneCandidates` at
  [src/sse/services/systemoneRouter.js:16](../../../src/sse/services/systemoneRouter.js),
  reading `settings.comboStrategies?.[canonicalComboName]?.smartInstructions` at
  [src/sse/services/systemoneRouter.js:23](../../../src/sse/services/systemoneRouter.js).
- The caller contract is not met. `grep -rn "routeSystemOneCandidates|systemoneRouter" src/ open-sse/ cli/`
  returns only the two defining files. No production caller imports the adapter.
- No producer exists. `grep -rn "smartInstructions" src/` returns exactly one hit,
  the adapter's read. There is no dashboard editor and no settings write, so the
  value the adapter reads can never be present.
  `src/app/api/settings/route.js:446` to
  `src/app/api/settings/route.js:449` validates `comboStrategies` only for
  `contextRequirements` and leaves other per-combo keys untouched, so the key
  would persist if something wrote it. Nothing does.
- The fork's own "smart" strategy is a different contract. It is a task-routing
  strategy at
  [open-sse/services/combo/planning.js:30](../../../open-sse/services/combo/planning.js) to
  [open-sse/services/combo/planning.js:32](../../../open-sse/services/combo/planning.js),
  applied at
  [open-sse/services/combo/planning.js:129](../../../open-sse/services/combo/planning.js) to
  [open-sse/services/combo/planning.js:131](../../../open-sse/services/combo/planning.js).
  It reaches `reorderForTask` at
  [open-sse/services/combo.js:1185](../../../open-sse/services/combo.js), which calls
  `classifyTaskLevelWithJev` at
  [open-sse/services/combo.js:603](../../../open-sse/services/combo.js) and then
  `classifyTier` with the classifier default instruction set at
  [open-sse/services/jevClassifier.js:126](../../../open-sse/services/jevClassifier.js).
  A per-combo instruction never reaches this path.
- Fixtures exist for the helper and the adapter only:
  [tests/unit/smart-router-instructions-5206.test.js](../../../tests/unit/smart-router-instructions-5206.test.js)
  and [tests/unit/systemone-choice-adapter-5206.test.js](../../../tests/unit/systemone-choice-adapter-5206.test.js).
  They call the exported helpers and the adapter directly, so they do not prove the
  caller contract.

Disposition: REQUIRED, unresolved. A helper and an adapter are credited; the
upstream contract is persist, propagate, substitute and dispatch, and three of
those four links are absent.

Smallest remaining verifiable unit: an owner decision on whether per-combo Smart
Router instructions belong on top of the fork's Jev tier path or replace part of
it. If they are wanted, the unit is one slice that adds the per-combo instruction
to the combos editor, persists it under `settings.comboStrategies`, threads it
through the top-level path at
[src/sse/handlers/chat/combo.js:288](../../../src/sse/handlers/chat/combo.js) to
[src/sse/handlers/chat/combo.js:294](../../../src/sse/handlers/chat/combo.js) and the
nested path at
[src/sse/handlers/chat/combo.js:450](../../../src/sse/handlers/chat/combo.js), and calls
`routeSystemOneCandidates` with the trusted context. Its fixture must prove
save and reload, blank fallback, isolation between two combos, nested dispatch,
rejection of an out-of-combo choice, and the defined tier effect, which is
whether the instruction changes selection, prompt text or metadata only. The
upstream `SmartPolicyModal.js` UI is the UI owner's slice, not this one.

Owner: Combo/Jev routing owner, under Full Review #2331; UI #1300.

## #5161

Frozen: base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`, head
`884f5be9bf2d71f19d1d19a44833ecc99947172a`, 10 changed paths.

Prior credit carried forward: Port candidate at
[0251-0275.md:19](9router-freeze-pr-dispositions-0251-0275.md); the earlier
"not applicable (carried)" row at
[1073-nov25-pm.md:854](1073-nov25-pm.md), which points at the batch-scoped
exclusion in [1072-nov22-verify-9e07.md](1072-nov22-verify-9e07.md) and is stated
as batch-scoped; residual at
[nov28-9router-existing-evidence-04.md:190](nov28-9router-existing-evidence-04.md);
gap analysis with credited facets at [qual-5161.md](qual-5161.md). The carried
exclusion does not survive as a per-item disposition, so the reserve semantics
stay open.

Pinned source contract, read from the pinned diff: new
`src/sse/services/quotaReserve.js`, with a five-minute per-account snapshot TTL, a
sixty-second failure backoff, a background refresh, and `getQuotaReserveHold`,
which holds an account once its remaining quota reaches the reserve share and
still selects that account when every account is held; new
`src/shared/constants/quotaWindows.js`, mapping account-wide usage windows onto
5h, 7d and 30d ids; `src/sse/services/auth.js` reserve-aware selection;
`src/app/api/usage/[connectionId]/route.js`; provider and connection editors;
upstream tests `tests/unit/quota-reserve-routing.test.js` and
`tests/unit/quota-windows.test.js`.

Current local evidence:

- `grep -rn "quotaReserve|getQuotaReserveHold|reserveShare|quotaWindows" src/ open-sse/`
  returns only `connection.quotaWindows` in the dashboard client DTO at
  [src/app/api/providers/client/route.js:143](../../../src/app/api/providers/client/route.js)
  and [src/app/api/providers/client/route.js:153](../../../src/app/api/providers/client/route.js)
  and in
  <a href="../../../src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaThresholds.js">QuotaThresholds.js:10</a>.
  There is no reserve module and no 5h/7d/30d account-window mapping.
- Credit confirmed for the strategy-select facet: the per-provider override is
  read at [src/sse/services/auth.js:598](../../../src/sse/services/auth.js) and declared at
  [src/lib/settings/settingsSchema.js:67](../../../src/lib/settings/settingsSchema.js).
- Credit confirmed for the local floors: the threshold route persists a validated
  percent per connection and quota window at
  [src/app/api/providers/[id]/quota-threshold/route.js:7](../../../src/app/api/providers/[id]/quota-threshold/route.js)
  to [src/app/api/providers/[id]/quota-threshold/route.js:36](../../../src/app/api/providers/[id]/quota-threshold/route.js);
  `resolveQuotaRoutingFloor` at
  [open-sse/config/quotaSelection.js:46](../../../open-sse/config/quotaSelection.js) resolves
  connection and window, then provider and window, then global; the floor is
  applied per connection by `isProfileBelowRoutingFloor` at
  [src/shared/services/quotaSelection.js:21](../../../src/shared/services/quotaSelection.js),
  called during ranking at
  [src/shared/services/quotaSelection.js:104](../../../src/shared/services/quotaSelection.js).
- The two rules are opposites, which is the substance of the gap. The fork's floor
  removes the account entirely and answers 503 when every account is blocked, at
  [src/sse/services/auth.js:618](../../../src/sse/services/auth.js) to
  [src/sse/services/auth.js:630](../../../src/sse/services/auth.js). The upstream reserve
  holds an account at its share and still selects it when every account is held.
  The only hold-style rule in the fork is the quota-weighted thin-pool fallback at
  [src/shared/services/quotaSelection.js:189](../../../src/shared/services/quotaSelection.js),
  which is scoped to the global or provider `quotaWeightedFloorPercent` and is not
  a per-connection share.
- Fixture exists: [tests/unit/quota-weighted-selection.test.js](../../../tests/unit/quota-weighted-selection.test.js).
  It covers the weighted pool rule, not the reserve share.

Disposition: REQUIRED, unresolved. The strategy-select facet is credited as
already present; the reserve share and the reserve-cache semantics remain
unmapped.

Smallest remaining verifiable unit: express the reserve share as a policy over
the existing resource and dimension floors before adding any cache. That means a
per-connection, per-window hold percentage that still returns the held account
when every account is held, instead of the fork's current remove-and-503 rule. The
fixture must cover a missing snapshot, a stale snapshot, a credential or account
change, per-model versus account windows, the preferred connection, the all-held
fallback and an in-flight reservation. Whether the upstream five-minute live usage
snapshot cache with sixty-second failure backoff is needed at all, or whether the
persisted snapshots the fork already keeps are sufficient, is a second and
separate decision.

Owner: Quota/account-selection owner, under Full Review #2331; provider UI #1300;
sign-in #2034.

## #5096

Frozen: base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, head
`eb851bb218b25bd9d0faa18ea3d13a9528f294c4`, 8 changed paths.

Prior credit carried forward: Unresolved at
[0276-0300.md:8](9router-freeze-pr-dispositions-0276-0300.md); pending inventory
row at [1073-nov25-pm.md:869](1073-nov25-pm.md); residual at
[nov28-9router-existing-evidence-04.md:286](nov28-9router-existing-evidence-04.md);
the "still required" list at
[5096-measured-speed-foundation.md](5096-measured-speed-foundation.md) and the
observation slice at
[5096-completion-speed-observation.md](5096-completion-speed-observation.md), both
of which record that they do not close #5096.

Pinned source contract, read from the pinned diff: new
`open-sse/services/modelSpeed.js` holding the speed store;
`open-sse/services/combo.js` adding the speed tiers, probe, measured, probed
without speed and unresolved, the twenty percent close margin that keeps near
speeds in combo order, `orderMeasuredBySpeed` and `rankModelsBySpeed` with the
reservation of a single probe turn; `src/sse/handlers/chat.js` reading the client
speed mode; the three chatCore handlers recording completed-response speed;
the dashboard combos page adding the strategy option; upstream test
`tests/unit/combo-fastest.test.js`.

Current local evidence:

- Credit confirmed for the state and ranking slice:
  [open-sse/services/modelSpeed.js:32](../../../open-sse/services/modelSpeed.js) exports
  `getSpeedMode`, [open-sse/services/modelSpeed.js:49](../../../open-sse/services/modelSpeed.js)
  exports `recordModelSpeed`, and
  [open-sse/services/combo/speedRanking.js:43](../../../open-sse/services/combo/speedRanking.js)
  exports `rankModelsBySpeed`.
- Credit confirmed for the observation slice: recording is wired in all three
  handlers at
  [open-sse/handlers/chatCore/streamingHandler.js:507](../../../open-sse/handlers/chatCore/streamingHandler.js),
  [open-sse/handlers/chatCore/nonStreamingHandler.js:986](../../../open-sse/handlers/chatCore/nonStreamingHandler.js)
  and
  [open-sse/handlers/chatCore/sseToJsonHandler.js:522](../../../open-sse/handlers/chatCore/sseToJsonHandler.js).
- The selection contract is absent.
  `grep -rn "rankModelsBySpeed|combo/speedRanking" src/ open-sse/ cli/` returns
  only the definition. No caller selects by speed.
  `grep -rn "getSpeedMode" src/ open-sse/` returns only the definition, so the
  client speed mode is never read from the request.
  `grep -rn "fastest" open-sse/services/combo.js src/sse/handlers/chat/combo.js`
  returns no match.
- The strategy vocabulary has no speed strategy.
  [src/shared/ui/v5/preservation/routing-fixtures.js:6](../../../src/shared/ui/v5/preservation/routing-fixtures.js)
  lists `fallback`, `round-robin`, `weighted`, `smart-scoring`, `smart` and
  `fusion`. `orderByStrategy` at
  [open-sse/services/combo/planning.js:35](../../../open-sse/services/combo/planning.js) to
  [open-sse/services/combo/planning.js:38](../../../open-sse/services/combo/planning.js)
  has no speed tier, and the dashboard selects offer no fastest option at
  <a href="../../../src/app/(dashboard)/dashboard/combos/page.js">src/app/(dashboard)/dashboard/combos/page.js:641</a>
  or
  [src/shared/ui/v5/combos/ReviewCombosPage.jsx:624](../../../src/shared/ui/v5/combos/ReviewCombosPage.jsx).
- Fixtures exist for the landed slices:
  [tests/unit/model-speed-ranking-5096.test.js](../../../tests/unit/model-speed-ranking-5096.test.js)
  and
  [tests/unit/completion-speed-observation-5096.test.js](../../../tests/unit/completion-speed-observation-5096.test.js).
  They prove the store, the ranking and the recording. They do not prove dispatch
  selection, which is the open contract.

Disposition: REQUIRED, unresolved. Measurement and ranking are credited; the
fastest-strategy selection contract is absent.

Smallest remaining verifiable unit: one slice that adds the speed tier to the
combo strategy planner as a distinct strategy, threads the client speed mode from
the chat entry point into `getSpeedMode`, and adds the dashboard strategy option
through the UI owner. Its fixture must prove the tier order probe, measured,
probed without speed, unresolved, the twenty percent close margin, the single
probe reservation, fallback after a 429 and the preservation of every fallback
candidate, alongside the existing quota, fallback and cancellation behaviour.
No live benchmark, no measured performance claim and no fastest-route claim
follows.

Owner: Combo ranking/accounting owner, under Full Review #2331; UI #1300.

## #4945

Frozen: base `87a74e1bda3677193c6f71a7e2100c90311f0689`, head
`923a176a0c3817caab84236bbe303d79e5f6bb34`, 30 changed paths.

Prior credit carried forward: Unresolved at
[0301-0325.md:28](9router-freeze-pr-dispositions-0301-0325.md); pending inventory
row at [1073-nov25-pm.md:914](1073-nov25-pm.md); residual at
[nov28-9router-existing-evidence-05.md:115](nov28-9router-existing-evidence-05.md);
and the equivalent verdict for the named contract at
[qual-4945.md](qual-4945.md), whose own residuals list is carried forward below
unchanged.

Pinned source contract, read from the pinned diff: new
`src/shared/services/quotaGuard.js` with
`DEFAULT_QUOTA_GUARD = { enabled: false, thresholdPercent: 50 }`,
`QUOTA_GUARD_INTERVAL_MS = 60_000`, `normalizeQuotaGuard` bounding the percentage
to below 100, `isQuotaGuardPaused`, `resumeQuotaGuard` for manual override and
`evaluateQuotaGuard`, which computes per-window remaining percentage, filters
codex to `session` and `weekly` and claude to `session (5h)` and `weekly (7d)`,
and retains the previous state when the observation is incomplete, errored or
stale; new `src/shared/services/quotaGuardMonitor.js`; new
`src/app/api/providers/[id]/quota-guard/route.js`; new
`src/shared/components/QuotaGuardButton.js`; `src/instrumentation.js`;
`src/shared/services/quotaAutoPing.js`; `src/sse/services/auth.js`; and ten
upstream test files.

Current local evidence, named contract by named contract:

- Saved threshold, covered. The threshold route at
  [src/app/api/providers/[id]/quota-threshold/route.js:7](../../../src/app/api/providers/[id]/quota-threshold/route.js)
  to
  [src/app/api/providers/[id]/quota-threshold/route.js:36](../../../src/app/api/providers/[id]/quota-threshold/route.js)
  persists a validated percent per connection and quota window, accepts
  `percent=null` to clear, and rejects an unknown window.
  `resolveQuotaRoutingFloor` at
  [open-sse/config/quotaSelection.js:46](../../../open-sse/config/quotaSelection.js)
  resolves the connection and window, then the provider and window, then the
  global. `isProfileBelowRoutingFloor` at
  [src/shared/services/quotaSelection.js:21](../../../src/shared/services/quotaSelection.js)
  applies the floor per connection. The dashboard writes it at
  <a href="../../../src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaThresholds.js">QuotaThresholds.js:22</a>.
- Unattended recovery, covered. Eligibility is recomputed from the current quota
  snapshot at every selection at
  [src/sse/services/auth.js:610](../../../src/sse/services/auth.js) with no operator
  action. The snapshot itself refreshes without operator action: the background
  quota refresh is started at
  [src/shared/services/initializeApp.js:132](../../../src/shared/services/initializeApp.js)
  through `refreshProviderQuota` at
  [src/shared/services/quotaAutoPing.js:18](../../../src/shared/services/quotaAutoPing.js)
  and [src/shared/services/providerQuotaTracker.js:522](../../../src/shared/services/providerQuotaTracker.js),
  and the credential path refreshes it too at
  [src/sse/services/auth.js:873](../../../src/sse/services/auth.js).
- All-paused contract, covered. When every candidate is floor-blocked the fork
  answers `allRateLimited`, `lastErrorCode: 503`,
  `lastError: "Provider quota routing floor reached"` and `localQuotaFloor: true`
  at [src/sse/services/auth.js:618](../../../src/sse/services/auth.js) to
  [src/sse/services/auth.js:630](../../../src/sse/services/auth.js).
- Literal fixture coverage. [tests/unit/port9r-quota-threshold-3584.test.js](../../../tests/unit/port9r-quota-threshold-3584.test.js)
  asserts, in literal values, threshold validation and inherited restore at
  [tests/unit/port9r-quota-threshold-3584.test.js:18](../../../tests/unit/port9r-quota-threshold-3584.test.js),
  the floor reaching reservation admission at
  [tests/unit/port9r-quota-threshold-3584.test.js:26](../../../tests/unit/port9r-quota-threshold-3584.test.js),
  and a block at ratio 0.1 with recovery at ratio 0.3 and no operator action, plus
  an untracked observation that does not block, at
  [tests/unit/port9r-quota-threshold-3584.test.js:34](../../../tests/unit/port9r-quota-threshold-3584.test.js).
  [tests/unit/provider-quota-selection.test.js](../../../tests/unit/provider-quota-selection.test.js)
  asserts the all-below-floor response shape.

Documented differences, carried forward from
[qual-4945.md](qual-4945.md) and confirmed against the pinned diff. These are the
whole-head residual, and no whole-head parity is claimed:

1. The upstream persists a `quotaGuardState` row per connection with
   `checkedAt`, `paused`, `override` and `windows`, written with a compare-and-set
   by a sixty-second monitor. The fork keeps no paused state and derives
   eligibility from snapshots, so there is no persisted pause to display.
2. The upstream provides a manual resume control. The fork has none.
3. The upstream filters guard windows by provider name. The fork scopes the
   threshold by quota-window `dimensionKey`.
4. The upstream all-paused response carries `allQuotaPaused` and
   `retryAfter now+60s`. The fork returns `localQuotaFloor` and `retryAfter null`,
   because recovery is snapshot-driven rather than tick-driven.
5. The upstream auto-ping skips a guard-paused account. The fork has no
   paused-account concept and consults the routing floor only in
   `canDeferQuotaRefresh` at
   [src/shared/services/providerQuotaPreflight.js:350](../../../src/shared/services/providerQuotaPreflight.js).
6. The upstream stores the guard on the connection row. The fork stores the floor
   in `settings.quotaSelection`.

Disposition: already present with direct evidence for the named contract, which
the E14 row names as the saved threshold and the unattended recovery. The whole
upstream head is not claimed; the six differences above remain the whole-head
residual, and the earlier equivalent verdict at [qual-4945.md](qual-4945.md) is
confirmed for that scope rather than discarded.

Smallest remaining verifiable unit: none for the named contract. If the owner
wants whole-head parity, that is one separate unit, a persisted per-connection
guard state row with a sixty-second monitor that pauses and un-pauses, plus a
manual resume control, with its own offline fixture. It is not required to close
the named contract and must not be bundled into it.

Owner: Quota/auth owner #2034 with root coordination. No parallel scheduler
assignment. Existing routing lockouts must be preserved.

## #4937

Frozen: base `87a74e1bda3677193c6f71a7e2100c90311f0689`, head
`15033ed69e2ad74de82e7b5e033de10dbd3f790c`, 14 changed paths.

Prior credit carried forward: Unresolved at
[0326-0350.md:8](9router-freeze-pr-dispositions-0326-0350.md); pending inventory
row at [1073-nov25-pm.md:919](1073-nov25-pm.md); the recovery row at
[9router-freeze-source-proof-recovery-02.md:23](9router-freeze-source-proof-recovery-02.md)
to [9router-freeze-source-proof-recovery-02.md:29](9router-freeze-source-proof-recovery-02.md),
which keeps the named active claimant unverified; residual at
[nov28-9router-existing-evidence-05.md:127](nov28-9router-existing-evidence-05.md);
and four landed slices, the configuration at
[4937-checkin-config.md](4937-checkin-config.md), the reservations at
[4937-checkin-reservations.md](4937-checkin-reservations.md), the dashboard at
[4937-checkin-dashboard.md](4937-checkin-dashboard.md) and the API composition at
[checkin-api-composition-4937.md](checkin-api-composition-4937.md).

Pinned source contract, read from the pinned diff: new
`src/shared/services/checkinProviders.js` with the per-provider protocols; new
`src/shared/services/checkinScheduler.js`, which is default off, records a day
only when a result proves the day was handled, so that a full-round failure
retries on the next start, runs provider by provider and account by account
serially, delays the first round after boot with a `NINEROUTER_CHECKIN_DELAY_MS`
override, ticks every thirty minutes, and writes `DATA_DIR/checkin-state.json`
atomically; `src/instrumentation.js` `register()` starts the scheduler, with the
source file's own comment explaining that `initializeApp.js` alone never fires on
an API-only gateway, and `initializeApp.js` kept as a redundant idempotent
fallback; `src/app/api/checkin/route.js`;
`src/app/(dashboard)/dashboard/checkin/page.js` and `CheckinClient.js`;
`src/shared/components/Sidebar.js`; `src/lib/db/repos/settingsRepo.js`;
upstream tests `tests/unit/checkin-providers.test.js`,
`tests/unit/checkin-scheduler.test.js` and `tests/unit/checkin-i18n.test.js`.

Current local evidence, credited:

- Configuration: [src/lib/providerCheckin/config.js](../../../src/lib/providerCheckin/config.js)
  owns `CHECKIN_ACCOUNT_PROVIDERS`, `validateCheckinConfig` and
  `currentCheckinConfig`, default off, with the selection shape and timezone
  rules.
- Engine: [open-sse/services/providerCheckin/controller.js:6](../../../open-sse/services/providerCheckin/controller.js)
  computes the provider day, UTC+8 except the MiniMax IANA timezone, and
  [open-sse/services/providerCheckin/controller.js:21](../../../open-sse/services/providerCheckin/controller.js)
  creates the controller, which fences before dispatch and marks only a proved
  success.
- Durable per-day fence: [src/lib/providerCheckin/reservations.js:9](../../../src/lib/providerCheckin/reservations.js)
  creates exclusive reservation directories with fsync and a capacity of 10,000,
  and writes the outcome into the fence.
- Adapters: [open-sse/services/providerCheckin/adapters.js](../../../open-sse/services/providerCheckin/adapters.js)
  covers the CodeBuddy, Qoder and MiniMax protocols.
- API: [src/app/api/checkin/route.js](../../../src/app/api/checkin/route.js) reads
  the configuration and reports `lifecycle: "stopped"` at
  [src/app/api/checkin/route.js:42](../../../src/app/api/checkin/route.js), persists
  only `autoCheckin` at
  [src/app/api/checkin/route.js:53](../../../src/app/api/checkin/route.js), and
  accepts only an explicit `probe` or `claim` mode.
- Dashboard: <a href="../../../src/app/(dashboard)/dashboard/checkin/page.js">src/app/(dashboard)/dashboard/checkin/page.js</a>.
- Fixtures: [tests/unit/provider-checkin-frozen-4937.test.js](../../../tests/unit/provider-checkin-frozen-4937.test.js)
  covers the inert controller with no timer by default, daily concurrent
  account and region isolation, an unknown outcome fenced without a success mark
  and without replay, a probe that never reserves, the UTC+8 and MiniMax zone
  boundaries, and atomic reservations fencing two owners and surviving a
  restart. Also
  [tests/unit/provider-checkin-config-4937.test.js](../../../tests/unit/provider-checkin-config-4937.test.js),
  [tests/unit/provider-checkin-reservations-2034.test.js](../../../tests/unit/provider-checkin-reservations-2034.test.js),
  [tests/unit/provider-checkin-api-2034.test.js](../../../tests/unit/provider-checkin-api-2034.test.js),
  [tests/unit/checkin-dashboard-4937.test.js](../../../tests/unit/checkin-dashboard-4937.test.js) and
  [tests/unit/checkin-settings-schema-2034.test.js](../../../tests/unit/checkin-settings-schema-2034.test.js).

Current local evidence, the open gap:

- There is no daily scheduler and no startup activation.
  `grep -rn "autoCheckin" src/ open-sse/` returns only the write at
  [src/app/api/checkin/route.js:53](../../../src/app/api/checkin/route.js), the
  validation at
  [src/app/api/settings/route.js:189](../../../src/app/api/settings/route.js), the
  read at [src/lib/providerCheckin/config.js:72](../../../src/lib/providerCheckin/config.js)
  and the schema and scoped-key declarations at
  [src/lib/settings/settingsSchema.js:259](../../../src/lib/settings/settingsSchema.js),
  [src/lib/settings/settingsSchema.js:275](../../../src/lib/settings/settingsSchema.js) and
  [src/lib/settings/settingsSchema.js:363](../../../src/lib/settings/settingsSchema.js).
  There is no consumer.
- The controller's own scheduler is disabled in the only production creation path.
  `grep -rn "createCheckinController" src/ open-sse/` returns the definition, its
  import, its doc comment and a single production creation site at
  [src/lib/providerCheckin/service.js:61](../../../src/lib/providerCheckin/service.js),
  which passes `schedule: () => undefined, unschedule: () => {}` at
  [src/lib/providerCheckin/service.js:71](../../../src/lib/providerCheckin/service.js)
  with the comment that explicit API actions have no background scheduler
  ownership. The controller's `arm` loop at
  [open-sse/services/providerCheckin/controller.js:77](../../../open-sse/services/providerCheckin/controller.js)
  therefore never fires.
- The startup seams do not start check-in.
  [src/instrumentation.js:20](../../../src/instrumentation.js) reaches
  [src/instrumentation.node.js](../../../src/instrumentation.node.js) and then
  [src/lib/startup/startupTasks.js](../../../src/lib/startup/startupTasks.js).
  [src/shared/services/initializeApp.js:132](../../../src/shared/services/initializeApp.js)
  starts the quota auto-ping, and
  [src/shared/services/initializeApp.js:137](../../../src/shared/services/initializeApp.js)
  starts the background token refresh and the Antigravity scheduler. No check-in
  task appears in either.
- The upstream source paths `src/shared/services/checkinProviders.js` and
  `src/shared/services/checkinScheduler.js` are absent. The fork uses a different
  layout, `src/lib/providerCheckin/` and `open-sse/services/providerCheckin/`,
  which is a layout difference and not the gap.
- The fork has no `DATA_DIR/checkin-state.json` equivalent. Its durable day fence
  is the reservation key, which encodes the provider, account, day and zone, at
  [open-sse/services/providerCheckin/controller.js:58](../../../open-sse/services/providerCheckin/controller.js).
  That covers duplicate-day persistence for the request-scoped path, and it does
  not cover a scheduled path that never runs.

Disposition: REQUIRED, unresolved. This is not "not applicable". The landed local
reports explicitly record startup and scheduler ownership as still required, so
no established product-scope reason excludes the subsystem, and the upstream
feature is an opt-in daily automatic check-in whose automatic part is absent. The
upstream whole head is therefore open while the four landed local slices keep
their credit.

Smallest remaining verifiable unit: an owner product decision first, on whether
automatic daily claiming is wanted or whether check-in stays request-scoped only.
That decision belongs to the owner and is not made here. If automatic claiming is
wanted, the unit is one long-lived controller owner on the startup seam that
reads the saved `autoCheckin` configuration, runs a delayed first round and then
a periodic tick, writes the proved-day state durably, and stops when the opt-in
is revoked. Its fixture uses a fake clock and a fake transport and must prove
that a disabled configuration starts nothing, that enabling runs exactly one
round, that a proved claimed day is not repeated, that a full-round failure is
retried, and that a revoked opt-in stops the tick.

Owner: the workflow/provider owner retained by
[9router-freeze-source-proof-recovery-02.md:29](9router-freeze-source-proof-recovery-02.md),
whose named active claimant remains unverified. Root coordinates. Keep the
startup, state and UI slices separate, as the prior reports require.

---

## Limits

- No product, test, script, manifest, service, setting, issue or pull request was
  changed. Only this report was added.
- No upstream intake, no head refresh, no PR, no issue, no live or provider call,
  no browser, no service operation, no deployment, no push and no merge was
  performed.
- The November 27 freeze, the Review merge lock, Sign-in and provider claims and
  UI ownership are preserved. The UI slices named above remain with their owners.
- No row is closed by an account waiver. The waiver recorded in
  [2026-11-28-owner-account-waiver.md](2026-11-28-owner-account-waiver.md) does
  not close code, proof or product-decision gaps, and none of these six rows is
  account-only.
- Test evidence in this report is cited by fixture file and assertion, not by a
  rerun. This worker ran no test suite. The full gate passed on
  `907abff52f635f50582d2240a25716a219bea8c7` only, which is historical evidence
  for that commit and is not a pass for this worker. A test title is not proof
  that any behaviour runs in production.
- Source-equivalence is not inferred from a test title or from a filename list.
  Each row above states the production caller, the actual behaviour and the
  literal fixture separately.
- No whole-head parity is claimed for any of the six rows. The scoped slices and
  the whole-head residuals are stated separately in each section.
- The composite-head hunk ledgers of the huge frozen heads are not part of this
  scope and were not audited here. None of these six heads is a 300-path or
  1208-path composite, and the largest, #4945 at 30 paths, was read at the level
  of its guard contract, with the six remaining upstream-only surfaces named
  explicitly rather than left as an unmapped path count.
