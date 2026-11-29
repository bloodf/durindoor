# Three-state model visibility routing scope: OmniRoute #21433

## Source and scope

- Requested source: [OmniRoute #21433](https://github.com/cheaper-inference/OmniRoute/pull/21433).
- Exact source commit: `51315bea24c743dea91f604a5b74828ddedbcea1`, `test: cover the three-state visibility rule end to end`.
- Upstream commit range: `44812b66fdff29f958a0cb721a9c173c333224b7..51315bea24c743dea91f604a5b74828ddedbcea1` (5 commits):
  - `68702110f21d82d4f88d74cd72a49fb7c4ec07ad`: `feat(db): persist three-state model visibility with provider default`
  - `78cbbc6dfaa8d9375c52e822a974618455c62f44`: `feat(routing): gate combos_only models on direct calls and auto/* pools`
  - `cfd853f7b08b1ba16e445d5c6edb55aeac7545c6`: `feat(api): expose three-state visibility on the models catalog and provider-models`
  - `d53b89874fd832a9ec59bc30c5ec37a02dc5f3aa`: `feat(dashboard): three-state visibility controls for providers and models`
  - `51315bea24c743dea91f604a5b74828ddedbcea1`: `test: cover the three-state visibility rule end to end`
- Upstream changed files:
  - Implementation:
    - `src/shared/utils/modelVisibility.ts`
    - `src/shared/utils/providerCombosOnly.ts`
    - `src/lib/db/models/visibility.ts`
    - `src/lib/db/models.ts`
    - `src/lib/db/models/compat.ts`
    - `src/lib/db/settings.ts`
    - `src/shared/validation/settingsSchemas.ts`
    - `open-sse/services/autoCombo/combosOnlyFilter.ts`
    - `open-sse/services/autoCombo/virtualFactory.ts`
    - `open-sse/services/combo/decisionTrace.ts`
    - `src/lib/combos/builderOptions.ts`
    - `src/lib/hiddenChatModels.ts`
    - `src/lib/hiddenModelLookup.ts`
    - `src/sse/handlers/chat.ts`
    - `src/sse/handlers/chat/hiddenModelGate.ts`
    - `src/sse/handlers/chat/resolvedModelPolicy.ts`
    - `src/app/api/provider-models/route.ts`
    - `src/app/api/v1/models/catalog.ts`
    - Dashboard UI: 18 files under `src/app/(dashboard)/dashboard/providers/`
  - Tests:
    - `tests/unit/autoCombo/combos-only-filter.test.ts`
    - `tests/unit/hidden-model-gate-combos-only.test.ts`
    - `tests/unit/model-visibility-modes.test.ts`
    - `tests/unit/models-catalog-visibility.test.ts`
    - `tests/unit/provider-models-management-route.test.ts`
- Current DurinDoor HEAD: `ead7e830744e949a619f85158e5e139ce291a270` on branch `orq/tp5znk/model-visibility-routing-scope-a1`.
- Base `origin/main`: `f14f877ec13d6a9c58ed5a7d8f665526f748e76e`.
- Upstream default branch `omniroute-upstream/release/v3.8.55`: `c71f0065a7efe9230ec23b96a12253b050c4d7ad`.

The reviewed upstream commit `51315bea24c743dea91f604a5b74828ddedbcea1` is not an ancestor of `omniroute-upstream/release/v3.8.55`; this report evaluates PR-head parity and defines integration scope without claiming the feature is merged upstream.

## Review lane and active PR overlap check

Bounded query across open DurinDoor PRs identified three active candidates. Metadata and changed scopes were verified:

1. [#2689](https://github.com/bloodf/durindoor/pull/2689) (`feat(providers): expand native media and session routing`, head `96492497944674d5f2da8f8bd9f062185dead112`):
   - Scope: Fal, KIE media, Haiper, Leonardo, Veo media routing, session routing, and connection-scoped accounting.
   - Overlap: None. Does not touch catalog exposure, model visibility, or gating.
2. [#2677](https://github.com/bloodf/durindoor/pull/2677) (`port(omniroute): include OpenRouter decision models`, head `cd4f8b003da76bdcc2efc28f096be15ac32fb640`):
   - Scope: Secondary catalog synchronization for OpenRouter decision models, deadline budget, kind mapping.
   - Overlap: None. Does not touch model visibility flags, exposure lists, or direct call gating.
3. [#2688](https://github.com/bloodf/durindoor/pull/2688) (`refactor: architecture review part 2 for streams, executors and catalogs`, head `a464d0c2afdf2e3868e71977eda29f62eb93924c`):
   - Scope: `streamQuirks.js`, `WebSessionExecutor`, unified dashboard HTTP client, per-provider constants, quota fetchers, flaky test condition waits.
   - Overlap: Touches catalog readers in dashboard, but does not add or alter model visibility modes, database models visibility persistence, or dispatch gates.

Conclusion: No open PR or active review lane claims three-state model visibility routing. No GitHub writes were performed.

## Local architecture trace and observed behavior

Local codebase symbols and paths were analyzed using CodeGraph 1.6.2 queries followed by targeted file inspections. All cited local paths exist in the current worktree.

### 1. Existing exposure lists (`modelVisibilityAllowlist` / `modelVisibilityDenylist`)

- Local file: [`src/shared/utils/modelExposureList.js`](file:///home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-model-visibi-d45acc8db0de89e4/src/shared/utils/modelExposureList.js#L1-L115)
  - `isModelExposureAllowed(provider, modelId, settings, extraForms)` (lines 82–91):
    - Normalizes `settings.modelVisibilityDenylist` and `settings.modelVisibilityAllowlist`.
    - Evaluates literal and glob patterns against candidate list: `[modelId, ...providerForms(provider).map(p => `${p}/${modelId}`)]`.
    - Denylist takes strict precedence: if any pattern matches denylist, returns `false`.
    - If allowlist is empty, allowed; otherwise must match allowlist pattern.
    - If both lists are empty, returns `true` (default open).
  - `filterExposedModels(modelStrs, settings, extraForms)` (lines 102–114):
    - Filters array of `"provider/model"` strings.
    - Fails open on unparseable entries (no slash -> kept).
- Local file: [`src/lib/settings/settingsSchema.js`](file:///home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-model-visibi-d45acc8db0de89e4/src/lib/settings/settingsSchema.js#L26-L27)
  - Lines 26–27: `modelVisibilityAllowlist: []`, `modelVisibilityDenylist: []` default values.
  - Line 318: Included in exported setting keys list.
- Local file: [`src/app/api/settings/route.js`](file:///home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-model-visibi-d45acc8db0de89e4/src/app/api/settings/route.js#L346-L353)
  - Validates `modelVisibilityAllowlist` and `modelVisibilityDenylist` on `PATCH /api/settings`: ensures array of strings, trims and deduplicates entries.
- Local file: [`src/app/(dashboard)/dashboard/profile/page.js`](file:///home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-model-visibi-d45acc8db0de89e4/src/app/(dashboard)/dashboard/profile/page.js#L537-L558)
  - Lines 537–558, 1048–1063: Operator profile UI textareas for allowlist and denylist.

### 2. Consumers of existing exposure lists

- Catalog listing:
  - Local file: [`src/shared/models/modelListCore.js`](file:///home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-model-visibi-d45acc8db0de89e4/src/shared/models/modelListCore.js#L1021-L1033)
  - Lines 1027–1033: Filters models for `GET /v1/models`.
  - Condition: `if (model.owned_by !== "combo" && model.id.includes("/"))`.
  - Check: `if (!isModelExposureAllowed(provider, modelId, settings, (p) => aliasToProviderId[p])) continue;`.
  - Named combos are explicitly exempt (line 1024).
- Auto-combos candidate pool:
  - Local file: [`src/sse/services/model.js`](file:///home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-model-visibi-d45acc8db0de89e4/src/sse/services/model.js#L488-L502)
  - `getComboModels(modelStr, hidePaidModels, exposureSettings)`:
  - For `isAutoComboId(modelStr)`: resolves candidate pool and passes it through `filterExposedModels(..., exposureSettings)`.
  - For saved combos (`getComboWithSuffixFallback`): does NOT call `filterExposedModels`. Saved combos bypass exposure lists entirely.
- Direct request dispatch:
  - Direct calls to `POST /v1/chat/completions` do NOT check `isModelExposureAllowed`. A model omitted from `/v1/models` by `modelVisibilityDenylist` can still be called directly if not disabled by `disabledModels` or blocked by API-key policy.

### 3. Existing disabled models system (`disabledModels`)

- Local files:
  - [`src/lib/db/repos/disabledModelsRepo.js`](file:///home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-model-visibi-d45acc8db0de89e4/src/lib/db/repos/disabledModelsRepo.js#L1-L35)
  - [`src/lib/disabledModelsDb.js`](file:///home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-model-visibi-d45acc8db0de89e4/src/lib/disabledModelsDb.js#L1-L5)
  - [`src/app/api/models/disabled/route.js`](file:///home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-model-visibi-d45acc8db0de89e4/src/app/api/models/disabled/route.js#L1-L55)
  - [`src/sse/services/disabledModelGate.js`](file:///home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-model-visibi-d45acc8db0de89e4/src/sse/services/disabledModelGate.js#L1-L40)
- Mechanism:
  - Binary disable per provider: `GET /api/models/disabled`, `POST /api/models/disabled` (adds model IDs), `DELETE /api/models/disabled` (enables model IDs).
  - Stored in SQLite table `kv` under `scope = 'disabledModels'` keyed by `providerAlias`.
  - Dispatch check: [`src/sse/services/auth.js`](file:///home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-model-visibi-d45acc8db0de89e4/src/sse/services/auth.js#L309-L317):
    - Calls `isProviderModelDisabled(provider, model)`.
    - If disabled: returns 403 error `{ allRateLimited: true, modelDisabled: true, lastErrorCode: 403, lastError: "Model '...' is disabled. Enable it in the dashboard to use it." }`.
    - This check runs in `acquireProviderAccount` during single model chat execution, which means it blocks both direct requests AND combo execution attempts when a member model is disabled.

### 4. API key policy boundaries

- Local file: [`src/sse/services/apiKeyPolicy.js`](file:///home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-model-visibi-d45acc8db0de89e4/src/sse/services/apiKeyPolicy.js#L20-L37)
  - `enforceApiKeyModelPolicy`: enforces `allowedModels` and `modelAccess` rules per key.
  - Returns 403 `Model '...' not allowed for this API key`.
  - Enforced in `admitRequest` ([`src/sse/handlers/chat/singleModel/admission.js`](file:///home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-model-visibi-d45acc8db0de89e4/src/sse/handlers/chat/singleModel/admission.js#L167)) against resolved concrete `${provider}/${model}`.

---

## Target upstream semantics (OmniRoute #21433)

OmniRoute #21433 introduces a unified three-state model visibility architecture:

### 1. Three visibility states

- `visible`:
  - Advertised in `/v1/models`.
  - Callable directly via `/v1/chat/completions`.
  - Eligible as target in stored combos and auto combos.
- `combos_only`:
  - Excluded from `/v1/models` and `/v1/models/{id}`.
  - Blocked on direct call: returns 404 `model_not_found`.
  - Excluded from `auto/*` virtual combo candidate pool (`combosOnlyFilter`).
  - Gated as direct use if reached via `auto/*` context.
  - Dispatchable when invoked as a step of a stored/saved combo.
  - Visible and selectable in combo builder UI.
- `hidden`:
  - Excluded everywhere: `/v1/models`, direct calls (404), auto combos, and stored combos (404).

### 2. Precedence and inheritance rules

Resolution precedence for a given model and modality:
1. Model explicit modality override: `visibilityModalities[modality]`.
2. Model explicit global override: `visibilityMode`.
3. Legacy modality flag: `hiddenModalities[modality]` (`true` -> `hidden`, `false` -> `visible`).
4. Legacy global flag: `isHidden` (`true` -> `hidden`, `false` -> `visible`).
5. Provider-level default: `settings.combosOnlyProviders` (if provider in set -> `combos_only`).
6. Default fallback: `visible`.

### 3. Storage and legacy mirroring

- Persistence:
  - Stored on model metadata objects (in `modelCompatOverrides` or custom model records).
  - Explicit `hidden` mirrors into `isHidden = true` for legacy reader compatibility.
  - Explicit `combos_only` or `visible` deletes `isHidden` rather than setting `false`, preventing false positive legacy hides.
- Provider default:
  - `settings.combosOnlyProviders`: array/set of provider IDs, aliases, or node prefixes.
  - Normalization handles aliases and node prefixes bidirectionally.

### 4. Dispatch gating (`hiddenModelGate`)

- Scope tracking:
  - `isCombo: boolean` (indicates whether current single model chat is a step of a stored combo).
  - `contextModel: string | null` (the requested top-level model name).
- Rule:
  - If `isCombo === true` AND `contextModel` does not start with `auto/`:
    - Evaluated as fixed combo execution.
    - Only `isHiddenInCombo` (mode `hidden`) is blocked with 404 `model_not_found`.
    - `combos_only` models pass.
  - If direct call OR `contextModel` starts with `auto/`:
    - Evaluated as direct use.
    - `isBlockedFromDirectUse` (mode `hidden` OR `combos_only`) is blocked with 404 `model_not_found`.

---

## Precise remaining gaps and current presence

| Area | Upstream OmniRoute #21433 | Current DurinDoor | Gap / Status |
|---|---|---|---|
| Visibility modes | `visible`, `combos_only`, `hidden` defined in `src/shared/utils/modelVisibility.ts` | Only binary `modelVisibilityAllowlist`/`Denylist` and binary `disabledModels` | **MISSING**: No three-state normalization, precedence resolver, or predicate helpers |
| Provider default | `settings.combosOnlyProviders` in `src/shared/utils/providerCombosOnly.ts` | Not defined | **MISSING**: No provider-level combos-only default in settings schema or validation |
| Persistence layer | Stored on `modelCompatOverrides` & `customModels` in SQLite `key_value` | DurinDoor uses SQLite `kv` table (`disabledModels`, `customModels`) | **GAP**: DurinDoor has no `modelCompatOverrides` repo; requires adapter to DurinDoor's DB structure |
| Gating on direct dispatch | `withHiddenModelGate` in `src/sse/handlers/chat/hiddenModelGate.ts` returning 404 | `auth.js:309` checks `isProviderModelDisabled` returning 403; no exposure/visibility check | **MISSING**: Direct calls do not enforce 404 on `combos_only` or `hidden` models |
| Combo execution allowance | Stored combos allow `combos_only` targets; 404s only on `hidden` | `isProviderModelDisabled` blocks both combos and direct calls (403) | **GAP**: No distinction between direct call and stored combo dispatch |
| Virtual `auto/*` pool filter | `filterCombosOnlyCandidates` in `open-sse/services/autoCombo/combosOnlyFilter.ts` | `src/sse/services/model.js` filters `auto/*` using `modelExposureList.js` | **GAP**: Auto-combos do not filter `combos_only` models; bidirectional alias group resolution missing |
| Public catalog (`/v1/models`) | Drops `combos_only` and `hidden`; combo entries still list `combos_only` targets | Uses `isModelExposureAllowed` (allow/deny lists); does not know `combos_only` | **GAP**: `combos_only` models are not hidden from `/v1/models` unless added to denylist |
| Management API | `PATCH /api/provider-models` with `visibilityMode`; `GET` returns 3-state buckets | `GET/POST/DELETE /api/models/disabled` binary IDs | **GAP**: No 3-state management route |
| Dashboard UI | Provider detail combos-only card, 3-state model row toggles, provider card badge | Basic toggle for disabled models and profile textarea for allow/deny | **GAP**: UI controls missing (deferred from routing core) |

---

## Minimal serialized implementation units and owned files

To implement without disrupting active lanes or destabilizing existing routing, work must be split into minimal serialized units:

### Unit 1: Shared Core & Settings Persistence
- Purpose: Pure resolution logic, provider default resolution, and settings persistence.
- Owned files:
  - `src/shared/utils/modelVisibility.js` (pure three-state precedence and predicates: `resolveExplicitVisibility`, `resolveEffectiveVisibility`, `isBlockedFromDirectUse`, `isHiddenForModality`).
  - `src/shared/utils/providerCombosOnly.js` (normalize and check `settings.combosOnlyProviders` with bidirectional alias support).
  - `src/lib/settings/settingsSchema.js` (add `combosOnlyProviders: []` default).
  - `src/app/api/settings/route.js` (validate `combosOnlyProviders` as string array).
  - `src/lib/db/repos/modelVisibilityRepo.js` (or extension in `src/lib/db/` to persist and load model visibility flags).
- Non-owned: No gateway, translator, or executor files.

### Unit 2: Routing Dispatch Gate & Auto-Combo Pool Filter
- Purpose: Enforce 404 on direct calls to `combos_only`/`hidden` models, preserve combo dispatch for `combos_only`, and exclude `combos_only` from `auto/*`.
- Owned files:
  - `open-sse/services/autoCombo/combosOnlyFilter.js` (pure filter dropping `combos_only` candidates with alias expansion).
  - `src/sse/services/hiddenModelLookup.js` (in-memory lookup snapshot built from DB visibility map and provider nodes).
  - `src/sse/handlers/chat/hiddenModelGate.js` (dispatch gate checking `isCombo` scope vs `isBlockedFromDirectUse`/`isHiddenInCombo`).
  - `src/sse/handlers/chat/singleModel.js` and `src/sse/handlers/chat/combo.js` (wire scope `isCombo` and gate into dispatch flow).
- Non-owned: No UI or catalog builder changes.

### Unit 3: Catalog Listing & Provider Models Management API
- Purpose: Filter `/v1/models` for direct use while retaining combo target transparency; provide operator API for three-state updates.
- Owned files:
  - `src/shared/models/modelListCore.js` (apply `isBlockedFromDirectUse` to individual models while retaining targets for combo metadata).
  - `src/app/api/provider-models/route.js` (or adapter route supporting `visibilityMode` PATCH and GET bucket hydration).

### Unit 4 (Separate / Deferred): Dashboard UI
- Purpose: Visual controls on provider detail page and provider cards.
- Owned files: Dashboard React components under `src/app/(dashboard)/dashboard/providers/`.

---

## Literal behavior test inventory

Implementation must provide focused Vitest suites covering the following exact behaviors:

1. `tests/unit/model-visibility-modes.test.js`:
   - Precedence: `visibilityModalities[chat]` overrides `visibilityMode`.
   - Modality independence: setting `hidden` for `chat` does not hide `image` modality for same model ID.
   - Legacy compatibility: `isHidden: true` resolves to `hidden`; `isHidden: false` resolves to `visible`.
   - Provider default inheritance: when no explicit row flags exist, a provider in `settings.combosOnlyProviders` resolves to `combos_only`.
   - Positive exception: an explicit `visible` override on a model overrides `combosOnlyProviders`.
   - Fallback: unconfigured model on unconfigured provider resolves to `visible`.
   - Write semantics: setting `hidden` writes `isHidden = true`; setting `combos_only` or `visible` deletes `isHidden`.

2. `tests/unit/hidden-model-gate-combos-only.test.js`:
   - Direct call to model with `combos_only` returns 404 `model_not_found`.
   - Direct call to model with `hidden` returns 404 `model_not_found`.
   - Direct call to model on provider in `combosOnlyProviders` returns 404 `model_not_found`.
   - Direct call to model with explicit `visible` on provider in `combosOnlyProviders` succeeds (admitted).
   - Stored combo dispatching `combos_only` model succeeds (not blocked by gate).
   - Stored combo dispatching `hidden` model returns 404 `model_not_found`.
   - Virtual `auto/<family>` combo dispatching `combos_only` target is treated as direct use and rejected with 404.

3. `tests/unit/combos-only-filter.test.js`:
   - Candidate pool for `auto/*` excludes models with explicit `combos_only`.
   - Candidate pool excludes models on providers in `combosOnlyProviders` unless explicitly `visible`.
   - Bidirectional alias matching: candidate addressed as `cx/gpt-5` is filtered when `codex` is in `combosOnlyProviders`; candidate addressed as `codex/gpt-5` is filtered when alias `cx` is marked.
   - Node prefix matching: candidate addressed as `node-1` or with custom node prefix is correctly resolved against provider alias group.
   - Identity preservation: returns same array reference when no candidates are filtered.

4. `tests/unit/models-catalog-visibility.test.js`:
   - Public `GET /v1/models` omits models with `combos_only` or `hidden`.
   - Public `GET /v1/models` includes models with explicit `visible` on a combos-only provider.
   - Combo entries in `GET /v1/models` retain `combos_only` models in their resolved targets metadata, but omit `hidden` targets.

---

## Compatibility and migration decisions for orchestrator / orq ask

These decisions must NOT be guessed; they require explicit operator / orchestrator direction:

1. **Relationship between `modelExposureList` (`modelVisibilityAllowlist`/`Denylist`) and three-state `visibilityMode`**:
   - *Issue*: DurinDoor currently has `modelVisibilityAllowlist` and `modelVisibilityDenylist` (globs configured in profile). Upstream #21433 introduces `visibilityMode` (`visible`, `combos_only`, `hidden`) and `combosOnlyProviders`.
   - *Question for Orq*: Does `modelVisibilityDenylist` maintain strict veto over `visibilityMode: "visible"`? (Recommended: Yes; security denylist invariant must never be bypassed by model-level settings). Should `modelExposureList` remain a secondary layer on top of three-state visibility, or should `visibilityMode: "hidden"` map into the same denial abstraction?
2. **Persistence schema in DurinDoor**:
   - *Issue*: Upstream OmniRoute stores model overrides in a `key_value` SQLite table under namespace `modelCompatOverrides` as a serialized JSON array per provider. DurinDoor uses SQLite `kv` table with scopes like `disabledModels`, `settings`, etc., and does not currently maintain `modelCompatOverrides`.
   - *Question for Orq*: Should DurinDoor introduce `kv(scope = 'modelVisibility', key = provider, value = json)` or adopt `kv(scope = 'modelCompatOverrides', key = provider, value = json)` matching upstream OmniRoute?
3. **Coexistence with legacy `disabledModels`**:
   - *Issue*: DurinDoor currently has `GET/POST/DELETE /api/models/disabled` used by `VisibleModelsModal.js` which returns 403 on dispatch (`auth.js:309`). Upstream #21433 uses `visibilityMode: "hidden"` which returns 404 `model_not_found`.
   - *Question for Orq*: Should `disabledModels` be deprecated and migrated to `visibilityMode = 'hidden'`, or should `disabledModels` remain as a legacy binary toggle that maps to `hidden`?
4. **Endpoint contract for management API**:
   - *Issue*: Upstream introduces `PATCH /api/provider-models` with `{ provider, model, visibilityMode }`. DurinDoor's dashboard uses `/api/models/disabled`.
   - *Question for Orq*: Should DurinDoor add the new `/api/provider-models` endpoint while retaining `/api/models/disabled` as a backward-compatible shim, or keep the existing API and extend it with a `mode` parameter?
5. **Scope of first implementation PR**:
   - *Issue*: Full upstream commit touches 18 dashboard UI files in addition to routing, db, and catalog.
   - *Question for Orq*: Should Unit 1 (Core & Persistence) and Unit 2 (Routing & Auto-combos) be shipped as headless/API-only first, deferring dashboard UI to a subsequent unit?
