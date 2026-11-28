# Verify actual production visibility controls before qualification

Unit: `verify-visibility-production-controls`. Source under review: commit `dfa4a54e67095d44e8ca3721f8911ca0efe880c2` ("port(omniroute): add provider model visibility controls"), whose report is `internal/docs/port-reports/parity-visibility-dashboard-controls.md`. Base of this work: `e53badebc2` on branch `orq/tp5znk/verify-visibility-production-controls-a1`.

## What this unit adds

The previous fixture (`tests/unit/parity-visibility-dashboard-controls.test.js`) and its Chromium check did not qualify the production surface: the test replaced `@/shared/components` with stub `Card`/`Button` elements, never imported the visibility helpers or the provider registry, and the browser fixture was a Vite page with mocked components and no production stylesheet. This unit adds `tests/unit/visibility-dashboard-production-controls.test.js`, which imports the shipped modules by the same specifiers production uses and mocks only the external HTTP endpoints and the React test environment:

- `src/app/(dashboard)/dashboard/providers/[id]/ModelVisibilityControls.jsx` (the component under review)
- `src/shared/components` → `src/shared/components/Card.js` and `src/shared/components/Button.js` (shipped barrel; the DS card surface is `src/shared/ui/components/Card.jsx`)
- `src/shared/utils/modelVisibility.js` (`normalizeVisibilityMode`, `resolveExplicitVisibility`)
- `src/shared/utils/providerCombosOnly.js` (`canonicalVisibilityProvider`, `normalizeCombosOnlyProviders`)
- `src/shared/constants/providers.js` → `open-sse/providers/registry/index.js` (the real provider registry)

Nothing under `src/**` was modified. No shared dependency changed.

## Fake API semantics (what is and is not faked)

The fake server in the test reproduces the semantics of the shipped endpoints, read from source:

- `GET/PATCH /api/provider-models` — `src/app/api/provider-models/route.js`
- `GET/PATCH /api/settings` — `src/app/api/settings/route.js`
- `GET /api/provider-nodes` — `src/app/api/provider-nodes/route.js`
- model flag merge — `src/lib/db/repos/modelVisibilityRepo.js` (`setProviderModelVisibility`): a scoped write sets `visibilityModalities[modality]` and leaves the global `visibilityMode` intact; a global write sets `visibilityMode` and leaves modality overrides intact
- settings array write — `src/lib/db/repos/settingsRepo.js`: `mergeSettingsPatch` merges only keys declared with `merge: "keys"`, so `combosOnlyProviders` is replaced wholesale on every PATCH

The real Next.js route handlers were **not** executed: they need the local database, dashboard authorization and a running app, which this unit is not allowed to touch. The fake is a faithful model of the documented write semantics, not proof of the live backend.

## Coverage

DOM/happy-dom layer (real component, real helpers, real registry):

1. The rendered container carries the shipped DS card classes (`rounded-dd-lg`, `border-dd-border`, `bg-dd-surface`) and the retry control is the shipped `Button` (`<button type="button">`, `inline-flex`, `focus-visible:shadow-dd-focus`, `min-h-11`) — not substitutes.
2. Provider identity resolves through the real registry (`getProviderByAlias("openai").id === "openai"`, `canonicalVisibilityProvider("openai") === resolveProviderId("openai")`), and the component reads `?provider=openai`.
3. Global model choice: `PATCH` body is exactly `{ modelIds: ["gpt-a"], visibilityMode: "hidden" }` with no `modality` key; the component reloads afterwards and the row reads "Explicit override".
4. Modality choice: body is `{ modelIds: ["gpt-a"], visibilityMode: "combos_only", modality: "chat" }`; the stored global rule of the same model survives, and a later global write leaves `visibilityModalities` intact.
5. Presentation of inheritance: "Explicit override", "Inherited model override", "Inherited provider default" and "Default visibility" are each produced by a distinct fixture state, and the inherited case renders an `Inherited: <mode>` option rather than a stored value.
6. Changing model A leaves model B's stored flags byte-for-byte unchanged and B's row still shows its own rule after the reload.
7. Provider default: the toggle writes `{ combosOnlyProviders: [...] }` for the whole list, keeps unrelated providers, removes only this provider when switched off, and writes no model overrides.
8. Outcomes: a rejected write shows `role="alert"` with the server message, keeps the stored state untouched, and a second attempt succeeds; a rejected load shows the error and the shipped "Retry loading" button reloads the controls.
9. Busy state: while the write is pending the model select, the scope select and the provider-default checkbox are `disabled` and the row reads "Saving...".
10. Focus: the operated select keeps focus across the save; every control is a native focusable form control with `tabIndex >= 0`.

Chromium layer (shipped component, shipped stylesheet):

