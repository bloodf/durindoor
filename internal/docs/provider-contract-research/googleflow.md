# Google Flow video provider contract research

**Research result: DONE_WITH_CONCERNS.** No contract that this gateway can implement is proved. The pinned source disables Google Flow video, and the local staged bundle already matches that disabled state. **There is no CODE successor.** Third-party clients show that the Flow web service exists behind a signed-in browser and a reCAPTCHA token per billed submit. Their wire shapes differ from the helpers in the pinned source.

Researched 2026-12-03 against local input `0d4536d3fc125ba8eccd02d62d60fcc0b1e9fe06` (unmerged and unqualified). The worktree HEAD at research time, `dafa780c7`, adds only `internal/docs/provider-contract-research/syntx.md` on top of it. No Google, OAuth, browser or provider call was made, no fetched code was run, and no test was run. Nothing here activates or qualifies a provider.

## 1. Sources

| Key | Repository and commit | License | What it is |
| --- | --- | --- | --- |
| OMNI | [diegosouzapw/OmniRoute `c71f0065a7efe9230ec23b96a12253b050c4d7ad`](https://github.com/diegosouzapw/OmniRoute/tree/c71f0065a7efe9230ec23b96a12253b050c4d7ad) (also served as `cheaper-inference/OmniRoute`) | MIT | The pinned reference |
| GFLOW | [ffroliva/gflow-cli `da1bb963b112fc3dac6682e0fb0a3d62b95f3aea`](https://github.com/ffroliva/gflow-cli/tree/da1bb963b112fc3dac6682e0fb0a3d62b95f3aea) | MIT | Unofficial Python client. Not pinned by this project |
| F2A | [TheSmallHanCat/flow2api `43faf7141e9c593f57a487128c1957f42e923653`](https://github.com/TheSmallHanCat/flow2api/tree/43faf7141e9c593f57a487128c1957f42e923653) | MIT | Unofficial gateway. Not pinned by this project |
| PR18325 | [OmniRoute PR #18325](https://github.com/diegosouzapw/OmniRoute/pull/18325), head `c58554da587c97c2a995a2da26eeb381f63628b8` (fork `dkmscc/OmniRoute`) | Fork of an MIT repository; the PR code is unmerged | Open third-party PR. Selected portions read |
| ISSUE | [OmniRoute #10285](https://github.com/diegosouzapw/OmniRoute/issues/10285), its comments, and PRs [#4769](https://github.com/diegosouzapw/OmniRoute/pull/4769) and [#10745](https://github.com/diegosouzapw/OmniRoute/pull/10745) | n/a | Primary history. The probe results are the reporter's, not ours |

Google publishes no Flow API contract that was found. GFLOW's `DISCLAIMER.md` calls the surface private, undocumented and unstable, and says Google's account terms still apply. All wire facts below come from third-party code, docs and sanitised captures. None is a capture or proof of ours. A successful search hit or an existing branch is not approved source or recovered lineage.

## 2. Pinned source behaviour (OMNI)

This is the only behaviour the project has pinned.

- **Registry** (`open-sse/config/videoRegistry.ts:134`): id `googleflow`, alias `flow`, base `https://aisandbox-pa.googleapis.com`, `authType: "oauth"`, bearer header, format `google-flow`, models `veo-3.1-generate`, `veo-3.1-fast-generate`, `veo-3.0-generate`, `unsupported: true`. `getAllVideoModels()` hides unsupported providers.
- **Handler** (`open-sse/handlers/videoGeneration/googleFlowHandler.ts:35-48`): always returns 501 with `unsupportedReason`. No network call, no body or credential read, no `AbortSignal` parameter (`open-sse/handlers/videoGeneration.ts:316-317`).
- **Route** (`src/app/api/v1/videos/generations/route.ts:155-175`, `open-sse/services/videoCombo.ts:178-199`): looks up `antigravity` credentials for `googleflow` before dispatch, so a caller without an Antigravity connection gets 400, not 501.
- **Helpers** (`open-sse/handlers/videoGeneration/googleFlow.ts`): submit `/v1:generateVideo` and poll `/v1:fetchOperation` (lines 36-38), a Veo `{ instances, parameters }` body (lines 109-123) and long-running-operation parsing (lines 129-196). Lines 14-20 mark the path and a Cloud Code `{ project, request }` envelope as pending live validation. No handler calls them.
- Both files have the same blob SHAs at OmniRoute `4ee9ab65c787c6eecae2ede46e0954c05664638a` (2026-12-03), so upstream has not restored the transport there.

**Why it was disabled.** The #10285 reporter measured HTML 404 on the two paths and 401 on `/v1/video:batchAsyncGenerateVideoText` with the Antigravity bearer. A follow-up comment narrows the second finding: that host took a bearer minted by the Flow web session, not a Cloud Code OAuth token, and the billed submit was also reCAPTCHA-gated.

## 3. Historical REST surface (third-party captures)

Source: GFLOW `samples/captured/02_…`, `03_…`, `10_…`, `11_…` JSON (captures dated May 2026) and `samples/README.md`.

| Item | Observed shape |
| --- | --- |
| Submit | `POST https://aisandbox-pa.googleapis.com/v1/video:batchAsyncGenerateVideoText` |
| Poll | `POST …/v1/video:batchCheckAsyncVideoGenerationStatus` |
| Content type | `text/plain;charset=UTF-8` with a JSON body |
| Auth | Bearer access token of the `labs.google` web session (`src/gflow_cli/api/_flow_session.py:96`) |
| Submit body | `{ mediaGenerationContext: { batchId, audioFailurePreference }, clientContext: { projectId, tool: "PINHOLE", userPaygateTier, sessionId, recaptchaContext: { token, applicationType } }, requests: [{ aspectRatio, textInput: { structuredPrompt: { parts: [{ text }] } }, videoModelKey, metadata, seed }], useV2ModelConfig }` |
| Submit reply | `{ operations: [{ operation: { name }, sceneId, status }], remainingCredits, workflows[], media[] }` |
| Poll body | `{ media: [{ name, projectId }] }` |
| Poll states | `media[].mediaMetadata.mediaStatus.mediaGenerationStatus`: `MEDIA_GENERATION_STATUS_PENDING`, `…_ACTIVE`, `…_SUCCESSFUL`, `…_FAILED` (with `error.code`, `error.message`, `failureReasons[]`) |
| Model and aspect values | For example `veo_3_1_t2v_fast_portrait`, `VIDEO_ASPECT_RATIO_PORTRAIT` |

**This contradicts the pinned helpers.** The captured submit is neither a Veo `instances` body nor a Cloud Code envelope, and the poll reply has no `done` field. `parseFlowOperationResult` would report `done: false` on every captured reply, including success and failure. Do not reuse the dormant transforms for a transport.

**It is not a current target:**

- GFLOW records that `https://labs.google/fx/api/auth/session`, the source of that bearer, has answered HTTP 410 since 2026-10-22 (`KNOWN_ISSUES.md:1742`).
- F2A calls the AI Sandbox REST and Labs tRPC transports retired and makes them raise (`src/services/flow_current.py:1-5, 1005-1017`). Older REST methods remain in `flow_client.py` but are overridden, so reading that file alone is misleading.
- GFLOW's own comment says its two REST video constants have no consumers (`src/gflow_cli/api/routes.py:36-51`).
- Not established: whether any account cohort can still use this surface. GFLOW still mentions accounts served on `labs.google` (`docs/DIRECT_TRANSPORT.md:69`), and a captured README labels the bearer differently from the client code.

## 4. Current web surface (third-party, `flow.google.com`)

Sources: GFLOW `docs/FLOW_WIRE_RPCS.md`, `docs/DIRECT_TRANSPORT.md` and `src/gflow_cli/api/transports/direct_http/`; F2A `src/services/flow_current.py` and `src/services/flow_frontend.py:731-844`.

- **Endpoint:** `POST https://flow.google.com/_/AiSandboxAngularFrontend/data/batchexecute?rpcids=<id>&bl=<build>&f.sid=<id>…`, form-encoded `f.req` plus an XSRF token `at`. The reply is a `)]}'` framed envelope with positional JSON.
- **Credential:** signed-in Google web-session cookies, plus `at` and build metadata read from the Flow page. This is not an API key, not an OAuth token and not the Antigravity connection.
- **Billed submits:** also need a reCAPTCHA token minted by a real browser page. GFLOW keeps Chrome running for the token and the session even on its direct HTTP path.
- **Video RPC ids:** `YhhmEf` text-to-video, `eb1hJf` start-frame, `nprQif` start and end frame, `MZZa6b` reference images, `fZytfe` extend, `jwpduf` status, `as29s` result read, `maseQ` upload, `nzlxg` credits. These are Google's internal names and can change with any frontend build.
- **Status read (GFLOW):** `jwpduf` with `[null, null, [[workflowId]]]`. Status 6 submitted, 2 running, 3 done, 4 an empty stub for an unknown id; other values are treated as failure.
- **Result:** `as29s` returns a signed URL on `flow-content.google`.
- **Direct video coverage is narrow:** GFLOW measured only a few model, duration, resolution and aspect combinations and routes everything else through UI automation (`docs/DIRECT_TRANSPORT.md:51-62`).
- **Argument layouts** are positional, differ by model and are not reproduced here. They are not a stable schema.

No mapping from the three pinned local model ids to any wire model key was found. Both generations of the wire use other keys.

### Unmerged OmniRoute browser work

- PR18325 (open) adds a separate `googleflow-web` provider that drives the Flow UI with Playwright from stored Google cookies, writes rotated cookies back, reads credits with `nzlxg`, and returns a CDN URL. Video timeout is 600 s (`flowClient.ts:113`).
- [PR #16695](https://github.com/diegosouzapw/OmniRoute/pull/16695) (closed draft, images only) used an operator's attached browser. The maintainer deferred it in [issue #16660](https://github.com/diegosouzapw/OmniRoute/issues/16660) as unable to give gateway-grade reliability.

Neither is merged, pinned or approved here. Local triage already marks #18325 "maybe", high risk (`internal/docs/omniroute-open-prs-1073.md:46`).

## 5. Lifecycle contracts

| Concern | Pinned source | Third-party behaviour | Required fork policy for any future transport |
| --- | --- | --- | --- |
| Redirects | No requests | GFLOW's direct client disables redirects and ignores proxy and netrc env (`direct_http/_gateway.py:295-301`) | Fixed origin; refuse redirects on every credentialed call |
| Download | None | GFLOW fetches without cookies or redirects from an allowlist (`_video.py:331-376`) that includes broad `google.com` and `googleapis.com` suffixes (`_ui_common.py:120-130`) | Never send session credentials to the artifact host; use a narrower host list |
| Cancellation | No signal | No upstream cancel call was found in the files read | Abort stops local waiting only; do not promise upstream cancellation or no charge |
| Deadlines | None | GFLOW: 10 s connect, 120 s request, 5 s poll interval, 600 s video budget. F2A defaults: 3 s interval, 1500 s video timeout | Bounded submit, poll, download and body size |
| Owner | Borrows the `antigravity` row | One browser profile per account; PR18325 persists rotated cookies | Its own connection kind and selected connection; one owner per job from submit to download; never borrow Antigravity |
| Quota | None | Credits balance (`nzlxg`, and in the submit reply); refusals such as `PUBLIC_ERROR_UNUSUAL_ACTIVITY` and content failures such as `PUBLIC_ERROR_IP_INPUT_IMAGE`. No reset time or rate rule is proved | Do not infer a quota class or reset; a content refusal must not cool an account |
| Replay | Nothing submitted | GFLOW stops on an uncertain outcome but resends once after a specific not-billed refusal (`docs/DIRECT_TRANSPORT.md:71-87`). F2A retries and can switch accounts | One submit, no retry, no account failover once any byte may have left; record an accepted job |
| Concurrency | None | GFLOW caps direct submits at 4 in flight (`submit_policy.py:33`) | No proved provider limit |
| Cache | None | GFLOW drops its page token after a refused submit. PR18325 caches credits for 1 hour under the first 80 characters of the cookie input (`services/usage/googleflow.ts:189-196`) | Key any cache by connection identity, never by a credential prefix; never cache submits |

The fork policy column is a proposal from local conventions. It is not upstream behaviour.

### Boundary on anti-bot controls

The third-party working paths depend on obtaining anti-bot tokens by automation. Some also add browser-detection suppression (PR18325 `browserLease.ts:36`), fresh browsers after a refusal (GFLOW), or third-party CAPTCHA-solving services (F2A `README.md`). DurinDoor must not port CAPTCHA solving, detection suppression, fingerprint or user-agent spoofing, relaunch-to-get-past-refusal logic or account rotation around refusals. This report intentionally gives no recipe for them. Whether an operator-attended browser provider is acceptable at all is an owner policy and terms-of-service decision, not an implementation detail.

## 6. Not the public Veo APIs

Vertex AI Veo (`vertex` / `vx`, wired at `open-sse/handlers/videoProviders/index.js:39-40`) and the Gemini API Veo models are separate products with their own credentials, billing, model ids and operation API. Flow spends a consumer account's Flow credits. Do not alias `googleflow` or `flow` to either, and do not treat Vertex success as Flow evidence. OmniRoute #10639 cites <https://ai.google.dev/gemini-api/docs/veo> for the official path; that page was not fetched here.

## 7. Local integration seams at the exact base

**Staged, unwired:** `open-sse/services/providerParity/native-googleflow-video/` (`config.js`, `contract.js`, `adapter.js`, `index.js`, `registration.json`). No production module imports it. `internal/docs/port-reports/native-googleflow-video.md` describes it.

**Wired state:** no `googleflow` or `flow` registry row, alias, media entry or video adapter.

- `open-sse/handlers/videoProviders/index.js:29`: adapter map has neither id.
- `open-sse/handlers/videoGenerationCore.js:10`: `supportsVideoGeneration` is therefore false.
- `src/sse/handlers/video.js:162-166`: the model-resolution and endpoint-support checks run before the credential lookup.
- `tests/unit/register-native-02-original-contract.test.js:304-311, 800-808` pins both ids as unregistered and refused with a 4xx, no network call and no usage. `tests/unit/native-googleflow-video.test.js` pins the staged state.
- `docs/providers/api-key-providers.mdx:262` tells users Google Flow is unavailable. `internal/docs/port-reports/provider-native-capabilities-1127.md:46, 330` marks it disabled and outside active gaps.
- No local `flow.google.com` video transport exists. The unrelated Google `batchexecute` use in `open-sse/handlers/ttsProviders/googleTts.js` is anonymous Translate TTS and is not a Flow client.

**Equivalence:** the capability matches the pinned source (no video generation). The diagnostic differs on purpose: the source answers 501 with a reason after an Antigravity credential lookup; DurinDoor answers a 4xx as for any provider it does not serve. Registering a 501-only provider is not recommended.

**Stale wording in the staged bundle:** `config.js` and `registration.json` quote the source's description of the REST batch path as the one reported to work. Sections 3 and 4 supersede that as current evidence. The comments are accurate as quotations of the pin and need no behaviour change.

## 8. Demonstrated unknowns

1. No official or approved Flow API, endpoint, schema or machine credential.
2. Whether any server-side flow without a live browser can submit video. The sources examined say it cannot.
3. Whether the historical REST surface still serves any account.
4. Whether the third-party `batchexecute` shapes are accepted now, for which account tiers and regions, and how long they last across frontend builds. They are not proved by a capture of ours.
5. Wire model keys for the three pinned local ids, and supported duration, resolution, aspect and count per model.
6. Provider idempotency, the charging point, refunds, upstream cancellation, rate limits and credit reset.
7. Session cookie lifetime and rotation, signed URL lifetime and the full set of artifact hosts.
8. Whether Google's account terms permit this automated, gateway-mediated use.

## 9. CODE successor

**None.** The source-equivalent state is already in place, so there is no source, test or doc write set to prepare, and no source-writing ACK is requested.

Reopening needs all of these inputs first:

1. An owner decision that an operator-attended, browser-session provider is in scope under the boundary in section 5, with the terms-of-service question answered.
2. An approved, pinned reference with a stated license and commit that satisfies that boundary. GFLOW, F2A and PR18325 are not approved by being cited here.
3. Separately authorized live captures from a disposable Flow account for one text-to-video model: submit, status, result read, download, refusal and insufficient credits.
4. A connection design for the session credential and browser ownership, agreed with the auth owner. Antigravity connections stay unchanged.

Only then can a bounded unit be scoped. It would replace the dormant transforms, not extend them, and would also have to touch registry, video dispatch, auth and accounting seams owned elsewhere.

## 10. Compatibility, acceptance and conflicts

- **Public compatibility:** `googleflow/*` and `flow/*` stay unavailable and unlisted. `/v1/video/generations` and `/v1/videos` behaviour, existing Google OAuth connections and the `vertex` provider are unchanged.
- **Acceptance of this unit:** research only. It does not satisfy a Google Flow feature, a live qualification or an activation.
- **Owner conflicts:** a future unit would overlap the Antigravity and Google sign-in owners (credential), video dispatch and accepted-job accounting, the registry and catalog, and the browser-provider work tracked for OmniRoute PR triage. #2034 keeps the staged bundle closed through `register-native-02-original-contract`.
