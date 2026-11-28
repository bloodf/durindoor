# Veo AI Free cookie flow (#2034)

Status: **Offline acceptance evidence complete (mocked vendor network only); see the final section.** The earlier sections are kept as written for their own runs. This is an offline contract check, not evidence of live sign-in or provider acceptance. The checkout did not contain the test dependencies; no install or browser run was performed.

The real `open-sse/providers/registry/veoaifree-web.js` describes an optional session at `https://veoaifree.com`: exactly one `wordpress_logged_in_` name followed by 32 lowercase hexadecimal characters. It defines no fixed cookie, chunk family, optional cookie, or localStorage field. The provider remains usable anonymously. Existing `tests/unit/veoaifree-cookie-name-contract.test.js` checks the real descriptor, single-member selection, refusal of chunks, ambiguity, bad origin and expired cookies, and Cookie header, cURL and HAR parsing. Its extension tests check a bounded URL/store enumeration and selection; `tests/unit/veoaifree-existing-session-picker.test.js` checks eligible dashboard update selection. Generic handler tests use synthetic descriptors.

The new focused test connects those previously separate layers: an operator-authorized pairing supplies the real contract to extension capture; its synthetic browser cookie is submitted to the real import handler and encrypted SQLite repository; the retrieved account is passed to the same video adapter implementation registered for this provider, with only HTTP mocked. It also checks a replacement is bound to the chosen account, leaves a sibling account intact, rejects mismatched targets, origin and expiry, and does not expose the synthetic secret in responses or captured console logs. The adapter instance has its polling delay shortened; the test does not exercise gateway account or proxy selection. It does not prove a proxy path, live authentication, actual browser permission behavior, or a live generation. The owner requirement for a selected account/proxy through the active gateway therefore remains unproved.

The extension and parser tests cited above already cover the supported input forms; no localStorage or chunk success is claimed. The imported credential is supplied directly from the repository to the adapter in the new test, so the gateway's credential selection and dispatch remain a separate coverage gap. No upstream source was consulted and no upstream behavioral claim is made.

Intended focused evidence command, from the repository root after isolated dependencies are supplied:

```sh
cd tests && node node_modules/vitest/vitest.mjs run unit/cookie-flow-veoaifree-web-2034.test.js --maxWorkers=2
```

This command was **not run** here: `tests/node_modules/vitest/vitest.mjs` and root `node_modules/better-sqlite3` were absent. A clean isolated run is required before relying on these assertions. CodeGraph was unavailable (`CodeGraph 1.6.2 required`); bounded checkout searches were used instead. No product defect was established by an executed reproduction.


## Public-route follow-up

The original account above describes the initial test and its original execution state. A later offline run adds the shared isolated `cookiePublicFlow2034` fixture and calls the real `/api/v1/video/generations` POST handler. Cookie header, cURL and HAR inputs are parsed with the dashboard parser, submitted through real pairings and import, persisted in SQLite, and each dispatched pinned to its stored connection and strict proxy. Mocked vendor frames cover a completed submit/poll/result, a quota response after submit, and an aborted uncertain submission. The tests check the selected cookie and dispatcher, the accepted-job marker for errors after submission, and response/list redaction. The initial two cases remain unchanged. These are synthetic results, not live provider evidence.

This does **not** complete the acceptance requirement. Public-route safe-refusal fallback, malformed/HTML responses, body deadline, explicit foreign-owner refusal without writes, and comprehensive log redaction remain unproved. The original tests cover replacement, wrong origin and expired metadata at the real import handler but do not establish every requested no-write invariant. Existing adapter-only tests cover several failure classes but are not gateway proof. No product defect was established; no product repair is proposed on this evidence. The helper currently exposes only chat dispatch: the test imports the real video route directly, which works with the helper's DB and network interception. A useful shared-helper extension would expose a video dispatch method accepting model, body, connection id and abort signal; it is not required to access the handler and was not made in this unit. The registered adapter polls after 20 seconds, so the success case uses the real delay.

Commands used with `env -i`, explicit PATH/LANG/CI and private HOME, DATA_DIR, TMPDIR and cache under `/var/tmp/veo2034-run`, each wrapped in `timeout 300`:

```sh
node tests/node_modules/vitest/vitest.mjs run tests/unit/cookie-flow-veoaifree-web-2034.test.js tests/unit/native-veoaifree-web-video.test.js tests/unit/veoaifree-cookie-name-contract.test.js --config tests/vitest.config.js --maxWorkers=2
node tests/node_modules/vitest/vitest.mjs run tests/unit/cookie-flow-veoaifree-web-2034.test.js --config tests/vitest.config.js --maxWorkers=2
node node_modules/eslint/bin/eslint.js src
node scripts/build-anti-slop-plugin.mjs
node scripts/check-anti-slop.mjs
```

