# Frozen Review recovery — exact 96-path census on current public main

Mechanical recovery of already-reviewed frozen Review work on the actual public tree. This is
not a new code review, and it is not a merge. Every statement below is derived from inert Git
object reads (`git ls-tree`, `git rev-list`, `git merge-tree --write-tree`) and from the retained
review records under `.orq/review/fix-reviews` and `.orq/archive/tp7i2n`. No target module was
imported, no provider or live call was made, no browser was opened, no generator ran, and no
source, test, dependency, configuration, check or baseline file was modified.

## 1. Inputs

| Role | Ref | Note |
|---|---|---|
| Actual public base | `5d326c664c22b1e8f223386117cdcc2cf39169ec` | tree `2302b5611c924e5139074664f273f1169b277298`; `refactor(ui): share switch and segment renderers (#2804)` |
| Frozen Review accepted source | `7b68f9b3bd05aa6937fcd1004dc1a8ec3a4f3f3a` | tree `7faabb82cf38b378acf0840dabbf0af1881d1f1d`; `merge: reconcile Review fixes with public PR 2793` |
| Accepted source first parent (private line) | `47133906f34a8366a00a8fa41be213574e4ee1f8` | private Review integration tip |
| Accepted source second parent (public base of the frozen work) | `73757cb4cbd9acfbfebb07c5af270428306f1c35` | `feat(providers): land parity ports and storybook inventory (#2793)` |
| Separate website slice (record only) | `08c017e76d959de4d9b434352d733154a579d569` | tree `47ae7b474ba5b38fd8ecf212f07c69397e281103`; not executed, not adopted |

`git merge-base 5d326c664c 7b68f9b3bd` is exactly `73757cb4cbd9acfbfebb07c5af270428306f1c35`, and
`73757cb4` is an ancestor of `5d326c664c`. The frozen delta therefore applies cleanly onto current
public main as an ordinary three-way merge with a single, known base.

## 2. Method and scope limits

1. The owned-path set is computed as `git diff --name-only 73757cb4 7b68f9b`, which returns
   **exactly 96 paths**. The whole archived `tp7i2n` branch diff was never used: it also contains
   unrelated old public deletions that are not part of the accepted source.
2. Per-path blobs are read with `git ls-tree` at the base, the accepted source, current public and
   the merge-tree result. No blob was checked out, imported or executed.
3. The current composition is computed with `git merge-tree --write-tree --messages`. This writes
   tree objects only; it creates no ref, no commit, no worktree change and no index change.
4. Retained review origin is derived from the private line's own non-merge commits: for each owned
   path, the earliest commit in `47133906f3` whose tree carries the accepted blob is the authoring
   commit, and the archived `tp7i2n` unit branch whose own delta contains that commit is the
   retained review origin.
5. The three RTK `#5133` fixture tests, the `combo.js` file, the attribution paths and the Auth
   batch claims were read from the other lanes' own records. No private source was imported and no
   old whole-file was selected.

## 3. Disposition summary

| Disposition | Paths | Meaning |
|---|---|---|
| Unchanged (already public, byte-identical) | 2 | Accepted blob equals the current public blob. Nothing to carry. |
| Already public (frozen change already landed) | 0 | — |
| Needs normal composition (merge result equals the accepted blob) | 93 | The frozen delta applies to current public byte-for-byte. No authored work needed. |
| Needs normal composition (mixed result) | 1 | `open-sse/executors/grok-web.js` — merged content is a third value. Requires authored composition. |

Current public differs from the frozen base on only 3 of the 96 owned paths: the two Modal paths
(public already advanced past the frozen content) and `open-sse/executors/grok-web.js` (public
advanced with the executor-guard refactor).

## 4. Exact 96-path owned-path census

Columns: base blob at `73757cb4`, accepted blob at `7b68f9b`, current public blob at `5d326c66`,
merge-tree blob at `6d4e1f6a`. "Merge-tree `6d4e1f6a`" is the inert three-way merge result of
current public with the accepted source.

