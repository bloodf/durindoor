# Verification: preserved frozen #5141 and #4774 policies

**Verdict: both preserved policies are now executable proofs against shipped behavior. No product code changed, no fixture weakened, no upstream contract asserted that the pinned diff does not carry. One residual vendor fact stays UNRESOLVED and is recorded with its precise absence below.**

## Scope and inputs

This is the missing mock-proof work for #2034, not new intake and not a registry qualification. The product code under proof (`open-sse/executors/codex.js`, `open-sse/translator/concerns/thinkingUnified.js`, `open-sse/translator/concerns/thinking.js`) is read-only here and is unchanged.

Decision source, read in full:

- `.orq/orders/decision38-frozen-identity.md` (parent private order)

Pinned upstream diffs, read in full, checksums verified against `frozen-auth-packet-20261128/packet.json`:

```text
sha256sum .orq/orders/frozen-auth-packet-20261128/diffs/5141-78127501f43fe96eeb2a0ba265ba1db0f1cca41a.diff \
          .orq/orders/frozen-auth-packet-20261128/diffs/4774-a52768e910a8617e530bb27bc83281d45759bc52.diff
9735b21b24a097a8f07c3d980aeb0de9de6fe55042e979aec710008a917db269  5141-78127501f43fe96eeb2a0ba265ba1db0f1cca41a.diff
bfd0b74b5a33e3f7fe3186ff995cc4ce1fc76efd707170ba28ba694d812d7ea8  4774-a52768e910a8617e530bb27bc83281d45759bc52.diff
```

Both match the packet entries (`pr` 5141 → head `78127501f43fe96eeb2a0ba265ba1db0f1cca41a`, `pr` 4774 → head `a52768e910a8617e530bb27bc83281d45759bc52`, both `same_frozen_head`).

## Exact preservation exclusions

### #5141 — keep the id heuristic, exclude the ciphertext-prefix heuristic

The pinned diff adds two rules to `open-sse/executors/codex.js`: `FOREIGN_REASONING_ID` (a UUID-shaped `rs_<uuid>` id) and `OPENAI_SEALED_REASONING` (a sealed blob opens with `gAAAAA`, so a blob that does not is foreign).

Preserved, and now proven:

- UUID-identified foreign reasoning is removed before the replayed item ids are normalized away — `open-sse/executors/codex.js:693` (`FOREIGN_REASONING_ID`), `:700` (`dropForeignReasoningItems`), called at `:1163` ahead of the id normalization at `:1165`.
- Reasoning of unknown provenance survives: an id that is not UUID-shaped and an item with no id at all are preserved, because the blob is opaque ciphertext and a prefix convention is not an exhaustive safe-format guarantee.
- Plain reasoning (a summary with no ciphertext) survives.
- Messages and tool call/output pairs survive.
- An exact `400 invalid_encrypted_content` yields one stripped retry on the same account — `:651` (`isInvalidEncryptedContentResponse`), `:668` (`removeInvalidEncryptedReasoning`), `:888-897` (the one-shot recovery). No third recovery, no recovery for an unrelated refusal or server error, and a cancellation stops the retry (`:876`).
- No ciphertext and no credential fragment reaches a log line, the console, or the error body.
- The account-switch stripping is preserved — `:873` strips the ciphertext before the first send when the request moves to another account.

Excluded, deliberately: the non-`gAAAAA` ciphertext heuristic. Nothing in the pinned diff establishes an exhaustive safe-format guarantee for the blob, so the fork does not delete reasoning on a prefix mismatch.

### #4774 — keep the marker omission, keep the local budget map, keep the Flash effort

The pinned diff changes one line in `open-sse/translator/concerns/thinkingUnified.js`: the Z.ai branch stops writing the redundant `thinking: { type: "enabled" }` marker for always-on models on the Claude wire. Shipped as `:709`.

Preserved, and now proven:

- The redundant marker is omitted for an always-on model on the Claude wire, and the reasoning effort is kept.
- The literal 8192 explicit Claude budget survives verbatim and the output cap is reconciled around it: `budget_tokens` stays 8192 and `max_tokens` moves to 9216, because Anthropic requires `budget_tokens < max_tokens` (`open-sse/translator/formats/claude.js:646-680`, `:616-639`).
- The local budget map is unchanged: `LEVEL_TO_BUDGET.medium` is still 8192 (`open-sse/translator/concerns/thinking.js:9-17`). No global budget-map rewrite.
- The always-on Flash clamps a disabled intent to the floor and keeps its effort: `reasoning_effort` stays `high` with `reasoning.effort` `minimal`. It is neither lowered to `low` nor dropped from the wire.
- The three immutable controls still hold: `glm-always-on-thinking`, `glm-5-3-flash-thinking-cannot-disable` and `omni-glm-anthropic-thinking-budget`.

