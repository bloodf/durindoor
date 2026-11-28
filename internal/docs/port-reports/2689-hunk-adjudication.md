# #2689 frozen-hunk semantic adjudication

Frozen `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`; GATING candidate `22e408d7d63ce171613cd259da79aff7e6bd741c`; main `c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492`.

This supersedes unsupported semantic labels in the three launch ledgers, including report305eaea, auth43ad6 and provider7593 conclusions. Raw census, immutable spans, blobs and patch evidence remain evidence-only. Native formatting/lint is not preservation proof. No tests were collected or executed; no independent/live acceptance or author family is inferred.

The exact partition contains 82 unique input paths. The existing ledgers contain 753 records: auth-cookie 95, request-core 271, providers-docs 387. These comparisons overlap behavior; do not sum them into unique semantic changes. JSON retains every original record and maps it to one owning cluster. A separate complete comparison census adds the omitted auth/provider main hunks: 1214 records across both comparison sides (599 candidate, 615 main), not unique behavior changes.

Disposition applies to the stated condition only. MAIN-landed means named correction ancestry at exact main, not candidate-wide qualification. Candidate-present means inspected source exists. Unresolved is evidence debt unless an explicit defect is identified; it does not mean a test is absent.

## Caller abort around refresh and transport — fixed

Fixed caller waiting, not the underlying rotation: chatCore races the operation, embeddings delegates persistence to mediaRefresh, and BaseExecutor normalizes abort reasons. Detached persistence is intentional.
Correction: `8b1845372ec8f7bb129ae3a415eae2cb4e9ff21d`. MAIN-landed named correction(s): `8b1845372ec8f7bb129ae3a415eae2cb4e9ff21d`.
Witness: `tests/unit/parity-abort-refresh-waits.test.js` → `standalone chatCore and BaseExecutor fallback abort handling > races standalone chatCore executor.refreshCredentials against abort while persisting rotated tokens`, assertion lines 315, 316, 320, 321, 322; fails if caller hangs, dispatch retries after abort, rotation is lost, or listener survives. Further exact assertions are in JSON.

## Early canonical Z.ai proof isolation — fixed

chatCore invokes isolateZaiRequestProof before downstream processing; canonical zai-web preserves proof, other providers get a cloned envelope with recognized proof fields omitted. This fixes leakage rather than retaining the frozen code literally.
Correction: `6cc98a05ef2f558a3249ef5c1b6ef6513ef02fd8`. MAIN-landed named correction(s): `6cc98a05ef2f558a3249ef5c1b6ef6513ef02fd8`.
Witness: `tests/unit/zai-request-proof-provider-isolation-2034.test.js` → `preserves %s nested=%s for a later Z.ai member`, assertion lines 77, 78; fails if later canonical Z.ai combo member loses its proof. Further exact assertions are in JSON.

## Signature provenance and failed-write retention — fixed

writeSignature queues each failed replacement even over an old persisted row. persistEntry checks entry identity after adapter open; readPersisted consults the newest pending entry and does not resurrect an older longer-lived row.
Correction: `5bd6409c94c0f5124c7936774ea495fa0c2c1566`, `786410e15553e33e4bf757811829fe26edcc5c78`. Candidate-present; no main semantic landing credited.
Witness: `tests/unit/antigravity-signature-stale-writeback-2034.test.js` → `failed replacement bookkeeping > retains changed provenance even when the signature text is identical`, assertion lines 148, 149, 150, 151, 152, 155; fails if same signature text bypasses account/session/model-family provenance. Further exact assertions are in JSON.

## Cookie chunk capture and import isolation — fixed

Capture probes canonical names and overflow sentinel; NextAuth chunks supersede whole cookies, Arena keeps its first-gap contract, and oversized bodies never leave the browser. Server names match capture bounds.
Correction: `3c767167d43323ef1506d7aa7ab7198576fd2842`, `9d23231c1d939ef1a0a28c7071406d147cce94ff`. Candidate-present; no main semantic landing credited.
Witness: `tests/unit/complete-cookie-whole-chunk-integrity-2034.test.js` → `does not truncate sixteen chunks beside a whole cookie: the superseded whole copy is left out`, assertion lines 195, 198, 202, 203; fails if capture truncates the effective session. Further exact assertions are in JSON.

## HAR metadata survives copies — fixed

Parser rejects explicit invalid scope/expiry before offering candidates and carries expirationDate as plain data. This replaces the frozen weaker metadata handling.
Correction: `3c767167d43323ef1506d7aa7ab7198576fd2842`. Candidate-present; no main semantic landing credited.
Witness: `tests/unit/complete-cookie-chunks-har-integrity-2034.test.js` → `drops only the invalid request; copies offer the fresh one with its expiry intact`, assertion lines 235, 238, 239, 240; fails if copy resurrects rejected request or erases expiry. Further exact assertions are in JSON.