| # | Path | Base `73757cb4` | Accepted `7b68f9b` | Current public `5d326c66` | Merge-tree `6d4e1f6a` | Disposition | Retained review origin |
|---|---|---|---|---|---|---|---|
| 1 | `cli/README.md` | `48e54eef6` | `209f13fad` | `48e54eef6` | `209f13fad` | needs normal composition | authored merge resolution in `7b68f9b` |
| 2 | `cli/cli.js` | `1436f829c` | `1d878fade` | `1436f829c` | `1d878fade` | needs normal composition | authored merge resolution in `7b68f9b` |
| 3 | `cli/src/cli/menus/combos.js` | `5d046c10a` | `62a99b060` | `5d046c10a` | `62a99b060` | needs normal composition | `fix-cli-package-boundary-2781-a1` · `893dbe5b9` |
| 4 | `cli/src/cli/tray/tray.js` | `2e8a66bbf` | `979edd2b3` | `2e8a66bbf` | `979edd2b3` | needs normal composition | `fix-cli-package-boundary-2781-a1` · `893dbe5b9` |
| 5 | `cli/src/cli/utils/apiKeyExpiry.js` | `98b8bc4ab` | `1560e53a8` | `98b8bc4ab` | `1560e53a8` | needs normal composition | `fix-cli-package-boundary-2781-a1` · `893dbe5b9` |
| 6 | `cli/src/cli/utils/comboModelId.js` | `dfb43bff2` | `529d88e1c` | `dfb43bff2` | `529d88e1c` | needs normal composition | `fix-cli-package-boundary-2781-a1` · `893dbe5b9` |
| 7 | `cli/src/cli/utils/format.js` | `71917ec4e` | `e0f4a1312` | `71917ec4e` | `e0f4a1312` | needs normal composition | `fix-cli-package-boundary-2781-a1` · `893dbe5b9` |
| 8 | `cli/src/cli/utils/input.js` | `b71e3a359` | `c34f25b86` | `b71e3a359` | `c34f25b86` | needs normal composition | `fix-cli-package-boundary-2781-a1` · `893dbe5b9` |
| 9 | `cli/src/cli/utils/menuHelper.js` | `2de8071d9` | `c5787e1e2` | `2de8071d9` | `c5787e1e2` | needs normal composition | `fix-cli-package-boundary-2781-a1` · `893dbe5b9` |
| 10 | `cli/src/lib/processScan.js` | `e3a3798ff` | `ec7cb4fa9` | `e3a3798ff` | `ec7cb4fa9` | needs normal composition | `fix-cli-port-owner-2778-a1` · `0f46dfe5e` |
| 11 | `cli/src/shared/utils/typeChecks.cjs` | `ABSENT` | `7743147ce` | `ABSENT` | `7743147ce` | needs normal composition | `fix-cli-package-boundary-2781-a1` · `893dbe5b9` |
| 12 | `docker-compose.postgres.yml` | `8baf222be` | `83dae3b73` | `8baf222be` | `83dae3b73` | needs normal composition | `fix-postgres18-2769-a1` · `3928db889` |
| 13 | `docs/deployment/docker.mdx` | `a1230eb1c` | `ea3e331fd` | `a1230eb1c` | `ea3e331fd` | needs normal composition | `fix-compose-health-doc-2773-a1` · `d2c4d9ff1` |
| 14 | `docs/deployment/kubernetes.mdx` | `7b6263d4c` | `985166101` | `7b6263d4c` | `985166101` | needs normal composition | `fix-kubernetes-docs-2772-a1` · `f860aedec` |
| 15 | `docs/deployment/reverse-proxy-and-static-assets.mdx` | `3e9531c76` | `2a06114dc` | `3e9531c76` | `2a06114dc` | needs normal composition | `fix-static-smoke-2771-a1` · `f64572467` |
| 16 | `docs/operations/postgres.mdx` | `dac203e17` | `20e5e6bda` | `dac203e17` | `20e5e6bda` | needs normal composition | `fix-postgres18-2769-a1` · `d679eed4e` |
| 17 | `internal/docs/port-reports/qual-5250.md` | `6fe2aaa6f` | `b802f40c5` | `6fe2aaa6f` | `b802f40c5` | needs normal composition | `fix-5250-receipt-2760-a3-l2` · `3cd01f98d` |
| 18 | `internal/docs/pr-sweep/fix-2635-fallback-docs.md` | `ABSENT` | `bf52428a1` | `ABSENT` | `bf52428a1` | needs normal composition | `fix-2635-fallback-docs-a1` · `b757d8538` |
| 19 | `internal/docs/pr-sweep/frozen-release-train-map.md` | `ABSENT` | `85acf49d3` | `ABSENT` | `85acf49d3` | needs normal composition | `prepare-frozen-release-train-map-a1` · `c79afb5c0` |
| 20 | `internal/docs/pr-sweep/gate-2635-corrected.md` | `ABSENT` | `21cc8b33a` | `ABSENT` | `21cc8b33a` | needs normal composition | `gate-2635-corrected-a1` · `3debadf96` |
| 21 | `internal/docs/pr-sweep/gate-2635-dependencies-complete.md` | `ABSENT` | `0c6745ce3` | `ABSENT` | `0c6745ce3` | needs normal composition | `gate-2635-dependencies-complete-a1` · `f9dbf5720` |
| 22 | `internal/docs/pr-sweep/gate-2635-recovery-current.md` | `ABSENT` | `1d2972c46` | `ABSENT` | `1d2972c46` | needs normal composition | `gate-2635-recovery-current-a1` · `f87e5b341` |
| 23 | `internal/docs/pr-sweep/prepare-2635-current.md` | `ABSENT` | `50c1a2946` | `ABSENT` | `50c1a2946` | needs normal composition | `prepare-2635-current-a1` · `164acfad2` |
| 24 | `internal/docs/pr-sweep/prepare-2635-doc-index-repair.md` | `ABSENT` | `f64e81169` | `ABSENT` | `f64e81169` | needs normal composition | `prepare-2635-doc-index-repair-a3-l2` · `259dfd8dc` |
| 25 | `internal/docs/pr-sweep/prepare-2635-fixture-prerequisite.md` | `ABSENT` | `fad27acc0` | `ABSENT` | `fad27acc0` | needs normal composition | `prepare-2635-fixture-prerequisite-a1` · `ba62fc50c` |
| 26 | `internal/docs/pr-sweep/prepare-2635-typecheck-recovery.md` | `ABSENT` | `7d999c675` | `ABSENT` | `7d999c675` | needs normal composition | `prepare-2635-typecheck-recovery-a1` · `4324a3c72` |
| 27 | `internal/docs/pr-sweep/prepare-2680-current.md` | `ABSENT` | `1ce3b53a7` | `ABSENT` | `1ce3b53a7` | needs normal composition | `prepare-2680-current-a1` · `e5f734079` |
| 28 | `internal/docs/pr-sweep/prepare-deepseek-shape-2785.md` | `ABSENT` | `b0194484f` | `ABSENT` | `b0194484f` | needs normal composition | `prepare-deepseek-shape-2785-a1` · `35480ff0c` |
| 29 | `open-sse/executors/grok-web.js` | `c55802bcd` | `07d0a0075` | `7c8d85bf0` | `54eab21b8` | needs normal composition (mixed) | `fix-grok-final-state-2789-a1` · `5f6b8e7ec` |
| 30 | `open-sse/executors/perplexity-web.js` | `a136f34a6` | `05712f02c` | `a136f34a6` | `05712f02c` | needs normal composition | `fix-perplexity-prefix-scan-2788-a1` · `8180fa475` |
| 31 | `open-sse/handlers/fetch/index.js` | `1ebeb603b` | `7588bbf96` | `1ebeb603b` | `7588bbf96` | needs normal composition | `fix-context7-reference-2775-a1` · `595ffebb8` |
| 32 | `open-sse/handlers/ttsProviders/genericFormats.js` | `5f1dae353` | `d59bd224b` | `5f1dae353` | `d59bd224b` | needs normal composition | `fix-tts-abort-2770-a1` · `7211e893b` |
| 33 | `open-sse/handlers/ttsProviders/openai.js` | `4b38f14de` | `872d09fbe` | `4b38f14de` | `872d09fbe` | needs normal composition | `fix-tts-abort-2770-a1` · `7211e893b` |
| 34 | `open-sse/services/compression/engines/session-dedup/index.js` | `296f3f6fd` | `0208081f3` | `296f3f6fd` | `0208081f3` | needs normal composition | `fix-session-dedup-append-2782-a1` · `92d71e935` |
| 35 | `open-sse/services/usage/clinepass.js` | `03774ae5b` | `c0c1d0038` | `03774ae5b` | `c0c1d0038` | needs normal composition | `fix-quota-deadlines-part-2757-a1` · `4edd350af` |
| 36 | `open-sse/services/usage/github.js` | `b91eb4064` | `b21cf8f3d` | `b91eb4064` | `b21cf8f3d` | needs normal composition | `fix-copilot-counter-2754-a1` · `6bddd8e46` |
| 37 | `open-sse/services/usage/google.js` | `9e00e2f80` | `5e5279122` | `9e00e2f80` | `5e5279122` | needs normal composition | `fix-quota-deadlines-part-2757-a1` · `4edd350af` |
| 38 | `open-sse/services/usage/opencode-go.js` | `2018e2cb2` | `adec46e35` | `2018e2cb2` | `adec46e35` | needs normal composition | `fix-quota-deadlines-part-2757-a1` · `4edd350af` |
| 39 | `open-sse/services/usage/shared.js` | `ced104f10` | `678275175` | `ced104f10` | `678275175` | needs normal composition | `fix-quota-deadlines-part-2757-a1` · `4edd350af` |
| 40 | `open-sse/services/usage/synthetic.js` | `4b6d9d67d` | `c3ebe312c` | `4b6d9d67d` | `c3ebe312c` | needs normal composition | `fix-quota-deadlines-part-2757-a1` · `4edd350af` |
| 41 | `open-sse/utils/chatgptWebBrowserSession.js` | `1e1c053c9` | `12e010f3b` | `1e1c053c9` | `12e010f3b` | needs normal composition | `fix-chatgpt-comment-2762-a1` · `f9aa6d1df` |
| 42 | `open-sse/utils/cursorProtobuf.js` | `fce16aae1` | `d9a34c975` | `fce16aae1` | `d9a34c975` | needs normal composition | `fix-cursor-lengths-2755-a1` · `0fc6560a4` |
| 43 | `open-sse/utils/cursorToolMapping.js` | `c05e93342` | `a135e64c9` | `c05e93342` | `a135e64c9` | needs normal composition | `fix-cursor-scan-cost-2756-a1` · `b9fd5a57a` |
| 44 | `realtime-upgrade.cjs` | `3eb7d2909` | `4bb9b617a` | `3eb7d2909` | `4bb9b617a` | needs normal composition | `fix-realtime-proof-2767-a1` · `e5b169c4d` |
| 45 | `scripts/verify-static-assets.mjs` | `14019ce32` | `65dce12eb` | `14019ce32` | `65dce12eb` | needs normal composition | `fix-static-smoke-2771-a1` · `f64572467` |
| 46 | `src/app/api/cli-tools/openclaw-settings/route.js` | `3f2facd2d` | `d7b1a0d53` | `3f2facd2d` | `d7b1a0d53` | needs normal composition | authored merge resolution in `7b68f9b` |
| 47 | `src/app/api/usage/stream/route.js` | `af91f6651` | `139a0c9f6` | `af91f6651` | `139a0c9f6` | needs normal composition | `fix-usage-stream-close-2758-a1` · `190365e26` |
| 48 | `src/lib/combos/comboManagement.js` | `4ba6367a1` | `87bb1759d` | `4ba6367a1` | `87bb1759d` | needs normal composition | authored merge resolution in `7b68f9b` |
| 49 | `src/lib/db/repos/combosRepo.js` | `8536c2dbd` | `cb677ac5e` | `8536c2dbd` | `cb677ac5e` | needs normal composition | authored merge resolution in `7b68f9b` |
| 50 | `src/lib/network/outboundProxy.js` | `7f04b9b72` | `c73f0f4dd` | `7f04b9b72` | `c73f0f4dd` | needs normal composition | `fix-outbound-env-owner-2780-a1` · `8396cf503` |
| 51 | `src/lib/tunnel/cloudflare/cloudflared.js` | `0067246ed` | `687ab7ebb` | `0067246ed` | `687ab7ebb` | needs normal composition | `fix-tunnel-physical-start-2776-a1` · `b8652b02b` |
| 52 | `src/lib/tunnel/cloudflare/manager.js` | `21b6186f8` | `46e0e88e0` | `21b6186f8` | `46e0e88e0` | needs normal composition | `fix-tunnel-physical-start-2776-a1` · `b8652b02b` |
| 53 | `src/lib/tunnel/tailscale/manager.js` | `3106190cd` | `5502aa228` | `3106190cd` | `5502aa228` | needs normal composition | `fix-tailscale-watchdog-2776-a1` · `35467edd0` |
| 54 | `src/mitm/server.js` | `f494a2135` | `ecc84a14c` | `f494a2135` | `ecc84a14c` | needs normal composition | `fix-mitm-utf8-2784-a1` · `54aa25a02` |
| 55 | `src/shared/services/initializeApp.js` | `47419962b` | `fcc64a41d` | `47419962b` | `fcc64a41d` | needs normal composition | authored merge resolution in `7b68f9b` |
| 56 | `src/shared/ui/components/Modal.jsx` | `e5dac2532` | `ec6fc8f56` | `ec6fc8f56` | `ec6fc8f56` | unchanged | `fix-modal-reverse-group-2792-a1` · `fea2a2005` |
| 57 | `src/sse/handlers/fetch.js` | `1caadb655` | `af9491056` | `1caadb655` | `af9491056` | needs normal composition | `fix-context7-route-2775-a1` · `d61176853` |
| 58 | `src/sse/handlers/tts.js` | `422b0da78` | `3641d9dc0` | `422b0da78` | `3641d9dc0` | needs normal composition | authored merge resolution in `7b68f9b` |
| 59 | `tests/unit/adobe-firefly-api-onboarding.test.js` | `4ff03739f` | `eb120961a` | `4ff03739f` | `eb120961a` | needs normal composition | `fix-firefly-fixture-isolation-2790-a1` · `4f069e296` |
| 60 | `tests/unit/adobe-firefly-web-registration.test.js` | `96f950484` | `9b214f42b` | `96f950484` | `9b214f42b` | needs normal composition | `fix-firefly-fixture-isolation-2790-a1` · `4f069e296` |
| 61 | `tests/unit/arch-a2287t.test.js` | `d65f93e15` | `6c82b43fc` | `d65f93e15` | `6c82b43fc` | needs normal composition | `fix-openclaw-preservation-2783-a3-l2` · `0165c6161` |
| 62 | `tests/unit/chatgpt-web-browser-session.test.js` | `01b8d9c9e` | `4f8a38274` | `01b8d9c9e` | `4f8a38274` | needs normal composition | `fix-chatgpt-settlement-2762-a1` · `bd12601ce` |
| 63 | `tests/unit/cli-package-predicate-boundary.test.js` | `ABSENT` | `b82a52412` | `ABSENT` | `b82a52412` | needs normal composition | `fix-cli-package-boundary-2781-a1` · `893dbe5b9` |
| 64 | `tests/unit/cli-port-ownership.test.js` | `ABSENT` | `017ab58cc` | `ABSENT` | `017ab58cc` | needs normal composition | `fix-cli-port-owner-2778-a1` · `0f46dfe5e` |
| 65 | `tests/unit/cli-tools-generic-settings.test.js` | `9a0a22c68` | `71812db16` | `9a0a22c68` | `71812db16` | needs normal composition | `fix-openclaw-preservation-2783-a3-l2` · `0165c6161` |
| 66 | `tests/unit/cli-tray-quit-cleanup.test.js` | `ABSENT` | `36c99d474` | `ABSENT` | `36c99d474` | needs normal composition | `fix-cli-tray-quit-2777-a1` · `9b0a682e2` |
| 67 | `tests/unit/clinepass-usage.test.js` | `1bd6adcae` | `0f672cfbe` | `1bd6adcae` | `0f672cfbe` | needs normal composition | `fix-quota-deadlines-part-2757-a1` · `4edd350af` |
| 68 | `tests/unit/combo-empty-json-failover-port.test.js` | `c260c145a` | `45b8a841c` | `c260c145a` | `45b8a841c` | needs normal composition | `fix-combo-retry-2766-a1` · `30ccecb27` |
| 69 | `tests/unit/combo-fusion.test.js` | `bf236e8b1` | `24bee0347` | `bf236e8b1` | `24bee0347` | needs normal composition | `fix-fusion-input-2763-a1` · `5117ab9ef` |
| 70 | `tests/unit/combo-management.test.js` | `d497175c9` | `bef487b55` | `d497175c9` | `bef487b55` | needs normal composition | `fix-combo-identity-2765-a1` · `4958fd9a4` |
| 71 | `tests/unit/compression/session-dedup.test.js` | `d7d231523` | `13a5b7cf5` | `d7d231523` | `13a5b7cf5` | needs normal composition | `fix-session-dedup-append-2782-a1` · `92d71e935` |
| 72 | `tests/unit/context7-fetch-route-reference.test.js` | `ABSENT` | `1acfb8859` | `ABSENT` | `1acfb8859` | needs normal composition | `fix-context7-route-2775-a1` · `d61176853` |
| 73 | `tests/unit/cursor-agent-exec-request.test.js` | `dbff58680` | `6a06bc59e` | `dbff58680` | `6a06bc59e` | needs normal composition | `fix-cursor-framing-2756-a1` · `29dd599e6` |
| 74 | `tests/unit/cursor-agent-proto.test.js` | `f64ed8239` | `29920a97e` | `f64ed8239` | `29920a97e` | needs normal composition | `fix-cursor-lengths-2755-a1` · `0fc6560a4` |
| 75 | `tests/unit/cursor-tool-mapping.test.js` | `48aef4573` | `e6e464e2f` | `48aef4573` | `e6e464e2f` | needs normal composition | `fix-cursor-scan-cost-2756-a1` · `b9fd5a57a` |
| 76 | `tests/unit/github-credit-limit.test.js` | `457f251c0` | `5ae5e4b67` | `457f251c0` | `5ae5e4b67` | needs normal composition | `fix-copilot-counter-2754-a1` · `6bddd8e46` |
| 77 | `tests/unit/grok-web-final-after-thinking.test.js` | `ABSENT` | `81fb15664` | `ABSENT` | `81fb15664` | needs normal composition | `fix-grok-final-state-2789-a1` · `5f6b8e7ec` |
| 78 | `tests/unit/mitm-utf8-model-extraction.test.js` | `ABSENT` | `c92f0cdca` | `ABSENT` | `c92f0cdca` | needs normal composition | `fix-mitm-utf8-2784-a1` · `54aa25a02` |
| 79 | `tests/unit/modal-radio-tab-boundary.test.js` | `ABSENT` | `5c362dab5` | `5c362dab5` | `5c362dab5` | unchanged | `fix-modal-reverse-group-2792-a1` · `fea2a2005` |
| 80 | `tests/unit/omni-context7-library-reference-hardening.test.js` | `17fdd7bb6` | `ee0d083f1` | `17fdd7bb6` | `ee0d083f1` | needs normal composition | `fix-context7-reference-2775-a1` · `595ffebb8` |
| 81 | `tests/unit/openclaw-config-preservation.test.js` | `ABSENT` | `c15ef1f6b` | `ABSENT` | `c15ef1f6b` | needs normal composition | `fix-openclaw-preservation-2783-a1` · `831365f6a` |
| 82 | `tests/unit/outbound-proxy-env-ownership.test.js` | `ABSENT` | `783a563a6` | `ABSENT` | `783a563a6` | needs normal composition | `fix-outbound-env-owner-2780-a1` · `8396cf503` |
| 83 | `tests/unit/perplexity-stream-cleaning.test.js` | `ABSENT` | `e0cda261f` | `ABSENT` | `e0cda261f` | needs normal composition | `fix-perplexity-prefix-scan-2788-a1` · `8180fa475` |
| 84 | `tests/unit/port-2848-claude-usage-poll-timeout.test.js` | `cff82974c` | `26f0cc373` | `cff82974c` | `26f0cc373` | needs normal composition | `fix-quota-deadlines-part-2757-a1` · `4edd350af` |
| 85 | `tests/unit/port9r-combo-cycles-1434.test.js` | `62d566346` | `b40382917` | `62d566346` | `b40382917` | needs normal composition | `fix-combo-createdat-2765-a1` · `f7ce77cfc` |
| 86 | `tests/unit/process-scan.test.js` | `b1082ca95` | `c91e21023` | `b1082ca95` | `c91e21023` | needs normal composition | `fix-cli-port-owner-2778-a1` · `0f46dfe5e` |
| 87 | `tests/unit/realtime-ws.test.js` | `3a847c8c3` | `a3d975c14` | `3a847c8c3` | `a3d975c14` | needs normal composition | `fix-realtime-proof-2767-a1` · `e5b169c4d` |
| 88 | `tests/unit/review-static-smoke-isolation.test.js` | `ABSENT` | `a0a707f1c` | `ABSENT` | `a0a707f1c` | needs normal composition | `fix-smoke-fixture-env-2771-a1` · `eb99ea8eb` |
| 89 | `tests/unit/review-tts-abort.test.js` | `ABSENT` | `5c76768fd` | `ABSENT` | `5c76768fd` | needs normal composition | `fix-tts-abort-2770-a1` · `7211e893b` |
| 90 | `tests/unit/review-w-compose-default.test.js` | `59c41d22c` | `6304750e8` | `59c41d22c` | `6304750e8` | needs normal composition | `fix-postgres18-2769-a1` · `3928db889` |
| 91 | `tests/unit/review-x-usage-stream-shared.test.js` | `8555a6182` | `0ae13cee5` | `8555a6182` | `0ae13cee5` | needs normal composition | `fix-usage-stream-close-2758-a1` · `190365e26` |
| 92 | `tests/unit/tts-route-abort.test.js` | `ABSENT` | `51e8021be` | `ABSENT` | `51e8021be` | needs normal composition | `fix-tts-route-abort-2770-a1` · `47ec426a6` |
| 93 | `tests/unit/tunnel-deferred-start.test.js` | `ABSENT` | `f79829f66` | `ABSENT` | `f79829f66` | needs normal composition | `fix-tunnel-physical-start-2776-a1` · `b8652b02b` |
| 94 | `tests/unit/tunnel-operation-ownership.test.js` | `ABSENT` | `fe2cc08ab` | `ABSENT` | `fe2cc08ab` | needs normal composition | `fix-tunnel-physical-start-2776-a1` · `b8652b02b` |
| 95 | `tests/unit/tunnel-watchdog-funnel-recovery.test.js` | `ABSENT` | `bacbf8d1a` | `ABSENT` | `bacbf8d1a` | needs normal composition | `fix-watchdog-internet-cancel-2776-a1` · `1eb9e0641` |
| 96 | `tests/unit/usage-stream-cleanup.test.js` | `cac4ddbb3` | `49cdb975b` | `cac4ddbb3` | `49cdb975b` | needs normal composition | `fix-usage-stream-close-2758-a1` · `190365e26` |

