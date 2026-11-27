# Three-state visibility catalog and management API

## Source and scope

Source: OmniRoute #21433, pinned at `51315bea24c743dea91f604a5b74828ddedbcea1`.
Implementation base: `4224bab44f96f7d2b8e11655987a256f39857cb1`.

Read the routing-scope report, core-storage report, gateway-auto report, and the pinned upstream implementations of `src/app/api/provider-models/route.ts` and `src/app/api/v1/models/catalog.ts` from the local Git object database. The upstream management route returns explicit visibility buckets plus the provider default and accepts global or modality-specific visibility writes. The upstream catalog excludes models blocked from direct use and treats saved-combo membership separately.

This unit adds the public catalog and management API integration over DurinDoor's existing model builder and foundation store. It does not port unrelated upstream custom-model CRUD, context overrides, output overrides, or health-mark bookkeeping. The dashboard controls remain a separate required unit for complete feature parity. No UI parity is claimed here.

## Resulting behavior

`GET /api/provider-models?provider=<id>` checks the existing management guard before reading storage. It returns source-shaped explicit `records`, `hiddenModelsByProvider`, `combosOnlyModelsByProvider`, `explicitVisibleModelsByProvider`, and `providerCombosOnly`. Without a provider it returns all explicit records and buckets. The optional `modality` query selects the bucket resolution, defaulting to `chat`. Provider inheritance never creates model rows.

`PATCH /api/provider-models?provider=<id>` accepts query `modelId` or `model`, body `modelIds`, or both. It accepts `visibilityMode`, optional `modality`, and legacy boolean `isHidden`. A supplied invalid mode returns 400 even when the legacy field is valid. A valid mode wins over the legacy field. The foundation store normalizes matching recognized provider/node qualifiers while preserving vendor slashes, and atomically merges the batch. A scoped write changes only that modality; a global write preserves modality overrides. Neither operation writes settings, disabled models, provider credentials, or API keys.

The public model builder loads one visibility snapshot and reuses a lookup per modality. Direct entries remain subject to their existing catalog restrictions, then must resolve to `visible`. Thus `/v1/models` and the actual detail endpoint, `src/app/api/v1/models/[...model]/route.js`, omit `hidden` and `combos_only` direct entries. The detail route retains slash-containing upstream IDs. Its existing catalog lookup already supplies the filtering; the route change documents that boundary.

Saved-combo metadata filters concrete members after server-side alias/node resolution. `combos_only` targets still contribute capabilities and limits. Hidden targets do not contribute, including through nested combos. This applies both to normal catalogs and to the existing combo-only exposure setting. Stored combo records remain unchanged. Existing explicit combo capability overrides retain their existing semantics.

Visibility resolution remains the foundation contract: valid modality mode, valid global mode, boolean legacy modality flag, boolean legacy global flag, normalized provider default, then visible. Legacy false explicitly means visible. Existing exposure allow/deny lists remain catalog/auto restrictions. The gateway's disable/API-key 403 checks and subsequent visibility 404 checks are unchanged and covered by the related gateway tests. `/api/models/disabled` is unchanged. There is no disabled-model migration or inherited-default persistence.

## Validation and isolation

All dependency installation and runtime checks used the supplied `run-isolated-evidence.py` wrapper. Its allowlisted child environment supplies private HOME, DATA_DIR, temporary directories, and caches under `/var/tmp`, without provider or publisher credentials. Root and tests dependencies were absent and were installed with frozen lockfiles and lifecycle scripts disabled. No CLI install was needed for these focused checks.

The first wrapper invocation refused to run because it inspected older AI-attributed commits outside this unit. Subsequent invocations set `ORQ_BASE_SHA` to this unit's implementation base. No prior commits or identities were rewritten. Every command had an outer 295-second timeout with a five-second kill grace, and nested test commands had ceilings of at most 300 seconds.

The final assigned payload passed with 17 tests:

```sh
cd tests && timeout 300 node node_modules/vitest/vitest.mjs run unit/parity-visibility-catalog-api.test.js --maxWorkers=2
```

Final assigned evidence: `/var/tmp/durindoor-evidence-0hq08l4k/home/test.log`.

