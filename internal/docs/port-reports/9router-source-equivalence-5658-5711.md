# 9router frozen source equivalence: #5658 and #5711

This report reconciles only the two exact rows in [dispositions 101–125](9router-freeze-pr-dispositions-0101-0125.md), against the frozen action inventory [02](9router-frozen-action-inventory-02.md) and recorded immutable comparisons in [source recovery 01](9router-freeze-source-proof-recovery-01.md). The compared PR base is `1855aa44473e88feac9d3f131b9c0c5fc9706b68`; the exact heads are #5658 `ccf12b56365dc350263a19233276dd3dba621c8b` and #5711 `882ffa54465fac1968acf6f75fdd7a93593ab526`. The inventory freeze is `5ae63d22847e07042e235b40e1d926b65e509013` at `2026-11-27T23:49:25.752045Z`. No latest-head or post-freeze source query was made. The immutable compare receipts and source summaries are reused from the recorded evidence, not presented as new retrieval.

## #5658 — exact head `ccf12b56365dc350263a19233276dd3dba621c8b`

The recorded immutable comparison has three changed paths: browser-pool implementation, Muse Web executor, and `browser-pool-active-pages.test.js`. The behavior in those paths is accounted for as follows:

- Open non-warmup pages represent active work. The pool idle timeout must not shut down while such a page is open. Local `open-sse/services/browserPool.js` uses that active-page predicate in `resetIdleTimer`; the existing `tests/unit/browser-pool-active-pages.test.js` assertions cover a long-running page surviving idle checks and an idle pool still shutting down.
- TTL eviction must retain a context while its non-warmup page is active, then permit eviction after it becomes idle. The local `evictStaleContexts` applies the same predicate. Existing assertions cover active work alongside a stale idle context, closed pages, and later idle eviction.
- If Muse page setup fails before ownership transfer, the page and pool context must be cleaned up. The upstream Muse Web path is not the same provider as local Muse Spark, so filename similarity or identity is not claimed. The corresponding local ownership contract is implemented in `open-sse/executors/muse-spark-web/fresh-access-token.js`: page acquisition/setup is inside `try`, and `finally` closes the owned page and releases the pool key, including setup failure. The recorded recovery explicitly limits this to cleanup equivalence, not identical Muse protocols or live behavior.
- The upstream assertions exercise active-page retention, warmup exclusion, closed-page handling, stale idle eviction, release, and shutdown. The corresponding local `browser-pool-active-pages.test.js` assertions cover those cases. They are existing assertions inspected, not tests executed in this task.

**Disposition: already present (source-equivalent) for the complete pinned behavior.** Retain existing #2056/source-recovery-01 ownership; no duplicate implementation is assigned.

## #5711 — exact head `882ffa54465fac1968acf6f75fdd7a93593ab526`

The recorded immutable comparison has four changed paths: profile page, settings repository, sidebar, and `update-notification-preference.test.js`. Each changed behavior is accounted for:

- New and legacy settings default update notifications to enabled. Local `src/lib/settings/settingsSchema.js` sets `showUpdateNotifications: true`.
- A user can opt out and the preference persists. Local profile settings call the settings store patch operation for `showUpdateNotifications`; the repository/store persistence path is covered by existing `tests/unit/update-notification-settings-port.test.js` assertions, including persistence across unrelated writes and later re-enabling.
- The profile exposes the preference and reports save failure. Local `src/app/(dashboard)/dashboard/profile/page.js` renders the “Show update notifications” control, disables it while loading/saving, and displays an alert when saving fails.
- Sidebar version checks and update prompts wait for settings and respect opt-out. Local `src/shared/components/Sidebar.js` treats unresolved settings as not enabled, skips the effect when disabled, and aborts the request/timer on preference change or unmount. Existing assertions cover late settings reads, suppressed version requests, and late responses being ignored.
- The upstream test path differs from the local test filename, but local `tests/unit/update-notification-settings-port.test.js` contains the matching persistence and mocked sidebar/store assertions. A filename difference does not imply a missing behavior.

**Disposition: already present (source-equivalent) for the complete pinned preference behavior.** Existing implementation owners are retained; no duplicate implementation is assigned.

## Evidence boundary

These are source-equivalence dispositions based on the recorded exact immutable comparisons plus inspection of the corresponding local code and existing assertions. No assertions were run for this reconciliation. No browser, e2e, full suite, live provider, visual acceptance, or runtime receipt is claimed. Those missing executions alone do not leave a pinned source behavior unaccounted for, and this report makes no readiness, general parity, or v5 completion claim. The owner-deferred browser/e2e/full execution remains deferred. No product source or test was changed.
