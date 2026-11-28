# #2034 Z.ai provider proof isolation candidate

## Assembly identity

- Status: **NOT READY**. This is candidate assembly evidence only.
- Candidate branch: `auth/2034-zai-provider-proof-isolation-candidate`
- Exact base: `9493964d31eb0b058e9ef36d304831569c33513e`
- Candidate head: `babb84acfae234255b6830c694d3cba5b85b065c`
- Candidate tree: `f980814601344d45a446a34c29f5a1646ed2be85`
- SHA-256 of binary diff from base to head: `6d6073e331231a2610599a1faf6ad990de8756e9fcca776defbaf64366af55d8`
- Original base: `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b`
- The exact base contains the original ten commits after the original base. All ten remain ancestors of the candidate.

## Picks and fidelity

| Source commit | Candidate commit | Stable patch ID (source → candidate) | Per-file added/removed lines (source → candidate) |
| --- | --- | --- | --- |
| `48506fe21632f7b8327066da3ce9adca78499e2c` | `af57745dbe8a322e6af534ed22d74b5747f04701` | `d9594d933c3d6d726d21ad83485302e54d4d39b4` → `b472423d832b6b6f908956847fa53fce54da1022` | `internal/docs/zai-request-proof-provider-isolation-2034.md` 79/0 → 79/0; `open-sse/handlers/chatCore.js` 2/0 → 2/0; `open-sse/services/zaiRequestProof.js` 18/0 → 18/0; `tests/unit/zai-request-proof-provider-isolation-2034.test.js` 123/0 → 123/0 |
| `48187554a2775e3f8a442eefc2431e506cd1fefe` | `babb84acfae234255b6830c694d3cba5b85b065c` | `f0acfd9b09369a9f580dff1463ff2726887c3c35` → `f0acfd9b09369a9f580dff1463ff2726887c3c35` | `open-sse/executors/zai-web/session.js` 2/7 → 2/7; `open-sse/services/zaiRequestProof.js` 73/7 → 73/7; `tests/unit/zai-legacy-proof-envelope-isolation-2034.test.js` 195/0 → 195/0 |

The first patch ID differs because its source hunk has adjacent import context absent from the exact candidate base. The only conflict was that import block. The candidate kept the requested `isolateZaiRequestProof` import and the provider-bound call, omitted the unrelated `normalizeCompressionEvent` import, and retained the source per-file line deltas. No other conflict resolution or implementation change was made. The second pick applied cleanly.

The candidate's complete path set is the four files from the first pick plus the three files from the second pick, with `open-sse/services/zaiRequestProof.js` shared. No registry, public activation, executor beyond `zai-web/session.js`, crypto, or handler changes were included.

Both picked test files have the same blob IDs as their respective source commits: `558cb83c34ead35203cb09d0a986f8c88c9f5f9a` and `f7f9de585c8d82c3c4e582523792502ff8edc75a`. Relative to the exact base, `git diff --name-status -- tests` shows only those two added test files; no existing source test blob changed. The ten original commits and protected tests on the exact base remain intact.

## Provider boundary and prerequisite identities

The helper call is immediately after resolving the selected canonical provider in `runChatCore`, before provider-specific processing. It removes accepted client proof aliases for non-`zai-web` selections and preserves them for `zai-web`. The legacy correction extends that same helper for accepted object, serialized-record, and cookie-string PSD envelopes. Static comparison confirms the `resolveZaiWebSession` body is unchanged by the legacy correction; its audit-redaction wrapper delegates to the shared helper. No live routing or provider behavior was exercised here.

The candidate preserves the exact-base prerequisite identities (the ten commits after `dc624113dc5728c04a01c1dd49e37f9a1dd80c4b`):

- `1116f86e7a58e53e10c3d58b0c1ef2a588d55f68` — prerequisite report
- `d4c11017b4a80b647a0bf8ea9fdb8698dc401097` — cookie-flow prerequisite
- `a91658d2242c90513fb73d3456c236a0ff9b7bd3` — source proof/session dispatch contract
- `0be48126ad561080d11fad9fcd79fc832b9c66f3` — regression path/evidence gate
- `6b1b071a37bce42289db35e93e520e8833e1743f` — guard migration/report path
- `044d624bd9cac168230695dff3932bf1e4c042a8` — proofless suites/fallback behavior
- `eb93adee35dea216d5c9bf6c3919985103115095` — synthetic proof fixtures
- `f116198a3ac880c541a4a5b9e1f5144b7a39cbd5` — prework refusal fallback
- `8b63219d046f8d81f39197940e1c631a8bf0dcce` — provider metadata secret boundary
- `9493964d31eb0b058e9ef36d304831569c33513e` — named proof boundary suite/token credential read

No private source-to-model-family mapping is recorded. Any review attribution remains the opaque `authorSet` value maintained outside this report.

## Scoped evidence and limits

- Assembly and static checks used a private temporary worktree at `/var/tmp/durindoor-2034-candidate`; no install or dependency mutation was performed.
- The candidate's root and test `node_modules` are absent, and there is no intact borrowed dependency graph. Focused Z.ai suites were **not run**.
- No lint, typecheck, build, reduced gate, independent final-head review, full suite, browser, e2e, Docker, or live provider check is claimed.
- The parent reduced gate and an independent review of this exact final head remain separate required gates. This report does not mark the candidate ready.
- No PR, push, merge, or watch was performed.
