# Frozen #4850 production wiring

## Source and disposition

This ports the caller wiring from `decolua/9router` base
`ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8` to head
`dac5e9a38d35b5b1e569637d7e16134f5a2239c7`, on working-tree base
`54e39017c89aff6867da6c1a764ea371e64dcd43`.
The exact six-file comparison was fetched from
[the immutable comparison](https://github.com/decolua/9router/compare/ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8...dac5e9a38d35b5b1e569637d7e16134f5a2239c7.diff).
Its 19,280 bytes have SHA-256
`fe9b6bccf7c075bfc9fe838894d3182271755ba4e90fbb2e180e2befcd770ddf`,
matching the recovered-source report. The complete comparison, including all
caller hunks and frozen tests, was inspected. An initial local Git comparison
could not find the source head and attempted a failed lazy fetch from the fork;
no alternate or newer source was selected.

| Frozen changed hunk | Current disposition |
| --- | --- |
| `open-sse/config/runtimeConfig.js`, +16 lines after `TOKEN_SAVER_HEADER` | Already supplied by the protected `open-sse/config/routeAttribution.js` foundation. No config edit. |
| `open-sse/services/routeAttribution.js`, new 94-line helper | Existing protected foundation retained, including primitive-only names, nine headers, 160-character tokens, 32-entry lists, spoof resistance and private WeakMap trust. No helper edit. |
| `open-sse/services/combo.js`, import; success at old line 307; nonfallback return at 336; exhausted returns at 371 | Existing `handleComboChat` now annotates the response selected by its current classifier. Success annotation follows SSE replay and chat-only header wrapping. Terminal errors retain their selected leaf. Exhausted/planning/aborted results use the failure selection and only positions actually entered. No affinity, classifier, timeout, score, cooldown or rotation decisions move. |
| `src/sse/handlers/chat.js`, import; direct success at old line 322; terminal return at 350 | The old function now lives in `chat/singleModel.js` and its stages. The adapter annotates after `runSingleModelChat` and the account-loop telemetry `finally` complete. `singleModel/postProcess.js` preserves local metadata across its existing early-EOF/header/request-id reconstructions. Credential, admission and dispatch stages stay in place. |
| `open-sse/services/compact.js`, import; selected return at 49; exhausted return at 60 | That service is absent. The actual compact POST delegates its original Request to `handleChat`, which reaches `dispatchChat`, then the same direct or combo pipeline. The compact route was read/imported for proof only and remains unchanged. No legacy module was restored. |
| `tests/unit/combo-route-attribution.test.js`, new 171-line frozen test | Protected foundation tests remain unchanged. New `tests/unit/route-attribution-production-4850.test.js` exercises current dispatch and callers instead of restoring obsolete fixtures or using source-string checks. |

## Current response handling

`dispatchChat` retains visibility, authenticated token-saver flags, trusted prompt,
plan request, billing epoch and nested dispatch snapshots. It still wraps direct
requests with `runWithTransientBackendRetry`; combos still use their own attempt
loop. This port does not change `src/sse/handlers/chat/combo.js`.

The existing attribution helpers reconstruct Responses without reading their
bodies. A local record in `open-sse/services/combo.js` stores only the public
annotation arguments authored by this wiring. After an existing SSE replay or
header reconstruction, these arguments can rebuild the protected helper trust
on the new Response before the outer combo composes its annotation. Headers from
upstream never enter that record. Annotation itself adds no reads, clones, tees,
peek windows, drains or cancellation hooks.

An explicit descriptor copy preserves `LOCAL_REQUEST_ERROR`,
`LOCAL_POLICY_REJECTION`, the local schema-error symbol, partial-output,
request-scoped, local-admission, local-programming, Antigravity no-replay and
Claude-fast markers. It also calls the existing client-admission provenance
copier. Response implementation symbols are not copied. Status, status text,
body identity at the annotation boundary, unrelated headers and Retry-After
survive. Existing stream replay/classification can still replace a body before
that boundary. Cancellation and errors remain owned by those existing streams.

Successful nested routes retain their trusted leaf and complete combo path.
A direct vision reroute retains its final leaf and the original requested public
name. Attempts follow actual entered positions after current planning/affinity;
the existing same-member empty-body retry does not add a fallback position.
No changes were made to outcome-unknown, accepted-job, Blackbox prework, Codex
quota, admission or provider failure classification.

## Public identities and limits

Leaf identities are admitted from the registry provider names/aliases and model
IDs, never from connection IDs, fingerprint pins or upstream attribution headers.
Resolved leaves use registry provider IDs. Resolved bare aliases can retain their
requested public name. Known nested combo names come from locally recorded
composition. Private/unproven leaf identities become `unknown`; their attempt
positions become `unknown-1`, `unknown-2`, and so on, so distinct private
fallbacks still count without disclosing a sanitized private identifier.

This deliberately withholds attribution names for dynamic custom nodes/models
that have no registry-backed public identity. Adding those names needs an
explicit public catalog identity at resolution, rather than inferring one from
an internal node ID. Existing unrelated transport headers are retained; this
port is not a general upstream credential-header filter. The protected helper
still bounds and deduplicates exposed attempt/path lists as documented by the
foundation. Fusion synthesis is outside the frozen combo-loop wiring; its
single-model leaf dispatch uses the direct annotation boundary.

## Offline evidence and independent-evidence limits

The new tests keep actual `dispatchChat`, nested dispatch, single-model stages,
post-processing, combo planning/classification, transient retry and compact
POST/`handleChat` callers. Provider results and credential selection are synthetic;
routing DB readers are fixtures and ancillary metadata uses the disposable
private data directory. Unexpected fetches throw. Completed non-SSE fixtures fire
the core completion callback; SSE fixtures retain the existing recovery/lifetime
wrapper. These are caller/response integration checks, not live executor or
provider parity evidence and not an independent reviewer verdict.

Cases cover direct success and terminal errors, public aliases and vision reroute,
actual fallback and nested dispatch, nested SSE reconstruction, exhausted retry
hints, local symbols and nested policy provenance, accepted/uncertain work,
compact delegation, forged attribution headers, private pin/node non-disclosure,
public literal identities, fallback counts, CORS exposure, unchanged bytes,
zero early metadata pulls, body identity and cancellation ownership.

All evidence commands use `timeout 295` and `env -i PATH="$PATH"` with private
HOME, DATA_DIR, TMPDIR and cache directories under
`/var/tmp/wire4850-private/`. Provider/publisher credentials are not inherited.
Root, CLI and tests dependencies were installed with frozen lockfiles in this
environment. No manifest or lockfile changed. No full suite, build, service,
browser, e2e or provider traffic was run.

Required focused gate, from `tests/`:

```sh
timeout 295 node node_modules/vitest/vitest.mjs run \
  unit/route-attribution-production-4850.test.js \
  unit/route-attribution-contract-4850.test.js \
  unit/combo-success-affinity-5316.test.js \
  unit/port9r-combo-fallback-status-4823.test.js \
  unit/codex-compact-route.test.js \
  unit/codex-compact-chatcore.test.js --maxWorkers=2
```

Final validation, all exit 0:

- Required six-file Vitest gate: 6 files / 48 tests, including 17 new production
  cases. Raw evidence: `/var/tmp/wire4850-private/evidence-final.log`.
- Scoped ESLint on the three changed production files and new test:
  `/var/tmp/wire4850-private/eslint-final.log`, no diagnostics.
- Scoped repository anti-slop/oxlint on the three changed production files:
  `/var/tmp/wire4850-private/oxlint-final.log`, zero warnings/errors. The
  repository oxlint configuration excludes tests; ESLint above includes them.
- `node scripts/check-docs.mjs`: documentation integrity passed,
  `/var/tmp/wire4850-private/docs.log`.
- `git diff --check` and explicit protected-path diff check: clean.
- Commit subject passes the repository commitlint configuration,
  `/var/tmp/wire4850-private/commitlint.log`. The root package does not install
  commitlint, so an initial direct CLI invocation returned `MODULE_NOT_FOUND`.
  CLI/config packages were then installed only under the private temporary
  tooling directory with scripts disabled. No repository dependency changed.

Initial focused runs exposed fixture mistakes: completed text responses omitted
core completion callbacks, one Response was reused after consumption, a body
identity assertion ignored the existing combo classifier clone, a success fixture
carried an error-only symbol, and the expected retry message omitted the existing
reset suffix. Fixtures/expectations were corrected to current production behavior.
The actual alias/vision-reroute cases then verified the original requested name
and final leaf independently. Protected foundation, affinity, fallback and compact
test files are unchanged. No baseline entry was added.

## Retained gate follow-up

The retained broader gate on `3bf0c983811cb4c4e8a163fe8a9e636667f5278b`
reported 15 failures in 11 files. Fourteen failures were exact Response-object
identity expectations in ten files. The remaining failure was the public
namespace guard in `tests/unit/port9r-5802-resolved-model-headers.test.js`.
The source gate log is `/var/tmp/dd-orq.GOjlUe/tmp/orq-unit-output.log`.
A focused reproduction returned the same 15 failures and 101 passing tests:
`/var/tmp/wire4850-private/gate-repro.log`.

The implementer was subsequently authorized to edit necessary non-protected
files outside the original write list. The ten pointer-only test files below
now check the selected status/status text and identical body rather than the
Response wrapper identity. Existing stream, classifier, accounting and routing
checks remain intact. The retry-after case additionally checks its literal
payload and missing retry hint; the partial-output case explicitly checks the
no-replay flag and unread body. These updates do not change production selection
or mutate a Response in place.

| Additional edited file under `tests/unit/` | Preserved observable contract |
| --- | --- |
| `anthropic-credit-quota-21440.test.js` | Selected success body/status and actual fallback member order. |
| `combo-credit-fallback.test.js` | Correct selected body/status for each error case and exact dispatch calls. |
| `combo-empty-stream-3463.test.js` | First successful body identity and both source/returned bodies remain unread. All existing SSE byte replay/cancel cases remain. |
| `combo-retry-after-port.test.js` | Successful fallback body identity, literal `ok` output and absent Retry-After. |
| `combo-review-composition.test.js` | Same partial-output body, unread response, retained partial-output flag and no sibling/replay beyond the existing retry. |
| `media-combo-accounting-failure.test.js` | Same audio body, literal bytes, provider order and one usage write. Accounting exceptions still escape. |
| `omni-combo-nonjson-error-classification.test.js` | One clone, one diagnostic read, selected body/status and unchanged provider error text. |
| `omni-grok-empty-payment-model-scope.test.js` | Winning body/status and exact model order after empty payment failure. |
| `omni-qoder-model-queue-scope.test.js` | Winning body/status and exact model order after queue throttle. |
| `review-w-fallback-model.test.js` | Winning body/status and unchanged echoed-model classifier inputs/verdicts for HTTP 400/200. |

An early diagnostic transform also relaxed the #5802 namespace guard and all
116 assertions passed. That transform is not accepted gate evidence. The
#5802 edit was restored when the parent explicitly protected that file; its
branding and credential guards are unchanged. Foundation/config and all other
protected tests remain unchanged. The 164-test run that included that temporary
guard edit is likewise not an accepted final gate result.

A separate genuine implementation defect was reproduced through actual dispatch:
`DURINDOOR_ROUTE_HEADERS=false` still added attribution headers to a clean
provider response. The failing evidence is
`/var/tmp/wire4850-private/diagnostic-optout.log`. The central annotation boundary
now honors the existing `0`/`false`, case-insensitive operator switch before
adding metadata, matching the established served-model header helper. Two new
production cases exercise direct and combo dispatch with that switch disabled,
preserving status, body identity, unrelated headers, bytes and dispatch counts.
The required six-file command now passes 6 files / 50 tests, including 19
production cases, exit 0: `/var/tmp/wire4850-private/optout-six.log`.

The public namespace adaptation remains separate. The protected foundation
config still names the frozen `X-9Router-*` headers, while protected #5802 rejects
that prefix on a public combo response. No namespace policy was waived by test
changes. The parent is resolving the concrete public-header adaptation and its
interaction with the protected foundation/config. The separately queued
real-resolver public-identity change was not duplicated here.

Additional scoped validation for this follow-up, with the same private environment
and 295-second ceilings:

- Ten pointer-only test files: 10 files / 108 tests, exit 0,
  `/var/tmp/wire4850-private/pointer-ten.log`.
- Scoped ESLint on the changed production module and eleven changed test files:
  exit 0, no diagnostics, `/var/tmp/wire4850-private/optout-eslint.log`.
- Scoped repository anti-slop/oxlint on the three production wiring files:
  exit 0, zero diagnostics, `/var/tmp/wire4850-private/optout-oxlint.log`.
- Documentation integrity: exit 0,
  `/var/tmp/wire4850-private/optout-docs.log`.
- Explicit protected-path diff and whitespace checks: exit 0. No manifest,
  lockfile, baseline, protected guard or protected foundation changed.

## Compatibility correction

Decision 2 maps the nine frozen source names onto eight DurinDoor headers.
Both source model aliases share `x-durindoor-model`. `x-durindoor-combo` carries
the public combo name, never the flag `true`.

| Source name | Published header |
| --- | --- |
| `X-9Router-Requested-Model` | `x-durindoor-requested-model` |
| `X-9Router-Route-Path` | `x-durindoor-route-path` |
| `X-9Router-Resolved-Provider` | `x-durindoor-resolved-provider` |
| `X-9Router-Resolved-Model` | `x-durindoor-resolved-model` |
| `X-9Router-Fallback-Count` | `x-durindoor-fallback-count` |
| `X-9Router-Attempted-Models` | `x-durindoor-attempted-models` |
| `x-model` | `x-durindoor-model` |
| `x-9router-model` | `x-durindoor-model` |
| `x-9router-combo` | `x-durindoor-combo` |

`DURINDOOR_ROUTE_HEADERS` values `0` and `false` match `/^(?:0|false)$/i` with
no trim, on direct, combo and error paths. That switch blocks new metadata and
new CORS names. It still deletes the nine legacy header values and those names
from `Access-Control-Expose-Headers`. Unrelated expose names keep their case
and order. When nothing legacy is present, the same Response is returned.
A strip that must wrap copies served-route provenance and the existing local
markers, and it does not record a route while the switch is off. The enabled
path deletes the same legacy values and filters those tokens out of
`Access-Control-Expose-Headers` before appending the eight public names. New
names are deduped. Unrelated names stay.

Served `x-durindoor-model`, provider, context, attempts and combo stay when
this process wrote them. `withRouteResponseHeaders` records a model only when
the existing header equals the bare model or `provider/model` it was given.
An unmarked header, including a real registry id, does not become that record.
A computed `unknown` leaf replaces an unmarked spoof. A locally recorded bare
id wins over a second computed spelling. Upstream headers never seed the
trusted WeakMap.

The non-stream combo empty-body probe still calls `response.clone().text()`
once. After a strip wrapper, that existing clone tees the shared body, so the
pre-wrapper stream is not the returned body. The probe is unchanged. Direct
opt-out dispatch, where that probe does not run, keeps the same body, zero
clones and zero pulls. `#5802` is not edited.

Original related run, `/var/tmp/dd-orq.BOJk8H/tmp/orq-unit-output.log`:
11 files failed, 139 passed (150); 15 tests failed, 3595 passed (3610).

| # | Failure | Cause |
| --- | --- | --- |
| 1–3 | `combo-credit-fallback.test.js` three `routes a 400 response correctly` cases, line 30 `toBe` | Annotation wraps a new Response. `x-9router-combo` was `true`. |
| 4 | `combo-empty-stream-3463.test.js` `does not touch a successful non-SSE body`, line 140 | Same wrapper identity. |
| 5 | `combo-review-composition.test.js` retry response, line 26 | Same wrapper identity. |
| 6 | `anthropic-credit-quota-21440.test.js` usage-limit fallback, line 279 | Same wrapper identity. |
| 7 | `combo-retry-after-port.test.js` successful fallback, line 116 | Same wrapper identity. No combo-header assertion, so the file stays unchanged. |
| 8 | `media-combo-accounting-failure.test.js` upstream exception, line 86 | Same wrapper identity. No combo-header assertion, so the file stays unchanged. |
| 9–10 | `omni-combo-nonjson-error-classification.test.js` plain and JSON, line 88 | Same wrapper identity. |
| 11 | `omni-grok-empty-payment-model-scope.test.js`, line 147 | Same wrapper identity. |
| 12 | `omni-qoder-model-queue-scope.test.js`, line 253 | Same wrapper identity. |
| 13 | `port9r-5802-resolved-model-headers.test.js` `assertNoUpstreamBrandOrSecrets` line 20, caller line 321 | Genuine defect: the response emitted `x-9router-*`. Fixed by publishing DurinDoor names. The test file is unchanged. |
| 14–15 | `review-w-fallback-model.test.js` HTTP 400 and HTTP 200, line 73 | Combo response identity, not the classifier verdict. |

Fourteen failures were wrapper identity. One was the `x-9router-` prefix.
Pointer fixtures now expect the public combo name where they already asserted
`x-9router-combo`. Status, body, unread, flags and fallback order stay.

Private and custom nodes that have no registry public id still become
`unknown` and `unknown-N`. That dynamic-identity gap is the separate queued
decision-1 fix. It is not implemented here.

Correction evidence, `timeout 295`, `env -i`, private HOME/DATA_DIR/TMPDIR/cache
under `/var/tmp/dd-orq.finish4850/`:

- Attribution files: 2 files / 39 tests, exit 0,
  `/var/tmp/dd-orq.finish4850/tmp/attr-optout2.log`.
- Expanded 17-file gate: 17 files / 178 tests, exit 0,
  `/var/tmp/dd-orq.finish4850/tmp/gate-17-final.log`.
- ESLint on the four production files and ten changed tests: exit 0, no
  diagnostics, `/var/tmp/dd-orq.finish4850/tmp/eslint-final.log`.
- Oxlint with `.oxlintrc.json` on the four production files: exit 0, 0 warnings
  and 0 errors, `/var/tmp/dd-orq.finish4850/tmp/oxlint-final.log`.
- `node scripts/check-docs.mjs`: exit 0,
  `/var/tmp/dd-orq.finish4850/tmp/docs-final.log`.
- `git diff --check`: exit 0, `/var/tmp/dd-orq.finish4850/tmp/diff-check.log`.
  Protected-path name diff is empty. `routeResponseHeaders.js` is the
  authorized provenance handoff only. No manifest, lockfile, `#5802` test,
  affinity, fallback-status or compact file changed.
