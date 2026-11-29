# Provider batch probes, frozen #5246 and #5163

Scoped implementation and native fixtures only. Browser and Storybook acceptance remain pending under the owner's interim prohibition. No live provider, whole-source parity, or full application acceptance claim.

Prior integration head: `b52abf2bad787ee9f20afd49b7907021ef20679a`. Qualified candidate: `fe66f2cea385bdaa299e28eeb00fca14c041fbfb` on `09f40153b033a8581f1322506b0c636d0f591353`. Reviewed shipped main: `3165f9f925db8f24201d7747f3632aef82951e31`, same ModelsCard, provider-hook, and probe-error bytes as released `83c131fabd61045b482282fdb66221d381033ef7`. This private head still matched `4697907ce0b7563b720f70c60b11deecb3e4fd19` for the owned UI and hook files. Reconciled only owned files. No whole-repository merge and no TrainA import.

Frozen comparisons: #5246 base `3a978a631ad65529c06e48ce495092d5bba29f46`, head `5c12756fa622829c1adfb06d3d85a7d0c43bb775`; #5163 base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, head `48df596d30eab07824581fd5ca40ae4d23198d56`. #5246 is a combo-specific sequential route and UI. This provider slice reuses its per-model progress and result pattern and does not claim combo parity. #5163 adds sequential provider tests, accumulated outcomes, and disable-failed actions. Those disable-failed actions were already on this head.

Already present before this commit: batch SSE endpoint, warmup, max 200 items, concurrency 10, operator-only connection pin, kind-specific `pingModelByKind`, typed transport failures, web-conversation skips, connection-keyed result repository, and the test-results API. `src/lib/db/repos/modelTestResultsRepo.js` is unchanged. Provider detail already had test-and-disable-failed actions and visibility persistence. Shared `api` JSON calls stay. `dashboardRequest.js` is on shipped main and is absent from this private head, so provider-detail fetches stay `fetch`. Auth callback bytes for `openOAuthConnection`, mode dispatch, reconnect state, and token-submit wiring are untouched.

Implemented from the qualified candidate, bytes identical to `fe66f2ce` for ModelsCard, `useModelProbeErrors.js`, `src/app/api/models/test/batch/route.js`, `src/app/api/models/test/ping.js`, and both new suites: select visible built-in and custom models, choose an active account, canonical full model IDs including slash-containing IDs, per-row outcomes, and completed/total progress. Selection, deletion, and individual probes are disabled during a batch. Overlapping runs are refused. Each selected outbound ID is accepted once. HTTP and stream failures stay visible for retry. Cancelling stops the pending stream read. Only the current context's observed rows persist, and reload is by account. Reviewed `refreshGeneration`, keyed context, probe-error lifecycle, and the separate `if (testingModelIds.has(modelId)) return;` guard remain. Streaming keeps raw fetch and decoded SSE events. A context change retires old completions and persistence.

`useProviderDetail.js` takes only the probe-error hunk: `useModelProbeErrors` keyed by provider, first active connection, and current model ids, including custom rows. Stale generation still returns before writing results. It does not switch calls to `dashboardRequest` and does not rewrite the file.

Server rejects malformed JSON, non-object, empty, and oversized rosters, and invalid model, kind, connection, and duplicate items before any outbound call. Existing authorization and the connection pin stay. Optional abort signals combine with each kind's existing timeout. No credentials, proxies, model admission, visibility, or stored secrets change. The 10-line removal flag on `route.js` and `ping.js` is those production replacements under `src/app/api/models/test/`. Both protected suites are byte-for-byte unchanged.

Prior native evidence on that candidate, private HOME, DATA_DIR, TMPDIR, and cache, two workers: the four required files passed, exit 0, 37 tests in 9.74 seconds. Log `/var/tmp/dd-orq.s50tiW/focused.log`. UI 8, API 24, compatible identity 4, probe errors 1. A separate narrow run of the three suites that import `useProviderDetail` plus `unit/port9r-3871-bare-model-lookup.test.js` passed, exit 0, 17 tests. Log `/var/tmp/dd-orq.3TxLiL/hook.log`. `git diff --check` passed. No full suite, application build, browser, server, preview, or Docker run.

## Runner-only checks failure

Gate attempt 2 on `fe66f2cea385bdaa299e28eeb00fca14c041fbfb` failed `checks` and `checks (retry)` at exit 2 in 8 ms. The whole tail was `/bin/sh: 1: Syntax error: "(" unexpected`. Evidence on that head had already passed the 37 tests. Root identified the failure as the parent project log-retention wrapper quoting error, now corrected through supported project config. `scripts/checks.sh` unit command and coverage are unchanged. No product code or assertion was edited to repair that wrapper. Current `.orq/config.json` `checks.unit` passes `sh -n` in this session. This author session did not rerun `scripts/checks.sh` or the related-suite discovery.

## Remaining

Browser layout, focus, native dialog, target size, and Storybook interaction acceptance are still open. The stale artifact is `tests/e2e/storybook-surfaces.json`. Its `ModelsCard.js` rows for `AddCustomModelModal`, `ModelRow`, and `ModelsCard` retain source digest `e157551b1808d4ff35c4721275ba3eb6dfa2cb3b06a9b144ab9a75bb1b736360`. The implemented ModelsCard digest is `55f6a112308ab402f6f36c5a6ab73c7121880a6d681c4a776d8de501ab66b129`, blob `69f681208f908a46964bc0dd61c619197cff39e9`. The manifest also lacks the reviewed keyed `ModelsCardContext` symbol. No inventory, stories, selectors, or gate configuration changed here.

