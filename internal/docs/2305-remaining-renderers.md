# Remaining renderer consolidation for #2305

Base: actual fetched origin/main, 736cbb4e41a96c20e28e6b29b96e9aa439f409a2.

Toggle and SegmentedControl now share their native button rendering through
SwitchRenderer and SegmentRenderer. Adapters retain their existing public props,
exports, classes, prop precedence, hooks, navigation and event policy. Toggle's
useSwitchDescription hook remains in each adapter. The production switch still
hides its track; the DS track retains its prior accessibility attributes.
Production segment selection suppresses repeated values; DS still emits them.
The icon renderer preserves the production falsy-icon expression behavior.

Drawer and Pagination already compose their DS counterparts on this base. Their
production adapters were preserved. Forms and DataTable are feature compositions;
no demonstrated original renderer duplication justified changing them here.

Storybook main applies reviewNativeButtons to native button JSX. Both extracted
renderers remain under src and eligible for that transform. Switch/radio roles
suppress inferred action glyphs in ReviewNativeButton. No transform, scanner,
marker, inventory or generated artifact was changed. This unit adds no migrated
source marker and does not change any caller's review boundary.

The historical 19-importer disposition and expanded 517-binding census are
separate evidence sets. This patch does not claim that either census is closed.
Review retains census ownership and must reconcile original caller disposition;
no expanded caller migration is included. Frozen Button, Badge, Input and Select
pairs, their helpers/tests, and all separately owned feature callers are untouched.

Validation: frozen root, CLI and tests dependency installs succeeded. Focused
Vitest from tests, maxWorkers=2: remaining-renderers-2305.test.js and
segmented-control-disabled-selection.test.js, 2 files / 6 tests passed. Scoped
ESLint passed. Separate git diff --check passed. Commands had 300-second ceilings.
No browser, e2e or full inventory run. Review qualification remains outstanding.

Review correction: DS Toggle track has no aria-hidden attribute; legacy track retains aria-hidden=true. Internal appearance is separated from the original root rest attributes through buttonProps. SegmentedControl retains legacy zero text and DS zero omission.
