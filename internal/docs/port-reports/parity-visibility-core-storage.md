# Three-state visibility core and storage

## Source pin and scope

Source: OmniRoute #21433, exact commit `51315bea24c743dea91f604a5b74828ddedbcea1` (`test: cover the three-state visibility rule end to end`). Inspected the actual Git objects for `src/shared/utils/modelVisibility.ts`, `src/shared/utils/providerCombosOnly.ts`, `src/lib/db/models/visibility.ts`, and `src/lib/db/models/compat.ts`, including `applyVisibilityModePatch`. The preceding [routing scope report](parity-model-visibility-routing-scope.md) records the source range and prior architecture investigation. This is PR-head parity, not a claim that the feature merged upstream.

This change implements unit 1 only. It adds pure resolution helpers, explicit storage in DurinDoor's existing KV adapter, the provider setting default, and settings API validation. Gateway enforcement, catalog filtering, `/api/provider-models`, and dashboard controls remain dependent work. UI remains necessary for complete parity.

## Export contract

All paths below are relative to the repository root. Functions returning repository data are asynchronous.

`src/shared/utils/modelVisibility.js` exports:

```js
MODEL_VISIBILITY = { VISIBLE: "visible", COMBOS_ONLY: "combos_only", HIDDEN: "hidden" }
normalizeVisibilityMode(value) // valid mode or null
resolveExplicitVisibility(flags, modality = "chat") // valid mode or null
resolveEffectiveVisibility({ flags, modality = "chat", provider, settings, nodes = [] } = {})
// => { mode: "visible" | "combos_only" | "hidden", source: "model" | "provider" | "default" }
isBlockedFromDirectUse(options) // same options, boolean
isHiddenForModality(options) // same options, boolean
```

`flags` is a source-shaped record, for example:

```js
{
  visibilityMode: "visible",
  visibilityModalities: { chat: "hidden", image: "combos_only" },
  isHidden: false,
  hiddenModalities: { chat: true }
}
```

Resolution precedence is valid modality mode, valid global mode, boolean legacy modality flag, boolean legacy global flag, normalized provider combos-only default, then visible. Invalid mode values are ignored during reads. Only booleans count as legacy flags. A legacy false is an explicit visible choice and defeats provider inheritance.

`isBlockedFromDirectUse` returns true for hidden and combos-only. `isHiddenForModality` returns true only for hidden, so stored combo consumers can use it. Neither helper trusts or accepts a client `isCombo` flag. Later gateway work must derive execution context server-side after alias resolution for every concrete member. Virtual auto combos use direct-use rules.

`src/shared/utils/providerCombosOnly.js` exports:

```js
normalizeCombosOnlyProviders(values, nodes = []) // string[] of unique canonical identities
isProviderCombosOnly(provider, settings, nodes = []) // boolean
canonicalVisibilityProvider(provider, nodes = []) // canonical provider or node id
normalizeVisibilityModelId(provider, modelId, nodes = []) // string
```

`values` accepts an array or Set; malformed entries are ignored. `settings` contains `combosOnlyProviders`. `nodes` is an array of existing provider-node records with `id` and optional `prefix`. Canonical provider resolution reuses `resolveProviderId`. Both `cx` and `codex` match the same identity in either direction. A node prefix and its id also match in either direction. No prefixes are guessed.

`src/lib/db/repos/modelVisibilityRepo.js` exports:

```js
await getProviderModelVisibility(provider) // { [modelId]: sourceShapedFlags }, absent => {}
await getModelVisibility(provider, modelId) // sourceShapedFlags, absent => null
await setProviderModelVisibility(provider, modelIds, patch, { modality } = {})
// => updated provider record map
```

`provider` is a nonempty string, `modelIds` is an array of nonempty strings, and `patch` supplies a valid `visibilityMode` or boolean legacy `isHidden`. An invalid supplied mode throws TypeError even alongside valid `isHidden`. A valid mode wins over the legacy flag. Repository callers must translate validation errors to their API's 400 response. Modality, when supplied, must be a nonempty string.

