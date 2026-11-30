Verdict: READY

PR: https://github.com/bloodf/durindoor/pull/2635 — "fix: retain reasoning for unlisted OpenAI models" (P2 docs/comment defect found reviewing the local candidate).
Side branch: sweep/2635-current
Old head: 2a581ff1b97f9df5583cd56c63b5db005b01f60b (tree f144fa756cb03efb5220ae4d6906e01fb72f2e2d)
New head: 8c4fb354b7cba6a1478fce7dfac8e7fa04f39b02 (tree 40c6dcfbb0a3ab76b31f9fb1b2716446dc402f9d)
New head parent: 2a581ff1b97f9df5583cd56c63b5db005b01f60b — the old candidate stays an ancestor, so its ancestry is preserved (no rebase, no history rewrite, no push).
Report branch: orq/tp7i2n/fix-2635-fallback-docs-a1 — this report only.

## Defect
`docs/reference/model-limits.mdx` and the adjacent comment in `open-sse/translator/concerns/thinkingUnified.js` both said that a request whose declared tiers are all lower "moves to the lowest declared reasoning tier". The code does not do that. `resolveOpenAiEffort` moves a request onto the next higher declared non-none tier when one is declared, and otherwise keeps the existing compatibility fallback: `minimal` and `none` move to `low` when `low` is declared, `ultra` prefers `max` when it is declared, then `max` and `ultra` prefer `xhigh`, then `high`, and otherwise the first declared non-none tier. Runtime and tests were already correct; only the wording was wrong.

## Edits (docs page and one comment)
- `docs/reference/model-limits.mdx`: the declared-tiers paragraph now states the compatibility fallback chain instead of one universal lowest rule, and adds the `max` with `low` and `high` declared becoming `high`, and `max` with `medium` and `xhigh` declared becoming `xhigh` examples.
- `open-sse/translator/concerns/thinkingUnified.js`: the comment above the declared-tiers branch names the same chain instead of "the lowest non-none tier". No executable statement changed.

## Commands (fresh private HOME/DATA_DIR/XDG_CACHE_HOME/TMPDIR under /var/tmp, `env -i PATH="$PATH"`, `timeout -k 5s 295s`; existing dependencies only, no install; no network, provider, service, browser or e2e run; `~/.9router` untouched)
- `git worktree add <private path> sweep/2635-current` → exit 0; clean tree at 2a581ff1b9.
- `node scripts/check-docs.mjs` → exit 0, "Documentation integrity checks passed", before and after the commit.
- `git diff --check` in the worktree and `git diff --check 2a581ff1b9..HEAD` → exit 0, both.
- `git diff --name-only 2a581ff1b9..HEAD` → exit 0, exactly `docs/reference/model-limits.mdx` and `open-sse/translator/concerns/thinkingUnified.js`.
- `git diff --name-only 2a581ff1b9..HEAD -- tests/` → exit 0, no test file changed; `tests/__baseline__/known-fails.txt` stays 0 bytes.
- `git diff 2a581ff1b9..HEAD -- open-sse/` filtered to non-comment lines → exit 0, 0 lines: the source executable code is byte-identical to 2a581.
- `git merge-base --is-ancestor 2a581ff1b9 8c4fb354` → exit 0.
- Behaviour probe over the real `resolveOpenAiEffort` (node, no repo file) → exit 0 and matching the shipped contract: `max` with `low` and `high` declared → `high`; `max` with `medium` and `xhigh` declared → `xhigh`; `medium` with `low` and `high` declared → `high`; `minimal` with `low` and `high` declared → `low`; `ultra` with `low`, `medium`, `high`, `xhigh`, `max` declared → `max`.
- `npx commitlint --from=2a581ff1b9 --to=HEAD` → not run: commitlint is absent from the root, `tests/` and `cli/` node_modules and no global binary exists, and installing was out of scope. The subject was checked against `.commitlintrc.cjs` instead: type `docs` is in `type-enum`, subject text 47 characters (limit 100), body lines at most 77 characters (limit 200), subject and type non-empty.

## Scope
No tests were run: the change is one docs page and one comment. No executable logic, test, guard, inventory or known-fails entry changed. No provider, network, service, secret, setting, census or regeneration step. No push, merge, rebase or history rewrite.
