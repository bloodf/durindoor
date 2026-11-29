# Frozen #4989: current CLI configuration writer display names

Scope: OpenClaw and OpenCode configuration writers only. Callable model IDs,
selection and ordering stay unchanged. Labels without an independent saved name
use the pure frozen-source formatter: `claude-opus-5-5` becomes exactly
`Claude Opus 5.5`. Saved custom/curated labels win. Unknown IDs use source token
formatting (for example `oc/space-bunny-free` becomes `Space Bunny Free`), while
the callable ID remains exact. OpenCode preserves existing model metadata;
OpenClaw preserves independently named matching entries in both provider and
per-agent model arrays. No client activation or update was performed.

## Immutable source and current runtime

Frozen base: `87a74e1bda3677193c6f71a7e2100c90311f0689`.
Frozen head: `91f0e634f82187304c96a12d2c29105a520f4cda`.
Read-only stored exact comparison: `/tmp/e14-exact-diffs/4989.diff`, 14 paths,
SHA256 `618ff4700f14c7ce1d2e4a03e1166bfeb1b8221e4a1e1b39434f157f81147721`.
No mutable upstream lookup was used. The ESM formatter is ported from that diff;
no model catalog engine, network lookup or one-model special case was added.
Qualification: `frozen-sync-qualification-a.md`, display-name section; previous
status: `9router-freeze-pr-dispositions-0276-0300.md`, #4989 residual row.

Current CLI `cli/src/cli/menus/cliTools.js` chooses IDs and
`cli/src/cli/api/client.js` posts them to `/api/cli-tools/${tool}-settings`.
The real current route POSTs, atomic filesystem writes and GET readback are
exercised offline. Fixtures isolate HOME, XDG config and agent directories below
private temporary roots; executable detection and fetch are mocked. No live
client, process launch, provider account or host configuration was exercised.

## Remaining source facets (read-only)

All 14 source paths were inspected in the immutable diff. This closes only the
two current writer routes and their shared ESM formatting facet:

- Source `cli/src/cli/commands/connectTools.js` and its CommonJS helper are not
  copied: current CLI delegates to API writers. Its source OpenCode facet is
  covered here; source Droid/Crush/Pi direct-writer facets remain unqualified.
- Copilot, Crush and Droid settings routes still emit raw `name`/`displayName`
  values. Pi's current metadata-preserving merger uses `merged.name || id`.
  Those four client writers remain outside this patch.
- `/api/models` still uses `row.name || row.id`; `/api/v1beta/models` uses
  `model.name || model.id`. `/api/v1/models` now delegates to `buildModelsList`
  and `_shared.js` (`display_name` fallback). Their source display metadata
  facets remain unqualified; existing catalog metadata is not whole-head parity.
- Source ESM/CommonJS parity and helper test files are read-only reference
  facets. Local fixtures assert literal source expectations through current
  writers, rather than claiming standalone CommonJS parity.

## Failure capture and verification

Starting local SHA: `0a4cb12786d74478f2de3a04f1bab05015ac2bc5`.
The orchestrator reported command `checks`, exit 1, with Devin revoked-session
logs but no failing assertion or original candidate SHA. That excerpt alone
cannot establish a Devin regression. No protected assertion or gate was changed.
Raw local receipts: `/var/tmp/dd-4989.4TgT6W/` (outside the repository).

All local Vitest invocations used a scrubbed `env -i`, private HOME/DATA_DIR/
TMPDIR/cache, `timeout 295`, `--config tests/vitest.config.js`, and
`--maxWorkers=2`, from the repository root. No broad gate retry was run.

1. Initial writer run exited 1: dependencies were absent. Existing installed
   root/CLI/test dependencies were linked locally, without lockfile changes.
2. First collected fixture run exited 1 due to an incomplete `os` mock; corrected
   the fixture to preserve actual architecture exports.
3. Narrow red run: `node tests/node_modules/vitest/vitest.mjs run --config
   tests/vitest.config.js tests/unit/cli-writer-display-names-4989.test.js
   --maxWorkers=2`, exit 1, 3 failing tests: expected `Claude Opus 5.5`, received
   `claude-opus-5-5` (`repro-assertion.log`).
4. After implementation, same command plus
   `tests/unit/devin-desktop-provider.test.js`: exit 0, 32 tests passed
   (`focused.log`), including the rejected-session/redaction fixture unchanged.