## 5. Provenance of the accepted source's own four manual conflict resolutions

Reproducing the accepted merge with the same inert tool (`git merge-tree --write-tree --messages
47133906f3 73757cb4`) reproduces an automatic merge tree `7b8e8ac948af6f9d29c32b47e1cb982970794df7`
with exactly four content conflicts. Diffing that automatic tree against the accepted tree
`7faabb82cf38b378acf0840dabbf0af1881d1f1d` shows exactly four differing paths, which confirms the
four manual resolutions independently of the retained review note.

| Conflict path | Base `1a790a2b` | Private side | Public side `73757cb4` | Accepted resolution |
|---|---|---|---|---|
| `cli/README.md` | `cc1a606ae` | `fcd1d6ac1` | `48e54eef6` | `209f13fad6` — authored third blob |
| `open-sse/services/combo.js` | `d3bcd9d19` | `8e863da24` | `fc4881ad1` | `fc4881ad1` — public side kept |
| `open-sse/services/combo/affinity.js` | absent (add/add) | `0e0a4a432` | `01f11dc93` | public side kept |
| `src/lib/combos/comboManagement.js` | `d73ad4bde` | `87081dca` | `4ba6367a1` | `87bb1759d` — authored third blob |

Seven of the 96 owned paths carry an accepted blob that equals neither the private side nor the
public side: `cli/README.md`, `cli/cli.js`, `src/app/api/cli-tools/openclaw-settings/route.js`,
`src/lib/combos/comboManagement.js`, `src/lib/db/repos/combosRepo.js`,
`src/shared/services/initializeApp.js` and `src/sse/handlers/tts.js`. Two of them
(`cli/README.md`, `src/lib/combos/comboManagement.js`) are the authored conflict resolutions above.
The other five were auto-merged by Git with both sides contributing, so their accepted blobs are
mechanically correct merge results rather than manual writes. All five land on current public
byte-for-byte (section 6).

