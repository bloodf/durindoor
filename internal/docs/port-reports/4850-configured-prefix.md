# Configured public prefix for #4850

Closes the compatible-node residual recorded in
[4850-production-wiring.md](./4850-production-wiring.md). No live provider and
no whole-release claim. This write does not approve itself. Prior d099 review
does not cover this delta.

Immutable head before the edit:
`29b95fb182e99fbae1c53671406896ebaee0c142` on
`orq/tpa3rp/finish-configured-prefix-4850-a1`.

## Behavior

`getModelInfo` adds `publicProvider` only when the request matched
`node.prefix` and that prefix is not the node id, not a custom provider id,
and not a pin. Raw node-id addressing returns `{ provider: node.id, model }`
with no `publicProvider`. Registry resolution is unchanged. A bare custom row
keeps the prefix only when the recursive `getModelInfo(prefix/id)` result
already proved it. A row addressed by the node id does not.

`resolveModel.js` and `context.js` are not edited. `ctx.modelInfo` is already
the full result. `handleSingleModelChat` passes `publicProvider` only when
`ctx.modelInfo.provider === ctx.provider`. The combo adapter uses it only when
the execution provider is that private node. A prior direct leaf is not
recomputed, so a vision reroute cannot publish the outer prefix as the served
model. A request proved by the field remains when the served leaf is
`unknown`. A request string with no proved field stays `unknown`.

Execution still sends `node.id` and the stripped model. `chatCore` still
receives `{ provider, model }`. Success headers use `prefix/model`. The
existing scrub replaces a leaking node-id `x-durindoor-provider` with that
prefix. Operator-off adds no route fields and does not leave the node id.
Pins stay `unknown`. Unconfigured names stay `unknown`. Combo fallback count
is still the unique attempt list length minus one. Exhausted selection stays
`failed`. Raw ids stay `unknown-N`.

## Changed paths

- `src/sse/services/model.js`
- `src/sse/handlers/chat/singleModel.js`
- `open-sse/services/combo.js`
- `tests/unit/route-attribution-public-models-4850.test.js`
- `tests/unit/model-connid-prefix-normalization.test.js`
- `tests/unit/port9r-custom-provider-prefix-5786.test.js`
- `internal/docs/port-reports/4850-production-wiring.md`
- `internal/docs/port-reports/4850-configured-prefix.md`

The two resolution tests change only the prefix-form object. Provider, model,
and raw node-id results stay the same. `resolveModel.js`, `context.js`,
`open-sse/services/routeAttribution.js`, `open-sse/config/routeAttribution.js`,
`open-sse/utils/routeResponseHeaders.js`, and the production and contract
tests are not edited.

## Evidence

`timeout 295`, `env -i`, private `HOME` / `DATA_DIR` / `TMPDIR` /
`XDG_CACHE_HOME` under `/var/tmp/dd-orq.prefix4850`. Root
`pnpm install --frozen-lockfile --offline --ignore-scripts` exited 0 and did
not change a lockfile. `tests/node_modules` is a symlink to the sibling whose
`tests/pnpm-lock.yaml` matches. No full suite, build, service, or provider
traffic.

- Three-file Vitest, 3 files / 54 tests, exit 0:
  public models 15, production 26, contract 13.
  `/var/tmp/dd-orq.prefix4850/tmp/vitest-4850.log`.
- Resolution exact-object Vitest, 2 files / 37 tests, exit 0.
  `/var/tmp/dd-orq.prefix4850/tmp/resolver-exact2.log`.
- Oxlint `.oxlintrc.json` on the three production files: exit 0, 0 warnings
  and 0 errors. `/var/tmp/dd-orq.prefix4850/tmp/oxlint.log`.
- `pnpm exec eslint` on those three files and the public-models test: exit 0.
  `/var/tmp/dd-orq.prefix4850/tmp/eslint-pnpm.log`. A direct
  `node node_modules/eslint/bin/eslint.js` run failed to resolve
  `next/dist/compiled/babel/eslint-parser` from the store link. That is the
  `--ignore-scripts` layout, not a source diagnostic.
  `/var/tmp/dd-orq.prefix4850/tmp/eslint.log`.

## Residuals

No separate delta review has accepted this write. `postProcess.js` and both
route-attribution modules stay unchanged. An unresolved bare name still 404s
with that name in the body and is not annotated. This proof does not run the
full suite. No account, network, or live provider call was made.
