# 9router #474 selected default dispatch verification

Status: **candidate**, limited to the pinned source's selected-default substitution. The actual exported chat and embeddings callers, with their real cores, do not dispatch the selected default in these offline fixtures. This is a reproduced difference from the recorded source expectation, not a decision to port it or a new security/policy bug. Requested-model controls are **present** within the mocked boundaries below. Enforcement on a substituted effective default remains **unverified**, because substitution never occurred. No global parity claim follows.

## Revision and ownership

Continuation target is `bfe6f6eb8535855978614f6ffa2f7a6e7fe3f985`, the clean checkout archived for these probes. It differs from attempt 1's `a943ffb8d6dee535a8a4a1bb25f53bbbc45fed95`; results are not retroactive. Attempt 1 commit `09b67f19a6aba7afe255000e205967b52cb0e7f4` is preserved without amendment and its report is reproduced unchanged below. That commit is not an ancestor of this continuation branch. Its unverified limits remain truthful for that attempt.

Frozen source is [decolua/9router #474](https://github.com/decolua/9router/pull/474), head [`2de02805c233fe2c67cd1809e8bba6407d2d29a9`](https://github.com/decolua/9router/commit/2de02805c233fe2c67cd1809e8bba6407d2d29a9), base `bfb7d421642921a8ff562a1b86c93027081b0d23`. Reused evidence is section 4.2 of [the corrected census report](9router-provider-dispositions-1-1999-nov27.md) at `d6fd4eb45d88450fa606c1476f43a525d2c2f196`: the exact upstream base-to-head comparison adds top-level selected credentials `defaultModel` and substitutes it after selection when the original request model has no slash. No fresh upstream fetch, census, later source adoption or upstream execution was performed. The invalid historical source SHA remains invalid.

Read the [initial #1072 deferral](1072-nov22-verify-9a03.md), [later superseded disposition](1072-nov22-deferred-40.md) and [scoped closure](1072-close-a-port-2.md). This result does not reopen intentional non-ports or establish that local admission policy should be replaced. The root 9router lane owns this source row; auth #2034 and review #2633 claims and train boundaries remain unchanged. No issue, PR, product change or merge is included.

## Resolver-supported inputs and fixture boundaries

The actual [core parser](../../../open-sse/services/model.js) treats slashless input as a model alias, then resolves stored model aliases or infers a provider from a model ID. The actual [local resolver](../../../src/sse/services/model.js) additionally resolves a unique custom model row through its `providerAlias`. It has no bare-provider or bare-node shorthand that selects a connection default. This was checked by calling exported `handleChat` and `handleEmbeddings`, without replacing `getModelInfo` or copying resolver statements.

For a supported bare node-associated input, the mocked DB returns node `{id:"openai-compatible-474", prefix:"fixture-node", type:"openai-compatible", apiType:"chat", baseUrl:"https://node.invalid/v1"}` and one custom model row `{id:"fixture-node", providerAlias:"fixture-node", kind:"llm"}` for chat, or `kind:"embedding"` for embeddings. There is no stored concrete model alias. Actual `getModelInfo("fixture-node", {rejectUnknownBare:true})` returns `{provider:"openai-compatible-474",model:"fixture-node"}`. This is a declared custom model whose ID equals the node prefix, not evidence that any arbitrary bare node name is a default selector. Explicit `fixture-node/<model>` is also supported. Independently, bare `gpt-4o` and `text-embedding-3-small` exercise inferred provider/model routing and the upstream no-slash condition.

Mocks supply admission, DB model/node metadata, policy decision sentinels, quota/credential selection and refresh. Selected credentials carry `connectionId:"selected-474"`, `apiKey:"fixture-only-key"`, node-owned `providerSpecificData.baseUrl`, and `_connection:{id:"selected-474",provider:"openai-compatible-474",defaultModel:<case>}`. This represents a stored connection fixture; persistence and actual credential projection are historical evidence only. Policy and quota internals are not executed. Actual resolver, chat stages, endpoint kind checks, custom capability resolution, translators, chat core and embeddings core run. Chat mocks only `getExecutor(...).execute` at the dispatch boundary. Embeddings has no equivalent primary executor dispatch: its actual adapter calls mocked `proxyAwareFetch`, whose URL, headers and parsed JSON body are captured. Global `fetch` throws on an unexpected call. Responses contain synthetic chat content or numeric embedding vectors, never provider data.

## Literal dispatch results

All successful rows below returned fixture HTTP 200. The expected column applies the recorded #474 substitution, not an adopted local policy. Expected defaults were absent at the final dispatch boundary.

| Route and original model | Selected default | Source-expected dispatched model | Actual dispatched model |
| --- | --- | --- | --- |
| Chat `gpt-4o` | `gpt-4.1` | `gpt-4.1` | executor `model` and `body.model`: `gpt-4o` |
| Embeddings `text-embedding-3-small` | `text-embedding-3-large` | `text-embedding-3-large` | transport JSON `model`: `text-embedding-3-small` |
| Chat custom bare `fixture-node` | `gpt-4.1` | `gpt-4.1` | executor `model` and `body.model`: `fixture-node` |
| Embeddings custom bare `fixture-node` | `text-embedding-3-small` | `text-embedding-3-small` | transport JSON `model`: `fixture-node` |

Two literal expected-value assertions were run separately and failed with exit 1: chat `Expected: "gpt-4.1" / Received: "fixture-node"`; embeddings `Expected: "text-embedding-3-small" / Received: "fixture-node"`. Both actual exported handlers and cores reached their mocked dispatch boundaries. No missing export, dependency or runtime exception blocked these paths. This proves dispatch divergence within this fixture, rather than relying on `_connection.defaultModel` presence.

With no custom row or stored alias, chat inputs `openai`, `fixture-node` and `openai-compatible-474` each return HTTP 404 and `Model '<input>' could not be resolved to a known provider.`, without selecting credentials or dispatching. Embeddings input `openai` resolves to `openai/openai` and sends JSON `model:"openai"` through the mocked OpenAI adapter. Bare node prefix/ID resolve as unknown OpenAI model names, and the deliberately provider-fenced selector returns no credentials, producing HTTP 400 `No credentials for provider: openai`. These are exact resolution observations, not proof that the node is unreachable via its supported explicit syntax.

## Protected controls and limits

- Explicit `openai/gpt-4o` and `openai/text-embedding-3-small` retain their requested wire model despite a different selected default. Explicit node `fixture-node/gpt-4o` and `fixture-node/text-embedding-3-small` also retain their models even with selected default `claude-sonnet-4-5`. Chat executor credentials retain ID `selected-474`, key `fixture-only-key` and origin `https://node.invalid/v1`; embeddings sends `Bearer fixture-only-key` only to the mocked `https://node.invalid/v1/embeddings`. Node selection calls retain provider `openai-compatible-474`. No Anthropic selection or credential reinterpretation occurs. Selector fencing is a fixture condition, not a new proof of auth internals.
- Selected defaults `""`, `missing-474-model`, `claude-sonnet-4-5`, `dall-e-3` and `text-embedding-3-small` on the supported custom bare node input leave both wire models at `fixture-node`, with HTTP 200. No local invalid-default error appears. Because the default is unused, this is not evidence that an invalid or wrong-kind default was accepted as the effective model, nor that any unknown compatible-node model ID should be rejected. The pinned source comparison establishes substitution, not a universal invalid-ID validation rule.
- A policy sentinel rejecting the requested resolved model returns HTTP 403 before selection and dispatch on each endpoint. A sentinel rejecting only the selected default does not fire; bare `gpt-4o` and `text-embedding-3-small` remain the policy subjects. A requested-model quota sentinel returns HTTP 429 `fixture quota denied` without dispatch; a sentinel for only the selected default does not fire. The selector receives `openai/gpt-4o` or `openai/text-embedding-3-small` as separate provider/model arguments. This establishes caller ordering and arguments, not correctness of real ACL, quota reservations or billing.
- Actual wrong-kind checks return HTTP 400 before credential selection: chat `openai/text-embedding-3-small`, embeddings `openai/gpt-4o`. On chat, custom capability `vision:false` for requested `gpt-4o` strips the data-image block and executor content becomes `hello\n[image omitted: model has no vision support]`; `vision:true` preserves the literal `image_url` block. The selected `gpt-4.1` row has the opposite capability in each case and does not determine the result. This proves requested-model capability handling in the real core, not effective-default handling. Embeddings' endpoint kind check runs; no chat-style vision claim is made for embeddings.

Effective-default policy, capability, kind, quota and accounting remain **unverified**, with an exact limiting condition: no tested caller substitutes `_connection.defaultModel`, so there is no effective-default dispatch on which to observe those checks. Forcing it by mocking the resolver or changing production would answer a different question. No independent bypass bug is inferred. The protected identity/envelope test was read, not rerun as a dispatch proxy; attempt 1's historical 16 passing controls remain historical.

## Private commands and receipts

The private archive came from `git archive HEAD` at the target above, without altering this checkout or any frozen head. Root and tests dependency links were newly created inside that private copy and point read-only for this work to `/home/cortexos/Developer/github.com/bloodf/durindoor-sync/{node_modules,tests/node_modules}`. No install, delete, relink or repair of those shared trees was performed. The final private config imports the repository Vitest config and overrides `cacheDir` to the private cache and test cache to false. An initial core-boundary observation run used the standard config; subsequent real-core runs used the private config. All probe invocations used the credential-stripped environment and the ceiling below. No production state or live provider was used.

Retained private fixture: `/var/tmp/dd474-cont-bmw097oi/repo/tests/unit/private-474-probe.test.js`, SHA256 `dfe13ac5757477d357bd5718f4711c8c17f07cc831e3254c41eea1b14b7fb370`. Private config: `/var/tmp/dd474-cont-bmw097oi/repo/tests/private-474.config.js`. These files and receipt logs are untracked private artifacts, not committed tests; reproduction depends on retaining this private directory and borrowed dependency availability. The fixture includes the literal assertions and all stubs described above. It is not an installed or permanent regression suite.

Exact working directory for both commands: `/var/tmp/dd474-cont-bmw097oi/repo`.

```sh
env -i PATH=/usr/bin:/bin HOME=/var/tmp/dd474-cont-bmw097oi/home DATA_DIR=/var/tmp/dd474-cont-bmw097oi/data TMPDIR=/var/tmp/dd474-cont-bmw097oi/tmp XDG_CACHE_HOME=/var/tmp/dd474-cont-bmw097oi/cache npm_config_cache=/var/tmp/dd474-cont-bmw097oi/cache timeout --kill-after=5 295 node tests/node_modules/vitest/vitest.mjs run --config tests/private-474.config.js tests/unit/private-474-probe.test.js --maxWorkers=2 -t 'actual exported caller observations'
env -i PATH=/usr/bin:/bin HOME=/var/tmp/dd474-cont-bmw097oi/home DATA_DIR=/var/tmp/dd474-cont-bmw097oi/data TMPDIR=/var/tmp/dd474-cont-bmw097oi/tmp XDG_CACHE_HOME=/var/tmp/dd474-cont-bmw097oi/cache npm_config_cache=/var/tmp/dd474-cont-bmw097oi/cache timeout --kill-after=5 295 node tests/node_modules/vitest/vitest.mjs run --config tests/private-474.config.js tests/unit/private-474-probe.test.js --maxWorkers=2 -t 'source expectation at dispatched body'
```

First command: exit 0, 36 observation cases passed and two source-expectation cases skipped. Output retained in `/var/tmp/dd474-cont-bmw097oi/controls.log`. Second command: exit 1, two literal source expectations failed, 36 observation cases skipped; output retained in `/var/tmp/dd474-cont-bmw097oi/source-expectations.log`. These failures are private source-comparison assertions, not changes to protected tests or a failure baseline. Earlier private observations collected 32 core-boundary cases, then 32 real-core cases and 36 real-core cases; they are superseded by the explicit commands above, not added together as independent coverage. No new collection/dependency failure occurred in this continuation.

Report-only validation exited 0 with no output using the generated unit contract command below. No full inventory, browser or e2e gate is claimed.

```sh
timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'test -s internal/docs/port-reports/verify-9r-474-selected-default-dispatch.md && git diff --check'
```

## Attempt 1 report, preserved verbatim from 09b67f19a6

# 9router #474 selected default dispatch verification

Status: **unverified**. This is a bounded read-only assessment, not a port or a finding that selected-default dispatch is broken. Local target HEAD is `a943ffb8d6dee535a8a4a1bb25f53bbbc45fed95`. The frozen source is [decolua/9router #474](https://github.com/decolua/9router/pull/474), head [`2de02805c233fe2c67cd1809e8bba6407d2d29a9`](https://github.com/decolua/9router/commit/2de02805c233fe2c67cd1809e8bba6407d2d29a9), base `bfb7d421642921a8ff562a1b86c93027081b0d23`. The [corrected report at d6fd4eb45d8](9router-provider-dispositions-1-1999-nov27.md), section 4.2, records the exact base-to-head diff: upstream exports the selected connection's `defaultModel` and substitutes it in chat and embeddings only for an original model without a slash, after credential selection. That recorded comparison is reused; no new source census was made.

The [earlier #1072 verification](1072-nov22-verify-9a03.md) deferred this behavior because local policy and capability decisions precede selection. The [subsequent disposition](1072-nov22-deferred-40.md) described the upstream change as superseded by later upstream behavior. The [later closure report](1072-close-a-port-2.md) left the selected-default behavior open as a scoped candidate. These records describe different comparisons; none establishes a runtime defect at this target head. The corrected report's SQLite/API fixture established storage and `_connection.defaultModel` projection, not dispatch. It recorded 16 passing assertions in [provider-node-identity-15987.test.js](../../../tests/unit/provider-node-identity-15987.test.js); that historical result protects node identity conflicts and encrypted credential envelopes, not default-model dispatch.

## Local inspection and limits

[Chat model resolution](../../../src/sse/handlers/chat/singleModel/resolveModel.js) resolves and checks the requested model before account selection. [The embeddings caller](../../../src/sse/handlers/embeddings.js) passes its resolved `provider` and `model` to account selection and to the core; the inspected call constructs the core body with that pair. These observations do not replace a caller probe and do not establish that a supported bare provider or node alias reaches either dispatch path with a selected default.

A partial actual chat caller probe ran as described below. The embeddings caller probe was **not run**. The requested explicit-model controls, invalid-default error, effective-model access/capability/kind/quota checks, connection ID, node origin and credential fencing are therefore **unverified**. In particular, no result here authorizes treating an Anthropic-looking model on an OpenAI-compatible node as a request to use Anthropic credentials. No confirmed runtime gap or reproducible expected/actual dispatch mismatch is claimed.

The checkout has neither root nor test `node_modules`. An initial read-only attempt to use the existing shared Vitest installation for the protected identity test failed during config loading, before collection. No dependencies were installed or shared trees modified. A subsequent private checkout copy borrowed the dependency trees through links created inside that copy. Command, with `$run_root` denoting a fresh private directory under `/var/tmp`:

```sh
run_root=$(mktemp -d /var/tmp/dd474.XXXXXX)
mkdir -p "$run_root/home" "$run_root/data" "$run_root/tmp" "$run_root/cache"
env -i PATH=/usr/bin:/bin HOME="$run_root/home" DATA_DIR="$run_root/data" TMPDIR="$run_root/tmp" XDG_CACHE_HOME="$run_root/cache" npm_config_cache="$run_root/cache" timeout --kill-after=5 295 node /home/cortexos/Developer/github.com/bloodf/durindoor-sync/tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js tests/unit/provider-node-identity-15987.test.js --maxWorkers=2
```

Exit 1. The relevant output was `Could not resolve 'vitest/config' in tests/vitest.config.js` and `Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'vitest' imported from .../vitest.config.js.timestamp-...mjs`. This is a runner resolution failure, not a failed protected assertion or a gateway behavior result.

## Private offline probes

With an isolated copy of this exact target tree under `$run_root/repo`, `node_modules` and `tests/node_modules` were linked to the existing shared trees. The protected test then ran with the following command, using private home, data, temporary and cache directories and no inherited credentials:

```sh
cd "$run_root/repo"
env -i PATH=/usr/bin:/bin HOME="$run_root/home" DATA_DIR="$run_root/data" TMPDIR="$run_root/tmp" XDG_CACHE_HOME="$run_root/cache" npm_config_cache="$run_root/cache" timeout --kill-after=5 295 node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js tests/unit/provider-node-identity-15987.test.js --maxWorkers=2
```

Exit 0: 16 tests passed. This confirms the protected test on the target copy; it does not establish default dispatch.

A private temporary Vitest fixture invoked exported `handleChat` with the actual model resolver and a disposable SQLite alias `fixture-chat` mapped to `openai/gpt-4o`. It mocked admission, selected credentials, quota selection, policy and the provider core. The selected fixture carried connection ID `fixture-id` and `_connection.defaultModel` `gpt-4.1`. Its observed core arguments were `modelInfo: {"provider":"openai","model":"gpt-4o"}`, `connectionId: "fixture-id"`, and `defaultModel: "gpt-4.1"`; the mocked quota selector received `openai` and `gpt-4o`, and the mocked policy received `openai/gpt-4o`. HTTP status was 200. This was a stored model alias to a concrete provider/model, not proof of a bare provider/node alias requesting its selected default. The mocked policy and quota components do not prove effective-model enforcement. The temporary fixture remains private and is not a committed reproducible gap test. Its first attempt failed before collection due to a wrong fixture import path; correcting the private fixture allowed the observation above. The private probe is not treated as proof that the source behavior is required or that local behavior is defective.

## Ownership and next evidence

The root 9router lane owns this pre-freeze source row. Preserve the auth #2034 and review #2633 claims and existing train boundaries; this report assigns neither to a new owner. The remaining work is an isolated actual-caller fixture with a usable read-only dependency arrangement, selected connection credentials and stored defaults. It must exercise both routes, explicit model controls and invalid or denied effective defaults, with quota and endpoint-kind checks and protected node-origin/credential controls. A runtime candidate requires a literal expected/actual reproduction before implementation is considered. The existing intentional non-ports and unrelated dispositions are unchanged; no global parity conclusion follows.
