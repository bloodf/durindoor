# 5203 per-key token saver policy

Source [9router #5203](https://github.com/decolua/9router/pull/5203), frozen head `fe601c799ea2b5fa28b98f18360ae0a48b6bfc63`, base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`. This commit is the storage and API adapter only. It does not finish #5203. Runtime propagation and dashboard editing stay required.

## Storage

The only copy is `apiKeys.policy.tokenSaver`. There is no `tokenSaver` column, no migration, and no second document. [apiKeyPolicy.js](../../../src/lib/db/helpers/apiKeyPolicy.js) normalizes that nested object. [apiKeysRepo.js](../../../src/lib/db/repos/apiKeysRepo.js) keeps writing the existing `policy` JSON.

A present object must contain exactly these six booleans, in this set:

- `overrideEnabled`
- `enabled`
- `rtkEnabled`
- `headroomEnabled`
- `cavemanEnabled`
- `ponytailEnabled`

`null` removes the nested object. An omitted update leaves the stored object in place. A missing boolean, a non-boolean, an array, or an unknown nested field is rejected. Unknown fields on the outer policy stay, and the existing limit, allowlist, and model-access checks still run first. A corrupt stored policy stays invalid. It is not rewritten to null, so it cannot become an inherited saver.

The key secret column is not part of this write. Create and update leave `apiKeys.key` as it was.

## API

[POST /api/keys](../../../src/app/api/keys/route.js) and [PUT /api/keys/:id](../../../src/app/api/keys/[id]/route.js) accept a top-level `tokenSaver` field. List, get, create, and update return that same field. It is an adapter over `policy.tokenSaver`, not a second stored policy.

Omission preserves. `null` clears only the nested saver. A full `policy` object is still a wholesale replacement of the outer policy. When that object also carries `tokenSaver`, or the body also sends the top-level field, both spellings must be the same value. `policy: null` together with a non-null top-level `tokenSaver` is rejected. Matching spellings are stored once.

Operator denial is unchanged. A rejected body does not change the row.

## Resolver

[keyPolicy.js](../../../src/lib/tokenSaver/keyPolicy.js) exports `resolveKeyTokenSaverFlags(globals, record)`. The record is the authenticated key row. The helper does not look up a raw key.

- Missing record, null policy, null `tokenSaver`, or `overrideEnabled: false`: the four module flags are copied from `globals` (`rtkEnabled`, `headroomEnabled`, `cavemanEnabled`, `ponytailEnabled`). Only strict `true` counts as on.
- `overrideEnabled: true`: each flag is `enabled && moduleFlag`.
- The result has only those four keys. Levels, URLs, prompts, and pxpipe stay on the caller.

A malformed nested saver throws. It does not inherit globals.

## Still required

Chat propagation is still required after the runtime owner hands off the real chat files. The trusted four flags still need to be carried through direct, nested, fusion, and retry dispatch. Header-off and Cursor's single pretranslation RTK pass are unchanged here and must stay unchanged there. This commit does not turn compression on.

Dashboard editing is still required after the real #2705 and #2738 file handoffs. No dashboard or shared UI file is in this commit.

## Evidence

Scoped Vitest, exit 0: 4 files, 29 tests, 12.96s. `key-token-saver-policy-5203.test.js` 7, `key-token-saver-api-5203.test.js` 3, `api-key-policy.test.js` 17, `api-key-policy-identity.test.js` 2. The run used the private credential-stripped gate (`HOME`, `DATA_DIR`, `TMPDIR`, `XDG_CACHE_HOME` under `/var/tmp`), `CI=1`, and `--maxWorkers=2`, inside `timeout 295`.

`npx eslint --max-warnings=0` on the five changed source files exited 0. `node scripts/check-docs.mjs` exited 0 after these links used three `../` segments from `internal/docs/port-reports/`. `git diff --check` exited 0. No full suite, build, browser, live account, push, or PR.
