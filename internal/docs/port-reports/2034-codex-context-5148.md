# Bounded Codex context and profiles (#2034 / upstream #5148)

Decision36 scope originally implemented on base `f3a10f2b4b0c22c2c17566982668d80841af4e08`.
Gate retry restores that implementation on base
`d44e08019688688608740c8c2bcf2df207643058`.
The commit containing this report is the worker candidate; resolve its exact head
with `git rev-parse HEAD` before the parent gate. No PR, push or merge is part of
this worker change.

## Frozen source

Project: decolua/9router, base
`f39d8f07481ae8518e93175f0ecaaafa61573c6c`, head
`8e14a51c3c5063aae6dc412ee6eb19261e208e6a`.
The supplied cached diff SHA256 was verified as
`801669af7d6269f091276e6026e29c46905273d08c297065b1ca69234260ffe8`.
Complete `src/app/api/cli-tools/codex-profiles/route.js` was recovered from the
local exact base object (`git show`) and exact head raw URL, rather than inferred
from the partial diff. The head raw file SHA256 is
`72127ed6180b9893388bb7adf2dc369ffa475010e041c60807b7156e0ebdbc91`.
No changing-head scan was used.

Inspected source files: the profile route, `codex-settings/route.js`,
`CodexToolCard.js`, and `src/lib/codexCatalog.js`. Attribution applies to the
profile naming/file/command CRUD contract and context/catalog/output-limit
behavior adapted here. Existing fork catalog generation, transactions, backup
restoration, secret redaction and credential permissions remain in use.

## Supported subset and intentional adaptations

- Main and profile context accepts numeric/numeric-string finite integers
  1–100000000; booleans, arrays, objects, fractions and nonfinite/out-of-bounds
  input fail before writes. Omission preserves an existing explicit override,
  intentionally adapting upstream's omitted-field clearing for compatibility.
  Null/empty clears; a new omitted profile uses defaults.
- Fresh catalogs retain catalog-derived defaults. Only the selected main model
  receives its effective override in both context fields; the same-slug case
  uses that main override. Clear rebuilds without stale context values.
- Apply always deletes only the top-level output-limit field. Reset clears the
  managed main context while preserving foreign-provider context, previous
  catalog-pointer restoration and unrelated profile/nested settings.
- Added the required bounded profile CRUD prerequisite. TOML serialization
  escapes model strings, existing keyed settings are preserved, names are
  normalized/validated, reads expose summaries only, and malformed/foreign
  provider files refuse edits. Profile paths reject symlinks, nonregular targets
  and other uids, including the home/config directory. Errors do not echo file
  content. Existing `/api/cli-tools` management classification and dashboard
  Origin/admin-scope gates cover this route without shared auth changes.
- Profiles have separate managed catalogs and never modify main config/auth or
  other profiles. Unlike upstream's shared main catalog pointer, this prevents
  same-model cross-profile context collisions. Saving fails closed without a
  usable bundled catalog. Catalog/config writes use the existing rollback
  transaction and mutations serialize within the server module. This is not a
  crash-consistent multi-file transaction or a cross-process lock.
- Deletion removes only the selected profile config, retaining its catalog for
  open sessions. Profile edits do not remove nested or unrelated output limits.
- Actual Codex card uses sibling context/profile controls with existing Input,
  Select, Button, Modal, ConfirmDialog and dd tokens. Loading/empty/error/retry,
  edit/clear, pending locks, success announcements, confirmation and stale
  completion/unmount guards are covered. Profile names are fixed when editing;
  add a new profile to choose another name. Main auth/model flows remain.
- No daemon restart implementation was ported. UI asks the operator to restart
  or reopen Codex manually. No new dependency or shared UI/navigation/story
  change was introduced.

Operator instructions: `docs/cli-tools/codex-context.md`.

## Literal focused evidence

Exactly three new tests:

- `tests/unit/codex-context-controls-5148.test.js`
- `tests/unit/codex-profile-context-5148.test.js`
- `tests/unit/codex-context-ui-5148.test.js`

Existing `port-omni-20105-codex-settings-writes.test.js` and
`codex-model-catalog-refresh.test.js` were run unchanged with existence guards.
The new settings suite ran before settings implementation: **1 failed file,
12 failed tests**, including missing context/catalog changes and invalid input
accepted as 200 instead of 400. Initial collection first reported missing local
Vitest; frozen root/tests/CLI dependencies were installed without scripts or
manifest changes. Profile/DOM tests were added alongside their implementation;
no preimplementation red evidence is claimed for those two suites.

Final command from `tests/`, with a private disposable HOME/DATA_DIR and a closed
`env -i` child environment (only PATH, HOME and DATA_DIR supplied):

