# OmniRoute #20673 response-behavior scope

Status: DONE for the read-only scope comparison. Documentation only. Verdict: **no port candidate.** The response behavior the PR is about (a Claude refusal's explanation surfaced as assistant text) is already present in this fork, always on, and tested. The PR's only new element is an opt-in gate that this fork does not have, and adding it would be a default-behavior change. That is an owner decision, not a port, so it is not opened here. No code, test, issue, PR, install, provider call, service, or machine setting was touched. Static evidence only; no runtime reproduction was run.

## Pins

| Item | Value |
| --- | --- |
| Source repository | `cheaper-inference/OmniRoute` (`gh api` path `diegosouzapw/OmniRoute` redirects here) |
| Source PR | [#20673](https://github.com/cheaper-inference/OmniRoute/pull/20673), `feat(providers): opt-in Claude refusal explanation as assistant text` |
| Source head, verified exact now | `f066bb7f63aa8f158bfb79e5e597472e40569159` (`gh api repos/cheaper-inference/OmniRoute/pulls/20673`, `gh api .../commits/f066bb7f...`) |
| Source head branch | `serenity-X/OmniRoute:pr/feat/or9r-w4-claude-refusal-explanation` |
| Source state at check | open, not merged, `updated_at` 2026-11-27T17:02:38Z |
| PR base at check | `release/v3.8.55` @ `c71f0065a7efe9230ec23b96a12253b050c4d7ad` |
| Target now, verified exact | `release/v3.8.55` @ `3e23a8afe026a4980926c2fcab5b1fcfabb995c4` (`gh api repos/cheaper-inference/OmniRoute/git/refs/heads/release/v3.8.55`) |
| Local checkout | `de463e2da47b46311f5a4ad439ba3cf09e025bfc` on `orq/tp5znk/omni-20673-response-behavior-scope-a1` |

## Drift, recorded separately

**Source drift.** The head changed from the recorded `f5ece1afde7860e2b1a5d2c39f55007e547609a0` (commit 2026-11-19T16:23:34Z, one changelog file) to `f066bb7f63aa8f158bfb79e5e597472e40569159`. The new head is a merge commit (2026-11-27T13:56:21Z, message "Merge remote-tracking branch 'origin/release/v3.8.55' into HEAD"). Its parents are `f5ece1af` and the PR base `c71f0065`. The merge has a conflict in `open-sse/translator/response/claude-to-openai.ts`, which is the file the feature touches. The current upstream diff is the one read below. It is not the same as the `f5ece1af` version.

**Target drift.** The census at 2026-11-27T18:54:48Z recorded `release/v3.8.55` at `5f8bc1e794e0b6cfc84445be1ffa77dcd943d345`, and the PR base is `c71f0065`. The target is now `3e23a8afe026a4980926c2fcab5b1fcfabb995c4`. This does not change the verdict, because this scope compares behavior, not a merge.

Census row: [2026-11-27-provider-incremental-census.md](2026-11-27-provider-incremental-census.md) row 14, `f066bb7f63aa`, "changed head". Prior dispositions, all read and not redone:

- [open-prs-nov25-21.md:28](open-prs-nov25-21.md): `not applicable`, with the reason "the upstream connection option and response translator switch are absent from the local Claude translator". That reason was true at the old head. The local translator now has the explanation path without the switch (see below), so the reason no longer holds.
- [2026-11-25-pending-open-prs.md:837](2026-11-25-pending-open-prs.md) and [1073-nov25-pm.md:315](1073-nov25-pm.md): inventory-only / pending, not evaluated.
- [2026-11-27-full-parity-refresh.md:1990](2026-11-27-full-parity-refresh.md): `not applicable`.

## Source change, read from the upstream diff

Files at head `f066bb7f` (`gh api repos/cheaper-inference/OmniRoute/pulls/20673/files`): four files, +127/-1 (changelog +1; `responseTranslator.ts` +11/-1; `claude-to-openai.ts` +12/0; new test +103).

1. `open-sse/handlers/responseTranslator.ts` (non-stream). Import at line 24. In `translateNonStreamingResponse`, when `message.content === undefined`, the content becomes `refusalExplanation` only if all of these hold: `root.stop_reason === "refusal"`, `root.stop_details.explanation` is a non-empty string, and `isRegisteredFeatureFlagEnabled("CLAUDE_REFUSAL_EXPLANATION_ENABLED")` is true. Otherwise it stays `""`. Gate at lines 692-701; the flag read is at 699.
2. `open-sse/translator/response/claude-to-openai.ts` (stream). Import at line 7. On `message_delta` with `stop_reason === "refusal"`, a non-empty string `stop_details.explanation` and the same flag, it pushes one content chunk before the finish chunk. Gate at lines 363-373; the push is at line 372.
3. Test `tests/unit/claude-refusal-explanation.test.ts` (new, 103 lines). Four cases: stream flag on (content chunk before `content_filter`), stream flag off (no content), non-stream flag on (`"Refused for policy."`), non-stream flag off (`""`).

The flag is `CLAUDE_REFUSAL_EXPLANATION_ENABLED`, default off. The module it reads is `open-sse/utils/registeredFeatureFlag.ts` on the upstream base, which this PR does not add. This fork has no file at that path. The only local mention is a comment at `open-sse/utils/claudeCodeMetaRequests.js:108`.

## Local fork paths, current checkout

The fork is JavaScript. The upstream PR is TypeScript. The explanation behavior is already here, without a flag:

- Stream, `open-sse/translator/response/claude-to-openai.js:254-261`. The explanation is read at line 255. It is pushed as content only when `stop_reason === CLAUDE_STOP.REFUSAL`, `!state.contentEmitted`, and `isString(explanation) && explanation.trim()`. Then `contentEmitted` is set (line 258). `pushSyntheticContentIfEmpty` runs at line 260, and the finish chunk follows. There is no flag check.
- Non-stream, `open-sse/handlers/chatCore/nonStreamingHandler.js:545-548`. When there is no text and no tool call, `message.content` becomes the explanation if it is a string (line 546-547), otherwise `""`. There is no flag check.
- Tests that pin the default-on behavior: `tests/unit/claude-refusal-stream.test.js:48-51` ("surfaces Anthropic's explanation as message content"), `:61` (does not glue onto text already streamed), `:73` (ignores a non-string explanation); `tests/unit/claude-refusal-nonstream.test.js:13-28` (content equals `EXPLANATION`) and `:31` (empty string when there is no explanation).
- Stop-reason mapping: `open-sse/translator/response/claude-to-openai.js` maps refusal to `content_filter`, as the 1073 reports already record. See [1073-stream-safety-terminal.md](1073-stream-safety-terminal.md) (disclosure "unchanged ... the refusal text, `stop_details` and finish reasons reach the client exactly as the provider sent them") and [1073-existing-response-stop-reasons.md](1073-existing-response-stop-reasons.md).

## Protocol behavior versus reasoning metadata

- **Protocol behavior (the PR's whole subject).** The change is in `message.content` (non-stream) and `delta.content` (stream) for a refusal. Upstream's default is empty content with `finish_reason: content_filter`. Upstream's opt-in is explanation content. This fork's default is explanation content. So the fork matches upstream's **opt-in** output and not its **default** output.
- **Reasoning metadata: not in the PR.** The diff touches no `reasoning_content`, `reasoning_encrypted_content`, `thinking` or signature field. The census note that "the reasoning parts of #20673" overlap the review lane ([2026-11-27-provider-incremental-census.md:86](2026-11-27-provider-incremental-census.md)) is not supported by the diff. No reasoning overlap exists to route. The review-lane claim should be dropped or corrected by its owner. This report does not change the review-lane record.

## Scope determination

| Item | Verdict | Evidence |
| --- | --- | --- |
| Refusal explanation as assistant text, streaming | **present** (always on) | `claude-to-openai.js:255-260`; `claude-refusal-stream.test.js:48-51` |
| Refusal explanation as assistant text, non-stream | **present** (always on) | `nonStreamingHandler.js:546-547`; `claude-refusal-nonstream.test.js:28` |
| Opt-in gate `CLAUDE_REFUSAL_EXPLANATION_ENABLED` | **NA** (absent, and not ported) | No `registeredFeatureFlag` module locally; only the comment at `claudeCodeMetaRequests.js:108` |
| Upstream default-off (empty content unless opted in) | **NA as a port.** Adopting it changes the fork's default and breaks the local tests above | Opposite of `claude-refusal-stream.test.js:48-51` and `claude-refusal-nonstream.test.js:28` |
| Reasoning metadata | **NA** (not in the diff) | Diff touches only `content` fields |

Overall: **present, no candidate.** The explanation behavior is already here. The upstream opt-in gate is a product decision about the default, and it is not started here.

## Static differences, for an owner who decides the gate

These are differences in code, not evidence of a defect. No runtime check was run.

- Stream: the local path requires `!state.contentEmitted` and `explanation.trim()`. Upstream requires neither, and it emits the explanation even after text has streamed. A real refusal never has prior text, so this only matters for malformed streams.
- Non-stream: the local path applies whenever there is no text and no tool call, and does not check `stop_reason === "refusal"`. Upstream checks the stop reason and `toRecord(root.stop_details)`. Local code relies on `stop_details` appearing only on refusals.

## Owner policy and review lane

- The fork's recorded policy is that refusal disclosure is unchanged and reaches the client as the provider sent it. See [1073-stream-safety-terminal.md](1073-stream-safety-terminal.md).
- Features gated by an opt-in flag that this fork lacks are recorded as not ported unless their owner claims them. See [1073-stream-safety-terminal.md](1073-stream-safety-terminal.md) ("Deliberately not changed": `PROVIDER_SAFETY_STOPS_TERMINAL` and its classifier).
- The review lane was not contacted. Its locks and frozen heads were not touched. No record for the review lane's own units was edited.

## Method and limits

- Read-only GitHub REST via `gh api` and `gh pr diff`. Head and target SHAs resolved at check time. No GitHub write, issue, PR, label or comment.
- Static reading of the upstream diff and of local files at `de463e2da47`. Upstream `.ts` was read as diff hunks and as `gh api ... ?ref=f066bb7f` grep output. No TypeScript skill was in the available skill list, so none was loaded.
- No runtime reproduction. No provider call, install, credential, or offline probe was run. The upstream tests were not executed.
- Scope compared: behavior of `message.content` and `finish_reason` for Claude refusals, streaming and non-stream. Out of scope: other providers, the Responses translator, and reasoning fields.

## Next step

None inside this unit. If the owner wants a default-off gate for refusal explanations in this fork, that is a new product decision. Raise it with the owner. Do not start a port from this report.
