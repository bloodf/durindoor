# #5433 combo prompt storage and API foundation

Frozen source is `decolua/9router` commit `4ee6fdc64eda9dd7e78d62324b49c52bfab7a1d7`, compared with base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`. [Immutable source comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...4ee6fdc64eda9dd7e78d62324b49c52bfab7a1d7). The preserved candidate started from `b619f813c98fb4cc662977d1f14cc5bd90a8fdd4`. This revision started at `6b94208979` and merged candidate `0ffe9ba8e796374e79d9ad642d2f975ad3930446` before fixing the generator and atomic create path. Both pre-merge registries ended at 38. Read the [prior combo residuals](1072-combo-history-residuals.md), [E12 reconciliation](nov28-9router-existing-evidence-03.md) and owner decision `decision-15-canonical-contracts.md` before editing. This report covers the bounded relational storage unit, not whole-source parity.

## Readers, writers and compatibility

- Repository `rowToCombo` serves list, ID, name, routing lookup and pruning reads. `createCombo` and `updateCombo` write the relational row under the existing graph lock and validation. Prompt-only patches preserve weights, invariants, capabilities, connection restrictions, pruned steps and `noLog`.
- REST GET reads the repository. PUT already forwards supplied fields through managed validation. POST forwards supplied, normalized prompts through managed creation into the repository single INSERT and transaction, including noLog. Omission uses the repository null default. An injected later noLog write failure rolls back the combo INSERT; retry then succeeds. Target and metadata validation remain in the manager.
- Full `exportDb`/`importDb` and selective `transferCombo`/`importSelectiveDb` include the nullable field. Selective transfer adds only this field to its allowlist. Missing fields on either import become null, including replacement of an existing combo. Existing provider selection, secret filtering and `noLog` behavior stay in place.
- Legacy JSON startup import omits this column and therefore receives SQL NULL. It remains unchanged. Independent, ordered `settings.comboPrompts` remains unchanged. No `comboStrategies.customPrompt` fallback was introduced.

The shared normalizer trims strings and maps non-strings or trimmed-empty strings to null. Create omission means null. Update omission preserves the prior prompt; an explicitly supplied null, non-string or empty string clears it. Explicit JavaScript undefined also clears, although JSON callers cannot send undefined.

## Additive migration and rollback

Both current `orq/tp5znk/integration` registries were rechecked before allocation and ended at 38. Version 39 is `combo-custom-prompt` in both engines. No historical gap or other migration changed. Fresh schema contains nullable TEXT and schema version 39. Version 40 remains for the later passkey table handoff.

Migration 39 uses the existing engine-aware column reflection helper. It adds only `combos.customPrompt` when missing. PostgreSQL uses schema-qualified information-schema reflection and quoted portable ALTER TABLE; it is a real upgrade, not a stamp-only migration. A transaction failure leaves schema and migration markers unchanged. Retrying applies once; direct replay preserves existing prompts; reopening does not replay a recorded upgrade.

Code-only rollback leaves the nullable column and migration metadata in place. Old named-column reads/writes continue working and old inserts receive null. The offline fixture executes those old writes after upgrade and verifies the prompt survives. No destructive contraction, credentials migration or stored-key rewrite is part of this unit.

## Evidence and handoff

The focused suite uses temporary SQLite files, real repository and REST handlers, full and selective import/export, legacy omitted fields, independent settings, exact opaque provider/API-key bytes, injected migration failure, replay, reopen and an offline PostgreSQL reflection facade. It checks fresh PostgreSQL DDL through the existing translator. No live PostgreSQL service or account was used. The facade proves adapter SQL and parameters, not a live PostgreSQL server execution.

Protected `combo-invariants.test.js` and `combo-management.test.js` were not edited. The storage suite includes a SQLite trigger that rejects an INSERT without the requested prompt, and another that aborts the subsequent noLog write to prove rollback and successful retry. Managed create omits unsupplied fields so existing management callers retain their argument shape.

The authorized tooling handoff adds canonical 39 to the generator registry and emits a PostgreSQL re-export of the real engine-aware SQLite module, following migration 38. The generator test copies the actual generator and migrations into a disposable directory, deletes generated 39 and registry output, regenerates both, checks literal registration and non-noop source semantics, and repeats generation/check without drift. Historical migrations and the checker remain unchanged.

Required named followups are trusted runtime wiring through direct/nested/fusion/retry single-model dispatch, nearest nonempty nested override inheritance and global enable semantics, plus the held combo editor UI after its file handoff. Those remain required product work and are not claimed complete here. Runtime chat and dashboard UI were not edited. No full suite, build, browser, real services, push, PR or remote merge was run.

Current private, credential-stripped verification results: The earlier candidate's generator conflict and two-write API gap are resolved by this revision. No failure baseline was changed.


- Exact supplied generator plus four-file evidence gate: exit 0, 31 tests passed, max two workers, each command limited to 295 seconds. Log: `/var/tmp/dd-orq.L9LrSj/evidence.log`.
- Scoped ESLint across all owned code and tests: exit 0. Log: `/var/tmp/dd-orq.OBEteP/lint.log`.
- Documentation validator using the tracked inventory, with diagnostics scoped to this report: exit 0. Log: `/var/tmp/dd-orq.2rdPx4/docs.log`.
- `git diff --check`: exit 0.

The first evidence attempt could not start Vitest because this worktree lacked dependencies. Ignored local links reuse installed root/test dependencies without installation or shared dependency repair. The next attempt exposed an exact managed-create argument-shape assertion; forwarding only supplied optional fields preserved that contract. The final run above passed. No protected test was edited, and no unrelated Copilot stream suite was run for this scoped unit.

## Anti-slop correction

Candidate `d60e98ceaf741540afd25159571b2b8a7dac8490` kept the PostgreSQL generator, the real engine-aware migration 39, and the single-INSERT create path. Its checks step then exited 1 at `pnpm run lint:anti-slop`. Reproducing that command on the same candidate source, before this edit, exited 1 with exactly two diagnostics and no other errors. Both are `anti-slop/no-conditional-empty-object-spread`: "This conditional spread hides property omission behind an empty object. Build the object in separate statements and add the property only when present."

- `src/lib/combos/comboManagement.js:118:7` spread `...(Object.hasOwn(body, "noLog") ? { noLog } : {})`.
- `src/lib/combos/comboManagement.js:120:7` spread `...(Object.hasOwn(body, "customPrompt") ? { customPrompt: normalizeComboCustomPrompt(body.customPrompt) } : {})`.

No rule, baseline, suppression, or protected test changed. Create now builds one data object and assigns `noLog` or `customPrompt` only when the request body owns that field. A missing create prompt still reaches the repository as an absent field, which the existing normalizer stores as null. A supplied prompt is trimmed on that same `createCombo` argument and written by the single INSERT. Update still treats omission as preserve and explicit null, non-string, or trimmed-empty as clear. The protected create assertion still sees neither optional key when the caller omits them.

After the edit, the same `pnpm run lint:anti-slop` command exited 0: `anti-slop gate OK (0 diagnostics across 3514 files)`. Log: `/var/tmp/dd-orq.mP4tzr/anti-slop.log`. The generated anti-slop bundle rewrite is not part of this change.

## Runner-only checks failure

This unit's gate attempt 3, head `c43bbfd6872d44a24253075b0a5c847b7eb2ec47`, failed checks with exit 2 before any test ran. The checks step and its retry each finished in 8 ms and printed `/bin/sh: 1: Syntax error: "(" unexpected`. The failure came from the parent project log-retention wrapper, whose nested single quotes were parsed by `/bin/sh`. It did not come from application code, these tests, or `scripts/checks.sh`.

Root fixed the quoting through supported project config. The corrected `checks.unit` command is:

```sh
dd_gate_root=$(mktemp -d /var/tmp/dd-orq.XXXXXX) || exit 1; mkdir -p "$dd_gate_root/home" "$dd_gate_root/data" "$dd_gate_root/tmp" "$dd_gate_root/cache"; set -- PATH="$PATH" LANG=C.UTF-8 LC_ALL=C.UTF-8 TZ=UTC CI=1 HOME="$dd_gate_root/home" DATA_DIR="$dd_gate_root/data" TMPDIR="$dd_gate_root/tmp" XDG_CACHE_HOME="$dd_gate_root/cache"; if [ "${ORQ_BASE_SHA+x}" = x ]; then set -- "$@" "ORQ_BASE_SHA=$ORQ_BASE_SHA"; fi; if [ "${ORQ_CHANGED_FILES+x}" = x ]; then set -- "$@" "ORQ_CHANGED_FILES=$ORQ_CHANGED_FILES"; fi; if [ "${ORQ_DELETED_FILES+x}" = x ]; then set -- "$@" "ORQ_DELETED_FILES=$ORQ_DELETED_FILES"; fi; if [ "${ORQ_GATE+x}" = x ]; then set -- "$@" "ORQ_GATE=$ORQ_GATE"; fi; exec env -i "$@" sh -c 'dd_unit_log="$TMPDIR/orq-unit-output.log"
sh scripts/checks.sh unit > "$dd_unit_log" 2>&1
dd_unit_status=$?
cat "$dd_unit_log"
if [ "$dd_unit_status" -ne 0 ]; then
  echo "ORQ failed-command summary:"
  grep "^FAILED:" "$dd_unit_log" || true
  echo "ORQ first assertion context:"
  grep -m 1 -A 24 -E '"'"'^[[:space:]]*(FAIL[[:space:]]|AssertionError:|FAILED:)'"'"' "$dd_unit_log" || true
