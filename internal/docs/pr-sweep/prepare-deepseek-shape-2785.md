Verdict: READY FOR REVIEW (preparation only, not a product qualification)
Issue: #2785
Task: Prepare the DeepSeek TUI config-shape correction off the High integration. The side branch carries the source and test change only. The parent owns review, the native gate and the explicit Sync handoff before composition.

Side branch: sweep/2785-source
Base: 1a790a2b16380245b33774e6c019407c1e00e252
Base tree: 32dd2746bd89ba5c56d7f126fbf56a1df6a128ad
Side head: 9c944650dd224a10472f4e5f3759bffd0e743687
Side tree: eba6811264192b7f5a198b096aff0bd35603d7aa
Side parents: 1a790a2b16380245b33774e6c019407c1e00e252 (single parent, no merge)
Origin branch of this worktree: orq/tp7i2n/prepare-deepseek-shape-2785-a1 at adb133a90e95b2f0fc36aa307f0bb76bb06940fa, which carries this report only.
The broad Review integration was not merged into the side branch. The side branch is the public base plus one commit.

Delta vs base, 3 paths:
- src/app/api/cli-tools/deepseek-tui-settings/route.js
- src/app/(dashboard)/dashboard/cli-tools/components/DeepSeekTuiToolCard.js
- tests/unit/deepseek-tui-config-shape.test.js
3 files changed, 268 insertions, 5 deletions.

Blobs at side head:
- ad53e363cd237b2823e89cffabe4bbf69c0c66ac src/app/api/cli-tools/deepseek-tui-settings/route.js
- c86f6426ee10251a833261f21c79841474d256e6 src/app/(dashboard)/dashboard/cli-tools/components/DeepSeekTuiToolCard.js
- ac69cac89e27b13f4906fc327d8f4b484baf5702 tests/unit/deepseek-tui-config-shape.test.js

Root cause:
confbox 0.3.1 parseTOML maps the [providers.openai] table to nested tables, so the managed provider in a parsed document is at config.providers.openai. A parsed TOML document never carries a flat "providers.openai" key.
- The route read config["providers.openai"], so has9RouterConfig always missed and the route always reported has9Router false.
- The card read deepseekStatus.settings["providers.openai"] at four sites: the config status used by the badge, the stored-model effect, and the two "Current" endpoint cells.
Together this kept the dashboard card blind to the configured endpoint and the stored model, and the Reset button (disabled={!deepseekStatus?.has9Router}) was permanently disabled even after a successful Apply.

Change:
- Route: has9RouterConfig now reads config.providers?.openai.
- Card: a new getOpenaiProvider(settings) helper returns settings?.providers?.openai, used at the same four sites.
- Preserved unchanged: the parser (confbox parseTOML and stringifyTOML), the stored keys (provider, and the [providers.openai] table with base_url, api_key and model), redaction (redactSecrets still redacts api_key in the settings payload), unrelated fields (the Apply merge keeps other tables and keys), and the existing Reset policy (DELETE still rewrites the file to provider = "deepseek" and returns the same message).
- No legacy shim was added. No supported caller writes the flat key: the route itself writes the nested table, and the only flat-key surface in the tree is the website demo mock, which writes and reads the flat key symmetrically and is a separate app surface (see Remaining).
- Contract comments sit next to the change in both source files, which is the AGENTS.md doc requirement for a behavior change.

Tests:
New file tests/unit/deepseek-tui-config-shape.test.js, 6 cases. The repository classifier places it in the "integration" Vitest project because it imports a route that uses child_process; the other tests/unit route tests are classified the same way.
Harness is entirely inert: fs/promises is an in-memory map, os returns the virtual home /virtual/durindoor-home and a fixed platform, child_process exec always fails, next/server NextResponse is a plain JSON envelope, writeConfigAtomic captures the serialized TOML instead of writing, and the global fetch stub serves only the model alias map. No real CLI, config, home, process, database, network, provider, browser/e2e or service is involved.
Cases cover: Apply then GET status, the nested currentURL and model, has9Router true, and the absence of a flat "providers.openai" key; unrelated TOML tables and the stored API key preserved through Apply, for both a supplied key and an omitted key; api_key redacted in the settings payload and absent from the serialized response; a missing CLI and config file reporting installed false; the card rendering the route's real GET payload with the Connected badge, the Current endpoint row, the prefilled Model ID and an enabled Reset; and the card without a managed provider showing the Not configured badge, no Current row, an empty model and a disabled Reset.
The UI half evaluates the rendered component through the existing happy-dom and react-dom/client harness used by tests/unit/review-r-settings-callers-a.test.js. It is not a source-grep test.

Regression proof:
With the two source files reverted to the base (git stash), the new file fails 2 of 6: "expected false to be true" for has9Router and "expected [ 'Not configured' ] to include 'Connected'" for the badge. The fix was restored afterwards and the file passes 6 of 6.

