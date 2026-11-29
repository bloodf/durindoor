# #2718 — Real-handler reproduction of the staged provider-default concurrent-save loss

Issue: <https://github.com/bloodf/durindoor/issues/2718> — "Staged model visibility defaults can lose concurrent provider updates"
Owner scope: test/report only. No production code changed.
Exact head the evidence was executed against: `b83b24e09b1ad5f66bcc7d3e4d28a79ad4a492b5` plus the two
files this unit adds (`tests/unit/visibility-default-settings-handler-2718.test.js` and this report).
Nothing else in the tree differs from that base; `git status` for this unit shows exactly two added
files and no modification to any tracked file.
Branch: `orq/tp5znk/reproduce-2718-visibility-default-settings-handler-a1`
Source visibility control: `dfa4a54e67095d44e8ca3721f8911ca0efe880c2`
Actual-component test (staged, modeled API): `b7cbe7168cfe68d394e422d904b8b9d3a2083716`

## What this unit does

The staged component test `b7cbe716` proved the loss with a **fake settings API**: it held two
settings reads at the same list and released two whole-array `PATCH` writes. That establishes
staged component behavior against a modeled API, not real-handler/storage behavior.

This unit reproduces the same loss **through the real `src/app/api/settings/route.js` handler over
real disposable storage**, and additionally drives the **shipped `ModelVisibilityControls` component
against that same real handler**. Only external, framework and auth boundaries are mocked.

New artifact: `tests/unit/visibility-default-settings-handler-2718.test.js`

## Surface under test (real, not mocked)

| Surface | Path | Role |
| --- | --- | --- |
| Settings handler | `src/app/api/settings/route.js` | `GET` / `PATCH`, the boundary named in the issue |
| Storage | `src/lib/db/repos/settingsRepo.js` | real atomic read-merge-write, real `updateSettings` |
| Canonicalization | `src/shared/utils/providerCombosOnly.js` | `canonicalVisibilityProvider`, `normalizeCombosOnlyProviders` |
| Nodes route | `src/app/api/provider-nodes/route.js` | real `GET` |
| Model visibility route | `src/app/api/provider-models/route.js` | real `GET` |
| Component | `src/app/(dashboard)/dashboard/providers/[id]/ModelVisibilityControls.jsx` | the shipped control, imported by the production specifier |

Storage is a disposable private `DATA_DIR` (`fs.mkdtempSync` under `os.tmpdir()`), real SQLite through
the real adapter (`better-sqlite3`). No storage layer is mocked. **Production data is never read or
written.** The temporary directory is removed in `afterAll`.

## Boundaries that are mocked (and only these)

- `next/server` — the response envelope (framework boundary), the same shape the existing isolated
  route fixtures use.
- `open-sse/services/combo.js`, `open-sse/services/modelFallback.js`,
  `open-sse/config/providerErrorRules.js`, `@/lib/network/outboundProxy` — process-local side effects
  of a settings write. No settings value depends on them.
- `globalThis.fetch` — the HTTP boundary of the component block. The request is dispatched to the
  **real route handlers**, not to a modelled response.
- The dashboard session cookie is a locally minted JWT (test-only secret in the disposable `DATA_DIR`),
  so the real management-route auth path is exercised rather than stubbed. No provider or publisher
  credential is involved.

## Deterministic coordination (no sleeps)

Two primitives, both explicit:

- `createRendezvous(n)` — a rendezvous point. `wait()` blocks until `n` parties have arrived, then
  releases all of them. This is what holds the two clients at the *same* pre-write settings list.
- `createCounter()` — a counter the test awaits a target on. It is incremented by the real request
  path (a produced response), never by a timer.

There is no `setTimeout`-based synchronization anywhere in the coordination. The only `setTimeout`
in the file is the `flush()` that yields the macrotask queue so React can commit — the same helper
the existing `visibility-dashboard-production-controls.test.js` uses, and it is never used to decide
*when* something happened; only the counters do that.

