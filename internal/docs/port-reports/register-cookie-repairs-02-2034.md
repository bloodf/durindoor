# Register cookie repairs 02: Z.ai Web and MaxAI session activation (#2034)

Base: `e4ea51c96470895d8dce5e112f7d964819b09ca2`. Source freeze: 2026-11-27T23:49:25.752045Z. No later source pin was read.

This unit activates the two staged source helpers that the first cookie batch left private:

- [fix-zai-source-token-proof-2034](fix-zai-source-token-proof-2034.md) and its [handoff](fix-zai-source-token-proof-2034-handoff.json): the Z.ai Local Storage token and the CAPTCHA proof contract.
- [stage-maxai-session-refresh-2034](stage-maxai-session-refresh-2034.md) and `open-sse/services/providerParity/native-maxai-session/handoff.json`: the MaxAI session normalizer and renewal helper.

It also uses the proof secret boundary from `b3beedef345` (fix-zai-proof-metadata-secret-boundary). The three proof aliases are encrypted on new writes, hidden from provider responses and kept when a masked value is sent.

All results come from mocks and synthetic values. Nothing here shows that chat.z.ai or MaxAI accepts a request, that the live Local Storage item holds this token shape, that any CAPTCHA proof is valid, or that the MaxAI renewal endpoint answers as the source describes.

## Verdict

| Provider | Result |
| --- | --- |
| Z.ai Web | Capture, import, storage and dispatch use the source-backed Local Storage `token`. The CAPTCHA proof is still required on every text request. Without one, the request is refused locally with 400 `zai_proof_required` before any POST. **Not full parity**: the source's no-proof browser branch has no equivalent here (reason below). |
| MaxAI | A pasted source session object is created or replaced through the dashboard routes. The access token is renewed before dispatch with a compare-and-swap. Extension capture is removed, because no source names MaxAI's site cookies. The legacy Cookie header path is kept. **Not full parity**: no renewal after an explicit chat 401/418, no automatic capture, and live acceptance is unverified. |

## Source evidence

Read-only Git objects from the existing scratch caches `/tmp/omni-2034` (`4265bb2ad5477450a07d3a43ea33a62c6c874878`) and `/tmp/omniroute-2034-d3f06` (`b15b2ee6ac0f57af254be4a3cc60ba8a6cc9a523`), as recorded by the two staging reports. This unit fetched nothing and made no new source claim. Every claim below cites a blob that those reports list.

| Claim | Source (OmniRoute, MIT, Copyright (c) 2026 Cheaper Inference) |
| --- | --- |
| Z.ai session location is Local Storage `token` on `https://chat.z.ai`, with no cookie | `open-sse/services/tokenExtractionConfig.ts`, blob `d91c9cdb413b8fbc16c06d5bf506173c303235e7` |
| Z.ai proof aliases, precedence and payload field | `open-sse/executors/zai-web/protocol.ts`, blob `511e5d3aa9937ef537712b8163ad6b997878a9f7` (already ported) |
| Z.ai no-proof branch is a headed browser with a token-keyed pool and no proxy option | `open-sse/executors/zai-web.ts`, blob `236943166d94eb43c6e14c863272659ccc4d69a6` |
| MaxAI session is token, device ID and user ID, with an optional refresh token | `open-sse/executors/maxai/credentials.ts`, blob `3f12d55999a98d291cd975010135da75271d09b0` |
| MaxAI renewal request and its 3600-second proactive margin | `open-sse/executors/maxai/refresh.ts`, blob `a9c3d922cc64264dea63046cf63135ddb71bd2d7` (helper already staged) |
| MaxAI login keeps the access token as the connection credential | `src/app/api/providers/[id]/login/route.ts`, blob `783aea4a0c9fc8a13e8a7bdb5f393dd56563f2e8` |
| No MaxAI capture entry, so no site cookie or storage key is named | `open-sse/services/tokenExtractionConfig.ts`, blob `d91c9cdb…` |

