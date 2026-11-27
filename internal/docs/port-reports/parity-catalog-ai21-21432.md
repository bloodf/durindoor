# AI21 catalog parity for OmniRoute #21432

The local two-row AI21 trial catalog now records zero token credits and the new-account gate. The two existing model IDs and shared `ai21` pool were already present. Both remain active one-time trial rows with zero recurring tokens and `tos: avoid`. The classifier includes active trial rows even when their token budget is zero; explicit paid pricing still overrides that classification. The gate is metadata, not a local hard stop.

## Evidence and scope

- OmniRoute head: `8f2d9f4c37b5f81ad82291dfffaf6e0882ee1946`.
- Implementation: `a521b745ebc1af667285ae66dbb96bc2729d3287`, verified as an ancestor of the head. The intake report's expanded implementation hash is incorrect; its prefix resolves to this commit.
- Source head blobs: catalog `2c919f562b9cf3ed9587e3992bbd15b9ec399945`, evidence `3a9f570f3f3fd2f54f52cfeb0025fb144a58f365`, AI21 registry `739f0d321426d10a6dfa02d9117e16a0d2e07104`, coverage test `2beb38fdd8cd476bbabc3cec07b0367f9d7114f8`.
- Source test commit: `a4ac86be7fda02cbb3e8d2e8b23f2b45e7f1cae5`. Its expectations list `jamba-large-1.7` and `jamba-mini-2`, zero credits and `new-accounts-only`.
- Local starting head: `d30f6a27efe69cbd8d321f9880b4efdae61f8be4`. Prior work and constraints: [provider delta scope](1072-1073-nov27-provider-delta-21435-scope.md) and [current provider quotas](parity-catalog-current-provider-quotas.md).

The source evidence cites AI21 pricing and model documentation, checked upstream on 2026-11-27, for a $10 trial lasting seven days. Dollar credit does not establish a token count. Both rows describe one shared pool; do not add their allowances together. No live provider was contacted.

The existing AI21 registry already lists both IDs. Its display notice says the trial lasts three months, unlike the source's seven days. Registry edits were outside this slice, so that notice remains a known mismatch. No registry, OpenRouter discovery, generated file, baseline, or unrelated catalog or history row was changed. Existing #21435 rows and LLM7 history are reused.

## Verification

The assigned test checks the literal model IDs, separate credit and recurring values, pool and gate metadata, active and discontinued classification, and representative prior provider and LLM7 history. Related catalog tests and scoped lint are run with private HOME, DATA_DIR and cache, no provider credentials, and a 300-second command ceiling. The six-file run passed 54 of 55 tests, including all three assigned tests. The protected OpenRouter fallback assertion at `tests/unit/openrouter-free-catalog.test.js:336` failed, matching the prior #21435 report: the static Google free model is present when discovery is unavailable. Scoped ESLint and `git diff --check` passed. Full CI was not run.
