# Issue #2740 committed regression verification

Verification date: 2026-11-28. The clean verification checkout started at `3218f3bdca64b26cc37441c4092ccfb593fe0e3f`; observed `origin/main` was `8cc1101db890fd129f7d078e10a7c139766d359d`. The implementation base recorded by the author is `4a3f36a2be99098893f71072309f3dea358600f4`. The assigned candidate head is `8ea4d79ad332b20e4f8c53a5400300bd09ddf8b6`, an ancestor of the verification checkout. The dispatcher and all seven files selected below have no diff between those heads. The verification checkout includes other integration commits, so the fresh run is at the checkout head, not an execution of the candidate commit itself.

[Issue #2740](https://github.com/bloodf/durindoor/issues/2740) requests per-hop validation for keyless registry search redirects while preserving credential, override, proxy, abort, and redirect-limit behavior. The [implementation report](nov28-9router-search-5912-scope.md#issue-2740-implementation-candidate) records the upstream source head and the implementation scope.

## Fresh post-change run

All seven files exist in the candidate commit and the verification checkout. A `git archive HEAD` copy supplied the source. Root and test dependencies were installed offline with frozen lockfiles into that private copy from a private copy of the existing pnpm store and metadata. The first offline setup attempt lacked metadata; a second pointed at the wrong store directory. Both exited nonzero. After correcting the private setup, both installs exited 0 and downloaded zero packages. No shared dependency repair occurred.

From `tests/` in that copy, each selector passed a `test -f` guard before execution. The exact command was:

```sh
for f in unit/search-keyless-redirect-2740.test.js unit/search-redirect-credential-policy.test.js unit/search-credential-destination-1073.test.js unit/search-base-url-ssrf.test.js unit/oauth-search-proxy-routing.test.js unit/ssrf-guard-hardening.test.js unit/oauth-proxy-fetch-strict.test.js; do test -f "$f" || exit 1; printf 'present %s\n' "$f"; done
timeout 295 node node_modules/vitest/vitest.mjs run unit/search-keyless-redirect-2740.test.js unit/search-redirect-credential-policy.test.js unit/search-credential-destination-1073.test.js unit/search-base-url-ssrf.test.js unit/oauth-search-proxy-routing.test.js unit/ssrf-guard-hardening.test.js unit/oauth-proxy-fetch-strict.test.js --maxWorkers=2 --config /tmp/v2740.0OTGny/vitest-private.mjs
```

Exit 0. Seven files passed, with 77 tests passed and none skipped. The file counts were respectively 22, 10, 13, 7, 3, 15, and 7. The private config imports the repository Vitest config and directs Vite and Vitest caches into the private cache directory. The command used `env -i` with PATH, locale, CI, and private HOME, DATA_DIR, TMPDIR, XDG_CACHE_HOME, npm cache, and PNPM_HOME. It inherited no provider credentials or proxy variables. The fixtures use synthetic fetch and DNS behavior; this run made no live provider requests or service starts.

## Earlier evidence and limits

The author's retained `before-private-cache.log` records the new suite against the implementation-base dispatcher: exit 1, 18 failed and four passed. That is authored failing-before evidence, not a fresh pre-change run here. The author's `gate-fix.log` separately records seven files and 77 passing tests after the follow-up. The earlier partial gate receipt used a nonexistent proposed test selector and collected only 15 other tests; it did not execute the committed regression suite. Broader checks collected 273 tests, and the author reports that the gate rejected the intentional removed assertions as `test-weakened`. These results have different selectors and purposes and do not replace this fresh seven-file run.

The scope is focused regression verification. It does not establish full PR readiness, exact-head reduced gate completion, independent review, connection-time DNS pinning, proxy-side DNS behavior, or a live exploit. The candidate's existing guard and credential policy limits remain as stated in the implementation report.

Docs validation: `timeout 295 node scripts/check-docs.mjs` under the same credential-stripped private environment exited 0 and printed `Documentation integrity checks passed.`
