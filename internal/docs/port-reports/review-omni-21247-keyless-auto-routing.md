# Review: OmniRoute PR #21247 keyless auto-routing readiness

Upstream PR: [cheaper-inference/OmniRoute#21247](https://github.com/cheaper-inference/OmniRoute/pull/21247), `fix(sse): require readiness for keyless auto routing (#19385)`, merged as `8255219c9406b96b2d59a285dc1472b15023d3f7` (head `bfd1ec42a23538c48cce1dc86f6cf3570aec832a`).

Ledger rows under review (from [2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md), read only, not edited):

| Row | Commit | Title in ledger | Status in ledger |
| --- | --- | --- | --- |
| C072 | `e461e4115ed1d9f6b442ced60351b5b7deffabea` | fix(sse): require readiness for keyless auto routing (#19385) | Unrecorded at this head; review required |
| C123 | `8255219c9406b96b2d59a285dc1472b15023d3f7` | Merge PR #21247 | Unrecorded at this head; review required |

Upstream was read read-only at those two SHAs with `gh api repos/cheaper-inference/OmniRoute/commits/<sha>`. No upstream branch head was used, and nothing upstream was opened, commented on or modified.

Related #21247 rows already carried in the ledger (`C075`, `C085`, `C092`, `C100`, `C104`) were not re-read in this review and are not dispositioned here.

Scope notes:

- C123 is the merge commit. Its source-file delta matches C072 except for two points: the Chromium helper resolves its Playwright registry differently, and the UncloseAI retired row is inlined in `freeModelCatalog.data.ts` instead of `RETIRED_KEYLESS_OFFERS`. Both are recorded below.
- C123 also carries test-only hunks (`tests/unit/**`). They were **not** compared line by line; they exercise the gate and catalog behaviour analysed here.
- Docs and changelog hunks (`.env.example`, `docs/reference/ENVIRONMENT.md`, `changelog.d/fixes/19385-*.md`) are recorded as missing locally; they are documentation, not behaviour.

## Dispositions

### C072 `e461e4115ed1` — needs implementation (narrow)

Mixed hunk set. Per hunk:

| Upstream hunk | Disposition | Local evidence read |
| --- | --- | --- |
| UncloseAI `authType` optional → apikey; notice text; retired-offer rows | **Already present** | `open-sse/providers/registry/uncloseai.js:11-16` (notice "Use an existing UncloseAI API key…", `category: "apikey"`); no `noAuth`/`autoComboNoAuth` field in that entry (lines 1-25). `open-sse/config/freeModelCatalog.data.js:467-469` (three uncloseai rows, `freeType: "discontinued"`). Test: `tests/unit/port-omniroute-uncloseai-retired.test.js:7-21`. |
| Remove UncloseAI from `NOAUTH_PROVIDERS` | **Already present** | `open-sse/config/providers.js:16-30` admits only registry entries with `autoComboNoAuth === true`; uncloseai carries none. |
| Retired keyless row for `turboderp/Qwen3.8-27B-exl3` (`RETIRED_KEYLESS_OFFERS`) | **Deliberate divergence** (local roster differs) | Local catalog lists different uncloseai ids (`adamo1139/Hermes-3-…`, `qwen3.6:27b`, `gemma4:31b`; `freeModelCatalog.data.js:467-469`). `turboderp/Qwen3.8-27B-exl3` appears nowhere outside `internal/docs`. No routing effect, because the id is not in the local registry. |
| Readiness gate: `BROWSER_BACKED_NOAUTH_PROVIDER_IDS` (`emulatedNoAuthAllowlist.ts`), `PROBE_REQUIRED` (`noAuthReadiness.ts`), `virtualFactory.ts` candidate filter | **Deliberate divergence** | Local has no `open-sse/services/autoCombo/noAuthReadiness.*` or `emulatedNoAuthAllowlist.*`; `open-sse/services/autoCombo/` contains only `combosOnlyFilter.js`. No `browserBacked` flag exists in `open-sse` or `src`. Local no-auth admission is `open-sse/config/providers.js:16-30`. The only host-runtime gate is Devin, deleted from the catalog at `src/sse/services/model.js:508-511`. |
| DuckDuckGo as a browser-backed candidate | **Deliberate divergence** | `open-sse/providers/registry/duckduckgo-web.js:14-15` (`noAuth`, `autoComboNoAuth: true`). `open-sse/executors/duckduckgo-web.js:1-12` extends `WebSessionExecutor` and imports no Playwright or Chromium module. The upstream prerequisite does not exist for this executor. |
| Cloudflare Playground not admitted to auto pool | **Already present** (not a candidate) | `open-sse/providers/registry/cloudflare-playground.js:14-17` has `noAuth: true` and no `autoComboNoAuth`, so `open-sse/config/providers.js:17` excludes it. |
| `CLOUDFLARE_PLAYGROUND_CHROME_PATH` fallback and `importPlaywright` helper (`open-sse/utils/playwrightChromium.ts`) | **Missing** (direct route only) | `open-sse/executors/cloudflare-playground.js:99-100` launches `chromium.launch({ headless: true, args: […] })` with no executable override. No `CLOUDFLARE_PLAYGROUND_CHROME_PATH` string exists in the worktree outside `internal/docs`. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` override and `resolveChromiumOverride` in `browserPool` | **Missing** | `open-sse/services/browserPool.js:214` and `:226` use only `options.executablePath`; no environment fallback. No `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` or `resolveChromiumOverride` anywhere in the worktree outside `internal/docs`. |
| Boot-time `registerNoAuthAutoRoutingReadiness` awaited in `src/instrumentation-node.ts` | **Deliberate divergence** | Local readiness is synchronous per catalog build at `src/sse/services/model.js:508-511`; no boot registration exists. |

Why "needs implementation" and not "missing": the UncloseAI half is already present; the readiness gate itself does not match a local failure mode (see the divergence rows); only the executable-path override and its startup check are absent, and they are reachable only through the direct `cloudflare-playground/…` route, not through `auto/*`.

### C123 `8255219c9406` — needs implementation (narrow), same source delta as C072

- Source hunks are the same set as C072, with the two differences noted in Scope notes. Dispositions are unchanged: UncloseAI retirement and API-key category **already present**; browser readiness gate **deliberate divergence**; Chromium environment override **missing**.
- Inline retired row (`open-sse/config/freeModelCatalog.data.ts` in upstream C123, `turboderp/Qwen3.8-27B-exl3`, `freeType: "discontinued"`) is **deliberate divergence** for the same roster reason as C072.
- Test-only hunks (`tests/unit/**`, for example `noauth-autocombo-exclude-7622`, `noauth-autocombo-hidden-7620`, `noauth-autocombo-lockout-7623`, `webpack-create-require-warning`, `repro-6557-noauth-connection-disable-ignored`): **not reviewed** line by line. They assert behaviour of the divergent gate; they are not applicable locally without that gate.

## What a later implementation unit would have to build

Only if the owner decides that a host-local browser prerequisite must gate `auto/*`:

1. Give browser-backed no-auth providers an explicit flag and a boot-time executable probe that fails closed, read from memory per request, keeping direct `<alias>/<model>` routes unchanged (see `open-sse/config/providers.js:16-30` for the admission point).
2. Honour `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` in `open-sse/services/browserPool.js:214-226` and `CLOUDFLARE_PLAYGROUND_CHROME_PATH` in `open-sse/executors/cloudflare-playground.js:99-100`, with a shared helper for the Playwright import and error message.

Nothing above is required for the local `auto/*` behaviour that exists today; no local candidate is browser-backed.

## Concerns

- The UncloseAI turboderp row is absent from the local catalog. This review did not establish whether that was a deliberate roster decision; the prior port record `internal/docs/port-reports/1073-nov26-night-ports.md` describes the retirement without listing that id. Treat the divergence label as provisional until the owner confirms.
- Prior verification in [omni-keyless-auto-verification.md](omni-keyless-auto-verification.md) reached the same conclusion on the readiness gate (no port recommended). This review re-read the cited locations rather than relying on that report.
- The Chromium override variables are a host-configuration feature, not a routing defect. Its absence is a missing capability, not a regression.
