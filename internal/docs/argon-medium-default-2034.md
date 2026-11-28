# Argon bare default: decision34 (#2034)

Decision34 changes only the Antigravity bare `gemini-4-argon` default to
`gemini-4-argon-medium(medium)`. Explicit tier aliases, body-selected tiers and
other model defaults retain their behavior. The earlier gate rejection and PDF/CLI
history remain in [the frozen contract report](argon-frozen-contract-2034.md).

Source: decolua/9router #4934, `open-sse/providers/registry/antigravity.js`,
frozen base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, head
`64492c7e21eff6a4130a30c46cfde0daf243bb20`; cached packet entry and pinned
OmniRoute alias contract at `9671192011beb2d7f83979f40be488c5da8772b9`.
Local base: `18928ce4594d957d791ca003b25c1b81ee78de45`, including PDF/CLI
`1029abe77b189d96767771f3da5f339fe70f8bd3`.

Focused selectors: `antigravity-argon-medium-default-2034`,
`argon-frozen-contract-2034`, `antigravity-current-source-parity`,
`antigravity-tool-thinking-bridge-port`, `antigravity-gemini4-catalog`.
Five files, 86 tests passed; the preserved PDF fixture retains 17 cases.
The transport fixture is mocked and guards sockets. Tests used maxWorkers=2,
private runtime directories and a frozen offline dependency graph. Scoped ESLint
passed with one existing anonymous-export warning. The registry-related discovery
was interrupted before collection completed; it is not a passing gate.

Pricing remains UNRESOLVED and unchanged; quota, admission, transport,
signature and translation were not changed. This is not whole-head parity or
live provider evidence. Other frozen-head facets remain subject to their prior
dispositions.
