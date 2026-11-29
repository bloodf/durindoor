# Conol Web cookie flow — #2034

Status: **mocked public-route evidence passes** (70 of 70 after the executor repair recorded in [the repair report](../repair-conol-public-terminal-flow-2034.md)). No live sign-in or provider request was performed. The completion-attempt notes below are historical: the predicted partial-EOF defect and the replay defects were reproduced and repaired there.

The real registry descriptor at `open-sse/providers/registry/conol-web.js` describes `https://conol.ai` and the required `__Secure-better-auth.session_token` cookie. It declares no cookie chunk prefix, optional cookie, or localStorage key. The extension's fixed provider table has the same contract. The dashboard supports Cookie header, cURL and HAR parsing; cURL and HAR must identify the exact provider origin. A bare Cookie header cannot establish its origin. A numbered chunk or localStorage value is not an approved Conol credential here; the test checks server refusal rather than inventing support.

Existing `provider-cookie-capture-extension.test.js` and `api/provider-cookie-import.test.js` exercise generic extension and handler behavior, the latter with a synthetic registry. `conol-web-provider.test.js` covers the real descriptor and executor independently. The new test joins the unmodified registry, issued pairing, extension selection, import handler and encrypted SQLite connection, then passes that selected connection to the existing executor with synthetic network responses. It also covers parser inputs, provider-bound updates, rejection of foreign origin and expired cookie, and checks response/log redaction. Browser APIs, management guard authority and network are mocked; SQLite, repository operations, parser, registry and provider logic are real. The SQLite adapter is supplied through the driver boundary to isolate the database.

The executor is registered and has an active request path in this checkout; the test uses one chosen synthetic account and direct mocked fetch. It does not prove proxy selection, real browser permission behavior, provider acceptance, session lifetime, live authentication, or upstream protocol parity. It also does not establish that numbered cookies are impossible at the live service; they are unsupported by the current local contract. No product repair is asserted from this source-only inspection.

Evidence command, from the repository root after isolated dependencies are supplied (private `HOME`, `DATA_DIR`, `TMPDIR` and caches, no credentials):

```sh
env -i PATH="$PATH" LANG=C.UTF-8 CI=1 HOME="$RUN_HOME" DATA_DIR="$RUN_DATA" TMPDIR="$RUN_TMP" XDG_CACHE_HOME="$RUN_CACHE" timeout 300s node tests/node_modules/vitest/vitest.mjs run tests/unit/cookie-flow-conol-web-2034.test.js --config tests/vitest.config.js --maxWorkers=2
```

No upstream source was inspected or ported for this unit; the local registry's existing attribution is not independently verified here.

## Public-route follow-up

The follow-up adds real public chat and messages route cases, each buffered and streamed. Two accounts are created through pairing and import, persisted in isolated SQLite, and bound to distinct strict proxy pools. Header, cURL and HAR parser candidates are imported and checked in storage before a pinned dispatch. Synthetic vendor responses are the only external network; each of the six requests is checked for the pinned account's cookie and dispatcher, and the response, connection listing and captured logs are checked for both account secrets. This is mocked evidence only, not a live-provider claim.

The additive shared fixture now accepts request headers and body fields. This unit consumes that interface unchanged. No shared helper extension is currently required. The initial nine cases, including the direct executor and builder/parser coverage, remain unchanged.

## Completion attempt (2026-11-28)

Added 61 ordinary cases (70 total including the original nine), with no skipped, expected-failure or weakened cases:

