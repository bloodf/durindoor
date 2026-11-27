# Claude cache TTL control: Chromium browser proof

This report records real-browser verification of the Token Saver "Claude prompt cache lifetime" control described in [the UI report](claude-cache-ttl-ui-nov27.md) and [the backend report](claude-cache-ttl-backend-nov27.md). It is verification only. No product, test or website file changed in this unit.

Source under test: `2d2e6cb0b9ffa72884ccb971ca1d1500f3957225`, the integration head that contains the Review5 shared SegmentedControl keyboard fix. The only commit added on top changes documentation.

## Harness

The actual `TokenSaverClient` component, rendered with `view="settings"`, was bundled from the checkout with the repository's own esbuild package. The bundle used the `jsconfig.json` path aliases, a two-function `os` shim (`platform`, `arch`) and a one-line `process` banner for browser execution. No dependency was installed for this unit. The already-installed esbuild and Playwright packages from a sibling worktree of the same repository were reused by explicit path.

Playwright drove headless Google Chrome 158.0.8127.36. Every request went through context route interception. Requests to the fixture origin `http://fixture.invalid/` were fulfilled from an in-process mock of `/api/settings` (GET and single-field PATCH) and of the Headroom and PXPIPE status routes. Every other request was aborted and counted. The count was zero in all scenarios. `EventSource` was replaced with an inert class. No Next.js server, DurinDoor listener, settings database, provider credential or network service was started or contacted.

All build and browser commands ran under `env -i` with only `PATH`, a private `HOME`, `DATA_DIR`, `TMPDIR`, `XDG_CACHE_HOME` and `XDG_CONFIG_HOME` in a fresh `mktemp` directory under `/var/tmp`. Each command had a 300-second ceiling. Command output, the harness scripts and screenshots stay in that private directory and are not committed.

The first browser run failed in every scenario with `PAGE ERROR process is not defined`, because the bundle did not define `process` for browser code. The run was discarded and its log retained privately. The second run added the `process` banner and completed with exit code 0. All observations below come from that run.

No Tailwind stylesheet or icon font was loaded. Screenshots show unstyled markup, and Material Symbols ligature names such as `refresh` appear as plain text. Visual styling, focus-ring appearance and contrast are therefore not verified.

## Passed observations

The values below are literal readings of `aria-checked`, the native `disabled` property, `tabIndex` and `document.activeElement` from the rendered DOM.

- **Loading.** While the settings GET was held, "Loading settings…" was visible and the radiogroup was absent. After release, the radiogroup rendered.
- **Load error.** A 503 settings GET rendered "Unable to load settings. Reload this page to try again." with `role="alert"`. The radiogroup was absent.
- **Absent setting.** The radiogroup was found by its accessible name, "Claude prompt cache lifetime". Environment default was checked, disabled and had tabindex -1. 5 minutes was unchecked, enabled and had tabindex 0. 1 hour was unchecked, enabled and had tabindex -1. No PATCH was sent on load.
- **Tab reachability.** The first Tab from the document focused the "5 minutes" radio. Focusing sent no PATCH.
- **Native Space.** Space on the focused "5 minutes" radio sent exactly one PATCH, `{"claudeCacheTtl":"5m"}`. While that PATCH was held, all three radios were disabled and had tabindex -1. After the PATCH resolved, 5 minutes was checked and was the only tab stop.
- **Native Enter.** With `5m` stored, Enter on the focused "1 hour" radio sent exactly one PATCH, `{"claudeCacheTtl":"1h"}`, and 1 hour became checked. Focus reached "1 hour" programmatically in this scenario, not by keyboard.
- **Persistence and reload.** After a 5m save, a full page reload rendered 5 minutes checked. After a 1h save, a reload rendered 1 hour checked.
- **Remount.** Unmounting and remounting the component in the same page with `1h` stored rendered 1 hour checked.
- **Unrelated settings retained.** Every PATCH body contained only `claudeCacheTtl`. The mock's stored `customPrompt: "keep this"` and `rtkEnabled: true` were unchanged after every save, failure and retry.
- **Save failure.** With `1h` stored, clicking "5 minutes" against a 503 PATCH response of `{"error":"Storage unavailable"}` rendered an alert, "Claude cache lifetime: Not saved. Storage unavailable", with a "Retry Claude cache lifetime" button. The radios still showed 1 hour checked.
- **Retry.** After the PATCH mock returned to success, pressing Enter on the focused retry button sent the same single-field body again. 5 minutes became checked, the alert disappeared and a reload rendered 5 minutes checked.
- **Stored values.** `"bogus"` and `null` rendered 5 minutes checked. `" 1H "` rendered 1 hour checked.
- **Phone width.** At 390 by 844, `scrollWidth` equalled `clientWidth` (390), so there was no horizontal overflow in the unstyled render.

