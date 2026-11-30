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

## Decision-1 public identities

The historical paragraph above records the wiring commit. This later caller
correction closes the registry-membership half of that gap. It does not claim
a live provider or a whole-release pass.

`publicRouteModel` accepts a registry id, alias, or `aliases` entry plus the
actual model name. `registry.models` membership is not provenance. A canonical
provider may serve a non-seeded custom or discovered model. A pin
(`|fp|`) is still `unknown`.

Requested identity is independent. A request that is itself a registry leaf
stays, even when the resolved leaf is `unknown`. A non-private spelling stays
only when the resolved leaf is public. A custom node id, a pin, an unresolved
bare name, or an upstream header cannot mint a public name. Unproven combo
positions stay `unknown-1`, `unknown-2`, and so on.

Compatible nodes stay `unknown`. `getModelInfo` matches `node.prefix` and
returns `{ provider: node.id, model }`. `resolveModel` copies those two fields
onto `ctx`. The configured public prefix is not on the caller. Inferring it
from the request string would trust an unconfigured prefix. No second
`getProviderNodes` or `getModelInfo` lookup was added.

Handoff required before a configured prefix can be published. Do not implement
it in this write set:

- `src/sse/services/model.js`: when the match is the configured prefix, return
  `publicProvider: node.prefix`. A raw node id match must not set it.
- `src/sse/handlers/chat/singleModel/resolveModel.js`: copy `publicProvider`
  onto `ctx`.
- `src/sse/handlers/chat/singleModel.js` can then pass that field into
  `annotateChatDirectResponse`.

That paragraph records the residual before this write. The configured-prefix
section below closes it. `resolveModel.js` and `context.js` stay unchanged.
An unconfigured prefix still does not resolve to that node and is not published.

Real chat success handlers spread `resolvedModelHeaders(provider, model)`, so
the core model header is `provider/model` (for example `openai/gpt-4o`), not a
bare name. The new fixture does the same. With route metadata off, that core
model header and its context window stay, and the new route fields are absent.
`withRouteResponseHeaders` does not add provider or attempts on that path.

A locally recorded served model is kept when the attribution leaf is `unknown`
only if the value is safe: a registry-qualified name, or a bare name with no
provider prefix. A pin, a private node id, or any other non-registry qualified
prefix is dropped, including the `provider/model` value `resolvedModelHeaders`
wrote for that node. Context window and attempt count stay. A registry
`x-durindoor-provider` stays. A node id, pin, or other non-registry provider
header is removed. The direct node dispatch therefore keeps context and
attempts and does not keep `nodeId/model`. The protected combo contract that
records a bare safe name is unchanged, because combo finish does not call this
scrub.

### Rejected generic findings

F6 and F7 are not frozen-contract defects. Frozen source uses
`selectedModel: "failed"` on exhausted responses. `currentAttempts` is
`unique(attemptedModels.map(safeToken))`, and `fallbackCount` uses that unique
list. A native exhausted `model: "failed"` response has
`servedRouteProvenance = null`. A repeated exact public model dedupes and the
fallback count stays 0. This correction does not unify `failed` with
`unknown`, does not change helper dedup, and does not count physical accounts.

The only adapter-specific risk would be two already-proven public aliases
collapsed to one canonical id before that helper. The real-resolver fixture
does not put two such aliases in one attempt list. The `cx/...` case is one
direct leaf whose requested spelling stays `cx/...` and whose resolved id is
`codex/...`. No deviation is shown. No extra case was added. F8's requested
public identity is the correction above. The dynamic node prefix remains the
handoff. F9 has no demonstrated bug and no change.

### Evidence for this correction

`timeout 295`, `env -i`, private HOME/DATA_DIR/TMPDIR/cache under
`/var/tmp/dd-orq.public4850/`. Root `pnpm install --frozen-lockfile` reused
the store, downloaded 0 packages, and did not change a lockfile. `tests/`
uses the parent tests `node_modules` because `tests/pnpm-lock.yaml` matches.
No full suite, build, service, or provider traffic.

- Seven-file Vitest, 7 files / 71 tests, exit 0,
  `/var/tmp/dd-orq.public4850/tmp/vitest.log`.
- ESLint on `open-sse/services/combo.js` and
  `tests/unit/route-attribution-public-models-4850.test.js`: exit 0,
  `/var/tmp/dd-orq.public4850/tmp/eslint.log`.
- Oxlint `.oxlintrc.json` on `open-sse/services/combo.js`: exit 0, 0 warnings
  and 0 errors, `/var/tmp/dd-orq.public4850/tmp/oxlint.log`.

Residuals of that correction: `resolveModel.js`, `context.js`,
`postProcess.js`, and both route-attribution modules stayed unchanged. The
scrub lives in the combo adapter. An unresolved bare name still 404s with that
name in the body and is not annotated. Operator-off still leaves a
registry-qualified core model header. The compatible-node public prefix is no
longer withheld; see the next section. No live provider and no whole-release
claim.

## Configured public prefix

`getModelInfo` returns `publicProvider: node.prefix` only when the request
matched that configured prefix. A raw node id, a pin, an empty prefix, a prefix
equal to the node id, or a prefix that is itself a custom provider id does not
set it. Registry providers are unchanged. `resolveModel` already keeps the
whole result on `ctx.modelInfo`, so this write does not copy the field again
and does not call `getProviderNodes` or `getModelInfo` a second time.

`handleSingleModelChat` passes `publicProvider` only when
`ctx.modelInfo.provider` is still `ctx.provider`. The combo adapter accepts it
only for that private node. A prior direct leaf is kept, so a vision reroute
cannot reuse the outer prefix as the served model. A request proved by this
field stays when the served leaf is `unknown`. The request string alone is not
proof. Execution still dispatches `node.id` and the stripped model. The
executor payload stays `{ provider, model }`.

On success, the existing scrub replaces a leaking `x-durindoor-provider` node
id with the proved prefix. Route headers use `prefix/model`. The node id is
absent. Operator-off adds no route fields and does not leave the node id.
Combo attempts record the proved leaf. Unique-list fallback math and the
exhausted `failed` sentinel are unchanged. `unknown-N` remains for raw ids.

Detail and the private-env counts are in
[4850-configured-prefix.md](./4850-configured-prefix.md).

## Delivery checkpoint — 2026-11-30

The production caller wiring and configured public-prefix behavior recorded
above were delivered in [DurinDoor PR #2828](https://github.com/bloodf/durindoor/pull/2828),
public commit
[`8213230`](https://github.com/bloodf/durindoor/commit/821323012958ed0c4a178fb3a9826ac19795b5a3).
Its tree `64937f4152517a456a85a86d90a872214729cec8` matches the qualified
candidate [`e56e5a7`](https://github.com/bloodf/durindoor/commit/e56e5a7bc4b256069eaf376caf51b9e55284acc5)
exactly. This records the scoped production-wiring/configured-public-prefix
delivery described in this report; it does not change the historical F6/F7
conclusions or expand the raw-id, privacy, error, or accounting guarantees.

The prior full-CI result is bound to qualified `e56e5a7` and the same shipped
tree: run `47477` passed, with 0 unexpected failures, 8 expected failures and
116 configured skips across 12 configured batches. It is historical checkpoint
evidence, not a run on this documentation head or evidence for later private
changes. This is scoped runtime delivery only; it does not establish v5,
all-upstream, or release readiness. Current PG18 boot, static/public
composition/catalog, and PromptQL source acceptance remain separate.
