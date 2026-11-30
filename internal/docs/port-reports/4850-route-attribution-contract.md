# Frozen #4850 attribution foundation

Foundation implemented; whole frozen head remains INCOMPLETE. Direct, combo and compact caller integration is required after actual file handoffs. No account or live-provider claim is made. Existing provider behavior and shared-file holds remain unchanged.

Source is exclusively `decolua/9router` base `ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8`, head `dac5e9a38d35b5b1e569637d7e16134f5a2239c7`. The recovered immutable compare has SHA-256 `fe9b6bccf7c075bfc9fe838894d3182271755ba4e90fbb2e180e2befcd770ddf` per `frozen-sync-b-recovered-source.md`.

Inspected immutable raw files under `https://raw.githubusercontent.com/decolua/9router/dac5e9a38d35b5b1e569637d7e16134f5a2239c7/`:

| Path | SHA-256 of fetched bytes |
| --- | --- |
| `open-sse/config/runtimeConfig.js` | `e308143e9bda2a4a81e252dae471064f5280eaaa4449e32dc53aefa7367e748b` |
| `open-sse/services/routeAttribution.js` | `fb780ec18c139295c2c2c97b90662c3977cee82845f8515806e071e33f360b24` |
| `tests/unit/combo-route-attribution.test.js` | `cb00aa69dcd252600b36ac04a3efe2d5c00e343381ee654aeef03524f9573fe0` |

The owned constants module preserves all nine literal names, 160-character tokens and 32-entry lists. Helpers preserve status, statusText, unrelated headers and the identical body object without reads, tees or buffering. Direct and nested combo annotation composes requested/resolved identities, route paths, attempts and fallback counts. Failed selection uses caller-supplied `selectedModel: "failed"`; this module does not select routes or infer failure from HTTP status.

Security adaptations: only primitive string public names are accepted, and caller extras such as credentials and connection IDs are ignored. Callers must supply trusted public names, never secrets. Sanitization is not secret detection. Nested composition uses private WeakMap metadata on the exact locally annotated Response, never upstream attribution headers. Cloning or reconstructing that Response loses this trust; callers must annotate after any reconstruction. Existing attribution headers are replaced. Unrelated headers are retained, so upstream credential-header filtering remains the transport's responsibility. CORS exposure preserves existing names and adds all attribution names case-insensitively, independently of the attempt bound.

Offline evidence uses literal runtime expectations in `tests/unit/route-attribution-contract-4850.test.js`, not handler integration or static substring checks. A zero-high-water-mark stream checks zero pulls after a microtask, identical body identity and later byte consumption. Fixtures cover nested `outer-combo,inner-combo,provider/model-b`, fallback/failure, forged upstream values, ignored credential inputs, control characters, bounds, CORS and null bodies.

Validation: the prescribed private-environment focused Vitest command passed, 1 file / 8 tests, exit 0, with `--maxWorkers=2` and `timeout 295`. Raw output is `/var/tmp/dd-orq.Nq5TM0/result.log`. Tested working tree base SHA was `192afe2e4a91d96c49ae897f610c7b3003bc3b95`.

First failed command was the same focused Vitest command, exit 1 at that base SHA, before collection with `MODULE_NOT_FOUND` for `tests/node_modules/vitest/vitest.mjs`; there was no failed assertion. Raw failure is `/var/tmp/dd-orq.4Y74EO/result.log`. Narrow inspection confirmed missing worktree dependencies and existing parent dependencies. Local ignored symlinks to the parent's root/test node_modules corrected setup without installing or changing dependencies. Only the focused file was retried. No full suite, build, browser or provider network was run. No baseline entries or gate selectors changed.

## Gate correction

The orchestrator's `pnpm run lint:anti-slop` rejected foundation commit `4a382ca71b425c819f44bbada9a052fa4e5519bd`, exit 1, for two `anti-slop/no-runtime-typeof` diagnostics in `safeToken` and `list`. A one-file oxlint reproduction returned the same two errors, exit 1; raw evidence is `/var/tmp/dd-orq-fix.FR4b3e/repro.log`. Both public-name decoders now use the existing shared `isString` boundary predicate, matching other open-sse utilities and preserving rejection of objects without coercion. No lint rule, baseline or gate selector changed. Correction validation passed: one-file oxlint, zero diagnostics, exit 0 (`/var/tmp/dd-orq-fix.iuYFbR/lint.log`); focused Vitest, 8/8 tests, exit 0 (`/var/tmp/dd-orq-fix.UOf9qO/tests.log`); requested `pnpm run lint:anti-slop`, zero diagnostics across 3506 files, exit 0 (`/var/tmp/dd-orq-fix.7lOacY/gate.log`). Fixtures additionally reject boxed strings and spoofed string tags. The primitive-only check prevents an object with a string tag from entering string operations.

Execution deviation: the `pnpm` wrapper unexpectedly performed dependency setup and registry supply-chain requests before lint despite this task's network restriction. Its log reports zero downloaded packages. No provider traffic was performed. The generated tracked lint bundle was restored; no dependency manifests or lockfiles changed.

## Current fork adaptation

Historical source, validation, and the gate failure above stay as recorded.
This note is the current DurinDoor adaptation. It is not a live-provider or
whole-release claim. The foundation modules
`open-sse/config/routeAttribution.js` and `open-sse/services/routeAttribution.js`
are unchanged. Production wiring and the later public-identity correction are
caller-side.

Nine frozen source names publish as eight DurinDoor headers. `x-model` and
`x-9router-model` share `x-durindoor-model`. The other names are
`x-durindoor-requested-model`, `x-durindoor-route-path`,
`x-durindoor-resolved-provider`, `x-durindoor-resolved-model`,
`x-durindoor-fallback-count`, `x-durindoor-attempted-models`, and
`x-durindoor-combo`. `x-durindoor-combo` carries the public combo name, never
the flag `true`.

`DURINDOOR_ROUTE_HEADERS` values `0` and `false` (case-insensitive, no trim)
block the new route fields on direct, combo, and error responses. That path
still strips the nine legacy names and their CORS tokens. A registry-qualified
core model header and its context window, written by `resolvedModelHeaders`,
stay. A core header that is a pin, a private node id, or a non-registry
qualified prefix does not.

Local provenance is an in-process WeakMap. Upstream headers never seed it.
`displayValues` may restore a locally recorded safe model over the attribution
spelling. Cloning or reconstructing a Response drops foundation trust.
Callers re-annotate after reconstruction through `preserveRouteResponse`.

Actual gate files for the caller wiring and the public-identity correction,
not a whole-release set:

- `tests/unit/route-attribution-contract-4850.test.js`
- `tests/unit/route-attribution-production-4850.test.js`
- `tests/unit/route-attribution-public-models-4850.test.js`
- `tests/unit/combo-success-affinity-5316.test.js`
- `tests/unit/port9r-combo-fallback-status-4823.test.js`
- `tests/unit/codex-compact-route.test.js`
- `tests/unit/codex-compact-chatcore.test.js`
