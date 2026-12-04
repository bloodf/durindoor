# Organization isolation and cost centers: design (#1114)

Status: research and design for [#1114](https://github.com/bloodf/durindoor/issues/1114) (P3, parent #1059). Nothing here is implemented, authorized for implementation or owner-binding policy. Written 2026-12-04; amended the same day with the resolved defaults in section 12, then with the enforcement designs in sections 4.4 and 4.5 and their future tests.

Reading guide:

- **Observed** statements come from reading source at the pins below. Nothing was executed, tested or called live.
- **Recommendation** statements are this report's proposal.
- **Resolved default** items (section 12) are design recommendations from ORQ ask1 advice. They are not an owner decision and not binding owner policy.

## 1. Baseline

| Item | Value |
| --- | --- |
| Local source read | `10cb93aae0e0229ba6927e530d4b470e731f1f8e`, tree `d396c8cde54f66db67cb0cc71fc275863b7f38be` (accepted by the coordinator) |
| Preflight baseline in the work order (historical) | `00c661d2bec71296015c5b752291441e6fe85b96` |
| Difference between them | #2883 only: three lockfiles and two `pnpm-workspace.yaml` files. No file cited here changed |
| Issue #1114 evidence baseline (older, historical) | `93f6de64c69b17d52f790d6f14d09a74cffc7fa5` |

## 2. Upstream provenance

`diegosouzapw/OmniRoute` now redirects to [`cheaper-inference/OmniRoute`](https://github.com/cheaper-inference/OmniRoute). The issue's "OPEN" snapshot is out of date for all three items.

| Item | State on 2026-12-04 | Pins |
| --- | --- | --- |
| [#11288](https://github.com/cheaper-inference/OmniRoute/issues/11288) organizations tracking issue and RFC | Closed 2026-10-10 as `not_planned`; the closing note says it is kept in an internal backlog | No code |
| [#11285](https://github.com/cheaper-inference/OmniRoute/pull/11285) organizations plus client-abort guard | **Closed unmerged** 2026-11-02 after maintainer review: too large, migrations conflict; asks for a small scoped proposal | head `a7890f3c2c0de661cf69df5926b8e8c45cacc65f` (`yxyxy/OmniRoute:org+abortguard`), base `27c0b4903e02e50007c99f8f2b54fea425a380fa` (`release/v3.8.53`), 109 commits, 259 files |
| [#10409](https://github.com/cheaper-inference/OmniRoute/pull/10409) team billing cost centers | **Merged** 2026-10-28 | head `5804126b61ba98967605cd6634284ac1deba05b1` (`xiaoyaner0201/OmniRoute`), base `fa290615bff4cae15ac35398f4a23e63c1200e19`, merge `4661bf1e58d4e989be41b8002572070594867fe5`, 44 commits, 127 files |

Frozen-upstream versus later state:

- Frozen cut 2026-11-27: the last `release/v3.8.55` commit dated that day is `b5c42f61a1ece03a283ce7d8bcea864344c5de72`. This was derived here by commit date; it is not an owner-recorded pin. It has `src/lib/db/teams.ts` and no `src/lib/org/`, `organizations.ts` or `members.ts`.
- `src/lib/db/teams.ts` is the same blob (`8adfb02b980ec99f832d9338e2a637dacafb297e`) at the merge, at the cut, in tags `v3.8.53`, `v3.8.54`, `v3.8.54-hotfix.1`, and at `release/v3.8.55` `b070508dead7ae42ff7b323b32b52ec2008d8098` (observed head). Team cost centers therefore appear in released tags. Runtime behavior was not verified.
- Later or still-open proposals, **not** part of the frozen scope: [#14860](https://github.com/cheaper-inference/OmniRoute/pull/14860) (open, team reports by member and project), [#15153](https://github.com/cheaper-inference/OmniRoute/pull/15153) (open, dashboard Google/GitHub login), [#16417](https://github.com/cheaper-inference/OmniRoute/issues/16417) (open RFC, key groups and optional group login). [#14864](https://github.com/cheaper-inference/OmniRoute/pull/14864) (session capture turns) merged 2026-11-25 and is not a tenancy feature.

License: `LICENSE` is MIT, "Copyright (c) 2026 diegosouzapw", identical blob `b5c9f58d06b1cef61ebf96f580d90c3dba5e1dac` at both heads, both bases and the #10409 merge. The observed `release/v3.8.55` head carries blob `34931721bc4518c195d98e18d67efd4843e489f3` ("Cheaper Inference - Created by Diego Souza"), still MIT. Any copied code must keep the notice for the pin it came from and credit the commit authors.

### 2.1 What #10409 provides (source read at head)

- `215_team_cost_centers.sql`, `216_team_cost_shapes.sql`: `teams`, temporal `api_key_billing_team_history` with a partial unique index (one active team per key), `daily_team_usage_summary`, and a usage-row `billing_team_id`.
- `docs/guides/TEAM_COST_CENTERS.md`: billing teams are separate from key ACL groups; attribution is resolved from the usage timestamp when the row is written; budgets are `soft_committed_usage` (concurrent requests can overshoot); unpriced usage fails the budget closed.
- Management routes require authentication even with dashboard login off (`src/app/api/teams/route.ts`, `alwaysRequireAuth`).
- The guide states there are no organization, user, role or membership objects. **This is cost attribution, not tenancy.**

### 2.2 Why #11285 is a reference only, not a port source

Static reading at `a7890f3c`; not executed.

- `src/sse/handlers/chat.ts` assigns `combo = orgCombo` (line 901) before `let combo` (line 906) in the same function, so resolving an organization combo would throw; the later declaration would also discard the value.
- The same file never reads `routingScope.connectionIds`; the pre-check in `checkModelAvailable` intersects only key, target and quota lists. Isolation there depends on other code not proven here.
- `src/app/api/v1/chat/completions/route.ts` derives the organization principal from the **dashboard session cookie**, not the inference key.
- `src/lib/org/principal.ts` creates a `platform_admin` lazily on the first authenticated request, and maps a session without `sub` to the first active user. That is claim-by-first-session.
- `src/lib/org/orgQuotaEnforcement.ts` fails open, is check-then-consume, and counts only non-streaming requests.

Ideas worth keeping: multi-user off by default, uniform 404 for other organizations, last-owner protection, secrets stripped by server-side visibility.

## 3. Local inventory

DurinDoor at baseline is a **single-operator** system. There is no user, organization or owner column on any table in `src/lib/db/schema.js` (`TABLES`). Existing per-key `policy`, `allowedCombos`, `apiKeyProviderConnections` and `isAdmin`, plus `apiKeyGroups` ("Groups carry NO authority") and `connectionGroups`, are restrictions or labels inside that one trust domain. **None of them is tenancy.**

### 3.1 Principals today (observed)

| Principal | Source | Reach |
| --- | --- | --- |
| Dashboard session | `src/lib/auth/dashboardSession.js` `createDashboardAuthToken`: `{ authenticated: true }`, optionally OIDC claims including `oidcSub` | Everything. No stable local principal id. Password and passkey sessions are anonymous; `passkeys` has no user column. OIDC allowlisted identities all become the operator |
| Machine CLI token | `src/sse/services/auth/clientApiKeys.js` `hasValidCliToken` | Operator; `allowAllOwners` on Files/Batches (`resourceOwnership.js` `resolveResourceOwner`) |
| API key | `apiKeys` row; `resolveClientApiKey` | Inference. With `isAdmin`, management API (`src/dashboardGuard.js` `canUseApiKeyForManagement`) |
| Loopback, no credential | `canAccessPublicLlmApi`; `requireLogin=false` branches | Inference; open dashboard and management when login is disabled |
| Unknown or no key with `requireApiKey` off | `evaluateApiKeyCredential` | Accepted; resource owner `local` |
| MCP gateway key | `mcpGatewayKeys`, `mcpKeyGrants` | Granted MCP instances; loopback skips the key |

### 3.2 Durable tables by boundary class

Class **T** = tenant-owned after the change (needs `orgId`). **D** = derived from a T parent (scope through the parent, or denormalize `orgId` where queried alone). **I** = instance-global. **M** = mixed; needs splitting or rules.

| Class | Tables (`TABLES` in `schema.js`, plus `quota-v7-schema.js`, `quota-v8-schema.js`, `token-saver-daily-schema.js`, `usageDailyRollups.js`) |
| --- | --- |
| T | `providerConnections`, `apiKeys`, `apiKeyGroups`, `connectionGroups`, `combos`, `mcpGatewayKeys`, `usageHistory`, `requestDetails`, `sessionCaptureTurns` |
| D | `providerQuotaSnapshots`, `quotaFetchStates`, `quotaReservations`, `quotaReservationItems` (connection); `apiKeyProviderConnections`, `apiKeyGroupMembers`, `connectionGroupMembers`, `mcpKeyGrants` (both parents must be in one org); `apiKeyUsageTotals` (key); `antigravityRefreshLeases`, `antigravityRecoveryCredentials` (connection) |
| T aggregate | `usageLastSeen`, `usageDaily`, `usageDailyRollups`, `tokenSaverEvents`, `tokenSaverDaily`, `tokenSaverDailyReasons` (primary or unique keys lack `orgId`) |
| M | `settings` (one row, `CHECK (id = 1)`: auth, security, routing, webhooks, encrypted `postgresUrl`); `providerNodes` (custom base URLs and header secrets); `proxyPools` (relay secrets); `mcpInstances` (commands, env, headers, OAuth tokens); `modelCapabilityOverrides`; `kv` (below) |
| I | `_meta`, `pgCutoverLog`, `passkeys`, `passkeySessionRevocations` (become principal-owned once principals exist) |
| Separate store | proxy timeline `traces`, `events` (`src/lib/db/proxyTimelineDb.js`; PostgreSQL `proxyTimelineTraces`, `proxyTimelineEvents`): `api_key_id`, `connection_id`, redacted payloads |

`kv` namespaces observed:

| Class | Namespaces |
| --- | --- |
| T or D | `mediaJobs` (already owner-checked by `apiKeyId` in `mediaJobsRepo.js`), `privateChatGptPlanAccounts`, `gemini_thought_signatures`, `antigravityRotation`, `comboNoLog`, `comboPrunedSteps` |
| M (shared name space today) | `modelAliases`, `customModels`, `mitmAlias`, `modelVisibility`, `enabledModels`, `disabledModels`, `pricing`, `syncedModels`, `modelTestResults` |
| I | `billing` (epoch), `usageEventReceipts`, `sharedModelMetadata`, `operatorWebhookAudit` |

Global uniqueness that leaks existence or blocks per-org names: `combos.name`, `apiKeyGroups.name`, `connectionGroups.name`, `mcpInstances.slug`.

### 3.3 Memory, process and filesystem state

| State | Key today | Cross-tenant risk if unchanged |
| --- | --- | --- |
| `open-sse/utils/claudeHeaderCache.js` `cachedHeaders`, applied by `open-sse/executors/default.js` `claudeOverlay` | **One process-global value** | One caller's identity headers, including `x-claude-code-session-id`, are sent with another caller's request. Must be partitioned or disabled first |
| `src/sse/services/auth/sessionAffinity.js` | `provider:clientSessionId` | A guessed session id steers connection choice |
| `open-sse/utils/sessionManager.js` | client session id; hash of scope plus first 50 assistant characters; connection id | Shared upstream conversation or prompt-cache identity |
| `open-sse/services/thoughtSignatureStore.js` (memory and `kv`) | `scope:toolCallId` plus a bare `toolCallId` alias; its header says the session-API alias "is readable by anyone" | Reasoning signature replayed across callers |
| `open-sse/executors/perplexity-web.js` `sessionCache` | credential scope plus history hash | Safe only if credential scope never spans orgs |
| `open-sse/services/chatgptImageCache.js` | image id | Needs owner check on read |
| Token and provider caches: `tokenRefresh/dedup.js`, `zedHostedAuth.js`, `usage/claude.js`, `chatgpt-web/session.js`, `kiro.js` profile ARN, `projectId.js`, `gigachat.js` | credential digest or connection | Follow connection ownership; audit each key before sharing any credential. Not individually audited here |
| `src/lib/apiKeyTokenReservations.js`, `apiKeyLimits.js` | API key id | Per key; org and cost-center limits do not exist |
| `rpmLimiter.js`, `rpdLimiter.js`, learned caps, connection circuit, selection mutex per provider | connection or provider | Noisy neighbor on shared accounts; provider-wide mutex is shared |
| `src/lib/db/repos/usage/runtimeState.js` (pending requests, recent ring, active sessions, SSE emitter) | global | Live dashboard and `/api/usage/stream` show every caller |
| `src/lib/consoleLogBuffer.js`; `/api/translator/console-logs` | global | All requests' log lines |
| `open-sse/utils/requestLogger.js` (`ENABLE_REQUEST_LOGS`) | `logs/` under the working directory | Raw payload files with no tenant partition |
| `src/lib/webhooks/index.js` | `settings.operatorWebhooks` | Events from all callers go to operator endpoints |
| Files and Batches: `open-sse/services/localFilesBatches.js` under `DATA_DIR/files` | `meta.ownerId` = key id, `local`, or operator; ownerless legacy files readable by `local` | Already per key; needs org and a defined legacy rule |
| `DATA_DIR/native-resource-owners/` (`nativeResourceOwners.js`) | hash of provider, connection, resource, billing epoch | Already fails closed per owner; add org |
| `src/lib/fal/sessions.js` | session id with owner check | Add org |

### 3.4 Routes

Classification lives in `src/lib/auth/routePolicy.js` (`ROUTE_POLICIES`) and is enforced by `src/dashboardGuard.js` `proxy`. At baseline there are 301 `route.js` files under `src/app/api`.

| Surface | Routes | Required rule once orgs exist (recommendation) |
| --- | --- | --- |
| Gateway, org data | `/v1`, `/v1beta`, `/codex`, `/responses`, `/backend-api/codex/alpha/search`: chat, messages, responses, embeddings, images, audio, music, video, realtime, live, fal, ocr, rerank, moderations, search, web fetch, native, models | Stored key required; org from the key |
| Gateway, stored objects | `/v1/files*`, `/v1/batches*`, `/v1/messages/batches*`, video and job polling, `/v1/me/sessions`, `/v1/session-captures/*`, `/api/usage/me` | Org **and** key ownership; other org returns 404 |
| Org administration | `/api/keys` (incl. `reveal`, `rotate`), `/api/key-groups`, `/api/providers`, `/api/oauth`, `/api/combos`, `/api/connection-groups`, `/api/models`, `/api/provider-models`, `/api/usage/*`, `/api/logs/export`, `/api/timeline`, `/api/mcp-gateway/{keys,instances,oauth}`, `/api/media-providers` | Session principal, verified membership, permission, org-filtered query |
| Instance operator only, limited by section 4.5 | `/api/settings*` (incl. `database` export, import, cutover), `/api/data-retention`, `/api/tunnel`, `/api/shutdown`, `/api/version/*`, `/api/cli-tools`, `/api/mcp/*`, `/api/headroom`, `/api/pxpipe`, `/api/translator`, `/api/proxy-pools`, `/api/provider-nodes`, `/api/pricing`, `/api/monitoring`, `/api/oauth/*/auto-import`, `/api/auth/*` configuration | Instance operator; org roles never reach them |
| MCP | `/api/mcp/control` (`src/lib/mcp/control/tools.js`), `/api/mcp-gateway{,/sse,/message}` | Control tools are operator-only; gateway grants filtered by the gateway key's org |

### 3.5 Secrets, exports and logs

| Boundary | Observed | Consequence |
| --- | --- | --- |
| Column encryption | `src/lib/crypto/columnCrypto.js`; one `DATA_DIR/master-key`; connection AAD `conn:<id>:<field>` (`connectionSecrets.js`); fields in `sensitiveConnectionFields.js`; also `providerSpecificDataSecrets.js`, `providerNodeHeaderSecrets.js` | One key for all tenants. The operator can always decrypt |
| Other secret files | `jwt-secret`, `api-key-secret`, `machine-id`, `auth/`, `durindoor-database.env`, legacy `durindoor-secrets.json`, MITM and tunnel directories | Instance-only |
| API keys and gateway keys | Stored as bearer values (`apiKeys.key`, `mcpGatewayKeys.key`) | Reveal must be org-scoped and permissioned; bytes are never rewritten |
| Full export and import | `src/lib/db/transfer/fullBackup.js` `exportDb` (`includeSecrets` decrypts), `importDb` wipes tables | Never an org feature; denied through the application in organization mode (section 4.5) |
| Selective transfer | `transfer/selective.js` | Needs same-org validation or operator-only |
| File backups | `src/lib/db/backup.js` (skips `requestDetails` in the lite path) | Contain every tenant |
| Logs | `requestDetails` stores content-free payload metadata; `sessionCaptureTurns` stores redacted opt-in content; timeline and console buffer as above | Org filter on read; global streams filtered or denied (section 4.5) |

### 3.6 Background work

Started mainly from `src/shared/services/initializeApp.js`: background token refresh, quota auto-ping, Antigravity rotation, model auto-sync, data retention, health probes, batch runtime (`src/sse/services/batchRuntime.js`, bound to a key id), webhook dispatch, tunnel watchdog. MITM auto-start picks the first non-disabled API key (`getApiKeys().find(...)`). In a multi-org instance that would bill and authorize as an arbitrary tenant.

## 4. Recommended model

**Recommendation: ship cost centers first, as attribution inside today's single trust domain, then build organizations (D1).** This is sequencing, not a scope cut: the full #1114 design stays required, as part of the full v5 scope of all 106 issues including P3. It does not authorize implementation. Cost centers are useful alone and ship first because tenancy touches every surface above and is only as strong as its weakest one.

Terms:

- **Instance**: one deployment, database, master key and process.
- **Organization**: the **only security boundary**. Owns keys, connections, combos, usage and stored objects.
- **Principal**: a durable local identity with a random id. External identities (OIDC issuer plus subject, passkey credential) are linked to it. Email is never an identity key. The existing dashboard JWT (section 3.1) is not a durable identity and is never mapped to a principal by itself.
- **Membership**: `(orgId, principalId)` with a role, **unique per pair**.
- **Cost center**: a label with optional budget **inside one organization**. It grants and denies no access. It is not `apiKeyGroups` and not `connectionGroups`.

Proposed tables: `principals`, `principalIdentities` (`UNIQUE(provider, issuer, subject)`), `organizations` (`status`: active, suspended, archived), `organizationMemberships` (`UNIQUE(orgId, principalId)`, role, status), `costCenters` (`UNIQUE(orgId, name)`), `apiKeyCostCenterHistory` (partial unique index: one open row per key), `credentialClaims` and `credentialClaimRefs` (section 4.4), `orgAuditEvents` (append-only). The default organization has a fixed id, `default`.

Ownership rules:

- A key and a connection each belong to exactly one organization, and the value is immutable. "Moving" means revoke and create.
- Organizations never share a provider connection or hold identical provider credentials (D4; enforcement in section 4.4). Each uses separately issued credentials, from separate upstream accounts. A copied credential keeps the upstream coupling: quota, rate limits, billing, bans, revocation, token refresh and provider-side history stay common to both copies.
- The operational cost is accepted: each organization needs its own provider accounts or keys, possibly extra subscriptions, and its own setup, reconnect and rotation work; spare capacity cannot be pooled. A provider that allows only one account can serve only one organization.
- Cross-row references (key to connection, group member, combo connection list, MCP grant) require equal `orgId`, checked in the repository inside the write transaction.
- API keys belong to the organization, optionally recording a creator principal. Removing the creator does not silently delete or transfer keys; the removal flow lists them for revocation.

### 4.1 Roles

| Permission | owner | admin | member | viewer |
| --- | --- | --- | --- | --- |
| Read org name, own membership, combos and models | yes | yes | yes | yes |
| Create, rotate, revoke **own** keys | yes | yes | yes | no |
| Reveal a key secret | yes | yes | own only | no |
| Manage others' keys, key groups, combos | yes | yes | no | no |
| Add or reconnect provider connections | yes | yes | no | no |
| Read stored provider secrets | no | no | no | no |
| Org-wide usage, logs and exports | yes | yes | own keys only | aggregates only |
| Read captured message content | yes | no | own keys only | no |
| Manage cost centers and budgets | yes | yes | no | no |
| Invite or remove members and viewers | yes | yes | no | no |
| Grant or remove admin or owner, transfer, archive org | yes | no | no | no |

Provider secrets are write-only for every org role. The existing reveal paths stay available to the instance operator only for connection credentials.

### 4.2 Owner invariants

- Every active organization has **at least one active owner**. Several owners are allowed (D3). Last-owner protection is enforced inside the write transaction.
- Remove, demote, disable or delete of the last active owner is refused, including self-service and principal disable.
- Transfer is one transaction: promote the target (an active member), then demote the source.
- Concurrency: take a per-organization write lock first (SQLite: the existing writer-lock pattern in `quotaSql.js`; PostgreSQL: `SELECT ... FOR UPDATE` on the organization row), then count and write. Two owners demoting each other must leave one.
- Lost-owner recovery is an explicit, audited instance-operator action. Nothing promotes anyone automatically.
- Lifecycle is archive-only (D9). Archive revokes access and keeps data and usage. No hard delete is part of this design; erasure needs its own definition.

### 4.3 Instance operator

The operator (today's dashboard password, CLI token, host access) manages infrastructure, creates or suspends organizations and recovers ownership. The operator is **not** an implicit member (D5). Application access to tenant content requires an explicit organization selection, a recorded reason and an audit event. The server enforces this on every UI, API and CLI path; a hidden control or a client-side prompt is not enforcement. A missing selection or reason is denied. This includes the CLI token path that has `allowAllOwners` today (section 3.1).

Surfaces that cannot be limited to one organization follow section 4.5.

State this limit plainly to users: with one process, database and master key, organizations protect tenants **from each other, not from the operator**, and not from a code-execution compromise of the process. A host or database administrator remains technically privileged: they can read the database, backups and master key without passing through the application, so the selection and audit rule cannot bind them. Hostile tenants need separate instances.

### 4.4 Enforcing credential separation (D4)

Recommendation only; none of this exists.

**Fingerprint.** Compute HMAC-SHA-256 over one versioned domain label shared by all interchangeable secret values (proposed `durindoor/org-credential/v1`), a zero byte, then the canonical secret bytes. Use a dedicated random instance key, stored outside the database like `master-key` and used for nothing else. A plain unkeyed hash is not acceptable.

- The comparison domain covers provider credential fields, sensitive custom header values and the keys and headers of credential-bearing provider nodes. Credential class, field or header name, provider id, alias, node id and base URL are **not** inputs. Claim references may record the class and field as metadata, never as part of the match.
- Fingerprint each per-account secret separately (API key, access token, refresh token, session cookie value, private key, secret custom header value), so overlap in any one is detected. Every credential type, custom header and node declares these fields. An unclassified secret field makes the write fail.
- Exclude values common to all accounts, such as an application's own OAuth client id or client secret, and empty values.

**Canonical secret bytes.** Per-provider rules only locate and unwrap the secret. All paths then share these steps:

- Take the secret member of a structured credential after parsing its container, not the JSON text. For a cookie string or `Cookie` header, take each declared secret cookie's value separately, so cookie order and unrelated cookies do not matter.
- Trim leading and trailing ASCII space, tab, CR and LF.
- Remove one `Bearer` scheme wrapper (scheme name in any ASCII case, followed by spaces or tabs) only on recognized fields: custom `Authorization` and `Proxy-Authorization` headers (header name in any case), and provider or node fields that declare they accept it. Another scheme is removed only where a rule declares it. A token that merely starts with those letters elsewhere is unchanged.
- Encode the result as UTF-8. Do not fold case, change inner whitespace, apply Unicode normalization, or percent- or base64-decode the secret.

**Claims.** `credentialClaims` holds `(keyVersion, domainVersion, fingerprint, orgId)`, unique on `(keyVersion, domainVersion, fingerprint)`. `credentialClaimRefs` records which connection or granted provider node uses a claim, so duplicates inside one organization stay possible. The claim and the credential write happen in one transaction, in the repository, for every path: create, update, OAuth connect and reconnect, auto-import, token refresh, import, selective transfer, cutover and backfill. A claim owned by another organization rejects the write; nothing is stored. The unique constraint, on both engines, settles concurrent registration: one claim wins.

**Refusal and exposure.** The rejection is one generic "this credential cannot be used" error with no organization, connection, owner, name, fingerprint or secret. Rate-limit and audit attempts. Plaintext and fingerprints never enter logs, error objects, audit events, API or CLI responses, or organization exports.

**Rotation and token refresh.** The new value is claimed in the same transaction that stores it. The old claim is **retired, not released**, because the old secret may still work upstream. If a refresh returns a value claimed by another organization, do not discard it (a rotated refresh token may be the only valid one): store it, mark the affected connections of both organizations non-routable in the same transaction, and alert the instance operator.

**Reassignment.** Credentials do not move between organizations. Revoke upstream and issue a new one. Deleting a connection or archiving an organization keeps its claims. Releasing a claim is an explicit operator action under section 4.5 (organization, reason, audit), refused while any live reference remains.

**Fingerprint key and domain version.** Key rotation adds a key version. A rule change that could alter the bytes of an already claimed value adds a domain version. Because retired claims keep no plaintext, retain old keys and old canonicalization rules and check a new value against every retained combination under one instance-wide write lock; the per-version unique constraint alone is not enough. Live claims can be rebuilt from decrypted credentials. A missing or unreadable key fails closed: credential writes are refused. Losing it loses retired claims, which the operator must acknowledge before writes resume. Back up the key with the database.

**Enablement.** With the flag off, behavior is unchanged and these refusals do not apply. Every enablement backfills claims for all `default` credentials, keeping retired ones, with an application step that can decrypt them, under the same instance-wide write lock so no write slips in between. Organization mode cannot be enabled until every credential is claimed; one undecryptable or unclassified credential blocks it.

**Limits.** This detects only identical canonical secret bytes. A secret that is re-encoded, reformatted or placed behind a wrapper no rule recognizes for that field is not detected. Two different keys or tokens for the same upstream account pass, and still share that account's quota, billing, bans and history. Where a provider returns a stable account identifier at connect time, it can be claimed the same way as an extra signal; coverage per provider is unverified and no guarantee follows. Require and document **dedicated upstream accounts per organization**; it remains partly a matter of operator and user discipline. A rejection itself tells the submitter that the credential they already hold is in use or retired somewhere on the instance. A host administrator with both the database and the keys is not constrained.

### 4.5 Operator surfaces in organization mode (D5)

Recommendation only. "Organization mode" means `organizationsEnabled` is on, even with only `default`.

Two kinds of access are different:

- **Trusted infrastructure access** is host, filesystem or database administration outside the application. It sees everything and these rules cannot bind it (section 4.3).
- **Application access** is anything the application serves or sends: UI, API, CLI, MCP control and webhooks. Tenant content here (T and D rows, captured content, logs, payloads, per-tenant usage, stored objects and secrets) is available for **one selected organization at a time**. A surface that cannot be limited that way is denied.

Server rule for operator access to tenant content, on UI, API and CLI alike:

1. Each request carries the organization id and a non-empty reason. The CLI sends both explicitly (proposed `--org` and `--reason`). No default, no value remembered from an earlier request or cookie.
2. The server authenticates the operator and derives the actor itself; a client-supplied actor or role is ignored. An org API key or membership role cannot invoke operator context.
3. The organization must exist. Every object in the request and the result must belong to it; another organization's id returns the same 404 as a missing one.
4. The audit event (actor, organization, action, reason, time, outcome; no content or secrets) is written before data is returned. If it cannot be written, deny. Streams and webhook configuration are audited when opened or changed.
5. `allowAllOwners` for the CLI token does not apply. A CLI token action is audited as the token, which does not identify a person.

| Legacy global surface | In organization mode |
| --- | --- |
| Full database export (with or without secrets), full import, backup download, engine cutover (`/api/settings/database`) | Denied through UI, API and CLI. Whole-database work is an offline infrastructure procedure on the host |
| Scheduled file backups (`src/lib/db/backup.js`) | Continue as infrastructure files containing every tenant; never served by the application |
| Selective transfer, usage and logs export, request details, timeline, live usage stream, secret reveal | Filtered to the selected organization under the rule above; otherwise denied |
| Usage reset | Selected organization only; instance-wide reset denied |
| Data retention | Content-free server job; returns no tenant rows |
| Global console buffer and `/api/translator/console-logs` | Denied: lines are not reliably attributable |
| Raw request log files (`ENABLE_REQUEST_LOGS`) | Forced off until partitioned |
| Operator webhooks (`settings.operatorWebhooks`) | Instance events with no tenant data or identifiers only. Legacy destinations receive no tenant events. A tenant-event destination is configured per organization under the rule above, and every delivery is filtered to it |
| Health and monitoring | Aggregates without tenant content or tenant identifiers |
| MCP control tools | Operator-only; a tool that returns tenant content follows the rule above or is denied |
| Any new or unclassified surface | Denied |

Organization lifecycle metadata (id, name, status) is instance administration and needs no selection.

## 5. Server-derived organization context

One immutable value, `{ orgId, principalId | null, apiKeyId | null, role | null, costCenterId | null, billingEpoch }`, built once at admission next to `resolveClientApiKey` and passed explicitly.

| Caller | `orgId` comes from |
| --- | --- |
| Inference key | The authenticated key row. Never a header, body field, query, model prefix or cookie |
| Dashboard | Verified session principal plus a requested org id **checked against membership** on each request |
| Background job or batch | `orgId` stored on the job at creation, rechecked against current key and org status |
| CLI token | No default tenant. Tenant operations name the org explicitly and are audited; tenant-content access also records a reason |
| Instance operator reading tenant content | Explicit org selection plus reason, checked and audited on the server (sections 4.3 and 4.5) |
| Missing, ambiguous or `NULL` | Deny |

With organizations enabled: `requireApiKey` is forced on; `requireLogin=false`, loopback keyless inference and loopback MCP-key bypass are refused. Do **not** adopt upstream's `<org>/<route>` model syntax: it collides with `provider/model` and lets request text choose the scope.

Repository functions for T tables take `orgId` as a required argument. Do not rely on filtering after a global read. Cross-org access returns the same 404 body as a missing id.

## 6. Isolation rules, deny by default

| Area | Rule |
| --- | --- |
| Keys | Lookup by secret stays global (secrets are unique); everything after is org-scoped. `isAdmin` becomes admin of **that org**; existing admin keys keep instance rights only through an explicit, audited operator flag |
| Provider connections | Candidate set is filtered by `orgId` **first**, then intersected with key, combo and quota lists. Empty means deny, never "unrestricted" (`getProviderCredentials` already does this for restrictions). No connection or provider credential is common to two orgs |
| Routing | Combos, aliases, visibility and custom models resolve in the org. Fallback, auto combos, Vision Bridge and media fallbacks use the same candidate set |
| Keyless and `noAuth` providers | Shared infrastructure; off per org until enabled |
| Quota and reservations | Provider quota follows the connection. Org and cost-center budgets are separate. Reservations never span orgs |
| Usage | `orgId` and `costCenterId` are captured **at admission**, carried like `billingEpoch`, and written once. Never recomputed on reassignment. This is stricter than #10409's write-time lookup |
| Exports | Allow-listed per-org projection. No full or selective database export for org roles |
| Cache, session, thinking, token | Every key from section 3.3 that holds caller data starts with `orgId` and, where the data is conversational, `apiKeyId` (use `digestMemoryKey`). Remove bare `toolCallId` alias reads across orgs. Persisted rows without an org belong to `default` only |
| Secrets | Unchanged encryption; authorization is enforced before decryption |
| Background tasks | Each tick iterates per org or per owned row; logs and webhooks carry `orgId`; no "first active key" selection. MITM stays an operator feature bound to an explicitly chosen key |
| Rate limits and fairness | Add per-org ceilings before allowing shared accounts |

### 6.1 Exceptions to the boundary

These stay shared and must be listed in user documentation:

1. One process, event loop, database, master key, JWT secret, outbound IP and proxy pools. Resource exhaustion and upstream IP bans affect everyone.
2. Provider catalog, registry, default pricing, `sharedModelMetadata`, model capability defaults.
3. Settings, tunnel, updater, Headroom, pxpipe, MITM, CLI tool configuration, stdio MCP servers (they run commands on the host).
4. `providerNodes` and `proxyPools` (outbound destinations): operator-managed and granted to orgs in phase 1. A node whose headers carry a provider credential is granted to one org only.
5. Whole-database backup, restore, engine cutover and retention: operator infrastructure work, limited in the application by section 4.5. Restore affects every tenant.
6. Operator webhooks, console buffer and health metrics: operator only, with the content limits of section 4.5.
7. Free no-auth providers, once enabled for an org. They involve no stored provider credential.

Provider connections and provider credentials are not on this list: they are never shared across organizations (D4).

## 7. Migration and compatibility

Feature flag `organizationsEnabled`, default **off**. Off means today's behavior, including single password, `requireLogin`, existing keys and local mode.

Schema migrations (next free version at baseline is above `SCHEMA_VERSION = 40`; re-check at implementation; 19 stays reserved):

1. Add new tables and nullable `orgId` columns. No `DEFAULT` on `orgId`, so a writer that forgets it is detectable.
2. In the same transaction: create `default` and set `orgId = 'default'` on existing T and D rows. Assert row counts and zero `NULL`; any failure rolls back. `applyVersionedMigrations` already wraps each migration in `adapter.transaction`.
3. Rebuild unique keys that must include `orgId` (`combos.name`, group names, usage aggregate keys, affected `kv` keys). SQLite needs table rebuilds; `syncSchemaFromTables` only adds, and is skipped on PostgreSQL, so every change needs a versioned migration plus generated PostgreSQL migrations (`scripts/check-postgres-migrations.mjs`).
4. SQL creates the claim tables empty. The application step in section 4.4 backfills them at enablement.
5. **No principal, membership or owner is created by migration.** The operator claims the default organization by an explicit bootstrap action (authenticated dashboard setup that names the identity, or CLI). First login, first OIDC subject or first request never claims anything. Until claimed, the flag cannot be turned on.

Retained without change: API key bytes (including legacy `sk-<8 hex>`), key ids, connection ids, ciphertext and AAD, `DATA_DIR` layout, usage amounts and timestamps. `orgId` is deliberately not added to AAD in phase 1, so no re-encryption happens.

Historical usage: legacy rows get `orgId = 'default'` once and `costCenterId = NULL` ("unattributed"). Never infer history from the current cost-center assignment. `requestDetails` has no key id, so legacy rows are default-org only.

Files and native owners: ownerless or org-less legacy records are readable only in `default` under the current owner rules.

Rollback:

- Failed migration: transaction rollback plus the existing pre-upgrade backup (`src/lib/db/migrate.js`). Verify the PostgreSQL backup procedure before implementation; it was not reviewed here.
- Flag off while only `default` exists: safe.
- **After a second organization exists, neither flag-off nor an older binary is safe**: both would serve all rows as one tenant. Refuse to disable, and document that downgrade means restoring the pre-upgrade backup. An older binary cannot be made to refuse by new code, so say so in release notes.
- Rows written by an older binary after downgrade have `NULL` `orgId`: deny and surface them to the operator; do not auto-assign when more than one organization exists.

Parity: both engines are supported with a single process (D6). Every repository behavior, partial unique index, lock and negative test runs on SQLite and PostgreSQL. The engine cutover (`src/lib/db/cutover.js`), full export/import and backup validation must carry the new tables and columns; an import lacking `orgId` goes to `default` only when the target has no other organization.

## 8. Cost centers

- Phase A (no tenancy needed): `costCenters`, temporal key assignment, usage snapshot, reports and export. Management authentication always required, as #10409 does.
- One active cost center per key. Transfer closes and opens the assignment in one transaction. Archive keeps history.
- Costs are catalog **estimates**, not invoices. Label unknown prices; never count them as zero.
- Budgets are soft admission control, clearly named as such (D7). A new request is refused once recorded spend reaches the budget, but spend can overshoot: concurrent requests pass the same check, in-flight and streaming requests finish after it, and accounting arrives late. A hard cap would need atomic reserve, commit and release; the current token reservations are in-process memory and cannot provide it across restarts or processes.
- An unknown price blocks a request only when a budget is configured for it. Without a budget the request proceeds and its cost is recorded as unknown, not zero.
- Attribution is immutable: the `costCenterId` captured at admission is never rewritten by a later reassignment or archive.
- Retention must roll up per cost center before raw rows are deleted (`usageDailyRollups`, `src/lib/db/repos/usage/retention.js`).
- When the organization slices land, `costCenters.orgId` is `default` for existing rows, under the migration safeguards in section 7.

## 9. Relation to #1113 (Entra)

[#1113](https://github.com/bloodf/durindoor/issues/1113) is parallel work: an opt-in projection of one external principal onto an API key. It is **not** tenancy. An Entra tenant id is not a DurinDoor `orgId`, and no Entra claim may select or create an organization or membership. If both ship, the org comes from the projected key. This report did not read, edit, borrow names from or qualify any Entra work in progress.

## 10. Negative test matrix (write before the feature)

All rows are future contracts; no test file or result exists. Fixtures: organizations A and B with owners, a member, a viewer, keys, connections, combos and stored objects; synthetic credentials; no live providers. Every row runs on both engines where storage is involved.

| ID | Attempt | Required result |
| --- | --- | --- |
| N01 | Key A with org B id in header, body, query or model prefix | Org stays A |
| N02 | Key A requests B's combo, alias or connection id (pinned, preferred, forced) | 404 or no candidate; no upstream call with B's credential |
| N03 | All A connections exhausted, B has capacity | Failure; no fallback to B (chat, media, auto combo, Vision Bridge) |
| N04 | A user who is a member of A and a viewer of B attempts an admin write in B | 403 |
| N05 | Non-member reads or mutates any B id on each org admin route | 404, identical to a missing id |
| N06 | A admin key calls instance routes, database export, cutover, retention, tunnel, MCP control | Denied |
| N07 | A reveals B's key; any role reads B's or its own provider secret | Denied; secrets absent from responses, errors and logs |
| N08 | A reads B's file, batch, batch output, native resource, media job, fal session | 404; no upstream poll |
| N09 | A reads or deletes B's session capture or `/v1/me/sessions` | 404 or empty |
| N10 | Usage, chart, history, request-details, logs export, timeline, live stream as A | No B row, count, name or total |
| N11 | Same client session id in A and B | No shared affinity or upstream session id |
| N12 | Same `toolCallId`, history or assistant text in A and B | No shared signature or conversation identity |
| N13 | Claude Code headers from A, then a plain request from B | B's upstream headers carry nothing from A |
| N14 | Cross-org group member, key restriction, combo list or MCP grant write | Rejected atomically |
| N15 | Last owner removed, demoted, disabled; two owners demote each other concurrently | One owner remains |
| N16 | Duplicate membership insert race | One row |
| N17 | Membership removed or org suspended during a session, stream, batch or realtime setup | Next authorization fails; queued work does not start |
| N18 | Keyless, unknown-key or loopback request with organizations on | 401 |
| N19 | First login or first OIDC subject after migration | No ownership granted |
| N20 | Cost center from B assigned to key A; reassignment then report on old rows | Rejected; old rows unchanged |
| N21 | Migration fails midway; rerun; legacy secrets and keys | Original data intact; rerun idempotent; bytes identical |
| N22 | Export, import, cutover round trip with two orgs | Ownership preserved; no `NULL` or default fallback |
| N23 | Disable flag or import org-less data with two organizations present | Refused |
| N24 | Background refresh, auto-ping, model sync, webhooks | Only owned credentials; events labeled; no tenant picked by default |
| N25 | B submits A's credential, also with framing variants or under another provider id or node header, through create, update, OAuth, auto-import, import and selective transfer | Rejected with the generic error; nothing written; same-org duplicate still allowed |
| N25a | Cross-class: A stores a synthetic secret as a provider credential; B submits it in a custom `Authorization` header, raw and as `Bearer <secret>`, on a connection and a provider node, by create and update. Repeat with A holding the header and B the provider field. Repeat after A rotates, revokes upstream, deletes the connection or is archived, and with B rotating an existing header to the value | Every B write rejected with the generic error; B's stored value unchanged; retired claim still matches, also across key and domain versions; same-org reuse allowed; a case or inner-whitespace variant is a different value |
| N26 | A and B register the same credential concurrently | One organization holds the claim; the other write stores nothing |
| N27 | B submits A's old value after rotation, connection deletion or A's archive; operator releases while A still references it | All rejected; release only after no live reference, with org, reason and audit |
| N28 | Token refresh returns a value claimed by another organization | Token kept; affected connections of both not routable; operator alerted |
| N29 | Fingerprint key rotated or missing; backfill incomplete or undecryptable; unclassified secret field | Old and retired claims still match; otherwise credential writes and enabling refused |
| N30 | Inspect logs, errors, audit events, responses and org exports after N25 to N29 | No plaintext credential or fingerprint; no other organization revealed |
| N31 | Operator tenant-content request by UI route, API and CLI with missing or blank org or reason, including with the CLI token | Denied; no content |
| N32 | Spoofed context: org key or member sends operator fields; client-supplied actor or role; unknown org; org only in a cookie or earlier request | Denied; actor is server-derived |
| N33 | Operator selects A with a reason, then names B's objects | Same 404 as missing; no B data; audit names A |
| N34 | Audit write fails | Denied; nothing returned |
| N35 | Full export, import, backup download, cutover and instance-wide usage reset through UI, API and CLI in organization mode | Denied; nothing returned, written or wiped |
| N36 | Console buffer and its route, raw request logs, usage stream, operator webhooks (legacy destination included), monitoring, MCP control | No tenant content or identifiers outside an authorized selected org; legacy destination gets no tenant event |

## 11. Implementation slices and test file boundaries

Proposed exact new files. Run only the files a slice adds or changes, from `tests/`.

| Slice | Scope | New test files in `tests/unit/` | Cases |
| --- | --- | --- | --- |
| 0 | Partition or disable global caches (independent hardening) | `org-cache-isolation.test.js` | N11 to N13 |
| 1 | Cost centers, single domain | `cost-center-repo.test.js`, `cost-center-attribution.test.js`, `cost-center-route.test.js` | N20 |
| 2 | Principals, orgs, memberships, owner invariants (flag off) | `org-membership-invariants.test.js` | N15, N16, N19 |
| 3 | Columns, backfill, parity | `org-migration.test.js`, `org-transfer-roundtrip.test.js` | N21 to N23 |
| 4 | Context and gateway enforcement | `org-context.test.js`, `org-routing-isolation.test.js`, `org-stored-objects.test.js` | N01 to N03, N08, N09, N18 |
| 3a | Credential claims and fingerprint key | `org-credential-separation.test.js`, `org-credential-rotation.test.js` | N25 to N30 |
| 5 | Admin routes, usage, exports | `org-route-authorization.test.js`, `org-usage-isolation.test.js` | N04 to N07, N10, N14, N17 |
| 5a | Operator context for UI routes, API and CLI | `org-operator-context.test.js` | N31 to N34 |
| 5b | Instance-wide surfaces in organization mode | `org-operator-global-surfaces.test.js` | N35, N36 |
| 6 | Background work and limits; then allow enabling | `org-background-isolation.test.js` | N24 |

The flag must stay impossible to turn on until slices 0 and 2 to 6, including 3a, 5a and 5b, are complete. UI rows exercise the server routes the UI calls; they claim no browser coverage. N22's round trip covers the offline procedure of section 4.5, not an in-application full export. Slice 5 should include a route inventory test that fails when a new `route.js` has no declared tenancy class.

## 12. Resolved recommended defaults (ORQ ask1)

These defaults are **design recommendations, not binding owner policy**. They apply the ORQ ask1 advice (`codex/gpt-6-astra`, decision thread `mcp:db4bb0f2-16f0-41ec-986a-a6147e7715f5`). Design work needs no further answer on them, the owner may override any of them, and none of them authorizes implementation.

| ID | Topic | Recommended default | Tradeoff |
| --- | --- | --- | --- |
| D1 | Cost centers and organizations | Cost centers first, then organizations. Sequencing only: full #1114 stays required | Isolation arrives later than attribution |
| D2 | Principals | Local principals linked to OIDC issuer plus subject and to passkeys. No built-in email, SMTP or social login in phase 1. The existing dashboard JWT is not durable identity | Sign-in and sessions must change; invitations get no built-in email delivery |
| D3 | Owners | Several allowed, at least one, with transactional last-owner protection and explicit operator bootstrap | Needs a per-organization write lock and a manual bootstrap step |
| D4 | Provider connections across organizations | No shared connection and no identical provider credentials. Separate credentials and accounts per organization | More accounts, cost and setup; no pooled capacity |
| D5 | Operator access to tenant content | Explicit organization selection, reason and audit, server-enforced across UI, API and CLI; surfaces that cannot be limited to one organization are denied (section 4.5) | Slower support work; does not bind a host or database administrator |
| D6 | Database engines | SQLite and PostgreSQL at parity, single process | Double migration and test work; no multi-process or horizontal scaling guarantee |
| D7 | Budgets and unknown price | Soft admission control. Unknown price blocks only when a budget is configured, otherwise record unknown, not zero | Spend can overshoot; budgeted traffic can be refused for a missing price |
| D8 | Features unavailable to org roles | Everything operator-only in section 6.1, including OS execution (stdio MCP), custom nodes, proxies and cookie capture | Organizations depend on the operator for these; some workflows are unavailable |
| D9 | Organization lifecycle | Archive only; keep data and usage; define erasure separately | Storage grows; erasure requests are not covered by this design |
| D10 | Roles and personal connections | The four roles in section 4.1; no member personal connections initially | No custom roles; members cannot bring their own provider accounts |

## 13. Limits of this report

- Source reading only. No tests, build, browser, live provider, stored data or credential access.
- The route table groups routes by prefix; individual handlers were not each audited. Section 3.3 lists the caches found by bounded search and is not proof that no other exists. Redo both inventories at the implementation baseline.
- Upstream findings in section 2.2 are static observations at one pin, not reproduced.
- Documentation checks establish link and docs integrity only.
- Section 4.4 detects identical values only, not different tokens for one upstream account. The per-provider secret fields and account identifiers were not inventoried.
- The surface table in section 4.5 comes from the inventory in section 3, not a handler-by-handler audit. The offline whole-database procedure it relies on is not designed or built.
- This file is not yet linked from `internal/docs/README.md`; that path was outside the allowed edit.
