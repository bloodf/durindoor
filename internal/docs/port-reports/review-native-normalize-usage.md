# Native usage fields at `normalizeUsage`

Disposition: **BOUNDED_NOT_APPLICABLE** for the current in-repository production
callers. `normalizeUsage` does not itself map native `input_tokens` and
`output_tokens`; the actual production caller, `extractUsage`, maps those
fields before calling it. Directly passing a native Responses object to the
exported helper retains `total_tokens` but drops the input and output counts.
No current production path in this checkout passes that shape directly.

## Revisions and prior evidence

- Base: `origin/main` at `29490b783e83176d4d6a4162f76ee3dc79db66ea`.
- Reviewed source head before this report: `d30f6a27efe69cbd8d321f9880b4efdae61f8be4`.
- The report is docs-only; its commit is reported by the review handoff.

Read first: [stream usage review](parity-stream-usage-review.md),
[provider alias extraction](parity-provider-usage-alias-extraction.md),
[Responses exclusive alias consistency](parity-responses-exclusive-alias-consistency.md),
[cache-write usage alias](1073-cache-write-usage-alias.md),
[Claude terminal cache-write usage](1073-claude-cache-write-terminal-usage.md),
and the existing Responses/cache usage reports. The prior review2 at
`daa5ac93c72a2c4de0c4ff1f7d56a7d01de0dc14` recorded storage validation,
canonical precedence and idempotence, and explicitly lacked proof of an
actual translation caller for its separate exclusive-alias concern. Review3
at `ead7e830744e949a619f85158e5e139ce291a270` covered abort/refresh behavior.
Those findings and the existing Responses mapping are prior evidence; this
report does not claim them as new discoveries or make a global parity claim.

## Call graph and source proof

CodeGraph located `normalizeUsage` at
[`usageTracking.js:181`](../../../open-sse/utils/usageTracking.js). Its only
production callsite file is the same module's `extractUsage` implementation
(lines 495–636); exact source search found six call expressions there and no
other production callsites under `open-sse/` or `src/`. The six branches are:

- Claude `message_start` and `message_delta` (lines 501–525): map native
  `input_tokens`/`output_tokens` to `prompt_tokens`/`completion_tokens`.
- Responses terminal or bare Responses-shaped usage (lines 528–553): map
  `input_tokens`/`output_tokens` to the canonical names before normalization.
- OpenAI-compatible usage (lines 556–613): select canonical
  `prompt_tokens`/`completion_tokens`; this branch requires one of the
  canonical OpenAI/Kiro usage fields.
- Gemini usage metadata (lines 590–613): map provider count names to the
  canonical names before normalization.
- Ollama final chunks (lines 615–632): map `prompt_eval_count`/`eval_count`
  to the canonical names before normalization.

The other production consumer of `extractUsage` is
[`stream.js`](../../../open-sse/utils/stream.js), which passes parsed provider
chunks at lines 606, 1180, 1603, 1892 and 2049. Thus native Responses usage
reaches the Responses mapping branch; it does not reach `normalizeUsage`
unadapted. Direct `normalizeUsage` calls found elsewhere are tests. The
separate `extractUsage` in `translator/response/ollama-to-openai.js` is a
different function and does not call this normalizer.

## Literal reproduction and reachable behavior

Fixture: `{ "input_tokens": 100, "output_tokens": 5, "total_tokens": 105 }`.

The exact local probe produced:

```json
{
  "directNormalize": { "total_tokens": 105 },
  "directCanonicalize": {
    "prompt_tokens": 100,
    "completion_tokens": 5,
    "total_tokens": 105,
    "cached_tokens": 0,
    "cache_creation_input_tokens": 0
  },
  "terminalExtract": {
    "prompt_tokens": 100,
    "completion_tokens": 5,
    "total_tokens": 105
  },
  "terminalCanonical": {
    "prompt_tokens": 100,
    "completion_tokens": 5,
    "total_tokens": 105,
    "cached_tokens": 0,
    "cache_creation_input_tokens": 0
  },
  "bareExtract": {
    "prompt_tokens": 100,
    "completion_tokens": 5,
    "total_tokens": 105
  },
  "bareCanonical": {
    "prompt_tokens": 100,
    "completion_tokens": 5,
    "total_tokens": 105,
    "cached_tokens": 0,
    "cache_creation_input_tokens": 0
  }
}
```

`canonicalizeUsage` accepts the native fixture directly, but its documented
input is a `normalizeUsage`-shaped object. That direct helper comparison does
not establish a production contract violation. The existing
[`provider-usage-alias-extraction.test.js`](../../../tests/unit/provider-usage-alias-extraction.test.js)
already exercises bare Responses usage and `response.completed`,
`response.done` and `response.incomplete` through `extractUsage` and asserts
canonical token counts. No product or test change is warranted by this
follow-up.

If a future production path is shown to call `normalizeUsage` directly with
native Responses objects, the minimal correction belongs at that proven
boundary: map `input_tokens`/`output_tokens` to canonical field names before
normalization. Its regression should drive the actual stream or handler path
with a literal native fixture and assert delivered and canonicalized
100/5/105 counts. Do not infer that future contract from this direct helper
probe.

## Commands and observed output

CodeGraph was initialized for this worktree because its first query reported
that no index existed. Initialization printed `Failed: database is locked`;
status then reported an initialized v1.6.2 index with 6,872 files, 77,830
nodes and indexing state. The subsequent query and explore succeeded. Graph
output identified `normalizeUsage` at `open-sse/utils/usageTracking.js:181`
and showed `extractUsage` as the production calling function. Exact `rg`
searches were used to verify all source call expressions and consumer lines.

Dependency setup, from the repository root, used the requested command with
private HOME, DATA_DIR, XDG cache and temporary paths:

```sh
pnpm install --frozen-lockfile --prefer-offline
pnpm -C cli install --frozen-lockfile --prefer-offline
pnpm -C tests install --frozen-lockfile --prefer-offline
```

All three exited 0; root reused 813 packages, CLI reused 42, and tests reused
74 from the pnpm store. No lockfile changed.

Literal helper probe (root, with `env -i`, private HOME/DATA_DIR/cache/TMPDIR):

```sh
node --input-type=module -e 'import { normalizeUsage, canonicalizeUsage, extractUsage } from "./open-sse/utils/usageTracking.js"; const usage = { input_tokens: 100, output_tokens: 5, total_tokens: 105 }; const extracted = extractUsage({ type: "response.completed", response: { usage } }); const bare = extractUsage({ usage }); console.log(JSON.stringify({ fixture: usage, directNormalize: normalizeUsage(usage), directCanonicalize: canonicalizeUsage(usage), terminalExtract: extracted, terminalCanonical: canonicalizeUsage(extracted), bareExtract: bare, bareCanonical: canonicalizeUsage(bare) }, null, 2));'
```

It exited 0 and printed the literal results above. Node emitted only its
`MODULE_TYPELESS_PACKAGE_JSON` warning for the repository's `.js` module.

Focused caller evidence, from `tests/` under `env -i` with private
HOME/DATA_DIR/cache/TMPDIR and a 300-second timeout:

```sh
timeout 300 node node_modules/vitest/vitest.mjs run unit/usage-cost-total.test.js unit/provider-usage-alias-extraction.test.js --maxWorkers=2
```

Exit 0: 2 files passed, 172 tests passed (21 and 151). The provider alias
suite contains the literal native Responses counts and checks the bare and
three terminal event forms.

`git diff --check` is run after writing this report; its result is recorded
in the handoff. No live provider, credential, service, host-setting,
GitHub-write, generated-file or baseline operation was used.
