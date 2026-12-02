# Recover PR 2743 on current integration

- Integration input: `64023e63712da9789016f23e6741785d2c8d6538` (includes current main `5710e577e46db52a5d5c2171ba84d2286bf87d72` and the recovered PR 2742 transport).
- PR 2743 input: `240fa3bd518cbf79dd64e596176194054303e59c`; common ancestor: `8cc1101db890fd129f7d078e10a7c139766d359d`.
- The PR changes only the M365 executor, which had no intervening changes on the integration side since that ancestor. The merge applied cleanly. The shared base retains its current main-side behavior. M365 setup uploads use `transport.send`, while each WebSocket turn uses `transport.sendBillable` with the socket transport; existing cancellation, retry settlement and ticket transfer remain in place. Gemini's pre-abort HTTP 499 exception and ChatGPT executors were not migrated.

## Scoped evidence

The specified frozen root, CLI and tests installs passed with Node v24.22.3 and pnpm 12.18.0 in the private stripped environment. The exact nine-file requested Vitest command passed: 9 files, 363 tests. The same selection plus `unit/recover-2743-transport.test.js` passed: 10 files, 364 tests. Focused ESLint on the executor and new test passed. No protected evidence was edited.

These are offline fixture results; they do not qualify live Microsoft service behavior, real account billing, proxies or credentials. No build or full inventory was run in this worker. Independent clean-checkout unit qualification and current review remain outstanding; historical PR approval is not qualification.

## Continuation on qualified base

Preserved commit `bccc6d62e19532e1cb7b3b5d22814da0114b60dc` was merged onto `3514a285c541acdfe182d0958a092d4f20805d60` without conflicts, retaining the original PR head as an ancestor. The pinned frozen installs passed, followed by the specified ten-file offline selection: 10 files and 364 tests passed. The limitations above still apply.
