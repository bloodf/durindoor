# Claude prompt-cache final tool-result anchor scope

## Scope and Provenance

- **Target artifact**: Parity verification and scope determination for Claude final-tool-result cache anchoring across upstream 9router [#5884](https://github.com/decolua/9router/pull/5884) (`d363dd0365d6ba523d97dead76180e5127d05cbb`), parent commit `5ae63d22847e07042e235b40e1d926b65e509013`, and local DurinDoor.
- **Upstream commit inspected**: `d363dd0365d6ba523d97dead76180e5127d05cbb` (`feat(translator): configurable Claude prompt-cache TTL`), author Mahdi Darabi, committer date 2026-11-26T22:56:20Z. Parent: `5ae63d22847e07042e235b40e1d926b65e509013`.
- **Local reference implementation**: [claude-cache-ttl-backend-nov27.md](./claude-cache-ttl-backend-nov27.md), implemented in commit `59c4cfb6b84bc8cc30fc68948cb1cef1c654233c` (`port(upstream): #5884 - add Claude cache TTL backend`).
- **Disposition**: **already-present** for #5884 configurable TTL backend scope and valid caller tool-result marker handling (OmniRoute #15647); prior intentional non-port (**Reject / No port** per [#1073-20870-existing-cache-accounting.md](./1073-20870-existing-cache-accounting.md)) preserved for automatic speculative injection of unrequested cache breakpoints onto trailing user turns.

---

## 1. Helper Provenance Analysis (`markFinalToolResults`)

The backend report [claude-cache-ttl-backend-nov27.md](./claude-cache-ttl-backend-nov27.md) noted:
> "Local anchoring positions remain unchanged. Upstream also contains a final-tool-result anchor helper that is absent locally. Adding it changed default request bodies and failed existing translator shape assertions, so it was excluded from this bounded TTL change. Final tool-result shapes remain unchanged; existing conversation anchors receive the selected TTL."

Inspection of the exact upstream diff of 9router #5884 (`d363dd0365d6ba523d97dead76180e5127d05cbb`) against its parent `5ae63d22847e07042e235b40e1d926b65e509013` establishes:

1. **`markFinalToolResults` was NOT introduced by #5884.**
   - In 9router #5884, `open-sse/translator/formats/claude.js` lines 136–144 show:
     ```diff
     -function markFinalToolResults(body) {
     +function markFinalToolResults(body, ttl) {
        const messages = body?.messages;
        const last = Array.isArray(messages) ? messages[messages.length - 1] : null;
        if (last?.role !== ROLE.USER || !Array.isArray(last.content)) return false;
        if (!last.content.some((block) => block?.type === CLAUDE_BLOCK.TOOL_RESULT)) return false;
        if (last.content.some((block) => block?.cache_control)) return false;
        if (countCacheControlBlocks(body) >= 4) return false;
     -  return markLastCacheableBlock(last);
     +  return markLastCacheableBlock(last, ttl);
      }
     ```
   - Commit #5884 only threaded the new `ttl` parameter into a helper that was already present in upstream `master`.

2. **Upstream Chronology and Prior Intakes:**
   - **9router origin**: Introduced on 2026-10-01 in commit `49c761cd675bd55a460545b74fb15f45ed95596e` (`fix(claude): cache a tool loop's final tool results with the 4th breakpoint`), which added `markFinalToolResults` and `tests/unit/claude-cache-final-tool-results.test.js`.
   - **OmniRoute parallel**: Introduced in PR [#19750](https://github.com/cheaper-inference/OmniRoute/pull/19750) (`668c18fed394f6ac14afd5e544efa1b9ef33ebff`: `perf(claude): cache the final tool-result turn of an agent loop`) on contributor train [#20870](https://github.com/cheaper-inference/OmniRoute/pull/20870).
   - **Prior Intake #1073 Review**: Evaluated in [1073-20870-existing-cache-accounting.md](./1073-20870-existing-cache-accounting.md) and dispositioned as **Reject / No port**:
     > "Retain DurinDoor's existing structural anchors (system, tools, latest assistant) on bridged translation and explicit caller-marker hoisting/capping on native passthrough. Do not inject speculative heuristic cache markers on user tool-result turns."
   - **Prior Intake #1072 Review**: In [1072-nov22-verify-9e06.md](./1072-nov22-verify-9e06.md) (reviewing 9router #5037 `107080c68bd3`), noted:
     > "DurinDoor has no markFinalToolResults, so only the TTL flip applies."
   - **Intake #1072 Late November Review**: In [1072-nov26-late.md](./1072-nov26-late.md), row 1 noted:
     > "local `open-sse/translator/formats/claude.js` also has no `markFinalToolResults` helper."

---

## 2. Behavioral Comparison on Narrow Fixtures

Direct execution probes were conducted in scratch using an isolated environment (`HOME=/tmp/private-home`, `DATA_DIR=/tmp/private-data`, no provider credentials, 300s timeout). The test harness compared local DurinDoor behavior against upstream #5884 logic across six fixture dimensions:

### 2.1 Final User Text (`finalusertext`)
- **Multi-turn conversation** ending in user text (`user` → `assistant` → `user`):
  - Local [anchorClaudeCache](../../../open-sse/translator/formats/claude.js#L350): anchors `messages[1]` (last assistant) with conversation TTL (`5m` default or `1h`). Leaves `messages[2]` (user text) unmarked.
  - Upstream #5884: anchors `messages[1]` (last assistant). `markFinalToolResults` returns `false` because content has no `tool_result`. Leaves `messages[2]` unmarked.
  - **Result: EXACT BEHAVIORAL IDENTITY.**
- **Single-turn opening prompt** (`user`):
  - Both local and upstream anchor `messages[0]` (opening user prompt) so initial context is cached.
  - **Result: EXACT BEHAVIORAL IDENTITY.**
- **Translated request** (OpenAI → Claude):
  - Both local and upstream anchor system (`1h`), tools (`1h`), and latest assistant turn (`5m`/`1h`). Neither anchors trailing user text.
  - **Result: EXACT BEHAVIORAL IDENTITY.**

### 2.2 Final Tool Result Without Client Markers (`finaltool_result`)
- **Native Passthrough (`anchorClaudeCache`)**:
  - Request: `user` → `assistant` (`tool_use`) → `user` (`tool_result`).
  - Local output:
    - `system[0]`: `{ type: "ephemeral", ttl: "1h" }`
    - `tools[0]`: `{ type: "ephemeral", ttl: "1h" }`
    - `messages[1].1` (assistant `tool_use`): `{ type: "ephemeral" }` (or `ttl: "1h"` under `claudeCacheTtl === "1h"`)
    - `messages[2].0` (`tool_result`): `undefined` (unmarked; 3 markers total).
  - Upstream #5884 output:
    - `system[0]`: `{ type: "ephemeral", ttl: "1h" }`
    - `tools[0]`: `{ type: "ephemeral", ttl: "1h" }`
    - `messages[1].1` (assistant `tool_use`): `{ type: "ephemeral" }` (or `ttl: "1h"`)
    - `messages[2].0` (`tool_result`): `{ type: "ephemeral" }` (or `ttl: "1h"`; 4 markers total).
- **Translated Preparation (`prepareClaudeRequest`)**:
  - Same difference: local stops at 3 structural anchors (system, tools, last assistant); upstream synthesizes a 4th marker on `messages[2].0`.

### 2.3 Tool Result with Images, Errors, and Thinking Blocks
- Fixture: `assistant` (`thinking` + `tool_use`) → `user` (`tool_result` with `is_error: true`, text, and base64 PNG `image`).
  - Thinking block: Neither local nor upstream marks `thinking` or `redacted_thinking` (both enforce Anthropic's constraint that thinking blocks reject `cache_control`).
  - Assistant anchor: Both local and upstream anchor the adjacent `tool_use` block.
  - User turn: Upstream stamps `cache_control` on the final block of the user turn; local leaves it unmarked per its non-speculative contract.

### 2.4 Explicit Client Markers and Hoisting (`omni-claude-outbound-tool-result-cache-markers.test.js`)
- When an agent framework (such as Claude Code SDK) sends nested cache markers inside `tool_result.content`:
  - **Local DurinDoor**: [hoistToolResultCacheMarkers](../../../open-sse/translator/formats/claude.js#L277) (ported from OmniRoute #15647) extracts the first valid nested marker to the enclosing `tool_result` block and strips inner markers. When the 4-marker budget is reached, [capCacheControlBlocks](../../../open-sse/translator/formats/claude.js#L312) faithfully preserves the client's hoisted marker.
  - **Upstream 9router #5884**: Lacks `hoistToolResultCacheMarkers`. Its `markFinalToolResults` contains `if (last.content.some((block) => block?.cache_control)) return false`. Nested client markers are neither hoisted nor sanitized, which Anthropic's wire API rejects with HTTP 400.
  - **Result**: DurinDoor provides superior real-world compatibility for clients that manage their own tool-result caching.

### 2.5 Four-Marker Budget (`4markerbudget`)
- Fixture: Request already carrying 4 breakpoints across system, tools, user, and assistant.
  - Both local and upstream count request-wide markers and enforce the Anthropic 4-marker cap.
  - Neither local nor upstream ever emits a 5th marker.
  - **Result: EXACT BEHAVIORAL IDENTITY.**

### 2.6 Conversation TTL Propagation (`TTL 5m/1h`)
- Under `claudeCacheTtl === "1h"`:
  - Both local and upstream anchor conversation turns with `{ type: "ephemeral", ttl: "1h" }`.
  - Both keep system and tool head anchors at `1h`.
  - Both raise surviving client conversation markers to `1h` when budget is capped.
  - Both ensure 1h markers precede 5m markers via ordering invariants ([enforceCacheTtlOrder](../../../open-sse/translator/formats/claude.js#L338)).
- Under `claudeCacheTtl === "5m"` (default):
  - Both emit bare `{ type: "ephemeral" }` on conversation breakpoints.
  - Both leave explicit client `1h` markers untouched.
  - **Result: EXACT BEHAVIORAL IDENTITY.**

---

## 3. Contract Tests and Architectural Rationale

### 3.1 Why Automatic Speculative Injection is Excluded

1. **Write Surcharge Penalty**:
   - Anthropic charges a 25% surcharge (`1.25×` input price) for `5m` cache writes and a 100% surcharge (`2.0×` input price) for `1h` cache writes.
   - In a multi-turn agent loop with many subsequent iterations, caching tool results amortizes well (`0.1×` read price).
   - However, in single-turn tool calls, terminal loop steps, or branching agent evaluations with no follow-up, automatically injecting an unrequested cache breakpoint forces the operator/user to pay a `1.25×`–`2.0×` penalty on potentially massive tool payloads (large diffs, command stdout, file reads) with **zero read amortization**.

2. **Existing Contract Tests Guarding User-Turn Stripping**:
   - `tests/unit/ollama-claude-regression.test.js:131`:
     `it("Contract VAL-01 cache_control: prepareClaudeRequest strips cache_control from user content blocks (COMP-01d)")`
   - `tests/translator/v5-conformance-matrix-claude.test.js:17`:
     `// prepareClaudeRequest strips user-block cache_control by design; only system/tools/last assistant keep it.`
   - `tests/unit/claude-cache-control.test.js:10`:
     `it("re-anchors markers after preparation reshapes messages")` explicitly asserts `expect(body.messages[2].content[0].cache_control).toBeUndefined()` for a trailing user turn.
   - Adding unconditional user-turn tool-result caching alters default translated and passthrough shapes, breaking these verified test assertions.

---

## 4. Bounded Implementation and Acceptance Proposal (If Ever Needed)

If the team or operators ever decide to introduce automatic trailing tool-result caching as an optional enhancement, the bounded implementation must satisfy the following constraints:

1. **Owned Files**:
   - [open-sse/translator/formats/claude.js](../../../open-sse/translator/formats/claude.js)
   - [open-sse/config/runtimeConfig.js](../../../open-sse/config/runtimeConfig.js)

2. **Non-Breaking Configuration**:
   - It must NOT be enabled unconditionally by default. It should be gated behind an explicit setting or option (e.g., `cacheFinalToolResults: boolean`, default `false`), preserving byte-identical default request shapes for existing clients and contract tests.

3. **Acceptance Test Coverage**:
   - `tests/unit/claude-cache-final-tool-results.test.js`:
     - Case 1: When enabled, a request ending with `tool_result` receives a 4th breakpoint with the selected conversation TTL (`5m` or `1h`).
     - Case 2: When disabled (default), trailing user turns remain unmarked, satisfying Contract VAL-01 and `v5-conformance-matrix-claude.test.js`.
     - Case 3: Requests ending in typed user text remain unmarked in both modes.
     - Case 4: The 4-marker budget is never exceeded.
     - Case 5: Explicit client nested markers remain hoisted via `hoistToolResultCacheMarkers`.

---

## 5. Verification Evidence

All verification commands executed in a clean environment with private `HOME` and `DATA_DIR`, no credentials, and 300s timeouts:

1. **Direct Scratch Probe Suite** (`scratch/probe_anchoring.test.js`):
   - Command: `cd tests && node node_modules/vitest/vitest.mjs run --dir <scratch-dir>`
   - Result: **4 passed (4 tests)** in 4.21s.
   - Proves exact behavioral match on final user text, 4-marker budget, thinking block handling, and highlights the isolated divergence on unmarked tool-result turns.

2. **Core Claude Cache Regression Suite**:
   - Command:
     ```sh
     cd tests && timeout 300 node node_modules/vitest/vitest.mjs run \
       unit/claude-cache-ttl.test.js unit/claude-cache-control.test.js \
       unit/claude-cache-ttl-order.test.js unit/claude-cache-budget-single-object.test.js \
       unit/omni-claude-outbound-tool-result-cache-markers.test.js \
       unit/thinking-suffix-chatcore.test.js --maxWorkers=2
     ```
   - Result: **6 test files passed, 85 tests passed, 0 failures** in 10.98s.

3. **Static and Hygiene Checks**:
   - `git diff --check`: exit 0.
   - Zero product code, test files, UI components, or configuration files were modified.
