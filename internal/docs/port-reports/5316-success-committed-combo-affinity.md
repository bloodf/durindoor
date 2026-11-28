# #5316 success-committed combo affinity

Slice only. This does not close [9router #5316](https://github.com/decolua/9router/pull/5316).

## Source

- Head `c0cd9e8e5b68b7629f5151e484f9d6b50fe19678`
- Base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`
- Prior assessment: [1072-combo-session-affinity-5316.md](1072-combo-session-affinity-5316.md)
- E12 row: [2026-11-28-frozen-release-blockers.md](2026-11-28-frozen-release-blockers.md)

The pinned comparison still has 64 paths. The affinity behavior this slice takes from that diff is narrower than the head: after fallback or round-robin, remember the member that returned usable output and try it first on the next request for the same combo, declared conversation, and API-key id.

## Already present, unchanged

- Round-robin request-count rotation and `stickyLimit`, including `stickyLimit=1` when the request has no shared conversation.
- Pre-dispatch conversation pin when `stickyLimit` is above 1, and the #6733 release of that pin when its first member fails. That pin is still not the success pin.
- Pointer advance to the fallback winner (`advanceRoundRobinPointerPastServedModel`).
- Weighted selection, including unequal round-robin weights. Those orders are not rewritten by a success pin.
- Provider-session and stateless cache-affinity account selection in `src/sse/services/auth.js`.
- `apiKeyId` already passed into `handleComboChat` by `src/sse/handlers/chat/combo.js`. This slice does not edit that file.
- Nested, media, empty-body, terminal-error, and capability-filter returns. A pin is written only on the usable-output return. A 501 `provider_port_pending` response, an empty failure, and an abort do not write one.

## This slice

`handleComboChat` commits the successful member into the existing process-local conversation map. The storage key is the current caller key plus `:ok`, so it does not replace the pre-dispatch pin. The write happens only when the body carries an explicit conversation, session, or thread id, on the body or under `metadata`. A prompt fingerprint or request URL still produces a cache key for the older request-count pin, and it does not commit a success pin. Repeated fetches and undeclared prompts keep the first-member fallback order. `getRotatedModels` reads the success pin for `fallback`, and for round-robin only when `stickyLimit` is above 1, before the request-count advance. A hit does not move the shared round-robin pointer. `stickyLimit=1` round-robin does not read or write the success pin, so a repeated prompt still rotates. That is the protected pointer contract.

The same map supplies the one-hour sliding TTL and the 1,000-entry cap per API-key scope. A committed member that is no longer in the eligible list is dropped. If the committed member is the first attempt and that attempt fails or aborts inside the combo loop, that success pin is deleted. A later member that then succeeds becomes the new pin. A request that never succeeds leaves no pin.

Fallback has no request-count pin, so the success pin is what keeps one declared conversation on the member that survived. Round-robin already had a conversation pin when `stickyLimit` is above 1; that pin stored the member selected first. The success pin replaces that choice with the member that returned output, for the same declared conversation only. Other conversations still follow the request-count gate. `stickyLimit=1` stays per request. A request with no conversation, session, or thread id does not write the success pin.

No second API-key parser, raw key cache, log of key material, or auth admission change.

## Still open on the 64-path head

- Account and connection re-anchoring, strict/prefer account fallback, and any admission change.
- Dashboard opt-in, settings, and schema.
- Source two-hour TTL and 5,000-entry cap. Local pins stay on the shared one-hour / 1,000-entry map.
- A lock around concurrent first dispatches for one session.
- Invalidation on routing-policy changes other than "the member is not in the eligible list".
- Execution-result normalization, model-reference parsing, and the media/account constraint files in the same head.
- UI and the rest of the 64 paths. Provider registration, accounting, and `src/sse/handlers/chat/combo.js` were not part of this slice.

## Evidence

`tests/unit/combo-success-affinity-5316.test.js` drives `handleComboChat` with synthetic responses. It checks the chosen member and the assistant text. It does not read the affinity map. The protected round-robin and provider-session suites stay as they were.