fi
printf '"'"'\nORQ retained-check head='"'"'
git rev-parse HEAD
printf '"'"'ORQ retained-check exit=%s log=%s\n'"'"' "$dd_unit_status" "$dd_unit_log"
exit "$dd_unit_status"'
```

The inner `sh -c` body from that configured command passes `sh -n` with exit 0. Root separately validated `sh -n` and ran success exit 0 and failure exit 7 fixture probes, both of which kept the private log and the child exit code. `scripts/checks.sh unit`, its coverage selection, and its exit propagation are unchanged. This unit does not change product code or tests to account for that wrapper parse error.

The earlier c155 and a525 lost-assertion failures are a separate exit 1 and remain unresolved. This report does not diagnose or close them.

## Native checks on this head

`sh scripts/checks.sh unit` with `ORQ_BASE_SHA=b52abf2bad787ee9f20afd49b7907021ef20679a` exited 1. Log: `/var/tmp/dd-orq.jGrV8d/checks-unit.log`. Scoped ESLint exited 0. `pnpm run lint:anti-slop` exited 0 with `anti-slop gate OK (0 diagnostics across 3514 files)`. The selected-test batch then failed. The new migration 39 advances `latestVersion()` and the applied list, while these existing tip pins still stop at 38:

- `tests/unit/1131-capture-storage.test.js` "registers capture migration 032 in SQLite and PostgreSQL", both the SQLite and PostgreSQL fixture describes, line 97: expected 39 to be 38.
- `tests/unit/1131-migration-parity.test.js` "registers migration 031 in both engines", line 42: expected 39 to be 38.
- `tests/unit/api-key-stable-usage-accounting.test.js` "backfills exact matches atomically and preserves all legacy fields", line 57: expected `{ applied: 9, from: 28, to: 38 }`, received `{ applied: 10, from: 28, to: 39 }`.
- `tests/unit/db-migration-chain.test.js` "upgrades v27 with absent history, preserving durable totals before additive recovery", line 87, and "rolls back real 028 after its first repair write, then retries and reopens", line 132: the applied list includes 39 after 38.

Those four files are outside this unit's allowed paths, so this head does not edit them. No historical migration, checker, or baseline was changed. The combo prompt storage suite and `combo-management.test.js` were not the failing files.
