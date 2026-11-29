# #2034 Z.ai reviewed correction candidate

## Candidate identity

Mechanical assembly record only. This is not a READY verdict or merge
authorization. The candidate is a new local branch created from the exact
reviewed source head; the source branch and its tree were left untouched.

| Field | Value |
| --- | --- |
| Candidate branch | `auth/2034-zai-reviewed-correction-candidate` |
| Candidate head | `9493964d31eb0b058e9ef36d304831569c33513e` |
| Candidate tree | `eb5dc5c1a5cab94edff84998393478655b88bd20` |
| Exact base / reviewed source head | `eb93adee35dea216d5c9bf6c3919985103115095` |
| Declared original base | `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b` |
| Merge base with declared original base | `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b` |
| Full binary diff SHA-256, cumulative from declared original base (`dc624113..9493964`) | `2555993a20a75874c40b48ab98410dd3d97db4a3f135c52f3a11a6483d8e8000` |
| Incremental correction diff SHA-256, from prior reviewed head (`eb93adee..9493964`) | `0af37e26e5ac1eae99f216009c4bd21bee794b9598aa0fa3bcded8997b056f9d` |

The two hashes describe different bases and are not interchangeable. The first
covers the whole range from the declared original base, including the seven
existing commits. The second covers only the three correction commits above the
exact reviewed source head. Both were recomputed from Git objects with
`git diff --binary <base> <candidate>`; default and `--no-renames` forms agree.

The seven existing candidate commits from `dc624113` through `eb93adee` remain
in history unchanged: the exact prerequisite report and cookie-flow test
restorations, followed by the five feature patches. No integration ancestry was
cherry-picked. The three correction commits below are the only commits added.

## Correction mapping

Each source commit was cherry-picked in the requested order. Stable patch IDs
match source to candidate. Every touched path has the same pre-change blob, the
same post-change blob, and the same per-path binary delta SHA-256 on source and
candidate.

| Source commit | Candidate commit | Stable patch ID |
| --- | --- | --- |
| `e6b77252a475ead5662c67abd9ff7b717fcc4be2` | `f116198a3ac880c541a4a5b9e1f5144b7a39cbd5` | `982cbf0bc576432180e49724c50a7370fae3b49a` |
| `b3beedef3451976647c7b86d78d77b5fa911b466` | `8b63219d046f8d81f39197940e1c631a8bf0dcce` | `060b7613cb32d7ab2965a5321c9c0fc0d9621c8d` |
| `21a0d5e1735277fd932e26e07734160cf84bf5b8` | `9493964d31eb0b058e9ef36d304831569c33513e` | `5d6afe4171eba2c1d8674fffcbad8577523d91d6` |

Per-file old blob → new blob mappings (identical on source and candidate):

