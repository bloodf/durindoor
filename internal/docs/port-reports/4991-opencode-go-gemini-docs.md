# OpenCode Go Gemini docs note: evidence for #2034

Scope: documentation only. Records the F1 operator note and the focused runtime evidence the accepted review requested. Not an independent self-review approval.

## Heads

- Reviewed code head `6387a259fad1f1be2cf94ba2543f31b2a183e8a2`, compared by that
  review against local base `053bbc6d1aeb5daf9025c68816714ca240d78e10`; the
  review accepted the code with no code fix required.
- Docs note commit `1364d74e0308c9ed50f15633439e3f8f02f0b18d`
  (`docs(auth): add OpenCode Go Gemini passthrough release note`) adds only
  `docs/providers/opencode-go.md`, 25 lines. Focused runtime evidence was run on:
  `6d4609fc33990415074941d86b7f7a2f10f30b37`.

## Code and test blob equality against the reviewed head

Four blobs, `6387a259` against current evidence head `6d4609fc`, all IDENTICAL:

- `open-sse/config/providerModels.js` -> `cd6f92fc7e900e3575761399ac851e2149461652`
- `open-sse/executors/opencode-go.js` -> `5e04464d3bf9136ff6fe4c70da0dc2358fd6a794`
- `open-sse/providers/registry/opencode-go.js` -> `41437a4119784b648921800bf44a7887403e9550`
- `tests/unit/opencode-go-gemini-4991.test.js` -> `ed65c8bea9db344cfb0151214e07b98993c84ac3`

Two further related test blobs are identical too: `opencode-go-models.test.js` -> `93a8db271debfdd58e6fd4c6fd8c233fd9540d1d`
and `opencode-go-session.test.js` -> `6249fbbe7efd5902322767fad0c71488d58d4a1c`. `git diff 6387a259..6d4609fc` over
those six paths is empty, so there is no intervening difference.

## Evidence

Prior evidence and its limit: the retained diagnostic `/var/tmp/port4991-private/reports/scoped-final.log`
records 20 tests in the new fixture and 119 across 13 files, starting 14:29:46, before the `6387a259` commit at
14:30:18. It has no exact HEAD stamp and is not treated as exact-head proof. An earlier selection named two older
files (43 tests) and omitted the actual fixture `tests/unit/opencode-go-gemini-4991.test.js`.

Actual focused evidence on exact head `6d4609fc33990415074941d86b7f7a2f10f30b37`:
`cd tests && env -i HOME=/tmp/opencode-go-2034.zYuzjK/home DATA_DIR=/tmp/opencode-go-2034.zYuzjK/data TMPDIR=/tmp/opencode-go-2034.zYuzjK/tmp XDG_CACHE_HOME=/tmp/opencode-go-2034.zYuzjK/cache PATH=/home/stormtrooper/.local/bin:/usr/bin:/bin timeout 300 node node_modules/vitest/vitest.mjs run unit/opencode-go-gemini-4991.test.js --maxWorkers=2`.

- Actual fixture `unit/opencode-go-gemini-4991.test.js` -> 1 file, 20 tests passed.
- Prior diagnostic counts above are historical, not claimed for this head. Limits held: `maxWorkers=2`, 300 s ceiling,
  private HOME/DATA_DIR/TMPDIR/cache, `env -i`, frozen lockfiles only.
- Gate checks on the docs head: `node scripts/check-docs.mjs` passed;
  `node scripts/check-anti-slop.mjs` 0 diagnostics across 3760 files; `pnpm exec eslint src` passed.
- No full suite, browser, e2e, Docker, live account, upstream intake, push, merge
  or GitHub write was performed.

## Documentation outcome

`docs/providers/opencode-go.md` states that an unlisted `gemini-*` identifier on the OpenCode Go passthrough selects
the native Gemini (Google) wire, that recognition does not extend the catalog and admission stays fail-closed, and
that the existing three lanes and the `/inference/go` endpoints are unchanged. It claims no live availability,
whole-head parity or deployed release. Per the review scope no navigation or catalog file was edited, so
`docs/providers/meta.json` and `docs/providers/catalog.mdx` are untouched and the page is reachable by path only.
Source reference: `decolua/9router#4991`, frozen comparison
`87a74e1bda3677193c6f71a7e2100c90311f0689...cac6299406659572f65de1da6655874dfaae1aff`,
file `open-sse/executors/opencode-go.js`.

Refs #2034.