**Composition consequence.** `open-sse/services/combo.js` and `open-sse/services/combo/affinity.js`
are **not** among the 96 owned paths: the accepted merge resolved both to the public-side blob.
The frozen delta therefore owns no change to `combo.js`, even though four owned test files in
group G carry the frozen `#2763` fusion and `#2766` classified-retry assertions that exercise it.
That production file belongs to Sync's claim; see section 8.

## 6. Composition onto current public: conflicts and the one mixed path

The inert three-way merge of current public with the accepted source returns:

```
git merge-tree --write-tree --messages 5d326c664c 7b68f9b3bd
6d4e1f6ae05aa990b84311e692d130a2e8875c2c

Auto-merging open-sse/executors/grok-web.js
```

* **Conflict count: 0.** The merge exits `0` and produces no `CONFLICT` entries.
* One path needed a content-level merge: `open-sse/executors/grok-web.js`.
* A conflict-marker scan over all 96 owned paths in the merged tree finds **zero** markers, and a
  whole-tree scan of `6d4e1f6a` is clean.

For 93 of the 96 paths the merged blob is byte-identical to the accepted blob, because current
public has not touched those paths since `73757cb4`. Only `open-sse/executors/grok-web.js` needs an
authored composition.

### 6.1 `open-sse/executors/grok-web.js` — exact conflict analysis

