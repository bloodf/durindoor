# Claude cache TTL dashboard control

Source: 9router #5884, pinned commit `d363dd0365d6ba523d97dead76180e5127d05cbb`. This change adds the bounded Token Saver settings control to the backend described in [the backend report](claude-cache-ttl-backend-nov27.md).

An absent saved setting inherits `CLAUDE_CACHE_TTL`, read at startup. The environment value `1h`, after trimming and case folding, selects one hour; all other values, including an unset variable, select five minutes. A saved setting takes precedence. Unsupported saved values and null select five minutes. The control leaves an absent value untouched until the user chooses a duration. The existing settings API does not expose removal of this setting, so the dashboard cannot return a saved choice to environment inheritance.

System and tool anchors remain one hour. The backend report describes explicit client markers and other routing limits. This control does not establish full upstream parity.

Focused verification used private HOME, DATA_DIR and temporary state with no provider credentials. `tests/unit/claude-cache-ttl-control.test.js` and `tests/unit/v5-int-12-token-saver.test.js` passed 16 tests in total, including the selection, single-field PATCH, retained unrelated setting, remount and failed save. The dedicated control test also passed using the gate selector on its own. Focused ESLint reported zero errors and one existing hook dependency warning. No live provider or production gateway was used. Visual browser evidence was not captured in that earlier verification. The available Storybook screenshot workflow required a running service; the original restriction concerned production services and did not categorically prohibit an isolated browser harness. Exact-head independent review and full CI remain outstanding.

## Review5 keyboard regression

At reviewed head `5315bdaa70260ca540b67daab61bc36824cb22e1`, rendering the actual Token Saver settings route with `claudeCacheTtl` absent selected the disabled Environment default radio. Its tabindex was -1, and both enabled duration radios also had tabindex -1. The new actual-control regression test failed before the fix because 5 minutes had tabindex -1 instead of 0. Loading and focusing the control sent no PATCH.

The shared UI SegmentedControl now treats a disabled selection like an absent selection for tab-stop calculation only. The first enabled radio receives tabindex 0 while Environment default stays checked, disabled and informational until an explicit choice. No selection callback or persistence occurs on render or focus. Enabled selections retain their normal tab stop; fully disabled controls retain none. Navigation, native button activation, styles and caller persistence code are unchanged.

Caller inspection covered Token Saver levels and periods, usage periods and modes, timeline windows and views, PXPIPE windows, playground mode, model access policy, theme and auth settings. These callers use enabled selections or whole-control disabling; the fallback does not change their normal selection behavior. The separate `src/shared/components/SegmentedControl.js` implementation is untouched.

Focused verification ran with an empty child environment except PATH and private HOME, DATA_DIR and cache directories, with a 300-second command ceiling and no credentials, live calls or production services. Four files passed: `claude-cache-ttl-control.test.js`, `segmented-control-disabled-selection.test.js`, `v5-int-12-token-saver.test.js` and `ui-production-shared-actions.test.js`. New rendered-DOM assertions cover the inherited tab stop, no writes on focus, arrow selection of 5m and 1h, literal single-field PATCH bodies, pending disabling, rejected saves and retry. Existing reload and unrelated-setting assertions remain intact. Shared-control tests cover disabled selection, both forms of fully disabled control, enabled selection, disabled skipping and Home/End navigation.

HappyDOM is unit evidence, not browser evidence. Space/Enter tests dispatch keyboard events and explicitly supply the native button activation click that HappyDOM does not synthesize. The dependent Chromium browser-proof unit must confirm actual Tab reachability and native Space/Enter activation. The exact-head independent review and full local CI checkpoint remain outstanding. No baseline changes were made.

The four focused suites were repeated successfully after the isolation override, using `env -i`, private HOME/DATA_DIR/TMPDIR and caches under `/var/tmp`, and a 300-second ceiling. Focused ESLint on the changed component passed in that same isolation. The anti-slop gate passed with zero diagnostics across 3398 files before the override. Root ESLint first could not resolve `next/dist/compiled/babel/eslint-parser`; a NODE_PATH retry was stopped when the isolation override arrived. Root lint is therefore incomplete. Commitlint could not run because its CLI is not installed in this checkout; no package was downloaded to substitute for it.

Isolation disclosure: the initial three dependency installs used the inherited environment as directed by the initial work order. Before the override, tests and lint used `env -i` and private HOME/DATA_DIR/cache directories under `/tmp`, but did not set a private TMPDIR. Read-only and Git commands used the inherited environment. No live provider calls, production services, runtime secret rewrites or host setting changes were performed. Remaining executable checks used the stricter `/var/tmp` isolation.

The path gate rejected additions to the protected `claude-cache-ttl-control.test.js`. That file has been restored byte-for-byte to the base revision. The new actual-route keyboard regressions now live in `claude-cache-ttl-keyboard.test.js`; the original control test is retained unchanged. The five-file focused verification includes both files, the shared disabled-selection cases, Token Saver integration and production shared-action checks.

## Isolated continuation verification

Preserved head `e0c2699a841b0c8dbe103e70eee8b0c3c597f844` merged without conflicts into integration base `c453942a3f6`, producing `f73ec6e71d054366e8b98eb2156507048313fbae`. These are fresh results on the merged source; earlier results above are historical.

With the pre-fix shared component temporarily restored, all three cases in `claude-cache-ttl-keyboard.test.js` failed on the actual rendered Token Saver route. The enabled 5-minute option had tabindex -1 instead of 0. The fixed source was restored before the passing run. No protected test was edited.

The passing command, run from `tests/`, was:

```sh
node node_modules/vitest/vitest.mjs run unit/claude-cache-ttl-keyboard.test.js unit/segmented-control-disabled-selection.test.js unit/claude-cache-ttl-control.test.js unit/v5-int-12-token-saver.test.js unit/ui-production-shared-actions.test.js --maxWorkers=2
```

Both new regression files were checked with `test -s` before collection. All five files passed, with 30 tests total: 3 actual-route keyboard cases, 4 shared-control cases and 23 existing assertions. The protected control and Token Saver integration files remain byte-identical to the preserved unit base. Focused ESLint on the changed component and both new tests passed.

Root and test dependencies were installed with frozen lockfiles because this worktree had none. Installs, probes, tests and lint used `env -i`, an explicit tool PATH, private HOME, DATA_DIR, TMPDIR and cache/store paths under `/var/tmp/ttl-review5-GeZrSR`, and a 300-second ceiling. No ORQ selector variables were inherited. An initial probe stopped at configuration loading while the root install was still linking Playwright; it collected no tests and is not regression evidence. Private logs retain that attempt and the subsequent failing and passing runs.

No full-suite or browser result is claimed. HappyDOM explicitly supplies a click after Space/Enter events because it does not synthesize native button activation. The dependent Chromium unit must confirm native Tab, Space and Enter behavior. Independent exact-head review and the full local CI checkpoint remain outstanding. No selector scripts, baselines, frozen heads, host settings or GitHub state changed.
