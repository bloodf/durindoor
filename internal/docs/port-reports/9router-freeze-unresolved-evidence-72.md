# Frozen unresolved evidence 72

Frozen upstream master: `5ae63d22847e07042e235b40e1d926b65e509013` at `2026-11-27T23:49:25.752045Z`. Local source checkout: `0c13a9e4c932fd0b3f4f29626cab285ddcdc1f8e`. This report covers only primary rows 894–896 in [the primary report, lines 29–31](9router-freeze-pr-dispositions-0876-0900.md). It does not qualify the product or declare parity complete.

## Pinned dispositions

| Pinned PR | Disposition and smallest remaining gap | Owner |
| --- | --- | --- |
| [#2960](https://github.com/decolua/9router/pull/2960), `d1e9d4d24a9710b4836b367e660e29a5adb1b6e8` | **Unresolved.** [Exact six-path comparison](https://github.com/decolua/9router/compare/6fcd27337a7893642c7fe630840d0a641743f28f...d1e9d4d24a9710b4836b367e660e29a5adb1b6e8) includes Japanese, Vietnamese and Chinese README hunks plus the shared runner and count-token assertions; [local assertions, lines 76–107](../../../tests/unit/count-tokens.test.js) match OPTIONS but change malformed-JSON shape and replace upstream POST-empty=0 with estimator-empty/null=1; smallest gap is offline route-level empty/null/non-array evidence and runner resolution, with all three translations separately retained as upstream branding/unverified savings content. | Existing implementation owners retain their claims; no PR-specific active owner could be verified in the supplied plan. Evidence owner: `9router-freeze-unresolved-evidence-72`; coordinator must resolve the owner mapping. |
| [#2959](https://github.com/decolua/9router/pull/2959), `0f58c94ca4d916085cb9f8f6aa2e65605a6ad636` | **Unresolved.** [Exact five-path comparison](https://github.com/decolua/9router/compare/6fcd27337a7893642c7fe630840d0a641743f28f...0f58c94ca4d916085cb9f8f6aa2e65605a6ad636) has the same Vietnamese/Chinese, runner and count-token hunks as #2960; upstream's “empty or null” assertion passes only `{}` through POST and expects zero, whereas [local lines 104–107](../../../tests/unit/count-tokens.test.js) call the estimator directly and expect one for both inputs; smallest gap is route-level edge execution and explicit acceptance of this contract difference, plus runner resolution; translation claims remain separately unaccepted for DurinDoor. | Existing implementation owners retain their claims; no PR-specific active owner could be verified in the supplied plan. Evidence owner: `9router-freeze-unresolved-evidence-72`; coordinator must resolve the owner mapping. |
| [#2957](https://github.com/decolua/9router/pull/2957), `44a9cabcee8753ae234e426e871a158eafd00f71` | **Unresolved.** [Exact three-path comparison](https://github.com/decolua/9router/compare/6fcd27337a7893642c7fe630840d0a641743f28f...44a9cabcee8753ae234e426e871a158eafd00f71) removes `NODE_PATH=/tmp/node_modules /tmp/node_modules/.bin/vitest` from test/watch scripts and rewrites tests setup documentation; [local scripts, lines 8–12](../../../tests/package.json) already use bare Vitest and an inventory runner, but source inspection is not clean-environment command-resolution proof; smallest gap is that deferred resolution check, with the bundled Vietnamese upstream marketing assessed separately below. | Existing implementation owners retain their claims; no PR-specific active owner could be verified in the supplied plan. Evidence owner: `9router-freeze-unresolved-evidence-72`; coordinator must resolve the owner mapping. |

## Source and local comparison

The connector returned the three immutable comparisons above with base and merge-base `6fcd27337a7893642c7fe630840d0a641743f28f` and complete patches for respectively six, five and three files. No current PR head, current upstream search or post-freeze source was used. The source file sets are:

- #2960: `i18n/README.ja-JP.md`, `i18n/README.vi.md`, `i18n/README.zh-CN.md`, `tests/README.md`, `tests/package.json`, `tests/unit/count-tokens.test.js`.
- #2959: the same set without Japanese.
- #2957: `i18n/README.vi.md`, `tests/README.md`, `tests/package.json`.

These are cumulative frozen-base comparisons, not title-based exclusions. The shared runner hunks are identical across all three comparisons. The count-token additions are identical in #2959 and #2960. The [historical rows, lines 22–24](open-prs-nov25-16.md) and [later rows, lines 62–64](9router-provider-dispositions-2500-2999-nov27.md) remain historical partial dispositions; no terminal implementation row was re-audited.

### Count-token assertions and actual request path

The [pinned #2959 test, lines 5–14 and 85–109](https://github.com/decolua/9router/blob/0f58c94ca4d916085cb9f8f6aa2e65605a6ad636/tests/unit/count-tokens.test.js) defines `countTokens(body)` by JSON-encoding a POST request, asserting HTTP 200, and returning its JSON. Its added preflight test asserts 200, wildcard origin and `POST, OPTIONS`. Its malformed-JSON test expects HTTP 400 and a string `data.error === "Invalid JSON body"`. Its last test calls only `countTokens({})` and expects `input_tokens === 0`. It adds neither a real null request nor a non-array payload assertion.

[Local tests, lines 76–102](../../../tests/unit/count-tokens.test.js) preserve the three OPTIONS assertions and HTTP 400, but expect an error object with message, type, code and correlated request ID. [Local lines 104–107](../../../tests/unit/count-tokens.test.js) assert `estimateTokens({}) === 1` and `estimateTokens(null) === 1`. The earlier plain-text, structured-block and system/tool tests also call the estimator directly rather than the upstream POST helper. This is narrower route coverage, even where estimator values agree.

The actual local path is [route, lines 6–22](../../../src/app/api/v1/messages/count_tokens/route.js), through [decoder, lines 52–54](../../../src/sse/utils/inboundGzip.js), into [handler, lines 19–42](../../../src/sse/handlers/countTokens.js). OPTIONS returns a default-200 response with [CORS headers, lines 4–9](../../../src/lib/http/cors.js). Plain POST bodies pass through the decoder; JSON parse failure returns the local error response. After settings/auth admission, the handler reads `body.model` before selecting the estimate path. A direct estimator null assertion therefore does not prove a JSON-null POST succeeds.

[Estimator, lines 106–143](../../../open-sse/handlers/countTokensCore.js) normalizes a non-record body to an empty record, uses an empty list for non-array `messages`, skips non-record message/block entries and floors the estimate at one. These guards support a static comparison, not execution proof for null, primitive or non-array fields through the authenticated HTTP path. [Native admission tests, lines 24–69](../../../tests/unit/review-w-count-tokens.test.js) use a valid model/messages request and a mocked estimator, so they do not close this edge gap.

Smallest deferred evidence is an owner-run offline focused check of OPTIONS, malformed JSON and POST bodies `{}`, `null` and non-array `messages`, documenting the intended response for each and the deliberate zero-to-one/error-envelope differences. This docs-only assignment neither runs nor adds those tests.

### Runner and test documentation

Upstream changes both package scripts to ordinary `vitest`, and replaces global/`/tmp` setup instructions with installation inside `tests/`, `npm test` and direct `npx vitest`. [Local package, lines 8–12 and 19](../../../tests/package.json) has the same bare test/watch commands, a local Vitest dependency, JSON reporting and a separate `test:ci` wrapper.

[Local tests README, line 3](../../../tests/README.md) delegates to [testing instructions, lines 6–28 and 41–66](../testing.mdx), which explain the separate tests package, frozen dependency installation and tests-directory config resolution. [CI runner, lines 14–15 and 170–196](../../../tests/__baseline__/run-ci.mjs) computes its directory from `import.meta.url`, resolves local `node_modules/vitest/vitest.mjs` and invokes it through `process.execPath` with `cwd: testsDir`. [Batch arguments, lines 25–29](../../../tests/__baseline__/full-batches.mjs) likewise use the tests-local Vitest path.

A bounded source search found no `/tmp/node_modules` or `NODE_PATH` in those six runner/documentation files. This establishes removal of that specific dependency, not repository-wide or Windows portability. The runner also contains [Unix process-group inspection, lines 74–85](../../../tests/__baseline__/run-ci.mjs); no broad cross-platform claim follows from bare scripts. Clean private-environment test-command resolution remains deferred under the source-only restriction. The inventory suite was not run.

### Translation scope and branding

All three pinned Vietnamese hunks remove a translation prompt artifact and repair text, but also add upstream 9Router/Token Saver positioning, 20–40% RTK savings, provider counts and free-provider/credit examples. #2959 and #2960 also change the Chinese diagram, correct `localhost:201281` to `localhost:20128/v1`, and add the RTK percentage and new provider examples. #2960 adds equivalent Japanese RTK/provider diagram changes.

There are no tracked local files at any of these three `i18n/README.*` paths. This is a destination fact, not a reason to discard their content. [DurinDoor README, lines 15–38](../../../README.md) presents a self-hosted gateway, publishes `durindoor`, and identifies the fork; [brand guidance, line 287](../brand-guide.mdx) specifies the DurinDoor name. Upstream badges, package commands, branding and asserted savings are not accepted as DurinDoor copy by this report. The Chinese URL typo repair and Vietnamese cleanup remain distinct editorial candidates if an existing owner maintains translations. No provider availability, credit amount or savings percentage was verified. No translation file or marketing claim was imported.

## Ownership and verification limits

The supplied orchestration plan lists general claims `1072` and `1073` and this report's single owned path, but provides no verified PR-specific active implementation-owner mapping for these three pins. This report preserves existing ownership and does not infer an owner from a lane, title or filename. The coordinator retains that mapping gap; no new issue, unit or implementation was created.

Only source reads and the docs check below were authorized. No installation, provider call, browser, e2e, unit execution or product/test change occurred. Borrowed dependencies were not modified. Essential shell children used the supplied credential-stripped private-`/var/tmp` environment with bounded commands.

### Retrieval failures

Before connector recovery, the isolated command `git -c remote.origin.promisor=false cat-file -t d1e9d4d24a9710b4836b367e660e29a5adb1b6e8` attempted lazy object retrieval and printed `fatal: remote error: upload-pack: not our ref d1e9d4d24a9710b4836b367e660e29a5adb1b6e8` twice. No source revision was substituted. Subsequent `GIT_NO_LAZY_FETCH=1 git cat-file -t <head>` reads for the exact #2959 and #2957 pins each printed `fatal: git cat-file: could not get object info`; the frozen comparison base was present.

An isolated Python `urllib.request.urlopen` GET to each exact GitHub API compare URL printed `HTTPError HTTP Error 403: rate limit exceeded`. The successful connector reads used those same immutable URLs and recovered all required patches. These failed retrievals are not missing-source evidence after recovery.

### Docs check

Command: `timeout --kill-after=5 295 python3 /home/cortexos/Developer/github.com/bloodf/durindoor-sync/.orq/orders/run-isolated-evidence.py -- 'timeout 300 node scripts/check-docs.mjs'`.

Exit 0. Exact output: `Documentation integrity checks passed.` This validates documentation integrity only; it supplies no runtime-test or script-portability result.
