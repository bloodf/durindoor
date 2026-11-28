# Provider check-in backend handoff (#2034)

Status: isolated backend staged; **INCOMPLETE** until authenticated API/UI wiring
and actual shared-file handoff. No settings, DB, startup, instrumentation, route,
UI or registry activation is included. Import/construction/default/disabled creates
no timer and performs no outbound request. Decision32 authorizes explicit opt-in.

## Exact source

Adapted from decolua/9router PR #4937,
`src/shared/services/checkinProviders.js`, `checkinScheduler.js` and
`docs/checkin-feature.md`, frozen head
`15033ed69e2ad74de82e7b5e033de10dbd3f790c`, compare base
`87a74e1bda3677193c6f71a7e2100c90311f0689`.
Only cached packet diff was consulted; SHA-256:
`b6923aa3e948d1c58a617275a8c0daecad21e4d9ef263bddb5868404c3aff373`.
Packet: `/home/stormtrooper/Developer/github.com/bloodf/durindoor-auth/.orq/orders/frozen-auth-packet-20261128/packet.json`.

## Public caller contract

- `open-sse/services/providerCheckin/adapters.js`: `providerCheckin(provider,
  decryptedConnection, mode='probe', context={})`, `supportedProviders`,
  `unsupported`, `LIMITS`. Context accepts caller signal, selected proxyOptions,
  explicit MiniMax timezoneId, and a trusted test fetchImpl. Existing accessToken,
  MiniMax apiKey fallback, providerSpecificData fields are read without mutation.
- `controller.js`: `createCheckinController(dependencies)`, `checkinDay`.
  Returned methods: `configure(settings)`, `run({mode,signal})`, `stop()`, `status()`.
  Settings require enabled:true AND explicit provider/account selections.
  Empty selections enable nothing. Inactive/duplicate account rows are skipped.
- Dependencies: getAccounts returns existing decrypted connection rows with stable
  id/provider and selected proxyOptions; reserve(key) atomically and durably
  returns true only for first acquisition; mark(key,kind) records proved success.
  No production persistence implementation or new saved credential format exists.
  Later caller must supply authentication, current settings/account resolution,
  shared atomic persistence, recovery policy, and lifecycle ownership.

## Scheduling and safety

One controller serializes all work and polls every 60 seconds only after opt-in;
one dispatch reservation per provider/account/day/zone enforces daily execution.
CodeBuddy/Qoder use UTC+8; MiniMax requires a valid explicit IANA zone.
Disable clears the timer, aborts active transport, and prevents subsequent dispatch.
Reservations precede claims and survive unknown/failure; only claimed/already-claimed
marks success. No automatic potentially accepted claim retry, bypass or force mode.
Unknown cannot report credit. Recovery needs a separate explicit reconciliation
policy; this conservative staging can miss a day after a pre-dispatch failure.
Keys hash provider, account id, day and zone; returned state omits account ids,
credentials, upstream text, raw errors and campaign identifiers.
Account/selection lists cap at 100; local reservation memory caps at 10,000 and
fails closed thereafter. Dependency waits and each fetch/body read cap at 10s;
response bodies cap at 65,536 bytes. Dependency operations must themselves be
bounded and atomic: timeout does not cancel an external persistence operation.
Selected proxies force strictProxy, relays are refused, redirects fail closed,
and existing proxyAwareFetch receives noTransportReplay:true.
Controllers share no global activation; production must supply a single lifecycle
owner and cross-process reservations. No production storage is installed here.

## Frozen caveats (not upgraded by mocks)

CodeBuddy CN source reports seven real accounts; Intl is inferred from CN paths
on a different host and was not live verified. MiniMax only exercised an expired
credential (401); successful claim remains unverified. Qoder global exposed only
VIEW_DETAILS; CLAIM_BENEFIT claiming/replayed judgement remains unverified live.
Qoder CN exposed CLAIM_BENEFIT/CLAIMED. Only those two fields together prove an
already-claimed campaign; empty lists and VIEW_DETAILS do not. MiniMax result 2
means already; CodeBuddy HTTP400 code10001/1001 means already.
Cline has no endpoint; international WorkBuddy has no endpoint; Raccoon credits
are granted server-side. All three remain unsupported without outbound requests.

## Evidence and limits

34 scoped mock tests pass, including real temporary-filesystem atomic reservation
contention across two owners plus restart, unknown fencing, disable while pending,
bounded dependency stalls, regional endpoints/auth, dry probes, malformed/oversize
bodies, abort/stall/timeout, safe errors and strict proxy forwarding. Synthetic
responses are not provider evidence. Scoped oxlint: zero warnings/errors.
Root/tests dependencies installed from unchanged frozen lockfiles, scripts disabled.
All verification used timeout 300, env -i, private HOME/DATA_DIR/TMPDIR/cache;
Vitest maxWorkers=2. Exact command from tests:
`node node_modules/vitest/vitest.mjs run unit/provider-checkin-frozen-4937.test.js --maxWorkers=2`
No full suite, browser, e2e, Docker, live accounts or remote writes were run.