The three-file run passed 41 tests before the interrupted-submit assertion was added; the final focused run passed all 3 tests with that assertion. ESLint exited 0 with 348 warnings, and both anti-slop commands exited 0. The first focused run failed because the test used the wrong accepted-job header name; it passed after correcting the test to the actual `x-durindoor-accepted-job` header. Full CI was outside this unit's scope.

## Authenticated follow-up (still incomplete)

The public video requests now use a synthetic client key created by the real SQLite API-key repository with `requireApiKey` enabled. A scoped key cannot dispatch a different stored connection and an invalid key is refused before external network access. The rejection cases now compare the stored connection rows before and after mismatched update, wrong origin, and expired metadata. The public route additionally receives HTML, `0`, and error submit frames on independently stored accounts and strict proxies; the assertions require an error, the accepted-job marker, no credential in the response, and exactly one submit. A stalled submit response body exercises the real per-request deadline. All vendor frames are synthetic.

Acceptance remains **INCOMPLETE**: no public-route proof of safe-refusal account fallback, durable unknown-cost attribution, foreign pairing owner, comprehensive redaction, or every requested job ownership/poll boundary has been established. The sync Veo adapter's result polling is internal POST transport; the separate durable `/v1/videos` job API is guarded by its provider support. These cases do not establish a product defect or justify a repair without a bounded failing reproduction. The shared helper would need a public video dispatch method accepting the body, client key, connection ID and abort signal, plus a way to inspect persisted usage/job records; it was not edited. No live provider or browser behavior is claimed.

The final focused command is the three-file command above, with a fresh private `env -i` HOME, DATA_DIR, TMPDIR and cache, `PATH`, `LANG=C.UTF-8`, `CI=1`, and `timeout 300`. The final run passed 42 tests in three files, including the stalled body (56.28 seconds). The initial expanded run failed because the first malformed frame correctly marked the account unavailable; subsequent frames now use independently imported accounts and proxies. Direct ESLint passed with 348 warnings; `build-anti-slop-plugin.mjs` and `check-anti-slop.mjs` passed. Full CI was not run.

## Account fallback, accounting and boundary follow-up

All eight cases in `tests/unit/cookie-flow-veoaifree-web-2034.test.js` pass, including the four earlier cases unchanged. The four new cases use the shared `cookiePublicFlow2034` fixture without editing it. Each one imports two synthetic WordPress sessions through real pairing and import into private SQLite, orders A before B, binds each to its own strict proxy and creates a stored client key with the real repository. The case then calls the real `/api/v1/video/generations` and `/api/v1/videos/[[...path]]` handlers. Only the external network and the helper's operator check are replaced. Durable evidence comes from the real `usageHistory` table and the `mediaJobs` kv scope.

Acceptance, item by item (all synthetic, no live claim):

- **Safe refusal, A to B.** An unpinned request selects A. A's anonymous nonce GET returns 401 through A's proxy, with no Cookie and no submit. The response has no accepted-job marker, no usage row is written, and only A gains `modelLock_veo`. The route does not retry inside that request. The next unpinned request selects B, through B's proxy and with B's cookie. This route's fallback is per model and happens on later requests: the sync route makes one attempt per model.
- **Uncertain accepted work is never resubmitted.** In that B request, the submit is followed by an HTML frame. The result is 502 with `x-durindoor-accepted-job: 1`, exactly two vendor calls (GET nonce, one `full-video-generate` POST) and none after the response. When both accounts are cooling, a further unpinned request contacts neither. A pinned request to the cooling A does not fall through to B. With a default media route of `veo-free/veo` then `veo-free/seedance`, a `0` frame after A's submit stops the route: seedance is not tried and B is never contacted.
- **Exactly one unknown-cost event per accepted job.** Each accepted case writes one `usageHistory` row with status `accepted`, on the connection that took the job, the stored client key id and `/v1/video/generations`. Its meta has `costStatus: "unknown"` and `costSource: "accepted-job"`. For a failure after submit, `jobState` is `submit-unknown`; for a disconnect after the job was accepted, it is `accepted`. A routed row carries `comboName: "media-route:video"`. These rows record possible upstream work. They are not evidence of a charge.
- **Disconnect during polling.** A pinned request whose caller aborts after the submit is accepted, while the adapter waits to poll, returns 499 with the marker. No poll or second submit is sent, and the account is not cooled.
- **Billable submit vs safe requests.** The only billable call is the single `full-video-generate` POST, which carries the session cookie. The nonce page GET carries no cookie and comes before the submit. Result polling for this adapter is a form POST (`final-video-results`) sent only after acceptance; no test replays it. The durable `/v1/videos` job API is refused honestly for this sync provider: `POST /v1/videos/generations` returns 400. `GET /v1/videos/{id}` returns 401 without a key, 404 for an unowned job and at least 403 for a connection outside the key's scope. None of these contact the network or write a usage row or media job.
- **Operator and ownership boundaries.** A pairing request with a foreign or empty operator token is refused (401–403). An update pairing aimed at another provider's row gets 409. Neither writes. An update pairing replaces only its own row; replaying its token is refused and nothing is written. A missing client key is refused with 401, and a key scoped to A cannot pin B. Neither reaches the network.
- **Redaction.** The guard case sends an error frame that names the session cookie. It then checks every kept response body and header, the provider list, all console calls, `getUsageHistory` output and raw `usageHistory` rows. None of them contains the client key, either session value, the rotated or replayed value, or the foreign row's secret.
- **Input forms, origin, expiry and WordPress hash family.** These are unchanged and still covered by the earlier cases and by `veoaifree-cookie-name-contract.test.js`. Covered inputs are Cookie header, cURL and HAR through the real import, the dynamic `wordpress_logged_in_<32 hex>` contract, wrong origin and expired cookies without writes, and anonymous mode. No localStorage or chunk input is accepted or claimed.

