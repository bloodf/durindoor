# Frozen unresolved evidence verification 27

Frozen upstream master: `5ae63d22847e07042e235b40e1d926b65e509013` at `2026-11-27T23:49:25.752045Z`. Local source inspected at `6b4801e012d50b7f82d82553f2a5a069accd22cd`. Only the three requested unresolved rows were reviewed. This source-only report does not qualify the product or declare parity complete. Existing test assertions were read, not executed.

| Pinned PR | Disposition and precise evidence | Smallest remaining gap and owner |
| --- | --- | --- |
| [#4698](https://github.com/decolua/9router/pull/4698), `f1285c118a01e2386064f9006457e02e5bacc19d` | **unresolved**. [Primary report, line 11](9router-freeze-pr-dispositions-0401-0425.md) and [earlier report, line 32](open-prs-nov25-06.md) retain the lineage/archive gap; current [Cursor executor, line 1186](../../../open-sse/executors/cursor.js) creates a random conversation ID for the run and [line 345](../../../open-sse/executors/cursor.js) encodes it, while [history test, line 25](../../../tests/unit/port9r-cursor-history-4867.test.js) asserts earlier user/assistant text order, not persisted lineage or blob archive recovery. | Retrieve the exact pinned source comparison, then map its persistence/recovery behavior to implementation and assertions. Active evidence owner: `9router-freeze-unresolved-evidence-27`; no active implementation claim for this exact pin was established from the inspected records, so none is assigned or duplicated. |
| [#4697](https://github.com/decolua/9router/pull/4697), `28778fb026e632aab5bcbd535a3ad714197bc684` | **unresolved**. [Primary report, line 12](9router-freeze-pr-dispositions-0401-0425.md) requires pinned comparison; the earlier [line 33](open-prs-nov25-06.md) absence claim does not prove current equivalence. Current [ModelSelectModal, line 82](../../../src/shared/components/ModelSelectModal.js) accepts `kindFilter` and [line 793](../../../src/shared/components/ModelSelectModal.js) calls `onSelect(model)`; [media picker test, line 40](../../../tests/unit/model-select-modal-media-kind.test.js) checks video/music visibility and exclusions, and [line 104](../../../tests/unit/model-select-modal-media-kind.test.js) checks fetched catalogs and paid-model exclusions, without exercising a selection callback. | Retrieve the pinned picker diff and compare its typed capabilities and selection semantics; current visibility assertions alone cannot close it. Active evidence owner: `9router-freeze-unresolved-evidence-27`; no active implementation claim for this exact pin was established. |
| [#4685](https://github.com/decolua/9router/pull/4685), `4a34fd9e6b1338c5429ab4a92a04162d6d26c2dd` | **unresolved**, with search fields already ported. [Primary report, line 16](9router-freeze-pr-dispositions-0401-0425.md) and [search port report, line 14](open-prs-nov25-06-port-2.md) explicitly leave the default shim, Cline, Qoder, database and dashboard unreviewed; current [callers, line 70](../../../open-sse/handlers/search/callers.js) reads provider-specific options, and [search test, line 17](../../../tests/unit/port9r-exa-tavily-search-fields-4685.test.js), [line 25](../../../tests/unit/port9r-exa-tavily-search-fields-4685.test.js) and [line 42](../../../tests/unit/port9r-exa-tavily-search-fields-4685.test.js) assert nested Exa contents and allow-listed Exa/Tavily forwarding with normalized fields. These assertions do not establish the unreviewed paths. | Retrieve the pinned comparison to enumerate the remaining default-routing and client/database/dashboard changes before assessing their coverage. Reuse the existing search-field port; active evidence owner: `9router-freeze-unresolved-evidence-27`; no active implementation claim for the residual exact-pin scope was established. |

## Source access and limits

The exact immutable API comparisons requested were `https://api.github.com/repos/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...<head>`, with each full head above substituted. All three returned HTTP 403, `rate limit exceeded`, in a private credential-stripped environment. Missing source therefore remains unresolved. No live PR metadata, moving upstream branch, postfreeze source, title, diff size or lane ownership was used to infer equivalence. A local object lookup for #4698 also failed with `upload-pack: not our ref f1285c118a01e2386064f9006457e02e5bacc19d`; it supplied no source evidence.

The primary disposition and search-field reports remain authoritative for their existing work. Owner lookup read existing local orchestration records without changing claims or creating units. This unit owns only this report; an unverified implementation owner is not evidence that implementation is unowned. No product or test changes, installations, providers, browser, e2e or unit suites were run.

## Validation

The contract's exact `timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- <payload>` invocation exited 0. Its payload was:

```sh
umask 077
p=$(mktemp -d /var/tmp/dd-stream-boundary.XXXXXXXX) || exit 1
trap 'rm -rf -- "$p"' EXIT
mkdir -p "$p/home" "$p/data" "$p/tmp" "$p/cache" || exit 1
env -i PATH="$PATH" HOME="$p/home" DATA_DIR="$p/data" TMPDIR="$p/tmp" XDG_CACHE_HOME="$p/cache" LANG=C.UTF-8 CI=true timeout 300 node scripts/check-docs.mjs
```

`git diff --check` exited 0. No failed validation command occurred. The source retrieval failures above are access limitations, not passing source verification. Only this report is committed.