## Observed behavior (executed, not inferred)

### Block A — real handler, real storage

Two clients read the same list (`["codex"]`) before either write lands, then each PATCHes a whole
array built from that stale read.

- Both handler responses: **HTTP 200**. Each response body echoes the array that client stored
  (`["codex","openai"]` and `["codex","anthropic"]`).
- Final stored `combosOnlyProviders`: **`["codex","openai"]` or `["codex","anthropic"]`** — length 2,
  with exactly one of the two concurrently-added providers. The other is gone.
- The pre-existing value `codex` is preserved: both clients read it and both wrote it back.

### Block B — the shipped component saving through the real handler

Two real `ModelVisibilityControls` (`provider: "openai"` and `provider: "anthropic"`) are mounted. The
component's own `saveDefault` read-modify-write runs unmodified against the real handler.

- Both controls render **"Provider default saved."**
- Final stored `combosOnlyProviders`: **length 1** — one of `openai` / `anthropic`. The other is lost.

### Controls (these pass today)

- Sequential saves through the real handler keep both providers: `["codex","openai","anthropic"]`.
- Sequential saves through the shipped component keep both providers: `["openai","anthropic"]`.
- Unrelated settings survive a provider-default write (`customPromptEnabled`, `customPrompt`).
- A malformed `combosOnlyProviders` patch is rejected with **400** and leaves stored state untouched.

## Server contract vs. staged client race

This distinction matters and is asserted explicitly, because the existing API is **correct by itself**:

- `mergeSettingsPatch` (`src/lib/db/repos/settingsRepo.js`) merges only keys whose schema rule is
  `merge: "keys"`. `combosOnlyProviders` is not one of them, so a PATCH body for that key **replaces
  the whole array**. That is asserted by a passing test: a single client that sends `["anthropic"]`
  really does end up with exactly `["anthropic"]`.
- The storage write itself is atomic: `updateSettings` re-reads the row inside the transaction. The
  loss is therefore **not** a torn write and **not** a violated server contract. Two serialized
  whole-array replacements are exactly what the API promises.
- What is reproduced is the **staged UI read-modify-write race**: two clients read the same list,
  both compute a full replacement from that stale read, both PATCH, and the second replacement
  discards the first. The server has no atomic-merge guarantee for this key and none is claimed here.

## Expected-failure markers

Two `it.fails` cases state the unmet acceptance of #2718 ("preserve both provider changes across
concurrent saves"), following the existing repo precedent in
`tests/unit/claude-output-placeholder-2702.test.js`:

- handler level: `preserves both provider defaults when two providers are saved concurrently`
- component level: `keeps both provider defaults when two controls save concurrently`

Each is preceded by a **passing** characterization of the same flow, so a mechanical break in the
reproduction surfaces as a loud failure in the characterization test rather than being masked by the
`it.fails` marker. When a fix lands, these markers go stale and must be updated in the same change.

## Evidence

