# Issue 2699: Responses EOF usage projection

Base before the bounded product change: `2cfd8256f5bb9524685072ee988a94fec5bc45ad`.
The source issue is [DurinDoor issue 2699](https://github.com/bloodf/durindoor/issues/2699).
Upstream reference: #21335 at `a3ccdf764a10e214e8d8d0e44367fc32b78c17f8`.
The upstream TypeScript receipt refactor was context, not copied into this JS tree.

## Product change

Before the fix, the regression reproduced two failures among eight cases: a
translated `response.completed` receipt at bare EOF skipped usage projection,
and negative totals bypassed normalization. `createSSEStream.flush` now sends
the parsed Responses terminal tail through the existing `processLines` pipeline
and consumes the buffer once. This reuses normal translation, usage buffering,
cost projection, error handling and replay tracking. Other provider tails and
malformed JSON keep their existing fallback behavior.

The regression streams encoded bytes through
`createSSETransformStreamWithLogger`, the wrapper used by
`handlers/chatCore/streamingHandler.js:buildTransformStream`. It checks that
`saveUsageStats({ tokens: usage })` receives raw input/output/total usage
`80/9/109`, cache tokens `20` and reasoning tokens `3`, without client margin or
projected cost. The provider logger receives the original receipt bytes.
Persistence and pricing are mocked; no provider requests run. No usage tracking,
pricing, billing, account fencing or margin rules changed.

Regression file: `tests/unit/issue-2699-response-eof-projection.test.js`. It
covers LF, CRLF and unterminated EOF, one-byte chunks, cache/reasoning usage,
negative totals, `[DONE]`, native Responses bytes, terminal errors and partial
JSON.

## Scope and verification

The empty-override behavior previously added to `scripts/checks.sh` and its
three shell-entrypoint cases addressed empty selection variables exported by
our project-local gate wrappers. Those wrappers have since been corrected to
omit unset or empty optional variables while preserving nonempty selection
paths. That wrapper fix is separate from the EOF product change, so the
selector behavior and tests are restored to their pre-`d940f5391f` state. The
three cases asserted a wrapper-specific contract and were removed for scope;
the original selector assertions remain intact.

Current focused verification passed: `tests/unit/checks-select.test.js` and
`tests/unit/issue-2699-response-eof-projection.test.js`, 15 tests across two
files. The two restored selector files exactly match their blobs at
`9b880e33f997204be0028ab30c8a9ea9637f519c`. This is not a full local CI run.

The prior EOF work also recorded a 16-file, 395-test run and scoped lint pass.
The current focused run was performed with a credential-stripped environment
and private per-run HOME, DATA_DIR, temporary and cache directories. No
machine-specific paths are recorded here.

Issue 2701 owns Claude final-text snapshot and fallback estimation. Its seam is
the shared translate-mode EOF fallback following the Responses-only terminal
dispatch. The existing fallback, pending Claude finish release and null
translator flush remain in place; Responses snapshot equivalence is not
asserted here.