## OAuth helper extraction and error boundaries — unresolved

Imports belong with their callsites. Qwen retains PKCE/client/proxy polling, Kiro preserves IDC issuer distinction, and Copilot decoder suppresses unknown upstream text. iFlow error changes need a dedicated adverse-body mapping before all OAuth hunks can be qualified.
Correction: `969c75c2b4687763f9b086b204345ccff39ad157`, `f210765559a1a8e17f2ef0bbfa87380e5eced307`. Candidate-present; no main semantic landing credited.
Witness: `tests/unit/provider-signin-qwen-parity.test.js` → `production Qwen contracts > binds each device exchange to its verifier and proxy`, assertion lines 25, 27; fails if device verifier or proxy crosses accounts. Further exact assertions are in JSON.
Next order: iFlow token/profile error body cancellation and malformed success-message redaction not individually adjudicated here. Map existing iFlow adverse-body rows to providers.js error branches; add a transport-only test only if no equivalent assertion exists.

## Enterprise credential/client/issuer binding — unresolved

ghe-copilot delegates to bound request context; providerCredentials validates the exact session provenance shape and clears obsolete API metadata only on re-mint. Witnesses establish executor isolation; metadata persistence equality/null-reset branches remain separately unqualified.
Correction: `f210765559a1a8e17f2ef0bbfa87380e5eced307`. Candidate-present; no main semantic landing credited.
Witness: `tests/unit/ghe-origin-completion-2034.test.js` → `refuses a changed client, issuer, proxy or session token without dispatch`, assertion lines 73, 75, 76, 77; fails if changed client/issuer/proxy/token can dispatch. Further exact assertions are in JSON.
Next order: safeGheSession exact-shape validation, deep equality and copilotApiUrl:null persistence are not covered by the cited executor assertions. Map provider-credentials tests or add one coordinator test for remint with null API and unchanged provenance; assert exact persisted patch and no sibling write.

## Cookie replacement invalidates old browser/proof state — unresolved

handleCookieImport calls zaiProofResetPatch and savedBrowserStateInvalidation and checks CAS applied before success. Helpers bind invalidation to selected row/provider/old cookie; assertion mapping for concurrent replacement is still unresolved.
Correction: `0d5af4a649fe52069a066c8b3fdd7c664ee01f9c`, `6419bc2530fa29ea08bce938dafc9edda9be48d1`. Candidate-present; no main semantic landing credited.
Next order: concurrent ChatGPT replacement must return 409 without overwriting newer cookie/storageState; changed Z.ai token must drop all stored proof aliases while same token preserves them. Map existing import/update tests; if absent add paired-import CAS race and same/different Z.ai token cases using private in-memory rows.

## Accepted Tencent/MaxAI terminal streams and accounting — fixed

chatCore records an idempotent unknown receipt from server-observed acceptance, suppresses measured abandoned usage, and carries private partial-output provenance. nonStreamingHandler and postProcess stop sibling/outer replay after unusable accepted bodies; explicit refusals still fall back.
Correction: `3a86422253a46326179e6935d9c02e0c8edb0fb5`, `28dd91599ddfc24b80a8e3c89b41e967c3a9bb39`. Candidate-present; no main semantic landing credited.
Witness: `tests/unit/complete-cookie-unknown-cost-accounting-2034.test.js` → `one selected-account uncertainty receipt: %s anthropic=%s stream=%s`, assertion lines 48, 49, 51, 52, 69, 70, 71; fails if accepted body error is successful, measured, duplicated, or replayed. Further exact assertions are in JSON.

## Adaptive compression budget and usage projections — unresolved

compressionHook disables lite cachedPrefix while over adaptive target. Existing adaptive-budget assertions prove escalation but do not establish this changed option branch; stream/nonstream estimated margins and provisional output require their own selector mapping.
Correction: `795f37e414a149fae28531bc486e1918eda96320`, `8a0f94ff2f9896761b58f7668650ea20809a9f8b`. MAIN-landed named correction(s): `795f37e414a149fae28531bc486e1918eda96320`, `8a0f94ff2f9896761b58f7668650ea20809a9f8b`.
Witness: `tests/unit/compression/adaptive-budget.test.js` → `context overflow with no explicit stack escalates through the available ladder`, assertion lines 57, 58; fails if adaptive overflow never escalates. Further exact assertions are in JSON.
Next order: over-target lite receives cachedPrefix:false; Claude provisional output and Responses terminal estimated margin applied once without changing recorded or provider-reported usage. Map dedicated stream/usage tests; add an engine spy at compression seam only if absent, comparing over-target and already-fitting requests.

## Soniox billable 503 and default transport — fixed

