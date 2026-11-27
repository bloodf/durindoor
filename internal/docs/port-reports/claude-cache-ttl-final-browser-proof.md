# Claude cache TTL control: final browser proof

This unit is verification only. It re-runs the real-browser check of the Token Saver "Claude prompt cache lifetime" control that [the earlier browser proof](claude-cache-ttl-browser-proof.md) recorded, at the current integration head, and adds the focus-retention case that the earlier proof flagged as failing. No product, test, website or tool source changed in this unit. The only change is this report.

Source under test: `de463e2da47b46311f5a4ad439ba3cf09e025bfc`. The working tree was clean at that commit, and the verified source files are unchanged by this unit.

## What the earlier proof left open

The earlier browser proof found one failing observation: focus left the control after every completed save, because the radios were natively disabled during the write and Chromium drops focus from a focused element that becomes disabled. The current source carries a focus holder in `src/app/(dashboard)/dashboard/token-saver/TokenSaverClient.jsx` (`holdClaudeCacheFocus`, `claudeCacheFocusTarget`, `retryClaudeCacheTtl`). This unit checks that behaviour in Chromium at the current head: focus is kept during the write, restored after it, and not taken away from a control the user moved to.

## Harness

The actual `TokenSaverClient` component, rendered with `view="settings"`, was bundled from the checkout with the repository's own esbuild version (0.28.2). The bundle used the `jsconfig.json` path aliases, a two-function `os` shim (`platform`, `arch`) and a one-line `process` banner for browser execution. No dependency was installed for this unit; esbuild and Playwright were reused from already-installed packages by explicit path.

Playwright 1.63.0 drove headless Chrome for Testing 153.0.8010.12 (browser revision 1243). Every request went through context route interception. Requests to the fixture origin `http://fixture.invalid/` were fulfilled from an in-process mock of `/api/settings` (GET and single-field PATCH) and of the Headroom and PXPIPE status routes. Every other request was aborted and counted. The count was zero in all twelve scenarios, and the distinct request paths per scenario were the fixture document, the bundle, `/api/settings`, `/api/headroom/status`, `/api/headroom/extras`, `/api/pxpipe/status` and `/api/pxpipe/logs`. No Next.js server, DurinDoor listener, settings database, provider credential or network service was started or contacted.

All build, browser and probe commands ran under `env -i` with only `PATH`, a private `HOME`, `DATA_DIR`, `TMPDIR`, `XDG_CACHE_HOME`, `XDG_CONFIG_HOME` and `XDG_STATE_HOME` in a fresh private temporary directory. Each command had a 300-second ceiling. Harness scripts, raw logs and screenshots stay in that private directory and are not committed.

No Tailwind stylesheet or icon font was loaded. Screenshots show unstyled markup, and Material Symbols ligature names such as `refresh` appear as plain text inside button text. Visual styling, focus-ring appearance and contrast are therefore not verified.

### Failed harness commands, with the exact failure

Three runs failed before the observations below. Each failure was in the harness, not in the product source, and each discarded run was kept privately.

1. Build: `ERROR: Cannot read file: .../src/store/settingsStore` (and the same for `useCopyToClipboard` and `SetupDiagnosticCard`), plus `ERROR: The JSX syntax extension is not currently enabled` for `PxpipeClient.js`. Cause: extensionless import specifiers and a `.js` file containing JSX. Fixed by resolving alias targets against the `.js`, `.jsx`, `.json` and `index` candidates and by loading `.js` files as JSX.
2. Browser: `pageerror: arch is not a function` at `mapStainlessArch`. Cause: the `os` shim exported `arch` as a string while the consumer calls `os.arch()`. Fixed by making both `platform` and `arch` functions.
3. Browser, scenario 6: `page.evaluate: TypeError: Cannot read properties of undefined (reading 'focus')`. Cause: the harness matched the retry button on the text prefix `Retry`, while the rendered button text begins with the Material Symbols ligature `refresh`. Fixed by matching on a substring.

