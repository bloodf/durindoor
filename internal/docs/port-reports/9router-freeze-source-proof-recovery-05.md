# Frozen source-proof recovery 05

Freeze `2026-11-27T23:49:25.752045+00:00`, 9router master `5ae63d22847e07042e235b40e1d926b65e509013`; downstream inspected at `1106e52b962913b4b44ba76bc56d03288c721eb3`. This is source inspection, not a deployment or live-provider result. The [primary census, lines 10-19](9router-freeze-pr-dispositions-0551-0575.md) and its referenced prior reports were read first. Their deferrals and scope exclusions remain in effect; none establishes whole-PR parity. No implementation is authorized here. Root/auth/review claims need coordination with their existing owners; the review lane retains the merge lock and OmniRoute implementation ownership.

Each exact REST compare returned HTTP 403. The fixed-SHA GitHub `.diff` comparisons below returned HTTP 200, recovering the changed-file inventories and patches; no current PR head was queried. The links are immutable comparisons, not links to local candidate-only paths. No tests or live providers were run for these source conclusions. Existing tests cited below are definitions, not fresh passing results.

## Row 552: #4324 Cloudflare

Base `a99cf57239ff778b61e434c2786009d5ed1c412c`, head `770aa593a7f2070e2870fed0562acc847b4f2577`. [Pinned 62-file comparison](https://github.com/decolua/9router/compare/a99cf57239ff778b61e434c2786009d5ed1c412c...770aa593a7f2070e2870fed0562acc847b4f2577.diff). The [prior deferral, line 7](1072-refreshed-older-open-dispositions.md) remains: new infrastructure and database scope, not an existing deployment contract port.

The inventory covers deployment/configuration and packaging; dashboard and OAuth/auth routes; logging, request details and usage; database drivers, adapters and backup; network, tunnel and MITM paths; runtime initialization, machine identity, update and shutdown. In the proposed D1 adapter, cold start hydrates an in-memory database, synchronous writes queue asynchronous D1 batches with `waitUntil`, batch failures are logged, and transactions run against memory. D1 failure can fall back to volatile memory. These are source semantics, not proof of durable transactions or deployment. The local [driver, line 20](../../../src/lib/db/driver.js) initializes SQLite adapters, and [request-detail storage, line 110](../../../src/lib/db/repos/requestDetailsRepo.js) has its own bounded write path. Neither proves Workers behavior.

**Disposition: unresolved behavior gap.** Before any Workers port, account for the entire comparison and independently review D1 durable-write and transaction failures, authentication, unsupported features, shutdown and fallback behavior with deployment tests. Flag the existing auth and infrastructure ownership; do not duplicate their work.

## Row 554: #4321 custom HTTP headers

Base `1339107e624d1ab150c6a0c2c2ee22caa7e9db2f`, head `6f0d0ddf5818cc1368006ecf1a0a7a040c9066aa`. [Pinned 23-file comparison](https://github.com/decolua/9router/compare/1339107e624d1ab150c6a0c2c2ee22caa7e9db2f...6f0d0ddf5818cc1368006ecf1a0a7a040c9066aa.diff). The [prior work-order exclusion, line 7](1072-admission-and-usage-residuals.md) is not an owner-wide ban, as [scope clarification, line 21](9router-5731-custom-headers-scope.md) records.

The patch adds parsing and application of custom headers, API-key placeholder interpolation and empty-value removal, across base/default/Azure executors, two embedding adapters, node and connection CRUD/validation, discovery and testing, model listing, persistence/normalization and four modals, plus a unit test. Local [base headers, line 258](../../../open-sse/executors/base.js) and [default headers, line 815](../../../open-sse/executors/default.js) show existing credential header construction; quota read headers do not establish arbitrary send-header parity.

**Disposition: unresolved behavior gap.** Decide secret placement, interpolation and case-insensitive default Authorization suppression, then compare every affected dispatch, discovery, validation and persistence path with focused offline tests. Preserve the prior narrow read-only disposition and flag existing root/auth claims before any implementation.

## Row 555: #4313 Codex account catalogs

Base `39e36d3d0c849e0e01dfeacddf111edf892448fc`, head `7ed9cd0abe56a79b6423df0b4966e7c929b046bc`. [Pinned 16-file comparison](https://github.com/decolua/9router/compare/39e36d3d0c849e0e01dfeacddf111edf892448fc...7ed9cd0abe56a79b6423df0b4966e7c929b046bc.diff). The earlier [not-applicable claim, line 26](open-prs-nov25-09.md), rested on absent picker paths and does not dispose of discovery or routing.

The source adds account-token catalog fetching, token refresh and caching, model normalization, a union of active account catalogs with static fallback, model APIs and dashboard selection, plus tests. It also changes registry version metadata, packaging and Railway documentation/configuration. Local [catalog, line 322](../../../src/lib/modelAutoSync/catalog.js) computes effective synced models, [runner, line 168](../../../src/lib/modelAutoSync/runner.js) marks connection-scoped sync, and [model listing, line 530](../../../src/shared/models/modelListCore.js) consumes synced entries. These establish related source behavior, not equivalence to upstream's union and fallback semantics.

**Disposition: unresolved behavior gap.** Compare account-specific discovery, selected-account routing, unavailable models, allowlist persistence and static fallback against existing sync behavior and its offline tests; decide whether upstream's cross-account union is appropriate. Do not infer parity from the registry or a mocked response.

## Row 557: #4303 proxy type picker

Base `39e36d3d0c849e0e01dfeacddf111edf892448fc`, head `d05d03def843bb2249ad19c0a27f4a084387c0d5`. [Pinned three-file comparison](https://github.com/decolua/9router/compare/39e36d3d0c849e0e01dfeacddf111edf892448fc...d05d03def843bb2249ad19c0a27f4a084387c0d5.diff). The earlier [not-applicable claim, line 28](open-prs-nov25-09.md) said the UI was absent; the current [pool editor, line 119](../../../src/app/(dashboard)/dashboard/proxy-pools/page.js) exists.

Upstream adds HTTP, SOCKS5, Cloudflare, Vercel and Deno selection, URL normalization and scheme/host detection, batch import formats and type badges; its create/update APIs accept the expanded types. Local [create API, line 14](../../../src/app/api/proxy-pools/route.js) and [update API, line 45](../../../src/app/api/proxy-pools/[id]/route.js) accept HTTP, Vercel and Cloudflare; the local editor saves a URL at line 134. Existing transport support elsewhere does not prove pool-type dispatch.

**Disposition: unresolved behavior gap.** Review the picker, import and API differences with relay URL security and test that persisted type survives reload and actually selects the intended request transport. Coordinate existing network/security ownership before implementation.

## Row 561: #4291 request-detail archive

Base `5ae63d22847e07042e235b40e1d926b65e509013`, head `a84bbd932de406278715b17f5bfe5b8775cb4bca`. [Pinned 58-file comparison](https://github.com/decolua/9router/compare/5ae63d22847e07042e235b40e1d926b65e509013...a84bbd932de406278715b17f5bfe5b8775cb4bca.diff). The [prior archive decision, lines 7-11](1072-large-deferrals.md) remains conditional on owner decisions for full-body persistence, retention, deletion, backup and opt-in.

The inventory spans TimsLite/Zstd archive and detail hydration, analysis UI and API, CLI/build packaging, SQLite adapters, shutdown coordination and initialization, stream/translator handling, documentation and tests. The source removes truncation and introduces full-body storage and analysis with deduplication; the patch also includes shutdown and streaming changes that require separate accounting. Local [detail repository, line 69](../../../src/lib/db/repos/requestDetailsRepo.js) creates redaction metadata and bounds stored rows; [retention runner, line 36](../../../src/lib/dataRetention/runner.js) prunes old details. The [redaction test, line 35](../../../tests/unit/usage-request-details-redaction.test.js) checks returned metadata, not upstream archive parity. No compression ratio or runtime durability was measured here.

**Disposition: unresolved behavior gap.** Retain the archive decision and separately compare shutdown, streaming, hydration and packaging changes against current code and existing tests. Require bounded writes, redaction before persistence, retention/deletion, lookup/export and unavailable-archive tests before any archive implementation; flag existing root/review ownership.
