# Provider check-in API handoff (#2034)

INCOMPLETE until later UI/navigation/startup lifecycle wiring. New paths only;
held backend, settings, security mode, passkey, startup and UI files unchanged.
Source: decolua/9router #4937, frozen head
15033ed69e2ad74de82e7b5e033de10dbd3f790c, files
src/shared/services/checkinProviders.js, checkinScheduler.js, docs/checkin-feature.md.
Existing backend attribution: fc0fc7faa6c5f9c2058b8e4d3bede7989d9bfdf6;
frozen test naming head: 769dfaadf0c5371116ee074352c021fd8273e094.
Actual local base: f18ad7318c2d046883987508c5be35f06a9920c6.
Owned API paths restored from 10554b02c28d6e6aca67974b87c1f247004ce0c4.
Authoritative pure config/schema from d2f5152e4a73f2f4aa0acc325779021185cc7734 preserved.
Actual delivery head: recorded in the delivery response (this file is in that commit).

Exports:
- src/app/api/checkin/route.js: runtime, GET, PATCH, POST.
- src/lib/providerCheckin/config.js: DISABLED, validateCheckinConfig, currentCheckinConfig.
- src/lib/providerCheckin/deadline.js: withinDeadline.
- src/lib/providerCheckin/reservations.js: createReservationStore(DATA_DIR, {capacity?}).
  Returns reserve(hash), mark(hash, provedKind), runExclusive(action).
- src/lib/providerCheckin/service.js: selectedAccounts(config),
  runCheckinAction(config, mode, store, signal).

Explicit action controllers are request-scoped, timer-free for scheduling, and
stopped in finally. A bounded request cancellation monitor exists only during an
explicit enabled action. Filesystem .action leases serialize probes and claims;
.lock serializes fence creation/capacity checks. Crashed locks fail closed.
No new DB schema, credential format, auth store, global singleton or lifecycle owner.
selectedAccounts reuses decrypted DB rows and resolveConnectionProxyConfig.
Only existing opted-in CN minimax-code accounts map to the staged minimax adapter;
global MiniMax/API keys and disabled session dispatch fail closed.
Credential/route/account changes are checked at each transport boundary using an
in-memory digest; no raw credential snapshots are persisted. No token refresh.
Settings persist via existing updateSettings({autoCheckin: config}); no defaults edit.
GET exposes config and stopped lifecycle only, never inferred claim success.

Later bootstrap interface (not installed here): the existing lifecycle owner
constructs createCheckinController from open-sse/services/providerCheckin/controller.js
with getAccounts: async () => selectedAccounts(currentCheckinConfig(await getSettings())),
reserve: store.reserve, mark: store.mark; store = createReservationStore(DATA_DIR).
Start only by owner.configure(currentCheckinConfig(await getSettings())) after
explicit saved opt-in. Configuration changes must call configure(newConfig);
disable/shutdown must call owner.stop(), aborting in-flight work and clearing its
timer. Do not share a stopped request controller or create an import-time owner.
Use runCheckinAction for explicit actions; future scheduled actions also require
the same filesystem action lease/current-config cancellation guards. Bootstrap
must reconcile disable across processes; no shared startup path is changed here.

Operator documentation: docs/provider-checkin-api.md. Synthetic account-only
validation, no live provider evidence. Frozen backend file remains immutable.
No full suite/browser/e2e/Docker/remote writes/new workers were used.

Canonical setting correction: only settings.autoCheckin enables actions; absent,
malformed or unrelated providerCheckin settings remain disabled. Route regression
covers GET plus probe/claim denial with zero network/storage side effects.

Private evidence directory: /tmp/checkin-2034-repair-8ccfpml7.
Dependencies: root/cli/tests frozen lockfiles, scripts disabled, private store.
Focused plan: /tmp/checkin-2034-repair-8ccfpml7/focused-plan.sh
Exact command (three exists guards and both qualified blob guards inside plan):
```sh
sh /tmp/checkin-2034-repair-8ccfpml7/run.sh /tmp/checkin-2034-repair-8ccfpml7/focused-plan.sh
```
The wrapper uses timeout 300, env -i, private HOME/DATA_DIR/TMPDIR/cache and umask 077.
Selectors: unit/provider-checkin-api-2034.test.js,
unit/provider-checkin-reservations-2034.test.js,
unit/provider-checkin-frozen-4937.test.js; --maxWorkers=2.
Repair focused result: 46 API + 12 reservations + immutable 34 = 92 PASS.
Scoped ESLint and anti-slop oxlint: PASS (zero warnings/errors).
Lint command: sh /tmp/checkin-2034-repair-8ccfpml7/run.sh /tmp/checkin-2034-repair-8ccfpml7/lint-plan.sh
Baseline and frozen 34-test file unchanged. UI/startup/nav remain pending.
No duplicate broad gate: parent owns final native related checks on committed head.