11. The fixture bundles the shipped component with the repository's own esbuild and compiles the production stylesheet chain that `src/app/layout.js` loads (`src/shared/ui/tokens.css`, `src/app/globals.css`, `src/shared/ui/v5/production/v5-tokens.css`) with the repository's `@tailwindcss/postcss` configuration. Computed styles, not class names, are asserted.
12. 375 px and 1280 px: no horizontal overflow, the scope select is at least 44 px tall (`.min-h-11`), the card has a non-zero radius and a non-transparent surface (`.rounded-dd-lg`, `.bg-dd-surface`), and a long model identifier wraps inside the row instead of widening the card.
13. Keyboard: `Tab` walks provider-default checkbox → scope → search → model selects, and `ArrowDown` on a focused model select stores the mode (`PATCH` body `{ modelIds: ["gpt-a"], visibilityMode: "visible" }`) and shows the success notice.
14. Busy state in the browser: pending write disables all three control groups and shows "Saving...", then the success notice appears.
15. Failure in the browser: the rejected write renders the `role="alert"` error and leaves the stored state empty.
16. Provider default in the browser: the toggle writes `{ combosOnlyProviders: ["openai"] }`.

Provider page integration:

17. `ProviderDetailSections` (the real module) is rendered with the props it needs and renders the production controls: the section output contains "Model visibility" and the scope control. This is section-level proof, not the whole provider page.

## Observed defect: concurrent provider-default writes lose one update (reproduced, not fixed)

The dashboard writes the provider default with a read followed by a whole-array write: `ModelVisibilityControls.saveDefault` fetches `/api/settings` and `/api/provider-nodes`, computes the next `combosOnlyProviders` array, and PATCHes the whole array; the settings repository stores that array as-is. Two overlapping writes therefore compute from the same base and the second write drops the first provider.

The dedicated probe (`provider default array race (reproduced, not fixed)`) renders two independent instances of the shipped component (providers `openai` and `anthropic`), holds both `/api/settings` reads open so they see the same list, then lets both writes land:

- both instances report "Provider default saved."
- both `PATCH /api/settings` calls are issued
- the persisted list ends with exactly one provider, i.e. one of the two writes is lost

The control case in the same block writes the two providers sequentially and both survive (`["openai", "anthropic"]`), which isolates the cause to the concurrent read-modify-write window and not to the array handling itself.

Nothing here claims the race is fixed. The fix belongs to the settings API (there is no transactional per-provider update exposed), and root coordinates it. The test asserts the defect as it exists today, so it will fail once the API is changed to merge per provider; that is intentional for a canary, and the assertion was not weakened to make it pass.

Causal limit: the server-side write is an atomic read-merge-write (`updateSettings`), so the loss comes from the client sending a stale whole array, not from a torn server write. The probe reproduces that with the shipped component and the shipped write semantics; it was not reproduced against a live database.

## Commands and literal results

Isolated evidence command (assigned), run from the unit checkout with the repository's isolated-evidence runner:

```
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'cd tests && test -f unit/visibility-dashboard-production-controls.test.js && test -f unit/parity-visibility-dashboard-controls.test.js && node node_modules/vitest/vitest.mjs run unit/visibility-dashboard-production-controls.test.js unit/parity-visibility-dashboard-controls.test.js --maxWorkers=2'
```

Result: exit 0 — `Test Files 2 passed (2)`, `Tests 32 passed (32)`, duration 21.82 s. The seven Chromium cases ran inside that isolated run (Chromium was resolved from the shared Playwright cache; the isolated runner does not set a Chromium variable, so the fallback path in the test was used).

Scoped lint: `npx eslint tests/unit/visibility-dashboard-production-controls.test.js` — exit 0.

Literal observation during the run: rendering the provider detail sections emits React's duplicate-key warning "Encountered two children with the same key, `openai`" from the sections' own list rendering under the minimal harness props. It is not raised by the visibility controls and was not changed here.

## Limits of this qualification

- The HTTP endpoints are mocked. No route handler, database row, authorization path or live provider was exercised; no request left the machine (the browser fixture aborts and counts any non-fixture request, and every case asserts that count is empty).
- The Chromium fixture is a static page that mounts the production component with the production stylesheet chain. It is not the Next.js dashboard: no session, no dashboard layout, no provider page around the card.
- Node core modules are shimmed for the browser bundle (`os`, `path`, `crypto`, `fs`, `url`, `buffer`, `util`, `events`), because the shipped provider registry imports `os`; this mirrors the Next.js client build and replaces no product logic.
- The icon-font stylesheet (`material-symbols/outlined.css`) is not loaded and the Inter webfont is not loaded (it is injected by `next/font` at build time), so text metrics differ from production. Layout assertions use box metrics, not glyph baselines.
- The 375 px and 1280 px checks cover the visibility card, not the whole provider detail page.
- The provider detail *page* (server-side data loading, connections, authorization) was not exercised; only `ProviderDetailSections` was rendered, with a minimal prop set.
- Dark/light theme variants, browser engines other than Chromium, screen-reader runs and real-device touch targets were not exercised.
- Full CI and an independent review from a different model family were not run. This unit is not a READY signal; the root coordinates the remaining gates and any production fix for the settings race.

Owned files: `tests/unit/visibility-dashboard-production-controls.test.js`, `internal/docs/port-reports/verify-visibility-production-controls.md`.