| Side | Blob | Change |
|---|---|---|
| Base `73757cb4` | `c55802bcd` | starting point |
| Accepted `7b68f9b` | `07d0a0075` | frozen `#2789` fix, `@@ -186,8 +186,13 @@`: the thinking-phase close becomes `if (thinkOpened) { if (isThinkingModel && message) yield { thinking: message }; thinkOpened = false; }`, with an added comment explaining that a non-thinking model must not stay flagged or a later unmarked final answer would be swallowed as another thought |
| Current public `5d326c66` | `7c8d85bf0` | public executor-guard refactor, introduced by the public PR2797 branch commit `30b83b9a061f716e82a64f749368d2ba19c476ca` (`merge: preserve published executor guards in Badge consolidation`): `BaseExecutor` → `WebSessionExecutor`, `createExecutorSender` → `transport.sendBillable`, and the separated quota-refusal / caller-abort rethrow at `@@ -385,14 +383,21 @@` |
| Merged `6d4e1f6a` | `54eab21b8` | third value; contains **both** changes |

The two hunks do not overlap textually: the frozen change is inside `extractContent` around line
193, the public change is at the module header (line 1), the class declaration (line 304) and the
send/`catch` block (line 383). The merged blob keeps `import { WebSessionExecutor } from
"./webSessionBase.js"` at line 1, `export class GrokWebExecutor extends WebSessionExecutor` at line
304, and the frozen `if (thinkOpened) { if (isThinkingModel && message) yield { thinking: message };
thinkOpened = false; }` at lines 193–195.

**This is not a conflict to resolve; it is a composition to author.** The merged blob is a new
third value that no reviewed head ever carried, so it needs its own source review before any gate.
It is deliberately left unresolved here: this unit does not author runtime.

## 7. Ownership overlap — exact list, not a blanket hold

