# Claude cache TTL dashboard control

Source: 9router #5884, pinned commit `d363dd0365d6ba523d97dead76180e5127d05cbb`. This change adds the bounded Token Saver settings control to the backend described in [the backend report](claude-cache-ttl-backend-nov27.md).

An absent saved setting inherits `CLAUDE_CACHE_TTL`, read at startup. The environment value `1h`, after trimming and case folding, selects one hour; all other values, including an unset variable, select five minutes. A saved setting takes precedence. Unsupported saved values and null select five minutes. The control leaves an absent value untouched until the user chooses a duration. The existing settings API does not expose removal of this setting, so the dashboard cannot return a saved choice to environment inheritance.

System and tool anchors remain one hour. The backend report describes explicit client markers and other routing limits. This control does not establish full upstream parity.

Focused verification used private HOME, DATA_DIR and temporary state with no provider credentials. `tests/unit/claude-cache-ttl-control.test.js` and `tests/unit/v5-int-12-token-saver.test.js` passed 16 tests in total, including the selection, single-field PATCH, retained unrelated setting, remount and failed save. The dedicated control test also passed using the gate selector on its own. Focused ESLint reported zero errors and one existing hook dependency warning. No live provider or production gateway was used. Visual browser evidence was not captured: the repository's Storybook screenshot tooling requires a running service, prohibited for this task. Exact-head independent review and full CI remain outstanding.
