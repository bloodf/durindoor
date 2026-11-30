# #2305 dashboard cleanup checklist

Reconciles [#2305](https://github.com/bloodf/durindoor/issues/2305) with the tree.
Status is **partial**: do not close the issue from this list. Each row names the
commit it refers to, so the checklist stays accurate when later changes update
this file.

## 1. Duplicate primitive sets

| Item | Status |
| --- | --- |
| Legacy `Card`, `Modal`, `Drawer`, `Pagination` compose the `shared/ui` primitive | Done in earlier commits; each file in `shared/components` is an adapter |
| Remove the `Drawer` and `Pagination` adapters, which have no production importer | Open. Stories and `ui-production-shared-overlays.test.js` still cover them, so removal also removes tests |
| `Button` | Partial. The production adapter and UI Button share one native renderer; each adapter keeps its own DOM, classes and props |
| `Badge` | Partial. The production adapter and UI Badge share one markup renderer; the broader primitive migration is still incomplete |
| `Input` | Partial. The production adapter and UI Input share one native control renderer; each adapter keeps its own DOM, classes and props |
| `Select`, `Toggle`, `SegmentedControl` | Partial. Toggle shares ID and description association logic through `useSwitchDescription`; the production and DS Toggle adapters now share one switch renderer and the production and DS SegmentedControl adapters share one segment renderer, each retaining its own DOM and classes. Select shares one selected-value renderer between its two adapters |
| `Tooltip` | Done. The legacy file composes the `shared/ui` tooltip |
| V5 `DataTable` and `Forms` as a third set | Open |

The remaining open rows need either new props on the `shared/ui` primitives or an
accepted visual change. Neither is a behaviour-preserving swap.

## 2. `shared/ui` README and preview shell

- Done (`a4ce362ba19`): the README calls the components production primitives and
  says that `shared/ui/shell` is a preview, not the shipped shell.

## 3. Shared HTTP client and raw reads

| Item | Status |
| --- | --- |
| Client with status check, non-JSON handling, `AbortSignal` and one error shape | Done (`a4ce362ba19`, `f2be79c29f0`) |
| Health, Timeline, Skills, connection groups and optional provider catalog reads | Done (`4577b90fe72`, `db1f65a5954`, `3c08a3ae533`, `89c900d09f8`, `4bcde3f0031`) |
| Standalone model alias reads | Done (`f1e6ab0671`), through `shared/utils/modelAliases.js` |
| Model alias reads batched in `ModelsCard.js` and `media-providers/combo/[id]/page.js` | Open. Each shares one `Promise.all` failure path with other reads |
| `ReviewComboFormModal.jsx` alias read | Open. V5 review-scope copy |
| Other raw `fetch(` calls | Open. A text search of `src/app/(dashboard)`, `src/shared` and `src/store` finds 457 matches in 145 files (475 in 146 before `f1e6ab0671`). The count includes writes and stories |

The alias helper passes `defaultHeaders: false`, so the request stays a bare
`fetch("/api/models/alias")`. Other `api.get` callers still send the JSON
`Content-Type` header.

## 4. Stores and settings

| Item | Status |
| --- | --- |
| Delete `providerStore.js` | Done (`a4ce362ba19`) |
| Delete the unused `userStore.js` and the `store/index.js` barrel | Done (`f1e6ab0671`) |
| Dashboard `/api/settings` reads and writes go through `settingsStore` | Done (`dff7e4f4f5d`, `a4ce362ba19`). Only story assertions call the route directly |
| Repeated `/api/providers` GETs | Open. Several pages still call `fetch` directly, with different cache and abort options |

## 5. Very large pages

| Item | Status |
| --- | --- |
| `providers/[id]/page.js` (2667 lines) split into route-local hooks and sections | Done (`a4ce362ba19`); the page is 15 lines |
| `combos/page.js` editor extraction | Done (`f0f920b933e`) |
| `providers/page.js` provider cards, status badges and test results | Done (`f1e6ab0671`), under `providers/components/`; the page went from 1161 to 717 lines |

Open: these dashboard files are still over 800 lines.

| File under `src/app/(dashboard)/dashboard/` | Lines |
| --- | --- |
| `usage/components/ProviderLimits/index.js` | 1727 |
| `keys/KeysPageClient.jsx` (handoff: key row extraction) | 1267 |
| `endpoint/EndpointPageClient.jsx` | 1133 |
| `usage/components/ProviderLimits/utils.js` | 1112 |
| `profile/page.js` (handoff: network settings extraction) | 1103 |
| `providers/[id]/sections/ProviderDetailSections.jsx` | 1078 |
| `combos/page.js` | 859 |
| `playground/PlaygroundPageClient.js` | 818 |

## 6. Rejected `v5.css` prototype

- Done (`a4ce362ba19`): `shared/ui/v5/DESIGN.md` records that only the archive
  files `AdminReview.jsx`, `Foundation.stories.jsx` and `Forms.stories.jsx`
  import it, and that acceptance excludes all three.

## Storybook inventory

The four symbols moved out of `providers/page.js` have new rows in
`tests/e2e/storybook-surfaces.json`. They keep the parent page scenarios and stay
pending review. The old rows are in `historicalInventoryRows`. No approved row
changed status. The source hashes were refreshed with
`scripts/sync-storybook-inventory.mjs`. No story file changed, and the index from
`storybook index` matched the recorded `builtIndexSha256`.

### Badge renderer consolidation

The production Badge adapter and UI Badge now use one markup renderer. Their
variant/tone APIs, medium spacing, dot and large icon presentation remain distinct.
Exact static markup tests cover both APIs. The broader primitive migration is
still incomplete; `2305-primitive-importers.tsv` is a source import inventory,
including shared modules and V5 consumers, not proof that the historical 19
production importers have all migrated. Browser acceptance remains pending.

The import census records one row per imported/re-exported binding, with its
local name, primitive and resolved module. Relative shared imports are included;
`LegacyBadge as default` remains identified as `LegacyBadge`. Stories are excluded.
This binding census is not the historical 19-importer acceptance inventory.

Badge story ownership follows the UI Badge implementation and the production
adapter's existing stories. `LegacyBadge` and `BadgeMarkup` are implementation
candidates of that shared renderer, not new independently approved surfaces.
Their canonical inventory disposition remains pending serialized review; prior
approval history must be retained. The scanner is unchanged. The canonical
inventory was regenerated from the built Storybook index in the follow-up
inventory refresh (`277e618ba2`); its Badge rows stay pending and their prior
approval history is retained.

### Input renderer consolidation

The production Input adapter and UI Input now use one shared native control
renderer (`shared/ui/components/InputControl.jsx`). Each adapter keeps its own
props, defaults and exports, its relative wrapper markup and class strings, its
Field creation and inheritance behaviour, its `useId` identifiers, ref
forwarding, caller spread precedence, and its icon and accessibility behaviour.
The focused tests cover the static markup of both adapters
(`tests/unit/input-renderer-consolidation.test.js`) and the mounted ref, Field
and `useId` identities that static markup cannot show
(`tests/unit/input-renderer-mounted.test.js`).

The canonical inventory was regenerated from the built Storybook index. The
changed Input rows and the new `InputControl` row are pending independent
source review and runtime qualification; the prior Input approvals are
retained as historical source approvals. No story was added, no scanner rule
changed and no runtime coverage is claimed.

This is the same bounded renderer consolidation as the Badge row above, not a
primitive migration. Consumers still import `Input` from the same modules, so
`2305-primitive-importers.tsv` is unchanged. That census remains a source
import inventory, not proof that the historical 19 production importers have
all migrated. Browser acceptance remains pending.

### Select renderer consolidation

The production Select adapter and UI Select now use one shared selected-value
renderer (`shared/components/SelectValue.jsx`). Each adapter keeps its own
props, defaults and exports, its relative wrapper markup and class strings, its
`useId` identifiers, ref forwarding, caller spread precedence, its listbox
markup, its keyboard and ARIA contracts, and its change payload: the production
adapter emits `onChange({ target: { value } })` and the UI adapter emits the
selected value itself.

The shared renderer also keeps the difference between the two lanes. The
production adapter's trigger used `selected.icon && ...`, so a falsy `0` icon
rendered the literal `0` there, while the UI adapter used a conditional and
rendered nothing for every falsy icon. The production adapter passes its own
icon through as the renderer's `iconFallback`, so both lanes keep their
original output. The focused tests
(`tests/unit/select-shared-value.test.js`) cover the shared renderer and both
adapters for a selected option that carries no icon, a zero, empty and false
icon, the exact selected icon classes and aria, the placeholder, and the change
payload of each lane.

The canonical inventory was regenerated from the built Storybook index. The
changed Select and listbox rows and the new `SelectValue` row are pending
independent source review and runtime qualification; the prior Select approvals
are retained as historical source approvals. The production Select story
association is carried with its current source hashes and stays pending. No
story was added, no scanner rule changed and no runtime coverage is claimed.

This is the same bounded renderer consolidation as the Badge and Input rows
above, not a primitive migration. Consumers still import `Select` from the same
modules, so `2305-primitive-importers.tsv` is unchanged. That census remains a
source import inventory, not proof that the historical 19 production importers
have all migrated. Browser acceptance remains pending.

Remaining renderer work in this row: the two adapters still carry separate
trigger, listbox and option renderers, and the broader `shared/ui` primitive
migration is still incomplete.

### Button renderer consolidation

The production Button adapter and UI Button now use one shared native renderer
(`shared/components/ButtonRenderer.jsx`). Each adapter keeps its own props,
defaults and exports, its variant and size class strings, its icon DOM, its
loading policy, its ref forwarding, its rest-spread precedence and its
accessibility behaviour. The shared renderer keeps a default native target, so
the migrated UI adapter renders the same native button it rendered before; the
production adapter alone passes a literal button element, which keeps the
existing Storybook action inference at that public boundary.

The focused test (`tests/unit/button-native-renderer.test.js`) covers both
adapters for falsy icons, explicit attributes and loading, the distinct
trailing-icon loading policies, the forwarded UI ref and native click events,
the two Storybook native-action boundaries, and each adapter's exact default
class string. Its source reads resolve through Node's own path helpers from
the test module location, so the file does not depend on the working directory
the suite is invoked from.

The canonical inventory was regenerated from the built Storybook index in the
follow-up inventory refresh (`ede43eee45`). The changed Button rows and the new
`NativeButton` and `LegacyNativeButton` rows are pending independent source
review and runtime qualification; the prior Button approvals are retained as
historical source approvals. The production Button story associations are
carried with their current source hashes and stay pending. No story was added,
no scanner rule changed and no runtime coverage is claimed.

This is the same bounded renderer consolidation as the Badge, Input and Select
rows above, not a primitive migration. Consumers still import `Button` from the
same modules, so `2305-primitive-importers.tsv` is unchanged. That census
remains a source import inventory, not proof that the historical 19 production
importers have all migrated. Browser acceptance remains pending.

### Toggle and SegmentedControl renderer consolidation

The production Toggle adapter and UI Toggle now use one shared switch renderer
(`shared/ui/components/SwitchRenderer.jsx`), and the production and DS
SegmentedControl adapters use one shared segment renderer
(`shared/ui/components/SegmentRenderer.jsx`). Each adapter keeps its own
props, exports, classes, prop precedence, hooks, navigation and event policy,
and Toggle keeps `useSwitchDescription` in each adapter.

The shared renderers keep the lane differences that the source actually
demonstrates. The production Toggle keeps its hidden track, while the DS track
retains its omitted `aria-hidden` attribute. The explicit `buttonProps` channel
separates the caller root attributes from the internal track and knob
configuration while preserving the root spread order, so a caller
`trackClassName`, `knobClassName` or `hideTrack` reaches the root button
without displacing the internal appearance. The segment renderer keeps the
truthful zero, false and empty distinction: the production lane still renders
its legacy zero text and the DS lane still omits it. Drawer and Pagination
already compose their DS counterparts on this base, so their production
adapters are preserved.

The focused test (`tests/unit/remaining-renderers-2305.test.js`) covers both
SegmentedControl adapters for the repeated-selection policy, both Toggle
adapters for the track policy and conflicting root rest attributes, and both
lanes of the icon expression for the truthy, zero, false and empty cases.

The canonical inventory was regenerated from the built Storybook index in the
follow-up inventory refresh (`f94c4f39ef`). The changed Toggle and
SegmentedControl rows are demoted to pending because their source bytes
changed, and their prior approvals are retained as historical source
approvals. The new `SwitchRenderer`, `SegmentRenderer` and `glyph` rows are
pending independent source review and runtime qualification. The production
SegmentedControl story associations are carried with their current source
hashes and stay pending. No story was added, no scanner rule changed and no
runtime coverage is claimed.

This is the same bounded renderer consolidation as the Badge, Input, Select
and Button rows above, not a primitive migration. Consumers still import
`Toggle` and `SegmentedControl` from the same modules, so
`2305-primitive-importers.tsv` is unchanged. That census remains a source
import inventory, not proof that the historical 19 production importers have
all migrated, and the historical 19 membership remains unresolved. Browser
acceptance remains pending.

The frozen PR 2804 head `481e92c5eb8659a86cb3d52a22383b623b829702` and its
reviewed successor `94d6e7f099d3854d9074989c0d2b18d561cf33e5` were merged as
`b7db3563abbd14f5f62f4694306f1d3990464077`, with the frozen history retained
as the second parent and the public base
`736cbb4e41a96c20e28e6b29b96e9aa439f409a2` as the merge base. Source blob
equality to the reviewed successor is exact for all eight merged paths.
