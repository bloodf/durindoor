# Required qualification: CLI, runtime, OpenCode and usage UI (2026-11-29)

Source-only qualification of the eight frozen `decolua/9router` comparisons assigned to this
worker: #5420, #5264, #5148, #5381, #5298, #4988, #5010, #5335. Scope is reconciliation of the
named still-open qualification rows against existing integrated code. No port and no redo of
credited work was performed.

## Method and limits

- Baseline inspected: local integration tip `aea0e1c2e1` (product baseline `26f1b6b750`, only
  documentation changes after `907abff52`). While this report was being written the integration
  branch advanced by one documentation commit, `72e5eee2ff5`, covering the disjoint frozen rows
  #5323, #5322, #5280, #5250, #5141, #5037 and #4774. No assigned ID is touched by it, so the
  findings below are stated against `aea0e1c2e1`.
- Frozen pins were recovered from the stored census and the E12/E13/E14 evidence reports, then
  independently re-derived from the immutable upstream objects. Every assigned head was compared
  against its recorded `base...head` diff, never against a newer head.
- Three pinned upstream commits were not present in this object store (#5148, #4988, #5010).
  They were fetched by exact SHA with `git fetch --no-tags --no-write-fetch-head
  https://github.com/decolua/9router.git <sha>`, which adds objects only and writes no ref, no
  branch and no FETCH_HEAD entry. No upstream PR, issue, comment or account was created or read.
- Before the upstream API was used at all, each assigned PR's current `base.sha` and `head.sha`
  was compared with the stored pins. All eight still match exactly (state `open` for all eight,
  head `updated_at` between 2026-10-23 and 2026-11-03), so the pinned content is the current
  content of those comparisons and no newer head exists for any of them.
- All eight pinned diffs were re-hashed and matched their recorded receipts byte for byte. The
  recorded SHA-256 values were produced with different `git diff` abbreviation settings, so the
  match had to be established by rendering the same comparison at the matching `--abbrev` width.
- Fixtures cited below were **inspected, not executed**. No test, build, browser, provider,
  account, service, deployment or push action ran for this report. The historical gate receipt on
  `907abff52f635f50582d2240a25716a219bea8c7` is prior evidence; it is not evidence that any test
  ran in this worker, and no test title was used to infer source equivalence.
- The only checker executed for this report is `node scripts/check-docs.mjs`.
- No source, test, fixture, configuration, census, gate setting, old report or public
  documentation file was changed. This report is the only file added.

### Pin verification ledger

| PR | Base | Head | Paths | Diff bytes | Diff SHA-256 | Receipt matched |
| --- | --- | --- | --- | --- | --- | --- |
| #5420 | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d` | `13bdcdf2bd54353da68d35393f041279198fea6e` | 3 | 12351 | `8796f08df82a9af8c1ceda5108f18cb22d404f003120f29442b9fdf9ebfdedb8` | yes |
| #5264 | `3a978a631ad65529c06e48ce495092d5bba29f46` | `4a638cfdec8a06d17015ea405b9bce4b818d307f` | 4 | 6925 | `317ddf98d6a3ae5e6b6c6bec76085a81a3d0b205f3682d3a4b3372e062bf0236` | yes |
| #5148 | `f39d8f07481ae8518e93175f0ecaaafa61573c6c` | `8e14a51c3c5063aae6dc412ee6eb19261e208e6a` | 4 | 19722 | `801669af7d6269f091276e6026e29c46905273d08c297065b1ca69234260ffe8` | yes |
| #5381 | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d` | `ae46e3c2712bdf52efeef7cadc53fe388c487dd9` | 8 | 27236 | `e0cc8ee2c6addb47fb6f35ca9501da4979ad0467bb8828767ce920f79093edaa` | yes |
| #5298 | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d` | `7db4acfebf6723e0c8debceac39c7bb29792e6fc` | 12 | 128327 | `0b89a92fd3785bd319ea258f5218bb1f7698f46a7a75606cc8fa7625c44e0e3e` | yes |
| #4988 | `87a74e1bda3677193c6f71a7e2100c90311f0689` | `16f776dddfa96d59eb91f85e79d59b4d1fa69dc3` | 2 | 8664 | `1ff3785aaa6f24a62bdf15871c3f4c8c8b31c75ae875e490a96004c009de3f97` | yes |
| #5010 | `87a74e1bda3677193c6f71a7e2100c90311f0689` | `5fbca0f1568681a0c51cd87e9e7993745d082b47` | 4 | 11926 | `acdf23110d11365d63902663e94f7fde351923566dbad8e7d0cd49d7d0b039f4` | yes |
| #5335 | `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d` | `6d04174b0e26de70f7e60a4fb0ea6b6e4f211eed` | 1 | 6868 | (no receipt recorded) | n/a, path count verified |

The #5420, #5264 and #5298 receipts come from [frozen-sync-qualification-a.md](frozen-sync-qualification-a.md),
[nov28-9router-existing-evidence-04.md](nov28-9router-existing-evidence-04.md) and
[frozen-auth-policy-dispositions-35.md](frozen-auth-policy-dispositions-35.md). The #5148, #5381
and #5010 receipts come from [2026-11-28-frozen-auth-packet-a.md](2026-11-28-frozen-auth-packet-a.md)
and [nov28-9router-existing-evidence-04.md](nov28-9router-existing-evidence-04.md). The #4988
receipt comes from [frozen-auth-policy-dispositions-35.md](frozen-auth-policy-dispositions-35.md).

## Disposition summary

| PR | Prior disposition | Current disposition | Whole-head parity |
| --- | --- | --- | --- |
| #5420 | REQUIRED qualification, foreground absent | **implementation present** (bounded subset; no landed pull request) | false |
| #5264 | REQUIRED qualification, fixed 72000 ms credited | **REQUIRED / unresolved** | false |
| #5148 | REQUIRED qualification, override and clear uncompared | **implementation present** (bounded subset) | false |
| #5381 | REQUIRED qualification, lifecycle present, impersonation excluded | **REQUIRED / unresolved** (narrower) | false |
| #5298 | REQUIRED qualification, bridge decision missing | **implementation present** (bounded, explicitly incomplete) | false |
| #4988 | preservation exclusion | **not applicable** (established reason) | false |
| #5010 | not applicable, later REQUIRED qualification | **REQUIRED / unresolved** | false |
| #5335 | REQUIRED qualification, QuotaTable differs | **REQUIRED / unresolved** | false |

No assigned head is claimed at whole-head parity. Every row states its own scoped slice below.

---

## #5420 - CLI foreground process supervision

**Frozen pins.** Base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, head
`13bdcdf2bd54353da68d35393f041279198fea6e`, 3 paths (`cli/README.md`, `cli/cli.js`,
`tests/unit/cli-foreground.test.js`). Pinned diff SHA-256 `8796f08d…`, 12351 bytes, byte-identical
to the recorded receipt. The upstream PR base and head still match these pins.

**Prior credit.** [2026-11-28-frozen-release-blockers.md](2026-11-28-frozen-release-blockers.md)
listed #5420 as REQUIRED qualification and stated that it stays qualification until the named
policy or design fact exists; its residual read "foreground absent; missing process-group, exit
status, cleanup-failure contract". [frozen-sync-qualification-a.md](frozen-sync-qualification-a.md)
recorded the same residual. Both predate the port: the blockers report was authored at
`e4ab6a20479` on 2026-11-28 13:58, the port landed at `1a1d5d0a8cb` on 2026-11-28 16:34 and the
wiring fix at `fd13677fef5` on 2026-11-28 18:24, merged into the integration branch by
`465d4c33f6a`. The prior disposition is kept as history and superseded on the facts for this
head.

**Current evidence, caller contract rather than a helper.**

- `cli/cli.js:139-140` parses `--foreground`; `cli/cli.js:150-151` rejects `--foreground` with
  `--tray` and sets headless plus log output.
- `cli/cli.js:542-564` is the production caller: `startServer(..., { foregroundMode: true })`
  requires `./src/lib/foregroundSupervision` and calls `superviseForeground` with the work
  spawner, identity verifier, manager-authenticated cleanup, ownership check and handoff
  acceptance.
- `cli/cli.js:1044-1052` is the foreground entry path: stale MITM ownership starts one
  recovery-only worker, an occupied launcher port refuses to replace its worker, otherwise the
  foreground supervisor starts. No tray or menu is initialised on this path.
- `cli/cli.js:551-552` spawns the foreground worker with `stdio: ["ignore", "inherit", "inherit"]`.
- `cli/src/lib/foregroundSupervision.js:43-50` reuses the canonical scanner immediately before
  signalling, refuses to signal an unverified PID and never signals a process group;
  `cli/src/lib/foregroundSupervision.js:27-56` performs cleanup before the kill and maps an
  intentional shutdown to exit 0 and an unintentional one to exit 1;
  `cli/src/lib/foregroundSupervision.js:58-84` keeps the exit status on an unresolved handoff and
  admits at most one cleanup-only recovery worker;
  `cli/src/lib/foregroundSupervision.js:98-113` gates the recovery worker to health and manager
  cleanup only.
- Literal fixture `tests/unit/cli-foreground-supervision-5420.test.js` (245 lines) evaluates the
  real `cli/cli.js`, the real supervisor module and the real scanner in VM contexts, and asserts
  the tray conflict, inherited output, absence of any UI call, the cleanup-before-kill ordering,
  cleanup-failure retention, refusal of stale, reused and foreign PIDs, handoff accept and
  reject, the single recovery worker, the startup and event timeouts and the preload gate.
- Port report: [5420-foreground-supervision.md](5420-foreground-supervision.md).

**Scoped slice against whole-head parity.** The behaviour contract is present in this tree as a
bounded subset; the pinned head is not reproduced byte for byte.

- Upstream spawns the foreground worker with `detached: false`; the local port uses
  `detached: true` (`cli/cli.js:552`) and compensates with positive-PID ownership verification
  instead of a group kill. The deviation is deliberate and documented in the port report.
- Upstream exits 1 for the `--foreground` with `--tray` conflict; the local port raises through
  `parseArgsOrExit` and exits 2 (`cli/cli.js:150`, `cli/cli.js:170`). Both reject; the codes
  differ.
- Upstream maps an unexpected child close to the child's own exit code when present; the local
  port exits 1 for any close that is not an accepted handoff.
- The upstream test file was not copied verbatim. The local fixture asserts the same behaviours
  and adds the ownership and recovery cases.
- The upstream foreground path has no MITM ownership recovery; the local fork adds it, which is
  required by this fork's redirect-ownership model.

**Disposition: implementation present (bounded subset).** No GitHub PR was
created for this port: `gh pr list --repo bloodf/durindoor --state all --search 5420` returns an
empty list. The integration commits are `1a1d5d0a8cb` and `fd13677fef5`, both ancestors of the current
tip. The residual named in the frozen blockers report is closed for this head. This is not a
landed pull request and not whole-head parity.

**Smallest remaining verifiable unit and owner.** None for the named contract. The exit-code
mapping for an unintentional close and the `detached` choice are recorded deviations, not open
work. If a GitHub PR is wanted for the landed commits, that is a bookkeeping step for the
integration owner, not product work.

---

## #5264 - Server idle keep-alive timeout

**Frozen pins.** Base `3a978a631ad65529c06e48ce495092d5bba29f46`, head
`4a638cfdec8a06d17015ea405b9bce4b818d307f`, 4 paths. Pinned diff SHA-256 `317ddf98…`, 6925
bytes, byte-identical to the recorded receipt.

**Frozen contract.** The pinned head sets `DEFAULT_KEEP_ALIVE_TIMEOUT_MS = 65000`, reads
`KEEP_ALIVE_TIMEOUT` from the environment, treats `0` as "disable the idle timeout", preserves an
explicit `keepAliveTimeout` passed to `http.createServer`, documents the variable in `.env.example`
and the README, and adds `tests/unit/custom-server-keepalive.test.js` covering undefined, empty,
invalid and negative values, the 5-second Node default reuse window, a configured `120000`, a
configured `0`, and an explicit `90000` server option.

**Prior credit.** [nov28-9router-existing-evidence-04.md](nov28-9router-existing-evidence-04.md)
credited the extended inbound idle keep-alive and recorded the undecided `KEEP_ALIVE_TIMEOUT=0`
contract. [qual-5264.md](qual-5264.md), which is newer than that E13 row, records the same
residual and the same preserved credit. Both are consistent with what is in the tree.

**Current evidence.**

- `custom-server.js:56` fixes `INBOUND_KEEP_ALIVE_TIMEOUT_MS = 72_000` and `custom-server.js:66`
  assigns `server.keepAliveTimeout` unconditionally, so an explicit `keepAliveTimeout` option
  passed to `http.createServer` is overwritten; `custom-server.js:67` sets `headersTimeout` above
  it.
- `tests/unit/port9r-opencode-keepalive-5297.test.js:21-22` pins the fixed policy
  (`keepAliveTimeout` is 72000 and `headersTimeout` is greater than it).
- `KEEP_ALIVE_TIMEOUT` occurs in no source, configuration or documentation file in this tree; the
  only matches are reports. `.env.example` and `docs/reference/environment.mdx` both exist and
  carry no such variable.

**Disposition: REQUIRED / unresolved.** The extended idle keep-alive is credited and present, but
the operator knob, the `0` disable contract, the explicit-option preservation, the 65000 default
and the documentation rows are not. The frozen row's "fixed 72000 ms port credited; contract
undecided" wording still holds, and the credit is not withdrawn.

**Smallest remaining verifiable unit and owner.** Runtime owner, with the #2331 review lane for
the merged change. One unit in `custom-server.js`: read `KEEP_ALIVE_TIMEOUT` where
`INBOUND_KEEP_ALIVE_TIMEOUT_MS` is defined, default to the existing 72000 when unset or
unparsable, treat `0` as "no idle timeout", and do not overwrite a `keepAliveTimeout` option the
caller already supplied. One offline fixture asserting unset, empty, invalid, negative, `0` and an
explicit option. One row in `.env.example` and one in `docs/reference/environment.mdx`. The
existing #5297 fixture must keep passing, so the default may not move without also updating that
assertion and the #5297 credit.

---

## #5148 - Codex model context window

**Frozen pins.** Base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, head
`8e14a51c3c5063aae6dc412ee6eb19261e208e6a`, 4 paths. Pinned diff SHA-256 `801669af…`, 19722
bytes, byte-identical to the recorded receipt in the E13 report and in
[2026-11-28-frozen-auth-packet-a.md](2026-11-28-frozen-auth-packet-a.md).

**Frozen contract.** A new `src/lib/codexCatalog.js` resolves an explicit context window or
derives one from provider capabilities, writes a `9router-models.json` catalog with
`context_window` and `max_context_window`, and restarts the Codex daemon; the codex-settings route
accepts `contextWindow`, clears `model_context_window` on null or empty, rejects a non-positive
integer with 400, deletes `model_max_output_tokens`, sets `model_catalog_json` and restarts the
daemon; the codex-profiles route persists the override per profile; the dashboard card exposes it.

**Prior credit.** [nov28-9router-existing-evidence-04.md](nov28-9router-existing-evidence-04.md)
credited the existing catalog writer and recorded "explicit context override and clear behavior
uncompared" as the residual. That residual is now closed by landed code and literal fixtures.

**Current evidence, implementation present in the tree.**

- `src/lib/cliTools/codexContext.js:4-15` parses the window and rejects anything that is not an
  integer from 1 to 100000000; `src/lib/cliTools/codexContext.js:18-27` applies it to a freshly
  built catalog so a clear cannot retain an earlier override.
- `src/app/api/cli-tools/codex-settings/route.js:213-215` accepts `contextWindow`;
  `src/app/api/cli-tools/codex-settings/route.js:243` deletes `model_context_window` on clear and
  `:244` sets it otherwise; `:246` deletes `model_max_output_tokens`; `:280` writes the catalog
  through the existing writer.
- `src/app/api/cli-tools/codex-profiles/route.js:19`, `:35`, `:53-59` and `:62` carry the window
  into the profile summary, the persisted profile and the rebuilt catalog.
- `src/app/(dashboard)/dashboard/cli-tools/components/ContextWindowSelect.js` and
  `src/app/(dashboard)/dashboard/cli-tools/components/CodexProfileControls.js` exist, and
  `docs/cli-tools/codex-context.md` documents the feature.
- Literal fixtures `tests/unit/codex-context-controls-5148.test.js`,
  `tests/unit/codex-profile-context-5148.test.js` and `tests/unit/codex-context-ui-5148.test.js`
  cover the explicit override, the clear, the profile persistence, the boundary values and the
  non-finite rejection.
- Port report: [2034-codex-context-5148.md](2034-codex-context-5148.md). The implementation and
  the report landed together in `fc0d7cdcdc6` on 2026-11-28 20:20 -0300, an ancestor of the
  current tip.

**Scoped slice against whole-head parity.** The override, clear and persistence contract is
present in this tree and covered. Whole-head parity is false and stays false:

- The frozen head restarts the Codex daemon through `restartCodexDaemon`. No daemon restart was
  ported: no `app-server daemon` call exists anywhere in `src/`, `cli/` or `open-sse/`, and the
  local UI tells the operator to restart or reopen Codex manually.
- The frozen head writes one shared catalog named `9router-models.json` and points
  `model_catalog_json` at it. The local port keeps per-profile catalogs and a
  `durindoor-models.json` name with a legacy path handled separately.
- The frozen head discovers models with an unqualified `codex debug models` and takes the first
  bundled row as the template. The local port uses `codex debug models --bundled` and separates
  the Codex template from the non-Codex template.

**Disposition: implementation present (bounded subset).** The E13 residual
(explicit override, clear behaviour, profile persistence) is closed. This is not whole-head
parity.

**Smallest remaining verifiable unit and owner.** No open unit for the credited contract. The
daemon restart is a separate product decision, not a qualification gap: if it is wanted, it needs
its own unit, its own failure handling and its own owner, because it restarts a user's local
process. The catalog-name and template differences are recorded adaptations.

---

## #5381 - OpenCode TLS session lifecycle and v2 wire fingerprint

**Frozen pins.** Base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, head
`ae46e3c2712bdf52efeef7cadc53fe388c487dd9`, 8 paths. Pinned diff SHA-256 `e0cc8ee2…`, 27236
bytes, byte-identical to the receipt in
[2026-11-28-frozen-auth-packet-a.md](2026-11-28-frozen-auth-packet-a.md).

**Frozen contract.** A fresh impersonated TLS transport per request by default with
`Connection: close`, the pooled mode moved behind `OPENCODE_TLS_FRESH=0`; the opencode scope stops
adopting `x-client-request-id` as the client session; recognised client-session headers and an
explicit `prompt_cache_key`, `session_id` or `conversation_id` override; a workspace-derived
project id and a `req_` request id; the child identity change to a dev-build user agent; the
provider-override sanitisation of `x-opencode-request`; a `directFetchProxy` route so the
impersonated transport also carries proxy egress; cancellation of a discarded retry response;
and a `lazyRuntime` module with exact dependency pins.

**Prior credit.** [nov28-9router-existing-evidence-03.md](nov28-9router-existing-evidence-03.md)
credited the bounded TLS transports, ephemeral cookies, abort and reset cleanup and the
cancellation of discarded retry responses, and left "resolve supported session-key semantics
offline and document lazyRuntime absence separately" as the residual.
[2026-11-28-frozen-auth-packet-a.md](2026-11-28-frozen-auth-packet-a.md) went further in its own
tree and recorded the TLS lifecycle as an actual gap, because that tree's client was still
pooled. That contradicted packet finding is superseded by the landed work below; the packet's
own citation of the pooled transport no longer describes this tree.

**Current evidence, implementation present.**

- Fresh TLS lifetime: `open-sse/services/opencodeTlsClient.js:41` defaults `FRESH_TLS` on with
  `OPENCODE_TLS_FRESH` as the only opt-out, and `open-sse/services/opencodeTlsClient.js:193`
  sends `Connection: close`. Landed in `9ed7c322f46` on 2026-11-28 13:28 -0300, with its own
  approval record [5381-fresh-tls-lifetime.md](5381-fresh-tls-lifetime.md).
- Fixture coverage for that lifetime is literal and local:
  `tests/unit/opencode-tls-client.test.js:255-266` asserts two independent transports closed
  only after their own buffered completion and that the `connection` header is `close`.
- Session-key semantics: `open-sse/utils/sessionManager.js:165` skips `x-client-request-id` for
  the opencode scope, landed in `fc0d7cdcdc6`. `tests/unit/opencode-session-project-5381.test.js`
  asserts it literally at line 42 (`extractClientSessionId` with the opencode scope is `null`)
  and at line 43 that other scopes still adopt the value.
- Recognised session headers and the explicit body override:
  `open-sse/executors/opencode.js:167-168` and `open-sse/executors/opencode.js:258`;
  `open-sse/executors/opencode.js:339-342` aligns `prompt_cache_key` with the session header.
- Project and request identity: `open-sse/executors/opencode.js:273` derives the project id from
  the workspace and `open-sse/executors/opencode.js:415` emits the `req_` request id.
  `tests/unit/opencode-session-project-5381.test.js:22` and `:30` pin the 40-hex project shape
  and the request id shape.
- Discarded retry responses: `open-sse/executors/base.js:6` imports `cancelDiscardedResponse`
  from `open-sse/executors/sendRequest.js:62`, and it is called at `open-sse/executors/base.js:418`,
  `:452`, `:544`, `:602`, `:654` and `:689`.
- Dependency pin: `package.json:93` pins `wreq-js` at `3.2.0`, matching the frozen head's pin.

**Scoped slice against whole-head parity.** The lifecycle and session-key contract is present in
this tree and covered. The following remain open:

- `directFetchProxy` is not present. `open-sse/utils/proxyFetch.js:1051-1057` keeps "proxies and
  relays still take priority" and calls the executor transport only when no proxy is selected, so
  on a proxied deployment the OpenCode TLS impersonation is bypassed. The frozen head routes the
  impersonated transport through the proxy instead. The opposite local behaviour is itself
  fixture-pinned at `tests/unit/opencode-tls-client.test.js:168`, `:183`, `:203` and `:213`.
- `open-sse/services/lazyRuntime.js` does not exist in this fork, so the frozen head's
  `playwright-core` pin has no counterpart. The local `playwright` entry at `package.json:70` is
  the end-to-end test dependency, not an OpenCode runtime dependency, and is not the same pin.
- The frozen head's `tests/unit/opencode-session.test.js` was not copied. The local fixture
  `tests/unit/opencode-session-project-5381.test.js` asserts the same session and project
  contract in the local shape.
- The frozen head's dev-build user agent and its official-client impersonation remain excluded
  by the prior policy in the E12 row, and `tests/unit/opencode-session-project-5381.test.js:29`
  pins the released v2 user agent instead.

**Disposition: REQUIRED / unresolved, and narrower than the frozen row.** The session-key
semantics residual named in the E12 row is closed with literal evidence. What remains is the
proxy-egress facet, the absent lazy-runtime module and the still-excluded impersonation.

**Smallest remaining verifiable unit and owner.** OpenCode/#2034 owner, per the E12 row. Two
separate units, because they are separate decisions. First, an egress-authority decision for
`directFetchProxy`, in the same form as the #4988 exclusion: a named decision on whether the
impersonated transport may carry proxy egress, with the four existing proxy fixtures either kept
or explicitly superseded. Second, a lazy-runtime disposition: the fork has no lazy runtime, so
either a written statement that the module is not applicable to this product scope, with the
reason, or a scoped unit that introduces it with the same exact dependency pins. Neither unit
may be started as implementation before that decision exists.

---

## #5298 - OpenCode native client-MCP service bridge

**Frozen pins.** Base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, head
`7db4acfebf6723e0c8debceac39c7bb29792e6fc`, 12 paths, 3043 insertions. Pinned diff SHA-256
`0b89a92f…`, 128327 bytes, byte-identical to the receipts in
[frozen-auth-policy-dispositions-35.md](frozen-auth-policy-dispositions-35.md) and
[2026-11-28-frozen-auth-packet-a.md](2026-11-28-frozen-auth-packet-a.md).

**Frozen contract.** A 2529-line `open-sse/services/opencodeServiceBridge.js` that spawns the
OpenCode CLI as a local daemon and opens a client-MCP relay, an executor wired to it, a
`useServiceDaemon` auth override, a dashboard toggle, and eight upstream test files. The frozen
head defaults the daemon on, copies the process environment, selects the executable from `PATH`,
writes host state, and answers `permission.asked` with `{ decision: "once" }`.

**Prior credit.** [frozen-auth-policy-dispositions-35.md](frozen-auth-policy-dispositions-35.md)
recorded an auth-scope exclusion: the hosted OpenCode HTTP lane is retained, because the bridge
adds a host-execution surface rather than a provider identity.
[2026-11-28-frozen-auth-packet-a.md](2026-11-28-frozen-auth-packet-a.md) recorded the head as
unresolved and stated, for its own tree, that the fork had no
`open-sse/services/opencodeServiceBridge.js`. That statement is true of the packet tree
`56297172…` and no longer true of this tree.

**Current evidence, implementation present after both reports.**

- Commit `84a1a33193f` on 2026-11-28 18:09 added `open-sse/services/opencodeServiceBridge.js`
  (826 lines locally, against 2529 upstream), the fixture
  `tests/unit/opencode-service-bridge-5298.test.js`, and the port report
  [5298-opencode-service-bridge.md](5298-opencode-service-bridge.md). It is an ancestor of the
  current tip.
- The excluded behaviour is still not implemented, and the module says so itself. The contract
  exports `incomplete: true`, `defaultSelected: false` and `hostedHttpRemainsDefault: true`. The
  fixture asserts the absence of the host-execution surface literally:
  `tests/unit/opencode-service-bridge-5298.test.js:216-222` assert that the module source
  contains no `child_process`, no `process.env`, no `homedir`, no `spawn(` and no
  `decision: "allow"`, `"once"` or `"always"`.
- The bridge is selected only by an explicit connection field and only behind an enforced
  isolation capability; the fixture at `tests/unit/opencode-service-bridge-5298.test.js:225-260`
  asserts that nothing starts and no network call happens until the connection is selected, and
  that a missing or non-enforced isolation boundary is denied before any credential is read.
- `open-sse/executors/opencode.js` is unchanged by the port; the executor wiring is an explicit
  handoff, not a claim.

**Scoped slice against whole-head parity.** The bounded contract is present in this tree and
covered. Whole-head parity is false and large: the frozen head is 12 paths and 3043 insertions,
the local slice is one 826-line module and one fixture. The port report names four handoffs that
are not done: the enforced isolation runtime, the executor wiring, the dashboard toggle and any
live protocol. The
auth-scope exclusion still holds in substance: hosted HTTP stays the default and the module
forbids an auth model credential session.

**Disposition: implementation present as a bounded, explicitly incomplete unit, with the
auth-scope exclusion preserved.** The frozen row's "native client-MCP bridge decision missing"
is now a decided, default-off contract rather than a missing decision. The host-execution
surface remains unauthorized. This is not whole-head parity.

**Smallest remaining verifiable unit and owner.** Three separate handoffs, none of them
startable as implementation here. The enforced isolation runtime needs its own authority contract
covering the executable and install source, filesystem access, tool namespace, credential
environment, daemon lifecycle, session ownership, egress and replay. The executor wiring waits on
the actual #5381 hunk release, as the port report records. The dashboard toggle is owned by the
UI owner, not by this lane, and the frozen blockers table forbids reopening #1300.

---

## #4988 - OpenCode FreeTierError direct replay

**Frozen pins.** Base `87a74e1bda3677193c6f71a7e2100c90311f0689`, head
`16f776dddfa96d59eb91f85e79d59b4d1fa69dc3`, 2 paths. Pinned diff SHA-256 `1ff3785a…`, 8664
bytes, byte-identical to the receipt in
[frozen-auth-policy-dispositions-35.md](frozen-auth-policy-dispositions-35.md).

**Frozen contract.** `open-sse/utils/proxyFetch.js` buffers a proxied 403, matches the
`FreeTierError` marker, replays the request once on the direct egress unless `strictProxy` is set
or the body was already consumed, and returns the original rejection when the replay fails. A
test file stubs the proxied and direct pair.

**Prior credit.** [frozen-auth-policy-dispositions-35.md](frozen-auth-policy-dispositions-35.md)
recorded a preservation exclusion with a concrete reason: permission to fall back on a transport
exception does not authorize changing egress after an application 403, the `FreeTierError` marker
alone proves neither an IP-only refusal nor a safer replay, and in this fork the marker comes
from request-shape gates rather than from egress, so a replay of the same body would meet the
same gate. It also recorded that the upstream behaviour is not implemented here and that the
auth residual is closed by exclusion, not by implementation. That disposition is preserved and is
not discarded.

**Current evidence.** The exclusion still holds in this tree.

- There is no `replayFreeTierRejectionDirect` and no `bufferedResponse` in the tree, and the
  upstream test file was not copied.
- `open-sse/utils/proxyFetch.js:1197` returns the proxied response unchanged, so every
  application status, 403 included, reaches the caller unchanged.
- The direct egress is reached only from the transport catch at
  `open-sse/utils/proxyFetch.js:1208`, after `strictProxy` fails hard at
  `open-sse/utils/proxyFetch.js:1203-1204` and after `noTransportReplay` and non-replayable
  bodies rethrow at `open-sse/utils/proxyFetch.js:1206`.
- The marker provenance is unchanged: `open-sse/utils/opencodeFingerprint.js:1-12` records that
  the free tier answers 403 `FreeTierError` unless the request declares OpenCode's own tools
  with their exact definitions, and `open-sse/executors/opencode.js:24` and `:314-320` record
  the same request-shape gate.

**Disposition: not applicable, by the established reason.** The complete relevant contract is
supported by a concrete product-scope reason, not by a path-name argument: the frozen hunk would
change the egress route after an application answer and would break the strict-proxy contract
that this fork treats as a control. This is not an absent subsystem with no established reason;
it is a deliberate exclusion with a recorded rationale, and it is confirmed present in the code.

**Smallest remaining verifiable unit and owner.** None. Any future change to this behaviour needs
a new egress-authority decision and a new authorisation; it is not a qualification gap and it
must not be closed by an account waiver.

---

## #5010 - Usage live mode toggle and animated counters

**Frozen pins.** Base `87a74e1bda3677193c6f71a7e2100c90311f0689`, head
`5fbca0f1568681a0c51cd87e9e7993745d082b47`, 4 paths. Pinned diff SHA-256 `acdf2311…`, 11926
bytes, byte-identical to the receipt in
[nov28-9router-existing-evidence-04.md](nov28-9router-existing-evidence-04.md).

**Frozen contract.** A new `src/shared/components/AnimatedNumber.js` that eases toward its target
over about 600 ms with a `snapAfter` threshold, honours `prefers-reduced-motion` and cancels its
animation frame on cleanup; `OverviewCards` renders its five cards through it with a cost snap of
0.005 and a token snap of 2000000; `UsageStats` adds a live-mode state that polls
`/api/usage/stats` every 2.5 s, skips while the document is hidden, catches up on a visibility
change, clears its interval and aborts its request on cleanup, and exposes an `aria-pressed` Live
toggle; `src/shared/components/index.js` exports the new component.

**Prior credit.** [open-prs-nov25-04.md](open-prs-nov25-04.md) line 140 classed the head as "not
applicable" because "usage live counter animation is dashboard presentation". That reason is a
presentation classification, not an established product-scope exclusion of the kind recorded for
#4988, and the newer
[2026-11-28-frozen-release-blockers.md](2026-11-28-frozen-release-blockers.md) row already
supersedes it, listing #5010 as REQUIRED qualification with the residual "SSE live overlay
exists; pause toggle and animation lifecycle undecided". The newer row governs, and the earlier
factual observation is confirmed below.

**Current evidence.**

- `src/shared/components/AnimatedNumber.js` does not exist.
- `src/shared/components/index.js` has no `AnimatedNumber` export.
- `src/app/(dashboard)/dashboard/usage/components/OverviewCards.js:35-55` renders its six cards
  through the local `StatCard` with plain formatted values. There is no `AnimatedNumber`, no
  `snapAfter` and no cost or token snap threshold.
- `src/shared/components/UsageStats.js` has no live-mode state, no interval, no `aria-pressed`
  control and no 2.5 s poll. It opens the event stream at
  `src/shared/components/UsageStats.js:216`, keeps a live overlay at
  `src/shared/components/UsageStats.js:132` and merges it at
  `src/shared/components/UsageStats.js:234-235`. That is a live overlay, not a toggle and not an
  animation lifecycle.

**Disposition: REQUIRED / unresolved.** The local SSE overlay covers the "counters move while
requests are in flight" goal but not the toggle that the frozen head adds and not the animation
lifecycle with its snap thresholds and reduced-motion handling. The frozen residual stands as
written.

**Smallest remaining verifiable unit and owner.** Two units, because the two halves of the frozen
head have different owners and different files. First, the animation half, owned by the Usage/UI
owner: `src/shared/components/AnimatedNumber.js` with its export in
`src/shared/components/index.js`, the `OverviewCards` wiring with the two snap thresholds, and
one offline fixture asserting the eased transition, the `snapAfter` skip, the reduced-motion
immediate render and the animation-frame cancellation on cleanup. Second, the toggle half, owned
by the `UsageStats.js` owner, because that file is recorded as another lane's file in
[2026-11-28-frozen-auth-packet-a.md](2026-11-28-frozen-auth-packet-a.md): the live-mode state,
the 2.5 s poll of `/api/usage/stats`, the hidden-document skip, the visibility catch-up, the
interval and abort cleanup, the `aria-pressed` toggle, and one offline fixture for that
lifecycle. The frozen blockers table also forbids replacing `QuotaTable` or reopening #1300 for
this slice.

---

## #5335 - Quota rows stacked on mobile

**Frozen pins.** Base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`, head
`6d04174b0e26de70f7e60a4fb0ea6b6e4f211eed`, 1 path
(`src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaTable.js`). No SHA receipt
was recorded for this head; the path count was confirmed against the pinned tree and the upstream
PR base and head still match these pins.

**Frozen contract.** A layout-only change to the quota rows: the row wraps on narrow viewports and
stays on one line from the small breakpoint; the name cell becomes flexible and carries an inline
percentage or "Unlimited" label plus a mobile-only hide button with the label
`Hide quota <name>`; the progress block moves to its own full-width row on mobile; the compact
progress bar grows on mobile; the desktop percentage and reset cell are hidden on mobile and a
mobile-only countdown and reset label is added in their place; the desktop hide button is hidden
on mobile.

**Prior credit.** The E12 row recorded "QuotaTable differs" and the frozen blockers row recorded
"QuotaTable differs; hide, unlimited, reset, narrow layout uncompared". No newer disposition for
this head exists. Both are preserved.

**Current evidence.**

- The local `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaTable.js` is 172
  lines on a different architecture: it renders a column set through the shared
  `src/shared/ui/components/DataTable.jsx` with `src/shared/ui/components/Pagination.jsx` and
  `src/shared/ui/components/IconButton.jsx`. The bespoke flex row that the frozen patch edits
  does not exist here, so the frozen diff has no local counterpart to apply to.
- The data contract is present. The hide action exists at
  `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaTable.js:50` and `:65` and
  renders at `:149` as an `IconButton` labelled `Hide quota <name>` with the `visibility_off`
  icon. The remaining percentage renders at `:105`. The reset column starts at `:113`.
- The narrow-layout contract is absent. The file contains no `sm:hidden`, no `hidden sm:inline`,
  no `flex-wrap`, no `order-last`, no mobile percentage label and no mobile countdown. The
  shared table scrolls horizontally on a narrow viewport instead, at
  `src/shared/ui/components/DataTable.jsx:77`, which is a `role="region"` with an `overflow-x-auto`
  container and a focusable scroll target.
- The upstream "Unlimited" wording is not in this table: the remaining cell uses the infinity sign
  for an open-ended quota and a credit tone for a credit balance, at
  `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaTable.js:79-105`. A sibling
  component, `src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaProgressBar.js:47`,
  does use the word "Unlimited", but it is not the table this head edits.

**Disposition: REQUIRED / unresolved.** The hide action, the remaining percentage and the reset
information are present in the local table, but not in the stacked narrow-viewport form the frozen
head defines, and the narrow-viewport contract itself is absent. The frozen residual is confirmed
rather than cleared.

**Smallest remaining verifiable unit and owner.** Usage/UI owner, which the frozen blockers table
records as #1300 for accepted UI with #1067 holding the carried remainder, under the explicit
constraint "do not replace QuotaTable or reopen #1300". One unit: a narrow-viewport presentation
for the provider quota rows that keeps the existing DS `DataTable` and its columns, and exposes
the remaining percentage, the reset or countdown, and the hide action in a stacked form below the
small breakpoint, plus one offline fixture asserting that narrow-layout row contract and the
unchanged desktop contract. The shared `DataTable` component must not be replaced to deliver it.

---

## Boundaries observed

- Product work on DurinDoor stayed on hold. This worker changed no source, test, fixture,
  configuration, census, gate setting, old report or public documentation file.
- No upstream intake, issue, comment, release or merge was created. The only upstream interaction
  was a read of the eight PR metadata records to confirm that the current base and head still
  match the stored pins, plus three fetches of pinned commits by exact SHA that wrote no ref.
- No provider, account, browser, service, deployment, push or host signal was used. The account
  waiver recorded elsewhere was not used to close any offline defect or proof gap in this report.
- The Review merge lock, the sign-in and provider claims, the accepted UI and the November 27
  freeze were preserved. No UI file was edited.
- No whole-head parity is claimed for any of the eight heads, and no hunk ledger was collapsed
  into a path-list classification. Each row states its own scoped slice, its evidence and its
  remaining gap.