The tests assert literal HTTP responses and real KV results for authentication denial, invalid supplied modes, valid-mode precedence, explicit buckets, provider inheritance, registered aliases, node prefixes, slash IDs, scoped batches, concurrent merges, disabled-store preservation, public listing/detail visibility, custom output prefixes, legacy false, API-key catalog policy, and nested combo metadata in both exposure modes. Catalog fetches in this new test are stubbed offline.

Seven related files passed with 234 assertions:

```text
unit/parity-visibility-core-storage.test.js
unit/parity-visibility-gateway-auto.test.js
unit/hide-paid-models-build-list.test.js
unit/build-models-list-compatible-allowlist.test.js
unit/model-exposure-list-buildModelsList.test.js
unit/dashboard-guard.test.js
unit/review-x-route-policy.test.js
```

Evidence: `/var/tmp/durindoor-evidence-fmv2ec9v/home/result.json` and `test.log`.

An initial additional command misspelled the bare-model lookup selector as `unit/port9r:3871:bare-model-lookup.test.js`. That file was not collected, so it is excluded from the seven-file count. The corrected selector is included below.

The additional four-file run initially failed two assertions: concurrent fresh-database initialization reported `database is locked`, and a legacy mock exposed a redundant fallback from the catalog settings reader to the localDb settings reader. The catalog now uses its existing settings result directly, with the foundation KV and node readers for the snapshot. The four files were rerun with separate private DATA_DIR values so their initial migrations cannot collide:

```text
unit/port9r-3871-bare-model-lookup.test.js
unit/models-route-catalog-latency-5100.test.js
unit/build-models-list-noauth.test.js
unit/v1-models-visible-allowlist.test.js
```

Additional evidence: `/var/tmp/durindoor-evidence-nbmwk2xi/home/`, with one JSON report and log per file. That run passed 27 assertions and failed the latency case with `STACK_TRACE_ERROR` after its 30-second test timeout. A fresh visibility read had delayed discovery until after the test advanced its fake clock. Visibility storage now loads lazily before metadata projection, so an empty combo roster does not delay starting live discovery. The focused latency rerun passed all six assertions, and the final assigned-plus-latency run passed 22 assertions. Evidence: `/var/tmp/durindoor-evidence-hg7lr_io/home/result.json`.

The failed additional-run payload was:

```sh
cd tests && timeout 280 node node_modules/vitest/vitest.mjs run unit/port9r-3871-bare-model-lookup.test.js unit/models-route-catalog-latency-5100.test.js unit/build-models-list-noauth.test.js unit/v1-models-visible-allowlist.test.js --maxWorkers=2 --reporter=json --outputFile="$HOME/result.json"
```

Its retained stdout/stderr and JSON report are `/var/tmp/durindoor-evidence-1l88m0jd/home/test.log` and `result.json`. The errors were `Error: database is locked` and `No "getSettings" export is defined on the "@/lib/localDb" mock`. The separate-data latency failure is retained at `/var/tmp/durindoor-evidence-nbmwk2xi/home/models-route-catalog-latency-5100.test.js.json` and its adjacent `.log` file.

A final eleven-file rerun uses separate DATA_DIR values per file and the same two-worker limit. Its evidence is `/var/tmp/durindoor-evidence-hjy6fz79/home/`. All eleven files passed with 262 assertions and zero failures on the final production code. Together with the final assigned file, the scoped checks cover 12 files and 279 passing assertions.

Full root `pnpm run lint` passed. After the final source adjustment, changed-source ESLint and `pnpm run lint:anti-slop` passed with zero diagnostics across 3413 files. Final lint evidence: `/var/tmp/durindoor-evidence-mtkzhlgg/home/lint.log`. The generated lint bundle was restored. `git diff --check` passed.

The failure baseline, generated indexes, secrets, host services, machine settings, website, and CLI sources are untouched. No agents, GitHub writes, or force pushes were used. The full local CI/build and independent review were not run in this bounded unit, so this report does not establish merge eligibility.

## Commit record

Implementation commit: `7eb9f30f1b1b4521ee49f4c55317d1b0446e6b4b`. Immediately after that commit, `git status --porcelain` produced no output. Both author and committer are Heitor Ramon Ribeiro, `1626923+bloodf@users.noreply.github.com`, set only for the isolated commit command. This report-only follow-up records the implementation SHA without a self-referential commit hash. No source or tests changed after the passing final runs. The completion message records the final report commit and its clean status.
