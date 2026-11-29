# #4960 models.dev normalization foundation

Status: INCOMPLETE for the whole frozen head. This unit implements pure normalization and provider mapping only.

## Frozen source

Repository: decolua/9router. Base `87a74e1bda3677193c6f71a7e2100c90311f0689`; head `868f9140d32d45bdb0f17ad462a0c2d93857aaa4`.

Only immutable compare/raw URLs were retrieved. Compare URL: https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...868f9140d32d45bdb0f17ad462a0c2d93857aaa4.diff

| Source | SHA-256 |
| --- | --- |
| source.diff | `cee2723376a9b65960c736aa7ae8704c403c7a937db010ff334b4174a55ef6b7` |
| index.js | `693c9898e7475c2cebfd0c06d4e96c75a405b1225eab930c9e4745b184a12c79` |
| providerMap.js | `7b1e8b1cd658cee1b5806fbb364ac650b2f940648f19ec2a0c9b7ac9d6ac02a7` |
| models-dev-normalize.test.js | `9cb192dba8dea595a250ff2dbda98e0121339c07e29a0ff5e2f02e4bec329191` |
| models-dev-provider-map.test.js | `80380d0ceb501a7ee1d2da6d9d4c02ad7a9852344a68038f48823634fa0da3b0` |

Raw files are `src/lib/modelsDev/{index,providerMap}.js` and `tests/unit/{models-dev-normalize,models-dev-provider-map}.test.js` at that exact head under https://raw.githubusercontent.com/decolua/9router/868f9140d32d45bdb0f17ad462a0c2d93857aaa4/.

## Implemented

- `normalizeModel` retains identity, labels/dates, context/output ceilings, input/output modalities, reasoning, explicit tool support and partial pricing. Dollars per million tokens pass through unchanged, including zero. Missing tool support remains unknown.
- `normalizeProviderModels` accepts a caller-held catalog and ordered provider keys. It resolves aliases, preserves exact explicit/manual model IDs, uses a catalog key only when no explicit ID exists, and rejects malformed records. Unknown providers return null models; recognized empty providers return an empty object.
- Provider candidates retain the frozen ordering, exact matching and normalized matching. Local `kimi-coding` and `kimi-coding-apikey` identities map to `kimi-for-coding` as in sharedMetadata. Frozen `codex` imports use `openai`; existing sharedMetadata codex enrichment still uses `openai-codex` and is unchanged.
- Reuses `extractApiCapabilities`, the same pure reader used by sharedMetadata, with a models.dev-only projection. Strict numeric catalog limits reject strings/fractions and use its existing 16,777,216 ceiling. Shared modality case/whitespace normalization is retained. Unlike the permissive upstream implementation, arrays are not records and malformed optional strings fall back. Prototype-named provider keys do not inherit candidates; model keys remain own data properties.

## Ownership and remaining work

No I/O, fetch startup, cache, schema or persisted catalog was added. Metadata import does not select models. Selected membership belongs in aliasRepo/custom model APIs, explicit capability overrides in modelCapabilityOverridesRepo, and imported pricing in pricingRepo. No existing reader/store/provider implementation was changed.

Required follow-up: fixed-source bounded fetch/cache and freshness, management authorization and proxy/redirect handling, server-held source validation, import and bulk selection APIs, persistence and round-trip readback through the existing stores/readers, then UI wiring after existing holds clear. No holds are removed by this foundation. No account/live or whole-head parity claim is made.

## Runtime evidence

The focused gate passed: one file, 50/50 tests, Vitest 4.1.12, exit 0. The new file retains both frozen literal test sets and adds synthetic mixed-provider, explicit/manual identity, invalid numeric/schema, modality, pricing-unit and prototype-key cases. Assertions compare runtime output to literal expectations. Fixture prices are not verified live prices.

Command, from a private environment with only PATH, LANG/LC_ALL, TZ, CI, HOME, DATA_DIR, TMPDIR and XDG_CACHE_HOME: `test -s internal/docs/port-reports/4960-models-dev-normalization.md && cd tests && test -f unit/models-dev-normalization-4960.test.js && timeout 295 node node_modules/vitest/vitest.mjs run unit/models-dev-normalization-4960.test.js --maxWorkers=2`.

First attempt at starting SHA `192afe2e4a91d96c49ae897f610c7b3003bc3b95` exited 1 before collection: `MODULE_NOT_FOUND` for this checkout's `tests/node_modules/vitest/vitest.mjs`. No assertion ran. Narrow filesystem inspection confirmed absent root/test dependency directories and an existing parent installation. Local ignored symlinks to those already installed dependencies corrected the checkout setup without network or package changes. The identical focused command then passed. No broad retry was run.

Private raw evidence: first failure `/var/tmp/dd-orq.PSazEB/gate.log`, exit and head files alongside it; successful focused check `/var/tmp/dd-orq.szBVLo/gate.log`, exit and head files alongside it. `git diff --check` passed. No full suite, build, browser, account, provider network or live persistence check was run.

## Anti-slop correction

The orchestrator rejected foundation commit `89f70487a7b5dbc05b238d35bd41c42ee94fac97`: `pnpm run lint:anti-slop` exited 1 with seven diagnostics. Five were `no-runtime-typeof` and two were `no-conditional-empty-object-spread`. Before editing, the same command reproduced the failure and a two-file oxlint JSON run isolated all seven locations. Evidence is under `/var/tmp/dd4960-fix.nAtcmO`: `head`, `anti-slop.log`, `exit`, and `narrow.json`.

The correction reuses existing `isRecord`/`isString` predicates from `src/shared/utils/typeChecks.js` and builds numeric limit properties through explicit assignments. The existing lint rules already reject these mistake classes, so no gate, baseline, schema or new enforcement mechanism was changed. The generated anti-slop bundle changed during the gate build and was restored to its original tracked bytes to keep this unit scoped.

After correction, scoped oxlint passed with zero diagnostics. `pnpm run lint:anti-slop` passed with zero diagnostics across 3506 files, exit 0. The focused normalization test file passed all 50 tests with `--maxWorkers=2`, exit 0. Both commands used private HOME/DATA_DIR/cache/temp directories and a 295-second ceiling. Logs are `/var/tmp/dd4960-fix.nAtcmO/narrow-fixed.json`, `/var/tmp/dd4960-fix.nAtcmO/anti-slop-fixed.log`, and `/var/tmp/dd4960-fix.nAtcmO/tests-fixed.log`. The pnpm wrapper also performed dependency setup and package-registry checks before the initial lint reproduction; no provider calls or live-price checks were made. Whole-head #4960 remains incomplete as described above.