### 7.1 Sync — RTK `#5133` and attribution `#4850`

Sync's claimed paths, read from the Sync lane records:

| Claimed path | Present in public `5d326c66` | In the 96 owned paths |
|---|---|---|
| `open-sse/services/combo.js` | yes | no |
| `src/sse/handlers/chat/singleModel.js` | yes | no |
| `src/sse/handlers/chat/singleModel/postProcess.js` | yes | no |
| `src/sse/handlers/chat/combo.js` | yes | no |
| `open-sse/services/model.js` | yes | no |
| `open-sse/services/routeAttribution.js` | yes | no |
| `open-sse/config/routeAttribution.js` | yes | no |
| `open-sse/utils/routeResponseHeaders.js` | yes | no |
| `tests/unit/rtk-git-diff-5133.test.js` | no (Sync-private) | no |
| `tests/unit/rtk-log-status-5133.test.js` | no (Sync-private) | no |
| `tests/unit/rtk-remaining-filters-5133.test.js` | no (Sync-private) | no |

**Exact overlap with the 96 owned paths: empty.** No Sync-claimed file is owned by the frozen
delta, and the frozen delta does not own `combo.js`. The only public `#5133` fixture in the tree is
`tests/unit/rtk-test-runners-5133.test.js`, which is not owned by the frozen delta either.

The one coupling worth recording: four owned test files in group G
(`tests/unit/combo-empty-json-failover-port.test.js`, `tests/unit/combo-fusion.test.js`,
`tests/unit/combo-management.test.js`, `tests/unit/port9r-combo-cycles-1434.test.js`) exercise
`open-sse/services/combo.js`, which Sync owns. Carrying those test files therefore changes the
public expectation for a Sync-owned production file even though the frozen delta does not change
that file itself. That is a shared-expectation coupling to reconcile, not a path collision.

### 7.2 Auth — auth / executor / native registration batch

Auth's registration batches claim 754 path entries, of which the overwhelming majority are
batch-wide globs. Expanding those claims against the 96 owned paths yields **16 matches, every one
of them through a glob, and zero through a concrete per-file claim**:

| Owned path | Only matching Auth claim | Concrete Auth claim? |
|---|---|---|
| `open-sse/handlers/fetch/index.js` | `open-sse/handlers/**` | no |
| `open-sse/handlers/ttsProviders/genericFormats.js` | `open-sse/handlers/**` | no |
| `open-sse/handlers/ttsProviders/openai.js` | `open-sse/handlers/**` | no |
| `src/app/api/cli-tools/openclaw-settings/route.js` | `src/**` | no |
| `src/app/api/usage/stream/route.js` | `src/**` | no |
| `src/lib/combos/comboManagement.js` | `src/**` | no |
| `src/lib/db/repos/combosRepo.js` | `src/**` | no |
| `src/lib/network/outboundProxy.js` | `src/**` | no |
| `src/lib/tunnel/cloudflare/cloudflared.js` | `src/**` | no |
| `src/lib/tunnel/cloudflare/manager.js` | `src/**` | no |
| `src/lib/tunnel/tailscale/manager.js` | `src/**` | no |
| `src/mitm/server.js` | `src/**` | no |
| `src/shared/services/initializeApp.js` | `src/**` | no |
| `src/shared/ui/components/Modal.jsx` | `src/**` | no |
| `src/sse/handlers/fetch.js` | `src/**` | no |
| `src/sse/handlers/tts.js` | `src/**` | no |

Auth's concrete per-file claims — the executor files (`open-sse/executors/claude.js`,
`open-sse/executors/codex.js`, `open-sse/executors/default.js`, `open-sse/executors/index.js`,
`open-sse/executors/muse-code.js`, `open-sse/executors/windsurf.js`, `open-sse/executors/xai.js`,
`open-sse/executors/grok-cli.js` and the provider-glob executors), the native handler cores
(`open-sse/handlers/sttCore.js`, `open-sse/handlers/ttsCore.js`,
`open-sse/handlers/mediaRegistry.js`, `open-sse/handlers/localBatchExecutor.js`,
`open-sse/handlers/nativeModelSlots.cjs`), the OAuth provider modules under `src/lib/oauth/**`,
`open-sse/providers/registry/**` and `open-sse/config/**` — **do not intersect the 96 owned paths
at all**.

`open-sse/executors/grok-web.js` and `open-sse/executors/perplexity-web.js` are in the frozen set,
and neither is named in any Auth claim. `open-sse/handlers/fetch/index.js` and
`open-sse/handlers/ttsProviders/**` are in the frozen set and are covered only by Auth's
`open-sse/handlers/**` glob, not by any concrete claim.

**Exact overlap with the Auth batch: 16 paths, all glob-only; 0 paths with a concrete Auth
claim.** No blanket hold is warranted and none is recorded. The parent should reconcile the 16
glob-covered paths against Auth's actual in-flight writes before the next source unit.

### 7.3 Public renderer, Modal and canonical history — preserved

The public UI lineage (PR2748 Toggle, PR2797 Badge, PR2801 Input, PR2802 Button, PR2803 Select,
PR2804 remaining renderers) is owned by public main, not by the frozen delta. Its 46-path union
intersects the 96 owned paths in exactly **one** path: `src/shared/ui/components/Modal.jsx`, whose
current public blob `ec6fc8f565c7a32175186b505505c49ee80778fc` already equals the accepted blob, so
it is `UNCHANGED` and carries no delta.

None of the following are owned by the frozen delta, so the frozen delta cannot regress them:
`src/shared/components/Button.js`, `src/shared/components/ButtonRenderer.jsx`,
`src/shared/components/Input.js`, `src/shared/components/Select.js`,
`src/shared/components/SelectValue.jsx`, `src/shared/components/SegmentedControl.js`,
`src/shared/components/Toggle.js`, `src/shared/ui/components/Badge.jsx`,
`src/shared/ui/components/Button.jsx`, `src/shared/ui/components/Input.jsx`,
`src/shared/ui/components/InputControl.jsx`, `src/shared/ui/components/Select.jsx`,
`src/shared/ui/components/SegmentedControl.jsx`, `src/shared/ui/components/SegmentRenderer.jsx`,
`src/shared/ui/components/SwitchRenderer.jsx`, `src/shared/ui/components/Toggle.jsx`,
`src/shared/ui/components/useSwitchDescription.js`, `tests/e2e/storybook-surfaces.json`, and the
canonical inventory files `internal/docs/2305-dashboard-cleanup.md`,
`internal/docs/2305-original19-disposition-evidence.md`,
`internal/docs/2305-primitive-importers.tsv` and `internal/docs/2305-remaining-renderers.md`.

