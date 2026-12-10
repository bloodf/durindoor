# V5 production acceptance audit (2026-12-10)

Status: **COMPLETE (Chrome-only per owner approval)** for exact `origin/main` candidate `ad5df7b90a83debf3ecfc006003c108b757909d8` ([PR #2945](https://github.com/bloodf/durindoor/pull/2945), V5 default).

## Method

Built Storybook with `pnpm run storybook:build`, then ran `tests/unit/v5-route-evidence.browser.test.js` in Chromium only (`Google Chrome 158.0.8127.36`, Chrome-only owner approval; Firefox and WebKit explicitly waived), across dark and light themes and widths `1440` and `360`. The evidence registry contains `84` JSON files covering `82` distinct surfaces and `458` `(route, story)` pairs (`431` unique story IDs), yielding `1,832` unique `(route, story, theme, width)` cases across 4 balanced shards (`460/460`, `460/460`, `456/456`, `456/456`). Note: `dialog/ResetCreditsModal` spans 2 registry files (`d02-dialog-reset-credits-modal.json` and `d10-dialog-reset-credits-modal.json`, `6` stories total) and `/dashboard/usage` spans 2 registry files (`s10-dashboard-usage.json` and `s11-dashboard-usage-layout.json`, `13` stories total).

The gate rejects Storybook render or play failures, console/page/request errors, serious or critical axe violations (`wcag2a`, `wcag2aa`, `wcag21aa`), V5 `data-ui="v5"` attribute mismatch, and horizontal overflow at `360px` (and `1440px` on `/dashboard/combos`). All `1,832/1,832` cases passed with `0` failures, `0` console errors, `0` Axe serious/critical violations, and `0px` maximum horizontal overflow across every surface.

## Surface results

`Cases passed` counts `story x theme x width` cases (`4` per `(route, story)` pair). Axe column is serious/critical violation count. Overflow is maximum horizontal overflow in pixels across the surface.

| Surface | Stories | Cases passed | Axe S/C | Console errors | Overflow px |
|---|---:|---:|---:|---:|---:|
| `dialog/Modal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/AddApiKeyModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/AddCompatibleModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/AddCustomModelModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/AddSystemoneCompatibleModal` | 4 | 16/16 | 0/0 | 0 | 0 |
| `dialog/AutoPingScheduleModal` | 5 | 20/20 | 0/0 | 0 | 0 |
| `dialog/BulkImportCodexModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/BulkImportGrokCliModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/BulkReviewModal` | 2 | 8/8 | 0/0 | 0 | 0 |
| `dialog/CookieImportModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/EditCompatibleNodeModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/EditConnectionModal` | 5 | 20/20 | 0/0 | 0 | 0 |
| `dialog/ProviderErrorRulesModal` | 4 | 16/16 | 0/0 | 0 | 0 |
| `dialog/ResetCreditsModal` | 6 | 24/24 | 0/0 | 0 | 0 |
| `dialog/VisibleModelsModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `error/dashboard/providers/[id]` | 1 | 4/4 | 0/0 | 0 | 0 |
| `dialog/CopilotM365AuthModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/CursorAuthModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/GheCopilotAuthModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/GitLabAuthModal` | 2 | 8/8 | 0/0 | 0 | 0 |
| `dialog/IFlowCookieModal` | 2 | 8/8 | 0/0 | 0 | 0 |
| `dialog/ImportTokenModal` | 2 | 8/8 | 0/0 | 0 | 0 |
| `dialog/KiroAuthModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/KiroSocialOAuthModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/OAuthModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/OrcaRouterAuthModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/WebLoginModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/XiaomiMimoAuthModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/AddCustomEmbeddingModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/ChangelogModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/ManualConfigModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `dialog/McpMarketplaceModal` | 4 | 16/16 | 0/0 | 0 | 0 |
| `dialog/PricingModal` | 3 | 12/12 | 0/0 | 0 | 0 |
| `error/dashboard/combos` | 2 | 8/8 | 0/0 | 0 | 0 |
| `error/dashboard/mcp-gateway/keys` | 2 | 8/8 | 0/0 | 0 | 0 |
| `error/dashboard/mcp-gateway` | 2 | 8/8 | 0/0 | 0 | 0 |
| `error/dashboard/mitm` | 1 | 4/4 | 0/0 | 0 | 0 |
| `error/dashboard/pxpipe` | 1 | 4/4 | 0/0 | 0 | 0 |
| `error/dashboard/translator` | 1 | 4/4 | 0/0 | 0 | 0 |
| `/dashboard/checkin` | 4 | 16/16 | 0/0 | 0 | 0 |
| `dialog/ApiKeyModelAccessModal` | 2 | 8/8 | 0/0 | 0 | 0 |
| `dialog/ComboFormModal` | 2 | 8/8 | 0/0 | 0 | 0 |
| `dialog/ModelSelectModal` | 2 | 8/8 | 0/0 | 0 | 0 |
| `dialog/GlmResetCardsModal` | 4 | 16/16 | 0/0 | 0 | 0 |
| `shell` | 19 | 76/76 | 0/0 | 0 | 0 |
| `/callback` | 8 | 32/32 | 0/0 | 0 | 0 |
| `/login` | 16 | 64/64 | 0/0 | 0 | 0 |
| `/dashboard/providers` | 10 | 40/40 | 0/0 | 0 | 0 |
| `/dashboard/providers/[id]` | 45 | 180/180 | 0/0 | 0 | 0 |
| `/dashboard/combos` | 7 | 28/28 | 0/0 | 0 | 0 |
| `/dashboard/usage` | 13 | 52/52 | 0/0 | 0 | 0 |
| `/dashboard/token-saver/settings` | 4 | 16/16 | 0/0 | 0 | 0 |
| `/dashboard/token-saver` | 7 | 28/28 | 0/0 | 0 | 0 |
| `/dashboard/health` | 5 | 20/20 | 0/0 | 0 | 0 |
| `/dashboard/monitoring` | 4 | 16/16 | 0/0 | 0 | 0 |
| `/dashboard/timeline/[id]` | 9 | 36/36 | 0/0 | 0 | 0 |
| `/dashboard/timeline` | 11 | 44/44 | 0/0 | 0 | 0 |
| `/dashboard/console-log` | 4 | 16/16 | 0/0 | 0 | 0 |
| `/dashboard/skills` | 2 | 8/8 | 0/0 | 0 | 0 |
| `/dashboard/translator` | 6 | 24/24 | 0/0 | 0 | 0 |
| `/dashboard/compression-studio` | 3 | 12/12 | 0/0 | 0 | 0 |
| `/dashboard/headroom` | 3 | 12/12 | 0/0 | 0 | 0 |
| `/dashboard/playground` | 3 | 12/12 | 0/0 | 0 | 0 |
| `/dashboard/pxpipe` | 5 | 20/20 | 0/0 | 0 | 0 |
| `/dashboard/endpoint` | 16 | 64/64 | 0/0 | 0 | 0 |
| `/dashboard/keys` | 23 | 92/92 | 0/0 | 0 | 0 |
| `/dashboard/mcp-gateway/keys` | 15 | 60/60 | 0/0 | 0 | 0 |
| `/dashboard/mcp-gateway` | 13 | 52/52 | 0/0 | 0 | 0 |
| `/dashboard/media-providers/combo/[id]` | 3 | 12/12 | 0/0 | 0 | 0 |
| `/dashboard/media-providers/[kind]/[id]` | 6 | 24/24 | 0/0 | 0 | 0 |
| `/dashboard/media-providers/[kind]` | 4 | 16/16 | 0/0 | 0 | 0 |
| `/dashboard/media-providers/web` | 5 | 20/20 | 0/0 | 0 | 0 |
| `/dashboard/media-routes` | 4 | 16/16 | 0/0 | 0 | 0 |
| `/dashboard/auto-configure` | 10 | 40/40 | 0/0 | 0 | 0 |
| `/dashboard/cli-tools/[toolId]` | 6 | 24/24 | 0/0 | 0 | 0 |
| `/dashboard/cli-tools` | 5 | 20/20 | 0/0 | 0 | 0 |
| `/dashboard/mitm` | 3 | 12/12 | 0/0 | 0 | 0 |
| `/dashboard/proxy-pools` | 9 | 36/36 | 0/0 | 0 | 0 |
| `/dashboard/profile` | 13 | 52/52 | 0/0 | 0 | 0 |
| `/dashboard/quota` | 4 | 16/16 | 0/0 | 0 | 0 |
| `/dashboard/settings/database` | 6 | 24/24 | 0/0 | 0 | 0 |
| `/dashboard/settings/pricing` | 3 | 12/12 | 0/0 | 0 | 0 |

Summary: 1832/1832 cases passed across 82 distinct surfaces (84 registry files, 458 (route, story) pairs, 431 unique story IDs) in 4 shards (460/460, 460/460, 456/456, 456/456); 0 failing cases, 0 console errors, 0 Axe serious/critical violations, 0px max overflow.

## Open items and verification limits

- Firefox and WebKit browser runtime evidence remain waived per owner Chrome-only approval; `scripts/check-storybook-coverage.mjs` retains a 3-engine `MATRIX` (`chromium`, `firefox`, `webkit`) awaiting owner reconciliation under [#1067](https://github.com/bloodf/durindoor/issues/1067).
- `#1067` `--mode final` closure (`512` pending production rows + `1,533` pending `referenceStories` in `tests/e2e/storybook-surfaces.json`, pinned by `tests/unit/1300-v5-storybook-inventory.test.js`, plus the container-hardened `tests/e2e/Dockerfile` and `tests/e2e/compose.yml` runtime harness) remains open for owner decision.
- S21 legacy UI switch cleanup (`DURINDOOR_UI_V5` flag-off branches, incumbents, and Storybook boundary plugin) remains open for owner decision, gated on `#1067` acceptance.
- Owner validation and release holds (frozen-runner validation recorded in [REPORT.md](../../REPORT.md), closure of the `21` open tracking/roadmap/dashboard issues, deploy, `npm publish`, git tag, and GitHub Release) remain open for explicit owner decision.
