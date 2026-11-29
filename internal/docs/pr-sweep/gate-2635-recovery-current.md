Verdict: CHANGES
PR #2635 recovered candidate; private and unpushed. Report-only gate receipt, no merge authority.
Source head 2e9ca2c555ad592f64421627e7d775496b649ed2, tree d7246963fa9d9765c96a391ecf106f565cc99dc9, subject "fix(test): build the empty-tool fixture by length to clear TS2839".
Base fc0d7cdcdc61ca7cb8829eeb9a16755423e1e7af (public main = origin/main). Title 'fix: retain reasoning for unlisted OpenAI models' (actual PR #2635 title), commitlint exit 0.
8c4fb354b7cba6a1478fce7dfac8e7fa04f39b02 and fc0d7cd... are ancestors of the source; the pinned source is the corrected private head, not the report commit ba62fc50ca.
Diff vs base: 14 paths, +1230/-84: docs/reference/model-limits.mdx, internal/docs/local-ci.md, jsconfig.json, omp-extension/{README.md,index.test.ts,index.ts,typeChecks.js}, open-sse/translator/concerns/thinkingUnified.js, package.json, pnpm-lock.yaml, pnpm-workspace.yaml, tests/unit/{omni-explicit-tool-choice-none,omp-extension-install,review-2635-efforts}.test.js.

Gate result: every required stage is green except the related selection, which carries 2 failing assertions across 106 completed batches.
Both are pre-existing on the base and reproduce on public main fc0d with the candidate removed; no candidate-introduced failure was found and no source, config, gate file or test was edited.
The reduced gate is therefore not green on this head, and the fix belongs to a separate reviewed change on public main rather than to PR 2635.

Scratch, custody, environment
- Reused /var/tmp/dd-gate-2635-private/wt/candidate (linked worktree, detached). A /proc scan of every pid cwd/fd found 0 holders; the tracked tree was clean at 8c4fb354; re-anchored detached at the exact source; HEAD/tree re-verified after every stage.
- env -i per command; HOME/DATA_DIR/TMPDIR/XDG_CACHE_HOME/npm_config_cache under the private mkdtemp root /var/tmp/durindoor-final-Ty3qLT, built exactly as the controller builds it. No publisher, provider, npm or registry credential in any child environment.
- Every leaf capped at 295s with a 5s kill (timeout -k 5s 295s). Related ran through the unchanged private helper: complete batches of 35 files, each leaf 295s+5s, --maxWorkers=2, --isolate, --pool=forks.

Dependency graph and limits
- One bounded frozen update only: pnpm install --frozen-lockfile --prefer-offline, exit 0, 4s, +35/-1 packages, "Lockfile is up to date". No cold install, no install loop, no shared or root node_modules repair, no --ignore-scripts, no lifecycle waiver.
- Only the root lock changed against the previous scratch head (d57bfe10f4 -> 1f0fc12281); cli/, tests/ and website/ lockfiles are byte-identical, so those graphs stayed valid. Local headers/runtime only: npm_config_nodedir=/home/stormtrooper/.local/opt/node-v24.22.3-linux-x64 and npm_config_build_from_source=true; g++ and make present.
- Present after the update: typescript 6.0.3, @types/bun 1.4.5, @oh-my-pi/pi-coding-agent 19.2.1, @aws-sdk/client-bedrock 3.1132.0; better-sqlite3 12.11.1 linked and not skipped.
- SQLite proof in the matching runtime: Node v24.22.3, ABI 137, SQLite 3.53.2, binding 2,295,808 bytes; in-memory open, one row (count 1, sum 42), close without error, reopen works. No real database, no application service, no provider import.
- Compatibility limit: the reused root graph keeps one unreferenced stale peer variant of next; node_modules/next resolves to the lock-conforming variant c767d007d47c; 850 .pnpm entries here against 849 in the preparation worktree. No resolution difference reached the compiler.

Stages (exit, seconds) and exact commands
- lint 0 (47): node node_modules/eslint/bin/eslint.js src
- build-anti-slop-plugin 0 (0): node scripts/build-anti-slop-plugin.mjs
- check-anti-slop 0 (4): node scripts/check-anti-slop.mjs
- check-agent-index 0 (0): node scripts/check-agent-index.mjs
- check-postgres-migrations 0 (0): node scripts/check-postgres-migrations.mjs
- check-docs 0 (1): node scripts/check-docs.mjs
- gen-registry-index 0 (0): node scripts/gen-registry-index.mjs --check
- gen-provider-catalog 0 (0): node scripts/gen-provider-catalog.mjs --check
- typecheck 0 (90, empty log): node --max-old-space-size=12288 node_modules/typescript/bin/tsc --noEmit -p jsconfig.json
- build 0 (163): node scripts/build-app.mjs
- cli-build 0 (161): node scripts/build-cli.js (cwd cli/)
- website-sync 0 (0): node scripts/sync-public.mjs (cwd website/)
- website-build 0 (74): node node_modules/next/dist/bin/next build --webpack (cwd website/)
- inventory 0 (7): node node_modules/vitest/vitest.mjs list --filesOnly --json=... (cwd tests/)
- inventory coverage 0: mandatory-inventory check over tests/__baseline__/full-batches.mjs
- related-selection 0 (7); related run exit 1 at batch 86 (1723s), batches 87-106 continued diagnostically to complete the selection. No stage remains unrun.
- baseline 0: tests/__baseline__/known-fails.txt empty, re-checked after the related run
- commitlint-range 0 (1): node cli.js --config .commitlintrc.cjs --from fc0d7cd... --to 2e9ca2c5... (0 problems, 1 pre-existing body-max-line-length warning, same as the prior receipt)
- commitlint-title 0: 'fix: retain reasoning for unlisted OpenAI models' on stdin; the exact source head subject 'fix(test): build the empty-tool fixture by length to clear TS2839' also passes.

Counts and leaf failures
- Selection 3,678 files (package.json/jsconfig.json widen it to the whole suite), 106 batches, 10,601 suites, 46,109 tests, 45,996 passed, 111 skipped, 2 failed.
- Failure 1, batch 86, tests/unit/review-a-contrib-docs.test.js "indexes every top-level internal Markdown document": expected [7] to deeply equal []. Absent from internal/docs/README.md: argon-frozen-contract-2034.md, argon-medium-default-2034.md, chatgpt-web-raw-download-5324.md, provider-checkin-api-2034.md, provider-checkin-backend-2034.md, provider-parity-refresh-2026-11-28.md, veo-optional-quota-preflight-2034.md. Reproduced identically on an exported public main fc0d tree.
- Failure 2, batch 102, tests/unit/v5-int-25-coverage.test.js "dialog GlmResetCardsModal has registry evidence": no registry entry for dialog/GlmResetCardsModal. Reproduced identically on the exported public main fc0d tree.
- Neither file nor its fixtures is in the candidate diff; both are inherited from the base.
- Candidate-owned tests pass: review-2635-efforts 7/7, omni-explicit-tool-choice-none 28/28, omp-extension-install 5/5, 1131-session-attribution 7/7, 1131-capture-storage 20/20.

Two environment findings, diagnosed, no source or config fix
- Mandatory typecheck, first attempt: exit 1 at 110s, RangeError: Maximum call stack size exceeded in TypeScript 6.0.3 (allTypesAssignableToKind -> getPromisedTypeOfPromise -> getAwaitedTypeOfPromise -> checkConditionalExpression), not a heap OOM and no diagnostic.
- Cause: the reused scratch still held the previous gate's post-typecheck build output (cli/app with 8,227 .ts/.tsx files and its vendored @aws-sdk/client-bedrock-runtime .d.ts, .next, .next-cli-build, website/.next, 121 generated website/public files), growing the compiler program from 12,964 to 14,557 files.
- The controller runs typecheck before build, cli-build and website-sync, so those artifacts never exist at that stage. Fix: the untracked, gitignored build outputs alone were removed; no tracked file, source, config or gate file was edited and HEAD stayed 2e9ca2c5. The program returned to 12,964 files and the mandated command then exited 0 with an empty log.
- Related batch 26, first attempt: exit 1, one failing assertion in tests/unit/db/databaseEnvFile.test.js, "expected ... not to contain 'private'". The suite uses "private" and "secret" as password redaction canaries, and the first private root was /var/tmp/dd-gate-2635-private, so the test's own mkdtemp directory under TMPDIR carried the canary inside the reported sqlite path; the password itself was redacted correctly.
- The whole gate was re-run from the start under the controller-style root /var/tmp/durindoor-final-Ty3qLT, whose path carries neither canary. No test was skipped, weakened or edited, and no baseline entry was added.

Inventory, baseline, drift and conditions
- Discovery 3,678 files; tracked test paths 3,862; mandatory test files 3,678; missing from discovery 0; baseline partition 12 batches; known-fails.txt is 0 bytes.
- Drift: 0 tracked files differed from the pinned blobs after every stage, including after build, cli-build, website-sync and website-build; HEAD 2e9ca2c5 and tree d7246963f unchanged. The earlier gate's anti-slop bundle drift did not recur. One stray untracked test artifact under tests/ was removed. Build outputs (.next, .next-cli-build, cli/app, website/.next, generated website/public) stay private, ignored and untracked.
- Conditions from the unchanged .orq/reduced-final.mjs: typecheck required (omp-extension/*.ts); website-sync and website-build required (docs/, open-sse/, package.json, pnpm-lock.yaml, pnpm-workspace.yaml); storybook-build and storybook-inventory NOT triggered (no src/ or tests/e2e/ path); related required (9 changed code paths).
- No local-ci full mode, no browser, no e2e, no full-inventory execution, no census generation, no private Review branch merge. Not reached and not claimed: storybook build and storybook inventory; full-inventory execution; browser and e2e suites; census generation.

Evidence, private and outside the repository: /var/tmp/durindoor-final-Ty3qLT/logs (one log per stage, plus related.log and related-continuation.log) and /var/tmp/durindoor-final-Ty3qLT/out (inventory.json, changed-code, related-selected.json, related/batch-1..86 and related-continuation/batch-87..106 .json/.log).
First-attempt receipts remain in /var/tmp/dd-gate-2635-private/logs4 (install-root.log, verify-sqlite.log, listfiles-scratch.txt, listfiles-prepare.txt, typecheck.log, related.log, gate-all.log).
Earlier receipts preserved untouched: logs, logs2, logs3, logs-fixture, probe, probe2, store, cache and the earlier /var/tmp/durindoor-final-* runs.
