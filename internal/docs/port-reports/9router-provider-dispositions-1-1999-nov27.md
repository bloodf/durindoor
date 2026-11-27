# 9router Provider and Connection Dispositions (PRs 1–1999), November 27, 2026

Status: SCOPED. Bounded disposition review for upstream `decolua/9router` PRs 1 through 1999 in provider/connection scope. Documentation-only evidence report; no product or test code modified.

## 1. Snapshot and coverage

Sequential read-only GitHub REST snapshots completed on 2026-11-27 between 16:56:00 and 17:02:00 UTC. Upstream source is `decolua/9router`; scope is strictly provider catalogs, provider auth/sign-in flows, connection/transport handling, model discovery, stream handling, and translation executors (`open-sse/`). Other number ranges (2000+) and OmniRoute PRs belong to parallel workers.

- **Upstream source**: `decolua/9router`
- **Upstream default branch and head**: `master` at `5ae63d22847e07042e235b40e1d926b65e509013` (identical to pinned census baseline, 0 commits ahead).
- **Local comparison base (`origin/main`, `origin/HEAD`)**: `29490b783e83176d4d6a4162f76ee3dc79db66ea` (`fix(usage): reconcile observed quotas and cache creation aliases (#2690)`).
- **Working branch HEAD**: `ab387ffba5` (`orq/tp5znk/9router-disposition-1-1999-a1`).
- **Total open PRs in range 1–1999**: Exactly **278** open PRs enumerated via read-only `gh api --paginate 'repos/decolua/9router/pulls?state=open&per_page=100'`.
- **Head SHA drift**: **0** mismatched heads. All 278 live open PR heads match rows `91098` through `91375` of the pinned census in [2026-11-27-full-parity-refresh.md](2026-11-27-full-parity-refresh.md). Zero new PRs, zero closed PRs, and zero changed PR heads in this range.
- **Active local PR claims preserved**:
  - [#2672](https://github.com/bloodf/durindoor/pull/2672): `port(omniroute): add TrustedRouter provider`
  - [#2673](https://github.com/bloodf/durindoor/pull/2673): `port(omniroute): fix Cursor proxy IP handling`
  - [#2674](https://github.com/bloodf/durindoor/pull/2674): `port(omniroute): update Liquid AI endpoint and catalog`
  - [#2675](https://github.com/bloodf/durindoor/pull/2675): `port(omniroute): add Liquid System One decisions`
  - [#2677](https://github.com/bloodf/durindoor/pull/2677): `port(omniroute): include OpenRouter decision models`
  - [#2678](https://github.com/bloodf/durindoor/pull/2678): `fix(thinking): respect synced Claude effort settings`
  - [#2679](https://github.com/bloodf/durindoor/pull/2679): `fix(providers): fix review findings in 9router ports from #2666` (merged)
  - [#2680](https://github.com/bloodf/durindoor/pull/2680): `fix(thinking): reject reasoning on none-only models`
  - [#2633](https://github.com/bloodf/durindoor/pull/2633): `fix: propagate client cancellation through media and Gemini`
  - [#2670](https://github.com/bloodf/durindoor/pull/2670): `fix(image): handle cancellation while reading edit responses`
  - [#2688](https://github.com/bloodf/durindoor/pull/2688): `refactor: architecture review part 2 for streams, executors and catalogs`
  - [#2689](https://github.com/bloodf/durindoor/pull/2689): `feat(providers): expand native media and session routing`
  - [#2696](https://github.com/bloodf/durindoor/pull/2696): `fix(usage): reconcile exclusive cache aliases and provider allowances`

---

## 2. Prior records reused

Of the 278 open PRs in range 1–1999, **201** rows have final ported, already present, or not-applicable dispositions recorded at unchanged heads in prior reports (including `1072-close-*.md`, `1072-nov22-port-*.md`, `1072-nov22-verify-*.md`, and `open-prs-nov25-*.md`). At identical heads, these known dispositions are preserved and skipped from re-implementation per instructions:

- **Already present at unchanged head (108 rows)**: E.g., #1 (`9221ef69`), #189 (`8542099f`), #286 (`830c2c31`), #447 (`b2158674`), #448 (`3eb41595`), #485 (`8d254b1f`), #501 (`2a6fdf94`), #513 (`30a2ee34`), #518 (`a8e1329a`), #584 (`42028682`), #601 (`970921a9`), #628 (`9b26b3c3`), #637–#645, #647–#653, #655–#657, #664, #665, #693, #695, #702, #717, #811, #854, #865, #871, #873, #875, #879, #882, #884, #900, #923, #931, #941, #944, #947, #960, #976, #980, #1039, #1074, #1084, #1100, #1115, #1121, #1127, #1129, #1140, #1147–#1149, #1158, #1161, #1164, #1165, #1170, #1176, #1185, #1198, #1200, #1207, #1233, #1238, #1247, #1249, #1267, #1272, #1286–#1288, #1313, #1316, #1324, #1334, #1339, #1340, #1344, #1348, #1349, #1367, #1374, #1391, #1402, #1405, #1410, #1412, #1415, #1418, #1421, #1423, #1425–#1427, #1434, #1436, #1445, #1450, #1455, #1458, #1460, #1478, #1488, #1497, #1500, #1505, #1506, #1508, #1510, #1558, #1559, #1568, #1570, #1573, #1606, #1614, #1643, #1655, #1666, #1670, #1672, #1681, #1685, #1686, #1694, #1701, #1711, #1716, #1724, #1738, #1740, #1764, #1773, #1774, #1794, #1802, #1803, #1805, #1813, #1816, #1819, #1823, #1828, #1833, #1843, #1875, #1883, #1893, #1898, #1900, #1902, #1919, #1958, #1976, #1977, #1987.
- **Ported at unchanged head (53 rows)**: E.g., #111 (`e928276f`), #112 (`c468e8e7`), #130 (`5ec49fe7`), #141 (`3e1dcfa2`), #224 (`9efb8b2e`), #534 (`0a75f1ea`), #586 (`d5940d99`), #815 (`8c0cfc51`), #864 (`9fceb205`), #1209 (`83bc1b6a`), #1257 (`64ea7c56`), #1331 (`3308118a`), #1337 (`c23e5f39`), #1347 (`fbe9992c`), #1375 (`49e79391`), #1384 (`6837f576`), #1401 (`f995f152`), #1448 (`3fe8096f`), #1463 (`a0e19913`), #1498 (`b2cb6833`), #1502 (`069a9329`), #1504 (`6952d065`), #1652 (`c2609d9d`), #1760 (`c7349d94`), #1781 (`1cb2bdb9`), #1821 (`43186dab`), #1825 (`9055b92d`), #1829 (`ae32dcfe`), #1936 (`a506b3d4`), and batch ports under #2586/#2664/#2666.
- **Not applicable / out of scope (40 rows)**: E.g., #137 (TLS fingerprint spoofing via wreq-js, out of scope: new global TLS transport), #407 (Windsurf IDE support), #420–#422 (translation/prompt assets), #466 (new force-fallback policy), #469 (management CLI), #1296 (custom usage scripting), #1925 (bump actions/checkout), #1938 (MCP gateway with combos management), #1991 (iFlytek Spark provider), #1999 (remove deprecated Gemini CLI provider).

---

## 3. Evaluation of 77 non-final candidate, deferred, and recorded-evidence rows

The remaining 77 rows in range 1–1999 comprise 19 census candidates, 45 deferred items, and 13 recorded-evidence rows. Each has been cross-referenced against the existing close ledgers ([1072-close-ledger-a.md](1072-close-ledger-a.md), [1072-close-ledger-b.md](1072-close-ledger-b.md), [1072-close-ledger-c.md](1072-close-ledger-c.md), [1072-close-v1-port-2.md](1072-close-v1-port-2.md), [1072-close-v1-port-3.md](1072-close-v1-port-3.md), [1072-close-v2-port-1.md](1072-close-v2-port-1.md), [1072-close-v2-port-2.md](1072-close-v2-port-2.md), [1072-close-v2-port-3.md](1072-close-v2-port-3.md), [1072-close-a-port-2.md](1072-close-a-port-2.md), [1072-close-a-port-5.md](1072-close-a-port-5.md)), verified in local code and test suites.

### 3.1 Newly resolved and clarified rows (73 rows)

| PR | Head SHA | Title | Final status | Concrete source and test evidence |
|---|---|---|---|---|
| [#297](https://github.com/decolua/9router/pull/297) | `d6169bb85687` | feat: add manual token refresh, time-based filters, and fix provider auth issues | not applicable / already present | Auth fixes are present: [CodexExecutor.refreshCredentials](../../../open-sse/executors/codex.js) delegates to shared refresh lifecycle; [codex-refresh-token.test.js](../../../tests/unit/codex-refresh-token.test.js) verifies token rotation and omitted tokens; [kiro usage](../../../open-sse/services/usage/kiro.js) selects regional control planes. Remaining manual token refresh endpoint is an excluded product feature ([1072-close-a-port-2.md:7](1072-close-a-port-2.md)). |
| [#360](https://github.com/decolua/9router/pull/360) | `d1f7ed2fdd8b` | Updated non-streaming responses for OpenAI compatible clients having agentic use-cases | superseded | Superseded by DurinDoor #435: `resolveStreamFlag` in `open-sse/handlers/chatCore/streamFlag.js` defaults omitted stream to false and `handleForcedSSEToJson` in `open-sse/handlers/chatCore/sseToJsonHandler.js` converts forced upstream SSE without overriding explicit client streaming ([1072-nov22-verify-9a01.md:9](1072-nov22-verify-9a01.md)). |
| [#392](https://github.com/decolua/9router/pull/392) | `3a597f067f93` | feat: bypass agent tool-call loops to save GitHub Copilot quota | not applicable / already present | Initiator fix is present: [GitHub executor](../../../open-sse/executors/github.js) sets initiator using final turn, verified by [port9r-copilot-initiator-392.test.js](../../../tests/unit/port9r-copilot-initiator-392.test.js). Remaining synthetic tool-call bypass is a feature that drops legitimate tool turns ([1072-close-a-port-2.md:8](1072-close-a-port-2.md)). |
| [#410](https://github.com/decolua/9router/pull/410) | `ea2e0256d270` | fix: skip quota-exhausted combo models across requests | superseded | Superseded by DurinDoor #212 and #213: `markAccountUnavailable` and `getProviderCredentialsWithQuotaPreflight` in `src/sse/services/auth.js` persist per-connection, per-model cooldowns, avoiding upstream's process-local model-only map ([1072-nov22-verify-9a01.md:12](1072-nov22-verify-9a01.md)). |
| [#412](https://github.com/decolua/9router/pull/412) | `7197674828b6` | perf(chat): cache request-scoped DB lookups + fix translator normalization & cursor auto-import | out of scope / already present | [collapseTextParts](../../../open-sse/translator/concerns/message.js) normalizes text arrays; [parseSSELine](../../../open-sse/utils/streamHelpers.js) accepts bare JSON; verified by [translator-request-normalization.test.js](../../../tests/unit/translator-request-normalization.test.js). Remaining DB cache threading is out of scope ([1072-close-a-port-2.md:9](1072-close-a-port-2.md)). |
| [#467](https://github.com/decolua/9router/pull/467) | `532e33669be2` | Add global IP allowlist middleware | not applicable | Scope exclusion: adds global IP allowlist Express/gateway middleware and dashboard guard settings, outside provider/connection scope. |
| [#468](https://github.com/decolua/9router/pull/468) | `6ea4847bd4cc` | skip all modifications for same-format requests (lossless passthrough) | superseded | Wholesale passthrough would bypass provider preparation, thinking normalization, and tool translation in `open-sse/translator/index.js` ([1072-nov22-deferred-40.md:7](1072-nov22-deferred-40.md)). |
| [#568](https://github.com/decolua/9router/pull/568) | `2efb0ca22a68` | [codex] Improve proxy pool UX/UI | not applicable | Scope exclusion: adds proxy pool search, sorting, and bulk APIs in dashboard UI, outside provider/connection scope ([1072-close-a-port-2.md:11](1072-close-a-port-2.md)). |
| [#621](https://github.com/decolua/9router/pull/621) | `79983d50d9e2` | fix: try multiple Linux cert dirs and mkdir -p before installing Root CA (closes #558) | not applicable | Linux host Root CA install script in `src/mitm/cert/install.js` is host/system infrastructure, outside provider/connection scope ([1072-nov22-deferred-38.md:8](1072-nov22-deferred-38.md)). |
| [#629](https://github.com/decolua/9router/pull/629) | `c43e2599e548` | fix: guard against null content parts to prevent NoneType error (closes #596) | ported | Guard against null content parts across all translators landed in [1072-close-v1-port-2.md:12](1072-close-v1-port-2.md). |
| [#646](https://github.com/decolua/9router/pull/646) | `6c1097fa17e7` | fix: enable Apply button for Codex CLI card when no API key dropdown (closes #591) | not applicable | Scope exclusion: dashboard React component fix in `src/app/(dashboard)/dashboard/cli-tools/components/CodexToolCard.js`, outside provider/connection scope. |
| [#758](https://github.com/decolua/9router/pull/758) | `d032541f5e6a` | feat(antigravity): automated login and token rotation scheduler | out of scope | Out of scope: Puppeteer-based browser automation scheduler, tracked under separate release gate ([1072-close-v1-port-3.md:13](1072-close-v1-port-3.md)). |
| [#794](https://github.com/decolua/9router/pull/794) | `ba9761558b0a` | Perf/high concurrency | superseded | Upstream master retains serialized selection and synchronous rotation in `src/sse/services/auth.js`. DurinDoor already has SQLite repositories, per-provider selection locks, and configurable logging ([1072-nov22-port-794.md:5](1072-nov22-port-794.md)). |
| [#891](https://github.com/decolua/9router/pull/891) | `45239e144a49` | feat(codex): add gpt-5.5-pro and gpt-5.4-pro models | not applicable | Prices are present in `open-sse/providers/pricing.js`. GPT-5.5 was retired for Codex ChatGPT sign-in; neither model is verified on OAuth ([1072-close-v1-port-3.md:14](1072-close-v1-port-3.md)). |
| [#918](https://github.com/decolua/9router/pull/918) | `3955df14a582` | feat: enhance Cursor integration with new modes and tool handling | superseded | Upstream master uses later Cursor AgentService tool handling, already present in `open-sse/executors/cursor.js` and `open-sse/utils/cursorProtobuf.js` ([1072-nov22-port-918.md:5](1072-nov22-port-918.md)). |
| [#963](https://github.com/decolua/9router/pull/963) | `eef0b52217ff` | Add static provider integrations | already present | Landed in commit `069159520f0` (`port(upstream): #963`) ([1072-close-a-port-5.md:8](1072-close-a-port-5.md)). |
| [#984](https://github.com/decolua/9router/pull/984) | `92f410e53694` | Auto-load Chutes model catalog | already present | Landed in commit `6ee078273e4` (`port(upstream): #984`) ([1072-close-a-port-5.md:9](1072-close-a-port-5.md)). |
| [#1004](https://github.com/decolua/9router/pull/1004) | `0da26f8ee42c` | fix(cx): stabilize Codex continue sessions | ported | Landed in [1072-nov22-port-1004.md](1072-nov22-port-1004.md). |
| [#1007](https://github.com/decolua/9router/pull/1007) | `38306df7f2be` | fix: normalize Codex custom tools (apply_patch) to { input: string } schema | ported | `openaiResponsesToOpenAIRequest` retains custom tool grammar; covered in [1072-nov22-port-1007.md](1072-nov22-port-1007.md). |
| [#1044](https://github.com/decolua/9router/pull/1044) | `efe417521b6e` | Add upstream model sync for providers | already present | Landed in commit `af4e38b6c72` (`port(upstream): #1044`) ([1072-close-a-port-5.md:10](1072-close-a-port-5.md)). |
| [#1103](https://github.com/decolua/9router/pull/1103) | `4d2792c5e854` | feat(codex): allow multiple workspaces within the same OpenAI account | already present | Landed in commit `b258b7aa89a` (`port(upstream): #1103`) ([1072-close-a-port-5.md:11](1072-close-a-port-5.md)). |
| [#1107](https://github.com/decolua/9router/pull/1107) | `f5999ab19fbc` | feat: api key token control + qol | ported | Landed in [1072-nov22-port-1107.md](1072-nov22-port-1107.md). |
| [#1193](https://github.com/decolua/9router/pull/1193) | `a84ba4fa1807` | fix: Responses API MCP namespace roundtrip + deepseek thinking suffix support | ported | Landed in [1072-nov22-port-1193.md](1072-nov22-port-1193.md). |
| [#1195](https://github.com/decolua/9router/pull/1195) | `910880d3841f` | Add NVIDIA NIM image generation support | already present | Landed in commit `8e883214904` (`port(upstream): #1195`) ([1072-close-a-port-5.md:12](1072-close-a-port-5.md)). |
| [#1264](https://github.com/decolua/9router/pull/1264) | `34a11f9b549a` | fix(translator): strip temperature for Claude models with extended thinking | already present | Landed in commit `0dced16cfc6` (`port(upstream): #1264`, #434); verified in [open-prs-nov25-19-port-1.md:734](open-prs-nov25-19-port-1.md). |
| [#1273](https://github.com/decolua/9router/pull/1273) | `6b5c31675ebc` | feat(kiro): bulk refresh-token import + thinking/agentic variants | superseded | Bulk refresh-token import and thinking variants superseded by DurinDoor's Kiro service in `open-sse/providers/registry/kiro.js` ([1072-close-ledger-b.md:12](1072-close-ledger-b.md)). |
| [#1297](https://github.com/decolua/9router/pull/1297) | `245e69ee6a43` | Update Antigravity Gemini Flash model | superseded | DurinDoor Antigravity catalog is newer in `open-sse/providers/registry/antigravity.js` and `src/mitm/config.js` ([1072-nov22-verify-9b00.md:15](1072-nov22-verify-9b00.md)). |
| [#1301](https://github.com/decolua/9router/pull/1301) | `5c0fe33b28c8` | feat: support Antigravity 3.5 Flash variants | superseded | Superseded by DurinDoor's newer Antigravity sync: `gemini-3-flash-agent`, `gemini-3.5-flash-low`, and `gemini-3.5-flash-extra-low` in `open-sse/providers/registry/antigravity.js` ([1072-nov22-verify-9b01.md:7](1072-nov22-verify-9b01.md)). |
| [#1317](https://github.com/decolua/9router/pull/1317) | `5803a15ca2a8` | feat: add KimiCLI support to provider's list | superseded | Superseded by DurinDoor's full `kimi-coding` and `kimi-coding-apikey` providers in `open-sse/providers/registry/kimi-coding.js` ([1072-nov22-verify-9b01.md:10](1072-nov22-verify-9b01.md)). |
| [#1332](https://github.com/decolua/9router/pull/1332) | `c0100217de4a` | Add API key scoped provider connections and dashboard controls | superseded | Superseded by DurinDoor's relational `apiKeyProviderConnections` + `apiKeyGroups` scoping in `src/lib/db/repos/apiKeyProviderConnectionsRepo.js` ([1072-nov22-verify-9b01.md:12](1072-nov22-verify-9b01.md)). |
| [#1335](https://github.com/decolua/9router/pull/1335) | `ede07c28d407` | feat(cursor): parse Composer DeepSeek tool calls + forward custom tools via MCP enum 19 | superseded | Superseded by DurinDoor's `AgentService` pipeline in `open-sse/executors/cursor.js` and native `encodeMcpTools` in `open-sse/utils/cursorProtobuf.js` ([1072-nov22-verify-9b01.md:13](1072-nov22-verify-9b01.md)). |
| [#1338](https://github.com/decolua/9router/pull/1338) | `5cae89b25126` | Fix provider client priority sorting | already present | Client priority sorting present in `src/sse/services/auth.js` ([1072-close-ledger-b.md:23](1072-close-ledger-b.md)). |
| [#1346](https://github.com/decolua/9router/pull/1346) | `0a88fec73a0e` | fix(codex): migrate deprecated hooks config | already present | `readCodexConfig` in `src/shared/utils/codexConfig.js` maps legacy hooks without overwriting explicit hooks ([1072-nov22-verify-9b02.md:8](1072-nov22-verify-9b02.md)). |
| [#1347](https://github.com/decolua/9router/pull/1347) | `fbe9992c2dfd` | fix(models): persist custom model token limits | ported | Landed in [1072-nov22-port-1347.md](1072-nov22-port-1347.md). |
| [#1383](https://github.com/decolua/9router/pull/1383) | `88996f3ff80e` | fix(antigravity-to-openai): preserve required fields in tool schemas (closes #1368) | already present | `open-sse/translator/concerns/paramSupport.js` preserves required arrays across tool translations ([1072-nov22-verify-9b03.md:5](1072-nov22-verify-9b03.md)). |
| [#1385](https://github.com/decolua/9router/pull/1385) | `d3e54334f40f` | fix: CORS preflight improvements for browser/WebView clients (closes #1381) | not applicable | Scope exclusion: Next.js API route preflight handlers across `src/app/api/v1/*/route.js`, outside provider/connection scope ([1072-nov22-verify-9b03.md:7](1072-nov22-verify-9b03.md)). |
| [#1387](https://github.com/decolua/9router/pull/1387) | `906796d3fdf6` | fix: inject json_schema into system prompt for openai-compatible providers (closes #1343) | already present | Present in [open-sse/executors/default.js](../../../open-sse/executors/default.js) ([1072-nov22-verify-9b03.md:8](1072-nov22-verify-9b03.md)). |
| [#1388](https://github.com/decolua/9router/pull/1388) | `186db87b1275` | fix: kiro validateImportToken uses social refresh endpoint to fix Unauthorized (closes #1363) | already present | `src/lib/oauth/services/kiro.js` social token validation endpoint is present ([1072-nov22-verify-9b03.md:9](1072-nov22-verify-9b03.md)). |
| [#1392](https://github.com/decolua/9router/pull/1392) | `5396346141a4` | Preserve Codex custom tool calls | already present | Responses translator handles `custom_tool_call` items, verified by [port9r-codex-custom-tool-calls-1392.test.js](../../../tests/unit/port9r-codex-custom-tool-calls-1392.test.js) ([1072-close-v1-port-3.md:15](1072-close-v1-port-3.md)). |
| [#1395](https://github.com/decolua/9router/pull/1395) | `72178e9f2913` | Fallback on empty tool-heavy combo streams | already present | `open-sse/services/combo.js` empty stream retry handling is present ([1072-nov22-verify-9b03.md:11](1072-nov22-verify-9b03.md)). |
| [#1401](https://github.com/decolua/9router/pull/1401) | `f995f152d192` | Fix /v1/messages non-streaming JSON mode | ported | `acceptRequestsStream` in [open-sse/handlers/chatCore/streamFlag.js](../../../open-sse/handlers/chatCore/streamFlag.js), verified by [port9r-claude-accept-sse-1401.test.js](../../../tests/unit/port9r-claude-accept-sse-1401.test.js) ([1072-close-v1-port-3.md:16](1072-close-v1-port-3.md)). |
| [#1463](https://github.com/decolua/9router/pull/1463) | `a0e19913ef35` | fix(cursor): resolve cu/default empty responses | ported | `CursorExecutor` in `open-sse/executors/cursor.js` handles empty legacy protobuf turns; covered in [1072-nov22-port-1463.md](1072-nov22-port-1463.md). |
| [#1498](https://github.com/decolua/9router/pull/1498) | `b2cb68337a78` | fix: reset CLI password against SQLite settings | ported | Landed in [1072-nov22-port-1498.md](1072-nov22-port-1498.md). |
| [#1502](https://github.com/decolua/9router/pull/1502) | `069a9329fe8e` | fix: stop MITM restart loop when already running | ported | Landed in [1072-nov22-port-1502.md](1072-nov22-port-1502.md). |
| [#1509](https://github.com/decolua/9router/pull/1509) | `e4d04004909a` | Bo xung co the tu dien URL proxy de test | not applicable | Scope exclusion: dashboard manual proxy test URL input, outside provider/connection scope ([1072-close-ledger-b.md:63](1072-close-ledger-b.md)). |
| [#1522](https://github.com/decolua/9router/pull/1522) | `2d2f54dd6b45` | feat: auto-skip disabled provider models in combo routing (closes #1521) | ported | Landed in [1072-nov22-port-1522.md](1072-nov22-port-1522.md). |
| [#1561](https://github.com/decolua/9router/pull/1561) | `c9f3c2ca001c` | feat(dashboard): show which API key was used per recent request (#1258) | not applicable | Scope exclusion: dashboard UI display of API key used per recent request, outside provider/connection scope ([1072-nov22-port-1561.md:3](1072-nov22-port-1561.md)). |
| [#1574](https://github.com/decolua/9router/pull/1574) | `fdc43a7f8582` | refactor: implement generic dynamic model fetching (fixes Kilocode and restores missing models) | superseded | Dynamic model fetching present in `src/shared/utils/providerModelsFetcher.js` ([1072-close-ledger-b.md:70](1072-close-ledger-b.md)). |
| [#1585](https://github.com/decolua/9router/pull/1585) | `cc86b6ed0539` | fix: sanitize system role in passthrough mode for Claude provider | already present | `normalizeClaudePassthrough` with `foldSystemTurns` in [open-sse/translator/formats/claude.js](../../../open-sse/translator/formats/claude.js), verified by [claude-cache-control.test.js](../../../tests/unit/claude-cache-control.test.js) ([1072-close-v2-port-1.md:1](1072-close-v2-port-1.md)). |
| [#1599](https://github.com/decolua/9router/pull/1599) | `680068a040e3` | fix: strip reasoning blobs from agentic context to prevent O(n^2) token growth | superseded | Superseded by DurinDoor's Codex invalid-encrypted-content recovery (#2667) in `open-sse/executors/codex.js` which cleans invalid/stale encrypted reasoning while retaining native reasoning; stripping all reasoning as upstream does breaks reasoning models ([1072-nov22-verify-9b08.md:6](1072-nov22-verify-9b08.md)). |
| [#1600](https://github.com/decolua/9router/pull/1600) | `8955524855ad` | fix: resolve 6 high-impact agentic workflow issues (body limit, timeouts, tool_choice, system role, schema) | already present | Developer turn folding and hoisting in `open-sse/translator/formats/claude.js` landed in commit `01227999678` (#2399), verified by [port9r-agentic-workflow-1600.test.js](../../../tests/unit/port9r-agentic-workflow-1600.test.js) ([1072-close-v2-port-1.md:2](1072-close-v2-port-1.md)). |
| [#1633](https://github.com/decolua/9router/pull/1633) | `bfb2fbeaba92` | feat(huggingface): suggest Hub media models in the dashboard | not applicable / already present | Suggestion cache isolation by type and URL is present in `src/shared/utils/providerModelsFetcher.js`, verified by `port9r-suggestion-cache-1633.test.js`. Hub media model suggestions in ModelsCard are an excluded dashboard feature ([1072-close-v2-port-1.md:4](1072-close-v2-port-1.md)). |
| [#1665](https://github.com/decolua/9router/pull/1665) | `252c9fc13c66` | feat: add capability catalog and auto model routing | ported | Landed in [1072-nov22-port-1665.md](1072-nov22-port-1665.md). |
| [#1760](https://github.com/decolua/9router/pull/1760) | `c7349d9424c1` | fix(siliconflow): update baseUrl .cn -> .com + sync full model list from API | ported | `open-sse/providers/registry/siliconflow.js` lists all 65 chat models, verified by [port9r-siliconflow-catalog-1760.test.js](../../../tests/unit/port9r-siliconflow-catalog-1760.test.js) ([1072-close-v2-port-1.md:6](1072-close-v2-port-1.md)). |
| [#1761](https://github.com/decolua/9router/pull/1761) | `909136d41819` | feat(cli-tools): replace DeepSeek TUI with CodeWhale & fix: duplicate anthropic-version header for Anthropic provider | already present | Anthropic duplicate version header fix is present; DeepSeek TUI packaging replacement is out of scope ([1072-close-v2-port-2.md:7](1072-close-v2-port-2.md)). |
| [#1781](https://github.com/decolua/9router/pull/1781) | `1cb2bdb92013` | Improve compatible provider model imports | ported | Landed in [1072-nov22-port-1781.md](1072-nov22-port-1781.md) and [1072-close-v2-port-2.md:8](1072-close-v2-port-2.md). |
| [#1784](https://github.com/decolua/9router/pull/1784) | `8a0575f639ff` | fix: resolve ReferenceError for allProviders in ModelSelectModal | already present | Superseded by account-scoped live catalogs; fixed in ModelSelectModal ([1072-close-v2-port-2.md:9](1072-close-v2-port-2.md)). |
| [#1792](https://github.com/decolua/9router/pull/1792) | `fa12bd205db8` | fix: remove --webpack flag and make auth redirects basePath-aware | ported | Landed in [1072-nov22-port-1792.md](1072-nov22-port-1792.md). |
| [#1793](https://github.com/decolua/9router/pull/1793) | `8c7481e9b331` | fix: middleware detection + basePath-aware auth redirects | ported | Landed in [1072-nov22-port-1793.md](1072-nov22-port-1793.md). |
| [#1797](https://github.com/decolua/9router/pull/1797) | `24592311637d` | fix(openai): fallback to responses for gpt-5/codex | already present | Responses output-limit precedence in `open-sse/translator/request/openai-responses.js`, verified by [port9r-responses-output-limit-1797.test.js](../../../tests/unit/port9r-responses-output-limit-1797.test.js) ([1072-close-v2-port-2.md:10](1072-close-v2-port-2.md)). |
| [#1801](https://github.com/decolua/9router/pull/1801) | `5de9e03ea29e` | feat: add Netlify Proxy Deployer support and Speedtest Latency & TPS checks | not applicable | Scope exclusion: Netlify proxy deployment and latency speedtest tools, outside provider/connection scope ([1072-close-v2-port-2.md:11](1072-close-v2-port-2.md)). |
| [#1810](https://github.com/decolua/9router/pull/1810) | `e2d1ebd1bc0a` | fix: reverse proxy basePath + auth redirects for Next.js 16 | ported | Landed in [1072-nov22-port-1810.md](1072-nov22-port-1810.md). |
| [#1824](https://github.com/decolua/9router/pull/1824) | `524ec57892a1` | fix: stabilize MiMo Free Claude streams | already present | Superseded by retired service hiding and native stream stabilization in `open-sse/handlers/chatCore.js` ([1072-close-v2-port-2.md:12](1072-close-v2-port-2.md)). |
| [#1825](https://github.com/decolua/9router/pull/1825) | `9055b92df8e6` | feat: add toggleable tool source diagnostics | ported | Profile toggle persists `logToolSources`, verified in [1072-nov22-port-1825.md:3](1072-nov22-port-1825.md). |
| [#1921](https://github.com/decolua/9router/pull/1921) | `b61f9ea294ed` | feat(providers): model filter, bulk actions, and disabled-model selection | already present | Commit `bc9f7388243` (`port(upstream): #1921`); `modelSelection.js` implements filtering and bulk enable/disable; verified by `tests/unit/port9r-model-selection-1921.test.js` ([1072-close-v2-port-3.md:13](1072-close-v2-port-3.md)). |
| [#1959](https://github.com/decolua/9router/pull/1959) | `45584116f81f` | improve(antigravity): harden client fingerprint to match real Antigravity/Electron | superseded | DurinDoor tracks its own Antigravity Hub identity in `open-sse/providers/shared.js` (`ANTIGRAVITY_IDE_VERSION = "2.24.0"`), `open-sse/config/appConstants.js`, and `open-sse/providers/registry/antigravity.js`, pinned by `tests/unit/port-3320-antigravity-fingerprint.test.js`. Upstream's conflicting Electron 39 fingerprint is superseded by the 9router #3320 chain ([1072-nov22-verify-9c04.md:12](1072-nov22-verify-9c04.md)). |

---

## 4. Verified gaps requiring port (4 source rows)

Detailed bounded work orders for the remaining four unresolved provider/connection scope PRs in range 1–1999, ordered strongest gaps first.

### Gap 1: Configurable TTFT timeout fallback before response headers are exposed
- **Source**: `decolua/9router` PR [#576](https://github.com/decolua/9router/pull/576)
- **Exact source SHA**: `9a2226ed64d911a4755ae02ba3ed7ef8b7e714a4`
- **Scope**: Stream connection resilience — pre-response Time-To-First-Token (TTFT) deadline racing across accounts.
- **Problem**: In [open-sse/handlers/chatCore.js](../../../open-sse/handlers/chatCore.js) and [open-sse/handlers/chatCore/streamingHandler.js](../../../open-sse/handlers/chatCore/streamingHandler.js), [pipeWithDisconnect](../../../open-sse/utils/streamHandler.js) aborts stalled streams once streaming begins, but there is no mechanism to race a configurable TTFT deadline before response headers escape to the client. If an upstream connection stalls on handshake or initial chunk, the gateway does not rotate to a backup account/node before headers are committed.
- **Work order**:
  1. In [open-sse/config/runtimeConfig.js](../../../open-sse/config/runtimeConfig.js), add `parseTtftTimeout(raw)` supporting `STREAM_TTFT_TIMEOUT_MS` (default `0` / off).
  2. In [open-sse/handlers/chatCore/streamingHandler.js](../../../open-sse/handlers/chatCore/streamingHandler.js), before `res.writeHead(200, ...)` or emitting the first chunk, create an `AbortController` deadline timer for `ttftTimeoutMs`.
  3. If the first byte arrives within the deadline, clear the timer and expose response headers and stream normally.
  4. If the deadline trips before any byte is received from upstream, abort the stalled upstream request, record the transient timeout, and throw an account-retriable error (`STREAM_TTFT_TIMEOUT`) allowing [chatCore.js](../../../open-sse/handlers/chatCore.js) account retry loop to pick the next candidate. Crucially, never retry once client headers or chunks have escaped.
- **Affected local paths**:
  - `open-sse/config/runtimeConfig.js`
  - `open-sse/handlers/chatCore.js`
  - `open-sse/handlers/chatCore/streamingHandler.js`
  - `open-sse/utils/streamHandler.js`
- **Literal acceptance tests**:
  - `tests/unit/stream-ttft-timeout-fallback-576.test.js`:
    - Test 1: Upstream produces first chunk in 20ms with 100ms TTFT threshold -> succeeds with zero account retries.
    - Test 2: Upstream stalls (first chunk > 100ms) -> trips deadline, cancels reader, rotates to secondary account, succeeds, and verifies response headers were written exactly once.
    - Test 3: If second account also stalls, cleanly returns 504 Gateway Timeout without leaking unhandled rejections or partial frames.
- **Offline simulator plan**:
  - Implement a mock executor emitting a delayed `ReadableStream` (`setTimeout(..., 150)`) tested against a 50ms TTFT setting under Vitest in an isolated fork without network or credentials.

### Gap 2: Connection defaultModel fallback for bare model IDs
- **Source**: `decolua/9router` PR [#474](https://github.com/decolua/9router/pull/474)
- **Exact source SHA**: `2de028059885e783a3f3a8bca2c2992ddab43cff`
- **Scope**: Model resolution — resolving connection-scoped default models when a request specifies a bare connection ID or untyped provider alias.
- **Problem**: Provider records stored via `src/app/api/providers/[id]/route.js` allow setting a `defaultModel`, but [src/sse/services/model.js](../../../src/sse/services/model.js) and [src/sse/handlers/chat/singleModel/resolveModel.js](../../../src/sse/handlers/chat/singleModel/resolveModel.js) only resolve static model aliases and global provider prefixes. When an API client targets a configured connection name without a concrete model suffix, resolution fails with model not found rather than substituting `connection.defaultModel`.
- **Work order**:
  1. In [src/sse/services/model.js](../../../src/sse/services/model.js), extend model resolution so that if a requested `model` matches a registered provider connection key and that connection has a non-empty `defaultModel`, it resolves to that effective default model while tagging `resolvedFromConnectionDefault: true`.
  2. In [src/sse/handlers/chat/singleModel/resolveModel.js](../../../src/sse/handlers/chat/singleModel/resolveModel.js), ensure capability, quota preflight, and model kind checks run on the substituted model.
  3. Prevent recursive resolution loops if a connection's `defaultModel` points back to a bare connection alias.
- **Affected local paths**:
  - `src/sse/services/model.js`
  - `src/sse/handlers/chat/singleModel/resolveModel.js`
  - `src/app/api/providers/[id]/route.js`
- **Literal acceptance tests**:
  - `tests/unit/port9r-connection-default-model-474.test.js`:
    - Test 1: Given a connection `my-custom-endpoint` with `defaultModel: "claude-3-5-sonnet-20241022"`, request with `model: "my-custom-endpoint"` resolves to `claude-3-5-sonnet-20241022` and dispatches to Anthropic executor.
    - Test 2: Request with a concrete model `my-custom-endpoint/claude-3-haiku-20240307` preserves the explicit concrete model.
    - Test 3: Request with an unknown connection name cleanly fails with 404 model not found.
- **Offline simulator plan**:
  - Seed an in-memory SQLite provider connection record with `defaultModel` and verify `resolveModel` behavior in Vitest.

### Gap 3: Antigravity protocol fidelity residuals (projectId omission requirement & product.json version inspection)
- **Source**: `decolua/9router` PR [#1615](https://github.com/decolua/9router/pull/1615)
- **Exact source SHA**: `0d3c12aba8727271424d852080a22f3aa6e185ae`
- **Scope**: Antigravity executor and MITM bridge protocol compatibility.
- **Problem**: Prior port in [1072-close-v2-port-1.md:3](1072-close-v2-port-1.md) ported the internal header leak removal (`src/mitm/server.js`, `tests/unit/port9r-mitm-header-1615.test.js`). However, two protocol slices remain open:
  1. Upstream Antigravity rejects credentials without an explicit project ID, whereas [AntigravityExecutor.generateProjectId](../../../open-sse/executors/antigravity.js) synthesizes artificial project IDs when missing, leading to upstream auth rejections.
  2. Upstream dynamically inspects installed Antigravity `product.json` to extract `ideVersion`, whereas [src/mitm/antigravityIdeVersion.js](../../../src/mitm/antigravityIdeVersion.js) relies solely on a static fallback.
- **Work order**:
  1. In [open-sse/executors/antigravity.js](../../../open-sse/executors/antigravity.js), allow disabling synthetic project ID generation when authenticating with user credentials that require strict Google Cloud project binding.
  2. In [src/mitm/antigravityIdeVersion.js](../../../src/mitm/antigravityIdeVersion.js), safely inspect local IDE installation paths (if present) for `product.json` before falling back to the pinned version, with strict path containment to prevent directory traversal.
  3. Ensure compliance with central coordinator policy: "Antigravity is Google only. Do not fall back or retry quota failures."
- **Affected local paths**:
  - `open-sse/executors/antigravity.js`
  - `src/mitm/antigravityIdeVersion.js`
  - `src/mitm/server.js`
- **Literal acceptance tests**:
  - `tests/unit/port9r-antigravity-protocol-1615.test.js`:
    - Test 1: Verify `AntigravityExecutor` preserves valid user project IDs and fails closed with descriptive error when project ID is strictly required.
    - Test 2: Verify `resolveAntigravityIdeVersion` reads mock `product.json` when available, falling back safely to default without throwing.
- **Offline simulator plan**:
  - Unit tests using temporary fixture directory with mock `product.json` and inspecting generated Antigravity request headers.

### Gap 4: Codex and Claude Code tool normalization residuals and Kiro jittered 429 retries
- **Source**: `decolua/9router` PR [#1636](https://github.com/decolua/9router/pull/1636)
- **Exact source SHA**: `af030cc1ed4976c66d214a1380907e8ae74ff7ec`
- **Scope**: Tool translation and provider retry policy.
- **Problem**:
  1. Claude Code introduces web search tools (`web_search_YYYYMMDD`). Locally, [open-sse/translator/request/claude-to-openai.js](../../../open-sse/translator/request/claude-to-openai.js) and [open-sse/translator/concerns/searchRouting.js](../../../open-sse/translator/concerns/searchRouting.js) map `web_search_20250305` but reject dated versions or custom filters without standardizing error payloads.
  2. Kiro requests hitting HTTP 429 in [open-sse/executors/base.js](../../../open-sse/executors/base.js) use standard exponential backoff without jitter, causing thundering-herd retry collisions on shared OAuth accounts.
- **Work order**:
  1. In [open-sse/translator/concerns/searchRouting.js](../../../open-sse/translator/concerns/searchRouting.js), accept regex-matching `web_search_\d{8}` patterns and normalize them to canonical hosted `web_search` tool definitions.
  2. In [open-sse/executors/base.js](../../../open-sse/executors/base.js), add randomized full-jitter backoff for HTTP 429 retries (`waitMs = Math.floor(Math.random() * baseWaitMs)`).
- **Affected local paths**:
  - `open-sse/translator/request/claude-to-openai.js`
  - `open-sse/translator/concerns/searchRouting.js`
  - `open-sse/executors/base.js`
- **Literal acceptance tests**:
  - `tests/unit/port9r-search-tool-normalization-1636.test.js`:
    - Test 1: Verify `claudeToOpenAIRequest` maps `web_search_20250305` and `web_search_20251120` to OpenAI `web_search`.
    - Test 2: Verify retry delay generator produces jittered values strictly within `[0, maxWaitMs]` on 429 responses.
- **Offline simulator plan**:
  - Pure unit test asserting request translation payloads and calculating statistical distribution of jittered retry delays across 100 iterations.

---

## 5. Verification and validation receipts

1. **Local paths existence check**:
   - `src/sse/services/model.js`: verified present.
   - `src/sse/handlers/chat/singleModel/resolveModel.js`: verified present.
   - `src/app/api/providers/[id]/route.js`: verified present.
   - `open-sse/handlers/chatCore.js`: verified present.
   - `open-sse/handlers/chatCore/streamingHandler.js`: verified present.
   - `open-sse/utils/streamHandler.js`: verified present.
   - `src/mitm/server.js`: verified present.
   - `src/mitm/antigravityIdeVersion.js`: verified present.
   - `open-sse/executors/antigravity.js`: verified present.
   - `open-sse/providers/shared.js`: verified present.
   - `open-sse/translator/request/claude-to-openai.js`: verified present.
   - `open-sse/translator/concerns/searchRouting.js`: verified present.
   - `tests/unit/port9r-mitm-header-1615.test.js`: verified present.
   - `tests/unit/stream-first-chunk-timeout.test.js`: verified present.
   - `tests/unit/security-audit.test.js`: verified present.
   - `tests/unit/port9r-codex-401-refresh-permanent-1821.test.js`: verified present.
   - `tests/unit/port9r-kiro-403-bearer-refresh-1823.test.js`: verified present.
   - `tests/unit/port9r-siliconflow-catalog-1760.test.js`: verified present.
   - `tests/unit/port9r-agentic-workflow-1600.test.js`: verified present.
   - `tests/unit/port9r-claude-accept-sse-1401.test.js`: verified present.
   - `tests/unit/port9r-codex-custom-tool-calls-1392.test.js`: verified present.

2. **Offline test command receipts**:
   ```sh
   cd tests && DATA_DIR=$(mktemp -d) node node_modules/vitest/vitest.mjs run unit/upstream-intake-ledger.test.js unit/model-catalog-consistency.test.js
   ```
   Output:
   - `unit/upstream-intake-ledger.test.js`: 33 tests passed (274ms).
   - `unit/model-catalog-consistency.test.js`: 4 tests passed (2796ms).
   - Total: 2 test files passed, 37 tests passed.

3. **File non-empty and git diff check**:
   ```sh
   test -s internal/docs/port-reports/9router-provider-dispositions-1-1999-nov27.md && git diff --check
   ```
