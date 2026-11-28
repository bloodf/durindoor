# #2034: recovered native modules, HTTP 503 accounting census

Refs #2034 and #2689. This is a source-only audit. No product code, tests or registrations were changed, and no test, install or live call was run.

## Scope

The audit covers the eleven recovered modules that were not yet reviewed for this pattern. The confirmed staged defect was found in Gladia, Rev AI, Soniox, NanoGPT audio and Hyperbolic TTS. In those modules, a 503 on the billable submit came back as an ordinary availability failure with no `acceptedJob`, while a 500 on the same submit carried unknown accepted work. Fixes for those five are already owned elsewhere. Deepgram, Fish, HuggingFace and Mistral are already correct. None of them are covered here.

Snapshots:

- Native snapshot: launch HEAD `17b22fd7793`.
- Frozen #2729 head `0a10696601df4550d7b7582a83ddf3d3c82434e9`, for the three staged embeddings (CLOVA Studio, Mixedbread, NanoGPT). It is not modified here. `git diff HEAD 0a10696601d -- open-sse/services/providerParity/native-{clova-studio,mixedbread,nanogpt}-embedding` is empty, so every line reference below holds for both snapshots. At the frozen head, `embeddingsCore.js` has no `adapter.embed` hook and `src/sse/handlers/embeddings.js` has no `recordAccepted` or `onAccountFailure`. That makes no difference to these three modules, which are not registered on either snapshot.

Search was limited to the eleven module directories and their direct callers: `open-sse/handlers/{embeddingProviders,videoProviders,imageProviders}/index.js`, `open-sse/handlers/{embeddingsCore,rerankCore}.js`, `src/sse/handlers/{embeddings,rerank,video,imageGeneration}.js` and `src/sse/handlers/media/pipeline.js`. No computed or dynamic loader in those registries or handlers points at `services/providerParity`. The only `import()` calls are for `dataDir`, the batch handlers, proxy agents and `sseFrames`. So a module that no registry imports is labelled staged.

## Reachability

| Module | Registered importer at HEAD | Label |
| --- | --- | --- |
| native-deepinfra-embedding-rerank | `embeddingsCore.js:13,67` and `rerankCore.js:9,56` call `handleDeepinfraNative`; `embeddingProviders/index.js:10,30` maps `deepinfra` | registered (`/v1/embeddings`, `/v1/rerank`) |
| native-deapi-embedding | `embeddingProviders/index.js:11,32` maps `deapi`; `embeddingsCore.js:81` calls `embed` | registered (`/v1/embeddings`) |
| native-novita-video | `videoProviders/index.js:21,57` maps `novita` | registered (`/v1/video/generations`) |
| native-runwayml-video | `videoProviders/index.js:17,48-49` maps `runwayml` and `runway` | registered (`/v1/video/generations`) |
| native-clova-studio-embedding, native-mixedbread-embedding, native-nanogpt-embedding | none (the `index.js` header of each says "Nothing in production imports this module yet") | staged |
| native-hyperbolic-image, native-nanogpt-image, native-nebius-image | none in `imageProviders/index.js` | staged |
| native-minimax-video | none in `videoProviders/index.js` (`imageProviders/index.js:17` imports a separate `./minimax.js` image adapter) | staged |

The generic OpenAI-compatible embedding rows `nebius` and `nan` (`embeddingProviders/index.js:16-17`) are separate providers that do not use these modules. `nan` is the NaN provider, not NanoGPT.

## Outer layers that read `acceptedJob`

- `/v1/embeddings` and `/v1/rerank`: `runMediaAccounts` (`pipeline.js:126` then `:131`) marks the selected account unavailable first, then calls `onAccountFailure` (`embeddings.js:180`, `rerank.js:200`). A result that carries `acceptedJob` is recorded once on that connection, gets `x-durindoor-accepted-job`, and ends the account loop. `rerank.js:178` skips the 401/403 refresh retry for `deepinfra` (`NATIVE_RERANK_PROVIDERS`, `:23`). The no-auth branch at `rerank.js:126-139` does not record `acceptedJob`. It is not reached for DeepInfra, because the DeepInfra executor is not `noAuth`.
- `/v1/video/generations`: `video.js:238` records `acceptedJob` and returns a final response. `canTryNextVideoAccount` (`:99`) allows another account only when the result has `preSubmitFailure` and no `acceptedJob`.
- Staged image modules (for the planned route): `imageGeneration.js:279-281` `onAccountFailure` records `acceptedJob` and stops.
- None of these layers adds `acceptedJob` itself. Each one only passes on what the adapter returns. So the adapter result is what decides the outcome, and that is what the table checks.

## Census

Abbreviations: SU = `acceptedJob` with `jobState: "submit-unknown"` and unknown cost; RA = Retry-After.

