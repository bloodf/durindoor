# Verify staged Nous source against the 3363 promotion contract

Scope: read-only audit of the staged Nous work that landed on `main` in #2707 (`dc624113dc5`, `port(upstream): #3363 - stage Nous Research additions`). It checks the landed source against the canonical manifest `internal/docs/port-reports/9router-3363-nous-registration-manifest.json` and the pin in `internal/docs/port-reports/9router-3363-nous.md` (decolua/9router #3363, head `b08f006324ebc5e355a871fb46f8f5bd34f1acce`).

This audit does not depend on the dropped local `9router-nous-provider` implementation. It reads only the landed tree. No production, test, CI or registry file was changed. No provider credentials were used. No live network call was made. Nothing is registered or activated here. Final promotion belongs to auth (`register-auth-06`).

Staging gates for #2707 (stage gate and full CI) do not show that the provider is registered or working against the real provider.

## Evidence classes

- **Source evidence**: read from the landed files at this HEAD and cross-checked with `git grep`.
- **Mocked evidence**: offline unit tests in `tests/unit/port9r-3363-nous-provider.test.js`. Not run in this lane: the worktree has no installed `node_modules` and this audit forbids installs. Their result is therefore **not** evidence here.
- **Live evidence**: none. The manifest records `realProviderValidation: "unverified"`, and nothing in this audit changes that.

## Findings by contract item

### 1. Canonical identity and alias: PASS (source)

- `open-sse/providers/registry/nous-research.js` declares `id: "nous-research"`, `alias: "nous"`, `category: "apikey"`, endpoint `https://inference-api.nousresearch.com/v1/chat/completions`.
- `open-sse/services/nous.js:47-50` exports `NOUS_PROVIDER_ID = "nous-research"` and `NOUS_PROVIDER_ALIAS = "nous"`. It records the source id `nous` only as `NOUS_SOURCE_PROVIDER_ID`.
- `git grep` finds `nous-portal` only in `open-sse/providers/staging/nous.json` (aliases list) and in the test file's `STAGED_ONLY_TOKENS`. It is not registered anywhere in the registry. That matches the manifest's "decide whether to add the source alias" item, which is still open.
- No `registry/nous.js` and no shadow alias exists.
- Open: the manifest's category reconciliation (`apikey` registered vs `freeTier` source) is still pending. The registry keeps `apikey`.

### 2. Fixed host and `runtimeTransport` override refusal: PASS (source)

- `NousExecutor.execute` (`open-sse/services/nous.js:420-422`) strips `credentials.runtimeTransport` through `withoutRuntimeTransport` before calling `super.execute`. It returns the original object unchanged, without mutating it.
- `buildUrl()` (`:424-426`) always returns `NOUS_CHAT_COMPLETIONS_URL`, ignoring any argument.
- `buildHeaders` (`:428-431`) throws when `apiKey` is not well formed, then strips the transport override too.
- `transformRequest` (`:433-436`) strips it again and passes the fixed URL as the last argument.
- Base-class uses of `runtimeTransport` (`open-sse/executors/base.js:508`, `default.js:33, 489, 565, 644, 742, 809, 892`) are all reached only with the stripped credentials, because `NousExecutor` is the only caller path for Nous.
- Not verified: that no other base path reads `credentials.providerSpecificData.baseUrl` for `nous-research`. `default.js:33` and `:892` fall back to `providerSpecificData.baseUrl` when no runtime transport exists. Nous is not in the executor map (`git grep` finds no map entry), and `NousExecutor` overrides `buildUrl`, so the fixed URL wins for the chat path. The manifest's claim that "providerSpecificData.baseUrl ignored" holds for `NousExecutor` only, and that is the only place this executor runs. Auth should confirm the same stripping before promotion if the executor is ever mapped to `nous-research` by the default executor path.
- Mocked only: the exact endpoint and no-redirect behaviour are asserted in the unit test, which was not run here.

### 3. Price validation and free classification: PASS (source)

- `isZeroPrice` (`open-sse/services/nous.js:141-145`) accepts the number `0` (including `-0`, which compares equal to 0) and strings matching `^0+(?:\.0+)?$` after trim. Booleans, arrays, objects, `null`, blanks, hex and exponent strings return false.
- `normalizeNousFreeModels` (`:191-200`) requires both `pricing.prompt` and `pricing.completion` to be zero, text output and `context_length >= 200000`. Missing pricing fails closed, because `pricing?.prompt` is `undefined` and `isZeroPrice` returns false.
- Note: the manifest describes "negative-zero strings fail closed". The code treats the string `"-0"` as not matching the regex, so it fails closed. The numeric `-0` is accepted as zero. This is consistent with a valid zero price.
- Not wired: `normalizeNousFreeModels` has no caller outside `services/nous.js`. The suggested-models `nous-free` filter is not connected (see item 8).

### 4. Selected connection, proxy and key isolation: PASS (source, with one note)

- The catalogue fetch (`fetchNousModels`, `:217-240`) sends no `Authorization` header. It sends only `Accept: application/json`, with `redirect: "error"`, a 10 s timeout and a 4 MiB bounded read. It routes through `proxyAwareFetch(..., proxyOptions)` with the caller's selected connection proxy. A connection key never reaches the public catalogue.
- The executor sends the key only through the inherited `DefaultExecutor` auth path to the fixed chat URL. `buildHeaders` refuses malformed keys.
- `saveNousConnection` (`:306-319`) persists only the record it builds (`provider`, `authType`, `apiKey`, `name`, `testStatus`, `lastError`). It does not copy `providerSpecificData` or any transport field from the input.
- Note: the executor's proxy path is inherited unchanged. This audit read the base path but did not run it.

