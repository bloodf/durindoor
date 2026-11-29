# Issue 2704: Claude cache-read alias precedence triage

Status: docs-only triage. No product or test edits, no fix in this unit.

Source issue: [DurinDoor issue 2704](https://github.com/bloodf/durindoor/issues/2704)
("Align Claude cache-read precedence across streaming and JSON"), opened
2026-11-27T18:14:15Z, labels `type:bug`, `area:protocol`, `source:omniroute`,
`priority:P3`.
Source comparison: [OmniRoute #21329](https://github.com/cheaper-inference/OmniRoute/pull/21329)
("fix(usage): align Claude cache-read counter selection"), **OPEN**, base
`release/v3.8.55`, head branch `fix/claude-cache-read-alignment`, head commit
`90c55e91bfccc672e20c9914da561ce8c91af9a2` (read-only; not merged upstream).

## Identity of the reviewed tree

| Item | Value |
|---|---|
| Local head under review | `989e522b39a3b04bc04f93bc0782edb47c22bd78` (integration merge, 2026-11-27T19:23:06Z) |
| Older main revision named by the issue | `29490b783e83176d4d6a4162f76ee3dc79db66ea` ("fix(usage): reconcile observed quotas and cache creation aliases (#2690)", 2026-11-27T12:44:41-03:00) — **present locally** and an ancestor of the reviewed head |
| Frozen train revision named by the issue | `32a783d76d45d90bf0517015442f43fadd96106c` — **not in this repository's object store** (`git cat-file` → `upload-pack: not our ref`); not re-tested here |
| Upstream source PR head | `90c55e91bfccc672e20c9914da561ce8c91af9a2` (OmniRoute #21329, unmerged) |
| Node | v24.22.2 (`.nvmrc` and `package.json` engines) |

## The readers and their actual selection order

| Reader | Function | Location | Cache-read alias order actually executed | Numeric guard |
|---|---|---|---|---|
| Stream, Chat→Claude | `toClaudeUsage` | `open-sse/translator/response/openai-to-claude.js:308` (selector at `:315`) | `prompt_tokens_details.cached_tokens` → `input_tokens_details.cached_tokens` → `cache_read_input_tokens` → `prompt_cache_hit_tokens` → `cached_tokens` | `isNumber(value) && Number.isFinite(value) && value >= 0`; invalid candidate falls through to the next |
| JSON, Chat→Claude | `toClaudePromptUsage` | `open-sse/translator/concerns/usage.js:128` (selector at `:130`) | `prompt_tokens_details.cached_tokens` → `cached_tokens` → `input_tokens_details.cached_tokens` → `cache_read_input_tokens` | `isNumber(value) && Number.isFinite(value) && value >= 0` |
| JSON, Claude-side normalizer | `normalizeClaudeCacheUsage` | `open-sse/handlers/chatCore/nonStreamingHandler.js:192` (selector at `:195`) | same four aliases, same order as `toClaudePromptUsage` | `Number.isFinite(value) && value >= 0` |
| Storage / cost | `canonicalizeUsage` | `open-sse/utils/usageTracking.js:305` | exclusive branch when `cache_read_input_tokens !== undefined`: read = that field only; otherwise `cached_tokens ?? (prompt_tokens_details ?? input_tokens_details).cached_tokens` | `num(v) = Number(v)` when finite — **no type check, no sign check** |
| Storage, provider receipt → canonical | `extractUsageFromResponse` | `open-sse/handlers/chatCore/requestDetail.js:26` | maps DeepSeek `prompt_cache_hit_tokens` into flat `cached_tokens` only when flat `cached_tokens`, nested `cached_tokens` and `cache_read_input_tokens` are all absent (`:33`-`:40`) | `isNumber && isFinite && >= 0` |
| DB scalar columns | `usageTokenColumns` | `src/lib/db/migrations/usage-token-columns.js:4` | `tokens.cached_tokens \|\| tokens.cache_read_input_tokens \|\| 0` | truthy-based: an explicit `cached_tokens: 0` falls through to the exclusive alias |

Two selection functions, two different orders, and the JSON path does not read
`prompt_cache_hit_tokens` at all. The stream selector also subtracts its
selected read from the reported input tokens.

## Accounting contracts that are already fixed and documented

- Client-facing Claude usage is **cache-inclusive**: `input_tokens =
  prompt_tokens − cache_read − cache_creation` (stream
  `open-sse/translator/response/openai-to-claude.js:341`; JSON
  `open-sse/translator/concerns/usage.js:145`). The JSON path additionally
  clamps the read to the prompt size (`Math.min(prompt_tokens, reported)`, JSON
  `:142`); the stream path keeps the raw reported count and does not clamp.
- Storage is **cache-inclusive** as well, but a flat `cache_read_input_tokens`
  is treated as **cache-exclusive** and folded into the stored prompt
  (`open-sse/utils/usageTracking.js:325`-`:350`; contract comment at `:288`-`:300`).
  Cost is computed from `prompt_tokens − cached_tokens − cache_creation_input_tokens`
  (`open-sse/providers/pricing.js:752`).
- Client-facing usage carries the client context margin
  (`addBufferToUsage`, `open-sse/utils/usageTracking.js:79`; default 2000 tokens,
  `:39`). Estimated counts are marked `estimated: true`
  (`formatUsage`, `open-sse/utils/usageTracking.js:816`).
- Every number in the matrix below is a **provider receipt** taken from a
  literal upstream payload; nothing in this report is an estimate, and no live
  provider was called.

## Literal probe matrix (reproduced offline at the reviewed head)

Method: the production modules were driven directly, not re-implemented. The
stream path used `translateResponse(FORMATS.OPENAI, FORMATS.CLAUDE, chunk, state)`
through the registered translator, plus the real SSE wrapper
`createSSETransformStreamWithLogger` for the wire column. The JSON path used
`translateNonStreamingResponse(body, FORMATS.OPENAI, FORMATS.CLAUDE)`
(`open-sse/handlers/chatCore/nonStreamingHandler.js:329`). Storage used
`canonicalizeUsage` and `extractUsageFromResponse`. Modules were loaded through
the repository's own alias loader (`scripts/alias-loader.mjs`); a hand-written
loader produced byte-identical output (same SHA-256 over the result file).
Base receipt for every row: `prompt_tokens: 100, completion_tokens: 5`.

| # | Extra fields on the receipt | Stream read / input | Stream wire | JSON read / input | Storage `prompt_tokens / cached_tokens` | Upstream #21329 selector |
|---|---|---|---|---|---|---|
| A | `cached_tokens: 20`, `cache_read_input_tokens: 7` | 7 / 93 | 7 / 93 | 20 / 80 | 107 / 7 | 20 |
| B | `prompt_cache_hit_tokens: 9`, `cached_tokens: 4` | 9 / 91 | 9 / 91 | 4 / 96 | 100 / 4 | 4 |
| C | `input_tokens_details.cached_tokens: 7`, `cached_tokens: 20` | 7 / 93 | 7 / 93 | 20 / 80 | 100 / 20 | 20 |
| D | `cached_tokens: 0`, `cache_read_input_tokens: 20` | 20 / 80 | 20 / 80 | 0 / 100 | 120 / 20 | 0 |
| E | `cached_tokens: "20"` | none / 100 | none / 100 | none / 100 | 100 / **20** | 20 |
| F | `cached_tokens: -5` | none / 100 | none / 100 | none / 100 | 100 / **−5** | none |
| G | `cached_tokens: 0` | 0 / 100 | 0 / 100 | 0 / 100 | 100 / 0 | 0 |
| H | `cached_tokens: null` | none / 100 | none / 100 | none / 100 | 100 / 0 | none |
| I | (no cache field) | none / 100 | none / 100 | none / 100 | 100 / 0 | none |
| J | `cached_tokens: Infinity` | none / 100 | none / 100 | none / 100 | 100 / 0 | none |
| K | `prompt_tokens_details.cached_tokens: 3`, `cached_tokens: 20` | 3 / 97 | 3 / 97 | 3 / 97 | 100 / 20 | 3 |
| L | `input_tokens_details.cached_tokens: 0`, `cached_tokens: 20` | 0 / 100 | 0 / 100 | 20 / 80 | 100 / 20 | 20 |
| M | `cache_read_input_tokens: 0`, `prompt_tokens_details.cached_tokens: 9` | 9 / 91 | 9 / 91 | 9 / 91 | 100 / 0 | 9 |
| N | `prompt_cache_hit_tokens: 0`, `cached_tokens: 4` | 0 / 100 | 0 / 100 | 4 / 96 | 100 / 4 | 4 |
| O | `prompt_tokens_details.cached_tokens: "0"`, `input_tokens_details.cached_tokens: 0` | 0 / 100 | 0 / 100 | 0 / 100 | 100 / 0 | 0 |
| P | `prompt_cache_hit_tokens: 9` | 9 / 91 | 9 / 91 | **none / 100** | 100 / 9 (receipt path) | none |
| Q | `cache_read_input_tokens: 20` | 20 / 80 | 20 / 80 | 20 / 80 | **120** / 20 | 20 |

Reading of the matrix:

1. **Alias choice differs between the two client paths** in A, B, C, D, L, N.
   The same receipt produces a different reported cache read on the wire than
   in the JSON body, and a different input/cache split with it (A: stream
   7/93 against JSON 20/80).
2. **An explicitly reported zero loses to a positive alias** on the stream path
   (D, L, N) while the JSON path keeps it. The zero-preservation contract
   (OmniRoute #20949 port,
   `tests/unit/port-omniroute-20949-nonstream-zero-cache-read.test.js:64`-`:95`
   and `tests/unit/portor-claude-explicit-zero-cache-read-20949.test.js:13`-`:28`)
   is therefore not honoured on the stream path.
3. **`prompt_cache_hit_tokens` is a genuinely supported alias** in this tree
   (stream reader, `open-sse/handlers/chatCore/requestDetail.js:33`,
   `tests/unit/portor-claude-cache-hit-alias-20279.test.js:13`, and the
   `tests/unit/omni-deepseek-nonstream-cache-read.test.js` receipt path), yet
   the JSON path never reads it (P).
4. **The storage reader accepts what the client paths reject** (E: the string
   `"20"` becomes a stored `cached_tokens: 20`; F: `-5` is stored as
   `cached_tokens: -5`, which then reduces the billed non-cached input at
   `open-sse/providers/pricing.js:752`). This is a validation gap in storage,
   independent of the ordering question.
5. **Inclusive versus exclusive accounting** (Q): the client paths report
   `input_tokens: 80` for `prompt_tokens: 100` with a read of 20, while storage
   stores `prompt_tokens: 120`. Both contracts are currently pinned by tests
   (`tests/unit/exclusive-cache-read-alias.test.js` for the exclusive fold,
   the #20949 tests for the inclusive client split), so neither can change
   silently.
6. Live provider frequency for any of these aliases is **unverified**; every
   row is a literal synthetic receipt.

## Introduced versus older

- The two selection sites are **byte-identical at the older main revision**
  `29490b783e8` and at the reviewed head `989e522b39a`; the diff between those
  revisions touches cache *creation* aliases and Responses totals, not
  cache-read selection. The divergence is therefore **older, not introduced** by
  the current fractional/inclusive creation fixes.
- The stream order was introduced by `bd8ff2ba758` ("port(upstream): resolve
  deferred upstream PRs and port verified gaps (#2368)", 2026-11-22), which
  added `prompt_cache_hit_tokens` and placed flat `cached_tokens` last.
- The JSON order was introduced later by `462c5528bd4` ("sync: finish 9router
  provider and connection parity (#2643)", 2026-11-26).
- The upstream source PR #21329 is still open and unmerged; its head
  `90c55e91bfc` already carries the shared selector described below.

## Proposed canonical precedence (one, for every reader)

**Order** — first usable candidate wins:

1. `prompt_tokens_details.cached_tokens` (Chat detail)
2. `cached_tokens` (flat Chat counter)
3. `input_tokens_details.cached_tokens` (Responses detail)
4. `cache_read_input_tokens` (Claude-named counter)
5. `prompt_cache_hit_tokens` (DeepSeek-style flat hit; local extension, last)

**Guard** — `typeof value === "number" && Number.isFinite(value) && value >= 0`.
An explicit `0` is a usable candidate and is never skipped; strings, `null`,
`NaN`, `±Infinity` and negatives are not usable and fall through to the next
candidate. A reported zero stays distinguishable from an omitted counter.

Why this order and not another:

- It is **exactly the order the local JSON path already implements**
  (`open-sse/translator/concerns/usage.js:130` and
  `open-sse/handlers/chatCore/nonStreamingHandler.js:195`), so it is the
  existing documented measured-counter contract for Chat→Claude, not a new
  policy.
- It is **exactly the order of the upstream source PR's shared selector**
  (`open-sse/translator/helpers/chatCacheRead.ts` at head `90c55e91bfc`:
  `prompt_tokens_details.cached_tokens`, `cached_tokens`,
  `input_tokens_details.cached_tokens`, `cache_read_input_tokens`), so porting
  it keeps this fork aligned with the upstream fix instead of inventing a
  third rule. The upstream selector has no `prompt_cache_hit_tokens` entry;
  item 5 is the local DeepSeek extension and is placed last because the
  receipt path already treats that alias as a fallback
  (`open-sse/handlers/chatCore/requestDetail.js:33`-`:40`).
- It is **not "maximum" and not "first truthy"**. Taking the maximum would
  publish a count no provider reported and would destroy the reported zero in
  row D (max(0, 20) = 20 against the canonical 0). Taking the first truthy
  candidate would drop every explicit zero, which the #20949 contract forbids.
  The rule is a fixed, documented precedence over aliases that carry the same
  measured meaning, resolved by the first candidate that is a usable count.
- It preserves **genuine provider measurements**: every published number stays
  a number the upstream actually reported, so the inclusive client split
  (`input = prompt − read`) and the storage convention keep working on real
  receipts.

## Compatibility effect of this precedence

Applying the canonical order to the stream reader (the JSON reader already
matches it) changes six rows of the matrix. Nothing else changes in this unit:

| # | Stream before | Stream after | JSON before | JSON after |
|---|---|---|---|---|
| A | 7 / 93 | 20 / 80 | 20 / 80 | 20 / 80 |
| B | 9 / 91 | 4 / 96 | 4 / 96 | 4 / 96 |
| C | 7 / 93 | 20 / 80 | 20 / 80 | 20 / 80 |
| D | 20 / 80 | 0 / 100 | 0 / 100 | 0 / 100 |
| L | 0 / 100 | 20 / 80 | 20 / 80 | 20 / 80 |
| N | 0 / 100 | 4 / 96 | 4 / 96 | 4 / 96 |

Other rows are unchanged. If item 5 (`prompt_cache_hit_tokens`) is added to the
canonical set, row P changes on the JSON path as well: `none / 100` becomes
`9 / 91`, which is the only new value a JSON client would start seeing.
Storage rows are untouched by this proposal; the storage gaps in rows E, F and
P are separate findings (see the decisions below).

Existing tests that pin the current behaviour and stay green under the
proposal: `tests/unit/portor-claude-explicit-zero-cache-read-20949.test.js`
(single-alias rows only), `tests/unit/portor-claude-cache-hit-alias-20279.test.js`
(single-alias rows only; its `{ prompt_cache_hit_tokens: -1, cached_tokens: 30 }`
row still resolves to 30), `tests/unit/port-omniroute-20949-nonstream-zero-cache-read.test.js`,
`tests/unit/exclusive-cache-read-alias.test.js`,
`tests/unit/omni-deepseek-nonstream-cache-read.test.js`. **No existing test
pins a conflicting-alias case across the two client paths**, so the divergence
in rows A, B, C, D, L, N and P is currently unguarded.

## Bounded decisions that are not made here

The precedence above is inferable from the existing JSON contract and the
upstream source PR. The following need an owner decision and are not decided
in this unit:

- **D1 — inclusive vs exclusive accounting for a flat `cache_read_input_tokens`
  inside an OpenAI-shaped receipt (row Q).** Option A: keep the current dual
  contract (client inclusive, storage exclusive) — recommended, because both
  halves are pinned by existing tests and the change stays a selection change.
  Option B: unify on inclusive for Chat-shaped receipts; stored `prompt_tokens`
  for those receipts would drop by the read amount and historical rows would
  need an owner-approved backfill.
- **D2 — alias set of the canonical precedence.** Option A: include
  `prompt_cache_hit_tokens` last (recommended; one reader for every alias the
  tree supports). Option B: exclude it from the canonical set; the JSON path
  then keeps ignoring DeepSeek hits and the cross-path gap in row P stays open.
- **D3 — numeric strings.** The local guard rejects every numeric string, and
  the issue scope asks to keep that rejection. Upstream #21329 accepts a
  **positive** numeric string for the two legacy Chat fields and treats a
  numeric-string zero as "not measured" (`legacyCacheRead` in
  `open-sse/translator/helpers/chatCacheRead.ts`). Recommended: keep the local
  strict rejection and record the upstream divergence; adopting it later would
  change rows E and F on the client paths.
- **D4 — storage scope.** The storage reader has its own order (flat before
  nested on the inclusive path, exclusive field first on the exclusive path)
  and no sign or type guard (rows E, F), and the DB scalar columns use a
  truthy `||` chain. Recommended: keep storage out of this unit and open a
  separate follow-on for storage selection and validation, because storage
  changes cost and historical rows.

## Bounded work order for the follow-on implementation

1. Extract the canonical selector once and use it in all three client readers:
   `open-sse/translator/response/openai-to-claude.js:315`,
   `open-sse/translator/concerns/usage.js:130`,
   `open-sse/handlers/chatCore/nonStreamingHandler.js:195`. Reuse the existing
   `isNumber`/`Number.isFinite` helpers instead of adding a new numeric parser.
2. Add one regression file, `tests/unit/issue-2704-cache-read-precedence.test.js`,
   that drives the **real** stream translator and the **real** JSON projection
   over the matrix above and asserts identical alias selection and identical
   input/cache split per row, including: explicit zero before a positive alias
   (D, L, N), flat before Responses detail (C), flat before the Claude-named
   field (A), the DeepSeek hit alias (P), rejected strings/negatives/null/
   non-finite values (E, F, H, J), and a string zero falling through to the next
   usable candidate (O).
3. Keep the storage reader unchanged in this unit (decision D4) and keep the
   existing exclusive-fold contract tests intact.
4. Serialize this implementation **after** the current fractional/inclusive
   cache-creation fixes already in the history (`758986be1b2`, `789715d2bcd`,
   `3008142fcfe`, `a29b2ceccf2`) and do not mix the two changes in one commit.
5. Do not broaden into issue 2701 (EOF snapshot), issue 2702 (Claude output
   placeholder) or issue 2703 (finish reason).

## Verification performed in this unit

Environment: `env -i` with an explicit PATH, private `HOME`, `DATA_DIR`,
`TMPDIR` and cache directories under a per-run directory under `/var/tmp`,
node v24.22.2, no dependency install (the sibling checkout's installed
dependency tree was reused through a temporary link that was removed
afterwards), no provider credentials, no live provider call, no service
started, no GitHub write. Every command ran under the 300-second ceiling.

```
git rev-parse HEAD                                   -> 989e522b39a3b04bc04f93bc0782edb47c22bd78
git merge-base --is-ancestor 29490b783e8 HEAD       -> exit 0 (older main revision is an ancestor)
git cat-file -t 32a783d76d45d90bf0517015442f43fadd96106c -> fatal: upload-pack: not our ref
git diff 29490b783e8 HEAD -- open-sse/translator/response/openai-to-claude.js \
    open-sse/translator/concerns/usage.js open-sse/handlers/chatCore/nonStreamingHandler.js
    -> cache-creation and Responses-total changes only; no cache-read selection change
```

Probe runs (17 rows each, JSON result file written under the private run
directory; the same run repeated through `scripts/alias-loader.mjs` and
through a hand-written loader produced byte-identical output, same SHA-256):

```
stream : translateResponse(FORMATS.OPENAI, FORMATS.CLAUDE, chunk, initState(FORMATS.CLAUDE, ...))
         plus createSSETransformStreamWithLogger(FORMATS.OPENAI, FORMATS.CLAUDE, "openai", ...)
json   : translateNonStreamingResponse(body, FORMATS.OPENAI, FORMATS.CLAUDE)
storage: canonicalizeUsage(usage) and extractUsageFromResponse({ usage })
```

Docs and diff checks for this report:

```
node scripts/check-docs.mjs                -> Documentation integrity checks passed. (exit 0)
git diff --check                          -> no output (exit 0)
npx commitlint --from=HEAD~1 --to=HEAD    -> found 0 problems (exit 0)
```

Not run: root lint and the full local gate (`scripts/local-ci.mjs`), which is
orchestrator-owned and needs a frozen policy/runner selection. No provider
frequency measurement, no live provider receipt and no review of the frozen
train revision is claimed by this unit.
