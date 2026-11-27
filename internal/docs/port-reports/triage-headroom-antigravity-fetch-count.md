# Headroom / Antigravity fetch-count triage

## Finding

The existing assertion counts all calls to `global.fetch`, rather than calls to
Headroom alone. An independent offline reproduction observes two distinct calls:
one compression request and one native token-count request. It does not show two
compression requests, a second inference dispatch, or signature-recovery replay.
No production code, test, mock, assertion, or failure baseline was changed.

This is source and mocked-request evidence. It is not live-provider validation,
a full CI receipt, or proof of the cause of the historical gate retry.

## Sources and historical evidence

The independently inspected and tested source is the unmodified git archive of
`e69356476969acd969e167979ca903c82e9bfdde` (this report's parent).
The source references below use line numbers at that commit.

Read the GapGPT report at commit
`5de42fe61238e1cebd1ca7dcb68ff8d1145c59f4`, path
`internal/docs/port-reports/9router-gapgpt-3350-request-usage.md`, especially
“Remaining baseline blocker”. It records expected one / observed two at
`tests/unit/headroom-chat-core.test.js:275`, including an isolated reproduction
and a comparison substituting four pre-GapGPT modules from
`6e02d700c456ed36513c334d0934a9d98b9470db`:
`open-sse/executors/index.js`, `open-sse/executors/codex.js`,
`open-sse/services/usage.js`, and `src/lib/providerProbe.js`.
Dispatch remained mocked. That comparison is the earlier worker's evidence;
this investigation did not repeat the substitution or treat it as a clean
whole-base checkout.

Read receipt
`/home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/units/9router-gapgpt-staged-continuation/gate-2.json`.
It names the same GapGPT head and records setup exit 0, evidence exit 0,
first checks exit 1 (333431 ms), retry exit 0 (315721 ms), verdict `pass`,
and flag `{kind: "flaky", detail: "checks passed on retry"}`.
The receipt tail alone does not identify the first failing assertion.
The worker report supplies that identification. Neither establishes flake cause.

Earlier private logs and commands are under `/var/tmp/gapgpt-3350-run/`:
`headroom-isolated.{command,log,exit}` and
`headroom-baseline.{command,log,exit}`. Both exit files contain 1.
The isolated command ran `unit/headroom-chat-core.test.js --maxWorkers=2`;
the baseline command additionally selected `baseline.config.mjs`.
The isolated log records 9 passed / 1 failed, expected one / observed two.
The baseline config loads exact git blobs, rather than changing the checkout.
These local files are supporting evidence, not portable CI receipts.

## Fetch and mock lifetime trace

- `tests/unit/headroom-chat-core.test.js:5-14` mocks executor-index dispatch
  with `executeMock`. Lines 41-64 reset the Headroom circuit, clear mock call
  history, replace `global.fetch` with a fresh mock before every case, and
  configure one successful mocked executor response. This excludes stale calls
  from earlier cases as the explanation for the captured two calls.
- Lines 246-273 replace fetch again for the Antigravity case. That mock ignores
  URL, parses `init.body`, and calls `payload.messages.map(...)` for every URL.
  The case sends Responses `function_call` / `function_call_output` plus a user
  turn, `gemini-2.5-flash`, fake `test-token` / `test-project`, and explicitly
  enables Headroom while disabling RTK, Caveman, and Ponytail. Compression-stack
  options are absent. No remote image is present.
- `open-sse/handlers/chatCore.js:770-793` compresses the source body before
  translation. RTK requires its toggle or an explicitly enabled stack entry;
  neither applies here. This is not double RTK compression.
- `open-sse/rtk/headroom.js:542-559` posts once to `/v1/compress`.
  `chatCore.js:845-858` then translates to the Antigravity envelope.
- `chatCore.js:1297-1312` runs context preflight for known context/input limits.
  `open-sse/handlers/countTokensCore.js:156-171` selects native Antigravity
  counting and falls back to estimation on failure.
- `open-sse/executors/antigravity-count-tokens.js:1-10` imports the real
  `AntigravityExecutor` directly and constructs it outside executor-index
  dispatch. Lines 12-36 transform the envelope and post to
  `${executor.getBaseUrls()[0]}/v1internal:countTokens` using `proxyAwareFetch`.
  The test's executor-index mock does not intercept this call.
- `open-sse/utils/proxyFetch.js:203-209,1105-1147` includes the selected Cloud
  Code host in MITM bypass routing. A successful real-IP branch uses
  `createBypassRequest`, outside the current global-fetch mock. DNS/transport
  failure can fall through to `directFetch` (lines 837-863), which selects an
  ordinary replacement `globalThis.fetch`. Thus a global mock count does not
  consistently measure all native counting attempts across transport outcomes.

The global-count assertion is unsuitable as proof of “one Headroom call”.
There is also a real second request construction in production preflight, with a
different purpose and endpoint. In the offline reproduction, both calls end at
the same test mock; no provider response is obtained. The mock handles compression
but cannot handle the count envelope. Its `messages.map` throws, and counting
falls back to estimation. The first failing assertion prevents the following
executor-count assertion from running in the failing case. Passing runs do reach
that assertion; they also log an unrelated missing `finishActiveSession` mock
export later in response handling. Passing assertions do not prove successful
end-to-end application behavior.

## Independent commands and results

All test sources came from the unchanged archive. Read-only dependency targets
were borrowed from
`/home/cortexos/Developer/github.com/bloodf/durindoor-sync/{node_modules,tests/node_modules,cli/node_modules}`.
No installation ran. The initial root `playwright` link pointed into a removed
worktree; its existing `.pnpm/playwright@1.63.0` package was present. Private
package links were then constructed to existing targets; no borrowed link or
package was changed and no filename shim was created.

Private evidence root: `/var/tmp/headroom-fetch-triage-1826339`.
Each run has `command.json` (exact argv, cwd and environment), `output.log`,
and `exit`. `run.py` creates unique private HOME, DATA_DIR, TMPDIR, XDG cache,
config/state, npm cache and PNPM_HOME. It builds the child environment from an
allowlist, and the launcher itself uses `env -i`. No provider or publisher
credentials are inherited. Node is v24.22.2; Vitest is v4.1.12. Each Vitest
command has `timeout --kill-after=5 295`, an outer 300-second process limit,
explicit fork workers, per-file isolation, and a private Vite cache. Runs were
sequential; at most two test workers ran at once.

Commands were launched as:

```sh
env -i PATH=/opt/nodejs/node-v24.22.2-linux-x64/bin:/usr/local/bin:/usr/bin:/bin \
  python3 /var/tmp/headroom-fetch-triage-1826339/run.py LABEL FILES...
```

From the private archived `source/tests`, the recorded child command is:

```sh
timeout --kill-after=5 295 node node_modules/vitest/vitest.mjs run FILES... \
  --config /var/tmp/headroom-fetch-triage-1826339/LABEL/config.mjs --maxWorkers=N
```

“Alone” selects `unit/headroom-chat-core.test.js`.
“Related” selects that file plus `unit/headroom-tool-outputs.test.js`,
`unit/antigravity-count-tokens.test.js`, and `unit/count-input-tokens.test.js`.
The latter existing suites exercise compression shapes and native-count behavior.

| Label | Selection | Worker cap | Exit | Literal result |
| --- | --- | --- | --- | --- |
| startup-failure | alone | 1 | 1 | No collection; `Cannot find module 'playwright/package.json'` |
| alone | alone | 1 | 0 | 10 passed; one-fetch assertion passed |
| related | related | 2 | 0 | 40 passed; one-fetch assertion passed |
| diagnostic | alone | 1 | 1 | 9 passed / 1 failed; expected 1, observed 2 |
| offline-related | related | 2 | 1 | 39 passed / 1 failed; expected 1, observed 2 |
| offline-alone | alone | 2 | 1 | 9 passed / 1 failed; expected 1, observed 2 |

Important execution limitation: `alone` and `related` lacked an outbound socket
guard. Their native-count routing could escape the global fetch mock, so they
are not valid offline proof. They used fake test credentials; their successful
test results are not live-provider validation. Adding a guard corrected that
execution mistake. `diagnostic` blocked TCP but not DNS. Only the final
`offline-*` runs combined TCP and DNS denial. No browser, server, network
listener, install, host-setting change, full gate, push, merge, or watch ran.

`observe.cjs` uses an in-process Node inspector Session (no listener) and
conditional logpoints to observe existing fetch arguments and the native-count
catch. It does not rewrite source or mocks. `offline-observe.cjs` adds denial of
DNS Resolver calls to the TCP connection denial. `offline-*` runs set
`NODE_OPTIONS=--require=/var/tmp/headroom-fetch-triage-1826339/offline-observe.cjs`.
Their private config imports the repository config and changes only cache
location, fork pool, and isolation. Instrumentation and denied DNS/transport are
part of these reproduction conditions, not evidence of identical live behavior.

Both final offline runs captured:

```text
TRIAGE_FETCH http://localhost:8787/v1/compress [ 'messages', 'model' ]
TRIAGE_FETCH https://daily-cloudcode-pa.googleapis.com/v1internal:countTokens [ 'project', 'userAgent', 'requestId', 'request' ]
TRIAGE_COUNT_ERROR Cannot read properties of undefined (reading 'map')
AssertionError: expected "vi.fn()" to be called once, but got 2 times
unit/headroom-chat-core.test.js:275:26
```

The failure repeats alone and alongside the related suites under explicit
offline conditions. The earlier passing runs and bypass source establish an
environment-sensitive counting boundary; they do not establish which transport
outcome caused the gate's historical retry to pass.

## Ownership and disposition

Auth owns Antigravity signature/replay behavior. Native counting imports its real
executor and calls `transformRequest`, which also handles replayed function-call
signatures (`open-sse/executors/antigravity.js:483-487`). That is the ownership
overlap. The observed extra call is preflight countTokens, before mocked inference
dispatch, rather than evidence of signature recovery retrying inference.

Owner follow-up can assess native-count isolation and endpoint-specific test
expectations together. This report does not authorize or implement either fix,
weaken any assertion, blame GapGPT, or declare full CI green. Only this report is
committed.

## Report validation

The required report-only gate exited 0 with
`Documentation integrity checks passed.`:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'test -s internal/docs/port-reports/triage-headroom-antigravity-fetch-count.md && node scripts/check-docs.mjs && git diff --check'
```

No full CI claim follows from this documentation gate.