| Provider | Modality | 503 file:line | Entry point → 503 result | Outer marker | Free path (503 handling) | Replay candidate | Production reachability | Evidence class | Next unit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLOVA Studio | embedding | `native-clova-studio-embedding/http.js:117-122`, caller `adapter.js:160-162` | `embed` → 502 + SU. Fan-out position k>0: SU with `completedInputs`/`requestedInputs` (`http.js:33-36`). RA dropped; 503 becomes 502 | none needed (adapter supplies it); planned `embeddings.js:180` | none (single billable POST per input) | no | staged on HEAD and on frozen #2729 head | source fact; existing case `tests/unit/native-clova-studio-embedding.test.js:363` asserts 503 → SU, 1 call | none for 503. Optional: status/RA preservation, see Observations |
| Mixedbread | embedding | `native-mixedbread-embedding/http.js:109-114`, caller `adapter.js:140` | `embed` → 502 + SU; RA dropped | adapter; planned `embeddings.js:180` | none | no | staged on HEAD and on frozen #2729 head | source fact; existing case at test line 373 | none |
| NanoGPT | embedding | `native-nanogpt-embedding/http.js:109-114`, caller `adapter.js:140` | `embed` → 502 + SU; RA dropped | adapter; planned `embeddings.js:180` | none | no | staged on HEAD and on frozen #2729 head | source fact; existing case at test line 344 | none |
| deAPI | embedding | `native-deapi-embedding/http.js:109-114`, caller `adapter.js:140` | `embed` → 502 + SU; RA dropped | adapter; `embeddingsCore.js:81-84` → `embeddings.js:180` | none | no | registered `/v1/embeddings` (`embeddingProviders/index.js:32`) | source fact; existing case at test line 306 (adapter only) | optional route lock-in mock (below) |
| DeepInfra | embedding + rerank | `native-deepinfra-embedding-rerank/service.js:76` | `handleDeepinfraNative` → 502 + `acceptedJob` (`state` `submit-unknown`, `connectionId` in meta, `:21-26`). A failing 503 body read is caught at `:83-87`, `response.ok` is false, so it stays SU. RA dropped | adapter; `embeddings.js:180`, `rerank.js:200` | GET `/models` discovery (`:116-117`, `kind: "discovery"`): a 503 there is a plain error with no `acceptedJob` (`:44`), which is correct for a free read | no | registered `/v1/embeddings` and `/v1/rerank` | source fact; adapter suite tests 500 only (`native-deepinfra-embedding-rerank.test.js:88-93`), no 503 case | add 503 to the existing 5xx mock (below) |
| Hyperbolic | image | `native-hyperbolic-image/image.js:143-145`, caller `:223` | `generate` → 502 + SU; RA dropped | adapter; planned `imageGeneration.js:279` | none (single POST) | no | staged | source fact; `native-hyperbolic-image.test.js:291` covers `[500, 503]` | none |
| NanoGPT | image | `native-nanogpt-image/image.js:182-183`, caller `:262` | `generate` → 502 + SU | adapter; planned `imageGeneration.js:279` | `discoverNanoGptModels` GET (`http.js:103-139`) returns `{ ok:false, status:503 }`, which is correct for a free read | no | staged | source fact; test line 236 covers `[500, 502, 503]` | none |
| Nebius | image | `native-nebius-image/image.js:184-185`; fallback gate `:266` with `config.js:44-46` | `generate` → primary 503 is not in `NEBIUS_FALLBACK_STATUSES` `[404, 410]`, so the loop breaks (`:272`) → `refusedAnswer` (`:274`) → 502 + SU. A fallback-host 503 after a primary 404/410 is also SU | adapter; planned `imageGeneration.js:279` | fallback host is tried only after 404/410; the source's 502/503 host replay was removed on purpose | no | staged | source fact; test line 235 covers `[502, 503]` with no fallback send | none |
| Novita | video | submit `native-novita-video/http.js:158-162`, caller `job.js:168-170`; poll `job.js:89-101` | submit 503 → 502 + SU (body read bounded, failure caught `http.js:150-156`). Poll 503 on a known `task_id`: retried up to 5 times (`config.js:63`), RA honoured up to 30 s; once retries or the deadline run out it throws `unknownOutcome` → caught at `job.js:180-189` → `acceptedJob` `accepted` | adapter; `video.js:238` | poll GET is free; it is retried and never resubmits | no | registered `/v1/video/generations` | source fact; tests cover poll 503 (`native-novita-video.test.js:278`) and submit 500/502, but not submit 503 | add 503 to the submit-refusal mock (below) |
| MiniMax | video | submit `native-minimax-video/http.js:182-201` (`status < 500` gate at `:191`), caller `job.js:194-196`; poll `job.js:89-96`; HTTP 200 `base_resp` `job.js:201-207` | submit 503 skips `minimaxRefusal` → 502 + SU. Poll and file-lookup 503: retried up to 5 times, then `unknownOutcome` → `acceptedJob` `accepted` with `jobId` (`job.js:226-228`). HTTP 200 code 1002 is mapped to 429 before acceptance (`config.js:80`), and an unmapped code is SU (`job.js:206`) | adapter; planned `video.js:238` | query and file GETs are free and retried | no | staged | source fact; tests cover poll 503 (line 338) and submit 500/502 (lines 294, 412), but not submit 503 | optional 503 case if registration is planned |
| Runway | video | `native-runwayml-video/index.js:92-95`, gate `:94`, marker `:132` | `generate`: `mayBill` is set before the submit (`:107`) and cleared only for a submit 4xx (`:94`) or a proven-unsent connect error (`:109`). Submit 503 → 502 + `acceptedJob` `outcome-unknown`. A task-poll 503 also keeps `mayBill` and ends with `acceptedJob`. RA dropped | adapter; `video.js:238` | `/tasks/{id}` GET is free and not retried (it ends the job as outcome-unknown) | no | registered `/v1/video/generations` | source fact; `native-runwayml-video.test.js:38-42` covers 500 only | add 503 to the existing status mock (below) |

