# OmniRoute #19629 — Copilot rejection cache and unmatched 4xx cooldown scope

Status: read-only disposition. Documentation only. No issue, PR, code, test, install, live provider call, registration, merge, or service change was made. Static reading is not a runtime reproduction. The one offline probe is noted where used.

## Identity

| Item | Value |
|---|---|
| Upstream PR | [cheaper-inference/OmniRoute #19629](https://github.com/cheaper-inference/OmniRoute/pull/19629), open, not draft |
| Upstream head (resolved with `gh api`, 2026-11-27) | `c6f15df50025cc3d2eff84d3ff93cc7d00995c67` |
| Upstream base | `c71f0065a7efe9230ec23b96a12253b050c4d7ad` (`release/v3.8.55`) |
| Census-observed head | `c6f15df50025` (matches) |
| Previously recorded head | `5a809f6201dfdb1112d60e1bbeaa94874c28d2cd` (in [open-prs-nov25-26.md:30](open-prs-nov25-26.md), [2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md)) |
| Target (DurinDoor) | `de463e2da47b46311f5a4ad439ba3cf09e025bfc`, branch `orq/tp5znk/omni-19629-copilot-cooldown-scope-a1` |

**Source drift (separate from disposition):** the head moved from `5a809f62` to `c6f15df5` after the recorded disposition. The current diff is 12 files, +490/-15. It adds these parts that the recorded `5a809f62` row did not cover: the Copilot rejection version cache, a model-lock revision counter, a runtime provider profile memo, changes to `open-sse/handlers/videoGeneration.ts`, and an env-doc-sync script entry. Those parts were checked in this report only as far as the table below states. The rest of the drift is not evaluated.

## Scope and ownership

- The auth lane owns credential, probe, and cooldown implementation, including #21440. This report does not claim or change those paths.
- The census flags the cooldown part as overlapping #21440 ([2026-11-27-provider-incremental-census.md:61](2026-11-27-provider-incremental-census.md)). Its disposition is held for the auth owner.
- `src/sse/services/auth/accountErrors.js` is auth-lane code. It is named here only as context, not as evidence for any claim.

## Prior recorded disposition (not redone)

- [open-prs-nov25-26.md:30](open-prs-nov25-26.md): row 1022, port candidate. Video response body reads are unbounded. Unmatched 4xx "is already request-scoped with no cooldown"; the other two parts are "performance only."
- [open-prs-nov25-26-port-2.md:12](open-prs-nov25-26-port-2.md): video cap ported in DurinDoor (`open-sse/handlers/videoCore.js`), with a test. This disposition is unchanged. The head drift adds `videoGeneration.ts` changes, which were not compared here.

## Part-by-part comparison

### 1. Copilot rejected-version cache (source: `open-sse/services/copilotModelRejections.ts`)

Source, head `c6f15df5`:
- `copilotModelRejections.ts:74-98` adds a module-level `versionCache` keyed by `getModelLockRevision()` and the earliest Copilot lock expiry. It memoizes `getCopilotRejectionCatalogVersion()`. Output strings are unchanged. Only the cost differs.
- `accountFallback.ts` (head) adds `modelLockRevision` at ~line 746, with `++` on `lockModel`, `lockExactModel` (wrapper), `clearModelLock`, and `clearAllModelLockouts`. Time-driven expiry is not counted. `cleanupModelLockKey` deletes expired keys without bumping the revision (`accountFallback.ts:857-860`). That is intended, because the cache's `nextExpiry` covers expiry.

Source, base `c71f0065`:
- `copilotModelRejections.ts:75-82` has the same version string built on every call, with no memo.

Target, `de463e2da47`:
- No Copilot rejection lock exists. `git grep` finds no `copilot_model_not_supported`, `COPILOT_MODEL`, `lockExactModel`, `exactModelLock`, or `getCopilotRejectionCatalogVersion` in `open-sse/` or `src/`.
- `model_not_supported` appears only as a code map entry at `open-sse/config/errorConfig.js:22`.
- The Copilot catalog cache is `open-sse/services/copilotModels.js:36` (`createCatalogCache` with TTL, keyed by credential). It has no rejection-version input. `open-sse/services/catalogCache.js` has no version concept.

**Disposition: not applicable to the current target.** The source feature depends on a rejection-lock subsystem the target does not have. Per the prior record it is performance-only, so there is no behavior to port. Adopting it would first mean porting the Copilot exact-lock subsystem, and that is a separate decision.

### 2. Unmatched 4xx cooldown (source: `open-sse/services/accountFallback.ts`)

Source base `c71f0065`:
- `accountFallback.ts:2699` is `// All other errors - fallback with transient cooldown`. There is no unmatched-4xx block before it. An unmatched 4xx (405, 409, 415, and others) therefore gets a transient cooldown in the base.

Source head `c6f15df5`:
- `accountFallback.ts:2763-2779` adds the block. For 4xx that is not 401, 402, 403, 408, or 429, it returns `{ shouldFallback: false, cooldownMs: 0, reason: RateLimitReason.UNKNOWN }`.
- Differences from the target (static reading):
  - The block returns no `requestScoped` flag. The target does set it, so combo rotation behaves differently.
  - It covers 412, 423, 425, and 428. The target gives those statuses a transient cooldown (see below).

Target, `de463e2da47`:
- `open-sse/services/accountFallback.js:170` `checkFallbackError` delegates to `classifyFallbackError` (line 180). Unmatched statuses reach `checkFallbackErrorByRules`.
- `open-sse/services/accountFallback.js:531-546`: unmatched 4xx returns `{ shouldFallback: false, cooldownMs: 0, requestScoped: true }`, except 408, 425, and the account-scoped 412/423/428 (`open-sse/config/errorConfig.js:120` `ACCOUNT_SCOPED_4XX_STATUSES`). Those keep the transient cooldown. The comment cites #4378 and #5057.
- Account-scoped 401/402/403/404/429 are handled earlier by `ERROR_RULES`.

Runtime behavior of the target (offline probe, see below), `checkFallbackError(status, "upstream says nothing matched", 0, provider, null, null, "probe-model-x")`:

| Status | github | openai |
|---|---|---|
| 400 | no fallback, `requestScoped` | same |
| 401 | fallback, cooldown 120000 | same |
| 402 | fallback, 120000, terminal | same |
| 403 | fallback, 120000 | same |
| 404 | fallback, 120000 | same |
| 405 | no fallback, `requestScoped` | same |
| 408 | fallback, 30000 | same |
| 409 | no fallback, `requestScoped` | same |
| 412 | fallback, 30000 | same |
| 415 | no fallback, `requestScoped` | same |
| 423 | fallback, 30000 | same |
| 425 | fallback, 30000 | same |
| 428 | fallback, 30000 | same |
| 429 | fallback, 2000, backoff 1 | same |
| 500 | fallback, 5000 | same |

**Disposition for the unmatched-4xx part of #19629 in the target: already present, with a different status set.** Unmatched 405, 409, and 415 already get no cooldown. The source's extra statuses (412, 423, 425, 428) are a behavior change that the target deliberately does not make, per #4378. Porting the head block literally would overwrite that, so it must not be done as written.

Whether the source block fires for 412/423/425/428 depends on earlier branches in the source file. That was read statically and not executed, because the source is TypeScript and has no offline runner here.

**Ownership:** the cooldown semantics overlap #21440 and belong to the auth lane. This report records the comparison only. No change is recommended here.

### 3. Unrelated parts of the source branch (recorded separately)

| Part | Source | Target | Disposition |
|---|---|---|---|
| Provider profile memo (`getRuntimeProviderProfile`) | `accountFallback.ts` head ~678-730 | no `getRuntimeProviderProfile` in `open-sse/` or `src/` | not applicable to target; separate unit |
| Model lock revision counter | `accountFallback.ts` head ~746 and lock writers | not present | only needed by the Copilot cache (item 1); not applicable as is |
| Video response cap | `open-sse/handlers/videoGeneration.ts` (drift) | `open-sse/handlers/videoCore.js:85` uses `MAX_PROVIDER_BODY_BYTES`; test `tests/unit/portor-19629-video-response-cap.test.js` | recorded as ported; drift file not evaluated here |
| Env-doc-sync `JEST_WORKER_ID` entry | `scripts/check/check-env-doc-sync.mjs` head line ~107 | file absent in target | not applicable |
| Changelog fragments (4) | `changelog.d/**/19629-*.md` | not checked | not applicable to this report |
| New tests (4) | `tests/unit/*19629*` / `account-fallback-unmatched-4xx-no-cooldown.test.ts`, `copilot-rejection-version-cache.test.ts`, `provider-profile-memo.test.ts`, `video-generation-response-cap.test.ts` | not present under these names | not ported; no test was run |

## Offline probe

- Command shape: `env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=<private> DATA_DIR=<private> TMPDIR=<private> XDG_CACHE_HOME=<private>`, run under `timeout --kill-after=5 295`, Node v24.22.2.
- Private directory: `/var/tmp/omni19629-<timestamp>` (home, data, tmp, cache). No credentials, no network, no provider call.
- Script: in the session scratchpad, `probe-4xx.mjs`. It only imports `open-sse/services/accountFallback.js` and calls `checkFallbackError`.
- Result: the table in item 2. Exit 0. A Node warning about the missing `"type": "module"` in `package.json` was printed; it did not affect the result.
- Limit: only the target was probed. The source is TypeScript, and no TypeScript runner was used, so source behavior is static only.

## Not claimed

- No claim about credential handling, probe paths, or cooldown implementation in the auth lane (#21440).
- No claim that the Copilot rejection-cache performance change would help the target. The target has no such cache.
- No claim about the head's videoGeneration changes or the other drifted files.

## Next step

- Auth owner decides the cooldown part of #19629 against #21440.
- If the Copilot rejection-lock subsystem is ever ported, the version cache can be considered with it. It is not a standalone unit.
