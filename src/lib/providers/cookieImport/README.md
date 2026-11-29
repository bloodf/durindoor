# Provider cookie import

Lets a browser extension hand a signed-in provider session to DurinDoor without the operator copying cookies by hand, and lets the dashboard import the same session from a pasted Cookie header, a pasted cURL command or a local HAR file. It reuses the dashboard's operator authorization, the web-login cookie rules (`src/lib/webLoginSession.js`) and the connection create path (`createProvider` in `src/lib/providerRouteHandlers.js`), so credentials are stored in the same encrypted `providerConnections` row as any other cookie connection.

No code is ported from another project; the design extends DurinDoor's own web-login capture.

## Files

| File | Owns |
| --- | --- |
| `contract.js` | The shared provider metadata (`getCookieImportContract`) and cookie validation (`buildImportedCookieHeader`). |
| `pairing.js` | One-use, short-lived pairing store. |
| `handlers.js` | The two route handlers. |
| `src/shared/utils/cookieImportContract.js` | The client-safe rules both sides read: which origin and cookie names a provider approves. |
| `src/shared/utils/cookieImportParser.js` | The browser-side parsers for a Cookie header, a cURL command and a HAR file. |
| `src/app/(dashboard)/dashboard/providers/[id]/CookieImportModal.js` | The dashboard import dialog. |
| `src/app/api/providers/cookie-import/pairing/route.js` | `POST` mint a pairing (operator). |
| `src/app/api/providers/cookie-import/route.js` | `POST` import (pairing secret only). |

## Dashboard import

The provider page of an importable provider has an **Import cookies** button next to **Add Connection**. The manual paste in the add dialog is unchanged.

The dialog reads its input as data in the browser and never acts on it:

- A pasted `Cookie` header is split into name/value pairs. Values keep every `=` they carry, so a padded token is not truncated. Parts that are not `name=value` pairs are dropped and counted.
- A pasted cURL command is tokenized and read: the URL and the `Cookie` header (or the `-b` value) are taken from the text. The command is never run and the URL it names is never requested.
- A local HAR file is parsed from `request.url`, `request.headers` and `request.cookies`. The file stays in the browser and is never uploaded.

The rules that decide what may be imported live in `src/shared/utils/cookieImportContract.js`, which the server contract also reads, so the client and the server cannot drift:

- Only the provider origin is imported. A cURL command for another origin is refused; a HAR request for another origin is ignored.
- Only the provider's approved cookie names are kept. The others are dropped and their names are listed for the operator.
- A chunked session cookie keeps every chunk. The stale unchunked copy is dropped, and a gap in the chunk sequence is refused before the import.
- At most 16 cookies and 8192 characters per value, the same caps the server enforces.

When a HAR file holds several requests to the provider origin with different credentials, the operator has to pick one; requests that carry the same credentials are not ambiguous. The dialog shows cookie **names** only. A pasted text, the parsed cookies and the pairing secret are dropped from the page as soon as the operator submits or dismisses the dialog.

The dialog imports through the same two routes as the extension: it mints a pairing with `POST /api/providers/cookie-import/pairing` and posts the parsed cookies to `POST /api/providers/cookie-import` with the pairing secret. The server therefore applies the origin, cookie-name, chunk and size rules again before it stores anything.

## Supported providers

The dashboard and pairing API resolve the same registry metadata. A narrow
`cookieImport` profile takes precedence over `webLogin` and does not activate
in-page sign-in. The extension uses only its compiled capture allowlist.
`extensionCapture: false` in a pairing indicates that the dashboard can import
the credential from local input. Imports store the existing Cookie header
through the normal connection path.

