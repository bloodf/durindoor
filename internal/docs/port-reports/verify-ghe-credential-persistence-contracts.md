# GHE credential persistence verification

Launch HEAD: `00c26f3f966225ea3b9a3cd84616c74d30bdd2ba`. Compared with immutable candidate `22e408d7d63ce171613cd259da79aff7e6bd741c`; the following blobs are identical at both revisions:

- `src/shared/services/providerCredentials.js`: `31698d5068ee44c750fc87dd1ac7406db54b719e`
- `src/lib/oauth/providerParity/copilot/gheConnection.js`: `b36dcb00837c121cfda81c46b65f8c2fc4a942f6`
- `open-sse/executors/ghe-copilot.js`: `121b2438ea72ed25294513f380d07f55b20ea9b0`

The protected test blob at launch is `e6708a61c1d8f5039e110066c67bf0887381cec4`. The candidate was not executed. No relevant difference exists in these three compared source files; this is not a claim of whole-tree equivalence.

`providerCredentials.js:223-232` requires exactly issuer, clientId, apiOrigin, kind and tokenHash; URLs must be HTTPS without credentials, client ID a nonblank safe string, kind one of session or issuer-oauth, and hash 64 lowercase hex digits. Lines 535-548 clear a stale API on a session re-mint with null API and skip deeply equal existing metadata. The coordinator commits only the selected ID with a refresh-context CAS (`:579`).

Existing `tests/unit/provider-credentials.test.js` covers general refresh patches and malformed metadata but has no equivalent GHE provenance or null-reset assertion. `tests/unit/ghe-origin-completion-2034.test.js`, describe `GHE source-supported credential boundaries`, it `refuses a changed client, issuer, proxy or session token without dispatch`, lines 73, 75-77, rejects changed binding and checks transport call count; failure indicates a mismatch could dispatch. That executor test does not establish coordinator persistence.

New `tests/unit/ghe-credential-persistence-2034.test.js`, describe `GHE coordinator credential persistence`:

- Lines 19-25 exercise both allowed kinds and assert the exact selected-row patch, CAS context and untouched sibling. An unexpected field, row or patch fails.
- Lines 28-34 exercise a fresh equal provenance object plus null API: equality omits the session, while the stale API is explicitly cleared in the exact patch. Lines 37-40 check null alone does not clear it.
- Lines 43-52 reject extra/missing keys, array, invalid kind/hash, insecure issuer, credential-bearing API and blank client without a partial write.

Evidence, from `tests/`, using private directories and no inherited environment:

```sh
env -i PATH=/home/stormtrooper/.local/bin:/usr/bin:/bin HOME=/tmp/ghe2034-private/home DATA_DIR=/tmp/ghe2034-private/data TMPDIR=/tmp/ghe2034-private/tmp XDG_CACHE_HOME=/tmp/ghe2034-private/cache XDG_CONFIG_HOME=/tmp/ghe2034-private/config timeout 300 node node_modules/vitest/vitest.mjs run unit/ghe-origin-completion-2034.test.js unit/ghe-credential-persistence-2034.test.js --maxWorkers=2
```

Result: 2 files, 36 passed (24 protected, 12 new). An initial command could not locate Node; after a private-store tests install, startup lacked root Playwright, so a frozen root install with a separate private store was needed. Neither attempt collected tests. No bug regression selector was created or run. `git diff --check` passed.

Limits: the new tests inject the refresh result and in-memory storage; they exercise the real coordinator but do not prove real database CAS, actual transport remint, every invalid string boundary, or live provider acceptance. The protected test uses synthetic transport and checks binding separately. No product defect was reproduced, and no source or baseline was changed.

Refs #2034. Refs #2689.
