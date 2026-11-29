# Private integration contract triage

This report qualifies documentation only. It does not establish runtime parity, UI completion, browser acceptance, or a passing integration gate. No product or test changes were made.

## Exact comparison and retained evidence

Candidate: `c6e3270402e1011d4b303afff8ceeedfa665fc5d` (locally resolved from `c6e3270402e1`). Qualified main: `795f37e414a149fae28531bc486e1918eda96320`. Neither revision was moved. The report checkout started at `c14f2f4e2d924e24cc56829e87cb799cb8d0410c`; source conclusions below use Git objects at the two requested revisions, not the working tree.

The requested artifacts are absent from this isolated checkout. They were read at the coordinator repository root `/home/cortexos/Developer/github.com/bloodf/durindoor-sync`:

| Retained artifact relative to that root | SHA-256 |
| --- | --- |
| `.orq/units/integration/head-c6e3270402e1.json` | `cfa879ce8a9d6e89dd97d6023f15f992152b0c8b83e11b1954eff3f61e48de9c` |
| `.orq/units/integration/head-c6e3270402e1.log` | `3b9ec8dc2770e5e6966fa80bcc8ba2158b50c1a5f29465f3889d68de1d82414c` |
| `.orq/orders/integration-c6e327-red-triage.json` | `f9eb6c2e0113fd8913d10764ce6637c7630f39e566c9f766c927925227baee01` |

The last path is the root triage order's actual retained location, not a replacement file. The receipt records the full candidate SHA and a failed gate. Its summarized baseline failures are not a separate execution on qualified main. The log is authoritative for literal assertion results.

## Staging directory inventory

`tests/unit/port9r-3363-nous-provider.test.js:145`, “is data only and is not imported by production code”, expects `fs.readdirSync(.../open-sse/providers/staging)` to equal `["nous.json"]`. Log lines 8830–8846 report actual `["gapgpt.json", "nous.json"]`. The preceding assertion checks that `staging/nous.js` does not exist; this failure does not demonstrate a production import of staged Nous.

Both revisions contain the identical test blob `61d2780e4e32bc24d83f0d211e84ffba1b82feff` and Nous metadata blob `a4ec220a238386c0ea703c0b3672ec589bed28bd`. Main's staging tree contains only `nous.json`. Candidate additionally contains `gapgpt.json`, blob `d6d740781e3ba0703f595f8396cf030b7d5f380a`, introduced by `1a91a587b25d530b5a46382de984d91965504afd`. Thus the failing directory equality is an introduced integration mismatch, not an inherited main inventory failure. The exact singleton expectation predates the addition.

Existing unit `9router-gapgpt-provider-usage` owns that addition: its retained gate receipts and the commit's actual changed paths corroborate its report `9router-gapgpt-3350-request-usage.md` and registration manifest. Nous promotion remains `register-auth-06`, explicitly recorded in the unchanged Nous test/metadata contract. No promotion or auth gap is established here.

Bounded follow-up: have the existing GapGPT staging owner and Nous/auth owner reconcile the shared staging inventory contract. Preserve explicit expected staged entries, absence of executable staged Nous, and registration/import protections. Do not remove GapGPT, weaken assertions to mere containment, or exclude the file. This report authorizes no repair.

## Provider detail initial reads and writes, both V5 variants

`tests/unit/provider-detail-split.test.js:29` expects an exact 15-request initial GET sequence ending in readiness, routing, and `/api/models/auto-sync?provider=openrouter`. Its later assertions require PUT `/api/providers/c1` with `{isActive:false}` and PATCH `/api/settings` with `{providerStrategies:{openrouter:{fallbackStrategy:"round-robin",stickyRoundRobinLimit:1}}}`.

Log lines 82762–82816 show both V5 false and true failing the initial sequence: an extra GET `/api/provider-models?provider=openrouter`. For false it follows auto-sync; for true it precedes auto-sync. Neither row reaches the connection toggle or strategy write assertions. Write preservation is unproven, not a demonstrated write regression.

