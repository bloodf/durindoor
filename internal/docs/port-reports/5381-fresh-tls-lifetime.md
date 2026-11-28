# PR5381: fresh TLS transport lifetime only

Source: decolua/9router `open-sse/services/opencodeTlsClient.js` and its TLS-client tests.
Frozen compare: `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...ae46e3c2712bdf52efeef7cadc53fe388c487dd9`.
Packet: `/home/stormtrooper/Developer/github.com/bloodf/durindoor-auth/.orq/orders/frozen-auth-packet-20261128/packet.json`, PR5381.
Cached exact diff: same directory, `diffs/5381-ae46e3c2712bdf52efeef7cadc53fe388c487dd9.diff`.
Verified SHA256: `e0cc8ee2c6addb47fb6f35ca9501da4979ad0467bb8828767ce920f79093edaa`.
Refs #2034. Source-only packet qualification is not whole-PR parity proof.

Fresh mode defaults on; each request owns a distinct cookie-less wreq Transport.
`OPENCODE_TLS_FRESH=0` or `false` (read at module load) restores route pooling.
Only fresh requests set `Connection: close`; cipher bytes and impersonation policy stay unchanged.
Cleanup closes once on body EOF, cancellation, stream error, abort, fetch failure,
null body/status, or response construction failure. Late bodies after abort are cancelled.
Pooled reset retires entries and defers close until their active body consumers finish.
The optout pool remains one direct transport plus at most 16 selected proxy routes;
capacity returns null to the existing selected dispatcher, without evicting consumers.
CookieMode ephemeral, lazy optional import/native fallback, timeout 0 and caller signal remain.
Selected proxy requests execute inside their dispatcher, with no retry/direct-egress addition.
Environment proxy guards remain, including guards on a retained sender.
Executor, sessionManager and proxyFetch are unchanged; existing safety cases retained.

Validation: 34 passing tests, 0 failures/skips, two explicit files (31 client + 3 executor).
Client coverage includes fresh concurrency, buffered/stream EOF, cancel/error/abort,
abort before headers, already-aborted signals, failure/null/status cleanup, both optouts,
route separation, pool capacity/reset, dispatcher rejection and environment/native fallback.
Scoped ESLint: exit 0 for the two changed JavaScript files. `git diff --check`: exit 0.
Private run: `/tmp/durindoor-5381.itQ10P`; raw logs: `tests.log`, `lint.log`.
Exact commands, from checkout (each has its own 300-second ceiling):
```sh
RUN=/tmp/durindoor-5381.itQ10P
timeout 300 env -i PATH="$PATH" HOME="$RUN/home" DATA_DIR="$RUN/data" XDG_CACHE_HOME="$RUN/cache" TMPDIR="$RUN/tmp" node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js tests/unit/opencode-tls-client.test.js tests/unit/opencode-tls-executor.test.js --maxWorkers=2
timeout 300 env -i PATH="$PATH" HOME="$RUN/home" DATA_DIR="$RUN/data" XDG_CACHE_HOME="$RUN/cache" TMPDIR="$RUN/tmp" node node_modules/eslint/bin/eslint.js open-sse/services/opencodeTlsClient.js tests/unit/opencode-tls-client.test.js
```
Root, tests and CLI installed from their frozen lockfiles with scripts disabled;
final dependency graph uses the private run store. No ad-hoc dependencies.
Initial test attempt lacked local Vitest; installed the frozen graph and reran.
Initial root install used pnpm's configured shared store; reinstalled with explicit private store.
No full suite/browser/e2e/Docker/live account validation; no push or GitHub writes.
Session key semantics, executor/project headers and whole5381 parity remain UNRESOLVED
outside this unit. No upstream Session cookie sharing or impersonation changes were ported.
