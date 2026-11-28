Verdict: CHANGES
PR: https://github.com/bloodf/durindoor/pull/2708 (mac/2313-refresh-persistence -> main, OPEN)
Head reviewed: 20c2043f129dc7d89ef5c66e78bc3bb241cf3a5a
Merge-base with origin/main: 963e661bc9be7472bd41211d1ca902838dc52bea (origin/main = 4697907ce0b7563b720f70c60b11deecb3e4fd19)
Delta reviewed: 5722701a01da2921cf94b37117d511ff58df7180..20c2043f129dc7d89ef5c66e78bc3bb241cf3a5a (20c2043f12, 523c39d699)
Whole PR vs merge-base: 4 files, +424/-18 (src/sse/services/tokenRefresh.js, open-sse/services/oauthCredentialManager.js, tests/unit/r2313.test.js, tests/unit/refresh-persist-guard-2313.test.js)

Commands (each: fresh HOME/DATA_DIR/TMPDIR/XDG_CACHE_HOME under /var/tmp, env -i PATH="$PATH", timeout -k 5s 295s; detached worktrees with symlinked node_modules)
- git fetch origin -> exit 0
- gh pr view 2708 / gh pr view 2708 --comments -> exit 0 (5 review comments read)
- gh pr view 2705 --comments -> exit 0 (read-only, different PR)
- git merge-base origin/main 20c2043f129dc7d89ef5c66e78bc3bb241cf3a5a -> 963e661bc9be7472bd41211d1ca902838dc52bea
- git show --remerge-diff 9c53301dc7 -> exit 0, empty diff: the only merge commit resolved no conflict, main's behaviour survives intact
- git diff --stat 963e661 20c2043f -> exit 0, 4 files changed
- head: vitest run unit/r2313.test.js unit/refresh-persist-guard-2313.test.js --maxWorkers=2 -> exit 0, 2 files passed, 63 tests passed
- head: 8 core refresh suites (r2313, refresh-persist-guard-2313, refresh-capabilities-2313, provider-credentials, token-refresh-dispatch, background-token-refresh, background-token-refresh-integration, token-refresh-transient) -> exit 0, 8 files passed, 126 tests passed
- head: PR's claimed 8-file validation set -> exit 1, 2 files failed / 6 passed, 2 failed / 114 passed (116)
- head: vitest run unit/project-id-proxy-routing.test.js --maxWorkers=1 -> exit 1, 1 failed / 13 passed (14)
- head: vitest run unit/port9r-proxy-refresh-884.test.js --maxWorkers=1 -> exit 1, 1 failed / 1 passed (2)
- base 963e661: the same two files -> exit 0, 14 passed and 2 passed
- old head 5722701a01: the same two files -> exit 1, 1 failed each: both regressions pre-date this delta
- head: broad sweep of 245 refresh/credential/copilot/oauth/token/project-id/m365/proxy suites -> exit 1, 2 files failed, 5 failed / 1981 passed (1986); 3 of the 5 were SqliteError "database is locked" (parallel-worker contention, base green)
- base 963e661: same 245 files -> exit 0, 245 files passed, 1986 tests passed
- head: 10 further suites mocking updateProviderConnection (parity-abort-refresh-waits, antigravity-refresh-serialization, antigravity-refresh-failure-scope, oauth-specialized-executor-refresh, strict-proxy-credentials, review-x-translator-send-refresh, copilot-endpoint-contract-1073, noauth-roster-fallback, t3-web-signin-parity, chatgpt-cookie-rotation-race) -> exit 0 each
- head: vitest list --filesOnly -> 3407 files; both failing files are in the CI inventory (gating)
- tests/__baseline__/known-fails.txt -> 0 bytes: these are regressions, not pre-baselined failures

Findings

F1 MEDIUM - tests/unit/project-id-proxy-routing.test.js:6 (mock) and :111 (assertion)
The suite's updateProviderConnection mock returns boolean true. The PR now calls it with {returnCommitResult:true, shouldCommitConnection} and reads result?.applied === true (src/sse/services/tokenRefresh.js:278-281), so a boolean true reads as "not applied": the eager project-ID write is skipped and the assertion "expected vi.fn() to be called 2 times, but got 1 times" fails. Log at that point: TOKEN_REFRESH Credentials updated in localDb {"connectionId":"connection-direct","success":false}.
Probe (reverted, not committed): changing only the mock to vi.fn(async () => ({applied:true})) makes the file pass 14/14, confirming the cause is the new commit-result contract, not the assertion.
Repro: cd tests && node node_modules/vitest/vitest.mjs run unit/project-id-proxy-routing.test.js --maxWorkers=1 -> exit 1 (head); same command at 963e661 -> exit 0.
Fix: update the mock to the {applied, connection} shape (do not weaken the assertion).

F2 MEDIUM - tests/unit/port9r-proxy-refresh-884.test.js:48
Exact-arity toHaveBeenCalledWith("github-connection", {...}) no longer matches: the Copilot exchange now persists with guard options {presentedRefreshToken, presentedAccessToken, presentedLastRefreshAt, shouldCommitConnection} (src/sse/services/tokenRefresh.js:441-451), so the mock receives a 3rd argument {returnCommitResult:true, shouldCommitConnection:[Function shouldCommitConnection]}.
Repro: cd tests && node node_modules/vitest/vitest.mjs run unit/port9r-proxy-refresh-884.test.js --maxWorkers=1 -> exit 1 (head); same command at 963e661 -> exit 0.
Fix: assert the added options argument instead of the old 2-arg call.

F1 and F2 share one root cause: the PR changed the updateProviderConnection commit-result contract (src/sse/services/tokenRefresh.js:278-281) and did not update two pre-existing suites. Both are in the PR's own claimed validation set, whose PR body asserts a green run; head is red there and green at merge-base. They already fail at 5722701a01, so they are not caused by this delta, but they still block the PR as it stands.

F3 LOW - src/sse/services/tokenRefresh.js:298-304
storedWinnerCredentials always overwrites the caller's top-level copilotToken with stored.providerSpecificData.copilotToken (undefined when the row holds none), whereas the pre-delta {...creds, ...stored} kept creds.copilotToken. This mirrors src/sse/services/auth.js:156 and the reviewed winner-return design, so it is benign today; recorded because a rejected refresh silently drops a Copilot token the caller held if the stored row lacks one.

Delta assessment (5722701a01..20c2043f): PASS, no finding
- 523c39d699 + 20c2043f12 mirror the stored winner's Copilot token to the top level exactly as src/sse/services/auth.js:156 does: consistent with the reviewed winner-return design.
- The two re-aligned assertions (tests/unit/refresh-persist-guard-2313.test.js:63 and :134) now encode the winner-return and lifetime-rejection semantics; the surrounding stored-row assertions are unchanged and still check the persisted row, so nothing was weakened or dropped.
- src/shared/services/providerCredentials.js is byte-identical to the merge-base and keeps its own request-path validation (malformedRefreshResult at src/shared/services/providerCredentials.js:143).
- mergeRefreshedCredentials now rejects explicit invalid lifetimes before normalization (open-sse/services/oauthCredentialManager.js:142-145) and returns null, which makes the proactive/background path skip that rotation. Same reject rule as the request path, so consistent, not a finding.

No high findings. No live providers, credentials, services, browser or full-inventory suite were used; no remote was mutated (fetch and read-only gh/git show only).