The frozen delta's own Modal content is limited to the radio/tab boundary, and its test
`tests/unit/modal-radio-tab-boundary.test.js` is likewise already public at
`5c362dab5fcbd8c332514fc3babd537e48088225`.

### 7.4 Separate website slice — recorded only

The website accepted slice `08c017e76d959de4d9b434352d733154a579d569` (tree
`47ae7b474ba5b38fd8ecf212f07c69397e281103`, parents `86d035cf6b7f3543b1b1f5af3890792eec16a80e`
and `65c8a09944b267d02f5d9489d77c0b5c72520561`) is an independent three-path slice:

* `website/tests/docs.spec.mjs`
* `website/tests/home-readiness.mjs`
* `website/tests/marketing.spec.mjs`

It is recorded here for traceability only. It was not executed, not adopted, not composed and not
counted in the 96 owned paths.

## 8. Bounded proposed grouping and test-selector input union

Proposed grouping of the 96 owned paths for the next source unit. The grouping is by production
area, and each group's owned test files follow the production path they were authored against. The
selector union is the union of the owned test paths and the public test files that import an owned
production path (resolved by exact module specifier, not by substring). This is a proposal for the
parent's next unit; nothing here is executed.

| Group | Scope | Owned paths | Production | Owned tests | Public test files importing the group's production paths | Selector union |
|---|---|---|---|---|---|---|
| A | CLI package boundary and predicate isolation | 15 | 11 | 4 | 10 | 14 |
| B | Deployment, Compose and documentation | 18 | 17 | 1 | 0 | 1 |
| C | Executors, fetch and TTS handlers | 13 | 7 | 6 | 37 | 43 |
| D | Usage accounting services | 9 | 6 | 3 | 12 | 15 |
| E | Compression session dedup | 2 | 1 | 1 | 1 | 2 |
| F | Cursor and ChatGPT web utilities | 7 | 3 | 4 | 21 | 25 |
| G | Combo management and combo persistence | 6 | 2 | 4 | 11 | 15 |
| H | Outbound proxy, tunnel and MITM | 10 | 5 | 5 | 11 | 16 |
| I | App wiring, API routes and static-asset verification | 14 | 5 | 9 | 1 | 10 |
| J | Modal UI boundary (already public) | 2 | 1 | 1 | 0 | 1 |
| | **Total** | **96** | **58** | **38** | **104** | **134** |

The 104 public importers and the 38 owned test paths overlap on 8 files, so the de-duplicated
selector union is **134** test files. The per-group selector column sums to exactly 134: no public
test file is claimed by two groups.

Group J needs no composition work: both of its paths are already public at the accepted blobs.

### 8.1 Group membership

**Group A — CLI package boundary and predicate isolation (15).**
`cli/README.md`, `cli/cli.js`, `cli/src/cli/menus/combos.js`, `cli/src/cli/tray/tray.js`,
`cli/src/cli/utils/apiKeyExpiry.js`, `cli/src/cli/utils/comboModelId.js`,
`cli/src/cli/utils/format.js`, `cli/src/cli/utils/input.js`, `cli/src/cli/utils/menuHelper.js`,
`cli/src/lib/processScan.js`, `cli/src/shared/utils/typeChecks.cjs`;
`tests/unit/cli-package-predicate-boundary.test.js`, `tests/unit/cli-port-ownership.test.js`,
`tests/unit/cli-tray-quit-cleanup.test.js`, `tests/unit/process-scan.test.js`.

**Group B — Deployment, Compose and documentation (18).**
`docker-compose.postgres.yml`, `docs/deployment/docker.mdx`, `docs/deployment/kubernetes.mdx`,
`docs/deployment/reverse-proxy-and-static-assets.mdx`, `docs/operations/postgres.mdx`,
`internal/docs/port-reports/qual-5250.md`, `internal/docs/pr-sweep/fix-2635-fallback-docs.md`,
`internal/docs/pr-sweep/frozen-release-train-map.md`, `internal/docs/pr-sweep/gate-2635-corrected.md`,
`internal/docs/pr-sweep/gate-2635-dependencies-complete.md`,
`internal/docs/pr-sweep/gate-2635-recovery-current.md`, `internal/docs/pr-sweep/prepare-2635-current.md`,
`internal/docs/pr-sweep/prepare-2635-doc-index-repair.md`,
`internal/docs/pr-sweep/prepare-2635-fixture-prerequisite.md`,
`internal/docs/pr-sweep/prepare-2635-typecheck-recovery.md`,
`internal/docs/pr-sweep/prepare-2680-current.md`,
`internal/docs/pr-sweep/prepare-deepseek-shape-2785.md`;
`tests/unit/review-w-compose-default.test.js`.

**Group C — Executors, fetch and TTS handlers (13).**
`open-sse/executors/grok-web.js`, `open-sse/executors/perplexity-web.js`,
`open-sse/handlers/fetch/index.js`, `open-sse/handlers/ttsProviders/genericFormats.js`,
`open-sse/handlers/ttsProviders/openai.js`, `src/sse/handlers/fetch.js`, `src/sse/handlers/tts.js`;
`tests/unit/context7-fetch-route-reference.test.js`,
`tests/unit/grok-web-final-after-thinking.test.js`,
`tests/unit/omni-context7-library-reference-hardening.test.js`,
`tests/unit/perplexity-stream-cleaning.test.js`, `tests/unit/review-tts-abort.test.js`,
`tests/unit/tts-route-abort.test.js`. Group C contains the single mixed path and is the one group
that needs authored composition.

**Group D — Usage accounting services (9).**
`open-sse/services/usage/clinepass.js`, `open-sse/services/usage/github.js`,
`open-sse/services/usage/google.js`, `open-sse/services/usage/opencode-go.js`,
`open-sse/services/usage/shared.js`, `open-sse/services/usage/synthetic.js`;
`tests/unit/clinepass-usage.test.js`, `tests/unit/github-credit-limit.test.js`,
`tests/unit/port-2848-claude-usage-poll-timeout.test.js`.

**Group E — Compression session dedup (2).**
`open-sse/services/compression/engines/session-dedup/index.js`;
`tests/unit/compression/session-dedup.test.js`.

**Group F — Cursor and ChatGPT web utilities (7).**
`open-sse/utils/chatgptWebBrowserSession.js`, `open-sse/utils/cursorProtobuf.js`,
`open-sse/utils/cursorToolMapping.js`; `tests/unit/chatgpt-web-browser-session.test.js`,
`tests/unit/cursor-agent-exec-request.test.js`, `tests/unit/cursor-agent-proto.test.js`,
`tests/unit/cursor-tool-mapping.test.js`.