- All four endpoint/mode combinations authenticate a real stored client key scoped to account A, dispatch that account through its strict proxy, and refuse account B, invalid keys and missing keys before network access. Both bearer and Anthropic x-api-key admission are exercised.
- All three parser inputs are submitted through pairing/import as an update, checked in real storage, and dispatched under a real stored key across all four combinations. The sibling account must remain unchanged. Cookie headers have no intrinsic origin; the existing explicit Conol origin is supplied to import.
- Real public fixture imports reject wrong origin, expired metadata, unsupported localStorage and a different update target without connection writes; foreign operator pairing is refused. A valid replacement changes only the paired account.
- Explicit session-creation 401/403/429 refusal must fall back from priority A to B, with exactly one A request and six B requests and the corresponding cookie/proxy snapshots.
- Malformed frames, HTML, partial EOF, partial body reset, uncertain billable submission, pinned quota refusal, abort and body deadline each run across both endpoints and modes. Error status, no success terminal, no replay and redaction remain strict assertions. Abort/deadline additionally require body cancellation.

This is added coverage, **not passing evidence**. No claim of completed acceptance or live provider behavior is made. Native isolated dependencies are required to execute it; no installation or shared dependency repair was attempted for this source-only unit.

Exact attempted focused command (repository root):

```sh
env -i PATH="$PATH" LANG=C.UTF-8 CI=1 HOME=/var/tmp/conol2034-evidence-kvmeiW/home DATA_DIR=/var/tmp/conol2034-evidence-kvmeiW/data TMPDIR=/var/tmp/conol2034-evidence-kvmeiW/tmp XDG_CACHE_HOME=/var/tmp/conol2034-evidence-kvmeiW/cache timeout 300s node tests/node_modules/vitest/vitest.mjs run tests/unit/cookie-flow-conol-web-2034.test.js --config tests/vitest.config.js --maxWorkers=2
```

Result: exit 1 before collection, missing `tests/node_modules/vitest/vitest.mjs`. Using the same private environment and individual 300-second ceilings, direct root lint components also exited 1: `node node_modules/eslint/bin/eslint.js src` (missing ESLint), `node scripts/build-anti-slop-plugin.mjs` (missing esbuild), and `node scripts/check-anti-slop.mjs` (missing oxlint). Raw logs are `/var/tmp/conol2034-evidence-kvmeiW/{test,eslint,bundle,slop}.log`. No generated bundle changed. Full inventory and local CI were not run.

### Bounded reproduction and repair boundary

The `partial EOF` rows deliberately send successful session/model setup, a 202 billable message acceptance, then one `stream_event` text delta and EOF without `done`. They demand an error and no success terminal with no second account dispatch. Local source inspection shows `collectEvents` returns at EOF and `assistantText` accepts streamed text without requiring a completion marker. This predicts a false success; it is **not runtime-validated in this checkout** because collection was blocked. The exact minimal product repair to evaluate is in `open-sse/executors/conol-web.js`: retain whether the vendor stream reached an explicit completion marker and reject an incomplete stream before constructing a success response. Preserve the billable attempt's terminal state so the gateway cannot replay on another account. No product file was changed. Other potential failures, including abort/deadline cancellation and fallback behavior, must be determined by running these ordinary tests; they are not asserted as established defects.

The orchestrator must supply isolated dependencies and rerun the focused file and lint on the new commit, retain any failing reproductions, and repair confirmed product defects separately before calling acceptance complete. There is no source acquisition after the freeze in this unit.

## Historical evidence (preceding nine-case revision only)

The focused command above was run with isolated dependencies and private paths under `/var/tmp/conol2034-run-*`; its final result is recorded below. Root lint components were run separately with the same environment and 300-second ceilings. Full CI is outside this worker's scope.

Result: the focused command passed 9 tests (one file). Pinned vendor 401 refusal was also checked in buffered and streamed OpenAI requests: one vendor call, the selected cookie and proxy only, an error status, and no `[DONE]`. The separate root lint commands `node node_modules/eslint/bin/eslint.js src`, `node scripts/build-anti-slop-plugin.mjs`, and `node scripts/check-anti-slop.mjs` exited 0; ESLint reported 348 warnings and no errors, and anti-slop reported zero diagnostics. `git diff --check` passed. These checks do not satisfy the full acceptance gaps listed above.
