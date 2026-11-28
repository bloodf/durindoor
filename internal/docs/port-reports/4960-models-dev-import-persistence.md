# Selected models.dev import and readback

Backend work for frozen #4960, base `87a74e1bda3677193c6f71a7e2100c90311f0689`, head `868f9140d32d45bdb0f17ad462a0c2d93857aaa4`. Normalization/providerMap are the native `50572c31fc55a62e2afe1ed178df5ccfeda14d65` API. Decision 16 was read in full. Immutable raw routes were compared; no live catalog or provider prices were verified.

## Client contract

All handlers call canonical management authorization before work. The existing outer default session gate remains stricter for `/api/models-dev`: use a dashboard session, CLI token or the existing trusted local open-dashboard policy. Application API keys alone do not pass that outer gate. No auth policy file was changed. Mutations also require `canManageAccessConfig`. No startup fetch or account is required. Only the fixed public `https://models.dev/api.json` source is fetched. Server outbound proxy settings are selected per download, redirects are refused, a configured proxy fails closed, and responses are limited to 16 MiB with a five-second deadline. The bounded process cache lasts 24 hours. Failed forced refresh returns 502 and retains the previous snapshot; a stale list fallback reports `stale: true`. Shared metadata's capability-only cache cannot retain pricing, so this fetch uses the same bounded-response helper and capability normalization without replacing that cache.

- `GET /api/models-dev` returns `{ fetchedAt, stale, providers: [{ id, name, modelCount }] }`.
- `GET /api/models-dev?provider=<gateway id or alias>` returns `{ fetchedAt, stale, provider, modelsDevId, providerName, models }`. `models` is keyed by normalized ID, with `{ id, name, family, releaseDate, lastUpdated, caps, pricing }`. Missing pricing is null; zero is known zero. Prices are USD per million tokens. Existing compatible node IDs/prefixes resolve server-side to OpenAI or Anthropic metadata sources.
- `POST /api/models-dev/refresh` accepts no body/query and returns `{ success: true, fetchedAt, providerCount }`. Failure is 502, never a false refresh success.
- `POST /api/models-dev/import` accepts `{ provider, ids: ["selected-id"], targets?: ["pricing", "caps"] }`. Defaults import both targets. Selection is mandatory, limited to 500 IDs, and every ID/target/provider must validate before writes. Unknown keys, client URLs/proxy/source/credentials are rejected. Returns `{ success: true, provider, modelsDevId, fetchedAt, stale, caps?: { imported }, pricing?: { imported } }`. Counts identify selected records with available values, not changed fields.
- `POST /api/models/custom/bulk` accepts `{ providerAlias, type?: "llm", ids: [...] }` and returns `{ success: true, added, skipped }`. This is the only new membership path. Existing rows are skipped. Supported types match the frozen bulk API. Invalid bodies return 400, oversized bodies 413, unauthorized calls 401, unmapped source providers 404.

Import only enriches existing roster entries. The override repository stores imported capabilities under `modelsDev`, pricing remains in the existing pricing authority, and both writes share one synchronous adapter transaction. Reimport merges only selected supplied keys, preserves missing optional metadata, outer metadata and unrelated models. Manual custom capability keys win. Existing manual prices win; imported rates update on reimport only while untouched. Explicit pricing updates clear imported ownership for their fields. No schema, catalog admission rule or capabilities.js change was added. `/api/models` retains its static/synced roster and overlays imported caps on that roster. Custom-only rows remain in the distinct custom store and shared public-list roster. Request metadata and shared public list readers apply imported caps without expanding membership.

## Smallest UI integration

The existing ModelsCard/batch UI writer should load the provider endpoint, keep a selected-ID set, show fetchedAt/stale and the synthetic catalog price units, then post those IDs to import for chosen targets. Adding models requires a separate explicit action posting the same IDs to custom/bulk before refreshing canonical model readers. Refresh posts an empty body. Show 400/401/404/413/502 errors and retain current UI state after failure. No UI, story or inventory file was edited. UI demonstration remains required; this is not whole-head #4960 completion.

## Evidence

First mandatory anti-slop run passed at the starting head, zero diagnostics across 3517 files. Private evidence directory is `/var/tmp/dd4960.mCwX9E`. Focused runtime evidence is recorded below after execution. Tests use literal synthetic prices and mocked HTTP, real private SQLite handlers/repositories, reopen and shared public readers. No live-price or financial claim is made.

