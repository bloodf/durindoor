# #2034 MiniMax video global-fetch transport replay

Scope: the staged, unregistered `native-minimax-video` module, plus a new test file and this report. Nothing is registered, activated or published by this change. It corrects the source-only audit, which had treated the module as safe because it never imports `proxyFetch.js`.

## Base

- Implementation base: integration commit `ff7058340a8e6a1d2912f678c93ceb86ecf0a0fa`.
- At that base the module tree is `ccd4ba61e73d46dcdda6bff0fe7dbb15a0b3dafc`, the same tree as frozen source `8f4fc37`. The frozen commit was used only as a reference. Its ancestry was not imported.
- `open-sse/utils/proxyFetch.js` was not changed (sha256 `f14e6ebc930caeb4bc07766ec9d1fbfaf65a70994f47d4486358c44ea5d70774`). The line numbers below are for the integrated file. The frozen file has the same code 27 lines earlier: `patchedFetch` at 1193, the install at 1206–1207 and the `noTransportReplay` read at 1026.

## Transport path (source)

- `http.js:79` `boundedFetch` calls the ambient `fetch(url, { ...init, signal })`. The module has no injectable transport.
- `open-sse/index.js:2` imports `./utils/proxyFetch.js` first, for its side effect. `proxyFetch.js:1233-1235` installs `globalThis.fetch = patchedFetch`. `patchedFetch` (`:1220`) removes `proxyOptions` from the init and calls `proxyAwareFetch(url, rest, proxyOptions)`. That function reads the top-level `noTransportReplay` at `:1053`.
- `job.js` passes `proxyOptions = resolveCredentialProxyOptions(credentials)` on all three steps: the billable `POST /v1/video_generation` submit, and the free GET status query and GET file lookup.
- Legacy (non-strict) proxy failure path: `:1200` rethrows only on abort. `:1202-1204` handles strict proxies through `strictProxyFailure`. Then `:1206` `if (noTransportReplay || nonReplayable) throw`. A JSON string body counts as replayable, so execution reaches `:1208` `return sendDirect()`.

## Finding (reproduced at runtime)

The proxy shim was loaded through its real import, and the test confirms `globalThis.fetch === patchedFetch` and that the patch marker is set. Only the physical `originalFetch` and the per-proxy dispatchers were mocked. In that setup, a submit the legacy proxy took and then lost was sent a second time over the direct leg: `submit:proxyA` followed by `submit:direct`. The errors tested were ECONNRESET, EPIPE, UND_ERR_SOCKET and UND_ERR_HEADERS_TIMEOUT. The direct resend was accepted, the job was polled, and the result came back as a plain success with usage. Because the resend happens inside `proxyAwareFetch`, the adapter could not attach `acceptedJob`.

A proxy ECONNREFUSED also fell through to a direct submit at base.

These cases did not replay even at base:

- The submit deadline and a caller abort while the submit was in flight. Both are caught by `rethrowTransportAbort`.
- A strict proxy failure.
- A 2xx answer whose body fails during the read.

## Change

`job.js`: the default submit init now sets `noTransportReplay: true`, with a comment. This is the only product change.

- Native fetch ignores the extra key. The patched global consumes it.
- Unchanged: the shared global fetch, proxy policy, import globals and registry; the status and file GETs, which keep their ordinary proxy-to-direct fallback because they are free reads; redirect refusal; host; selected key and proxy; body; deadlines; and accounting.
- With the flag set, a legacy proxy ECONNREFUSED on the submit now fails closed. It returns 502, carries no receipt, and is not sent directly. `provenUnsent` recognises the code that is passed through.

## Evidence

Private wrapper: `env -i`, private HOME, DATA_DIR, TMPDIR, XDG cache, pnpm store dir and Vite `cacheDir` under `/var/tmp`, a 300 s ceiling, and `--maxWorkers=2`. Dependencies were borrowed read-only through ignored symlinks from a worktree whose root and tests lockfiles are byte-identical to this one. Nothing was installed or repaired. Vitest ran two files: `tests/unit/minimax-video-global-fetch-replay-2034.test.js` (new, 18 tests) and `tests/unit/native-minimax-video.test.js` (protected, 83 tests, byte-identical, sha256 `ab91b37bc8f9a6e4c1d0f40dec9b0ccb0d8f310e18407a2e60a361eef731f65a`).

| Run | Result |
| --- | --- |
| Base (`job.js` reverted to HEAD) | 6 failed, 95 passed (101) |
| Current | 101 passed (101) |

The six base failures:

- Each of the four uncertain-failure codes recorded `submit:proxyA`, `submit:direct`.
- The legacy ECONNREFUSED case recorded a direct resend.
- In the A/B isolation case, A's submit was resent directly and completed.

The new tests also cover:

- A normal success through proxy A, and through the direct leg.
- The submit deadline.
- Caller abort before the send, with zero sends and no receipt, and during the send.
- A 2xx answer whose body is broken: one send, `acceptedJob` with state `accepted`.
- Strict ECONNRESET, which is uncertain, and strict ECONNREFUSED, which is proven unsent.
- Direct ENOTFOUND, which is proven unsent.
- Status query and file lookup lost on the proxy, then read again directly, with exactly one submit and no new submit receipt.
- A status query lost on both legs: one submit, then `acceptedJob` with state `accepted` and the job id.
- Concurrent A/B connections, each keeping its own Bearer key and its own proxy, with no direct leg.

Uncertain results return `acceptedJob` with `cost: null` and `costStatus: "unknown"`, and carry no `accounting` or `usageValue`.

Checks:

- `eslint` on the module directory and the new test: exit 0.
- `scripts/check-anti-slop.mjs`: OK, 0 diagnostics.
- Not run: the full suite, browser, e2e, Docker and live vendor tests.

## Limits

These results come from mocked transports only. They say nothing about MiniMax's real billing or how a live proxy behaves.

- A strict connection whose proxy cannot be resolved throws before any send, and the adapter reports that as an uncertain submit. This was not exercised and was not changed.
- Status and file GETs may still be read again directly after a legacy proxy loss. That is intentional, because they are free reads and can never resubmit the job.
- Registration, gate, review and PR are separate parent steps.
