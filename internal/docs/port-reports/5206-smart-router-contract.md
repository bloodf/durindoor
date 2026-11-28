# Frozen #5206 candidate-choice foundation

Status: INCOMPLETE whole head. This unit adds pure helpers only; it does not activate smart routing or replace the existing difficulty classifier.

Source base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, head `a78f3f454aab5a99eb025aa8819dc3c13284a1f5`. Only immutable raw source was retrieved and read in full:

- [Pure helper](https://raw.githubusercontent.com/decolua/9router/a78f3f454aab5a99eb025aa8819dc3c13284a1f5/open-sse/services/systemoneRouter.js), SHA-256 `6a6ef6045c86c4d1a82fe16aa3a1da679a6042aedcb1f9184cb1e9b611c0a609`.
- [Literal instruction tests](https://raw.githubusercontent.com/decolua/9router/a78f3f454aab5a99eb025aa8819dc3c13284a1f5/tests/unit/smart-router-instructions.test.js), SHA-256 `f5536685f9e9cfaec49a7869bc42442812347cf18213b18895c303867e0fd09d`.
- [Dispatch adapter](https://raw.githubusercontent.com/decolua/9router/a78f3f454aab5a99eb025aa8819dc3c13284a1f5/src/sse/services/systemoneRouter.js), SHA-256 `cfea1f1b39fb2391c70d1db98e6ef0c914155a9dff6017ab24172152a5d5ec1c`.

Implemented `extractPromptState`, candidate-keyed `buildChoiceCriteria`, `buildSystemOneRouteRequest`, `parseSystemOneRouteAnswer` and `orderModelsByChoice`. State retains the source 2,000-character bound. Each request owns fresh criteria and question objects. Nonblank string instructions are trimmed; all other values use the literal source default. The builder skips empty state or fewer than two distinct candidates. Answers promote only a configured choice; invalid/outside choices retain original order. Probabilities rank only remaining configured candidates, with stable ties and unscored candidates last. Inputs are not mutated. Prototype-like keys are own data properties; malformed optional metadata is ignored without coercing objects or booleans. No sticky-session store is introduced.

Evidence: focused Vitest run passed, 1 file and 23 tests, exit 0, with `timeout 295 node node_modules/vitest/vitest.mjs run unit/smart-router-instructions-5206.test.js --maxWorkers=2` from `tests/`, using a private HOME/DATA_DIR/TMPDIR/cache and an allowlisted credential-free environment. Literal tests cover the source multiline example/default question, sequential isolation, injected outside choice, candidate-only order, malformed answers/metadata, prototype-like keys, state extraction/bounds and frozen inputs. Expected routing examples are literal fixtures rather than values computed from implementation exports.

Remaining: source/System One dispatch adapter with existing credentials, proxy, cancellation and timeout handling; top-level and nested combo caller forwarding; strategy settings persistence and UI activation. Actual caller/UI/settings holds remain in force. No account, provider network, live routing, full-suite, build or browser claim. Existing provider behavior/tests and the failure baseline are untouched.

First failed check: the same focused command exited 1 before collection with `MODULE_NOT_FOUND` for this worktree's `tests/node_modules/vitest/vitest.mjs`, at HEAD `192afe2e4a91d96c49ae897f610c7b3003bc3b95`. Raw failure is `/var/tmp/dd-orq.9esQAT/focused.log`. Narrow inspection confirmed dependencies absent locally but installed in the parent checkout. Local ignored root/tests dependency links corrected setup; no selectors or gates changed. Only the focused file was rerun. No assertion failure occurred.

Successful raw runtime evidence: `/var/tmp/dd-orq.o0t2aV/focused.log`. `git diff --check` also passed.
