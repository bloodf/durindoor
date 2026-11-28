# Verify #5731 — compatible-node header storage boundary (read-only trace)

Scope: the existing provider-node CRUD → repository → serialization path in this DurinDoor checkout, and what it does to node fields at rest, on read, and on export/import. Read-only. No product, test, CI, registry, dependency, or settings change. No install, no network request, no provider call, no real data directory read. Nothing here is a runtime proof; every claim below is from reading source.

## Pins

| Side | Pin | Evidence |
| --- | --- | --- |
| Local tree | branch `orq/tp5znk/verify-5731-header-storage-boundary-a1`, base `e69356476969acd969e167979ca903c82e9bfdde` | `git log -1` and `git status` at start of this pass. Untracked `.omc/` directories existed before this pass and are not part of this report. |
| Upstream #5731 head | `96ad0cad403aabcf79e23e3721265f04ea36cb56` | Pinned in [the #5731 scope report](./9router-5731-custom-headers-scope.md). Reused, not re-read. |
| Upstream storage and encryption behavior | Taken only from the recorded scope report (stores an ordered `[{name, value}]` list on compatible nodes, masked on responses). | Not re-read in this pass. No upstream remote is configured, so the upstream commit is not available locally. |

Reused, unchanged prior work (not repeated here):

- [#5731 scope report](./9router-5731-custom-headers-scope.md): upstream feature summary, verified gaps for persistence, apply, masking, and log masking, and the list of proposed offline tests.
- [5000–5906 dispositions](./9router-provider-dispositions-5000-5906-nov27.md), section `#5731`: records the verified gap.
- [#4321 exclusion](./1072-admission-and-usage-residuals.md), lines 7 and 41: excludes `{{API_KEY}}` placement into operator-chosen header names and Authorization override. Still in force; this pass does not change it.
- Upstream diff hunks were not read again. Statements about upstream behavior below are attributed to the recorded report.

## Trace: create, read, update, delete

Every row is local code at this checkout. Paths are relative to the worktree root.

| Step | Location | What happens to node fields |
| --- | --- | --- |
| Create route guard | `src/app/api/provider-nodes/route.js:43-46` | Requires `canManageAccessConfig` (operator session or admin-scoped key, `src/dashboardGuard.js:366-368`). |
| Create body read | `route.js:49-50` | Reads `apiType`, `type`, `providerIdSuffix`. Other body keys are not read. |
| Create validation | `route.js:58`, `src/lib/providerNodes/validateNode.js:61-102` | Strict. Validates `name`, `prefix`, `iconUrl`, `apiType` (openai-compatible only), `baseUrl`. Base URL runs `assertOutboundUrlAllowed` at `validateNode.js:92` and again after normalization at `:98`. |
| Create object | `route.js:86-94` | Explicit object: `id`, `type`, `prefix`, `apiType` (openai-compatible only), `baseUrl`, `name`, `iconUrl`. A body key such as `customHeaders` is never copied, so it is dropped. |
| Repo create | `src/lib/db/repos/nodesRepo.js:59-88` | Calls `assertValidProviderNode` again (`:60`), builds the node with `createdAt`/`updatedAt` (`:63-73`), then `nodeToRow` and an insert-only `ON CONFLICT(id) DO NOTHING` (`:76-81`). Conflict throws `PROVIDER_NODE_ID_CONFLICT`. |
| Row serialization | `nodesRepo.js:22-32` | `id`, `type`, `name` go to their own columns. Everything else goes to `data` with `stringifyJson(rest)`. No encryption call exists in this file. The file imports nothing from `crypto` or `columnCrypto`. |
| Row schema | `src/lib/db/schema.js:61-71` | `providerNodes`: `id`, `type`, `name`, `data TEXT NOT NULL`, `createdAt`, `updatedAt`. No encrypted column. |
| Read by id | `nodesRepo.js:54-57`, `rowToNode` at `:9-20` | Parses `data` with `parseJson` and spreads it. Any key stored in `data` comes back on read, unchanged. |
| List (GET) | `route.js:32-35` | Calls `getProviderNodes()` and returns `{ nodes }`. The route has no operator guard of its own. The path is in the management prefix (`src/lib/auth/routePolicy.js:134-138`), so the dashboard gate applies first (`src/dashboardGuard.js:650-653`, deny-by-default for `/api/*`). A management-scoped application API key passes that gate (`routePolicy.js:186` comment). No masking or field filtering exists in the route or the repo. |
| Update (PUT) | `src/app/api/provider-nodes/[id]/route.js:8-11` (guard), `:16` (load), `:22` (validate), `:41-46` (explicit `updates`: `name`, `prefix`, `baseUrl`, optional `iconUrl`, and `apiType` for openai-compatible), `:52` (call) | Route passes only the explicit `updates` object. |
| Repo update | `nodesRepo.js:106-122` | Merges `current` (all stored keys, from `rowToNode`) with validated `data` (`:113`, `:117`), then `upsert` (`:34-43`). Keys already in storage survive an update that does not name them. |
| Delete | `[id]/route.js:76-97`, `nodesRepo.js:124-153` | Removes the row and dependent model aliases and custom models. Removes connections only in `deleteProviderNodeWithConnections`. |

Consequence of the trace: the node write path has one serialization point (`nodeToRow`), one read point (`rowToNode`), no field-level encryption, and no field-level redaction. If a header list were added to node `data` without other changes, the current code would store it plaintext and the GET route would return it raw.

## Connection-side precedent (existing, verified)

The connection table does encrypt. This is the pattern a header feature would have to match, and it does not apply to nodes today.

| Mechanism | Location | Behavior |
| --- | --- | --- |
| Sensitive top-level fields | `src/lib/db/sensitiveConnectionFields.js:5-13` | `accessToken`, `refreshToken`, `apiKey`, `managementApiKey`, `idToken`, `firecrawlHeaders`, `sessionToken` are AES-256-GCM encrypted at rest. `firecrawlHeaders` is already a header-shaped secret on connections. |
| Field crypto | `src/lib/db/helpers/connectionSecrets.js:4-10` | Version 2 AAD is `conn:${id}:${field}`. |
| Nested PSD secrets | `src/lib/db/helpers/providerSpecificDataSecrets.js:71` (regex `/(secret|token|cookie|password)/i`), `:88-93` (sensitivity rule), `:165` (`encryptProviderSpecificData`) | Nested keys that match the secret-like rule are encrypted, with AAD `${rowId}:psd:${key}`. |
| Connection write | `src/lib/db/repos/connectionsRepo.js:212`, `src/lib/db/index.js:728-736` | Encrypts sensitive fields and PSD on write. |
| Connection export | `src/lib/db/index.js:425-443` | Scrubbed export (default) deletes sensitive fields and keeps only the `SAFE_PSD_EXPORT_FIELDS` allowlist (`providerSpecificDataSecrets.js` `:201`). Opt-in export decrypts. |

Note on the PSD rule for a header feature: a key named `customHeaders` does not match `/(secret|token|cookie|password)/i`, so the PSD encryption rule would not cover it. Header values would be covered only if their key or name contains one of those words, or if they go into a field listed in `SENSITIVE_CONNECTION_FIELDS`. A header value such as `Authorization: Bearer …` would therefore not be encrypted by the existing PSD rule unless the storage field is chosen deliberately. This is a rule reading, not a runtime result.

## Provider-node side: export and import

| Path | Location | Behavior |
| --- | --- | --- |
| Full export, both modes | `src/lib/db/index.js:447` | `providerNodes` maps every row to `{ ...parseJson(data), id, type, name, createdAt, updatedAt }`. No scrubbing, no decryption, no field filter. This line is not inside the `includeSecrets` branch, so scrubbed (default) and secret-including exports both include the full `data` object. |
| Import | `src/lib/db/index.js:745-751` | Writes each node with `INSERT OR REPLACE` and `stringifyJson(rest)`. It does not call `assertValidProviderNode`. The base-URL guard (`outboundUrlGuard`) therefore does not run on import. Connections are validated on import at `index.js:722-736` through their own path; nodes are not. |

Consequence: a node field is exported in plaintext in every export mode, and an imported node is written without the node validator. Today node `data` holds only `prefix`, `apiType`, `baseUrl`, and `iconUrl` (from the create and update routes). No secret field exists in node `data` yet, so no secret is exported today. This is a boundary fact about the current code, not a leak observed in a real export.

## Base-URL guard, for completeness

- `open-sse/utils/outboundUrlGuard.js:282` `parseOutboundUrl` rejects non-http(s) protocols and any URL with embedded credentials (`url.username || url.password`, `:301-302`). This runs for every guard mode.
- `:330-332`: guard mode `"none"` returns after parsing, so embedded credentials are still blocked. Other modes add the metadata and private-address checks.
- `validateNode.js` applies this guard to every node write: route create, route update, and the repo (`nodesRepo.js:60`, `:113`). Import (`index.js:745`) is the exception.

## Source versus fork

- Fork behavior, verified in this checkout: everything in the tables above. The DurinDoor node store is plaintext JSON in `providerNodes.data`, with no field encryption, no response masking, and an unguarded import path.
- Upstream 9router behavior at #5731 head: as recorded, not re-read. The recorded report says upstream masks header values on GET and PUT responses with a U+2022 sentinel, applies log masking in `logTargetRequest`, and stores the list on the node, not on connections. Whether upstream encrypts the stored list at rest is not stated in the recorded report and was not verified. Do not assume either way.
- Fork-only facts that a port would have to account for: `providerIdSuffix` handling, the `systemone-compatible` type, the operator-session guard on writes, and the `index.js` import path that skips node validation. These diverge from upstream and mean upstream route hunks do not apply cleanly (recorded in the scope report).

## Classification

| Item | Status | Evidence |
| --- | --- | --- |
| Node `data` is stored unencrypted | **Verified** (fork, static read) | `nodesRepo.js:22-32`, `schema.js:61-71`. |
| Node reads return all stored `data` keys without redaction | **Verified** (fork, static read) | `nodesRepo.js:9-20`, `route.js:32-35`. |
| Node export includes node `data` in scrubbed and full modes | **Verified** (fork, static read) | `index.js:447`. |
| Node import skips node validation (including the base-URL guard) | **Verified** (fork, static read) | `index.js:745-751` against `nodesRepo.js:60` and `validateNode.js:92`. |
| Create drops unknown body keys (no header persistence today) | **Verified** (fork, static read) | `route.js:86-94`. |
| Connection secrets and nested PSD secrets are encrypted at rest | **Verified** (fork, static read) | `sensitiveConnectionFields.js`, `connectionSecrets.js`, `providerSpecificDataSecrets.js`. |
| Whole-DB-file encryption | **Not found** in static read of `src/lib/db` (first 60 grep hits were field-level helpers only). Not verified against the adapter files directly. | `grep` over `src/lib/db`. |
| Upstream encrypts stored node headers at rest | **Unresolved.** Not stated in the recorded report; not re-read. | [scope report](./9router-5731-custom-headers-scope.md). |
| Header placement of `{{API_KEY}}` into names, Authorization override | **Blocked** by the existing [#4321 exclusion](./1072-admission-and-usage-residuals.md). Not re-decided here. | Reused. |
| PSD secret-like rule covers a header-list key | **Not covered** by the current regex (rule reading, no runtime check). | `providerSpecificDataSecrets.js:71`. |

## Gaps this trace leaves for an owner (not decided here)

1. Storage location for any operator header value: node `data` (plaintext, exported) or connection PSD (encrypted only if the key matches the rule or the field is listed). Generic compatible-node CRUD, storage, and send-header support are unresolved and separately owned pending an explicit ownership and product decision; auth owns concrete provider fixed-header credential mappings only. The #4321 exclusion remains scoped to the auth task and is not an owner-wide ban. No decision is made here.
2. Export: node `data` is exported in full in every mode. A header value stored there would be exported plaintext in a scrubbed backup. The export path needs a scrub or field filter before any secret-bearing node field exists.
3. Import: node import bypasses `assertValidProviderNode`. Any new node field would be imported without validation unless import is changed.
4. Read masking: GET returns the stored `data` unmasked. A masked read has to be added in the route or the repo, not assumed from the store.

## Verification limits

- Static reading only. No test, no build, no node process, no database was opened or created. No runtime proof of any row above.
- `src/lib/db` grep was truncated to 60 hits; the whole-file encryption "not found" result is limited to that search.
- The adapter files were not read for file-level encryption. The DB driver and adapters were only grep-checked.
- The upstream diff was not re-read. Upstream storage and masking claims are the recorded report's, unchanged.
- No check of `tests/` was done. Existing tests for provider-node storage were not read.
- Auth gating for `GET /api/provider-nodes` depends on the dashboard gate and the route policy, both read as text. The gate was not exercised.

## Checks run

- `test -s internal/docs/port-reports/verify-5731-header-storage-boundary.md`
- `node scripts/check-docs.mjs`
- `git diff --check`

Results for this pass: the report is non-empty; `node scripts/check-docs.mjs` printed "Documentation integrity checks passed." and exited 0; `git diff --check` exited 0. The isolated evidence wrapper (`run-isolated-evidence.py`, 295 s ceiling) ran the same three-step command and exited 0.