## Findings

- **No module repeats the confirmed defect.** None of the eleven modules has a 503-specific branch on the billable submit. Each one sends every status of 500 or above through the same uncertain path (`status >= 500`, or for MiniMax `status < 500` → refusal and anything else → SU), and that path attaches `acceptedJob`. The route layers then stop the request on the selected account.
- **Accepted work and unsent sends are told apart.** A send counts as unsent only when an explicit connect-phase code or a pre-send abort proves it: `provenUnsent` in each module, `service.js:11` for DeepInfra and `index.js:19-21` for Runway. A submit 503 counts as a received answer, never as an unsent send. A 503 on a status poll for a known task id is retried as a free read, and once the retries run out it still ends as accepted work. The `jobFailed` exits (Novita `job.js:189`, MiniMax `job.js:225`) apply only when the vendor reports the task as failed. That path is not reached from a 503.
- **No billing guarantee is claimed.** No primary vendor source was consulted for these eleven providers. Treating a 503 as uncertain work rests on source code alone. It does not mean any vendor bills or does not bill a 503.

## Observations (not gaps in the 503 replay sense)

1. **Status and Retry-After.** Every module except the Novita and MiniMax poll retries rewrites a 5xx to 502 and drops Retry-After, so `markAccountUnavailable` (`pipeline.js:126`) sees 502 with no reset for a submit 503. The fixed Hyperbolic TTS adapter kept 503 and a bounded Retry-After. This changes account-health inputs only, not replay. If the parent wants the two consistent, each module needs its own change and its own decision; this audit does not propose one.
2. **Runway task failure.** A `FAILED`/`CANCELLED` task (`index.js:125`) keeps `mayBill` and is recorded as unknown accepted work. Novita and MiniMax treat a vendor-reported failure as an ordinary failure. This is the conservative side and is noted only.
3. **Test coverage.** No explicit submit-503 case was found in the DeepInfra, Runway, Novita or MiniMax adapter suites. Their 5xx cases use 500 or 502. The source path is the same branch, but no case for 503 was found.

## Proposed narrow mocks (not run)

These are confirmation locks, not reproductions of a defect, because no defect was found. Each queues a second answer behind the first, so a resend would show up.

- **DeepInfra (registered):** in `native-deepinfra-embedding-rerank.test.js:88`, add 503 to the status list for both `kind: "embedding"` and `kind: "rerank"`. Expect status 502, `acceptedJob.meta.jobState === "submit-unknown"`, one fetch call, and no body text. At route level, two DeepInfra connections: the first answers 503, the second answers 200. Expect one physical send, an accepted-job usage row on the first connection, the `x-durindoor-accepted-job` header, and no send on the second.
- **deAPI (registered):** the same two-connection `/v1/embeddings` mock through `embeddingsCore.js:81` and `embeddings.js:180`.
- **Novita and Runway (registered):** a submit 503 with `Retry-After: 5`. Expect 502 + `acceptedJob`, exactly one POST and no poll GET. At route level on `/v1/video/generations`, expect one send, a final response with the accepted-job header, and no second connection tried.
- **MiniMax (staged):** in `native-minimax-video.test.js:412`, add `refused(1000, 503)` and expect SU and one POST.
- **Staged embeddings and images:** already covered by existing adapter cases (lines listed above). No new mock is proposed.

## Next units (for the parent to decide)

- No fix unit is proposed for any of the eleven modules.
- Optional: test-only lock-in for DeepInfra, deAPI, Novita and Runway submit 503, in their existing suites or one new `*-2034` suite.
- Optional, needs a decision: whether 5xx results should keep the upstream 503 and a bounded Retry-After for account health (observation 1).

## Limits

This report is source reading only. It makes no runtime, charge or double-billing claim. No test, Vitest discovery, install, live provider, credential, `~/.9router` data or production setting was used. It is not a gate pass, readiness or live acceptance claim.