Examples:

```js
await setProviderModelVisibility("cx", ["codex/gpt-5"], { visibilityMode: "hidden" });
// kv scope=modelVisibility, key=codex
// { "gpt-5": { visibilityMode: "hidden", isHidden: true } }
await setProviderModelVisibility("codex", ["gpt-5"],
  { visibilityMode: "visible" }, { modality: "image" });
// Global mode remains hidden. Only image becomes visible.
await setProviderModelVisibility("openrouter", ["google/gemma"],
  { visibilityMode: "combos_only" });
// Stored key remains "google/gemma", never "gemma".
```

Writes use `makeKv("modelVisibility").update` and its existing transaction. Each provider key is canonical. Only qualifiers that match that same provider identity are stripped. Other slash-separated components are model data. Unrelated models and modality overrides survive concurrent merges. Scoped writes touch only that modality's new and legacy fields; global writes leave scoped fields intact. Hidden mirrors to legacy true; visible and combos-only remove the corresponding legacy flag. Empty legacy maps are removed, matching upstream. Inherited defaults are never materialized as model records.

## Compatibility and validation

`combosOnlyProviders` defaults to `[]`. The settings schema accepts only arrays of strings, and authenticated `/api/settings` PATCH uses the existing array normalization to trim, drop empty entries, and deduplicate. Persisted spellings can retain aliases; resolution canonicalizes both sides. Invalid arrays or non-array values return 400. No default provider list is inferred or migrated.

There is no disabled-model migration. `/api/models/disabled`, exposure allow/deny lists, API-key policy, provider connections, secrets, generated indexes, and gateway behavior are unchanged. Later integration must preserve disable/API-key 403 checks before visibility 404 checks, and keep exposure lists limited to catalog/auto consumers. This commit does not make stored visibility enforceable by itself.

## Evidence

Dependencies were installed with the requested frozen-lockfile, prefer-offline commands for root, CLI, and tests. Runtime checks use a private temporary HOME, DATA_DIR, and cache through an allowlisted environment with no provider or publisher credentials. Each command has a 300-second ceiling and tests use two fork workers. No agents, GitHub writes, host service changes, or force pushes were used.

Focused command, run from `tests/`:

```sh
node node_modules/vitest/vitest.mjs run unit/parity-visibility-core-storage.test.js unit/kvstore-atomic-update.test.js unit/hide-paid-models-settings-persist.test.js unit/review-r-settings-schema.test.js unit/settings-mass-assignment.test.js --maxWorkers=2
```

Result: five files and 50 assertions passed, including all 18 tests in the required new file. The tests use literal expected states and real KV/settings API round trips. They cover precedence, legacy false, invalid legacy types, alias matching in both directions, node prefixes, vendor slashes, unrecognized qualifiers, concurrent model/modality merges, legacy mirroring, no inherited model rows, unchanged disabled state, and settings API 400 responses. The first run exposed a missing timestamp in the node test fixture; the fixture was corrected. A later anti-slop failure identified raw type checks and a conditional spread in new code; these now use existing type helpers and an explicit merge step.

Changed-source ESLint passed. `pnpm run lint:anti-slop` passed with zero diagnostics across 3401 files. Full root `pnpm run lint` passed with exit 0, including ESLint and the anti-slop gate. The lint-generated bundle was restored rather than included in the change. `git diff --check` passed. Runtime logs are private, outside the repository. The full CI inventory, build, and independent review were not run in this bounded unit; no merge eligibility is claimed. The failure baseline is untouched.

## Commit record

Implementation base: `d30f6a27efe69cbd8d321f9880b4efdae61f8be4`. Implementation commit: `f17fc34fc02fd2cc70bb227446361a29fb1255c6`. After that commit, `git status --porcelain` produced no output. This report-only follow-up records that full SHA without requiring a self-referential commit hash. No source or tests changed after the passing final runs.