Excluded, deliberately: the upstream fixture's `none → low` expectation, its Flash effort omission, and any rewrite of the global budget map. A fixture alone authorizes none of those.

### Residual vendor fact — UNRESOLVED

The upstream #4774 fixture asserts that the exact GLM-5.3-Flash entry "does not advertise an effort control", i.e. that no `reasoning_effort` reaches the wire for that model. No pinned local contract establishes that, and the fork does not claim vendor confirmation either way. The absence is recorded precisely instead:

- `getCapabilitiesForModel("glm", "glm-5.3-flash").thinkingEfforts` is `null` — no exhaustive effort set is declared.
- `thinkingLevelsUnknown` is `undefined` — the set is not marked unknown either.
- `thinkingCanDisable` is `false` and `thinkingFormat` is `"zai"` — non-disableability is the only vendor fact the local contract establishes.

This is a contract absence, not an account-access waiver and not a whole-head `N/A`.

## What was added

Two new test files. Both drive real shipped interfaces with only the transport mocked, and both guard the existence of all six proof files.

- `tests/unit/codex-opaque-recovery-policy-5141.test.js` — the real `CodexExecutor.transformRequest`, the real `CodexExecutor.execute`, and the real `/v1/responses` public handler, with `proxyAwareFetch` mocked.
- `tests/unit/glm-frozen-budget-policy-4774.test.js` — the real `translateRequest` (with `translator/registerAll.js` imported), the real `applyThinking`, the real `reconcileClaudeThinkingBudget`, and the real capability table.

The four immutable controls were not touched: `codex-foreign-reasoning-5141.test.js`, `glm-always-on-thinking.test.js`, `glm-5-3-flash-thinking-cannot-disable.test.js`, `omni-glm-anthropic-thinking-budget.test.js`.

## Evidence

Focused run, private environment (stripped `HOME`, `DATA_DIR`, `XDG_CACHE_HOME`, `TMPDIR`, npm cache), `--maxWorkers=2`, 300 s ceiling:

```text
cd tests && timeout 300 node node_modules/vitest/vitest.mjs run \
  unit/codex-opaque-recovery-policy-5141.test.js \
  unit/glm-frozen-budget-policy-4774.test.js \
  unit/codex-foreign-reasoning-5141.test.js \
  unit/glm-always-on-thinking.test.js \
  unit/glm-5-3-flash-thinking-cannot-disable.test.js \
  unit/omni-glm-anthropic-thinking-budget.test.js \
  --maxWorkers=2 --reporter=verbose
```

```text
 Test Files  6 passed (6)
      Tests  74 passed (74)
   Duration  7.28s
```

Native gate:

```text
node scripts/checks-select.mjs <changed files> /dev/null
{"eslint":[],"tests":["unit/codex-opaque-recovery-policy-5141.test.js","unit/glm-frozen-budget-policy-4774.test.js"],"related":[]}

pnpm run lint
✖ 365 problems (0 errors, 365 warnings)
anti-slop gate OK (0 diagnostics across 3761 files).
exit 0

npx commitlint --from=<proof commit>~1 --to=<proof commit>
exit 0
```

`eslint` selects nothing and `related` is empty because the change adds test files only: nothing in the repository imports them, so there is no static-import-related suite to run. This repository wires no standalone typecheck command (plain JavaScript, `jsconfig.json` is editor path mapping with no `checkJs`), so the reduced gate's typecheck step has no command to run; the app and CLI builds were deliberately not run under this order.

## Limits

- Offline only. No live provider, no live account, no network call to an upstream model. The account-access waiver means *not tested live*; it does not waive the mock proof, which is what this order delivers.
- No vendor confirmation is claimed for the GLM-5.3-Flash effort enum.
- No product code, registry, capability table, thinking stack or SSE stack was modified.
- No full suite, build, browser, e2e, Docker, push, PR or merge was performed.

## Commits

- `aff3e956ee67147dfd64d709d17168858d01ec91` — `test(auth): prove the preserved frozen #5141 and #4774 policies` (the two proof files).
- This report is committed on top of that commit; the report commit is the head of the branch and is not self-referential.

Source attribution for both: `decolua/9router#5141` frozen head `78127501f43fe96eeb2a0ba265ba1db0f1cca41a` and `decolua/9router#4774` frozen head `a52768e910a8617e530bb27bc83281d45759bc52`, via the cached pinned diffs named above. Product files attributed: `open-sse/executors/codex.js`, `open-sse/translator/concerns/thinkingUnified.js`, `open-sse/translator/concerns/thinking.js`, `open-sse/translator/formats/claude.js`, `open-sse/providers/capabilities.js`.
