---
title: UC (uncensored.com) consumer sign-in
description: Opt-in email-code sign-in and cookie import for a consumer uncensored.com session, behind dashboard authentication. Off by default and verified with mocks only.
status: experimental
---

> **Opt-in, off by default, mock-only verification.** The `uc` consumer sign-in flow answers `disabled` (403) on every call unless the operator sets `DURINDOOR_UC_CONSUMER_SIGNIN=1`, and each start or cookie import additionally needs `consent: true`. No live uncensored.com account, mailbox or browser was used: every test runs against a synthetic transport. Live compatibility is unverified.

`uc` is the consumer web session of [uncensored.com](https://uncensored.com), signed in through its Clerk front end. It is **not** `uc-direct`, the metered REST gateway at `api.uncensored.com` that takes a `uai_` API key. The two are different backends: nothing here reads, writes or produces a `uc-direct` key, and `uc-direct` is unchanged.

## What is implemented

- One provider id `uc` (alias `ucn`), category `webCookie`. No service kind, transport or model row is registered yet, so a signed-in connection serves nothing until a later change adds one.
- An email-code sign-in: the dashboard starts a sign-in for an email address, the operator types the six-digit code, and the server harvests the durable Clerk cookie, the session id, the user id and the cookie jar.
- A cookie import: the operator signs in to uncensored.com in their own browser and pastes the same values, which the server proves with one session-token mint before saving.
- Both write one connection per account, identified by the user id. A second account gets its own connection; a new sign-in of a known account replaces that connection's credential.

## Opt-in and access

| Requirement | Detail |
| --- | --- |
| `DURINDOOR_UC_CONSUMER_SIGNIN=1` | Exactly `1`. Any other value, or an unset variable, keeps the flow off. |
| `consent: true` | Required in the body of every start and cookie-import request. |
| Dashboard session | Every route requires an authenticated dashboard session. A management or inference API key never qualifies, and none of this is reachable on the public `/v1` API. |

While the flow is off, every route answers `403` with `UC consumer sign-in is not enabled` before any request leaves the machine.

## Routes

| Route | Body | Answer |
| --- | --- | --- |
| `POST /api/providers/uc/signin/start` | `{ email, consent: true }` | `{ flowId, state, expiresAt, attemptsLeft }` |
| `POST /api/providers/uc/signin/verify` | `{ flowId, code }` | `{ connectionId }` |
| `POST /api/providers/uc/signin/cancel` | `{ flowId }` | `{ cancelled: true }` |
| `POST /api/providers/uc/cookies/import` | `{ consent: true, fields }` | `{ connectionId }` |

The pending sign-in state never leaves the server: a caller holds only an opaque flow id, and a verify body cannot supply or resume sign-in state. A flow expires after 10 minutes, allows five code attempts and is bounded to 32 pending flows per process. Each request has a 15-second deadline and a 64 KiB response cap; a redirect is refused and never followed with the cookie.

## What is stored

Only these fields, on the connection's `providerSpecificData`:

| Field | Value |
| --- | --- |
| `ucClientCookie` | The durable Clerk `__client` cookie of the account. |
| `ucSid` | The created Clerk session id. |
| `ucUid` | The uncensored.com user id. |
| `ucCookies` | The flat cookie jar of this account. |
| `ucAuthSource` | `email-code` or `cookie-import`. |
| `ucSignedInAt` | ISO timestamp of the sign-in. |

The email address, the verification code, the sign-in attempt id, the factor id, the session JWT and any API key are never stored, and no answer quotes them.

## Failures

Every failure answers a fixed message with a fixed status; no upstream body is echoed.

| Kind | Status | Meaning |
| --- | --- | --- |
| `disabled` | 403 | The opt-in is off. |
| `consent_required` | 400 | `consent: true` was missing. |
| `needs_operator` | 409 | A captcha, bot check or second factor ended the flow. Finish the sign-in in your own browser and use cookie import. |
| `reauth` | 401 | The session is dead; the connection of that account is marked as needing a new sign-in. |
| `code_incorrect`, `attempts_exhausted`, `expired` | 400 / 410 / 410 | The code was wrong, the attempts ran out, or the flow expired. |
| `rate_limited` | 429 | The service rate-limited the request. |
| `timeout`, `network`, `upstream`, `malformed`, `redirect`, `foreign` | 502–504 | The request could not be completed. |

## What is unverified

- No live sign-in, cookie import, session mint or token refresh was performed. The wire shapes follow the pinned source; whether the live service still accepts them is unknown.
- Captcha, bot detection, device checks and multi-factor prompts are not bypassed: they end the flow as `needs_operator`.
- A session token is minted per use and cached per account for at most two minutes; the cached token is never written to disk.
- The registered connection serves no model until a service kind is added for it.
