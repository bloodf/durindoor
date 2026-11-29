# Required qualification composite — frozen 72 residuals, assigned slice

Date: 2026-11-29
Local HEAD at qualification time: `aea0e1c2e1` (`Merge commit 'c70e230d238c6b4d6310a70148c97c113ea8c073' into orq/tp9vm9/integration`)
Local product baseline: `26f1b6b750d95770b4bad80f07431fa8d9fdc583` (documentation-only commits after `907abff5`)
Assigned IDs: `#5276`, `#5266`, `#5239`, `#4970`, `#4929`, `#4762`, `#4934`, `#4887`

## Scope

This report reconciles eight named still-open frozen qualification rows against the
integrated local tree. It ports nothing, changes no product, test, source, census or
gate file, and closes no row by assertion alone.

Every disposition below is one of:

- **already present** — the frozen contract is satisfied by current local production
  wiring with literal fixture coverage naming it.
- **ported** — a landed local change already carries the frozen contract; the landed
  commit and its fixture are named.
- **REQUIRED (unresolved)** — the complete relevant contract is not supported locally.

No row is closed as *not applicable*. Two rows (`#4970`, `#4929`) describe subsystems
that are entirely absent from this fork. Absence is recorded as an open gap, not as an
established product-scope exclusion, because no stored report, census row or product
decision in this repository establishes those subsystems as out of scope for DurinDoor.

## Method and evidence rules

1. Pins were recovered from the stored census
   [2026-11-28-live-upstream-census.json](2026-11-28-live-upstream-census.json) and
   cross-checked against the per-ID sections of
   [2026-11-28-frozen-release-blockers.md](2026-11-28-frozen-release-blockers.md) and the
   E12/E13/E14 evidence reports
   [nov28-9router-existing-evidence-03.md](nov28-9router-existing-evidence-03.md),
   [nov28-9router-existing-evidence-04.md](nov28-9router-existing-evidence-04.md),
   [nov28-9router-existing-evidence-05.md](nov28-9router-existing-evidence-05.md).
   All eight census rows carry `freeze_relation: same_frozen_head` and `frozen_head`
   equal to the base/head pair recorded in the blockers matrix. No pin was changed.
2. Existing dispositions were read before any new evidence was gathered and are
   preserved, never discarded: [frozen-sync-qualification-a.md](frozen-sync-qualification-a.md),
   [2026-11-28-frozen-auth-packet-c.md](2026-11-28-frozen-auth-packet-c.md),
   [9router-freeze-source-proof-recovery-02.md](9router-freeze-source-proof-recovery-02.md),
   [9router-freeze-source-proof-recovery-03.md](9router-freeze-source-proof-recovery-03.md),
   [argon-frozen-contract-2034.md](../argon-frozen-contract-2034.md) and
   [argon-medium-default-2034.md](../argon-medium-default-2034.md).
3. Pinned source content was compared at the frozen base/head pair only. No newer
   upstream head was read, and no upstream PR head was used as a substitute for the
   pinned pair. Where a pinned diff is byte-identical to a receipt already stored in
   this repository, that identity is stated.
4. Local evidence is production wiring plus literal fixture coverage. A helper, a
   registry row, or an isolated test on its own was not accepted as proof of a caller
   contract; where only the isolated artifact exists, the row stays open.
5. The full gate is historical. `907abff52f635f50582d2240a25716a219bea8c7` is the only
   receipt for a passing full gate and it is reused with its original limits. No test
   suite was executed in this worker. No test title is treated as proof of source
   equivalence.

## Disposition summary

| ID | Frozen head | Head-diff scope | Prior credit | Disposition |
|---|---|---|---|---|
| `#5276` | `5a2e73edfe9a5f5625309cb2569c87389c3deb94` | 5 paths | retryable Claude terminal subpart | REQUIRED (unresolved) — 2 facets already present, 1 local superset, 2 absent |
| `#5266` | `21e36858cb6f165f64e2888a475cc1b05cdcfb3f` | 1187 paths | none | REQUIRED (unresolved) — head not audited; ledger preserved |
| `#5239` | `74f75a7712621411c5f8692aa17d432a5babe431` | 13 paths | none | REQUIRED (unresolved) — mixed: 3 already present, 2 local divergences, 4 files unmapped |
| `#4970` | `996dc1fe6acb60ffc3288b3f9f6cde082b68ce93` | 37 paths | none | REQUIRED (unresolved) — HA subsystem absent; 1 scoped facet already present |
| `#4929` | `c263809fda1f4e5153ee5e1aee815226509f25a6` | 35 paths | none | REQUIRED (unresolved) — custom-JSON provider subsystem absent |
| `#4762` | `36c04cbf368cc465a4da58dd409cfaa18a12eaaf` | 200 paths | DeepRelay registry byte-identical; usage handler differs | REQUIRED (unresolved) — 1 slice already present, 1 slice differs, 1 fixture missing |
| `#4934` | `64492c7e21eff6a4130a30c46cfde0daf243bb20` | 11 paths | Argon routing, PDF, CLI, quota | REQUIRED (unresolved) — pricing facet open |
| `#4887` | `4aadeea762bb709da35e605e372648f77297a89f` | 9 paths | Argon catalog, caps, clamp | REQUIRED (unresolved) — pricing facet open |

No row reached *ported* for a whole head. Three rows (`#4934`, `#4887`, and the
`#5276`/`#5266` stall-guard family) have landed, fixture-backed slices that are
reported separately from whole-head parity.

### Scope reconciliation: assigned-base paths versus head-diff paths

The blockers matrix records *assigned-base paths*, which is the base-tree scope of the
row. The actual base-to-head diff of the frozen head is smaller for two rows, and the
two figures must not be conflated:

| ID | Assigned-base paths (matrix) | Pinned base-to-head diff paths | Note |
|---|---|---|---|
| `#5276` | 300 | 5 | The 300-path base scope was **not** audited |
| `#5266` | 1208 | 1187 | Difference of 21 paths is base-tree scope, not diff scope |
| `#5239` | 13 | 13 | equal |
| `#4970` | 37 | 37 | equal |
| `#4929` | 35 | 35 | equal |
| `#4762` | 200 | 200 | equal |

This report audits the head diff, because that is the frozen source content that
carries the contract. It does not claim the wider assigned-base scope was audited.

---

## `#5276` — upstream stream stall guard and Claude retryable terminal

Frozen pins: base `3a978a631ad65529c06e48ce495092d5bba29f46`, head
`5a2e73edfe9a5f5625309cb2569c87389c3deb94`; census `freeze_relation: same_frozen_head`.
Pinned diff receipt: 8,505 bytes, 5 paths, SHA256
`2dc71ef14ac972e6d8837ec0db1cf2ecf35849d26a6da3a959e82237d0e67a68`.

Prior credit preserved: [frozen-sync-qualification-a.md](frozen-sync-qualification-a.md)
credits the narrow retryable Claude terminal subpart as present at local pin
`1106e52b962913b4b44ba76bc56d03288c721eb3`, and names the first bounded follow-up as
the `open-sse/handlers/chatCore/streamingHandler.js` hunks against the current handler
and the existing stalled-stream fixture, checking the first-byte/idle deadlines and
cancellation. That follow-up is completed below against the current tree.

