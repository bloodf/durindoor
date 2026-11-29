# Frozen unresolved evidence 04

Freeze: `2026-11-27T23:49:25.752045Z`. Upstream master/base: `5ae63d22847e07042e235b40e1d926b65e509013`. Local source reviewed at `8255c06d1a1f80fec484156c48e0e12e72551105` with a clean tracked checkout before this report. This is a source and existing-assertion comparison of three unresolved rows only. It does not qualify the product or declare parity complete.

## Dispositions

| Pinned PR | Disposition | Precise evidence and smallest remaining gap | Existing owner |
|---|---|---|---|
| [#5861](https://github.com/decolua/9router/pull/5861), `237d24e54766b6284a6457d03a1a7aa22f09026c` | unresolved | [Pinned comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...237d24e54766b6284a6457d03a1a7aa22f09026c) adds per-connection endpoint/model selection and warnings; local [probe, lines 6–10](../../../src/lib/providers/byteplusKeyProbe.js) preserves key validity, but [validation, lines 773–789](../../../src/app/api/providers/validate/route.js) and [connection test, lines 924–934](../../../src/app/api/providers/[id]/test/testUtils.js) use the provider URL/default model without warnings. [Existing assertions, lines 14–29](../../../tests/unit/port-upstream-5861-byteplus-plan-errors.test.js) drive validation only. Remaining proof needs both endpoint modes, selected/blank model handling and warning propagation through validation and connection testing. | Root planning, retained from the [primary report, lines 18 and 35](9router-freeze-pr-dispositions-0026-0050.md); no narrower implementation owner evidenced. |
| [#5853](https://github.com/decolua/9router/pull/5853), `ae976456cf116db36ba104839eb88446ea9f8c0c` | unresolved | [Pinned comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...ae976456cf116db36ba104839eb88446ea9f8c0c) includes reseller aliases, free/paid catalog collision precedence and passthrough roster collection. Local [suffix lookup, lines 1410–1414 and 1466–1471](../../../open-sse/providers/capabilities.js) is present; [the port test, lines 4–7](../../../tests/unit/port-5853-free-capabilities.test.js) asserts only `longcat-2.0:free` has 1,000,000 context. Remaining proof is a provider-scoped free/paid collision and catalog-only passthrough seat carried into advertised combo context, including the four upstream reseller aliases. | Root planning, retained from the [primary report, lines 22 and 35](9router-freeze-pr-dispositions-0026-0050.md); no narrower implementation owner evidenced. |
| [#5850](https://github.com/decolua/9router/pull/5850), `ff600ec3ef0fce1126c6b899ed7d455c1676b1d2` | unresolved | [Pinned comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...ff600ec3ef0fce1126c6b899ed7d455c1676b1d2) checks CLI flags before spawn and before stopping a managed proxy, and guards UI restarts by ownership/local URL. Local [start, lines 117–144 and 214–216](../../../src/lib/headroom/process.js) reuses external proxies but launches `--disable-kompress` without that help check; [existing assertions, lines 50–89](../../../tests/unit/port-5850-headroom-external-proxy.test.js) cover reuse, managed PID, startup race, early exit and the start route. Remaining proof is unsupported-flag rejection before spawn/stop and managed versus external restart/toggle behavior. | Root planning, retained from the [primary report, lines 25 and 35](9router-freeze-pr-dispositions-0026-0050.md); no narrower implementation owner evidenced. |

## Source and local comparison

The immutable GitHub compare API responses contained all 11, 5 and 5 changed-file patches respectively. Each response's last commit matched the requested head and its merge base matched the frozen master. No current PR diff, current upstream branch, or post-freeze source substituted for these pins. The historical [#5861 row, line 42](1073-nov26-night.md) and [#5853/#5850 rows, lines 9 and 12](1073-nov25-port-amprs-a.md) remain primary reports; their earlier port labels do not close the frozen unresolved rows.

### #5861

The pinned `open-sse/config/byteplus.js` defines standard and coding URLs, defaults missing/unknown modes to standard, trims a selected model and falls back when blank. Its executor and model-list route derive URLs from connection data. Add/Edit forms save the mode/model; validation and connection testing keep plan/model errors valid while returning warnings, which the forms display. The pinned test covers defaults, coding/standard selection, unknown mode, model trimming/fallback and auth classification.

Local [registry, line 23](../../../open-sse/providers/registry/byteplus.js) already uses the standard URL. That proves the default URL only. Local validation and connection testing both call `isByteplusKeyAccepted`, but their request bodies use `getDefaultModel` and their result objects do not return the upstream warning. The connection-test [response, lines 16–23](../../../src/app/api/providers/[id]/test/route.js) also omits `warning`.

The actual local <a href="../../../src/app/(dashboard)/dashboard/providers/[id]/AddApiKeyModal.js">AddApiKeyModal.js, lines 148–179</a> builds provider-specific data without a BytePlus mode/model branch. The [EditConnectionModal.js, lines 168–215](../../../src/shared/components/EditConnectionModal.js) has other provider-specific branches but no BytePlus selection branch. This is a comparison of the existing forms and request consumers, not an inference from the missing upstream config filename. The validation test asserts `valid: true` for AccessDenied/InvalidSubscription/ModelNotOpen and `valid: false` for authentication failures; it asserts neither URL/model selection nor warnings and does not call the connection-test route.

### #5853

The exact pin is now available, replacing the primary report's missing-source limitation. In `src/lib/modelCatalog/sync.js`, upstream adds `kilocode`, `kilo-gateway`, `nous` and `particle-ai` aliases to OpenRouter. `build` retains full IDs, gives the free record precedence in a normalized collision and prefers exact lookup. `collectEntries(catalog)` adds models absent from static lists for passthrough providers. Its tests assert Nemotron's static free lookup, catalog overlays for Ernie/Nemotron and the paid/free collision yielding a 1,000,000-token free entry. The older `7069a0cc4f975f11e7a729447caa2f48e6886680` report is insufficient for that whole contract.

Local [combo aggregation, lines 1182–1213](../../../open-sse/providers/capabilities.js) resolves member limits and takes the minimum known context. [Model publication, lines 496–512](../../../src/shared/models/modelListCore.js) consumes that aggregation. [Existing combo assertions, lines 103–110](../../../tests/unit/combo-capabilities.test.js) expect 262,144 for a mixed MiMo/Kimi combo, so generic aggregation has assertion coverage. It does not prove a catalog-only free reseller seat reaches publication.

Local catalog behavior lives in [modelCatalogSources.js, lines 351–355](../../../src/shared/models/modelCatalogSources.js), which resolves OpenRouter's live roster, and [modelAutoSync/catalog.js, lines 243–245 and 285](../../../src/lib/modelAutoSync/catalog.js), which materializes limits. [Auto-sync assertions, lines 214–284](../../../tests/unit/model-auto-sync-catalog.test.js) cover provider-scoped enrichment and alias isolation. These are real local alternatives to inspect, rather than treating the missing upstream `sync.js` path as non-applicability. Equivalence for the pinned reseller aliases, free/paid collision and non-static passthrough seats remains unproved by the assertions reviewed.

### #5850

Upstream `validateProxyOptions` runs `headroom proxy --help`, rejects unsupported flags with `UNSUPPORTED_PROXY_OPTION`, and validates a managed restart before sending SIGTERM. Its start/restart routes pass the configured URL and map that error to HTTP 400. Its UI only restarts a running proxy when a managed PID and local URL are present, and distinguishes managed/external status text. Its tests cover unsupported flags, supported arguments and preserving a managed process when new flags are unsupported.

Local [start route, lines 35–48](../../../src/app/api/headroom/start/route.js) enforces loopback and passes the URL into startup. The process manager checks external health before finding a binary and rechecks after early exit. It still spawns the disable flag directly. A log-tail diagnostic after an early exit is a different failure boundary from rejecting before spawn or before stopping an existing process.

The actual local <a href="../../../src/app/(dashboard)/dashboard/token-saver/TokenSaverClient.jsx">TokenSaverClient.jsx, lines 487–500 and 517–520</a> computes managed ownership and limits Stop to a managed proxy; its running label remains generic. The local process module has no `restartHeadroomProxy` and the token-saver UI has no upstream extras restart handler. That difference leaves the restart/flag contract unresolved; absence of the upstream restart route alone does not justify exclusion. The existing five-case port test does not assert a help probe, supported/unsupported options, restart preservation, or toggle ownership behavior.

## Ownership and validation limits

The primary report assigns unresolved rows to root planning at line 35. Existing coordinator claims are #1072/#1073; no row-specific implementation claim for these residuals was identified. Those claims remain with their existing owners. This report creates no replacement implementation, issue or unit, and does not transfer a row to a lane based on its title or filenames.

Only source and existing assertions were inspected. Tests were not executed, dependencies were not installed, and no provider, browser, e2e, full-unit, production or host operation was performed. The documentation check below is the only executable acceptance gate for this report.

Documentation check passed with exit 0 and output `Documentation integrity checks passed.` The command was `timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- '<payload>'`, with this exact payload:

```sh
umask 077
p=$(mktemp -d /var/tmp/dd-stream-boundary.XXXXXXXX) || exit 1
trap 'rm -rf -- "$p"' EXIT
mkdir -p "$p/home" "$p/data" "$p/tmp" "$p/cache" || exit 1
env -i PATH="$PATH" HOME="$p/home" DATA_DIR="$p/data" TMPDIR="$p/tmp" XDG_CACHE_HOME="$p/cache" LANG=C.UTF-8 CI=true timeout 300 node scripts/check-docs.mjs
```

All 25 local links resolved to tracked files. No failure baseline changed. No runtime test result is claimed.