## Retry on the qualified passkey metadata integration

Reconciled exact candidate `b1234d26cf561a43623c867c20b3086d3d49725e` onto `8389fb9bfe4360d1a0f7969e4ee5e90f9afb83b9` after `ed198c8818` supplied accepted passkey mode schema and `556422405e` restored check-in schema coverage. The candidate patch applied with three-way reconciliation. ModelsCard, useModelProbeErrors, batch route, ping transport and both new suites match the candidate byte-for-byte. The provider-detail diff contains only the original probe-error imports, context and completion hunks; auth callbacks and existing fetch/API calls remain the integration's bytes. No schema or dependency manifests changed.

First command on this retry was the unchanged four-file focused evidence command on base `8389fb9bfe4360d1a0f7969e4ee5e90f9afb83b9`, with the candidate staged. It exited 1 before collection: `MODULE_NOT_FOUND` for `tests/node_modules/vitest/vitest.mjs`. Log `/var/tmp/dd-orq.nrfUil/focused.log`. Frozen root, CLI and tests dependency installs then exited 0 in a private environment. This corrects missing installation only; no test, selector or product change was made for the failure.

The unchanged focused evidence command then exited 0: 4 files, 37 tests. Log `/var/tmp/dd-orq.LzaYdA/focused.log`. The independent settings completeness command `cd tests && timeout 295 node node_modules/vitest/vitest.mjs run unit/review-r-settings-complete.test.js --maxWorkers=2` passed 2 tests. Log `/var/tmp/dd-orq.lUuaQm/settings.log`. All commands used disposable private HOME, DATA_DIR, TMPDIR and cache with an empty inherited environment except explicit PATH/locale/CI settings. No provider credentials or live requests were used.

Hunk review confirms the single-model `src/app/api/models/test/route.js` is unchanged. The batch route's 10 removed lines replace validation/stream lifecycle statements; ping's 10 removed lines replace its signature/timeout forwarding. Neither file is deleted. Protected `compatible-model-batch-identity.test.js` and `model-probe-errors.test.js` match the integration base byte-for-byte. The earlier c155/a525 lost-assertion failures remain separate historical failures, not explained by the wrapper parse error.

The parent corrected configured `checks.unit` command below passes `sh -n` with exit 0. It retains `sh scripts/checks.sh unit`, log capture and exit propagation. This worker did not execute the parent related-suite discovery or change its configuration. The earlier `/bin/sh: 1: Syntax error: "(" unexpected`, exit 2, remains a parent runner-only failure, per the root handoff; it is not a product assertion failure.

```sh
dd_gate_root=$(mktemp -d /var/tmp/dd-orq.XXXXXX) || exit 1; mkdir -p "$dd_gate_root/home" "$dd_gate_root/data" "$dd_gate_root/tmp" "$dd_gate_root/cache"; set -- PATH="$PATH" LANG=C.UTF-8 LC_ALL=C.UTF-8 TZ=UTC CI=1 HOME="$dd_gate_root/home" DATA_DIR="$dd_gate_root/data" TMPDIR="$dd_gate_root/tmp" XDG_CACHE_HOME="$dd_gate_root/cache"; if [ "${ORQ_BASE_SHA+x}" = x ]; then set -- "$@" "ORQ_BASE_SHA=$ORQ_BASE_SHA"; fi; if [ "${ORQ_CHANGED_FILES+x}" = x ]; then set -- "$@" "ORQ_CHANGED_FILES=$ORQ_CHANGED_FILES"; fi; if [ "${ORQ_DELETED_FILES+x}" = x ]; then set -- "$@" "ORQ_DELETED_FILES=$ORQ_DELETED_FILES"; fi; if [ "${ORQ_GATE+x}" = x ]; then set -- "$@" "ORQ_GATE=$ORQ_GATE"; fi; exec env -i "$@" sh -c 'dd_unit_log="$TMPDIR/orq-unit-output.log"
sh scripts/checks.sh unit > "$dd_unit_log" 2>&1
dd_unit_status=$?
cat "$dd_unit_log"
if [ "$dd_unit_status" -ne 0 ]; then
  echo "ORQ failed-command summary:"
  grep "^FAILED:" "$dd_unit_log" || true
  echo "ORQ first assertion context:"
  grep -m 1 -A 24 -E '"'"'^[[:space:]]*(FAIL[[:space:]]|AssertionError:|FAILED:)'"'"' "$dd_unit_log" || true
fi
printf '"'"'\nORQ retained-check head='"'"'
git rev-parse HEAD
printf '"'"'ORQ retained-check exit=%s log=%s\n'"'"' "$dd_unit_status" "$dd_unit_log"
exit "$dd_unit_status"'
```

The four focused hook/lookup suites also passed, exit 0, 17 tests. Log `/var/tmp/dd-orq.fhHCKU/hook.log`. `git diff --check` passed. ModelsCard SHA256 remains `55f6a112308ab402f6f36c5a6ab73c7121880a6d681c4a776d8de501ab66b129`; the exact stale Storybook artifact described above remains unchanged. Browser and Storybook acceptance, broader related discovery and end-of-project validation remain pending.

Immutable #5246 comparison was available and confirmed combo-only scope. A fresh #5163 comparison could not complete in this worktree: Git reported `remote error: upload-pack: not our ref 48df596d30eab07824581fd5ca40ae4d23198d56`. The prior disposition above is retained; this retry claims exact candidate reconciliation and scoped native proof, not a new independent #5163 source-parity review. No alternate upstream was imported.