No code was copied in this unit. The new server module `src/lib/providers/maxaiSessionCredential.js` carries the MIT attribution for the storage mapping it follows.

## Z.ai Web

### What changed

- `open-sse/providers/registry/zai-web.js`: new `cookieImport` profile `{ origin: "https://chat.z.ai", cookieNames: [], localStorageKeys: ["token"], extensionCapture: true }`, the handoff's proposed profile, plus `apiKeyOptionalWith: "token"`, so a create with no `apiKey` passes the shared validation. `webLogin` was removed: in-page sign-in can only capture cookies, and no source names a chat.z.ai session cookie. The unused cookie constant was removed, and the auth hint now names the Local Storage item and the proof.
- `extensions/provider-cookie-capture/providers.js`: `zai-web` reads `localStorageKeys: ["token"]` and no cookie. The existing `chat.z.ai` optional host permission is reused, so no new permission was added.
- `src/lib/providers/cookieImport/handlers.js`: the existing named-item rule stores the value in `providerSpecificData.token` and clears `apiKey`. That is the field `resolveZaiWebSession` reads. New: an update with a **different** token sets the three stored proof aliases to null (`src/lib/providers/zaiWebCredential.js`). An update with the same token keeps them. The proof is opaque and the source binds it to no account. A proof is never carried over to another token, so the new token needs a fresh proof.
- `src/app/api/providers/[id]/route.js`: an Edit that pastes a new value keeps `apiKey` and a stored `providerSpecificData.token` on the same token. The executor refuses two copies that differ. A paste with no usable token is a 400 and writes nothing. A changed token nulls the stored proof here too.
- `open-sse/executors/zai-web.js`: only the 401 text changed, from "token cookie" to "Re-import the chat.z.ai Local Storage token".

The registry index was checked with `gen-registry-index.mjs --check` and is up to date. No registry file was added, so nothing was regenerated.

### Manual cookie mode

The import contract cannot accept a cookie and a Local Storage item side by side without ambiguity. The shared rule requires every named item, and the handoff forbids treating one as a fallback for the other. So cookie import (Cookie header, cURL, HAR) is refused with the parser's fixed reason. A value pasted in **Add Connection** (`token=<value>`, Bearer or bare) is still consumed through the executor's legacy `apiKey` path, unchanged.

### Precise limitation

Without a proof, or with image input, the request is still refused with HTTP 400 `zai_proof_required` and `claudeRequestScoped: false`, before either POST. The source's no-proof branch drives a headed browser (`browserBackedChat`, a token-keyed pool, `reuseContext: true`). Its options carry no proxy binding. DurinDoor has no browser-backed chat that keeps both the selected account session and the selected proxy, and porting only the DOM automation would not provide that. No browser, solver or paid service was added. A stored proof has no local TTL or verifier; a stale proof fails only when Z.ai rejects it, and that failure is final for the request.

## MaxAI

### Capture

No inspected source names MaxAI site cookies or Local Storage keys. A normal MV3 extension also cannot read another extension's private storage. So:

- `maxai` is removed from the extension table, and its optional host permission `https://www.maxai.co/*` is removed from the manifest. The permission set is narrower, not wider.
- The registry profile keeps the legacy dashboard import with `extensionCapture: false`: a Cookie header, cURL or HAR with `access_token`, `device_id` and `user_id` from `www.maxai.co`. Existing accounts keep working this way. The notice and auth hint say that the extension cannot capture MaxAI and that the cookie names are not source-backed.

### Session paste through the connection model

`src/lib/providers/maxaiSessionCredential.js` is called from the shared create handler (`POST /api/providers`) and from Edit (`PUT /api/providers/[id]`). It runs only when the pasted credential is a JSON object. Parsing uses the staged `normalizeMaxaiSession` unchanged. That function accepts the complete credential object, its source aliases, a JWT-subject user ID and agreeing duplicates, and refuses a `cookie` field, a mixed account or a refresh-token subject from another user. The result is stored without new columns:

