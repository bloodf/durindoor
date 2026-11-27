# Claude cache TTL backend, November 27, 2026

Source: 9router #5884, exact commit `d363dd0365d6ba523d97dead76180e5127d05cbb`. The pinned commit patch and `provider-next-gap-scope-nov27.md` were read before implementation.

Backend TTL selection uses the existing settings schema, single-model dispatch options, chatCore and translator context. The persisted `claudeCacheTtl` setting overrides `CLAUDE_CACHE_TTL`, then the fallback is `5m`. Only an absent setting inherits the environment. Parsing trims and case-folds `1h`; unsupported values and null resolve to `5m`. The schema deliberately has no persisted default, so settings reads and unrelated writes cannot mask an environment default with `5m`.

System and tool anchors remain `1h`. Conversation anchors follow the selected TTL while preserving explicit client `1h` markers under the default policy. A full four-marker budget retains its existing positions and raises surviving conversation markers under `1h`. Existing TTL ordering, provider cache restrictions, signatures and tool/image handling remain in place. Signature-recovery passthrough retries receive the same TTL.

## Limits and upstream differences

This is backend TTL support, **not full #5884 parity**. The dashboard control remains pending. Operators can use the environment or the existing settings API to save `claudeCacheTtl`.

The upstream lower-level normalizer inherits the environment for unknown arguments, whereas its parser maps unsupported values to `5m`. This port follows the requested explicit-setting precedence: only absence inherits the environment.

Local anchoring positions remain unchanged. Upstream also contains a final-tool-result anchor helper that is absent locally. Adding it changed default request bodies and failed existing translator shape assertions, so it was excluded from this bounded TTL change. Final tool-result shapes remain unchanged; existing conversation anchors receive the selected TTL.

## Verification

Dependencies installed for root, CLI and tests with frozen lockfiles and prefer-offline. Commands use a private HOME and DATA_DIR, an environment without provider/publisher credentials, and a 300-second timeout. No real-provider tests or services were started.

The new regression file failed against the unchanged base with 13 failed and 4 passed assertions. It passes with the implementation. Coverage includes parser fallbacks, persisted settings round trips, environment precedence without seeding defaults, native and translated Claude requests, executor-boundary plumbing, a full marker budget, explicit client TTL, tool/image shapes and unrelated same-format requests.

Focused command, run from `tests/` under the private environment:

```sh
timeout 300 node node_modules/vitest/vitest.mjs run \
  unit/claude-cache-ttl.test.js unit/claude-cache-control.test.js \
  unit/claude-cache-ttl-order.test.js unit/claude-cache-budget-single-object.test.js \
  unit/omni-claude-outbound-tool-result-cache-markers.test.js \
  unit/thinking-suffix-chatcore.test.js translator \
  --exclude 'translator/real/**' --maxWorkers=2
```

Lint: `timeout 300 pnpm run lint` passed, including the anti-slop gate with zero diagnostics. Its generated plugin bundle is restored after verification and is not part of this change. A root-directory translator run exposed the existing `review-registry.test.js` working-directory assumption; the final focused run uses `tests/` as required.

Final focused run: **125 files, 2,139 tests passed**, exit 0, in 101.62 seconds. The final expanded TTL regression file also passed independently: **22 tests**, exit 0. Root lint and its direct equivalent both exited 0; ESLint reported 349 warnings and no errors, and anti-slop reported zero diagnostics. `git diff --check` passed. No failure baseline, generated file, frontend, cancellation logic, host setting, credential, commit attribution or GitHub write is included.