5. Final writer checks include the new writer fixture and existing
   `opencode-settings-jsonc.test.js` and `opencode-settings-effort-variants.test.js`;
   exit 0: 3 files, 17 tests passed (`writers-final.log`).
6. `git diff --check` exited 0.
7. Scoped ESLint command: `node node_modules/eslint/bin/eslint.js
   src/shared/utils/modelDisplayName.js
   src/app/api/cli-tools/openclaw-settings/route.js
   src/app/api/cli-tools/opencode-settings/route.js
   tests/unit/cli-writer-display-names-4989.test.js`, exit 2 before linting:
   installed `eslint-config-next` cannot resolve
   `next/dist/compiled/babel/eslint-parser` (`lint.log`). No config/selector
   changes or unchanged retry were used to bypass this dependency failure.

No full suite, build, browser, live-client test, PR, push or merge was run.
Failure baseline unchanged. This is a bounded writer port, not full #4989 parity.

## Gate-3 bounded lint repair

Preserved candidate `668fd3a1d1bf6314f668e0cf3c0d363aa70ecbe3` by
cherry-picking it onto starting SHA `b52abf2bad787ee9f20afd49b7907021ef20679a`.
The resulting pre-repair SHA was `d52fcaf523`.
The reported earlier `checks` exit 2 was a shell parse failure,
`/bin/sh: 1: Syntax error: "(" unexpected`; it supplied no failed assertion.

Before editing, `timeout 295 pnpm run lint:anti-slop` exited 1 and reproduced
all three `anti-slop(no-runtime-typeof)` diagnostics in `modelDisplayName.js`:

- Line 59: `typeof value === "string"` in `leafOf`.
- Line 148: `typeof idOrSlug === "string"` in `resolveModelDisplayName`.
- Line 149: `typeof explicitName === "string"` in `resolveModelDisplayName`.

Each reported: "A `typeof` check narrows a representation without establishing
its contract. Parse input at its I/O boundary, then branch on the domain value."
The repair imports the existing canonical `isString` predicate and uses it at
those three input checks. Trimming, explicit-name precedence and fallback stay
unchanged. Writer routes and every test/expectation are unchanged from the
preserved candidate; no baseline, selector or suppression was changed.

Raw receipts are in `/var/tmp/dd-4989-lint.zAd0BI/`: `before.sha`,
`before.log`, `before.exit`, `after.log`, `after.exit`, `writers.log` and
`writers.exit`. Commands used scrubbed `env -i` with private HOME, DATA_DIR,
TMPDIR and XDG_CACHE_HOME, each with a 295-second timeout.
After repair, actual `pnpm run lint:anti-slop` exited 0 with zero diagnostics
across 3,513 files. From `tests/`,
`node node_modules/vitest/vitest.mjs run unit/cli-writer-display-names-4989.test.js --maxWorkers=2`
exited 0: one file, 12 tests passed. `git diff --check` also passed.
The lint command installed its root dependencies locally on its first run;
existing test dependencies were linked without tracked dependency changes.
The generated lint bundle was restored after validation.

Remaining writer/API facets listed above are still unqualified. No live-client,
full-head, full-suite or build acceptance is claimed by this lint repair.

## Qualified integration replay

Preserved the owned tree of candidate `0a5ed74399b73da1d1d86098a883604b9b2958b3`
on private integration `8389fb9bfe4360d1a0f7969e4ee5e90f9afb83b9`. Before the
checks, the five owned blobs matched that candidate, including the `isString`
guards. Codex default `cx/gpt-6.1-sol` and the foreground CLI port were not
edited. No schema, lockfile, selector, baseline or expectation change.

`passkeyMode` is present on this integration. Settings completeness
`tests/unit/review-r-settings-complete.test.js` passed from the repository
root: exit 0, 1 file, 2 tests. The same file started from `tests/` exited 1
before collection with `Cannot find package 'jose'` because that Vitest root
does not see the root install. That is a resolver layout miss, not a missing
settings key.

Focused writer command, scrubbed `env -i`, private HOME/DATA_DIR/TMPDIR/cache,
timeout 295, `--maxWorkers=2`: exit 0, 1 file, 12 tests. Actual
`pnpm run lint:anti-slop`: exit 0, 0 diagnostics across 3,531 files. The three
`no-runtime-typeof` diagnostics captured above are not present in this tree.
Receipts: `/var/tmp/dd-4989-replay.VRWCGQ/`. No broad gate, live client, build
or full-head claim. Remaining writer and API facets above stay unqualified.