**Group G — Combo management and combo persistence (6).**
`src/lib/combos/comboManagement.js`, `src/lib/db/repos/combosRepo.js`;
`tests/unit/combo-empty-json-failover-port.test.js`, `tests/unit/combo-fusion.test.js`,
`tests/unit/combo-management.test.js`, `tests/unit/port9r-combo-cycles-1434.test.js`.

**Group H — Outbound proxy, tunnel and MITM (10).**
`src/lib/network/outboundProxy.js`, `src/lib/tunnel/cloudflare/cloudflared.js`,
`src/lib/tunnel/cloudflare/manager.js`, `src/lib/tunnel/tailscale/manager.js`, `src/mitm/server.js`;
`tests/unit/mitm-utf8-model-extraction.test.js`, `tests/unit/outbound-proxy-env-ownership.test.js`,
`tests/unit/tunnel-deferred-start.test.js`, `tests/unit/tunnel-operation-ownership.test.js`,
`tests/unit/tunnel-watchdog-funnel-recovery.test.js`.

**Group I — App wiring, API routes and static-asset verification (14).**
`realtime-upgrade.cjs`, `scripts/verify-static-assets.mjs`,
`src/app/api/cli-tools/openclaw-settings/route.js`, `src/app/api/usage/stream/route.js`,
`src/shared/services/initializeApp.js`; `tests/unit/adobe-firefly-api-onboarding.test.js`,
`tests/unit/adobe-firefly-web-registration.test.js`, `tests/unit/arch-a2287t.test.js`,
`tests/unit/cli-tools-generic-settings.test.js`, `tests/unit/openclaw-config-preservation.test.js`,
`tests/unit/realtime-ws.test.js`, `tests/unit/review-static-smoke-isolation.test.js`,
`tests/unit/review-x-usage-stream-shared.test.js`, `tests/unit/usage-stream-cleanup.test.js`.

**Group J — Modal UI boundary, already public (2).**
`src/shared/ui/components/Modal.jsx`, `tests/unit/modal-radio-tab-boundary.test.js`.

### 8.2 Test-selector input union

The bounded selector union for the next source unit is **134 test files**: the 38 owned test paths
plus the 104 public test files that import an owned production path, minus the 8 files that are
both. The union is exact — module specifiers are resolved, not matched by substring.

Thirty-two owned production paths have no public test that imports them. Their coverage comes
from the owned test files and from behaviour-level assertions rather than direct imports:

`cli/README.md`, `cli/cli.js`, `cli/src/cli/utils/format.js`,
`cli/src/shared/utils/typeChecks.cjs`, `docker-compose.postgres.yml`,
`docs/deployment/docker.mdx`, `docs/deployment/kubernetes.mdx`,
`docs/deployment/reverse-proxy-and-static-assets.mdx`, `docs/operations/postgres.mdx`,
`internal/docs/port-reports/qual-5250.md`, the eleven `internal/docs/pr-sweep/*` files,
`open-sse/handlers/ttsProviders/openai.js`, `open-sse/services/usage/github.js`,
`open-sse/services/usage/shared.js`, `open-sse/services/usage/synthetic.js`,
`realtime-upgrade.cjs`, `src/app/api/cli-tools/openclaw-settings/route.js`,
`src/app/api/usage/stream/route.js`, `src/lib/tunnel/cloudflare/manager.js`,
`src/lib/tunnel/tailscale/manager.js`, `src/shared/services/initializeApp.js`,
`src/shared/ui/components/Modal.jsx`.

Group B includes deployment configuration (`docker-compose.postgres.yml`) and its regression
test alongside documentation; it is not eligible for a documentation-only gate exemption.
The listed direct-import selector is a planning input, not the complete required related-test
union. Preserve the repository reduced gate and applicable Compose/deployment validation,
including `tests/unit/review-w-compose-default.test.js`; `check:docs` does not replace them.

## 9. Unmet scope and open items

1. **No runtime was authored or resolved.** The merged tree `6d4e1f6ae05aa990b84311e692d130a2e8875c2c`
   is a merge-tree artifact, not a reviewed head. It has no gate, no commit and no source review.
2. **`open-sse/executors/grok-web.js` still needs an authored composition** (section 6.1) and a
   fresh source review of the merged third value. Its merged blob `54eab21b869db695638d4f4e0a82847a6b74efcc`
   is the only blob in this recovery that no reviewed head ever carried.
3. **The parent must reconcile the exact overlaps before the next source unit**: the 16 glob-only
   Auth paths (section 7.2) and the group G test-to-`combo.js` expectation coupling (section 7.1).
4. **The original nineteen-importer consolidation, browser acceptance and aggregate readiness
   remain open.** They were already open before this unit and are unchanged by it.
5. **The frozen `#2789` grok thinking-phase fix has no native qualification.** The prior 129 attempt
   is UNQUALIFIED: both checks runs failed only batch 3 on the stale Modal source hash in
   `1300-v5-storybook-inventory.test.js`. The full retained log and its SHA256 are preserved in
   `.orq/review/fix-reviews/review-2793-composition-7b68-current.md`. The whole 129-batch suite was
   **not** rerun here and no old receipt was borrowed.
6. **The website slice was recorded only** (section 7.4). It was not executed and not adopted.
7. **Nothing was pushed, merged or published.** No PR was opened. No `.orq` file was modified.

## 10. Reproduction

All commands are read-only with respect to refs and worktrees, except `merge-tree --write-tree`,
which writes tree objects only.

```sh
git rev-parse 5d326c664c^{tree} 7b68f9b3bd^{tree} 73757cb4^{tree}
git merge-base 5d326c664c 7b68f9b3bd            # -> 73757cb4cbd9acfbfebb07c5af270428306f1c35
git diff --name-only 73757cb4 7b68f9b | wc -l  # -> 96
git merge-tree --write-tree --messages 5d326c664c 7b68f9b3bd
# -> 6d4e1f6ae05aa990b84311e692d130a2e8875c2c, exit 0, zero CONFLICT entries
git merge-tree --write-tree --messages 47133906f3 73757cb4
# -> 7b8e8ac948af6f9d29c32b47e1cb982970794df7 with 4 conflicts
git diff --name-only 7b8e8ac948af6f9d29c32b47e1cb982970794df7 7faabb82cf38b378acf0840dabbf0af1881d1f1d
# -> the four manual conflict resolutions
```
