# Review: OmniRoute PR #21243 searchable combo and entity selectors

Upstream PR: [cheaper-inference/OmniRoute#21243](https://github.com/cheaper-inference/OmniRoute/pull/21243), "feat(dashboard): add searchable combo and entity selectors (salvage of #19288)".

Ledger: `internal/docs/port-reports/2026-11-27-full-parity-refresh.md` (not edited by this review).

Method: upstream commits were read at the exact SHA named in each ledger row, read-only, through `gh api repos/cheaper-inference/OmniRoute/commits/<sha>` (commit metadata, file list, and selected patches). Local evidence was read with `grep`, `ls`, and `git ls-files` against this worktree. Locations are `file:line` where a line is meaningful; for absence, the search that found nothing is named.

## Summary

| Row | Upstream SHA | Upstream subject | Disposition |
| --- | --- | --- | --- |
| C001 | `deb4f8e5e79e991fc4d160cefca3dc5a0a8fa602` | feat(dashboard): add searchable combo and entity selectors | missing |
| C002 | `6e691e3274b17d5ad55e389df491f5f89c070062` | docs(changelog): record searchable entity selectors | missing |
| C003 | `5196d0907fd9e0dc9e0d6264894e87d482d74283` | fix(selectors): complete translations and CI fixture coverage | missing |
| C004 | `e7a53b706b13e5703ada7f4f9c943921add05aa7` | perf(ui): bound searchable selector rendering and record browser acceptance | missing |
| C005 | `627655b7fe4b44c3e9f12fea0c2b24266a05a814` | docs(ui): publish searchable selector screenshot evidence | missing |
| C006 | `e886aadadb398d4276e4fd107761fd616ccab3af` | docs(dashboard): register selector fixture environment option | missing (`.env.example` hunk unreviewed) |
| C007 | `c5ea3cd085e84cc730fd05b825eed1b312bf351c` | refactor(dashboard): split selector windowing responsibilities | missing |
| C008 | `3f1815c289aabe8e537ba554d650bd4f0bbb0789` | Merge c5ea3cd085e84cc730fd05b825eed1b312bf351c into a6584b72f2bfb302d36d4fb86a13991d8117a1b1 | missing |
| C009 | `6d523aa980eccecea9d62687907b9206ab7f69b1` | perf(dashboard): avoid closed selector index churn | missing |
| C012 | `015c1f0b410b84da232eb7a019cf8983cb2d590f` | fix(dashboard): reconcile searchable selectors with current release | missing |
| C013 | `6d7300ad893f45cd434e41b5f032907ff2f9242d` | chore: leave translated catalogs, mirrors and generated files to the release refresh | deliberate divergence (provisional, owner to confirm) |
| C067 | `368c5752eeaf2fa17cea3682c0d797a9884f949f` | feat(dashboard): add searchable combo and entity selectors (salvage of #19288) | missing |

No row is "already present". The feature is absent as a whole. The only local search that resembles it is the model picker search, which does not satisfy any of these rows (see C001).

## Shared local baseline

- No searchable selector component exists. `SearchableSelectField`, `entitySearch`, `useSelectWindow`, and `ComboStepSelectors` are absent from `src/` (targeted `ls` of each upstream path failed; `grep -rl "SearchableSelect\|entitySearch\|useSelectWindow" src tests scripts docs` matched nothing).
- The generic select has no search. `src/shared/components/Select.js:18` (`export default function Select`) has no query state or filter; `src/shared/ui/components/Select.jsx` has no search input either.
- The combo page uses only the plain select, for bulk strategy. `src/app/(dashboard)/dashboard/combos/page.js:8` imports `Select`, and `page.js:467` renders it in the selection toolbar.
- The combo builder that the upstream selectors plug into does not exist locally. `grep -rl "builderProvider\|combos/builder" src open-sse` and `grep -rn "combos/builder\|combo/builder\|builderOptions" src/app/api` matched nothing. The legacy `src/shared/components/ComboFormModal.js:88` has no builder step mode. `src/app/(dashboard)/dashboard/combos/components/ComboFormModal.jsx:341` uses a plain `Select` for sort order only.
- Upstream is TypeScript (`.tsx`); this tree has no tracked `.tsx` files. The language difference is not the reason for any disposition below. It only means the upstream paths do not map one-to-one.
- The ledger row O0492 (`internal/docs/port-reports/2026-11-27-full-parity-refresh.md`, line 2161) records the earlier upstream combo-builder PR #20076 as "not applicable". That is an existing decision about the builder that these rows depend on. It is cited here, not reinterpreted.

## Per-row dispositions

### C001 — `deb4f8e5e79e991fc4d160cefca3dc5a0a8fa602` — missing

Upstream adds `src/shared/components/SearchableSelectField.tsx` (+429), `src/shared/utils/entitySearch.ts` (+49), `src/app/(dashboard)/dashboard/combos/ComboStepSelectors.tsx` (+202), and rewires `combos/page.tsx`, `CustomCliCard.tsx`, `ProxyRegistryManager.tsx`, `ConnectionTestModelField.tsx`, `NoAuthAccountCard.tsx`, and `ProxyConfigModal.tsx`. It also adds unit and e2e tests.

Local evidence:
- None of the three new modules exist (see the shared baseline).
- `src/app/(dashboard)/dashboard/combos/page.js:467` is a plain `Select`, not a searchable one.
- `src/app/(dashboard)/dashboard/cli-tools/` exists instead of upstream's `cli-code/`; `src/app/(dashboard)/dashboard/proxy-pools/page.js` exists instead of `ProxyRegistryManager`. `grep -rl "ProxyRegistry\|CustomCli\|ConnectionTestModel" src` matched nothing.
- `src/shared/components/NoAuthProxyCard.js` exists instead of `NoAuthAccountCard.tsx`.
- Partial overlap only: `src/shared/components/ModelSelectModal.js:132` holds `searchQuery` state, and `:861-865` renders a "Search models" input. That is the model picker's own search. It is not `SearchableSelectField`, and it does not cover combo provider, model, account, or reference selectors.

Implementation unit (later): build `SearchableSelectField` and the entity-search index with the same identity and email-masking rules, then wire it into the combo builder step selectors and the saved-proxy and connection-test pickers. The combo builder itself must first be decided (see O0492 above), because `ComboStepSelectors` has no host page locally.

### C002 — `6e691e3274b17d5ad55e389df491f5f89c070062` — missing

Upstream adds `changelog.d/features/19288-searchable-entity-selectors.md` (one line).

Local evidence: no `changelog.d/` directory exists (`ls changelog.d` failed). `grep -n -i "searchable\|19288" CHANGELOG.md` matched nothing.

Implementation unit (later): add the changelog entry in whatever form the repository uses at that time, once C001 lands.

### C003 — `5196d0907fd9e0dc9e0d6264894e87d482d74283` — missing

Upstream adds two translation keys to `src/i18n/messages/en.json` (`builderRestrictAccounts` and `builderRestrictAccountsHint`, from the patch read at this SHA) and two lines to each other locale catalog (file list read at this SHA, which was truncated before the test files). The title also claims CI fixture coverage; I did not read those test hunks.

Local evidence: `git ls-files -- 'src/i18n/*'` lists only `RuntimeI18nProvider.js`, `config.js`, `keyedMessages.js`, `keyedMessages.md`, `runtime.js`, and `useKeyedMessage.js`. There is no `src/i18n/messages/` catalog. `src/i18n/keyedMessages.md:1` describes the local model: an additive keyed-message pilot, independent of literal catalogs. `grep -rl "builderRestrict" src/i18n src/app` matched nothing. `tests/unit/ui/` does not exist.

Implementation unit (later): add the keys through the keyed-message module (`src/i18n/keyedMessages.js`), not through JSON catalogs, and only once the combo builder they label exists.

### C004 — `e7a53b706b13e5703ada7f4f9c943921add05aa7` — missing

Upstream adds `src/shared/components/useSelectWindow.ts` (+140), adds `scripts/perf/searchable-select-browser/` (fixture, build script, evidence JSON), and changes `SearchableSelectField.tsx` and its adapter test.

Local evidence: `src/shared/components/useSelectWindow.ts` is absent. `ls -a scripts` lists no `perf/` directory.

Implementation unit (later): add bounded windowing for the searchable list, after C001 exists. The browser fixture is evidence tooling; it is not required for product behavior.

### C005 — `627655b7fe4b44c3e9f12fea0c2b24266a05a814` — missing

Upstream adds screenshot PNGs and a modified evidence README under `scripts/perf/searchable-select-browser/evidence/`.

Local evidence: that directory is absent (see C004).

Implementation unit: none required for product parity. This is evidence publication, and it depends on C004.

### C006 — `e886aadadb398d4276e4fd107761fd616ccab3af` — missing (`.env.example` hunk unreviewed)

Upstream adds a `FIXTURE_BASELINE` block to `.env.example` (+7) and a "Searchable selector browser fixture" section to `docs/reference/ENVIRONMENT.md` (+10).

Local evidence: `docs/reference/environment.mdx` has no `FIXTURE_BASELINE` or selector-fixture section; `grep -rn "FIXTURE_BASELINE\|searchable-select-browser" docs` matched nothing. The only selector-related hit in that file is `docs/reference/environment.mdx:53` (`DURINDOOR_DATABASE_ENGINE`), which is unrelated.

Unreviewed: `.env.example` could not be read under the workspace permission settings (both `Read` and `grep` were refused for that file), so I did not verify its contents. The `.env.example` hunk is therefore unreviewed, and I have not recorded it as absent.

Implementation unit (later): document the fixture variable in the env reference only if the fixture is ported. It is a local-development option, not a runtime setting.

### C007 — `c5ea3cd085e84cc730fd05b825eed1b312bf351c` — missing

Upstream refactors `src/shared/components/useSelectWindow.ts` (+63/-44) by extracting `windowIndexes`, `measureRows`, `observeRows`, and `revealRow`. It also adds 4 lines to the adapter test.

Local evidence: the target file `src/shared/components/useSelectWindow.ts` does not exist, so there is nothing to refactor.

Implementation unit (later): this is a refactor of C004's hook. It has no separate behavior of its own and should land with C004.

### C008 — `3f1815c289aabe8e537ba554d650bd4f0bbb0789` — missing

This is the merge of C007 into the parent `a6584b72f2bfb302d36d4fb86a13991d8117a1b1`. Its file list, read against its first parent, is the full feature delta: `.env.example`, `changelog.d/...`, `docs/guides/USER_GUIDE.md`, `docs/reference/ENVIRONMENT.md`, `scripts/perf/searchable-select-browser/...`, `ComboStepSelectors.tsx`, `combos/page.tsx`, `ProxyRegistryManager.tsx`, `CustomCliCard.tsx`, and the i18n catalogs.

Local evidence: every file on that list is absent or unmatched, per C001 through C006. I did not read `a6584b72` itself.

Implementation unit: the same as the union of C001, C002, C003, C004, C005, and C006. It is a snapshot of the stack, not a separate unit.

### C009 — `6d523aa980eccecea9d62687907b9206ab7f69b1` — missing

Upstream changes `ComboStepSelectors.tsx` (+22/-23), `SearchableSelectField.tsx` (+8/-3), and two tests, to avoid index churn when the selector is closed.

Local evidence: neither `ComboStepSelectors` nor `SearchableSelectField` exists (see C001).

Implementation unit: part of C001's unit; it is a rendering optimization that only applies once the selector exists.

### C012 — `015c1f0b410b84da232eb7a019cf8983cb2d590f` — missing

Upstream re-stacks the feature "with current release". It touches `ComboReferencePicker.tsx` (+9/-7), `ComboStepSelectors.tsx` (+201), `combos/page.tsx` (-116), and the same docs, env, changelog, and fixture files as C008.

Local evidence: `src/app/(dashboard)/dashboard/combos/` contains no `ComboReferencePicker` and no `ComboStepSelectors` (`ls` of the directory lists `ComboAllowListEditor.jsx`, `ComboCard.jsx`, `ComboUsageReport.jsx`, `ConnectionGroupsPanel.jsx`, `page.js`, and `components/ComboFormModal.jsx`, but none of those).

Implementation unit: the same as C001, based on the current-release shape of the upstream stack.

### C013 — `6d7300ad893f45cd434e41b5f032907ff2f9242d` — deliberate divergence (provisional, owner to confirm)

Upstream removes the two added keys from each `src/i18n/messages/*.json` locale catalog (`-2` per locale in the file list read at this SHA), leaving translated catalogs to the release refresh.

Local evidence: DurinDoor tracks no `src/i18n/messages/*.json` catalogs (see C003). There are therefore no catalog lines to remove, and the release-refresh convention has no target in this tree. This is a layout difference, not a feature difference.

Provisional, not confirmed: I have no record in the ledger or in `internal/docs` that states this layout is a deliberate choice. The owner should confirm before this row is closed as divergence rather than as missing.

### C067 — `368c5752eeaf2fa17cea3682c0d797a9884f949f` — missing

This is the salvage of #19288 that the feature in C001 is built from. Its file list matches C008 (docs, env, changelog, fixture, the combo selector files, and the i18n catalogs), with `ComboStepSelectors.tsx` at +203.

Local evidence: as C001 and C008.

Implementation unit: the same as C001.

## Implementation units (summary for a later unit)

1. **Searchable selector core** (C001, C067, C009; C008/C012 as snapshots): add a searchable field component and an entity-search index that never exposes masked emails and keeps exact identities. Use it for combo provider, model, account, and reference pickers, and for the saved-proxy and connection-test pickers. This needs a decision first on the combo builder, which is absent locally and recorded as "not applicable" in O0492.
2. **Windowed list** (C004, C007): add the bounded windowing hook for the searchable list, with the same measurement and reveal behavior, after unit 1 exists.
3. **Keyed i18n strings** (C003): add the builder and selector labels to `src/i18n/keyedMessages.js` once their UI exists, not to JSON catalogs.
4. **Docs, changelog, fixture** (C002, C006; C005 optional): add the changelog entry and the env-reference section only if the fixture and feature are ported. The `.env.example` hunk must be checked by someone who can read that file.

## Concerns and limits

- **`.env.example` unreviewed.** Reads of that file were refused by the workspace permission settings, so the C006 `.env.example` hunk is unreviewed.
- **Not read: `a6584b72`.** The merge parent for C008 was not read.
- **C013 is provisional.** Its divergence status depends on the owner confirming that the catalog layout is intentional.
- **No row is "already present".** The model picker search is not the searchable selector and is not credited as parity.
- **C014 and C068 are out of scope** for this review; their ledger rows are already marked not applicable.
- No product code, tests, lockfiles, the parity refresh ledger, or anything upstream was changed or written to.