sendOnce chooses noTransportReplay only for billable sends. refusal keeps native 503/Retry-After and adds unknown-cost acceptedJob, while free upload/read stay free. Route witnesses select one account and stop replay. Poll-window changes are outside this qualified subset.
Correction: `f242d376d01fe9ad2b8f838b1189e515b01ad925`, `b2e14f59c814acea0ed82135b325af46ec497bdc`. Candidate-present; no main semantic landing credited.
Witness: `tests/unit/soniox-503-accounting-2034.test.js` → `billable 503: one send on the first account, one unknown-cost receipt, no next-account replay`, assertion lines 395, 396, 397, 407, 408, 410, 411; fails if billable 503 retries another account, loses status/header, or produces extra receipt. Further exact assertions are in JSON.

## Rev AI billable submit 503 and default transport — fixed

Billable multipart submit explicitly suppresses proxy-to-direct replay. A 503 keeps native status/reset but records submit-unknown; free reads retain their contract.
Correction: `4010c48c57bd41e2432648ac18efe6c47f33299d`, `4cb7cc093e6724f1fe62227e6fd522d90c0f1302`. Candidate-present; no main semantic landing credited.
Witness: `tests/unit/revai-stt-submit-503-2034.test.js` → `records one unknown-cost receipt on the selected account and never tries the next`, assertion lines 184, 185, 350, 362, 364, 365; fails if 503 lacks unknown receipt or retries selected/sibling account. Further exact assertions are in JSON.

## Bedrock bearer-only authentication and connection snapshots — fixed

Adapter and discovery reject IAM cues by presence and clone selected credential/region before awaits; egress disables environment fallback. Rejecting unsupported IAM is a bounded correction, not evidence of missing transitive registry dependencies.
Correction: `de1ed26c1a64c39098f462f2646985d50c925099`. Candidate-present; no main semantic landing credited.
Witness: `tests/unit/bedrock-embedding-auth-parity-2034.test.js` → `refuses ${field}=${JSON.stringify(value)} at either storage level before invoke/discovery`, assertion lines 31, 32, 34, 35; fails if IAM cue sends a secret as Bearer or creates accepted work. Further exact assertions are in JSON.

## CLOVA/Mixedbread/NanoGPT default embedding transport — unresolved

Changed default calls set noTransportReplay rather than relying on replayable JSON body heuristics. Witnesses cover physical proxy legs and CLOVA fan-out. Per-provider hunk attribution remains evidence-only until each factory entry is matched.
Witness: `tests/unit/embedding-stage-transport-replay-2034.test.js` → `never resends an earlier or the failed input after a reset mid fan-out`, assertion lines 266, 267, 268; fails if fan-out resets replay previous or current input. Further exact assertions are in JSON.
Next order: map each adapter factory row to exact changed transport hunk and correction commit. Inspect provider matrix in embedding-stage-transport-replay test; reuse its physical-leg assertions, not simple-c suite name.

## Remaining native classification and Soniox poll window — unresolved

Default replay fixes are separately qualified below. Gladia billable-503 classification and Soniox poll-window/body budgets still require their exact receipt/deadline assertions; generic no-replay tests cannot qualify those timing/classification changes.
Witness: `tests/unit/gladia-stt-submit-503-2034.test.js` → `it("bounds a stalled 503 body and sends nothing more", async () => {`, assertion lines 259, 261. This bounds stalled 503 bodies; it does not alone qualify the entire classification or Soniox poll window.
Next order: map Gladia receipt classification and Soniox total/poll/body deadline assertions to the changed callers. No new product defect or missing test is inferred from the outstanding mapping.

## Registration and test-fixture preservation — unresolved

Generated registry/index imports are not missing-source proof. Fixture temp-root/clock/report changes must be checked with their enclosing provider contract; file presence or lint is insufficient.
Next order: all changed registration entries and fixture isolation/clock teardown remain semantically unqualified. Trace each generated import to its module/export and each fixture change to existing adapter/route assertions; preserve staged status. Use register-native-01/02/02-original-contract/03 focused runs after source mapping.

## Model discovery, effort defaults, policy and dashboard probe state — unresolved

Changed model paths include TrustedRouter redirects/catalog parsing, GHE bound discovery, OpenRouter decision merge, cookie-auth generic-fetch exclusion, raw-model policy precedence and dashboard per-model errors. These independent conditions cannot inherit auth-suite conclusions.
Next order: policy precedes unknown/ambiguous model disclosure; selected GHE discovery uses session binding; cookie auth never becomes Bearer; model probe errors stay keyed by account/model; effort default does not override explicit intent. Map existing model policy/catalog/probe tests to these branches before adding targeted resolver and dashboard-state tests.

## Image bounded reads and optional-session video selection — unresolved

