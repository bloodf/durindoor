# AI21 catalog parity for OmniRoute #21432

The local two-row AI21 trial catalog now records zero token credits and the new-account gate. The two existing model IDs and shared `ai21` pool were already present. Both remain active one-time trial rows with zero recurring tokens and `tos: avoid`. The classifier includes active trial rows even when their token budget is zero; explicit paid pricing still overrides that classification. The gate is metadata, not a local hard stop.

## Evidence and scope

- OmniRoute head: `8f2d9f4c37b5f81ad82291dfffaf6e0882ee1946`.
- Implementation: `a521b745ebc1af667285ae66dbb96bc2729d3287`, verified as an ancestor of the head. The intake report's expanded implementation hash is incorrect; its prefix resolves to this commit.
- Source head blobs: catalog `2c919f562b9cf3ed9587e3992bbd15b9ec399945`, evidence `3a9f570f3f3fd2f54f52cfeb0025fb144a58f365`, AI21 registry `739f0d321426d10a6dfa02d9117e16a0d2e07104`, coverage test `2beb38fdd8cd476bbabc3cec07b0367f9d7114f8`.
- Source test commit: `a4ac86be7fda02cbb3e8d2e8b23f2b45e7f1cae5`. Its expectations list `jamba-large-1.7` and `jamba-mini-2`, zero credits and `new-accounts-only`.
- Local starting head: `d30f6a27efe69cbd8d321f9880b4efdae61f8be4`. Prior work and constraints: [provider delta scope](1072-1073-nov27-provider-delta-21435-scope.md) and [current provider quotas](parity-catalog-current-provider-quotas.md).

The source evidence cites AI21 pricing and model documentation, checked upstream on 2026-11-27, for a $10 trial lasting seven days without a credit card. The pinned OmniRoute evidence blob (`3a9f570f3f3fd2f54f52cfeb0025fb144a58f365`) states this for both model IDs; the pinned AI21 registry blob (`739f0d321426d10a6dfa02d9117e16a0d2e07104`) independently verifies the provider and model routing. Dollar credit does not establish a token count. Both rows describe one shared pool; do not add their allowances together. No live provider was contacted.

The existing AI21 registry already lists both IDs. Its display notice now says the trial lasts seven days, matching the pinned source evidence. The amount, signup wording, and no-credit-card statement are retained. No model IDs, endpoints, token credits, generated files, baseline, or unrelated catalog or history rows changed. Existing #21435 rows and LLM7 history are reused.

## Verification

The prior catalog change's six-file run passed 54 of 55 tests, including all three assigned tests. The protected OpenRouter fallback assertion at `tests/unit/openrouter-free-catalog.test.js:336` failed, matching the prior #21435 report: the static Google free model is present when discovery is unavailable.

For this notice follow-up, `tests/unit/parity-catalog-ai21-21432.test.js` passed as an unrelated-behavior guard. Scoped ESLint exited successfully with one existing `import/no-anonymous-default-export` warning in `open-sse/providers/registry/ai21.js`; `git diff --check` passed. Checks ran with private HOME, DATA_DIR and cache, no provider credentials, and a 300-second command ceiling. Full CI was not run.