| Provider | Import decision | Credential evidence |
| --- | --- | --- |
| ChatGPT Web | Extension and dashboard | Existing `chatgpt.com` profile. NextAuth session cookie or contiguous numbered chunks. |
| Perplexity Web | Extension and dashboard | Existing `www.perplexity.ai` profile. NextAuth session cookie or contiguous numbered chunks. Current `__Secure-pplx.session.<UUID>` and `pplx.session-id` cookies can be pasted as a Cookie header. |
| Grok Web | Extension and dashboard | `grok.com` profile requires `sso`; the optional `sso-rw` is kept when present (OmniRoute `b15b2ee6` names the credential `sso + sso-rw`). Cloudflare cookies are refused. |
| Muse Spark Web | Extension and dashboard, guarded runtime | Existing `www.meta.ai` profile requires `ecto_1_sess`. Import leaves guard-only dispatch in place. |
| ChatGPT Web Codex | Extension and dashboard | Same `chatgpt.com` profile as ChatGPT Web: NextAuth session cookie or contiguous numbered chunks. |
| Claude Web | Extension and dashboard | `claude.ai` profile requires `sessionKey`; the optional `lastActiveOrg`, which the executor reads to pick the organization, is kept when present. |
| Gemini Web | Extension and dashboard | `gemini.google.com` profile requires `__Secure-1PSID` and `__Secure-1PSIDTS`, which Google sets on the parent `.google.com` domain; the contract accepts a parent domain of the origin host. |
| Doubao Web | Extension and dashboard | `www.dola.com` profile requires `sessionid` and `s_v_web_id`. A pasted header that carries `fp` instead of `s_v_web_id` still works through manual paste. |
| Z.ai Web | Extension and dashboard | `chat.z.ai` profile names no cookie and the one localStorage item `token` (source token extraction config), stored in `providerSpecificData.token`. An update with a different token also nulls a stored CAPTCHA proof. |
| MaxAI | Dashboard only (`extensionCapture: false`) | Legacy manual profile: `www.maxai.co` `access_token`, `device_id` and `user_id` from the same session. No source names these site cookies, so the extension does not capture them. The source session object is pasted in Add Connection instead. |
| Arena | Extension and dashboard | `arena.ai` profile requires `arena-auth-prod-v1`; numbered `arena-auth-prod-v1.N` chunks must be contiguous. |
| ChatPlayground | Extension and dashboard | `web.chatplayground.ai` profile requires `__client` and `__session`. |
| DeepSeek Web | Manual token | The credential is the `userToken` from local storage, saved as an API-key credential; there is no cookie to capture. |
| PromptQL | Extension and dashboard | `prompt.ql.app` profile requires `__Host-next-auth.csrf-token` and `next-auth.session-token`. Chat resolves the playground JWT and project ID through the imported session and saves them on that connection. |
| Notion AI Web | Extension and dashboard | `app.notion.com` profile requires `token_v2`. |
| NoTrack Web | Extension and dashboard | `notrack.ai` profile requires `uid`, `si_usr_id` and `si_ses_id`; the optional `nt_session` is stored when the capture or pasted header carries it and is never required. |
| Tencent AI Studio Web | Extension and dashboard, unverified | `aistudio.tencent.ai` profile requires `sessionid`. The pinned source forwards the whole header and names no cookie, so this allowlist was not confirmed against a live capture. |
| Blackbox Web | Extension and dashboard | `app.blackbox.ai` profile requires `next-auth.session-token`. |
| Conol Web | Extension and dashboard | `conol.ai` profile requires `__Secure-better-auth.session_token`. |
| TinyCMS Web | Extension and dashboard, localStorage | No cookie. The profile names the `app-config-uuid` localStorage item of `https://site.tinycms.xyz` and a credential pattern. The dashboard takes it as a pasted field; the extension reads it with `chrome.scripting`. It is stored in `providerSpecificData["app-config-uuid"]` of an API-key connection. |
| Poe Web | Extension and dashboard | `www.poe.com` profile requires `p-b`. |
| v0 Vercel Web | Extension and dashboard | `v0.dev` profile requires `__vercel_session`. |
| Inner.ai Web | Extension and dashboard, optional account email | `app.innerai.com` profile requires `token` (domain `app.innerai.com` or `.innerai.com`). An optional account email is bound to the pairing by the dashboard and appended as `token=<jwt> <email>`; see [Account email](#account-email). |
| Venice Web | Extension and dashboard | `__client` at the Clerk origin, `https://clerk.venice.ai`, which is also the extension's capture tab. The user signs in at `venice.ai` first. |
| Adapta Web | Dashboard only | `__client` is accepted as a Cookie header at the Clerk origin, `https://clerk.agent.adapta.one`. The chat site `agent.adapta.one` has a separate origin. cURL and HAR input must identify the Clerk origin. [Pinned comparison](../../../../internal/docs/adapta-t3-web-cookie-parity-2034.md) |
| Tencent Yuanbao Web | Extension and dashboard | The normal connection requires both `hy_user` and `hy_token` for `https://yuanbao.tencent.com`. The executor supplies `hy_source=web`. [Pinned comparison](../../../../internal/docs/yuanbao-web-signin-parity-2034.md) |
| T3 Chat Web | Manual header | The local parser requires `convex-session-id`, and the pinned source calls for the full session cookie set. A complete narrow allowlist is unverified. [Pinned comparison](../../../../internal/docs/t3-web-signin-parity-2034.md) |
| HuggingChat | Manual header or existing in-page sign-in, guarded runtime | The in-page flow needs a full header and a readiness probe. The pinned `hf-chat` name alone does not establish the complete access requirements. [Pinned comparison](../../../../internal/docs/huggingchat-signin-parity-2034.md) |
| Kimi Web | Manual token | The connection uses access and refresh tokens from local storage. [Pinned comparison](../../../../internal/docs/kimi-web-signin-parity-2034.md) |
| Copilot Web | Manual token | The connection uses an access token. [Pinned comparison](../../../../internal/docs/copilot-web-parity-2034.md) |
| Microsoft 365 Copilot Web | Manual token and path | The connection uses an access token and Chathub WebSocket path. [Registry](../../../../open-sse/providers/registry/copilot-m365-web.js) |
| ZenMux Free | Manual header | The pinned source requires `ctoken` and forwards the full header. [Pinned comparison](../../../../internal/docs/zenmux-free-signin-parity-2034.md) |
| Suno | Manual header | The session header and separate API host are documented, with no complete cookie-name allowlist. [Pinned comparison](../../../../internal/docs/suno-signin-parity-2034.md) |
| Udio | Manual header | The parity source forwards the supplied session header and does not specify an exact cookie set. [Pinned comparison](../../../../internal/docs/udio-signin-parity-2034.md) |

## Account email

A profile may set `accountEmail: "optional"` (Inner.ai Web only). `resolveCookieImportContract` accepts it only next to exactly one required cookie and no localStorage item, and exposes it as `contract.accountEmail` to the dashboard dialog, which then shows an optional **Account email** field with guidance on the profile-lookup fallback.

- The pairing request may carry `accountEmail`. Absent or blank means no email. Otherwise `normalizeAccountEmail` (`src/shared/utils/cookieImportContract.js`) requires one address of at most 254 characters in the executor's grammar: printable ASCII, no spaces, quotes, `;`, `,` or `<>`. A non-string, a malformed value, or an email for a provider whose profile does not take one is a `400` and no pairing is issued.
- The validated email is kept in the server-side pairing entry only. The pairing response does not contain it, so the extension never sees it and an edited pairing cannot change it.
- The import route refuses a body that has an `accountEmail` key with `400` (the pairing is spent). The extension never sends one.
- After the cookie header is composed, a paired email is appended as `<header> <email>`; without one the header is stored alone. An update replaces the stored value completely, so a replacement with a blank email drops an earlier email.

## localStorage items

A provider whose credential is a browser localStorage value (TinyCMS) declares `localStorageKeys` (at most four names) and optionally a `credentialPattern` in its registry `cookieImport` profile. Such a profile may belong to a provider of any category and may name no cookie. The contract then:

- describes the items to the client as `contract.localStorageKeys`;
- requires the import body to carry `localStorage: { "<key>": "<value>" }` with exactly those keys, printable ASCII values of at most 8192 characters that match the pattern (`validateImportedLocalStorage`);
- refuses any cookie when it names no cookie;
- stores the values in the connection's `providerSpecificData` under their own key, never in the Cookie header. A create relies on the registry's `apiKeyOptionalWith`; an update clears the API-key field so the imported value is the one used;
- binds an update pairing to a connection of the provider's own auth type (`apikey` for TinyCMS) instead of `cookie`.

The stored key is listed in the connections API's sensitive provider-specific fields, so it is never returned.

## Flow

1. **Pair.** The operator, in the dashboard, calls `POST /api/providers/cookie-import/pairing` with either
   `{ "provider", "action": "create", "name" }` or `{ "provider", "action": "update", "connectionId" }`, plus an optional `"accountEmail"` for a profile that takes one.
   The action is explicit; the other action's fields are rejected. An update target must exist, belong to the provider and be a cookie connection. The response carries the secret once, plus the contract the extension should collect:
   `{ pairing: { token, expiresAt, ttlSeconds, header, provider, action, name | connectionId, importUrl, contract: { origin, cookieNames, cookiePrefixes, hashedCookiePrefixes?, optionalCookies?, localStorageKeys?, extensionCapture? } } }`.
   `hashedCookiePrefixes` names a required cookie family whose name is the prefix plus a 32-character lowercase md5 hex digest (WordPress `wordpress_logged_in_<COOKIEHASH>`). Exactly one member must be present; the grammar is fixed in `src/shared/utils/cookieImportContract.js`, and a profile or pairing can never supply a pattern.
2. **Import.** The extension reads the approved cookies for the provider origin and calls `POST /api/providers/cookie-import` with header `x-durindoor-pairing-token: <token>` and
   `{ "provider", "origin", "cookies": [{ "name", "value", "domain"?, "secure"?, "expirationDate"? }], "localStorage"?: { "<key>": "<value>" }, "connectionId"? , "name"? }`. `cookies` is omitted for a localStorage-only profile.
   `connectionId` is required and must match for an update pairing, and must be absent for a create pairing. `name` may be repeated for a create pairing and must then match. `accountEmail` is never accepted here.
3. **Result.** `201` (create) or `200` (update) with `{ ok: true, action, connection: { id, provider, name } }`. Nothing else about the connection, and never a cookie, is returned.

## Authority

- Pairing issuance requires `canAccessManagementApi` **and** `isOperatorRequest` (dashboard session, CLI token or open local dashboard), a matching `Origin` when one is sent, and refuses the isolated web-login host. An application API key never qualifies.
- The import route is a public leaf in `src/dashboardGuard.js` (`PUBLIC_API_EXACT_PATHS`, exact path only) because the extension has no dashboard session. It then ignores `Authorization`, `x-api-key`, cookies and the CLI token entirely: the only thing it reads as authority is the pairing secret. The secret is accepted by no other route, so it is not a general API credential.
- A pairing binds provider, operator (`ownerBinding`, a SHA-256 of the issuing credential) and one target. At most three pairings per operator are pending; a new one supersedes the oldest. At most 200 are pending overall.

## Replay protection

The secret is `ddpair_` plus 256 random bits and lives 120 seconds. Only its SHA-256 is kept in memory. `consumePairing` reads and deletes the entry in one synchronous step, so of any number of concurrent presentations exactly one obtains it. The secret is spent as soon as it is accepted for processing: a provider, connection or name mismatch, a bad origin, bad cookies or a failed write all consume it, and the operator must pair again. Requests rejected earlier (transport, missing or malformed secret, content type, body size, invalid JSON) do not consume it. Unknown, expired and already-used secrets give the same `401`.

The store is per process (a `globalThis` map, like web-login sessions). A deployment running several server processes behind one address must pin extension traffic to one process.

## Validation

- **Transport:** HTTPS, or plain HTTP to `localhost`, `127.0.0.1` or `[::1]` for local development. The scheme is the transport's, unless the `Host` is the operator-configured `BASE_URL` / `NEXT_PUBLIC_BASE_URL` (a TLS terminator). Forwarded headers are not trusted.
- **Origin:** `origin` must equal the contract origin byte for byte. `http://`, a trailing slash, a port, a suffix or a sibling host are rejected.
- **Cookies:** names must be approved (above); chunked cookies must be contiguous from `.0`; the required cookies must be present (the same `hasRequiredCookies` rule the dashboard capture applies); a provider's `optionalCookies` (NoTrack Web `nt_session`, Grok Web `sso-rw`, Claude Web `lastActiveOrg`) are approved names that are kept when sent and never required; no duplicates; at most 16 cookies and 8192 characters per value; values must be printable ASCII without `;` or edge whitespace; `domain`, when sent, must be the provider host or a parent of it (never a bare public suffix); `secure: false` and past `expirationDate` (seconds, as browsers report it) are rejected. Cookies outside the allowlist, such as `cf_clearance`, are rejected rather than dropped.
- **Header composition:** `composeCookieHeader` from web-login builds the stored value, required cookies first, chunks in index order.
- **Size:** the import body is at most 32 KiB and the pairing body 4 KiB, enforced on the declared length and again while streaming. Content type must be `application/json`.
- Validation is structural. No request is made to the provider.

## Persistence

Create goes through `createProvider`, which encrypts the cookie at rest. An import targeting a same-name cookie connection for the same provider causes a `409`, checked atomically with insertion; names may be reused across providers or credential types. Manual cookie creation retains its existing duplicate-name behavior. Update calls `updateProviderConnection` with `provider` pinned, so the repository refuses the write inside its transaction if the row's provider changed, and sets `testStatus: "active"`, which is the repository's marker for an explicit credential replacement and clears a pending reauthentication state. All other connection fields are kept, with one exception: when a ChatGPT Web or ChatGPT Web Codex import replaces the cookie of a connection that holds a saved `providerSpecificData.storageState`, that state is set to `null` (`src/lib/providers/browserStateInvalidation.js`), because the browser transport would otherwise keep the old session. That write applies only while the row still holds the cookie read before it; otherwise the import answers `409`.

## Secret handling

Responses are `Cache-Control: no-store` and error strings are fixed text that never contains a submitted name or value. The handlers log only an error code. The pairing header name ends in `token`, so the shared redactor in `src/lib/observability/redact.js` masks it.

## Status codes

| Code | Meaning |
| --- | --- |
| 201 / 200 | Created / updated. |
| 400 | Bad body, unsupported provider, origin not approved, cookie rejected. |
| 401 | Missing, malformed, unknown, expired or used pairing secret. |
| 403 | Not an operator (pairing route), isolated login host, or insecure transport. |
| 404 | Update target missing. |
| 409 | Pairing does not match the request, connection mismatch, or name already exists. |
| 413 / 415 | Body too large / not JSON. |
| 429 | Too many pending pairings (pairing route). |
| 500 | The connection could not be saved. |

Tests: `tests/unit/api/provider-cookie-import.test.js`, `tests/unit/provider-cookie-import-dashboard.test.js`, and the gate cases in `tests/unit/dashboard-guard.test.js`.
