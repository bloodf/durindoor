# Provider Delta Intake and Review Corrections, November 27, 2026

Status: COMPLETED intake assessment and review corrections report. Documentation-only update; no product, executor, test, or config code modified. No global parity claim is made.

---

## 1. Executive summary and review corrections post-#2690

### Review corrections on post-#2690 report

The post-#2690 disposition record in [1072-1073-post-2690-dispositions.md](1072-1073-post-2690-dispositions.md) has been corrected in place:

1. **Active merge lock correction**:
   - The current sole active merge lock is review-lane PR [#2670](https://github.com/bloodf/durindoor/pull/2670) (`49486009b98290cfc3079c577e3d73df9e545cdb`: `fix(image): handle cancellation while reading edit responses`), **NOT** PR [#2688](https://github.com/bloodf/durindoor/pull/2688). PR #2688 is an open architectural review branch but does not hold the sole merge lock.
2. **Integration review snapshot labeling**:
   - Commit `29d143ee80e22e70508da63d8253e750b71753dc` is explicitly designated as the **review snapshot HEAD** (at review time), not the current integration HEAD. The current integration HEAD is `a60b8c97ea3a96be8207d580e0f3acad422f7329` (which incorporates documentation commit `03f2b90c1c88eaa7785c817164ec9733b1a61472`).
3. **Exact review findings for snapshot `29d143ee80e22e70508da63d8253e750b71753dc`**:
   - Review verdict: **REQUEST CHANGES** on unit `parity-exclusive-cache-alias` for improper acceptance of negative, string, or fraction `cache_write_tokens` values.
   - Active correction unit: `review-exclusive-catalog-corrections` produced commit `558265a3f01e` (`fix(usage): reject malformed exclusive write aliases`), integrated at `daa5ac93c72a` on integration branch and currently under fresh review.
   - Catalog card gates (e.g., `gates: ["card"]`, `gates: ["telegram"]`) recorded in `open-sse/config/freeModelCatalog.data.js` are informative catalog metadata, not runtime-enforced permission gates.
   - Status remains **UNLANDED**; no claim of landed status is made.
4. **Cancellation implementation status**:
   - Unit `parity-abort-refresh-scope` remains an active bounded unit with background worker `orq/tp5znk/abort-refresh-waits-a1` running. No claim of completed cancellation implementation is made while this worker is running.
5. **Preserved receipts**:
   - PR [#2690](https://github.com/bloodf/durindoor/pull/2690) landed receipt is preserved: independent clean base 76/76 receipt `/var/tmp/dddiag-LeVoMH/out/evidence.json`, sha256 `fbdaeaae7a114f3edd07eb6471122421d0069f54dfe0e3c954c414e9e245ce40` (cross-family APPROVE: 409 targeted / 174 changed / base 29 failures).
   - Supplementary Cortex browser runner timeout on `tests/docs.spec.mjs:535:1 › tunnel packets animate within each track and stop for reduced motion` (`page.goto("/")` timeout on `http://127.0.0.1:44297/`) is preserved as advisory **NOT PASS**.

---

## 2. Upstream diff inspection: OmniRoute #21435 and #21432

Sequential read-only inspection of upstream commits was conducted against the local integrated catalog in [open-sse/config/freeModelCatalog.data.js](../../../open-sse/config/freeModelCatalog.data.js) and [open-sse/config/freeModelCatalog.retired.data.js](../../../open-sse/config/freeModelCatalog.retired.data.js).

### A. OmniRoute PR #21435 (`3bf2bcf3b4ad9c5540d4acbdb6be516b80dfd349`)

- **Title**: `fix(sse): align existing providers with their current free quotas and model lists`
- **Head commit**: `3bf2bcf3b4ad9c5540d4acbdb6be516b80dfd349` (`docs(changelog): add the fragment for #21435`)
- **Key implementation commit**: `30da8386a3d9eda4d431817c7f7637788fa8f5f9`
- **Test commit**: `6ed63d1537cfebc5dc2796b7b1a47d4b44a67ab1`
- **Concrete changes against local catalog**:
  1. **BytePlus (new provider catalog entry)**:
     - Adds 14 BytePlus models with 500,000 creditTokens one-time initial quota (`freeType: "one-time-initial"`, `poolKey: "byteplus"`, `tos: "caution"`, `gates: ["kyc", "new-accounts-only"]`):
       - `dola-seed-2-1-turbo-260628`, `seed-2-0-lite-260428`, `seed-2-0-mini-260428`, `seed-2-0-code-preview-260328`, `seed-2-0-pro-260328`, `deepseek-v4-1-flash-economy-261017`, `deepseek-v4-1-flash-261017`, `deepseek-v4-1-flash-260910`, `deepseek-v4-pro-ga-260813`, `deepseek-v4-flash-ga-260731`, `deepseek-v4-flash-260425`, `deepseek-v4-pro-260425`, `glm-5-3-flash-260828`, `glm-5-2-260617`.
     - Evidence: `public-page https://ai.byteplus.com/ark/region:ap-southeast-1/docs/free-tokens-only-mode (2026-11-27)`.
     - Provider registry additions: `open-sse/config/providers/registry/byteplus/index.ts` and `src/shared/constants/providers/apikey/gateways.ts`.
  2. **Nara (restoration of free model)**:
     - Restores `agnes-2.5-flash` to active free pool: `monthlyTokens: 210000000` (7M/day × 30), `freeType: "recurring-daily"`, `poolKey: "nara-free"`, `gates: ["telegram"]`.
     - Evidence: `api-public https://router.bynara.id/api/plans and https://router.bynara.id/docs (2026-11-27) — Free accounts require Telegram linkage`.
     - Removes `agnes-2.5-flash` from `RETIRED_FREE_ROWS` in `open-sse/config/freeModelCatalog.retired.data.ts`.
     - Re-enables model entry in `open-sse/config/providers/registry/nara/index.ts`.
  3. **OpenRouter (9 free models added)**:
     - Adds 9 active free models to `openrouter-free` with `monthlyTokens: 1200000` (40,000 tokens/day × 30), `freeType: "recurring-daily"`, `tos: "caution"`:
       - `baidu/ernie-5.5-flash-preview:free`
       - `google/gemma-4-26b-a4b-it:free`
       - `liquid/lfm-3-1.7b:free`
       - `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`
       - `nvidia/nemotron-3-ultra-550b-a55b:free`
       - `nvidia/nemotron-3.5-lightning:free`
       - `nvidia/nemotron-3.5-super-vl:free`
       - `particle-ai/particle-1:free`
       - `recursive/flint-v1.0:free`
  4. **xKiro (active model addition & retired model ledger update)**:
     - Adds 20 active models to `xkiro-free` with `monthlyTokens: 15000000` (500k/day × 30), `freeType: "recurring-daily"`, `hardStopGuaranteed: true`, restoring previously dropped Qwen and Cohere identities.
     - Retires 8 `mistralai/*` models to `RETIRED_FREE_ROWS` (`lastListedMonthlyTokens: 15_000_000`, `reason: "id-retired"`, `retiredAt: "2026-11-27"`, evidence: public model list absence):
       - `mistralai/codestral-2508`, `mistralai/devstral-medium`, `mistralai/ministral-14b`, `mistralai/ministral-3b`, `mistralai/ministral-8b`, `mistralai/mistral-large-2512`, `mistralai/mistral-medium-3.5`, `mistralai/mistral-small-2603`.
- **Literal upstream test files**:
  - `tests/unit/free-provider-coverage-e1c.test.ts`
  - `tests/unit/free-provider-coverage.expectations.ts`
  - `tests/unit/free-provider-xkiro.test.ts`
  - `tests/unit/free-catalog-reaudit-2026-11.test.ts`
  - `tests/unit/siliconflow-paid-free-17028.test.ts`
- **Smallest nonduplicate candidate units for DurinDoor**:
  1. `port-omniroute-free-catalog-e1c-byteplus` (pin `30da8386a3d9eda4d431817c7f7637788fa8f5f9`): add BytePlus 14 free models to [open-sse/config/freeModelCatalog.data.js](../../../open-sse/config/freeModelCatalog.data.js) and new registry entry `open-sse/config/providers/registry/byteplus/index.js`.
  2. `port-omniroute-free-catalog-e1c-nara-restore` (pin `30da8386a3d9eda4d431817c7f7637788fa8f5f9`): restore `agnes-2.5-flash` in [open-sse/config/freeModelCatalog.data.js](../../../open-sse/config/freeModelCatalog.data.js), remove from [open-sse/config/freeModelCatalog.retired.data.js](../../../open-sse/config/freeModelCatalog.retired.data.js), update Nara registry.
  3. `port-omniroute-free-catalog-e1c-openrouter` (pin `30da8386a3d9eda4d431817c7f7637788fa8f5f9`): add 9 OpenRouter free models to [open-sse/config/freeModelCatalog.data.js](../../../open-sse/config/freeModelCatalog.data.js).
  4. `port-omniroute-free-catalog-e1c-xkiro-sync` (pin `30da8386a3d9eda4d431817c7f7637788fa8f5f9`): synchronize xKiro active models and append 8 retired Mistral models to [open-sse/config/freeModelCatalog.retired.data.js](../../../open-sse/config/freeModelCatalog.retired.data.js).

---

### B. OmniRoute PR #21432 (`8f2d9f4c37b5f81ad82291dfffaf6e0882ee1946`)

- **Title**: `fix(sse): drop signup credits the providers no longer publish`
- **Head commit**: `8f2d9f4c37b5f81ad82291dfffaf6e0882ee1946` (`Merge branch 'fix/free-catalog-existing-e1b' into fix/free-catalog-existing-e2-signup-credits`)
- **Key implementation commit**: `a521b745ebc1b920bf05b1064d55734bc1a15ee7`
- **Test commit**: `a4ac86be7fda02cbb3e8d2e8b23f2b45e7f1cae5`
- **Concrete changes against local catalog**:
  1. **AI21**: Drops 10,000,000 creditTokens to 0 (`creditTokens: 0`, `gates: ["new-accounts-only"]`) following updated pricing terms.
  2. **DeepInfra**: Drops 1,000,000 creditTokens to 0 across 22 models in `freeModelCatalog.data.ts`.
  3. **Vertex AI**: Drops 300,000,000 creditTokens to 0 (`creditTokens: 0`). Discontinues non-Express models (Claude, DeepSeek, Qwen, GLM on Vertex MaaS); retains only Gemini Express-mode models (`gemini-3.1-pro-preview`, `gemini-3-flash-preview`, `gemini-2.5-pro`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`) with `creditTokens: 0`.
  4. **Scaleway**: Drops expired credit tokens to 0.
  5. **Doubao**: Reconciles active free models (`doubao-1-5-lite-32k-250115`, `doubao-1-5-vision-pro-32k-250115`, `doubao-1-5-pro-32k-250115`), renames DeepSeek ID, and removes 15 stale model rows.
- **Literal upstream test files**:
  - `tests/unit/free-provider-coverage-e2.test.ts`
  - `tests/unit/free-provider-coverage.expectations.ts`
  - `tests/unit/free-catalog-reaudit-2026-11.test.ts`
  - `tests/unit/free-quota-unit-map.test.ts`
  - `tests/unit/provider-free-flags-ended-offers.test.ts`
- **Smallest nonduplicate candidate units for DurinDoor**:
  1. `port-omniroute-free-catalog-e2-drop-stale-credits` (pin `a521b745ebc1b920bf05b1064d55734bc1a15ee7`): update AI21, DeepInfra, Vertex, and Scaleway rows in [open-sse/config/freeModelCatalog.data.js](../../../open-sse/config/freeModelCatalog.data.js) to drop creditTokens to 0.
  2. `port-omniroute-free-catalog-e2-doubao-sync` (pin `a521b745ebc1b920bf05b1064d55734bc1a15ee7`): align Doubao model catalog rows and registry in `open-sse/config/providers/registry/doubao/index.js`.

---

## 3. Head update audit: PR #21426 and PR #21412 vs previous pins

| PR | Previous pin | Observed live head | Substantive catalog delta | Evidence / Verification |
| --- | --- | --- | --- | --- |
| [#21426](https://github.com/cheaper-inference/OmniRoute/pull/21426) | `0e9de9d529554344f3c1dfd6083e8115355476e0` | `df378e84fdbd5f4a6a4dad2da210f70f0110c21b` | **ZERO DELTA (UNCHANGED)** | `git diff 0e9de9d5..df378e84 -- open-sse/config/freeModelCatalog.data.ts open-sse/config/freeModelCatalog.retired.data.ts` is empty. Intermediate commits are merge-train syncs (`release/v3.8.55` merge train up to PR #21360). |
| [#21412](https://github.com/cheaper-inference/OmniRoute/pull/21412) | `69316eceb73f4192d237e8c323ba1277ceeb57bf` | `ab0046f2ba9f78c4aff88d22c1d27b186860f41b` | **ZERO DELTA (UNCHANGED)** | `git diff 69316ece..ab0046f2 -- open-sse/config/freeModelCatalog.data.ts` is empty. Single commit is `Merge remote-tracking branch 'origin/release/v3.8.55' into fix/free-catalog-existing-e1a`. |

**Conclusion**: The recurring allowance port completed in DurinDoor commit `550402d4d7195a7264618da3236b6eca96adb776` (`port(omniroute): add sourced recurring provider allowances`) remains completely accurate, verified, and unaffected by the upstream branch rebases/merge-train syncs.

---

## 4. Scope analysis: OmniRoute #21433 and #21431

Neither source is dismissed by title; both were verified via exact git diffs and commit histories.

### A. OmniRoute PR #21433 (`51315bea24c743dea91f604a5b74828ddedbcea1`)

- **Title**: `feat: three-state model visibility (visible / combos_only / hidden)`
- **Commits**:
  - `68702110f21d`: `feat(db): persist three-state model visibility with provider default`
  - `78cbbc6dfaa8`: `feat(routing): gate combos_only models on direct calls and auto/* pools`
  - `cfd853f7b08b`: `feat(api): expose three-state visibility on the models catalog and provider-models`
  - `d53b89874fd8`: `feat(dashboard): three-state visibility controls for providers and models`
  - `51315bea24c7`: `test: cover the three-state visibility rule end to end`
- **Relevance assessment**:
  - **Provider / Connection relevance**: Directly impacts local dispatch authorization and combo resolution.
    - When visibility is set to `combos_only`: direct user calls (`/v1/chat/completions`, etc.) to `provider/model` return HTTP 404 `model_not_found`, and virtual `auto/*` pools exclude the model. However, fixed/stored combo dispatches (`handleComboChat` -> `isCombo: true`) still admit and route requests to the underlying provider connection.
    - When visibility is set to `hidden`: both direct calls and combo dispatches are rejected with HTTP 404.
    - Does **NOT** alter provider wire protocols, translator formats, upstream credential schemas, or executor HTTP clients.
  - **Disposition**: **CANDIDATE** for subsequent gateway routing and catalog management lane; out of scope for current provider delta intake.

### B. OmniRoute PR #21431 (`a86ed0200c736bc546f310ac703929806528f8ce`)

- **Title**: `fix(middleware): load persisted pre-request hooks at startup and registry init`
- **Commits**:
  - `bd374dba4d66`: `fix(middleware): load persisted pre-request hooks at startup and registry init`
  - `a86ed0200c73`: `fix(middleware): pass partial updates to updateHook on metadata-only PUT`
- **Relevance assessment**:
  - **Provider / Connection relevance**: Pre-request middleware hooks execute arbitrary VM hook code to inspect or mutate request payloads immediately prior to provider dispatch. PR #21431 ensures that hooks persisted in SQLite are loaded at gateway startup via `initPreRequestRegistry()` in `src/instrumentation-node.ts`.
  - **Local repository applicability**: DurinDoor does **NOT** contain OmniRoute's pre-request VM hook infrastructure (`src/lib/middleware/registry.ts` and `src/app/api/middleware/hooks/` do not exist in `bloodf/durindoor`).
  - **Disposition**: **NOT APPLICABLE** due to absent architectural subsystem.

---

## 5. Changed-source scope for OmniRoute PR #21427

OmniRoute PR [#21427](https://github.com/cheaper-inference/OmniRoute/pull/21427) updated head from `af7b59d871fc3ac6ed2f69c410fe5db644eded0f` to `ac29c6493b2f2cb8c01f4a0d5cb8c27aee371aa6`.

- **Commit**: `ac29c6493b2f2cb8c01f4a0d5cb8c27aee371aa6` (`fix(sse): persist proactive refresh on abort and preserve deadline abort reasons`)
- **Diff vs earlier pin (`af7b59d871fc..ac29c6493b2f`)**:
  1. `open-sse/executors/base.ts`:
     - Wraps proactive credential refresh inside `raceClientAbort` such that an aborted client unblocks the caller without upstream dispatch, while the in-flight background token refresh continues to completion and persists the rotated OAuth tokens (`onCredentialsRefreshed`). This prevents token desynchronization on early client disconnect.
  2. `open-sse/handlers/chatCore/streamingResponse.ts`:
     - Reconciles streaming abort and deadline cleanup handling.
  3. `open-sse/utils/clientAbort.ts`:
     - Adds helper `isDeadlineAbortReason(reason: unknown): boolean` (identifying `TimeoutError` and `BodyTimeoutError`).
     - Updates `createClientAbortError` to preserve deadline errors for correct 504 Gateway Timeout mapping.
  4. `open-sse/services/tokenRefresh/circuitBreaker.ts`:
     - Adds guard `if (signal.aborted) return null;` in `refreshWithRetry` before executing deferred microtasks.
  5. `tests/unit/client-abort-refresh-and-quota-hook.test.ts`:
     - Adds tests covering rotated token persistence during background refresh after client abort, preservation of `BodyTimeoutError`, and synchronous passive abort prevention.
- **Handoff note for refresh worker**:
  - The running worker `orq/tp5znk/abort-refresh-waits-a1` owns `parity-abort-refresh-scope`. The worker should incorporate `ac29c6493b2f2cb8c01f4a0d5cb8c27aee371aa6`'s changes (proactive refresh persistence under abort and `BodyTimeoutError` preservation) into its bounded unit. No code edits are made here.

---

## 6. Comprehensive source disposition table

| Source | Head SHA | Category / Disposition | Rationale and scope notes |
| --- | --- | --- | --- |
| OmniRoute [#21435](https://github.com/cheaper-inference/OmniRoute/pull/21435) | `3bf2bcf3b4ad` | **CANDIDATE** | Free catalog alignment: BytePlus (14 models, 500k initial), Nara restore (`agnes-2.5-flash`, 210M/mo), OpenRouter (9 free models), xKiro (20 added, 8 Mistral models retired). |
| OmniRoute [#21432](https://github.com/cheaper-inference/OmniRoute/pull/21432) | `8f2d9f4c37b5` | **CANDIDATE** | Free catalog cleanup: drops stale signup credits to 0 for AI21, DeepInfra, Scaleway, Vertex (retaining Gemini Express only); syncs Doubao. |
| OmniRoute [#21426](https://github.com/cheaper-inference/OmniRoute/pull/21426) | `df378e84fdbd` | **ALREADY PRESENT** | Recurring allowances ported in commit `550402d4d719`. Catalog content identical to earlier pin `0e9de9d5`. |
| OmniRoute [#21412](https://github.com/cheaper-inference/OmniRoute/pull/21412) | `ab0046f2ba9f` | **ALREADY PRESENT** | Recurring allowances ported in commit `550402d4d719`. Catalog content identical to earlier pin `69316ece`. |
| OmniRoute [#21433](https://github.com/cheaper-inference/OmniRoute/pull/21433) | `51315bea24c7` | **CANDIDATE (ROUTING)** | Three-state visibility (`visible` / `combos_only` / `hidden`). Relevant to dispatch authorization; out of scope for provider catalog delta. |
| OmniRoute [#21431](https://github.com/cheaper-inference/OmniRoute/pull/21431) | `a86ed0200c73` | **NOT APPLICABLE** | Pre-request middleware hook startup loader; DurinDoor lacks this hook infrastructure. |
| OmniRoute [#21427](https://github.com/cheaper-inference/OmniRoute/pull/21427) | `ac29c6493b2f` | **ACTIVE BOUNDED UNIT** | Scope updated for active worker `orq/tp5znk/abort-refresh-waits-a1`. Proactive refresh persistence and `BodyTimeoutError` preservation. |
| OmniRoute [#21349](https://github.com/cheaper-inference/OmniRoute/pull/21349) | `b3ea831f1b9a` | **ACTIVE BOUNDED UNIT** | Active worker `orq/tp5znk/unknown-model-inference-404-a1` (`parity-unknown-model-404`). |
| 9router [#5884](https://github.com/decolua/9router/pull/5884) | `d363dd0365d6` | **PENDING BOUNDED UNIT** | Claude prompt-cache conversation TTL (`parity-cache-ttl`). |
| 9router [#5906](https://github.com/decolua/9router/pull/5906) | `409f76233463` | **CLOSED** | Out-of-lane dashboard metrics and spend observability; zero remaining gap. |

---

## 7. Verification and link check

- `test -e open-sse/config/freeModelCatalog.data.js` -> OK
- `test -e open-sse/config/freeModelCatalog.retired.data.js` -> OK
- `test -e open-sse/executors/base.js` -> OK
- `test -e open-sse/services/tokenRefresh.js` -> OK
- `test -e src/sse/handlers/chat/combo.js` -> OK
- `test -e src/sse/handlers/chat/singleModel/resolveModel.js` -> OK
- `test -e tests/unit/port-omniroute-recurring-allowances.test.js` -> OK
- `test -e tests/unit/exclusive-cache-read-alias.test.js` -> OK
- Sibling links ([1072-1073-post-2690-dispositions.md](1072-1073-post-2690-dispositions.md)) resolve within `internal/docs/port-reports/`.
