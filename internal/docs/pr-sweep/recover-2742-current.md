# Recover PR 2742 onto current main

- Main input: `5710e577e46db52a5d5c2171ba84d2286bf87d72`.
- Recovered input: `cd44854e58c2359e177610b48eb77e6c3ea5b177` (`origin/mac/arch-part14`).
- Common base: `8cc1101db890fd129f7d078e10a7c139766d359d`.

## Scope and composition

PR 2742 moves Copilot Web, Perplexity Web and Kimi Web onto `WebSessionExecutor.runSession` and its shared transport. Setup sends use the non-billable transport, while chat sends use `sendBillable`, including Copilot's custom WebSocket transport. The base handles quota-ticket transfer, caller cancellation and header deadlines. Provider streaming parsing and text cleanup remain as on main.

The three executor files did not change on main after the common base, so the recovered changes merge without conflicts. Main's later shared transport change for Adapta and DeepSeek pre-abort handling remains in place and does not target these providers. The original PR's cross-family approval was for its original head, not this composition.

## Evidence and limits

The requested 12-file scoped fixture gate passed: 12 files and 366 tests, with private HOME, DATA_DIR, TMPDIR and cache, and provider/publisher credentials excluded. Frozen root, CLI and test installs passed with the authorized private install command. They exercise simulated transports and provider frames; they are not proof against live providers. No live provider calls, full build, or full inventory were run by this worker. Independent review and the controller's clean-checkout gate remain required.

## Redirect contract follow-up

The historical 12-file pass above belongs to the recovered review head `64023e63712da9789016f23e6741785d2c8d6538`; it is not a qualification of a later head. Review dispositions A and D retain intentional shared-base behavior. B has no supported callsite omitting the injected sender, so Copilot session helpers keep requiring it and do not fall back to raw fetch.

For C, Copilot session-start explicitly requests Fetch `redirect: "error"` through the shared setup sender. Redirect responses are refused without exposing their bodies. For E, physically dispatched setup failures retain `attemptStartedAt` while setup remains non-billable. Kimi refresh retains manual redirects: 3xx responses return null without a second dispatch or refresh credential replay, including same-origin and 307/308 redirects. No live redirect-following requirement was established.

On the reviewed head, the new provider fixture's negative controls failed as expected: Copilot used `manual` and its client error included the synthetic 307 body. After the fix, the new file passed 11 tests; the protected 12-file suite passed 366 tests; and the changed-file unit gate passed anti-slop and 100 tests in six files, including the new file. Frozen root, CLI and tests installs passed using Node v24.22.3 and pnpm 12.18.0. These are offline fixtures, including a Fetch redirect-mode simulation, not live-provider evidence or complete qualification. Different-family review and independent exact-head qualification remain required.