ImageEdit replaces inline reader with shared helper; video quota-preflights each unpinned selection and permits fallback only for proven pre-submit failure without acceptedJob. Candidate source supports intent, not full assertion coverage.
Next order: bounded image reader preserves abort chain and ceiling; video pin/key-scope/quota/exclusion loop never retries accepted/ambiguous work. Map existing bounded-request and optional-session video tests; add only uncovered branch witnesses.

## Other stream terminal and error mapping changes — unresolved

sseToJson carries actual partial-output evidence, stream.js refuses sentinel-only tool completion, error.js changes need their own parser/assertion map. Tencent/MaxAI witnesses cannot qualify every stream/error hunk.
Next order: incomplete tool streams must not synthesize success; parser partial evidence must reach no-replay consumers without trusting client markers. Map stream-terminal-outcome, incomplete-Claude and special-executor terminal tests to exact spans before assigning preservation.

## Documentation contracts — retained

Docs-only changes describe staged/native adapter limits and catalog/auth setup. Retained here means source contract present in candidate, not that all documented runtime behavior has passed. No runtime assertion is substituted for prose.
Source witness: candidate documentation paths and spans in the provider/auth ledgers; contract text is the witness, not a fabricated runtime assertion.

## Native default transport corrections — fixed

- `deepgram-tts`: correction `a7620118b8763016be08ef9b279bbc6885ce9a49`; `tests/unit/deepgram-tts-default-transport-replay-2034.test.js` → `it("does not resend after the caller aborts an in-flight proxy send", async () => {`, assertion lines 165, 166. Fails on replay or lost accepted-work evidence.
- `fishaudio-tts`: correction `4af39a40bb68732762825f3f2fc86c0614883636`; `tests/unit/fishaudio-tts-default-transport-replay-2034.test.js` → `it("does not resend after the caller aborts an in-flight proxy send", async () => {`, assertion lines 162, 164. Fails on replay or lost accepted-work evidence.
- `gladia-stt`: correction `5198461fe67ddcb9967442648dbe3261196a67c8`, `81cda84059b861fd0ef8ea2f42c2a436d8a93b66`; `tests/unit/gladia-stt-default-transport-replay-2034.test.js` → `it("does not resend after the caller aborts an in-flight proxied create", async () => {`, assertion lines 197, 199. Fails on replay or lost accepted-work evidence.
- `huggingface-tts`: correction `44a8d08d506bb0e8b349c30379773dc46731cb99`; `tests/unit/huggingface-tts-default-transport-replay-2034.test.js` → `it("does not resend after the caller aborts an in-flight proxy send", async () => {`, assertion lines 179, 181. Fails on replay or lost accepted-work evidence.
- `hyperbolic-tts`: correction `1a5abcdcb987fa0e7ede2773f1d1a5f1b22ba804`, `9c1b4373082c50b0ce85962140a4e0be2e583d4b`; `tests/unit/hyperbolic-tts-default-transport-replay-2034.test.js` → `it("does not resend after the caller aborts an in-flight proxy send", async () => {`, assertion lines 169, 171. Fails on replay or lost accepted-work evidence.
- `mistral-stt`: correction `26c0c13a906969607f4ce200828d5035d6e98078`; `tests/unit/mistral-stt-default-transport-replay-2034.test.js` → `it("does not resend after the caller aborts an in-flight proxy send", async () => {`, assertion lines 184, 186. Fails on replay or lost accepted-work evidence.
- `nanogpt-tts-stt`: correction `3fd47c73c9c0d2c2e29848d52d5d16a1ce6a1611`, `e65ded03c87cc2d19629d90c2a81ce9dfb8a2a2e`; `tests/unit/nanogpt-tts-stt-default-transport-replay-2034.test.js` → `it("does not resend after the caller aborts an in-flight proxy send", async () => {`, assertion lines 254, 256. Fails on replay or lost accepted-work evidence.
- `nanogpt-image`: correction `9523194898756bd060b2367bb4444df81f1c2311`; `tests/unit/nanogpt-image-global-fetch-replay-2034.test.js` → `it("in-flight abort on the proxied send: one send, uncertain marker, no fallback", async () => {`, assertion lines 225, 226, 227. Fails on replay or lost accepted-work evidence.
Candidate-present source fixes; individual source/helper diffs and injected-transport assertions are in JSON. These witnesses do not imply native registration or live acceptance.

## Remaining authority and risks

Main-side deltas remain unresolved except scoped corrections matched to identical changed source and identical test blobs; an omission can simply be unshipped work. No justifieddrop is assigned solely from deletion. Existing test fixtures and imports are evidence, not runtime qualification.
Prioritize unresolved credential persistence/CAS and compression/terminal branches, then provider-by-provider transport mapping and registration/fixture contracts. JSON lists narrow proposed commands; none was run. The parent assigns product/test changes.
Report-only changes do not repair a product gap or satisfy the candidate gate. Refs #2689. Refs #2034.