The test blob is identical in main and candidate: `6285119ba526a5fb52d388affd32f51449234ab0`. The page wrapper is also identical: `62b7a0496a79b53fba4dfbb10d9acf3fe27f2cca`. Candidate `ModelVisibilityControls.jsx:30–38` loads the provider-models endpoint in its mount effect. `sections/ProviderDetailSections.jsx:20,774` imports and mounts it without a V5-only condition. Main has no such component or mount. Section blobs are main `eded3a4c791c0e2df0545e482ad9f50b972f9176`, candidate `23f794c89fa232a53372e7342fc01db30310d3e6`.

This extra read is introduced by visibility integration, not inherited from the main page wrapper. Existing `visibility-dashboard-controls` owns the component and mount: commit `dfa4a54e67095d44e8ca3721f8911ca0efe880c2` adds both alongside its report and `parity-visibility-dashboard-controls.test.js`; its retained gate-1 receipt names that exact head. Ownership follows actual source additions and receipt, not commit title alone.

Bounded follow-up for that owner: reconcile the explicitly required visibility read with both legacy/V5 request contracts, retaining exact request coverage and both subsequent write assertions. Determine whether ordering is a required contract rather than silently relaxing it. No new independent unit is needed.

## Direct settings requests

`tests/unit/review-r-settings-callers-b.test.js:20–22` recursively scans real `../src/app` and `../src/shared` JS/JSX files, skips API directories and stories, and expects no literal `fetch` or `requestJSON` calls to `/api/settings`. Log lines 82833–82848 report exactly one offending file: `../src/app/(dashboard)/dashboard/providers/[id]/ModelVisibilityControls.jsx`.

Candidate component lines 67 and 74 directly GET settings with `cache:"no-store"` and PATCH `{combosOnlyProviders:next}` inside `saveDefault`. That routine also reads provider nodes, normalizes existing provider defaults, preserves other entries and reloads visibility. These direct calls bypass the shared settings store contract. They are not the mount GET described above.

The settings test blob is unchanged: `ea0ede46452912fb86aceb4e9ddf9bd8c1fb6e54`. The component is absent on main and has candidate blob `cb7bfa3fce6bf31815d007904f8ef11647d46d41`. A bounded source census over `git ls-tree -r` JS/JSX paths, reading each with `git show REV:path` and applying the test's literal-call predicate, returned `[]` on qualified main and only this component on candidate. It excluded API directories and stories exactly as the test does. The retained log supplies runtime test evidence only for candidate; no separate main run is claimed. The reported offending source is introduced, even though the store invariant already existed.

Bounded follow-up stays with `visibility-dashboard-controls`: route the default-setting read/write through the existing shared settings store, preserving normalization, other providers' defaults, failure details and readback. Keep the empty direct-call census assertion; do not exclude JSX, visibility files or this endpoint. Existing visibility scope remains owned; this is a demonstrated integration gap within it, not a new auth or visibility feature request.

## Execution and limits

Explicit test reruns: **not run**. `node_modules`, `tests/node_modules` and `tests/node_modules/vitest/vitest.mjs` are absent in this checkout. No installation, dependency relink, deletion, source-only setup, filename shim or borrowed runner was attempted. Intended files were only `unit/port9r-3363-nous-provider.test.js`, `unit/provider-detail-split.test.js`, and `unit/review-r-settings-callers-b.test.js`, from `tests/`, with `--maxWorkers=2`. Their source uses mocked transport/fetch; no live provider or settings action was performed.

Documentation evidence command (run after the report was written):

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'timeout 300 node scripts/check-docs.mjs'
```

The wrapper creates private `/var/tmp/durindoor-evidence-*` HOME, DATA_DIR, TMPDIR and caches and executes with a credential-stripped allowlist environment. Result: exit 0, `Documentation integrity checks passed.` This checks documentation integrity only. No failed test command was issued; the dependency inspection reported `No such file or directory` for the three dependency paths above. Retained failures are quoted with exact assertion output above; they are not fresh reproductions.

Senior-frontend guidance was read for UI source inspection. Browser/visual acceptance remains owner-deferred. Catalog generation, exact route policy, Qwen readiness and story/main merge repairs remain outside this report. No full inventory, browser, e2e, upstream fetch, production action, GitHub write, push, merge or frozen-head modification was performed. No inherited failure among these four retained assertion rows is established by the immutable comparison; no claim is made that main passes all three files or that the candidate preserves writes.
