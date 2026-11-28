# Veo AI Free account-bound route availability — #2034

**Verdict: FIXED for the mocked contracts.** On the default public video route, a caller whose Veo AI Free requests can
only be served by saved sessions behind a strict outbound route no longer triggers the anonymous availability probe.
Those accounts decide availability, and dispatch uses the selected account's proxy or refuses. Live proxy and vendor
behaviour is unverified.

Base: `9c7df1eab7f`. Path identified by the fixture report `145b90a1743`
(`internal/docs/port-reports/cookie-flows/veoaifree-web-2034.md`, "stops the default video route at the first accepted
job"). This is a DurinDoor fix, not a port.

## What was observed

`POST /api/v1/video/generations` without a model resolves the saved video route through
`resolveMediaRoute` → `listMediaRouteCandidates` → `isKeylessProviderWorking("veoaifree-web")`. Veo AI Free is
`noAuth: true`, so that call sends a direct, cookie-less `GET https://veoaifree.com` from the gateway, before any saved
account is selected. Reproduced offline with real SQLite, two imported sessions, each behind a strict proxy pool, a
stored API key, and a mocked transport:

- **Egress policy deviation (observed).** The probe runs with no proxy dispatcher, even though every account that could
  serve the request has a strict route that forbids direct egress.
- **Cross-contamination (observed).** The probe answer is cached per URL for 30 s and shared by every caller. A cached
  `false` removed the Veo model from a strictly routed caller's route (`400 no_provider_for_kind`) even though its own
  accounts were healthy. A cached `true` could admit the model for a caller whose accounts could not serve it.
- **Secret leak (not observed).** The probe carries no cookie, key or account data. No session value reached a direct
  call in any case.

The new suite fails on the base commit (strict case: no proxied dispatch, route refused) and passes with the fix.

## Changed files

| File | Change |
| --- | --- |
| `src/sse/services/keylessAvailability.js` | Veo-only `accountBoundAvailability` branch, and an optional `pinnedConnectionId` option |
| `src/sse/services/mediaRoutes.js` | `listMediaRouteCandidates` / `describeMediaRoute` forward an optional `pinnedConnectionId` |
| `src/sse/handlers/video.js` | The default sync video route forwards the request's `x-connection-id` |
| `tests/unit/veo-account-bound-availability-2034.test.js` | New public-route suite, 4 cases |

No other product file changed. Registry flags, `auth.js` selection, API-key scope policy, the Veo adapter and the
existing Veo, public-flow, media-route and keyless suites are unchanged.

## Behaviour after the fix

For `veoaifree-web` only (`ACCOUNT_BOUND_OPTIONAL_SESSION_PROVIDERS`), before any probe or cache:

1. **Eligible rows first.** Active Veo rows, narrowed to the key's allowed accounts when the key is scoped, then to the
   pinned `x-connection-id` when one is sent.
2. **A pin with no eligible row** (out of scope, unknown, inactive) makes Veo unavailable for the request. No probe is
   sent, and the request never runs anonymously.
3. **Any eligible row with a strict route** (`resolveConnectionProxyConfig(...).strictProxy`) makes Veo available, with
   no probe and no read or write of the shared cache. Dispatch keeps its existing rules: the selected row's proxy, the
   pre-submit fallback to the next row, a refusal on a pinned or cooling row, and no replay of an accepted job.
4. **Otherwise** (no saved row, or only rows without a strict route), the anonymous probe runs as before, including its
   cache and its success and failure outcomes.

`noAuth: true` still allows anonymous use. It does not exempt account-bound requests from their route.
Other keyless providers never enter the branch. `pinnedConnectionId` is ignored outside it.

## Tests

`tests/unit/veo-account-bound-availability-2034.test.js` covers these cases. Each runs on the real repository, real
cookie import, real proxy pools and the public route. Any direct call throws.

1. Anonymous caller, no saved account: the probe fails → `400`, cached; the next request sends no call. After the cache
   is cleared, the probe passes → an anonymous job, all direct and with no cookie.
2. Strict A/B with a cached `false`: unpinned → A's proxy only; uncached → still zero direct calls; pinned B → B's proxy
   only; A refuses before submit → B, with no direct call and no A cookie after A's refusal.
3. Key scoped to A, with a cached `true`: pin B, an unknown pin, and an inactive pin on an unscoped key → refused, no
   network. A unpinned → A's proxy only. A inactive → refused, no network.
4. Control: another keyless provider still probes when a pin is passed. A Veo row with no proxy still uses the
   anonymous probe.

Commands run (private `HOME`, `DATA_DIR`, `TMPDIR`, caches and store under `/var/tmp`, two workers):

- ESLint on the three changed source files and the new test, and the anti-slop gate: clean.
- The new suite, plus keyless-availability, media-routes, 1136-media-discovery, the Veo cookie flow, safe-account
  fallback, native Veo, session selection, the media usage suites, and 58 suites that import the video handler or
  autoModel: all pass.

Not run: the full suite, build, browser, e2e or Docker.

## Open questions

- Mixed rows (one strict and one non-strict) count as account-bound. Dispatch can still pick the non-strict row, which
  uses its own non-strict route.
- An unpinned caller whose only strict rows are all cooling still sees Veo listed. Dispatch then answers with the
  existing unavailable response rather than the route's `no_provider_for_kind`.