First focused command at head `b52abf2bad787ee9f20afd49b7907021ef20679a` exited 1, 6 passed and 2 failed. Evidence: `/var/tmp/dd4960.mCwX9E/tests.log` and `tests.exit`. Assertions: provider-node fixture violated required createdAt; `loadCustomCapabilities` returned undefined contextWindow instead of 64000. The fixture now supplies timestamps. The reader now includes imported metadata in its existing enrichment condition while retaining its custom/registry membership requirement. No baseline, suppression or selector changed.

Additional provenance assertions exposed a fixture expectation error: `verified.log`/`verified.exit`, same starting SHA, command exited 1 with 10 passed/1 failed. The unknown synthetic model has no maxInput and no maxInput source entry; it does not carry a default provenance label. The assertion now explicitly requires both to remain undefined, while imported context and manual output retain their exact custom source labels. No production capability table, baseline or selector changed.

## Current UI handoff locations

In `src/app/(dashboard)/dashboard/providers/components/ModelsCard.js`, keep the existing `providerId`, `providerAlias`, `effectiveType`, `fetchData` and `customModelChanged` event. The smallest integration changes are:

1. Add catalog rows, freshness/error state and a selected-ID set beside `customModels` state in `ModelsCard`. Load `/api/models-dev?provider=${encodeURIComponent(providerId)}` only when the metadata picker opens.
2. Add an import handler next to `handleAddCustomModel` that posts `{ provider: providerId, ids: [...selectedIds], targets }` to `/api/models-dev/import`. Read the JSON error before updating UI state. On success reload canonical model metadata.
3. Add an explicit selection handler there that posts `{ providerAlias, type: effectiveType, ids: [...selectedIds] }` to `/api/models/custom/bulk`. On success use the existing `await fetchData()` and `window.dispatchEvent(new CustomEvent("customModelChanged"))` refresh sequence. Metadata import never calls this handler implicitly.
4. Add an empty-body refresh POST, then reload provider metadata. Reuse the active batch UI's selected IDs rather than introducing another selection authority. Keep the existing single-model add/delete and test controls.

These are integration instructions for the active UI writer, not UI changes or UI acceptance evidence.

Final focused evidence: `timeout 295 pnpm run lint:anti-slop` passed with zero diagnostics across 3517 files, followed by `cd tests && timeout 295 node node_modules/vitest/vitest.mjs run unit/models-dev-import-api-4960.test.js unit/models-dev-persistence-4960.test.js unit/models-dev-readback-4960.test.js --maxWorkers=2`, 3 files and 11 tests passed, exit 0. Raw logs and status: `/var/tmp/dd4960.mCwX9E/provenance-fixed.log` and `provenance-fixed.exit`. Commands used env -i and private HOME/DATA_DIR/TMPDIR/cache. Tests used real better-sqlite3 adapters and literal synthetic fixtures. Functional HTTP was mocked; immutable upstream raw files were fetched for comparison. The pnpm wrapper also performed dependency setup/package-registry checks on the initial run. Test dependencies reuse the existing parent installation through an ignored local symlink. `git diff --check` passed. The generated anti-slop bundle was restored to its tracked bytes. No full suite, build, browser, server, Docker, account, provider, host settings, production data, PR or push was used.

## Retained gate correction

The orchestrator retained-check at `92d0d2211a74edefa727997eadd6748d28227f9b` exited 1. Source log: `/var/tmp/dd-orq.cg5CMk/tmp/orq-unit-output.log`. Its failing assertions were `model-metadata-resolution.test.js` custom-only admission, six `openrouter-catalog.test.js` fake-timer/deadline cases, and `review-r-settings-complete.test.js` missing `passkeyMode` schema coverage. No full inventory was repeated by this worker.

The dashboard's established roster intentionally excludes custom-only rows. The earlier addition of those rows was incorrect and has been removed. The owned readback fixture now imports literal synthetic values for an existing static `gpt-4o` row to exercise `/api/models`, and uses its separately selected synthetic model to exercise public/custom/chat readback. Legacy roster assertions stay unchanged.

Imported metadata reads now use the initialized adapter through `getAdapterSync`; they never start SQLite initialization or migrations merely to enrich a list. The request snapshot waits for its existing canonical store reads before reading imported metadata. The max-output resolver reads its existing manual override authority first. This preserves first-read/reopen correctness while removing the new asynchronous initialization that stalled OpenRouter's fake timers. The existing OpenRouter and dashboard regression files are checked directly, without changing their selectors or assertions.

