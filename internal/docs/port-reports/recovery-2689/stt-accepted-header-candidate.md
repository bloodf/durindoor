# STT accepted-job header recovery candidate

**Disposition: NOT READY.** This is a documentation-only candidate record on `auth/recovery-2689-stt-with-accepted-header`, directly above immutable C3 base `6706590fadf303ad6d82fc201409fb237d43ecf9`. The base commit and tree remain unchanged. Independent final-diff review and the parent exact-head gate are pending.

## Scope and provenance

The only native branch deliverable is this report. No integration product source, registration, catalog, adapter, or test file is changed. The candidate identifies the exact minimal prerequisite from authored source commit `2798fdf502a676aa51ce0385e34bc74a1615bf35`; that commit is provenance evidence, not an inferred upstream family or Git ancestry claim. Source family is **not inferred from Git**.

At the base, `src/sse/handlers/stt.js` is blob `b839549da863bc6c8d42622e8f8511e8a1cea06d`. The authored source has blob `83f06a237a858e9c34cdd98e2b73d462e7d90686`. The base function context already calls `recordAcceptedJobUsage` inside `recordAccepted`, and returns either the recorded response or a generated error response. The missing prerequisite is the accepted-job response marker consumed by combo routing to prevent sending the same audio to another model after a possibly billable accepted job.

## Exact source-only assembly

Extract only these two hunks from `src/sse/handlers/stt.js` in source commit `2798fdf502a676aa51ce0385e34bc74a1615bf35`:

```diff
-import { handleComboChat } from "open-sse/services/combo.js";
+import { ACCEPTED_JOB_HEADER, handleComboChat } from "open-sse/services/combo.js";
```

```diff
-    return result.response || errorResponse(result.status, result.error);
+    // A combo must not send the same audio to another model: the job may still bill.
+    const response = result.response || errorResponse(result.status, result.error);
+    const headers = new Headers(response.headers);
+    headers.set(ACCEPTED_JOB_HEADER, "1");
+    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
```

The existing comment documents the behavior. Existing route assertions already discriminate this contract; no assertion is weakened, deleted, or added here. The exact source-file delta is the two hunks above, with no source ancestry, registration, catalog, or adapter content.

## Parent focused evidence

The supplied exact-base focused run is preparation evidence, not qualification of this candidate tree. Evidence directory: `/home/stormtrooper/checkpoint-evidence/auth-stt-670659-focused-20261128/`; recorded head `6706590fadf303ad6d82fc201409fb237d43ecf9`; 219 tests, 214 passed, 5 failed. All five failures are the Gladia/RevAI route assertions missing `ACCEPTED_JOB_HEADER`. The recorded cause explicitly says the candidate `recordAccepted` returns a bare response and identifies the omitted header prerequisite in authored source commit `2798fdf502a676aa51ce0385e34bc74a1615bf35`. No failure is attributed to the environment.

The evidence selectors cover eight files: `native-mistral-stt.test.js`, `native-gladia-stt.test.js`, `native-revai-stt.test.js`, the three Mistral/Gladia/RevAI default-transport replay tests, and `gladia-stt-submit-503-2034.test.js` plus `revai-stt-submit-503-2034.test.js`. Their normal test imports reach the handlers under test; test infrastructure and dependency closure are those captured by the supplied run. No new import or test execution is claimed for this report-only tree.

## Candidate identity and validation limits

Base commit: `6706590fadf303ad6d82fc201409fb237d43ecf9`.

Base tree: `9a585799628f81f573cadbc24735e1ef48115562`. The report-only candidate tree and diff identities are recorded with the candidate commit at delivery; the diff hashes are intentionally not self-embedded because changing this report changes those hashes.

Authored source-file delta SHA-256 (`git diff BASE SOURCE -- src/sse/handlers/stt.js`): `569d4e86bd02456ac0b916441a78fe76c8c1ed71f7b3a89cd26dccfa0df9a701`.

Only `git diff --check` is permitted as a check for this deliverable. No tests, installs, product imports, overlays, cache changes, network, GitHub, push, merge, watch, production, or machine changes are performed or claimed. The recorded parent test run does not qualify this candidate tree.