| Field | Stored as |
| --- | --- |
| access token | `apiKey` and `accessToken`, both encrypted (the login route's credential, plus the plain-family tuple member) |
| refresh token | the existing encrypted top-level `refreshToken`, only if supplied |
| expiry | `expiresAt` from the access JWT's own `exp`, or null. No lifetime is invented. |
| device and user IDs | `providerSpecificData.deviceId` / `userId`, non-secret identifiers that the signature binds |

Unknown fields in the pasted object are not stored. Any tuple member supplied next to the object in `providerSpecificData` is refused, which prevents smuggling a second copy of a secret. On Edit, an identifier echoed back with its stored value is allowed. Edit sets every legacy `maxai*` and plain-family token member that the row holds to null in the same write. The repository cannot clear `refreshToken` with a patch, so a session without a refresh token cannot replace one that has it. That case is a 400. The alternative would have left an older account's refresh token next to the new access token.

The connection probe (`validateMaxaiSession`) now also reads a bare `apiKey` as the plain-family access token, so **Test Connection** works for a session row. A Cookie header still resolves from the header alone.

### Renewal before dispatch

In `open-sse/executors/maxai.js`, `renewBeforeDispatch` runs before the chat send and before any billable dispatch:

1. It runs only for a session-imported row: a plain-family tuple whose top-level `accessToken` is the selected token, with a top-level `refreshToken`. A Cookie header row or a `maxai*` family row never renews.
2. It renews only when the access JWT's `exp` is within the source margin of 3600 seconds. An unknown expiry never renews.
3. The route must be reproducible exactly: the connection proxy URL, or direct with no environment proxy that the chat send could use instead. A relay, a no-proxy list, a failed strict pool, or a direct route with an environment proxy set renews nothing. There is no direct fallback.
4. The signing constants come from the executor's existing loader through the selected proxy. The staged `renewMaxaiSession` then sends one signed POST with the refresh token on that route (strict, no environment proxy, no transport replay, manual redirects, 64 KiB and 10 s bounds).
5. The renewed tuple goes to `onCredentialsRefreshed`. For MaxAI, `src/sse/handlers/chat/singleModel/dispatch.js` calls `persistRenewedMaxaiSession`, which writes `accessToken`, `apiKey` and the actual expiry (or null) under the repository write lock with `shouldCommitConnection`. The write applies only if the stored row still matches the selected row: same id, provider, enabled state, access and refresh token, pasted credential, device and user ID, no `maxai*` members, and the same proxy keys (`proxyPoolId`, `connectionProxy*`, `oauthProxy`, relay, strict and environment flags). A reconnect, disable or proxy change fails the compare. A deleted row has nothing to write.
6. Chat is sent with the renewed token only after a confirmed write. A lost compare returns 409 and sends nothing with either token. If renewal fails, an expired token returns 401 before any send, and a still-valid token is sent unchanged.

A chat request is never repeated. Renewal comes before the chat send, `MaxaiExecutor.refreshCredentials` stays the base `null`, so chatCore's auth-failure path cannot replay, and the existing unknown-outcome handling is unchanged. Usage and image signing are untouched; the image path (`native-maxai-image`) is not modified.

### Precise limitations

- No renewal after an explicit chat 401/418. The handoff allows at most one renewal for the selected snapshot there, but it requires proof that the dispatch was rejected before any retry. This unit adds no retry, so the request fails as before, and the next request renews only if the JWT expiry is within the margin.
- No secret export endpoint. `exportMaxaiSession` stays private, because returning a plaintext session from a route would contradict the response and export boundary. The user brings the object from an authorized existing export.
- Concurrent renewals for one connection are ordered by the helper's existing `serializeRefresh("maxai")` group and the compare-and-swap. There is no per-connection singleflight, so two requests can both renew and the second write is refused (409).
- Live acceptance of the renewal request, the signature, the token lifetimes and the response shape is unverified.

## Tests

### New: `tests/unit/register-cookie-repairs-02-2034.test.js` (44 tests)

Real SQLite with encryption, the real pairing, import, create, Edit and test routes, the extension core, API-key admission, and the public `/v1/chat/completions` and `/v1/messages` routes. Only the transport, management authority, `chrome` and the proxy reachability check are mocked.

- Z.ai: extension capture of the item only (no cookie read). Buffered and streamed OpenAI dispatch on the account's strict pool, with the proof in the completion body only. Anthropic Messages from a stored proof that responses hide, the database encrypts and a masked edit keeps. Two accounts on their own token, proxy and proof in either order. A re-import with another token keeps the id and pool and drops the proof, while the same token keeps it. An Edit paste syncs both copies and drops the proof, and an unusable paste writes nothing. No proof on both routes and both modes gives a local 400 with no request. A cookie, an unknown storage key or a renamed key is refused. Extra body fields cannot add metadata or a second credential. HTML, malformed SSE, redirect and denial after the completion are terminal, with one completion and no secret.
- MaxAI: session create with encrypted columns, identifiers only in metadata and nothing secret echoed. Eight refusals (partial, mixed user, conflicting aliases, foreign refresh subject, `cookie` field, smuggled refresh token or device ID, malformed JSON) store nothing. Buffered and streamed OpenAI and Anthropic dispatch as the selected account on its proxy, checked with `openssl` on `X-Authorization`. Near-expiry renewal: one refresh on the selected proxy, compare-and-swap, chat with the new token, the other account byte-identical, no second renewal. No renewal for an unknown expiry or a legacy Cookie header. Seven renewal failures (401, HTML, malformed, redirect, conflicting aliases, another user, transport throw) stop an expired session before chat with the row unchanged. A still-valid session is sent on renewal failure. Reconnect, proxy change, disable and delete during renewal win, and no chat is sent. A no-proxy list and an environment proxy renew nothing. Caller cancellation during renewal sends no chat and saves nothing. With no persistence hook an expired session is refused. An Edit replaces the whole tuple and nulls legacy members; a weaker or smuggled paste is refused and an echoed identifier is accepted. Test Connection uses the stored tuple and never renews.

Fault injection, each change reverted after its run:

| Removed | Failing new tests |
| --- | --- |
| compare-and-swap predicate (always commit) | 3 (the delete race is already a no-op in the repository) |
| proactive renewal | 17 |
| Z.ai proof reset on import update | 1 |
| tuple smuggling check | 3 |
| no-proxy route refusal | 1 |
| environment-proxy route refusal | 1 |
| weaker-session refusal | 1 |
| Z.ai Edit token sync | 1 |

### Migrated existing assertions

Only assertions that pinned the replaced contract were changed. Every scenario is kept, and no case was skipped or removed. `tests/__baseline__/` is untouched.

- `cookie-flow-zai-web-2034.test.js` (31 tests): the import helper now sends the Local Storage item. Cookie capture became capture of the item, with the same single POST, permission grant/remove and proxy/redirect/Bearer/proof checks. The refusal loop now covers an empty, spaced or renamed item. The expired-cookie server refusal became a server refusal of an item with `;`. The former NOT PARITY Local Storage case is now a positive capture that narrows a widened pairing. The four cookie-paste cases assert the parser refusal, then import the same value as the item, with the same 200 and the same two requests. The HAR case and the route-refusal table moved to item-shaped inputs. Stored-row assertions read `providerSpecificData.token`, and the 401 text check uses the new wording.
- `cookie-flow-maxai-2034.test.js` (unchanged count): the 12 extension-capture cases now assert `unsupported_provider` before any read, grant or POST. The first case still checks the encrypted, redacted row through a dashboard import of the same cookies. The two update captures go through the dashboard import update. All request and signature assertions are unchanged.
- `provider-cookie-import-contracts.test.js`: MaxAI's row expects `extensionCapture: false`. Z.ai moved to a new web-cookie Local Storage table with a positive case (descriptor, extension entry, cookie refusal, item validation).
- `provider-registration-web-batch-a.test.js`: Z.ai's row names the item. The cookie cases filter to rows with cookie names, and a new case covers the item contract.
- `provider-registration-apikey-batch-b.test.js`: MaxAI's row carries `extensionCapture: false`. The table cases expect no extension entry and no host permission for it.
- `review-x-provider-secrets.test.js`: `accessToken` appended to the credential-read inventory (see Commands).

The first cookie batch's guarantees are kept: Grok/Claude optional cookies, organization and browser-state invalidation, the guarded-probe refusal, and the shared chunk/HAR expiry fix (no change to `capture.js`, `cookieImportParser.js` or `cookieImportContract.js`).

## Commands

Node v24.22.3. Every command ran under `env -i` with an explicit `PATH`, `LANG=C.UTF-8` and `CI=1`, private `HOME`, `DATA_DIR`, `TMPDIR` and `XDG_CACHE_HOME` under `/var/tmp/rcr02-2034-0dYYH2`, no credentials, and `timeout 295`. Dependencies were borrowed read-only: this worktree's ignored `node_modules` and `tests/node_modules` are real directories of symlinks to the entries of a checkout with identical lockfiles (root `44fd569e9f`, tests `5f5efe39f8`). Vitest caches therefore stay in this worktree. Nothing was installed, and no package-manager command ran.

- From `tests/`, `node node_modules/vitest/vitest.mjs run --maxWorkers=2 unit/register-cookie-repairs-02-2034.test.js`: 44 of 44.
- The same runner over the 15 Z.ai/MaxAI/registration suites (`cookie-flow-zai-web`, `zai-web-provider`, `fix-zai-source-token-proof`, `zai-web-proof-combo-fallback`, `zai-proof-metadata-secret-boundary`, `fleet-provider-zai-web-acceptance`, `provider-cookie-capture-extension`, `maxai-provider`, `stage-maxai-session-refresh`, `fix-maxai-credential-tuple`, `native-maxai-image`, `complete-maxai-image-credential-tuple`, `web-session-redirects`, both `provider-registration-*-routes`): 476 of 476. With `cookie-flow-maxai`, `provider-cookie-import-contracts` and the two registration tables: all pass.
- Every suite under `tests/unit` and `tests/api` that imports a changed route or handler or names `zai-web` or `maxai`, plus the cookie import, lifecycle, capture, web-login, review-x send/SSE/secrets suites and the first cookie batch: 147 files in six batches of at most 25, 3616 passing after the fix below, 8 skipped (the existing live-only `db/postgres-live-delete` suite). The first run failed one assertion in `review-x-provider-secrets.test.js`: its inventory of credential-shaped `providerSpecificData` reads found the probe's new legacy `accessToken` read. That key is secret-shaped, so responses already hide it. It was appended to the inventory list with a comment (the same migration `b3beedef345` made for `token`). The rerun passes.
- `node scripts/check-docs.mjs`: exits 1 only on a missing anchor in `deepseek-web-source-parity-2034.md`, which this unit does not touch. No diagnostic names a changed page.
- Root lint through its components: `node node_modules/eslint/bin/eslint.js src` (0 errors, 348 existing warnings, none in changed files), `node scripts/build-anti-slop-plugin.mjs`, `node scripts/check-anti-slop.mjs` (0 diagnostics across 3716 files). The regenerated bundle was restored to its tracked bytes. ESLint on the changed `open-sse`, extension and test files: 0 errors; the two warnings are the existing registry default-export convention.
- `node scripts/gen-registry-index.mjs --check`: up to date. `git diff --check`: clean.
- Not run: `test:ci`, the full inventory, `scripts/checks.sh final`, build, any browser, Docker, live provider or `~/.9router`.
