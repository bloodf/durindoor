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
