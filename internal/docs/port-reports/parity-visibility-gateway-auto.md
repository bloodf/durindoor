# Gateway and virtual-auto three-state visibility

Source: OmniRoute #21433, exact commit `51315bea24c743dea91f604a5b74828ddedbcea1`. The actual Git objects for `src/sse/handlers/chat/hiddenModelGate.ts`, `src/lib/hiddenModelLookup.ts`, and `open-sse/services/autoCombo/combosOnlyFilter.ts` were inspected alongside [the routing scope](parity-model-visibility-routing-scope.md) and [the foundation report](parity-visibility-core-storage.md). This ports PR-head behavior; it does not claim upstream release inclusion.

## Behavior and adaptation

Resolved concrete chat models pass API-key authorization and the existing disabled-model veto before the visibility gate. Hidden models return a local 404 with `model_not_found`. Combos-only models return the same 404 on direct execution and remain eligible in stored combos. The server derives execution context when it expands stored combos or virtual auto pools; JSON `isCombo` cannot grant access. Nested stored combos retain stored context, and nesting cannot promote virtual-auto execution to stored execution. Messages and Responses reach this same admission boundary.

One lazy request snapshot holds the explicit KV records, provider defaults, and node identities. Direct retries, concrete members, nested combos, and vision reroutes share it. Default requests do not need a node lookup. The lookup delegates all precedence decisions to the foundation's `isBlockedFromDirectUse` and `isHiddenForModality`; it only normalizes provider/node identities and matching provider-qualified model IDs. Vendor slashes remain intact. Explicit visible records, including legacy false, override inherited provider combos-only defaults.

Virtual-auto pools resolve concrete aliases and node identities before applying the same direct-use predicate. The filter returns the original array when no member changes. Existing disabled, paid-model, connection-scope, and exposure-list filtering stays in place. Stored combo lookup preserves its existing argument contract. Local visibility failures use the existing in-process request-error marker, allowing combo fallback without account cooldown or provider-health strikes; an all-hidden stored combo returns 404.

## Compatibility and scope

Exposure allow/deny lists keep their catalog/auto scope; direct visibility does not globalize those lists. Disabled-model and API-key denials remain 403 and precede visibility 404. No settings defaults, disabled migration, stored visibility records, secrets, provider keys, media execution, cancellation, or accounting implementation changed. The failure baseline and generated registry/agent indexes are untouched.

This bounded unit implements gateway and auto enforcement. The authenticated provider-models API, public catalog integration, and dashboard controls belong to other units. Complete feature parity still requires those pieces, including the UI.

## Evidence

All commands ran with `env -i`, an explicit safe PATH, and private HOME, DATA_DIR, TMPDIR and caches under `/var/tmp/visibility-gateway.AaEpxG`; each command had a 300-second ceiling. Root, tests, and CLI dependencies were initially absent and were installed with frozen lockfiles into this checkout using a private pnpm store. No provider or publisher credentials were inherited.

The assigned command is `cd tests && timeout 300 node node_modules/vitest/vitest.mjs run unit/parity-visibility-gateway-auto.test.js --maxWorkers=2` under that isolated environment. The new file has 18 tests covering real chat, Messages and Responses handlers; nested stored combos; auto dispatch and factory filtering; aliases/node equivalence; legacy false and explicit-visible overrides; modality independence; spoof rejection; blocked dispatch; default/exposure compatibility; 403 precedence; snapshot reuse; and fallback without health strikes.

The related scoped batch passed 11 files and 97 tests: the new file, foundation/storage, chat policy sequencing, unauthorized chat, auto resolver, auto no-auth gate, disabled-model routing, combo disabled filtering, exposure aliases, exposure predicates, and API-key auto-combo policy. Initial new-fixture runs failed because `auto/free` and `auto/gpt` are not advertised families; the fixtures now use the real `auto/glm` pool. An initial related run found three exact-call assertions affected by passing an unused fourth argument to stored-combo lookup; the adapter now passes the snapshot only to virtual-auto lookup, and all related assertions pass. These failures are retained in private runtime evidence; no baseline exceptions were added.

The final assigned command passed all 18 tests. Changed-source/test ESLint passed. Root `pnpm run lint` passed with zero errors and 349 existing warnings outside the changed files; its anti-slop stage passed with zero diagnostics across 3405 files. A final anti-slop rerun also passed. The lint-generated bundle was restored. `git diff --check` passed. Full local CI/build and independent review were not requested or run by this unit; no merge eligibility is claimed.

Base: `6e02d700c456ed36513c334d0934a9d98b9470db`. The final commit cannot contain its own SHA; the completion message records that full SHA and the post-commit clean status.


## Rejected-gate follow-up

The original focused batch missed a fixture dependency in the broader selected gate. Reproducing `sh scripts/checks.sh unit` with `ORQ_CHANGED_FILES` listing the nine original changed paths reproduced 32 failures in `tests/unit/security-authorization-matrix.test.js`. A standalone run reproduced the same 32 failures (824 passed). The in-memory authorization fixture intentionally throws on unexpected DB access, but had not supplied the new `modelVisibility` KV snapshot. Authorized dispatch and account-denial scenarios consequently reached that guard and returned 500/503 instead of their existing expected responses.

The fix supplies an empty visibility record set for that one KV scope in the matrix fixture. All other KV scopes retain the original database guard. No production code, protected key policy, authorization assertion, or failure baseline changes. The existing matrix now passes all 856 tests; running it together with the required visibility file passes 874 tests across two files. The before/after logs and exact commands are retained under the private run directory above. The complete selected gate rerun passed with exit 0: 338 files and 5,127 tests across three batches (150/149/39 files). Its selected-source ESLint and anti-slop checks passed; separate ESLint on the modified matrix test also passed. The selected paths contain the original nine paths plus the matrix fixture. The generated lint bundle was restored and `git diff --check` passed. Follow-up base: `8eb921114836677eb44dec779c693e9ef361d9a6`; the final full commit SHA and clean status are recorded at completion.