## Failed observation: focus lost after save

After every completed save, focus left the control. `document.activeElement` was `<body>` after Space, Enter, a pointer click and keyboard activation of the retry button.

Reproduction in the harness:

1. Load with `claudeCacheTtl` absent and press Tab. Focus is on "5 minutes".
2. Hold the PATCH and press Space. While the PATCH is pending, focus is already `<body>` and all radios are disabled.
3. Resolve the PATCH. 5 minutes is checked, but focus stays on `<body>`.
4. Press ArrowRight. Nothing happens and no PATCH is sent.
5. Press Tab. Focus moves to the first focusable element after the control, the "(RTK)" link.

Cause from source inspection: `SegmentedControl.selectOption` focuses the activated radio. The Token Saver caller then passes `disabled={settingWrites.claudeCacheTtl?.pending}`, which sets native `disabled` on every radio during the write. Chrome removes focus from a focused element that becomes disabled. After a failed save, the retry button also unmounts once the retry succeeds, so focus falls to `<body>` there as well.

Proposed narrow fix, not applied in this unit: keep the radios focusable while a write is pending. Mark the group `aria-busy` or the radios `aria-disabled` and ignore activation during the pending write; `saveSetting` already rejects concurrent writes for the same key. Alternatively, restore focus to the selected radio when the pending state clears. A regression test should run in a real browser, because HappyDOM does not reproduce focus loss from disabled elements. A separate fix and final-browser verification unit owns this.

## Observation needing a product decision

With the setting absent and focus on "5 minutes", ArrowRight selected and saved **5 minutes**, not 1 hour. `SegmentedControl` computes arrow movement from the selected value. The selected value is the disabled Environment default, which is not in the enabled list, so the first enabled option is chosen. The keyboard user who expected 1 hour gets 5 minutes saved. This matches the Review5 tests, which assert arrow selection of 5m first, but it differs from the focused-option movement a user might expect. Whether to compute arrow movement from the focused radio is a product decision; this report does not classify it as a defect.

## Not verified

- **Environment inheritance in the browser.** The control never displays the effective inherited duration. With the setting absent it shows "Environment default" and the static sentence that the default is 5 minutes unless `CLAUDE_CACHE_TTL` is `1h`. Browser rendering is identical whether the server environment is `1h`, `5m` or unset. Earlier backend environment-inheritance probes exercised only the runtime config module. They are not browser or end-to-end integration evidence. No test here ran the real settings API with `CLAUDE_CACHE_TTL` set.
- **Real server path.** The Next.js route, authentication, `confirmPassword` re-authentication and real settings persistence were replaced by the mock.
- **Keyboard path to "1 hour" from a stored 5m.** ArrowRight from a checked "5 minutes" was not exercised in Chromium.
- **Styling.** Focus-ring visibility, contrast, dark mode and styled phone layout were not checked.
- **Screen-reader output.** Roles, accessible names and the alert role were read from the DOM; no assistive technology was run.

## Correction to the earlier report

The UI report previously said Storybook screenshot tooling required a running service "prohibited for this task." The original work order restricted production services. It did not forbid an isolated browser harness. The specific harness then available, Storybook screenshots, needed a running service, and that is why no browser evidence existed earlier. The UI report sentence now says this.

## Checks

`node scripts/check-docs.mjs` and `git diff --check` were run on this documentation change. Independent review of this report and full CI remain outstanding.