Command (the unit's contract evidence command, via the isolated credential-stripped runner):

```
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- \
  'cd tests && test -f unit/visibility-default-settings-handler-2718.test.js && test -f unit/settings-patch-auth.test.js && \
   node node_modules/vitest/vitest.mjs run unit/visibility-default-settings-handler-2718.test.js unit/settings-patch-auth.test.js --maxWorkers=2'
```

Exit code `0`. Literal outcome:

```
 ✓ unit/settings-patch-auth.test.js (6 tests) 104ms
 ✓ unit/visibility-default-settings-handler-2718.test.js (10 tests) 2435ms

 Test Files  2 passed (2)
      Tests  14 passed | 2 expected fail (16)
```

Neighbor check — the new file run together with the staged component test, the parity storage test and
the settings-patch-auth test (no interference, no shared state):

```
 ✓ unit/parity-visibility-core-storage.test.js (18 tests) 3273ms
 ✓ unit/visibility-default-settings-handler-2718.test.js (10 tests) 2400ms
 ✓ unit/settings-patch-auth.test.js (6 tests) 48ms
 ✓ unit/visibility-dashboard-production-controls.test.js (27 tests) 13545ms

 Test Files  4 passed (4)
      Tests  59 passed | 2 expected fail (61)
   Duration  21.74s
```

Stability — three consecutive isolated runs of the new file, identical result each time:
`8 passed | 2 expected fail (10)`.

Environment: Node v24.22.2, pnpm 12.18.0, `better-sqlite3` (SQLite), Linux. Dependencies were
installed locally in this worktree against a private pnpm store under `/var/tmp` with a private
`HOME`/`DATA_DIR`/`TMPDIR`/cache/store; no shared dependency tree was repaired, deleted or relinked.

## Evidence limits (stated, not hidden)

- **Single process.** This is a one-process reproduction on one host. It does not prove multi-process,
  multi-node or horizontally-scaled behavior.
- **Not a live dashboard, not deployed.** No browser was driven and no deployed instance was touched.
  The component block runs the shipped component against the shipped handler through a mocked HTTP
  boundary; that is not the same as a user clicking in a browser.
- **Component block uses `happy-dom`.** DOM assertions prove structure and state, never visual
  acceptance.
- **The identity of the surviving provider in the fully concurrent handler case is not asserted as a
  fixed literal.** It depends on which write commits last, which is not a contract. The invariant that
  *is* asserted literally is that exactly one of the two concurrent additions survives while the
  pre-existing value is preserved. A second, order-pinned case
  (`pins the literal final state when the second write is released after the first`) does assert a
  fixed literal final array.
- **The `it.fails` markers are not a fix.** They document the gap; they do not close it.
- **No CI run was observed for this head.** Only the local runs above.

## Scope compliance

- No production code touched. `src/**`, `open-sse/**`, `AGENTS.md`, `.github/**`,
  `tests/__baseline__/**`, `tests/vitest.config.js` and `tests/unit/settings-patch-auth.test.js` are
  unchanged. `git status` for this unit shows exactly two added files.
- No settings signature, transaction callback, test baseline, Vitest config or existing test changed.
- The `updateSettings` contract is untouched, so the future `#2697` integration (optional plain-data
  `webhookAudit` inside the existing synchronous transaction) is preserved: this test exercises
  `updateSettings` only through the public `PATCH` boundary and asserts no storage-level signature.
  Adding `webhookAudit` inside that same synchronous transaction does not change the observed
  read-modify-write race.
- `mergeSettingsPatch` and `src/lib/settings/settingsPatchAuth.js` are **not** modified; auth keeps
  ownership of `mergeSettingsPatch` compression mirroring.
- No product fix and no generic transaction rewrite is proposed in this unit. Any repair is
  report-only here and needs further scoped coordination with the settings/transaction path and the
  webhook work.

## Proposed repair (report-only, not implemented)

Not part of this unit. Two directions, both needing separate scoped coordination:

1. **Client side** — have the control send a *delta* (this provider's new membership) instead of a
   whole-array replacement, so two concurrent clients do not overwrite each other. This needs a
   server-side expression of "add/remove one provider", which does not exist today.
2. **Server side** — accept a merge form for `combosOnlyProviders` (the `merge: "keys"` mechanism
   already used for `compressionEngines` is the closest existing precedent) so a PATCH carrying one
   provider's membership cannot discard a sibling. This changes the settings API shape and must be
   coordinated with auth's `mergeSettingsPatch` mirroring.

Direction 2 changes the API contract; direction 1 does not change the contract but cannot be done
without some server-side support for a delta.

## Promotion status

**Not READY.** This unit is test/report only. Full exact-head CI and an independent cross-family
review remain required before any promotion, and the staged controls
(`dfa4a54e67095d44e8ca3721f8911ca0efe880c2`) are still unqualified for promotion.