The pinned head diff touches five paths. Each was reconciled.

### Facet 1 — `open-sse/executors/base.js`, new `guardStream()`

Frozen source: `guardStream(response, { firstChunkMs, idleMs })` wraps the **upstream
fetch response** before any translator reads it. `FIRST_CHUNK_TIMEOUT_MS` defaults to
45000 from `UPSTREAM_FIRST_CHUNK_TIMEOUT_MS`; `STREAM_IDLE_TIMEOUT_MS` defaults to 60000
from `UPSTREAM_STREAM_IDLE_TIMEOUT_MS`. The frozen comment states the contract
precisely: *before the first chunk we retry upstream transparently, after it we end the
stream with an error so the client retries a clean stream*. The guard is applied in the
executor retry loop, so a first-chunk rejection re-enters that loop.

Local state: **absent under that contract.** `guardStream`,
`UPSTREAM_FIRST_CHUNK_TIMEOUT_MS` and `UPSTREAM_STREAM_IDLE_TIMEOUT_MS` appear nowhere
in `open-sse/`, `src/` or `tests/`. The fork instead bounds the **downstream** stream in
[open-sse/utils/streamHandler.js](../../../open-sse/utils/streamHandler.js#L2), which
imports `STREAM_FIRST_CHUNK_TIMEOUT_MS` and `STREAM_STALL_TIMEOUT_MS` from
[open-sse/config/runtimeConfig.js](../../../open-sse/config/runtimeConfig.js#L109)
(360000 and 200000 ms). Two differences matter and are not cosmetic:

1. **Layer.** The local watchdog runs after the executor returned, so a first-chunk
   stall cannot re-enter the executor retry loop. The frozen "retry upstream
   transparently before the first chunk" behaviour has no local equivalent.
2. **Defaults.** Local 200000/360000 ms against the frozen 45000/60000 ms.

Local coverage of the *bound itself* is real and literal:
[tests/unit/stream-first-chunk-timeout.test.js](../../../tests/unit/stream-first-chunk-timeout.test.js)
asserts the TTFT error and a single abort, the abort when no bytes arrive before the
deadline, and that the TTFT timer is cleared after the first upstream byte;
[tests/unit/chatcore-quota-reservation.test.js](../../../tests/unit/chatcore-quota-reservation.test.js#L411)
advances past `STREAM_STALL_TIMEOUT_MS` to exercise the idle stall.

### Facet 2 — `open-sse/handlers/chatCore.js`, Claude Messages-API default

Frozen source: `let stream = providerRequiresStreaming ? true : (sourceFormat === FORMATS.CLAUDE ? body.stream === true : body.stream !== false);`
— Messages-API requests are non-streaming unless `stream: true` is explicit.

Local state: **already present, and broader.**
[open-sse/handlers/chatCore/streamFlag.js](../../../open-sse/handlers/chatCore/streamFlag.js#L22)
resolves `let stream = providerRequiresStreaming ? true : bodyStream === true;` for every
client, not only Claude clients, and
[open-sse/handlers/chatCore.js](../../../open-sse/handlers/chatCore.js#L664) calls it.
The frozen Claude rule is therefore satisfied by a strictly wider local rule. Coverage:
[tests/unit/resolve-stream-flag.test.js](../../../tests/unit/resolve-stream-flag.test.js).

### Facet 3 — `open-sse/handlers/chatCore/nonStreamingHandler.js`, Claude projection

Frozen source: at the OpenAI-shaped `result` return, `return sourceFormat === FORMATS.CLAUDE ? openAICompletionToClaudeMessage(result) : result;`

Local state: **already present under a later structure.**
`openAICompletionToClaudeMessage` exists at
[open-sse/translator/response/completionProjector.js](../../../open-sse/translator/response/completionProjector.js#L52)
and is dispatched at line 382 of the same file;
[open-sse/handlers/chatCore/nonStreamingHandler.js](../../../open-sse/handlers/chatCore/nonStreamingHandler.js#L385)
converts a Claude client against an OpenAI upstream into the Anthropic Messages shape.
The frozen projection is present; the local call graph is a shared projector rather than
an inline call in the handler.

### Facet 4 — `open-sse/utils/streamHelpers.js`, `buildStreamErrorBytes`

Frozen source: `const claudeError = statusCode >= 500 ? { ...error, type: "overloaded_error" } : error;`
— only a 5xx is reported to a Messages-API client as retryable; a 4xx keeps its own type
so the client ends the turn.

Local state: **present but a superset.**
[open-sse/utils/streamHelpers.js](../../../open-sse/utils/streamHelpers.js#L228) marks the
Claude branch `overloaded_error` unconditionally, with no 5xx gate. Every in-band
Claude stream error is therefore retryable locally, where the frozen source retries
only transient failures. The local comment states the intent ("Claude clients retry
transient in-band failures when marked overloaded"), so the divergence is a deliberate
local widening, not an accident — but it is a divergence from the frozen contract and
it is not closed by assertion.

Prior credit check: [frozen-sync-qualification-a.md](frozen-sync-qualification-a.md)
credited the retryable Claude terminal subpart, and the local behaviour is confirmed at
[open-sse/utils/streamTerminal.js](../../../open-sse/utils/streamTerminal.js#L494) with
literal coverage in
[tests/unit/port-5276-claude-stalled-stream-retryable.test.js](../../../tests/unit/port-5276-claude-stalled-stream-retryable.test.js)
(two cases: earlier frames then `overloaded_error` when upstream goes silent, and an
early upstream end marked retryable). That credit holds against the current tree.

### Facet 5 — `tests/unit/stream-stall-guard.test.js`

Frozen source adds a new fixture with five cases (healthy stream passthrough, no first
chunk in time, mid-answer stall after delivering what arrived, stream ending before any
chunk, and a 504 surfaced to a Messages-API client as `overloaded_error`).

Local state: **the file does not exist.** No local file is named
`stream-stall-guard.test.js`. The TTFT and idle-stall bounds are covered by the
fixtures named in facet 1, and the retryable-terminal case by the fixture named in
facet 4, but the frozen fixture's own assertions on `guardStream` — the upstream-side
first-chunk rejection and the mid-answer error after partial delivery — have no local
counterpart.

### Disposition

**REQUIRED (unresolved).** Facets 2 and 3 are already present with direct evidence;
facet 4 is a local superset of the frozen contract and needs an owner decision, not a
copy; facets 1 and 5 are absent, and facet 1 is the behavioural core of the head.

Smallest remaining verifiable unit: port the `guardStream` contract at the executor
layer (upstream-side first-chunk rejection that re-enters the executor retry loop, plus
an idle bound), decide whether to adopt the frozen 45000/60000 defaults or record the
local 200000/360000 values as an explicit deviation, and land the five frozen
assertions as a local fixture. Owner: durindoor-sync.

---

## `#5266` — composite upstream head, 1187 paths

Frozen pins: base `3a978a631ad65529c06e48ce495092d5bba29f46`, head
`21e36858cb6f165f64e2888a475cc1b05cdcfb3f`; census `freeze_relation: same_frozen_head`.
Pinned diff receipt: 7,268,227 bytes, 1,187 paths, SHA256
`de58ea73c4eccc2e6114b91bab088c9506d2b1eb83cb4501900d3f7f3f16e4d2`.

Prior credit: none specific to this ID.

**This head was not audited.** A 1,187-path composite spanning 7.27 MB cannot be
classified from a filename list, and this report does not attempt to. The path list is
not treated as evidence of any contract.

What was checked, and what it proves:

- The named first bounded follow-up from
  [frozen-sync-qualification-a.md](frozen-sync-qualification-a.md) for this row is the
  `open-sse/handlers/chatCore/streamingHandler.js` hunk set against the current handler
  and the existing stalled-stream fixture. The current
  [open-sse/handlers/chatCore/streamingHandler.js](../../../open-sse/handlers/chatCore/streamingHandler.js#L340)
  exists and routes its stream through the same downstream stall watchdog examined
  under `#5276` — it imports `pipeWithDisconnect` at line 7 and
  `STREAM_STALL_TIMEOUT_MS` at line 9, and calls the pipe at line 340 — and the
  stalled-stream fixture named there
  ([tests/unit/port-5276-claude-stalled-stream-retryable.test.js](../../../tests/unit/port-5276-claude-stalled-stream-retryable.test.js))
  is present in the tree. No test was executed in this worker, so no pass state is
  claimed for it. This establishes that the local handler and fixture exist and are
  wired; it does **not** establish that the pinned `streamingHandler.js` hunks are
  already in the local file, because those hunks were not individually compared against
  the pinned diff.
- The `#5276` stall-guard family is the one concrete contract in this head's vicinity
  with an exact named source, and its own disposition is unresolved above.

### Disposition

**REQUIRED (unresolved).** Whole-head parity is not claimed and not reached.

Incomplete hunk ledger, preserved as-is: 1,187 pinned paths, 0 audited against local
production wiring, 0 closed. The next unmapped partition is the executor and handler
transport layer of the pinned diff — specifically the `open-sse/executors/` and
`open-sse/handlers/chatCore/` path sets — because that is where the `#5276` stall-guard
contract lives and it is now bounded to a 5-path source comparison that the next
worker can complete against the already-verified pinned diff bytes. Smallest remaining
verifiable unit: partition the pinned diff by path prefix, then audit the
`open-sse/executors/` + `open-sse/handlers/chatCore/` partition first and record the
per-path ledger row by row. Owner: durindoor-sync.

---

## `#5239` — upstream test-expectation refresh, 13 files

Frozen pins: base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, head
`74f75a7712621411c5f8692aa17d432a5babe431`; census `freeze_relation: same_frozen_head`.

Pinned diff receipt: 34,365 bytes, 13 paths, SHA256
`d929fdbce3d29036335b44f74dfe7d32a42508839fe6c78fc2936cf16f8be2c6`. This is **byte
identical to the receipt stored in
[nov28-9router-existing-evidence-04.md](nov28-9router-existing-evidence-04.md)**
("34,365 bytes, 13 paths, raw SHA256
d929fdbce3d29036335b44f74dfe7d32a42508839fe6c78fc2936cf16f8be2c6"), which confirms the
source compared here is the frozen source and not a newer head.

This head changes test expectations only. For each of the 13 files the question is
whether the local fork's *behaviour* matches the frozen expectation and whether a
literal local fixture asserts it. Four of the 13 source files have no local
counterpart at all.

### Already present, with literal local coverage

1. **`tests/unit/combo-credit-fallback.test.js`** — the frozen expectation flips a 400
   `Bad request` from terminal to continuing the combo. Local
   [combo-credit-fallback.test.js](../../../tests/unit/combo-credit-fallback.test.js#L14)
   already carries `["Bad request", true]` and asserts the continuation at line 30.
2. **`tests/unit/commandcode-to-openai.test.js`** — the frozen expectation makes the
   CommandCode translator throw the upstream error instead of emitting fake content.
   Local [commandcode-to-openai.test.js](../../../tests/unit/commandcode-to-openai.test.js#L129)
   asserts `.toThrow(/Boom/)` for a `server_error` event, and the production throw is
   at
   [open-sse/translator/response/commandcode-to-openai.js](../../../open-sse/translator/response/commandcode-to-openai.js#L216).
3. **`tests/unit/cursor-models.test.js`** — the frozen expectation replaces the module
   mock with a `vi.spyOn(http2, "connect")` so the request headers can be asserted:
   `:authority` and `:scheme` present, `connect-accept-encoding` absent. The local
   *production* code sets exactly that:
   [open-sse/services/catalogs/cursorModels.js](../../../open-sse/services/catalogs/cursorModels.js#L159)
   sets `:authority` and `:scheme`, and line 205 deletes `connect-accept-encoding` and
   `connect-protocol-version`. The local fixture still uses a `vi.mock("http2", ...)`
   module mock at
   [cursor-models.test.js](../../../tests/unit/cursor-models.test.js#L17), so the local
   fixture does not literally assert the frozen header contract. Behaviour present,
   fixture form differs.

### Behaviour present in production, local fixture not in the frozen form

4. **`tests/unit/openai-to-claude.test.js`** — the frozen expectation is that
   `content_block_start` is emitted when the tool name arrives and `input_json_delta`
   only at the terminal chunk, followed by `message_delta`. The local production code
   does exactly this: the block start is emitted once the name is known
   ([open-sse/translator/response/openai-to-claude.js](../../../open-sse/translator/response/openai-to-claude.js#L508)),
   arguments are buffered at line 528, and the delta is flushed at finish through
   `flushToolBlocks` (line 542). The local fixture
   [openai-to-claude.test.js](../../../tests/unit/openai-to-claude.test.js#L133) still
   drives a single chunk carrying `finish_reason: "tool_calls"`, so it does not
   literally assert the two-chunk frozen expectation.
5. **`tests/unit/translator-request-normalization.test.js`** — the frozen expectation
   passes `FORMATS.OLLAMA` as the second argument to `parseSSELine`. The local
   production signature already accepts it:
   [open-sse/utils/streamHelpers.js](../../../open-sse/utils/streamHelpers.js) exports
   `parseSSELine(line, format = null)`. The local fixture still calls the one-argument
   form at
   [translator-request-normalization.test.js](../../../tests/unit/translator-request-normalization.test.js#L200);
   the call form differs, the parse behaviour does not.
6. **`tests/unit/key-access-migration.test.js`** — the frozen expectation derives the
   backup directory name from `SCHEMA_VERSION`. The local production code does derive
   it from the current schema version:
   [src/lib/db/schema.js](../../../src/lib/db/schema.js#L11) declares
   `SCHEMA_VERSION = 40` and
   [src/lib/db/migrate.js](../../../src/lib/db/migrate.js#L426) names the backup
   `schema-${oldSchemaVersion}-to-${latestVersion()}`. The source file itself has no
   local counterpart.
7. **`tests/unit/kiro-external-idp.test.js`** — the frozen expectation calls
   `executor.getOrderedBaseUrls(credentials)`. The local production method exists at
   [open-sse/executors/kiro.js](../../../open-sse/executors/kiro.js#L469) and is exercised
   for ordering by
   [tests/unit/kiro-idc-arn-regions.test.js](../../../tests/unit/kiro-idc-arn-regions.test.js#L73).
   The local
   [kiro-external-idp.test.js](../../../tests/unit/kiro-external-idp.test.js#L155) still
   calls `buildUrl` directly.
8. **`tests/unit/headroom-responses-format.test.js`** — the frozen expectation adds a
   projected-tool-role rejection, a tool-output identity check, a rewrite limited to
   the projected `function_call_output` text, and a skip for non-plain-text tool
   outputs. The local production projector carries the identity and role checks and the
   "no eligible plain-text tool output" path; the local fixture asserts the role
   rejection at
   [headroom-responses-format.test.js](../../../tests/unit/headroom-responses-format.test.js#L277)
   with the frozen diagnostic string. The identity-change, rewrite-only-projected-text
   and non-plain-text-skip cases are not separately asserted locally.

### Deliberate local divergences — the frozen expectation does not describe this fork

9. **`tests/unit/translator-helpers-edge.test.js`** — the frozen source folds a
   mid-conversation system message into the preceding user turn, keeping the leading
   system prompt top-level, with the stated reason that hoisting would move volatile
   content ahead of the conversation and invalidate the prefix cache. The local fork
   **hoists** it instead:
   [translator-helpers-edge.test.js](../../../tests/unit/translator-helpers-edge.test.js#L17)
   asserts "hoists mid-conversation system messages by default" with
   `expect(out.system).toEqual([{ type: "text", text: "be brief" }])` and the message
   removed from `out.messages`. This is a live behavioural divergence in the opposite
   direction from the frozen source. It cannot be closed by copying the frozen
   expectation: the fork's contract differs, and the local comment at
   [open-sse/translator/formats/claude.js](../../../open-sse/translator/formats/claude.js#L113)
   records the fork's own fold/hoist policy.
10. **`tests/unit/translator-request-normalization.test.js`** — the frozen source
    expects `claudeToOpenAIRequest` to preserve exact text blocks as an array and
    `filterToOpenAIFormat` to preserve arrays. The local fork **flattens** text-only
    content arrays into a string:
    [translator-request-normalization.test.js](../../../tests/unit/translator-request-normalization.test.js#L12)
    asserts "claudeToOpenAIRequest flattens text-only content arrays into string" with
    `"hi\nthere"`, and
    [open-sse/translator/request/claude-to-openai.js](../../../open-sse/translator/request/claude-to-openai.js#L227)
    joins the text parts. The frozen expectation and the local contract are
    incompatible.

### Source files with no local counterpart

11. `tests/unit/codebuddy-block-backoff.test.js` — no local file. The frozen
    expectation is that a 400 `request illegal` yields no fallback, no cooldown and a
    request-scoped outcome, so a malformed CodeBuddy request advances without cooling
    the account. The local production fallback layer does carry request-scoped
    outcomes in
    [open-sse/services/accountFallback.js](../../../open-sse/services/accountFallback.js#L218)
    (`requestScoped` at lines 218, 227, 270, 288 and 430, documented at line 160),
    but no local fixture names the CodeBuddy block backoff contract.
12. `tests/unit/kiro-terminal-integrity.test.js` — no local file. The frozen
    expectation pins the exact upstream retry count for a Kiro terminal integrity
    failure. No local fixture asserts that count.
13. `tests/unit/request-details-tab.test.js` — no local file. The frozen expectation
    moves the fixture off `better-sqlite3` onto the runtime database adapter. The local
    adapter family exists under `src/lib/db/adapters/`, and local backup fixtures exist
    under `tests/unit/backup-safety.test.js` and `tests/unit/db-*-backup-roundtrip.test.js`,
    but the source file itself has no local counterpart.

### Also noted

14. `tests/unit/cline-free-tier-models.test.js` — the frozen expectation is
    `getPricingForModel("cline", "meta/muse-spark-1.3-contributor")` returning
    `{ input: 0.1, output: 0.2 }`. The local cline catalogue serves the namespaced
    `cline-free/muse-spark-1.3-contributor`
    ([open-sse/providers/registry/cline.js](../../../open-sse/providers/registry/cline.js#L56)),
    and the local `cline` price block
    ([open-sse/providers/pricing.js](../../../open-sse/providers/pricing.js#L418))
    contains no `muse-spark-1.3-contributor` row, so the frozen ID resolves to no
    local price. The local fixture
    [cline-free-tier-models.test.js](../../../tests/unit/cline-free-tier-models.test.js#L11)
    asserts the namespaced free-tier catalogue instead. This is a catalogue and pricing
    divergence, not a missing assertion.

### Disposition

**REQUIRED (unresolved).** This is a test-expectation refresh over 13 files. Three
expectations are already present with literal coverage; five more are satisfied by
current production behaviour with the local fixture in a different form; two are
**deliberate local divergences** in which the frozen expectation contradicts the fork's
own contract; and four source files have no local counterpart. A row cannot be closed
while the frozen expectation and the local contract disagree about text-block shape,
system-message placement, or the CodeBuddy retry count.

Smallest remaining verifiable unit: an owner decision per divergent facet (adopt the
frozen expectation, or record the local deviation with its reason), followed by
mapping the four absent source files onto local equivalents — `codebuddy-block-backoff`
onto the local `requestScoped` fallback path, `kiro-terminal-integrity` onto the Kiro
retry path, `request-details-tab` onto the local backup-and-adapter fixtures, and
`key-access-migration` onto the local `schema-N-to-M` migration fixtures — and landing
one literal assertion per facet. Owner: durindoor-sync.

---

## `#4970` — high-availability peer subsystem

Frozen pins: base `87a74e1bda3677193c6f71a7e2100c90311f0689`, head
`996dc1fe6acb60ffc3288b3f9f6cde082b68ce93`; census `freeze_relation: same_frozen_head`.
Pinned diff receipt: 151,187 bytes, 37 paths, SHA256
`1831cf7eeee9bb2d67575bb4dfffee940be674444e696303d7f5ba0a728ff1d2`.

Prior credit: none specific to this ID; the row was recorded as unresolved with the
contract described as a peer HA journal plus ambiguous-forward non-replay.

### Frozen source shape

The pinned head introduces a complete HA subsystem: `open-sse/config/ha.js`,
`src/lib/ha/{configuration,forward,gateway,replica,routing,runtime,store}.js`,
`src/app/api/ha/{resolve,status}/route.js`, a dashboard page, `scripts/ha-gateway.mjs`
and `scripts/ha-setup.mjs`, `docs/HA.md`, and ten HA test files. It also bumps
`SCHEMA_VERSION` from 2 to 3 and adds the `haEvents`, `haVersions` and `haMeta` tables;
it attaches an HA runtime to the database adapter when `NINEROUTER_HA_CONFIG` is set
([src/lib/db/driver.js](../../../src/lib/db/driver.js) in the pinned diff); it adds a
`keyAccess` service under `src/sse/services/`; and it hardens the sql.js adapter's
`persist()` to write a temporary file, `fsync` it, `rename` it into place and `fsync`
the containing directory, exposing the result as `flushDurable()`.

### Local state

The HA subsystem is **absent from this fork**, path by path:

| Frozen path | Local |
|---|---|
| `open-sse/config/ha.js` | absent |
| `src/lib/ha/store.js` (and the other six `src/lib/ha/` modules) | absent |
| `src/app/api/ha/status/route.js` | absent |
| `scripts/ha-gateway.mjs`, `scripts/ha-setup.mjs` | absent |
| `tests/unit/ha-durability.test.js`, `tests/unit/ha-store.test.js` (and the other eight) | absent |
| `docs/HA.md` | absent |
| `src/sse/services/keyAccess.js` | absent |

Correspondingly, [src/lib/db/schema.js](../../../src/lib/db/schema.js#L11) declares
`SCHEMA_VERSION = 40` — far past the frozen 3 — and contains no `haEvents`,
`haVersions` or `haMeta` table. No `haEvents`/`haVersions`/`haMeta` identifier occurs
anywhere in `src/lib/` or `open-sse/`.

One scoped facet of the head **is** already present, and stronger than the frozen one:
the durable sql.js persist. Local
[src/lib/db/adapters/sqljsAdapter.js](../../../src/lib/db/adapters/sqljsAdapter.js#L34)
writes an owner-only sibling temporary file, `fsync`s the file, renames it atomically
into place and unlinks the temporary on failure, and the public `flush()` at line 138
throws so a caller can retry the persist *without replaying a committed transaction*.
The one delta against the frozen facet is that the local implementation does not
`fsync` the containing directory after the rename.

This durability facet is meaningful in the frozen head only together with the HA
journal and the ambiguous-forward non-replay rule that guards an accepted request
against replay after a disconnect. That combination is absent, so the facet alone does
not carry the row.

### Disposition

**REQUIRED (unresolved).** Not closed as *not applicable*: no stored report, census row
or product decision in this repository establishes the peer-HA subsystem as out of
scope for DurinDoor, so its absence is recorded as an open product-capability gap with
a named owner. The account-access waiver recorded on 2026-11-28 in
[frozen-sync-qualification-a.md](frozen-sync-qualification-a.md) closes acceptance
blocked solely on account access; it does not close a missing subsystem, and it is not
used here.

Smallest remaining verifiable unit: an explicit product-scope decision from Heitor on
whether DurinDoor ships a peer-HA mode. If it does, the first verifiable slice is the
`haEvents`/`haVersions`/`haMeta` schema plus the journal append path and the
ambiguous-forward non-replay rule, each with a local fixture. If it does not, the row
closes with a recorded scope reason, not by absence alone. Owner: durindoor-sync, with
the scope decision from Heitor.

---

## `#4929` — custom JSON API endpoints provider

Frozen pins: base `3a978a631ad65529c06e48ce495092d5bba29f46`, head
`c263809fda1f4e5153ee5e1aee815226509f25a6`; census `freeze_relation: same_frozen_head`.
Pinned diff receipt: 112,413 bytes, 35 paths, SHA256
`c0b96c823a12dc03bde3dee63c326bd51d83dfccfb937b34703a094a38e3ec50`.

Prior credit: none specific to this ID; the row was recorded as unresolved with the
contract described as custom JSON provider configuration and executor.

### Frozen source shape

The pinned head adds a distinct node type and the machinery around it:
`open-sse/config/customJson.js` defines `CUSTOM_JSON_API_TYPE = "custom-json"`, a
no-fallback marker, a retry configuration for 429/500/502/503/504, and defaults —
method `POST`, auth type `bearer`, auth header `X-API-Key`, request template
`{ model: "{{model}}", messages: "{{messages}}" }`, response path
`choices[0].message.content` — together with the method list `POST/PUT/PATCH`, auth
types `bearer/api-key/none`, the template variables `prompt/messages/model/stream/request`,
a 65536-byte template ceiling, a depth ceiling of 32, blocked prototype keys
(`__proto__`, `prototype`, `constructor`) and blocked headers (`host`, `content-length`,
`content-type`, `connection`, `transfer-encoding`, `authorization`, `cookie`).
`open-sse/utils/customJson.js` builds the request and headers,
`open-sse/executors/custom-json.js` buffers one JSON response and presents it in the
OpenAI shape the existing downstream translators consume — with the explicit rule that
a business request may have side effects and must never be replayed automatically, and
with the real credential redacted from the logged headers under the operator's chosen
header name. `open-sse/services/customJson.js` adds a probe endpoint.
`src/shared/utils/customJsonForm.js` and a dashboard component carry the form. Five
`tests/unit/custom-json-*.test.js` files cover it.

### Local state

The feature is **absent in full**:

- `open-sse/config/customJson.js`, `open-sse/utils/customJson.js`,
  `open-sse/executors/custom-json.js`, `open-sse/services/customJson.js` and
  `src/shared/utils/customJsonForm.js` do not exist.
- No `custom-json` node type is accepted.
  [src/app/api/provider-nodes/route.js](../../../src/app/api/provider-nodes/route.js#L16)
  admits exactly four node types: `openai-compatible`, `custom-embedding`,
  `anthropic-compatible` and `systemone-compatible`; the same four are the only
  values accepted by
  [src/lib/providerNodes/validateNode.js](../../../src/lib/providerNodes/validateNode.js#L73).
- A repository-wide search for `customJson`, `custom_json`, `jsonApi`, `json-api`,
  `bodyMapping`, `body_mapping`, `responseMapping`, `responsePath`, `response_path`,
  `requestTemplate` and `request_template` across `src/` and `open-sse/` returns
  nothing. There is no response-path mapping, no request template, no `api-key` auth
  type for compatible nodes and no template size or depth guard.
- The five `tests/unit/custom-json-*.test.js` source files have no local counterpart.

### Disposition

**REQUIRED (unresolved).** Not closed as *not applicable*: no established product-scope
reason exists for excluding a user-configurable custom JSON API node type, and the
durable local pattern for provider nodes (`provider-nodes` route plus `validateNode`)
shows the integration point is expected to exist.

Smallest remaining verifiable unit: the `custom-json` configuration contract only —
`CUSTOM_JSON_API_TYPE`, the defaults, the method and auth-type lists, the template
variables and the size/depth/prototype/header guards — validated by a local unit test
over `normalizeCustomJsonConfig`, with the executor and probe deferred to the next
slice. Owner: durindoor-sync.

---

## `#4762` — composite upstream head, 200 paths

Frozen pins: base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`, head
`36c04cbf368cc465a4da58dd409cfaa18a12eaaf`; census `freeze_relation: same_frozen_head`.
Pinned diff receipt: 815,207 bytes, 200 paths, SHA256
`b2ddf43522e334b9b397467b18721d526dc47dafbd04b3f9aa55e81cbf44231a`.

Prior credit preserved: [frozen-sync-qualification-a.md](frozen-sync-qualification-a.md)
recorded that the frozen source DeepRelay registry reconstructs **byte for byte** to the
current local
[open-sse/providers/registry/deeprelay.js](../../../open-sse/providers/registry/deeprelay.js)
(SHA256 `3edcc5fe21159a9a652226f32683f6b79a271c1d61675c113f57ca50930f6271`), while the
usage handler differs (frozen `a2f86cedbcf80edd40fed506a01e6c02192a7db9393b574545e7f1a9623f6209`
against local `f90bfd174e6e9583e1df515185f67796300d66488a6537527115ea8d23ff49f9`), and
that the source `tests/unit/deeprelay-provider.test.js` is not present at its original
local path, which is missing proof and not N/A.

### Current-tree re-verification of that credit

- [open-sse/providers/registry/deeprelay.js](../../../open-sse/providers/registry/deeprelay.js)
  still hashes to `3edcc5fe21159a9a652226f32683f6b79a271c1d61675c113f57ca50930f6271`
  — the frozen source value, unchanged.
- [open-sse/services/usage/deeprelay.js](../../../open-sse/services/usage/deeprelay.js)
  still hashes to `f90bfd174e6e9583e1df515185f67796300d66488a6537527115ea8d23ff49f9`,
  still differing from the frozen handler. The differences are the recorded ones: a
  shared numeric type check in `centsToUsd` (line 31), `redirect: "error"` on both
  fetches (lines 80 and 104), and the removal of upstream error-body text from the
  surfaced message (line 128).
- Wiring is intact: [open-sse/providers/registry/index.js](../../../open-sse/providers/registry/index.js#L103)
  imports the DeepRelay registry and
  [open-sse/services/usage.js](../../../open-sse/services/usage.js#L74) dispatches
  DeepRelay to its usage handler.
- Transport assertion intact:
  [tests/unit/port9r-gateway-quotas-db83e88.test.js](../../../tests/unit/port9r-gateway-quotas-db83e88.test.js#L25)
  expects `https://api.deeprelay.ai/v1/messages` for the native Claude transport.
- **Still missing:** `tests/unit/deeprelay-provider.test.js` does not exist. The
  prior report named the next bounded check as fixture coverage for the
  cents-to-dollar balance, optional usage failure and redirect/error redaction. The
  local handler implements all three paths — `centsToUsd` (line 31), the 401/403
  branches (lines 109 and 113), and `redirect: "error"` (lines 80 and 104) — but no
  local fixture asserts them. A DeepRelay-named fixture does not exist anywhere under
  `tests/`; the only DeepRelay assertion in the suite is the transport one above.

### Claude Code context marker slice

The other named slice of this head **is** present with literal coverage:
[tests/unit/claude-context-markers-4762.test.js](../../../tests/unit/claude-context-markers-4762.test.js)
carries 14 cases across two describes — decoding of trailing `[200k]` and other context
suffixes to the routable model, case-insensitive matching, untouched embedded or
malformed suffixes, preservation of a discovered model whose literal name contains
brackets, unchanged `[1m]` results, and the advertisement side, which keeps advertising
`[1m]` only for a proven 1M window. This is a real fixture naming the row.

### Remaining scope

The pinned diff spans 200 paths: 78 under `open-sse/`, 70 under `tests/`, 42 under
`src/`, 4 under `public/`, 3 under `cli/`, 1 under `scripts/`, plus `package.json` and
`CHANGELOG.md`. Within `open-sse/` the largest groups are `providers/registry` (14),
`translator/concerns` (6), `services/usage` (5), `handlers/chatCore` (4),
`translator/response` (3) and `translator/request` (3). These counts are a path
inventory, not a classification of the head.

### Disposition

**REQUIRED (unresolved).** One slice (Claude Code context markers) is already present
with literal fixture coverage; one slice (the DeepRelay registry) is already present
byte-for-byte; one slice (the DeepRelay usage handler) differs from the frozen source
and its fixture is missing; the remaining path inventory is unmapped.

Incomplete hunk ledger, preserved as-is: 200 pinned paths; 2 slices reconciled (DeepRelay
registry byte-identical; Claude Code context markers present with a fixture); 1 slice
reconciled as differing (DeepRelay usage handler); 1 required fixture missing
(`tests/unit/deeprelay-provider.test.js`); the remainder unmapped.

Smallest remaining verifiable unit: land the missing `tests/unit/deeprelay-provider.test.js`
assertions for cents-to-dollar balance, optional usage failure and redirect/error
redaction, and reconcile the frozen usage handler's differences against the local
handler to record whether they are accepted local deviations. Then continue the ledger
with the `open-sse/providers/registry` partition (14 paths), which is the largest
unmapped group and the same area the DeepRelay slice already established as
comparable. Owner: durindoor-sync.

---

## `#4934` — Antigravity Argon routing, quota, pricing and PDF input

Frozen pins: base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, head
`64492c7e21eff6a4130a30c46cfde0daf243bb20`; census `freeze_relation: same_frozen_head`.
Pinned source facets were taken from the stored frozen packet
[2026-11-28-frozen-auth-packet-c.json](2026-11-28-frozen-auth-packet-c.json), whose
entries record the base/head pair and the cached diff SHA256 for this exact head; the
pinned diff was not re-fetched for this row, so no independent byte receipt is claimed
here.

Prior credit preserved: [2026-11-28-frozen-auth-packet-c.md](2026-11-28-frozen-auth-packet-c.md)
credited the PDF capability/translation/executor slice, and
[argon-medium-default-2034.md](../argon-medium-default-2034.md) plus
[argon-frozen-contract-2034.md](../argon-frozen-contract-2034.md) credit the bare-Argon
default change, the Gemini CLI row and the quota-bucket isolation, with
`fc0d7cdcdc` (`fix(auth): land provider sign-in parity on current main (#2791)`) as the
landing commit. That report also records pricing as UNRESOLVED and explicitly not
certified correct.

### Facet-by-facet reconciliation against the current tree

**Bare Argon default — ported.** The frozen head maps the unadorned `gemini-4-argon`
row to the medium tier. Local
[open-sse/providers/registry/antigravity.js](../../../open-sse/providers/registry/antigravity.js#L75)
maps it to `gemini-4-argon-medium(medium)`, with the explicit tiers at lines 72-74.
Literal coverage:
[tests/unit/antigravity-argon-medium-default-2034.test.js](../../../tests/unit/antigravity-argon-medium-default-2034.test.js)
asserts the bare alias dispatch, the thinking intent `medium`, preservation of explicit
tiers, and that other bare defaults are untouched; and
[tests/unit/argon-frozen-contract-2034.test.js](../../../tests/unit/argon-frozen-contract-2034.test.js)
repeats the bare-default assertion and the explicit-tier table. The same bare Argon
entry appears in
[tests/unit/antigravity-current-source-parity.test.js](../../../tests/unit/antigravity-current-source-parity.test.js#L58)
as an explicit local/OmniRoute alias agreement.

**PDF input — ported.** The frozen head sets `pdf: true` on the Gemini 4 capability row
and adds the PDF translation and executor path. Local
[open-sse/providers/capabilities.js](../../../open-sse/providers/capabilities.js#L942)
through line 945 sets `pdf: true` on the bare, `-low`, `-medium` and `-high` Argon
patterns, while the generic `*gemini-4*` row stays conservative. Literal coverage:
[tests/unit/argon-frozen-contract-2034.test.js](../../../tests/unit/argon-frozen-contract-2034.test.js)
asserts the PDF capability per tier, the PDF translation and the PDF executor forward,
and the conservative behaviour for the non-plain-text tiers.

**Gemini CLI row — ported.** The frozen head adds the Argon row to the Gemini CLI
catalogue. Local
[open-sse/providers/registry/gemini-cli.js](../../../open-sse/providers/registry/gemini-cli.js#L34)
carries `gemini-4-argon`. Literal coverage:
[tests/unit/argon-frozen-contract-2034.test.js](../../../tests/unit/argon-frozen-contract-2034.test.js#L75)
discovers the exact row through the real registry consumer
(`getProviderModels("gemini-cli")`) and asserts the dispatch id.

**Quota isolation — already present.** The frozen head keeps the Argon weekly and
session pools from being swallowed by the Gemini pools. Local
[open-sse/services/usage/google.js](../../../open-sse/services/usage/google.js#L225)
declares `gemini_argon_weekly` and `gemini_argon_session`, line 256 routes an Argon
group to the `gemini_argon` key, and lines 506-510 keep the Argon pool separate from
the Gemini pool. The dashboard-side counterpart is
`src/app/(dashboard)/dashboard/usage/components/ProviderLimits/quotaParsers.js`, which
carries the `gemini_argon_session`/`gemini_argon_weekly` isolation. Literal coverage:
[tests/unit/antigravity-weekly-quota.test.js](../../../tests/unit/antigravity-weekly-quota.test.js#L75),
which asserts the Argon weekly and 5-hour buckets and their display names at lines 80
and 81.

**Pricing — OPEN.** The frozen head supplies explicit Argon prices including a cache
creation price of 2.00. The local
[open-sse/providers/pricing.js](../../../open-sse/providers/pricing.js) contains **no
`argon` entry at all** — a repository search of that file for `argon` returns nothing.
Argon models therefore fall through to the generic `*gemini-4-*` row, whose cache
creation price is 0.1875, against the frozen 2.00. The prior report is explicit that
this facet was left unresolved and that no price row was invented.

**Upstream-only paths — architectural difference, not a gap.** The frozen head's
`src/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js`,
`src/sse/services/antigravityQuota.js` and `open-sse/services/usage/antigravity-weekly.js`
have no local counterparts because this fork routes Antigravity weekly usage through
`open-sse/services/usage/google.js` and the dashboard through `quotaParsers.js`. The
behaviour the frozen head introduces is present in the fork's own layout, as recorded
above.

### Disposition

**REQUIRED (unresolved) on the pricing facet.** The Argon routing, PDF, Gemini CLI and
quota-isolation slices are ported or already present with landed commit `fc0d7cdcdc`
and literal fixtures. The complete relevant contract is not supported while the Argon
price rows, including the 2.00 cache creation price, are absent. This is a scoped
slice report, not whole-head parity, and it is not a whole-head claim.

Smallest remaining verifiable unit: add the four frozen Argon price rows to the local
price table and assert them in a local fixture, including the cache creation price of
2.00 that the generic Gemini 4 row does not provide. Owner: durindoor-sync.

---

## `#4887` — Gemini, Vertex, Gemini CLI and Antigravity Argon catalogues

Frozen pins: base `87a74e1bda3677193c6f71a7e2100c90311f0689`, head
`4aadeea762bb709da35e605e372648f77297a89f`; census `freeze_relation: same_frozen_head`.
Pinned source facets from the stored frozen packet
[2026-11-28-frozen-auth-packet-c.json](2026-11-28-frozen-auth-packet-c.json); no
independent byte receipt is claimed for this row.

Prior credit preserved:
[9router-freeze-source-proof-recovery-03.md](9router-freeze-source-proof-recovery-03.md)
recorded the row as unresolved with the frozen contract described as Argon catalogues
and pricing across Gemini, Vertex, Gemini CLI and Antigravity.

### Facet-by-facet reconciliation

**Catalogue entries — already present.** The frozen head adds the Argon row to all
four catalogues. Local carries it in all four:

- [open-sse/providers/registry/gemini.js](../../../open-sse/providers/registry/gemini.js#L40) — `{ id: "gemini-4-argon", name: "Gemini 4 Argon" }`
- [open-sse/providers/registry/vertex.js](../../../open-sse/providers/registry/vertex.js#L51) — same id with `defaultLocation: "global"`
- [open-sse/providers/registry/gemini-cli.js](../../../open-sse/providers/registry/gemini-cli.js#L34) — same id
- [open-sse/providers/registry/antigravity.js](../../../open-sse/providers/registry/antigravity.js#L75) — same id with the medium upstream mapping

**Capabilities — already present.** The frozen head adds a `*gemini-4-argon*` capability
row with PDF support, a 1M context window, a 65536 output ceiling and low/medium/high
thinking efforts with no minimal tier. Local
[open-sse/providers/capabilities.js](../../../open-sse/providers/capabilities.js#L942)
through line 945 provides exactly that shape for the bare and the three explicit tiers:
`pdf: true`, `contextWindow: 1048576`, `maxOutput: 65536`,
`thinkingEfforts: ["low", "medium", "high"]`, `thinkingCanDisable: false`.

**Thinking clamp — already present.** The frozen head clamps Argon thinking to low,
medium and high. Local
[open-sse/translator/concerns/thinkingUnified.js](../../../open-sse/translator/concerns/thinkingUnified.js#L672)
applies the `gemini-level` clamp and the Argon capability row supplies the allowed
levels. Literal coverage:
[tests/unit/antigravity-gemini4-catalog.test.js](../../../tests/unit/antigravity-gemini4-catalog.test.js#L49)
clamps Argon thinking to LOW instead of minimal, and
[tests/unit/argon-frozen-contract-2034.test.js](../../../tests/unit/argon-frozen-contract-2034.test.js)
asserts the tier set.

**Gemini CLI discovery — already present.**
[tests/unit/argon-frozen-contract-2034.test.js](../../../tests/unit/argon-frozen-contract-2034.test.js#L75)
discovers the Gemini CLI Argon row through the real registry consumer and asserts the
dispatch id, which is the caller contract rather than an isolated row check.

**Antigravity identity and default differences — already present.** The bare alias
resolves to medium locally, matching the frozen head's default rather than the
high default recorded by the earlier recovery pass; see the `#4934` section above and
the parity assertion at
[tests/unit/antigravity-current-source-parity.test.js](../../../tests/unit/antigravity-current-source-parity.test.js#L58).

**Pricing — OPEN.** Same open facet as `#4934`: the local price table contains no
Argon rows, so the frozen Argon prices are absent and the generic Gemini 4 row applies
instead.

### Disposition

**REQUIRED (unresolved) on the pricing facet.** The catalogue, capability, thinking
clamp, Gemini CLI discovery and identity facets are already present with direct
evidence; the pricing facet is not supported locally. Scoped slice, not whole-head
parity.

Smallest remaining verifiable unit: identical to `#4934` — add the four frozen Argon
price rows with their asserted values, including the cache creation price of 2.00, and
assert them in a local fixture. The two rows share one pricing unit and should be
closed together. Owner: durindoor-sync.

---

## Consolidated remaining gaps

| ID | Open facet | Smallest remaining verifiable unit | Owner |
|---|---|---|---|
| `#5276` | `guardStream` executor-side first-chunk rejection and idle bound; frozen fixture absent | Port the executor-layer guard with the frozen 45000/60000 defaults or record the local 200000/360000 values as an explicit deviation; land the five frozen assertions | durindoor-sync |
| `#5276` | `buildStreamErrorBytes` has no 5xx gate locally | Decide whether the unconditional `overloaded_error` is an accepted local widening; if not, gate it on `statusCode >= 500` and assert both branches | durindoor-sync |
| `#5266` | 1,187-path composite, 0 audited | Partition the pinned diff by path prefix; audit `open-sse/executors/` and `open-sse/handlers/chatCore/` first, recording a per-path ledger | durindoor-sync |
| `#5239` | Two frozen expectations contradict the fork's own contract (text-block flattening, system-message hoisting) | Owner decision per facet: adopt the frozen expectation or record the local deviation with its reason | durindoor-sync |
| `#5239` | Four source files have no local counterpart | Map `codebuddy-block-backoff`, `kiro-terminal-integrity`, `request-details-tab` and `key-access-migration` onto local equivalents and land one literal assertion each | durindoor-sync |
| `#4970` | Peer HA subsystem entirely absent | Product-scope decision from Heitor; if in scope, the `haEvents`/`haVersions`/`haMeta` schema plus the journal append path and the ambiguous-forward non-replay rule | durindoor-sync, scope decision from Heitor |
| `#4929` | Custom JSON API node type entirely absent | Land the `custom-json` configuration contract with the defaults, method and auth lists, template variables and the size/depth/prototype/header guards, plus a local unit test | durindoor-sync |
| `#4762` | `tests/unit/deeprelay-provider.test.js` missing | Land the cents-to-dollar balance, optional usage failure and redirect/error redaction assertions; reconcile the frozen usage handler differences | durindoor-sync |
| `#4762` | 200-path ledger, remainder unmapped | Continue with the `open-sse/providers/registry` partition (14 paths) | durindoor-sync |
| `#4934` | Argon price rows absent, cache creation 0.1875 against the frozen 2.00 | Add the four frozen Argon price rows and assert them locally | durindoor-sync |
| `#4887` | Argon price rows absent | Same pricing unit as `#4934`; close the two rows together | durindoor-sync |

## Commands and receipts

Read-only commands used: `git log`, `git status`, `git show --stat`, `git rev-parse`,
`ls`, bounded `grep`/`rg` over named paths and symbols, `sha256sum`, `stat`, and
`curl` against pinned GitHub compare URLs to retrieve the frozen base-to-head diffs.
No broad repository or filesystem scan was performed. The `codegraph` index is not
initialized in this checkout (`codegraph status --json` reports
`{"initialized":false,"version":"1.6.2"}`), so symbol lookup used bounded text search
over named paths, as the workspace rules permit when index coverage is missing.

Pinned diff receipts gathered in this worker:

| ID | Base | Head | Bytes | Paths | SHA256 |
|---|---|---|---|---|---|
| `#5239` | `f39d8f07481ae8518e93175f0ecaaafa61573c6c` | `74f75a7712621411c5f8692aa17d432a5babe431` | 34,365 | 13 | `d929fdbce3d29036335b44f74dfe7d32a42508839fe6c78fc2936cf16f8be2c6` |
| `#5276` | `3a978a631ad65529c06e48ce495092d5bba29f46` | `5a2e73edfe9a5f5625309cb2569c87389c3deb94` | 8,505 | 5 | `2dc71ef14ac972e6d8837ec0db1cf2ecf35849d26a6da3a959e82237d0e67a68` |
| `#5266` | `3a978a631ad65529c06e48ce495092d5bba29f46` | `21e36858cb6f165f64e2888a475cc1b05cdcfb3f` | 7,268,227 | 1,187 | `de58ea73c4eccc2e6114b91bab088c9506d2b1eb83cb4501900d3f7f3f16e4d2` |
| `#4970` | `87a74e1bda3677193c6f71a7e2100c90311f0689` | `996dc1fe6acb60ffc3288b3f9f6cde082b68ce93` | 151,187 | 37 | `1831cf7eeee9bb2d67575bb4dfffee940be674444e696303d7f5ba0a728ff1d2` |
| `#4929` | `3a978a631ad65529c06e48ce495092d5bba29f46` | `c263809fda1f4e5153ee5e1aee815226509f25a6` | 112,413 | 35 | `c0b96c823a12dc03bde3dee63c326bd51d83dfccfb937b34703a094a38e3ec50` |
| `#4762` | `1855aa44473e88feac9d3f131b9c0c5fc9706b68` | `36c04cbf368cc465a4da58dd409cfaa18a12eaaf` | 815,207 | 200 | `b2ddf43522e334b9b397467b18721d526dc47dafbd04b3f9aa55e81cbf44231a` |

The `#5239` receipt is byte-identical to the one already stored in
[nov28-9router-existing-evidence-04.md](nov28-9router-existing-evidence-04.md), which
is the strongest available proof that the source compared here is the frozen source and
not a newer head. No receipt exists for `#4934` and `#4887` in this worker; their
source facets come from the stored frozen packet, whose entries carry the base/head
pair and the cached diff SHA256 for those exact heads.

## Limits

No test suite was executed in this worker. The only full-gate receipt is
`907abff52f635f50582d2240a25716a219bea8c7`, and it is historical evidence reused with
its original limits; it is not a receipt for this qualification and it does not
establish source equivalence for any row above. The receipt for the documentation
check is reported with the delivered commit.

No product, test, source, census, gate or configuration file was modified. No GitHub
write, issue, pull request, live or provider call, browser session, host signal,
service change, push or merge occurred. No upstream intake was started; the only
network reads were the pinned base-to-head diffs listed above, retrieved at the exact
frozen pairs. The Review merge lock, the Sign-in/provider claims, UI ownership and the
2026-11-27 freeze are untouched. No deployment occurred.

The account-access waiver recorded on 2026-11-28 is not used to close any row here.
It closes acceptance blocked solely on account access and nothing else; the missing
HA subsystem, the missing custom-JSON subsystem and the missing fixture proofs are
offline gaps and remain open.
