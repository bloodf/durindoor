# Recover PR 2742 onto current main

- Main input: `5710e577e46db52a5d5c2171ba84d2286bf87d72`.
- Recovered input: `cd44854e58c2359e177610b48eb77e6c3ea5b177` (`origin/mac/arch-part14`).
- Common base: `8cc1101db890fd129f7d078e10a7c139766d359d`.

## Scope and composition

PR 2742 moves Copilot Web, Perplexity Web and Kimi Web onto `WebSessionExecutor.runSession` and its shared transport. Setup sends use the non-billable transport, while chat sends use `sendBillable`, including Copilot's custom WebSocket transport. The base handles quota-ticket transfer, caller cancellation and header deadlines. Provider streaming parsing and text cleanup remain as on main.

The three executor files did not change on main after the common base, so the recovered changes merge without conflicts. Main's later shared transport change for Adapta and DeepSeek pre-abort handling remains in place and does not target these providers. The original PR's cross-family approval was for its original head, not this composition.

## Evidence and limits

The requested 12-file scoped fixture gate passed: 12 files and 366 tests, with private HOME, DATA_DIR, TMPDIR and cache, and provider/publisher credentials excluded. Frozen root, CLI and test installs passed with the authorized private install command. They exercise simulated transports and provider frames; they are not proof against live providers. No live provider calls, full build, or full inventory were run by this worker. Independent review and the controller's clean-checkout gate remain required.
