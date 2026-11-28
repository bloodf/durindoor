# Frozen Argon contract port (#2034)

Source: packet C, `internal/docs/port-reports/2026-11-28-frozen-auth-packet-c.md`, sections 2–3.
Only the two cached diffs identified by the frozen packet were inspected; no new upstream intake.

- decolua/9router#4934: `f39d8f07481ae8518e93175f0ecaaafa61573c6c` → `64492c7e21eff6a4130a30c46cfde0daf243bb20`.
  SHA256 `3fd943a6ba6f7ce6949d435455ed9c4174a68aee225ff306a6b22506b396dd2d`, 19661 bytes, verified.
- decolua/9router#4887: `87a74e1bda3677193c6f71a7e2100c90311f0689` → `4aadeea762bb709da35e605e372648f77297a89f`.
  SHA256 `cfb13a566ebfe671ca531e35f99fed7f10b17b804083cd2fce2b164dcbf91ae5`, 10473 bytes, verified.

The four launch files exactly matched the handoff blobs (no intervening hunk):
`capabilities.js` 2354bcaa805946192380462a72e6c8a04120bfa9;
`pricing.js` e30167bb0216e38324d5ae62edeee8a6ce0a3161;
`registry/antigravity.js` 158da25f52df71a3350e0b962545479a852c1bf7;
`registry/gemini-cli.js` d1477198beae12f0c946deb447ffd2407c7fd366.
All paths above are under `open-sse/providers/`.

## Behavior and witnesses

`tests/unit/argon-frozen-contract-2034.test.js` imports `registerAll.js` and uses the actual
capability resolver → `stripUnsupportedModalities` → `translateRequest` → Antigravity executor.
Before repair, an OpenAI file containing `data:application/pdf;base64,JVBERi0xLjQK` became
`[file omitted: model has no document support]`. After repair, the mocked transport receives
`inlineData: { mimeType: "application/pdf", data: "JVBERi0xLjQK" }` in the serialized request.
A forced `pdf:false` control still loses those bytes. The final fixture mocks `proxyAwareFetch`
and refuses socket connections. PDF support uses four exact IDs (bare/low/medium/high), leaving
Carbon, Neon, unknown Gemini 4 and Gemini 3.8 conservative. Existing limits/efforts are retained.

The real `getDispatchUpstreamModelId` caller resolves the bare ID to the fork's clean `-high`
wire ID, and `getModelUpstreamThinkingIntent` carries high separately. Both frozen diffs default
to medium, but existing `antigravity-tool-thinking-bridge-port.test.js` and
`antigravity-current-source-parity.test.js` explicitly pin the newer fork high default.
The initial port changed that default and relocated the latter assertion; gate review rejected
that regression. The correction restores both original files/expectations and retains high.
Explicit low/medium/high efforts, output_config efforts and token budgets retain their tiers;
requesting medium still dispatches `gemini-4-argon-medium`. Frozen #4887's older unsuffixed
wire IDs are not copied over the fork's tier identities. Gemini CLI gains just the bare discovery
row, verified through `getProviderModels`, preserving the `gc` wire identity.
Quota splitting, admission rules, transport, proxy, formats and Vertex location remain untouched.

## Pricing: UNRESOLVED

`pricing.js:271` records Google paid Standard pricing in USD per million tokens, with primary
URL `https://ai.google.dev/gemini-api/docs/pricing` and cache-write = input semantics for curated
rows. It supplies no exact Argon primary-price record. The generic `gemini-4-*` fallback remains
2 input / 10 output / 0.10 cached / 10 reasoning / 0.1875 cache_creation. Frozen #4887 claims
intro 2/10 through November 30, then 4/20, and cache_creation 2; #4934 repeats that row without
primary model/unit evidence. Neither proves an Argon cache-write charge or the applicability
of that dated contract. Existing prices are retained, not certified correct; no invented row/test.

## Validation and limits

New fixture: 17 tests; three protected suites remain byte-unchanged. Scoped run including
the original resolver and tool-thinking bridge suites: 6 files, 103 tests passed. Scoped ESLint: zero errors, two existing
anonymous-default-export warnings. No baseline entries or generated indexes/catalogs changed.
Root/tests dependencies installed from frozen lockfiles (ignore-scripts); final graph/store and runtime paths
are private under `/tmp/argon-2034-private`. Commands use env-i, 300s ceiling, maxWorkers=2.
An initial executor fixture mistakenly relied on directFetch and sent one synthetic-token request
(returned 401); it was replaced by the explicit transport mock and socket guard before final runs.
No real credentials/accounts, browser, e2e, Docker, full suite, push or GitHub writes were used.
`wholeHeadParityClaim = false`: pricing remains unresolved; bare default deliberately differs; unrelated hunks are not claimed.

## Decision34 follow-up

The historical high-default gate decision above is superseded for bare Antigravity Argon: the default now resolves to medium. The PDF and CLI work remains in place. Pricing remains UNRESOLVED and unchanged. See [the scoped follow-up](argon-medium-default-2034.md).