No defect in the product source was observed in any of the three failed runs.

## Verified observations in Chromium

The values below are literal readings of `aria-checked`, the native `disabled` property, `tabIndex`, `aria-busy`, `aria-disabled` and `document.activeElement` from the rendered DOM of the real component.

### Loading and load error

- **Loading.** While the settings GET was held open, the text "Loading settings…" was visible in a `role="status"` region and the radiogroup was absent. After the response was released, the radiogroup rendered.
- **Load error.** A 503 settings GET rendered "Unable to load settings. Reload this page to try again." in a `role="alert"` region. The radiogroup was absent.

### Labels and selected state

- With the setting absent, the radiogroup was found by its accessible name, "Claude prompt cache lifetime". The heading read "Claude prompt cache lifetime" and the description read "Conversation cache anchors use 5 minutes or 1 hour. System and tool anchors remain 1 hour. The environment default is 5 minutes unless CLAUDE_CACHE_TTL is set to 1h."
- **Environment default**: `aria-checked="true"`, natively disabled, `tabindex="-1"`.
- **5 minutes**: `aria-checked="false"`, enabled, `tabindex="0"`.
- **1 hour**: `aria-checked="false"`, enabled, `tabindex="-1"`.
- No PATCH was sent on load. The first Tab from the document focused the "5 minutes" radio; the following tab stops were the "(RTK)" link and the first `role="switch"` button.

### Keyboard save and arrow navigation

- **Keyboard-only Space.** One Tab focused "5 minutes"; Space then sent exactly one PATCH, `{"claudeCacheTtl":"5m"}`. The radio then read `aria-checked="true"` with `tabindex="0"`, and the status region read "Claude cache lifetime: Saved".
- **Space with the radio focused.** Same single PATCH body, `{"claudeCacheTtl":"5m"}`.
- **ArrowRight.** With "5 minutes" focused and stored, ArrowRight sent exactly one PATCH, `{"claudeCacheTtl":"1h"}`. The "1 hour" radio read `aria-checked="true"` and `tabindex="0"`, and focus stayed on the "1 hour" radio.
- **ArrowRight with the setting absent.** With no stored value and "5 minutes" focused, ArrowRight selected and saved **5 minutes** (`{"claudeCacheTtl":"5m"}`), not 1 hour. `SegmentedControl` computes arrow movement from the selected value, and the selected value here is the disabled Environment default, which is not in the enabled list. This is the same behaviour the earlier proof recorded and it is unchanged at this head. It is a product decision, not a defect claim.

### Persistence and reload

- After the 5m save, a full page reload rendered "5 minutes" checked and enabled.
- After the 1h save, a full page reload rendered "1 hour" checked and enabled.
- After the successful retry, a full page reload rendered "1 hour" checked and enabled.

### Focus retention during success, failure and retry

- **During the write.** While the PATCH was held, the three radios were natively disabled with `tabindex="-1"`, the radiogroup carried `aria-busy="true"` and `aria-disabled="true"`, the status region read "Claude cache lifetime: Saving…", and `document.activeElement` was the focus holder container inside the `claude-cache` card. It was never `<body>`.
- **After a successful save.** `document.activeElement` was the "5 minutes" radio itself, with `aria-checked="true"`. Focus was restored to the option that was activated, not left on the container and not dropped to `<body>`.
- **After a failed save.** With a 503 PATCH body of `{"error":"Storage unavailable"}`, the alert region read "Claude cache lifetime: Not saved. Storage unavailable" and a "Retry Claude cache lifetime" button was present. The radios still read "5 minutes" as `aria-checked="true"`, so the rejected value did not appear saved. `document.activeElement` was the "1 hour" radio, not `<body>`.
- **Retry.** With the retry button focused, Enter sent the same single-field body again, `{"claudeCacheTtl":"1h"}`. The "1 hour" radio became `aria-checked="true"`, the alert disappeared, the status region read "Claude cache lifetime: Saved", and `document.activeElement` was the "1 hour" radio, not `<body>`. Focus did not fall to `<body>` when the retry button unmounted.
- **No focus stealing when the user moved.** Focus was moved to the RTK `role="switch"` control while the PATCH was pending. When the write resolved, `document.activeElement` was still that switch, and the TTL control was not focused again. The save still applied and the status region read "Claude cache lifetime: Saved".