Commands used:
Every command ran under env -i with a private HOME, DATA_DIR, TMPDIR, XDG_CACHE_HOME and npm cache under /tmp/dd-2785-sweep, a private pnpm store at /tmp/dd-2785-sweep/store, and timeout -k 5s 295s. Root and tests dependency graphs were installed with --frozen-lockfile into this worktree only. No shared node_modules graph was read or written.
- pnpm install --frozen-lockfile --store-dir /tmp/dd-2785-sweep/store: exit 0.
- pnpm -C tests install --frozen-lockfile --store-dir /tmp/dd-2785-sweep/store: exit 0.
- Vitest run of unit/deepseek-tui-config-shape.test.js, maxWorkers=2: exit 0, 1 file, 6 passed.
- Vitest run of 16 focused files, maxWorkers=2: exit 0, 16 files, 304 passed. The set is the new file plus review-l-deepseek-mitm, arch-a2287t, api-key-management, port9r-codewhale-1761, review-r-settings-callers-a, review-clitools-fixes, cli-tools-config-writer-safety, review-l-cli-perms, review-b-cli-config-write, dashboard-guard, review-m-mgmt-reads, review-x-route-policy, cli-tools-generic-settings, review-m-ssrf and ui-production-shared-surfaces.
- pnpm exec eslint on the three changed paths: exit 0, 5 warnings, 0 errors. The same 5 warnings (react-hooks/exhaustive-deps, react-hooks/set-state-in-effect, react-hooks/immutability) are present on the pre-fix base files, so the change adds no lint finding.
- pnpm run lint:anti-slop: exit 0, 0 diagnostics across 3481 files. It rewrote tools/oxlint/anti-slop/index.bundle.js with a build-machine path comment; that file was restored with git checkout and is not part of the commit.
- commitlint on the commit message and on base..head: exit 0. The message passes type-enum, subject-max-length (67 characters) and the body and footer rules. commitlint was installed into a private directory outside the repository so no manifest or lockfile changed.
- git diff --check: clean. git merge-base --is-ancestor base head: exit 0.
- The gate's own lint step, node node_modules/eslint/bin/eslint.js src, resolved and exited 0 on both heads: on the unit branch head f39dfeff29 with 369 warnings and 0 errors, and on the source branch head 9c944650dd with 369 warnings and 0 errors. The command resolves against an installed dependency graph because node_modules/eslint is a link into the pnpm virtual store; with the private frozen install in place the path resolves to node_modules/.pnpm/eslint@9.39.5_jiti@2.7.0_supports-color@7.2.0/node_modules/eslint/bin/eslint.js.

Gate setup diagnosis:
- Attempt 1 of the report gate failed at the checks step with "Error: Cannot find module '/home/stormtrooper/Developer/github.com/bloodf/durindoor-network/.orq/gate/prepare-deepseek-shape-2785/node_modules/eslint/bin/eslint.js'" and the same error on the retry. The gate step ran the root lint as its first command inside its own gate worktree.
- The cause is the gate worktree's dependency graph, not the change under test. The plan unit carried setup: false, so the gate never installed the declared root and tests dependencies into the gate worktree and the first command had no node_modules to resolve. Every sibling gate worktree that was set up carries a real pnpm install whose .modules.yaml records storeDir /home/stormtrooper/.local/share/pnpm/store/v11 and nodeLinker isolated, and resolves node_modules/eslint/bin/eslint.js.
- The fix is on the orchestration side: the parent removed setup: false from the normal plan unit so the fresh report gate installs the declared private dependencies. The plan and settings were not self-edited here. No shared graph was repaired and no gate waiver was requested.
- The report-only gate that lints this unit exercises only the report branch, which carries no source change. It does not qualify the source preparation. The source head stays 9c944650dd224a10472f4e5f3759bffd0e743687 and needs its own independent review and exact-head gate before any composition.

Not run and why:
- scripts/run-related-tests.mjs --discover fails on the pristine base with an untouched dashboard file (ClaudeToolCard.js). Vite import analysis cannot parse JSX in src/app/(dashboard)/dashboard/providers/[id]/ConnectionRow.js, a .js file, because the discovery step does not use the oxc JSX transform from tests/vitest.config.js. Pre-existing, reproduced at the base with the working tree stashed, and unrelated to this change. The reduced gate's related-test selection therefore still has to run in the parent's environment.
- No build, typecheck, full inventory, e2e, browser, Storybook or census generation, and no paid API. The task scoped this run to focused tests and changed-file lint.

Docs:
- Contract comments next to the change in both source files.
- This report, internal/docs/pr-sweep/prepare-deepseek-shape-2785.md, committed on orq/tp7i2n/prepare-deepseek-shape-2785-a1 with Refs #2785 and no Closes. The Closes #2785 trailer exists only in the staged source commit 9c944650dd.

Remaining:
- Review by a different model family, the reduced gate on the exact head from a clean checkout, the native gate, and the explicit Sync handoff before composition all stay with the parent.
- The source preparation is not qualified by the report-only gate. The exact source head is 9c944650dd224a10472f4e5f3759bffd0e743687 on sweep/2785-source, with base 1a790a2b16380245b33774e6c019407c1e00e252 and tree eba6811264192b7f5a198b096aff0bd35603d7aa. That head still needs its own independent review and exact-head gate.
- Composition onto the unit or integration branch is a separate explicit step. Nothing was cherry-picked, pushed, merged or opened as a PR here.
- website/src/mock/handlers/tools/cliToolAdapters.js still uses the flat "providers.openai" key in the deepseekTui mock, on both write and read. It is self-consistent so the public demo is unaffected, but it does not mirror the real route's canonical nested shape. It is outside the three paths of this preparation and belongs to the Sync owner for UI composition and inventory.
