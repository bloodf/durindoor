Verdict: CHANGES
PR: #2708; head: 20c2043f129dc7d89ef5c66e78bc3bb241cf3a5a
Merge-base with fetched origin/main: 963e661bc9be7472bd41211d1ca902838dc52bea

Finding: Medium — src/sse/services/tokenRefresh.js:259 and :447-451.
When a GitHub connection has no refresh token, a concurrent access-token replacement
is not checked: the OAuth guard is installed only when presentedRefreshToken is truthy.
A Copilot exchange started with the old access token can then persist its stale result
against the replacement OAuth identity if the Copilot fields have not changed. Guard
the presented access token independently of the presence of a refresh token.

Reproduction on the detached head, with the real persistence function and a stubbed
locked repository (prints applied=true, A2 and C1; exit 0 demonstrates the bug):
```sh
node --input-type=module -e 'import fs from "node:fs"; import vm from "node:vm"; const s=fs.readFileSync("src/sse/services/tokenRefresh.js","utf8"); const body=s.slice(s.indexOf("export async function updateProviderCredentials"),s.indexOf("// ─── Local-specific: proactive token refresh")).replace("export async function", "async function"); const row={accessToken:"A2",providerSpecificData:{copilotToken:"C0",copilotTokenExpiresAt:1}}; const ctx={isString:v=>typeof v==="string",isStorableSecret:v=>typeof v==="string"&&!!v,toIsoTime:()=>null,expiryFromLifetime:()=>null,hasCodexIdentityClaims:()=>false,log:{info(){},error(){}},updateProviderConnection:async(id,u,o)=>{const applied=!o?.shouldCommitConnection||o.shouldCommitConnection(row); if(applied) Object.assign(row,u); return {applied}}}; vm.createContext(ctx); vm.runInContext(body+";globalThis.fn=updateProviderCredentials",ctx); const applied=await ctx.fn("id",{providerSpecificData:{copilotToken:"C1",copilotTokenExpiresAt:2}},{presentedAccessToken:"A0",shouldCommitConnection:s=>s.providerSpecificData?.copilotToken==="C0"&&s.providerSpecificData?.copilotTokenExpiresAt===1}); console.log(JSON.stringify({applied,row})); if(!applied||row.providerSpecificData.copilotToken!=="C1")process.exit(1);'
```

Commands (all run with fresh private HOME, DATA_DIR, TMPDIR, XDG_CACHE_HOME,
empty environment except PATH, and timeout -k 5s 295s):
- git fetch origin: exit 0.
- gh pr view 2705 --comments: exit 4, GitHub CLI unauthenticated in private HOME;
  earlier review comments unavailable. This limits the review.
- git diff 5722701a01 HEAD; git diff merge-base HEAD: exit 0, 3 and 4 files.
- git log --merges and git show --remerge-diff 9c53301dc7: exit 0, one merge,
  no conflict-resolution diff; no Storybook or approval changes in PR diff.
- Detached-head Vitest: node node_modules/vitest/vitest.mjs run unit/r2313.test.js
  unit/refresh-persist-guard-2313.test.js --maxWorkers=2: exit 0, 2 files, 63 tests.
- Direct Node repository reproduction attempt: exit 1, unresolved @/lib alias;
  the VM reproduction above: exit 0, one demonstrated stale-write scenario.
- Dependency symlinks removed and detached worktree removed: exit 0.