### Single-field writes and unrelated settings

- Every PATCH body observed in every scenario contained exactly one key, `claudeCacheTtl`: `{"claudeCacheTtl":"5m"}`, `{"claudeCacheTtl":"1h"}`. The failed attempt and the retry sent the same single-field body.
- The mock's unrelated settings were retained after every save, failure and retry. After the saves the mock store still held `rtkEnabled: true` and `customPrompt: "keep this"`, with only `claudeCacheTtl` added.

### Phone width

- At 390 by 844, `document.documentElement.scrollWidth` equalled `clientWidth` (390), so there was no horizontal overflow in the unstyled render.

### Harness noise

- Every rendered page also showed the alert "PXPIPE dependency missing. Reinstall application to restore it." That comes from the mocked `/api/pxpipe/status` response reporting no installation. It is unrelated to the cache TTL control and is not a finding.

## Backend probes, verified separately

The browser harness mocks `/api/settings`, so it cannot prove how the server inherits `CLAUDE_CACHE_TTL`. That question was checked separately, against the same exact head, with a focused probe that imports the real backend modules (`open-sse/config/runtimeConfig.js`, `src/lib/settings/settingsSchema.js`, `open-sse/translator/formats/claude.js`) and prints their behaviour. Each environment value ran in its own process, because the default is computed at module load.

| `CLAUDE_CACHE_TTL` | default from env | absent setting resolves to | explicit `5m` | explicit `1h` | persisted default in the settings schema |
| --- | --- | --- | --- | --- | --- |
| unset | `5m` | `5m` | `5m` | `1h` | none |
| `1h` | `1h` | `1h` | `5m` | `1h` | none |
| `5m` | `5m` | `5m` | `5m` | `1h` | none |
| `bogus` | `5m` | `5m` | `5m` | `1h` | none |

- Parsing: `1h` gives `1h`, ` 1H ` gives `1h`, `5m` gives `5m`, `bogus` gives `5m`, `null` gives `5m`.
- Only absence inherits the environment. An explicit setting always wins, including an explicit `5m` while the environment says `1h`.
- The settings schema types `claudeCacheTtl` as a string and has no persisted default for it, so a settings read or an unrelated write cannot mask an environment default.
- Anchoring on a Claude body: with an absent setting the conversation marker carries no `ttl` when the effective value is `5m` and `ttl: "1h"` when the effective value is `1h`; system and tool markers keep `ttl: "1h"` in every case.

These probes exercise the backend modules. They are not browser evidence and not an end-to-end test of the settings API.

## Not verified

- **Environment inheritance through the browser.** The control never displays the effective inherited duration. With the setting absent it shows "Environment default" plus the static sentence about `CLAUDE_CACHE_TTL`, and the browser render is identical whether the server environment would be `1h`, `5m` or unset. The probe above covers the backend resolution only; no run here exercised the real settings API with `CLAUDE_CACHE_TTL` set.
- **Real server path.** The Next.js route, authentication, `confirmPassword` re-authentication and real settings persistence were replaced by the mock.
- **Styling.** Focus-ring visibility, contrast, dark mode and the styled phone layout were not checked.
- **Screen-reader output.** Roles, accessible names and the alert role were read from the DOM. No assistive technology was run.
- **Full CI.** No full test suite, lint run or CI pipeline was executed for this unit, and no acceptance of the UI rewrite is claimed here.

## Checks

`node scripts/check-docs.mjs`, `git diff --check` and `git diff --cached --check` were run on this documentation change under the isolated evidence runner, with a private per-run environment. Independent review of this report and full CI remain outstanding.