### 5. Non-billable validation semantics: PASS as designed, with a semantic risk for auth

- `verifyNousApiKey` (`:275-286`) never contacts the network. It runs only `parseNousApiKey` (local checks). A well-formed key returns `{ valid: true, skipped: true, verified: false, status: "saved-unverified" }`. A malformed key returns `valid: false` and is rejected before persist.
- `testNousConnection` (`:293-298`) returns the same shape for a saved connection, and only for `provider === "nous-research"`.
- Risk: `valid: true` is returned for a key that is **not verified**. Any caller that treats `valid` as "key works" will be wrong. Auth must read `verified` and `status`, not `valid`, before reporting success in the add-connection or test-connection flows.
- No inference probe exists in the landed code. The source's `sourceKeyProbe` (`POST chat/completions`) is recorded in the manifest as "NOT ported" and is not present in `services/nous.js`.

### 6. Model IDs, thinking and capability rows: source present, unreconciled

- Seed IDs `nousresearch/hermes-4-70b` and `nousresearch/hermes-4-405b`, with capability rows for both (`:68-85`), match the manifest.
- The registered models are still `Hermes-4-405B` and `Hermes-4-70B`. The manifest's reconciliation item stays open, so saved combos and `nous/<model>` routes are not yet mapped to the source IDs.
- `buildNousChatBody` (`:364-377`) strips every thinking field and writes `reasoning: { enabled: true, effort }` only for reasoning rows. This matches the manifest's thinking section by reading.
- Not wired: `thinkingUnified.js` and `thinkingLevels.js` have no `nous` format. The executor shapes thinking itself, as the manifest's first option allows. The shared tables are unchanged.

### 7. Catalogue fetch and parsing: source present, not wired

- `normalizeNousModels` drops non-object, ID-less and duplicate entries. It drops image or embedding-only entries (non-text output modalities), then sorts `nousresearch/` first with stable order within each group.
- `fetchNousModels` is exported only. No models route calls it.

### 8. Public registry wiring status: NOT WIRED (source)

`git grep` outside `internal/docs` and `tests` finds the following callers of the staged code: none. Specifically:

- The models route (`src/app/api/providers/[id]/models/route.js`) does not call `fetchNousModels` or `normalizeRoutedNousModels`.
- The validate route (`src/app/api/providers/validate/route.js`) does not call `verifyNousApiKey`.
- The saved-connection test route (`src/app/api/providers/[id]/test/testUtils.js`) does not call `testNousConnection`.
- The suggested-models filters (`src/app/api/providers/suggested-models/filters.js`) do not contain a `nous-free` filter.
- The executor map does not include Nous. `NousExecutor` is exported but unused by production code.
- `open-sse/providers/staging/nous.json` is data-only and is not imported by production code.
- `open-sse/providers/registry/index.js` and `AGENT-INDEX.md` are unchanged for Nous.

This matches the manifest: "staged, unregistered, real-provider unverified". Promotion items 2 through 8 in the manifest's `registrationRequirements` remain open.

Existing non-staged Nous behaviour is unchanged: `open-sse/executors/default.js:692` still tags `nous-research` requests with attribution. That code predates this staging.

## Mocked vs live

| Claim | Evidence class | Status |
| --- | --- | --- |
| Canonical id `nous-research`, alias `nous` | Source | Confirmed by reading |
| Fixed host, transport override stripped | Source (read), mocked (unit test, not run) | Confirmed by reading |
| Free classification rules | Source (read), mocked (not run) | Confirmed by reading |
| Key never sent to catalogue or to non-Nous hosts | Source (read), mocked (not run) | Confirmed by reading |
| Local-only key check, `saved-unverified` | Source (read), mocked (not run) | Confirmed by reading |
| Real provider behaviour, catalogue shape, thinking acceptance | None | **Unverified** |
| Models, validate, test and suggested-models wiring | Source (absence) | **Not wired** |

## Verification run in this lane

- Source-only, no installs. The worktree has no installed `node_modules`, so the Vitest suite was not run. Mocked results are not claimed here.
- Commit `dc624113dc5` is an ancestor of this worktree HEAD (`git merge-base --is-ancestor` succeeded).
- Docs check and diff check are listed below in the handoff. Their exact results are recorded in the handoff, not asserted here.

## Open decisions for auth (not actioned here)

1. Whether to register the `nous-portal` alias (check collisions; regenerate baselines through generators).
2. Reconcile model IDs (`Hermes-4-*` vs `nousresearch/hermes-4-*`) so saved combos and `nous/<model>` routes keep resolving.
3. Reconcile category (`apikey` vs `freeTier`).
4. Callers must read `verified` and `status`, not `valid`, from `verifyNousApiKey` and `testNousConnection`.
5. Wire the models, validate, test and suggested-models routes, or record that they stay unwired.
6. Real-provider validation with a disposable key. Until it is done, every Nous behaviour beyond the source and mocks stays unverified.

## Stop conditions

- No promotion, registration or activation was attempted.
- No push, merge, PR or watch.
- Auth owns the final promotion decision.