```sh
timeout 300 env -i PATH="$PATH" \
  HOME=/tmp/durindoor-5148-evidence/home \
  DATA_DIR=/tmp/durindoor-5148-evidence/data sh -c '
  test -f unit/codex-context-controls-5148.test.js &&
  test -f unit/codex-profile-context-5148.test.js &&
  test -f unit/codex-context-ui-5148.test.js &&
  test -f unit/port-omni-20105-codex-settings-writes.test.js &&
  test -f unit/codex-model-catalog-refresh.test.js &&
  node node_modules/vitest/vitest.mjs run \
    unit/codex-context-controls-5148.test.js \
    unit/codex-profile-context-5148.test.js \
    unit/codex-context-ui-5148.test.js \
    unit/port-omni-20105-codex-settings-writes.test.js \
    unit/codex-model-catalog-refresh.test.js --maxWorkers=2'
```

Result: **5 passed files, 47 passed tests**, exit 0. Route tests use real
transactions, temporary files and the real catalog builder with closed catalog
and child-process mocks. DOM tests mount the actual card with ReactDOM/act in
happy-dom, use input/submit/click/keyboard events and retain real design-system
controls/dialogs. External model/manual modals, image rendering and aliases are
mocked. Tests cover main omitted/set/clear/reset/bounds/collision/defaults,
profile CRUD/isolation/malformed/owner/link refusal/publication rollback,
loading/empty/retry/errors/confirmation, double-submit, stale completion and
keyboard presets. Failure injection logs in the old writer suite are expected.

Raw local evidence: `/tmp/durindoor-5148-evidence/red-settings.log` and
`/tmp/durindoor-5148-evidence/focused-final.log`. `git diff --check` passed.
The two old suites have zero diff; baseline and all held paths are untouched.

## Acceptance boundaries

No runtime CLI discovery, real Codex/provider call, real config-home write,
server, browser, build, e2e, Docker, deploy, daemon/process restart, or full suite
was executed. No visual, live, whole-head or independent-review acceptance is
claimed. Browser keyboard/phone/screenshots/unhappy-path acceptance remains at
the owner's final checkpoint. Parent native gate owns mandatory lint,
typecheck/related and range/title commitlint; this worker does not duplicate the
broad gate after report edits. No baseline entries, weakened tests or skips were
added. Existing four gates/receipts/shared owners remain untouched.

Static supplied UI checklist review: CodexToolCard.js, ContextWindowSelect.js
and CodexProfileControls.js pass for the added controls' labels, existing tokens,
semantic actions, confirmation, pending state, live messages and narrow-screen
wrapping. Real contrast, viewport overflow and rendered focus are unverified
until the deferred browser checkpoint.

## Gate retry evidence

The failed anti-slop check identified runtime `typeof` checks in profile input
validation. Reused the existing `isString`/`isNumber` primitive guards for profile
names, models, and context parsing, including the profile request boundary.
The existing bounds, whitespace, omitted and explicit-clear semantics remain.

Installed frozen root/tests/CLI dependencies with `--ignore-scripts`; no manifest
or lockfile changed. Re-ran the exact five focused suites above with existence
guards, two workers, a 300-second ceiling, and a closed environment containing
only PATH and disposable private HOME/DATA_DIR. Result: **5 passed files,
47 passed tests**, exit 0. Raw log:
`/tmp/codex-5148-retry-phn0quyp/focused.log`.

Scoped ESLint and oxlint ran over all eight changed source files, each with a
300-second ceiling: both exited 0. ESLint reported seven React hook warnings
and zero errors; oxlint reported no diagnostics. `git diff --check` passed.
No broad gate, build, browser, server, e2e or live acceptance was run in this
retry. Parent exact-head mandatory checks and independent review remain pending.

## Filename guard correction

The parent judgment for `1fa01cb7fb46685f024b6ba64fcfcf1c1c95dcb6`
failed gate 3 because the evidence shell's required-file guard exited before
Vitest: the three suites had different filenames from the plan. This was not
a runtime assertion failure. The prior implementation and primitive-guard fix
were restored unchanged onto `d44e08019688688608740c8c2bcf2df207643058`.

Renamed all three suites losslessly to the required names above and restored
this report to `internal/docs/port-reports/2034-codex-context-5148.md`.
The two old suites and production source remain unchanged from the restored
candidate. Historical red/retry evidence above is inherited evidence, not a
claim that those earlier runs occurred in this checkout.

The first focused run in this correction uses all five exact selectors and
existence guards, `--maxWorkers=2`, a 300-second timeout and `env -i` with only
PATH and private disposable HOME/DATA_DIR. Raw evidence:
`/tmp/codex-5148-filenames-uUOqaY/focused.log`.

Correction result: **5 passed files, 47 passed tests**, exit 0 (4.21 seconds).
All three renamed suites are byte-for-byte identical to `1fa01cb7fb4`; production
source and both old control suites are unchanged. `git diff --check` passed.
No broad gate or watch was run; parent mandatory native checks remain pending.
