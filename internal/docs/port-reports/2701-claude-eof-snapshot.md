# Claude EOF snapshot, issue 2701

## Revision and disposition

Read-only source review: [OmniRoute #21340](https://github.com/cheaper-inference/OmniRoute/pull/21340),
head `a02ff2bbf2a049cb6f2f0db61a47a4ffe226f6e0`. Its current diff extracts a
multi-format translated-text collector and invokes it for final translated events.
The [prior intake disposition](2026-11-27-full-parity-refresh.md) required EOF
review. This change ports only the independently reproduced Claude text slice.
The Responses snapshot subclaim remains unestablished and is not ported.

Local starting head: `4969b83ce43964f5c7a9ff3d395cc0fa5efcadb4`, including the
[issue 2699 EOF projection fix](2699-response-eof-projection.md). Supplied review
lane evidence reproduced the defect on main
`29490b783e83176d4d6a4162f76ee3dc79db66ea` and frozen train
`32a783d76d45d90bf0517015442f43fadd96106c`. Those revisions were not edited or
retested here. This worktree reproduced it independently through the production
`createSSETransformStreamWithLogger` wrapper before implementation.

## Behavior

Before: two Claude text deltas, `Hello ` and `world`, emitted `Hello world` to
an OpenAI client. When the final data line had no newline, the completion callback
saved only `Hello ` and estimated one output token. Terminated framing saved
`Hello world` and estimated two output tokens.

After: the live and EOF paths share Claude text accumulation in
[stream.js](../../../open-sse/utils/stream.js). A valid final Claude delta adds
its text and length once before translation. Both framings save `Hello world`
and estimate two output tokens. The EOF call is restricted to Claude upstream
format. The existing Responses terminal dispatch and provider-summary ingestion
remain in place.

Provider usage remains authoritative, including a usage receipt at EOF. Tests
assert saved prompt/output/total counts of `80/9/89` and `80/12/92`, without the
client context margin. No `usageTracking.js` change is needed. Native Responses
snapshot behavior is outside this change.

## Offline verification

[Regression tests](../../../tests/unit/issue-2701-claude-eof-snapshot.test.js)
use the real production transform wrapper and translator registry. Only request
log persistence is mocked. Before implementation, the initial corrected suite
had nine passes and five failures: bare-EOF snapshot, fallback count, UTF-8
snapshot and authoritative-usage snapshot cases. Literal wire text already
passed. After implementation and added terminal/receipt coverage, all 18 cases
pass. They cover blank-line, single-newline, bare and CRLF endings; one-byte
chunks; split UTF-8; actual versus fallback usage; partial invalid JSON; EOF
errors; one callback and one DONE; and a single provider-backed completion.
Text-only EOF and malformed/error EOF do not gain a successful finish.

Six related files passed together, 58 assertions total:

```sh
node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js \
  tests/unit/issue-2701-claude-eof-snapshot.test.js \
  tests/unit/issue-2699-response-eof-projection.test.js \
  tests/unit/stream-completion-usage.test.js \
  tests/unit/stream-completion-chunks.test.js \
  tests/unit/omni-early-stream-midstream-error-framing.test.js \
  tests/unit/omni-green-stream-tail-usage.test.js --maxWorkers=2
node node_modules/eslint/bin/eslint.js open-sse/utils/stream.js \
  tests/unit/issue-2701-claude-eof-snapshot.test.js
```

Scoped ESLint and `git diff --check` passed. Installs and probes used `env -i`
with explicit PATH, private HOME, DATA_DIR, TMPDIR, pnpm store and cache paths
under `/var/tmp/durindoor-2701.1z3pLe`, with a 300-second command ceiling.
The initial install attempt could not create pnpm's private install under
`/usr/local/bin`; setting PNPM_HOME to the disposable directory resolved it.
Private logs remain there. No provider calls, credentials, baseline additions,
GitHub writes or train edits were made. Cross-family review and the full train
gate remain separate and are not claimed by these focused checks.