Remaining uncertainty, stated plainly:

- **Keyless probe.** The default-route case runs the keyless availability probe. It is a GET to `https://veoaifree.com` with no proxy dispatcher and no cookie. Selected-account traffic goes through the strict proxy. That probe does not, so it can reveal the gateway's own address to the vendor when strict proxies are configured. This was observed, not judged to be a defect. The path is `src/sse/services/mediaRoutes.js` `listMediaRouteCandidates` → `src/sse/services/keylessAvailability.js` `isKeylessProviderWorking` (`guardedProbeFetch`). Whether strict proxies should cover provider probes is an owner decision.
- **Stalled body.** The stalled-body case ends at the adapter's own 30-second per-call deadline, not the helper's 100 ms body timeout.
- **Not established.** Nothing here shows live sign-in, real vendor acceptance or billing, or browser permission behaviour.
- **Product code.** No product defect was reproduced, and no product code was changed.

Commands, each run with `env -i PATH=/home/stormtrooper/.local/bin:/usr/bin:/bin LANG=C.UTF-8 CI=1`, private `HOME`, `DATA_DIR`, `TMPDIR` and `XDG_CACHE_HOME` under a fresh `/var/tmp/veo2034-a3.*` directory, and `timeout 300`. Dependencies came from `pnpm install --frozen-lockfile` in this checkout and in `tests/`, with a private store and cache.

```sh
node tests/node_modules/vitest/vitest.mjs run tests/unit/cookie-flow-veoaifree-web-2034.test.js tests/unit/native-veoaifree-web-video.test.js tests/unit/veoaifree-cookie-name-contract.test.js tests/unit/veoaifree-existing-session-picker.test.js tests/unit/veoaifree-web-session-capture.test.js --config tests/vitest.config.js --maxWorkers=2
node node_modules/eslint/bin/eslint.js src
node scripts/build-anti-slop-plugin.mjs
node scripts/check-anti-slop.mjs
```

Results:

- **Vitest:** 5 files and 58 tests passed in 67.3 s. The two slow earlier cases account for about 58 s, because of the adapter's real 20 s poll delay and 30 s request deadline.
- **ESLint:** exit 0, with 0 errors and 348 warnings.
- **Anti-slop:** both commands exited 0, and the generated bundle was unchanged.
- **Not run:** full CI, builds, browser and e2e were out of scope.

## Same-request pre-submit fallback repair

This section supersedes the "Safe refusal, A to B" bullet above. That bullet described the shipped behaviour: A's refusal was returned to the caller, and B was used only by the next request. The original case `falls back to the second account only after a pre-submit refusal` expects a move to B in the same request, and it failed on that code with `expected 401 to be 200`. That case and `attributes an interrupted submit once to the pinned account and refuses foreign operators` are restored verbatim from `c4c23d5462077ef03f1ed9d4aee229b34910dc01`.

Product change, limited to two files:

- `open-sse/services/providerParity/native-veoaifree-web-video/index.js`: a failure before the billable submit POST now returns `preSubmitFailure: true`. A caller abort (499) is never marked. Failures after the POST was attempted keep `acceptedJob` as before. The two flags never appear together. Input or session parse errors (400) return before any network call and are not marked.
- `src/sse/handlers/video.js`: for optional-session providers (`veoaifree-web` only), `handleSingleModelVideo` loops over stored rows. Each failed row joins a per-request exclusion set that is passed to the existing `getProviderCredentials` selector with `noAuthPath`. The selector applies the same API-key relation scope, model locks and per-row proxy as before, so every eligible row is tried at most once. The loop moves on only when `canTryNextVideoAccount` holds: the failure is `preSubmitFailure`, there is no `acceptedJob`, the status is account evidence (401/402/403/429/5xx), the caller is still connected, the request is unpinned and a stored row was used. If no other row is left, the last pre-submit failure is returned. The request never falls back to anonymous. The existing per-attempt health write still runs. Accepted or ambiguous work still returns at once with `x-durindoor-accepted-job: 1` and one unknown-cost row, so the default route never tries another model or account after it. Other providers keep one attempt. The generic retry budget, combo options and other adapters are unchanged.

Tests in `tests/unit/cookie-flow-veoaifree-web-2034.test.js` (10 cases: the 8 from `145b90a1743`, with no line removed, plus 2 restored) and the new `tests/unit/veo-video-safe-account-fallback-2034.test.js` (3 cases):

- **Restored fallback:** A's GET returns 401, then B's GET, POST and POST run, and the same unpinned request returns 200. It runs on B's proxy with B's cookie.
- **Restored interrupted receipt:** this case already passed before the repair. A pinned submit that the caller aborts returns 499, writes one accepted unknown-cost row on A and sends nothing to B. Foreign operators are refused without writes.
- **`moves to B only after A refuses…`:** no line is removed. Its first phase required A's 401 to reach the caller with B untouched, which with B eligible is the rejected next-request behaviour. Five added lines (three of them comments) hold B inactive for that phase only, then reactivate it. The phase now proves that when no other row can serve an unpinned request, A's pre-submit refusal is answered as-is, never by B and never anonymously. The later phases are unchanged. A stays cooling, so the next request selects B, takes one accepted job and is never resubmitted. When both rows are cooling nothing is contacted, and a request pinned to A never uses B. The same-request move to an eligible B is proven by the restored case and the new file.
- **New file, `retries a proven pre-submit refusal on B…`:** the request returns 200 with the video URL. A gets one cookie-less GET. The submit and the poll run once each, on B. Exactly one usage row exists, on B, and it is not `accepted`. No row names A. Only A is locked.
- **New file, `keeps pinned, key-scoped, aborted and exhausted requests…`:** a request pinned to A that is refused returns 401 with only A contacted. A key scoped to A that is refused returns 401 and B is never contacted. A caller abort during A's GET returns 499, with no fallback, no lock and no row. When both rows refuse before submit, each gets one GET, the last status (429) is returned, no row is written and no call is anonymous. The next request contacts nothing. Nothing observable leaks the key or either session.
- **New file, `never moves an unpinned request to B once A accepted…`:** A takes the submit and answers `0`. The result is 502 with the marker and exactly A's GET and one POST. B and its session are never contacted. One accepted unknown-cost row is written on A.
- On the pre-repair product code, the restored fallback case and the first two new-file cases fail with the old 401 status. The `moves to B…` case and the accepted-submit case are guards, and they pass on both versions.

Limits: all vendor frames are synthetic, and no live sign-in, vendor acceptance or billing is claimed. The success cases wait for the adapter's real 20-second poll interval, about 20 s each. The stalled-body case still ends at the adapter's 30-second per-call deadline. The helper's 100 ms body-timeout variables do not control that deadline. The keyless-probe question above is unchanged.

Commands, each run with `/usr/bin/env -i` and an explicit `PATH`, `LANG=C.UTF-8` and `CI=1`. `HOME`, `DATA_DIR`, `TMPDIR` and `XDG_CACHE_HOME` were private under a fresh `/var/tmp/veo2034-*` directory, with `timeout 300` and `--maxWorkers=2`. Both frozen installs used an explicit private `--store-dir` in that directory.

```sh
pnpm install --frozen-lockfile --store-dir <private store>            # root, then tests/
node_modules/.bin/vitest run unit/veo-video-safe-account-fallback-2034.test.js unit/cookie-flow-veoaifree-web-2034.test.js unit/native-veoaifree-web-video.test.js   # from tests/, 39 passed
node_modules/.bin/vitest run <16 Veo/video/no-auth selection suites>      # 247 tests passed
node_modules/.bin/vitest run <16 media/video/key-scope suites>            # 2538 tests passed
node node_modules/eslint/bin/eslint.js src                                # 0 errors, 348 warnings
node scripts/build-anti-slop-plugin.mjs && node scripts/check-anti-slop.mjs   # OK
```

Results: all 10 cookie-flow cases and all 3 new-file cases pass, and `native-veoaifree-web-video.test.js` passes 26 of 26 with the file unchanged. Full CI, builds, browser, e2e and Docker were not run.