| Source commit | Path | Blob mapping | Per-file delta SHA-256 |
| --- | --- | --- | --- |
| `e6b7725` | `internal/docs/port-reports/fix-zai-source-token-proof-2034.md` | `703249040ce173104af2ca1ee74c5af6d85639d8` → `0f611dafe6f09c5d917785028b84f39efa12bc05` | `d8d8f4d9586059592da5b42970d4b286e608d86a85e880a9fc922e50f5fca52f` |
| `e6b7725` | `open-sse/executors/zai-web.js` | `63469663d81591de5bcfbca2c98f9a70fd27e840` → `3b035b6e02bdb9bdf7b816ea669db0c53a34eb82` | `e4ffe82423663bba333dd0307fad921dae8b7b2bf4538ddec8bbd30f32d169dd` |
| `e6b7725` | `tests/unit/fix-zai-source-token-proof-2034.test.js` | `6767a70ced6c00cfe0dc4595ef973cdd84e6f545` → `bf7cacdd43c5f9c6e9efac67ddaedcbdb22ee8d7` | `dccf0db34d3f3f6fd0a6fb9517eb22f663700f5c6d45c8d74f6f15fdbbacadea` |
| `e6b7725` | `tests/unit/zai-web-proof-combo-fallback-2034.test.js` | absent → `15697e73683665c1feefe3a96a631a009146c5e7` | `8a14051323f2f7fa96b0090492f1679a4af0bd34818f8f700a9465b498354305` |
| `b3beede` | `src/lib/db/helpers/providerSpecificDataSecrets.js` | `54ba338985293c23a0c45f5c6d10409b4a18415e` → `0a1204fee04a0e2e30cb6dce95f5103b8cd8242e` | `0f94cd6be443fa48f6bcd950868483e2c820f1f72c27076f895f24e79b9043e6` |
| `b3beede` | `src/lib/providerRouteHandlers.js` | `551346c03401e627d150d3ba9e8f58548ee873d5` → `2041b899e5252eaa5f6787f232cecca832961ada` | `f7b4afd349db82a069d51b1e27865b11462c7d51ff9b78b317262efe5f4a2c6a` |
| `b3beede` | `tests/unit/review-x-provider-secrets.test.js` | `ba77649f9daecaad37361923754710938d950fff` → `f82cad42296c840e5ca55e3945a55e73095a8acf` | `746081ea51bbd6c2f1040d0a638221ac0daf6482832c64371865e23dedea1dd7` |
| `b3beede` | `tests/unit/zai-web-proof-metadata-boundary-2034.test.js` | absent → `01ee8977f9ba768f112957d1b772bc1d65a4a144` | `cc8c572ee75fc9977b73600f29305a8691c9ee8c946aae5ec273551b58d4970d` |
| `21a0d5e` | `tests/unit/review-x-provider-secrets.test.js` | `f82cad42296c840e5ca55e3945a55e73095a8acf` → `7780c4b92e50c067c6177dd28e53d08aa77cf5ec` | `ac93ef7192e10204f254ab4efe02a661f19c5b25c792994401d0304334f420b6` |
| `21a0d5e` | `tests/unit/zai-proof-metadata-secret-boundary-2034.test.js` | absent → `01ee8977f9ba768f112957d1b772bc1d65a4a144` | `5df34570f1302e1d03602237a4826b3315d9924d45f9d5f6509ff143323c8207` |
| `21a0d5e` | `tests/unit/zai-web-proof-metadata-boundary-2034.test.js` | `01ee8977f9ba768f112957d1b772bc1d65a4a144` → absent (rename source) | `03cfcfece0b2498c07ec932716c000ff030b151cdb187121a20ecb2529cf45e8` |

The rename preserves the suite contents exactly and gives it the requested
`zai-proof-metadata-secret-boundary-2034.test.js` name. The added file's
candidate blob equals its source blob.

No conflicts or missing prerequisites occurred. No product or test logic was
authored during assembly. Product provenance is recorded separately in private
evidence and is not restated here; Git author/committer identity is not evidence
of it. This assembly makes no separate authorship or model-family claim.

## Focused validation

Before Vitest, `test -f` succeeded for every explicit selector below. The run
used `tests/vitest.config.js`, two workers, a disposable detached candidate
worktree, private `/var/tmp` HOME/DATA_DIR/TMPDIR/cache/store paths, and an
`env -i` child environment without provider or publisher credentials. Root,
CLI, and test dependencies were installed frozen into the unique private pnpm
store. Each command was limited to 300 seconds. No live provider, browser,
Docker, or `~/.9router` was used.

| Selected suite | Passed tests |
| --- | ---: |
| `cookie-flow-zai-web-2034.test.js` | 31 |
| `zai-web-provider.test.js` | 3 |
| `fleet-provider-zai-web-acceptance.test.js` | 6 |
| `provider-registration-web-batch-a-routes.test.js` | 24 |
| `review-x-executor-send-2.test.js` | 28 |
| `web-session-redirects.test.js` | 46 |
| `fix-zai-source-token-proof-2034.test.js` | 20 |
| `zai-web-proof-combo-fallback-2034.test.js` | 15 |
| `zai-proof-metadata-secret-boundary-2034.test.js` | 3 |
| `review-x-provider-secrets.test.js` | 3 |
| **Total** | **179** |

Vitest reported 10 selected/discovered files and 179 passed tests; there were no
missing selectors, empty collections, or failures. This run includes the 15
new combo fallback cases. Previous “evidence54” is not represented as covering
those cases; the earlier changed-file checks190 covered that suite.

Raw output is retained at
`~/checkpoint-evidence/own-run/2034-zai-reviewed-candidate/focused-vitest.log`
with SHA-256 `a2a58f8fe334ad658600c44b2a3b35aba9ab133e90c11139e47e552b74cf8d6c`.
`git diff --check` passed. The focused run did not execute lint, typecheck,
build, docs/catalog/inventory checks, changed-file gates, full inventory,
browser/e2e, or the independent review. No broad source inventory was run, so
this evidence makes no whole-tree inventory claim and did not surface an
inventory mismatch to resolve.

## Status

This is a mechanically assembled correction candidate with focused tests
passing. It is not READY and is not merge authorization. The parent reduced
gate on the exact candidate head and a fresh independent review remain
separate requirements.
