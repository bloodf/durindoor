# Frozen unresolved evidence 50

Freeze: `5ae63d22847e07042e235b40e1d926b65e509013`, 2026-11-27T23:49:25.752045Z. Local source inspected at `c0d7137ee022db12c26f4beaf28984b1a0c75858`. Only the three unresolved rows in [the primary report, lines 23, 26 and 29](9router-freeze-pr-dispositions-0626-0650.md) are reconsidered. This is source evidence, not product qualification or a declaration of complete parity. No runtime tests were run. UI source review follows senior-frontend; browser and visual acceptance remain deferred by the owner.

## Dispositions

| Pinned PR and exact head | Disposition, evidence and smallest remaining gap | Existing owner |
| --- | --- | --- |
| [#3958](https://github.com/decolua/9router/pull/3958), `ad67e39e005903f726c3f6b8b43fdc7d475da926` | **Unresolved.** The [exact comparison](https://github.com/decolua/9router/compare/17c4cc76877bd1755030a8414f8d0083f48dcccf...ad67e39e005903f726c3f6b8b43fdc7d475da926.diff) adds masking, consent storage and API/UI behavior; local [settings imports, lines 1-31](../../../src/app/api/settings/route.js) and [icon fallback, lines 119-156](../../../src/shared/components/ProviderIcon.js) do not establish equivalent consent auditing or UUID request suppression; first remaining step is to map the source consent write/read/restore contract and its assertions onto local storage/settings, retaining masking, duplicate-key, translation and UI/icon coverage as open. | Root's existing #1072/#1073 frozen disposition claim; existing implementation owners retain their paths. No PR-specific implementation owner was established in the consulted claims. |
| [#3945](https://github.com/decolua/9router/pull/3945), `085125befa45733781f63e47849b7ed76eaeb6ea` | **Unresolved, partial ports retained.** The [exact comparison](https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...085125befa45733781f63e47849b7ed76eaeb6ea.diff) inventory is recovered; [reasoning fold, lines 315-322](../../../open-sse/utils/usageTracking.js) and [reasoner options, lines 89-101](../../../open-sse/executors/deepseek-web.js) match the narrowly asserted behavior below, but do not close the bundle; the next gap is a per-file behavior disposition of the recovered CLI, gateway, dashboard, auth, dependency, packaging and CI inventory, including auth/session/redirect assertions and deferred UI acceptance. | Root's existing #1072/#1073 claim; preserve existing auth and UI implementation ownership rather than creating a competing port. No dedicated #3945 implementer was established in the consulted claims. |
| [#3919](https://github.com/decolua/9router/pull/3919), `40d07f625c369cf6c83e2768a48d17af9430463e` | **Unresolved, Responses/wildcard ports retained.** The [exact comparison](https://github.com/decolua/9router/compare/87a74e1bda3677193c6f71a7e2100c90311f0689...40d07f625c369cf6c83e2768a48d17af9430463e.diff), [current forwarding, lines 478-513](../../../src/mitm/handlers/kiro.js), and [assertions, lines 30-85](../../../tests/unit/port9r-kiro-responses-wildcard-3919.test.js) support only those partial ports; settle the terminal-frame contract with a recorded fixture first, then disposition every remaining image, host, transport, config, packaging and temporary-artifact change; the zero-window dedup rejection remains justified, subject to the bounded-cache correction below. | Root's existing #1072/#1073 claim; existing MITM/image implementers retain ownership. No PR-specific implementation owner was established in the consulted claims. |

## Recovered source and local assertions

The three immutable comparisons were fetched into a private `/var/tmp/durindoor-evidence-dg7d62qn/tmp` directory using the credential-stripped evidence runner and a 300-second child ceiling. No current branch, PR revision or post-freeze upstream source was queried. The temporary files are not durable report dependencies; the immutable comparison links above identify the source.

| PR | Bytes | `diff --git` sections | SHA256 of retrieved comparison |
| --- | ---: | ---: | --- |
| #3958 | 158375 | 39 | `ff7c0e5ba6e098afc730722d241e1ec9104aaafbb19d10ffcc4fe8c294e2cfdf` |
| #3945 | 8853117 | 1470 | `6a0b5d881ab6b47c3ede09db8fbafad771978b623ba53bf9e0bc844e4108fdcd` |
| #3919 | 108598 | 20 | `321a5945c16323555efd10519c321fc996b8f683373cb7394853e81e146f7535` |

Counts identify the recovered artifacts; they are not exclusion or completeness evidence. The #3945 inventory count differs from the prior report's 1469-file description. Its full per-file equivalence review remains undone.

### #3958

The source adds `maskSensitiveData`, ordered masking rules and fail-open behavior in `open-sse/dlp/index.js`; request and response integrations; a Privacy client with consent/enabled settings; `consent_log` schema, migration and append-only repository; settings audit writes and a consent-log API. Its `tests/unit/consentLog.test.js` asserts migration registration, accepted/revoked round trips, newest-first ordering, limiting without deletion, and invalid-action rejection. These are actual source assertions, not evidence of local execution or equivalence.

The local `open-sse/dlp/` directory, `tests/unit/consentLog.test.js` and `tests/unit/providerIcon.test.js` are absent. That is a location observation, not grounds to exclude behavior. The consulted local settings, schema and chatCore paths contain no `dlpConsent`, `consent_log` or `maskSensitiveData` match. No complete alternative implementation was established.

The source icon helper suppresses UUID-suffixed connection IDs before issuing an image request. Its tests explicitly assert null sources for two dynamic IDs while retaining static aliases and the missing-icon cache. Local [providerIcon.js, lines 1-51](../../../src/shared/utils/providerIcon.js) validates custom URLs instead; [ProviderIcon.js, lines 119-156](../../../src/shared/components/ProviderIcon.js) tries supplied image sources and advances after an error. [Existing SVG assertions, lines 19-38](../../../tests/unit/provider-icon-svg.test.js) check asset inventory and source rewriting, not UUID request suppression. Those different contracts cannot close the icon behavior. Privacy rename, duplicate-key changes, all translation edits and UI acceptance remain unresolved; the comparison was recovered, but not every section received an equivalence disposition.

### #3945

Reuse [the pinned-head partial-port report, line 7](1072-close-v2-port-5.md), while retaining [the earlier report's narrower head and exclusions, line 5](1072-nov22-port-3945.md). The earlier report is not evidence that its older head equals the requested head.

[Reasoning assertions, lines 9-56](../../../tests/unit/port9r-reasoning-usage-fold-3945.test.js) cover zero-completion folding, stale-total repair, already-covered reasoning and additive reasoning. [DeepSeek assertions, lines 21-62](../../../tests/unit/port9r-deepseek-web-reasoner-3945.test.js) cover model option tuples and mocked expert/thinking request fields. These support partial behavior, without proving catalogs, custom-node prefixes or every other changed path.

The recovered inventory includes root/CLI manifests, `assemble.sh`, tray-binary CI and login changes. The read login diff adds `AuthBrandPanel` and `AuthMobileBrand`; its existence does not settle authentication semantics. Local [login page, lines 63-161](../../../src/app/login/page.js) checks auth status, sanitizes the next destination, and handles login, MFA, password change and OIDC entry. [The brand assertion, lines 10-22](../../../tests/unit/v5-login-brand.test.js) checks the DurinDoor logo and tooltip. It does not prove the source auth/session/redirect or UI contract. Preserve [the earlier incomplete-comparison admission, line 135](1073-nov26-midday.md); do not turn either branding differences or bundle size into an exclusion.

### #3919

The local [classification, lines 30-49](../../../src/mitm/config.js), [forwarding, lines 478-513](../../../src/mitm/handlers/kiro.js), and [alias precedence, lines 158-172](../../../src/mitm/server.js) have corresponding mocked forwarding, invalid-JSON and wildcard assertions in the named partial-port test. Its test title mentions prefix precedence, but the actual assertion supplies an exact `auto` match; do not count that as an independent prefix case.

The pinned dedup implementation defaults to a zero expiry window and retains completed-body hashes until bounded-cache eviction or process termination. Thus the earlier claim of suppression for the entire process lifetime needs qualification: the cache is capped at 500 entries. Legitimate identical prompts can still be suppressed without time expiry while their hashes remain cached. That supports rejecting this implementation, not closing the rest of the PR.

The source changes terminal emission to `metadataEvent` with `stopReason`; local [text-only terminal emission, lines 440-459](../../../src/mitm/handlers/kiro.js) and [fixture assertion, line 85](../../../tests/unit/kiro-mitm-eventstream-pipeline.test.js) retain `messageStopEvent`. The prior live-capture claim has no recorded fixture here. Neither terminal contract is qualified by this static review.

The earlier slot-absence explanation is now stale: local [slots, lines 54-55](../../../src/shared/constants/cliTools.js) include both Qwen3 Coder Next and Simple Task, and [the Qwen slot assertion, lines 58-61](../../../tests/unit/kiro-model-slots.test.js) checks its ID/name/alias. That does not establish every new synonym, pattern or background-label behavior. Local [ALPN negotiation, lines 198-243](../../../src/mitm/server.js) and [image-edit parsing, lines 46-94](../../../src/sse/handlers/imageEdit.js) likewise require comparison, not blanket exclusion. Remaining source sections include Grok recon hosts, variations and multi-image dispatch, ALPN/logging, Windows symlink resolution, dev-port and Monaco changes, `.tmp-fix-kiro-alias.mjs`, and `spongebob_clean.jpg`. Their actual per-file dispositions remain open.

## Ownership and validation limits

The existing orchestration plan at `/home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/plan.json` lists claims #1072 and #1073. Consulted primary reports do not identify a dedicated active implementer for these three pinned bundles. Root must reconcile the smallest gaps with existing auth, UI, MITM and image owners before implementation; this report creates no issue, unit or ownership transfer. External orchestration files are ownership context, not tracked local links or implementation proof.

An initial `git cat-file -t ad67e39e005903f726c3f6b8b43fdc7d475da926` failed with `fatal: remote error: upload-pack: not our ref ad67e39e005903f726c3f6b8b43fdc7d475da926` twice. It did not provide source evidence. The successful immutable comparison retrieval above supersedes that source-access gap only.

The docs integrity command `timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'timeout 300 node scripts/check-docs.mjs'` exited 0 with `Documentation integrity checks passed.` This is a documentation check, not runtime-test evidence. No provider calls, browser, e2e, unit suite, install, product/test edits, push or merge were performed.
