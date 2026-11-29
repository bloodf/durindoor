# Frozen unresolved evidence verification 05

Frozen upstream master: `5ae63d22847e07042e235b40e1d926b65e509013` at `2026-11-27T23:49:25.752045Z`. Only the three requested heads are considered. This is source evidence, not product qualification or a declaration of complete parity. No product files or tests changed, and no provider, browser, installation, or unit-test commands ran.

Local comparison: checkout `8255c06d1a1f80fec484156c48e0e12e72551105`; local main `bfe8526724b0b0b7510b776691d98fc59f6053d7`. The cited behavior and assertions agree between those revisions. The two differing cited files, runtimeConfig.js and chat/singleModel/dispatch.js, have unrelated cache-TTL additions in the checkout; those additions are outside this review. Test assertions below were read, not executed.

The existing [ownership handoff](2026-11-27-full-parity-refresh.md), line 44, explicitly assigns 9router work to **durindoor-sync**. That active assignment is retained for all three rows; it does not prove implementation or a row-specific port claim. No new owner, issue, or unit is created.

| Pinned PR | Disposition | Source, local evidence, and smallest remaining gap | Active owner |
| --- | --- | --- | --- |
| [#5847](https://github.com/decolua/9router/pull/5847) `cf1b672f762ccf03808e622e52372fb46aaba8f8` | unresolved, prompt rewrites present | [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...cf1b672f762ccf03808e622e52372fb46aaba8f8) adds Google-only 90,000 ms direct keep-alive and IDE 2.34.0; local [pool defaults](../../../open-sse/config/runtimeConfig.js), lines 57-64, remain 4,000 ms, [direct agent](../../../open-sse/utils/proxyFetch.js), lines 819-823, uses those shared values, and [IDE override](../../../src/mitm/antigravityIdeVersion.js), line 9, remains 2.33.0. The smallest outstanding proof is Google/non-Google dispatcher timeout separation, environment override, and generation/catalog identity assertions; preserve the already-covered rewrites. | durindoor-sync |
| [#5846](https://github.com/decolua/9router/pull/5846) `b3dd2f6818e662c95def950854529bb20c64e5d1` | unresolved, rates and overrides partly present | [Immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...b3dd2f6818e662c95def950854529bb20c64e5d1) uses UTC day/month windows and disables spend enforcement for unpriced or unbounded access; local [windows](../../../src/lib/apiKeyLimits.js), lines 153-163, use local day/week/month, and its lines 210-217 compare recorded cost without that eligibility gate. The [pricing assertions](../../../tests/unit/port-9router-5846-gemini-prices.test.js), lines 6-22, explicitly target older head f09627e7. The smallest proof gap is a non-UTC reset boundary and a key reaching an unpriced model, followed by explicit disposition of the price UI/resolve contract. | durindoor-sync |
| [#5837](https://github.com/decolua/9router/pull/5837) `b1857d67b9ef88e16f3c8638263200b9388e3046` | unresolved, partial behavior present | All five files in the [immutable comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...b1857d67b9ef88e16f3c8638263200b9388e3046) were inspected against local counterparts below. Local [JSON-import assertions](../../../tests/unit/port9r-gemini-web-cookie-export-5837.test.js), lines 10-48, and [rotation assertions](../../../tests/unit/gemini-web-provider.test.js), lines 505-540, prove only those asserted contracts statically; SIDCC rotation, cleanup-time persistence, and generated-image 403/zero-width failures remain unproved. The smallest test target is the existing cookie-merge test with SIDCC, followed by a fake-page image-response test after the owner resolves the absent image-generation path. | durindoor-sync |

## Evidence retained for #5847

The [primary unresolved row](9router-freeze-pr-dispositions-0026-0050.md), line 26, and [prior port row](1073-nov25-port-amprs-a.md), line 13, remain the starting evidence. The prior row explicitly excluded the transport and identity changes; this review does not repeat that implementation.

The immutable diff changes 14 files. Its runtimeConfig.js adds `resolveKeepAliveTimeouts(targetUrl)` with a Google hostname boundary and environment override. Its proxyFetch.js passes the target URL through direct dispatch and TLS fallback, partitions direct agents by timeout, and retains fresh-socket retry. This is a direct-path change, not a blanket 90-second proxy setting. Local [pooling assertions](../../../tests/unit/proxy-fetch-pooling.test.js), lines 47-61, assert dispatcher reuse and shared configured values, not Google-specific separation. Local [header assertions](../../../tests/unit/antigravity-retry-hook.test.js), lines 110-116, explicitly expect 2.33.0, matching [shared identity](../../../open-sse/providers/shared.js), lines 306-308. They cannot prove the pinned 2.34.0 behavior.

The existing [prompt tests](../../../tests/unit/port-5847-antigravity-system-prompt.test.js), lines 20-34, assert sentence rewrites, retained custom text, and removal of empty parts. The source also changes translator system/developer accumulation, provider baseline identity, and header/quota assertions. Reuse the prior translator disposition; do not turn these prompt assertions into whole-head transport or identity proof.

## Evidence retained for #5846

The [primary unresolved row](9router-freeze-pr-dispositions-0026-0050.md), line 27, and [prior port row](1073-nov25-port-amprs-a.md), line 14, identify the residuals. The [older pricing port](1072-nov25-port-5846.md), line 3, explicitly pins f09627e7, not the requested b3dd2f6 head.

The immutable comparison has 12 commits and 44 changed files, including nine image assets. Source `src/shared/utils/keyLimit.js` computes UTC starts/resets; `keyPricing.js` expands combo reachability and detects unpriced models; `keySpendLimit.js` skips ineligible keys, fails open on meter errors, and returns 429 at the cap with Retry-After. Its tests assert the UTC month start, cap equality, disabled enforcement for unpriced/unrestricted access, and eligibility status. These are concrete semantics, not inferred UI intent.

Local [pricing resolution](../../../src/lib/db/repos/pricingRepo.js), lines 83-103, reads overrides before defaults. Local [budget assertions](../../../tests/unit/api-key-limits.test.js), lines 119-124, assert allowance at $1.50 and rejection at $2.00 for a $2 monthly budget. They do not assert UTC resets or upstream eligibility semantics. Local enforcement also returns 503 on meter failure in [apiKeyLimits.js](../../../src/lib/apiKeyLimits.js), lines 277-286, rather than the pinned fail-open result.

The source adds PriceChip, PriceCard, KeyLimitControls, their view helpers, provider/endpoint wiring, pricing provenance, and POST `/api/pricing/resolve` with provider/model validation and a 500-model cap. Tracked local PriceChip, PriceCard, and that resolve route are absent, as the prior report records. Their contracts require an explicit owner disposition; absence alone does not justify declaring them inapplicable. No UI or endpoint parity is claimed.

## Complete five-file comparison for #5837

The [primary row](9router-freeze-pr-dispositions-0051-0075.md), line 7, has no prior exact-head closure. The immutable comparison reports one commit and the frozen master as both base and merge base, with patches for all five files:

| Changed source file | Current local implementation and actual assertions | Remaining difference |
| --- | --- | --- |
| `open-sse/executors/gemini-web.js` | [Local executor](../../../open-sse/executors/gemini-web.js), lines 155-165, merges only three named auth cookies; lines 609-615 invoke a refresh callback, and line 798 persists after a successful answer. [Existing test](../../../tests/unit/gemini-web-provider.test.js), lines 583-589, asserts PSIDTS/PSIDCC changes and exclusion of NID. | Source merges all Google-domain jar cookies, including SIDCC, and synchronizes after readiness and during chat/image cleanup. Local finally, lines 832-839, only closes/releases the context/browser. No cleanup-time persistence assertion was established. |
| `open-sse/executors/gemini-web/imageGen.js` | No tracked same-path local file or `waitForGeminiImage` implementation was found. The [local image adapter map](../../../open-sse/handlers/imageProviders/index.js), line 26 onward, has no Gemini Web adapter. | Source tracks failed loaded images, watches Google image HTTP errors, fails promptly on 403 or completed zero-width images, and removes its response listener. Missing path is a gap in evidence, not a verdict of inapplicability. |
| `open-sse/utils/geminiCookies.js` | Same-path file is absent; equivalent normalization lives in [the executor](../../../open-sse/executors/gemini-web.js), lines 106-128. [Cookie-export tests](../../../tests/unit/port9r-gemini-web-cookie-export-5837.test.js), lines 10-48, assert arrays, wrapped exports, domain filtering, malformed entries, and empty-export rejection. | JSON import behavior has local assertions; this does not cover cookie rotation or image errors. |
| `src/sse/handlers/chat.js` | Credential callback ownership moved to [single-model dispatch](../../../src/sse/handlers/chat/singleModel/dispatch.js), lines 145-166, which persists `rotatedApiKey` with the expected refresh context. | Source persists mutated credentials on success. The callback provides a local persistence path, but the executor test checks callback arguments, not database persistence or stream/failure cleanup. |
| `tests/unit/gemini-web-cookies-and-image.test.js` | Local coverage is split between the cookie-export test and [provider tests](../../../tests/unit/gemini-web-provider.test.js), lines 505-540 and 583-589. | Source asserts legacy object maps, SIDCC merging, and a fake-page image 403 rejection. The cited local assertions do not establish those complete source contracts. No tests were added or run. |

## Acquisition and docs validation

The first local-object probe, `git cat-file -t cf1b672f762ccf03808e622e52372fb46aaba8f8`, triggered lazy fetching and failed with `fatal: remote error: upload-pack: not our ref cf1b672f762ccf03808e622e52372fb46aaba8f8`, printed twice. Subsequent Git reads disabled lazy fetching. Exact immutable GitHub compare API requests then succeeded for all three heads, using the frozen SHA as the base; no live PR metadata or current upstream search was used. Responses were stored only in private `/var/tmp` evidence storage. This recovered source availability, not missing behavioral proof.

The source acquisition child used the supplied isolated-evidence runner, private HOME/DATA_DIR/TMPDIR/caches, no inherited credentials, a 295-second outer ceiling, and 40-second HTTP request timeouts. The owned report is the only staged change.

Validation passed with exit 0 and output `Documentation integrity checks passed.` using the supplied isolated command:

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'umask 077
p=$(mktemp -d /var/tmp/dd-stream-boundary.XXXXXXXX) || exit 1
trap '\''rm -rf -- "$p"'\'' EXIT
mkdir -p "$p/home" "$p/data" "$p/tmp" "$p/cache" || exit 1
env -i PATH="$PATH" HOME="$p/home" DATA_DIR="$p/data" TMPDIR="$p/tmp" XDG_CACHE_HOME="$p/cache" LANG=C.UTF-8 CI=true timeout 300 node scripts/check-docs.mjs'
```

`git diff --cached --check` also passed. These checks validate documentation integrity and whitespace only.