The `passkeyMode` schema failure is outside the allowed paths and predates this implementation: both `src/lib/auth/passkeyMode.js` and `src/lib/settings/settingsSchema.js` have identical Git objects at starting parent `b52abf2bad787ee9f20afd49b7907021ef20679a` and rejected head. No auth/settings change, test suppression or baseline entry is included here.

First correction check at rejected head exited 1: 80 passed/1 failed across five files. `/var/tmp/dd4960-retained.mRzoy8/checks.log` and `checks.exit` retain the command output. Both original regression files passed unchanged. The new readback fixture selected the first cross-provider `gpt-4o` row, which belonged to `aiml`, rather than the intended `openai/gpt-4o`; its lookup and unrelated-row comparison now use the full provider/model identity. This is a fixture scoping correction, not a production fallback or selector change.

The next correction check (`fixed.log`/`fixed.exit` in the same private directory) exited 1 with the original regression files still passing. Its sole assertion mismatch was the legitimate new public `openai/gpt-4o` membership selected explicitly by the revised fixture. The public roster assertion now requires exactly the two literal bulk selections, `openai/fixture-a` and `openai/gpt-4o`, in addition to the unchanged original roster. The earlier pre-selection assertion still proves metadata-only import adds no synthetic model.

Final correction evidence: anti-slop passed with zero diagnostics, then all 81 assertions passed across the three owned test files plus unchanged `model-metadata-resolution.test.js` and `openrouter-catalog.test.js`, exit 0. Command: `timeout 295 pnpm run lint:anti-slop && cd tests && timeout 295 node node_modules/vitest/vitest.mjs run unit/models-dev-import-api-4960.test.js unit/models-dev-persistence-4960.test.js unit/models-dev-readback-4960.test.js unit/model-metadata-resolution.test.js unit/openrouter-catalog.test.js --maxWorkers=2`. Raw output/status: `/var/tmp/dd4960-retained.mRzoy8/final.log` and `final.exit`; rejected head recorded in `/var/tmp/dd4960-retained.mRzoy8/head`. The command used env -i and private HOME, DATA_DIR, TMPDIR and cache. `git diff --check` passed; generated lint-bundle bytes were restored. The unrelated inherited passkey schema failure remains for its owning lane, and UI integration remains unimplemented.


## Qualified integration retry, 2026-11-28

Restored the owned changes from `92d0d2211a74edefa727997eadd6748d28227f9b` and
`6728685c9b855fba8ef9e8fcca56a8ab310d6abb` onto private integration base
`8389fb9bfe4360d1a0f7969e4ee5e90f9afb83b9`, which contains the independently
supplied passkey/settings commits `ed198c8818` and `556422405e`.
Product/test files match candidate `6728685` exactly. Restored product head:
`8e7aa7765195f3841478d7a06b4e4d09add51a3f`; no new product patch was needed.

At that head, `timeout 295 pnpm run lint:anti-slop` passed with zero diagnostics
across 3535 files before tests. The initial unchanged Vitest command exited 1
before collection: `MODULE_NOT_FOUND` for `tests/node_modules/vitest/vitest.mjs`.
No assertion ran. Raw evidence: `/var/tmp/dd-orq.4vlQnM/tmp/retry.log`.
The narrow prerequisite repair was `timeout 295 pnpm -C tests install --frozen-lockfile`
(exit 0); no dependency manifest or lockfile changed.

The unchanged retry then exited 0: six files, 83 tests passed:

```sh
cd tests && timeout 295 node node_modules/vitest/vitest.mjs run unit/models-dev-import-api-4960.test.js unit/models-dev-persistence-4960.test.js unit/models-dev-readback-4960.test.js unit/review-r-settings-complete.test.js unit/model-metadata-resolution.test.js unit/openrouter-catalog.test.js --maxWorkers=2
```

Commands used `env -i` with only PATH, LANG, LC_ALL, TZ, CI and private HOME,
DATA_DIR, TMPDIR and XDG_CACHE_HOME under `/var/tmp/dd-orq.4vlQnM`.
Raw evidence: `tmp/anti-slop.log`, `tmp/install-tests.log` and
`tmp/retry-installed.log` beneath that directory. Generated lint bundle bytes
were restored. No full suite, build, browser, server, provider/account access,
settings edit, baseline change, PR or push occurred. UI integration and its
user-facing demonstration remain required; this receipt completes the backend
retry only, not all of frozen #4960.
