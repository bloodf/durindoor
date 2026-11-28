# ChatGPT Web raw image sources and download URLs (#5324, #2034)

Prepared integration base: `f3a10f2b4b0c22c2c17566982668d80841af4e08`.
Implementation head: the commit containing this report (the handoff records its literal SHA).
Native orchestrator root lint, typecheck and related checks must run once on that committed head;
this worker ran only the focused evidence below, not a duplicate broad gate.

## Frozen source

Source: `decolua/9router`, base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`,
head `318edf79ada0bc4b687a17a7b049a746980aca2d`.
Read the full cached three-file diff, and fetched/read the pinned files without changing refs or intake.
The local Git object database did not contain the upstream commits. Pinned raw GitHub downloads
were verified against the old/new blob IDs in the exact diff:

| Upstream file | Base blob | Head blob |
| --- | --- | --- |
| `open-sse/executors/chatgpt-web/imageGen.js` | `dfc1eddd71fe27940025975579faf5ba1c33e5bd` | `df0d0646803662ca1815f5b91b233727c4970b30` |
| `open-sse/executors/chatgpt-web/imageGenHttp.js` | `5ff2c1a4809ae34afab245f919b15dd53a0687d0` | `c9e8810be0bf8fffadd112da426e41fe0053c063` |
| `tests/unit/chatgpt-web-image-gen.test.js` | absent | `d4503cdd2ab07dd6b52e4e066d363c9fa22d86e6` |

Cached diff: `5324-318edf79ada0bc4b687a17a7b049a746980aca2d.diff` in the frozen packet's `diffs/`.
Verified SHA256: `907e526e4000a0d7334de7957bc0aa36578d8f98fc7f153ef71cbb705f70b85a`.

## Adaptation and boundaries

The split helpers now recognize raw `file-` IDs with 16 or more permitted characters and
`file_00000000` plus exactly 24 lowercase hex characters in assistant/tool image context.
Structured pointers retain their upload-placeholder exclusion. Ordinary assistant text and
user messages cannot trigger raw-ID downloads. SSE, WebSocket and conversation mapping paths
share recognition. Confirmed async image waits also accept the upstream attachment-only
conversation document's `attachments[].download_url`; decoded JSON handles URL escaping.
Repeated assets retain request-local deduplication. Message IDs and cache owner context are preserved.

Direct URLs bypass file-ID lookup and enter the existing binary/cache path. That path now
rejects unsupported origins, non-HTTPS, URL credentials, nondefault ports and fragments.
The supported host set is HTTPS `chatgpt.com` and its existing subdomain credential scope,
plus the fixed `files.oaiusercontent.com` CDN. CDN requests carry no bearer, cookie, account,
device or session headers. The shared TLS same-origin redirect guard is explicitly enabled
for anonymous CDN requests too. No global retry behavior or transport boundary was changed.

The download helper preserves selected TLS egress, abort signal, 60-second timeout, request-local
resolution cache and 8 MiB decoded/cache limit. It checks declared length and encoded body size
before decoding and requires a matching raster MIME (PNG/JPEG/WebP/GIF/AVIF). Errors log only
fixed messages/statuses, never signed URLs, response snippets or transport exception text.
A failed download returns no cache URL, so the existing public flow marks known unresolved
images rather than generating an image again or fabricating usage.

Only four owned `image*.js` helpers, the new exact test and this report changed. The three
old suites remain byte-for-byte unchanged. Session, conversation, auth, client, handler,
registry, generated indices, public guides and all other held boundaries were untouched.

## Repro and evidence

Dependencies were installed frozen at root, `cli/` and `tests/`. The first invocation could
not collect because Vitest was missing. A subsequent fixture attempt used the wrong proxy
option shape and failed before generation; that was corrected, not credited as a repro.
A long intermediate attempt was interrupted; per-request fixture deadlines were then bounded.

Before any runtime edits, the corrected fixture run exited 1 at the prepared base:
`/tmp/5324-red-0lqhvw9x/output.log` (31 assertions, 17 failures, all three controls passing).
The substantive recognition repros were both raw-ID variants, attachment-only URL and multiple
assets: literal `AssertionError: expected [] to have a length of 1 but got +0` (multiple: 3).
The initial negative-test counts also included a fixture mistake: conversation JSON GETs use
`byteResponse` too. Final assertions identify image GETs by image `Accept`, so they test the
actual CDN request. No old suite or runtime expectation was weakened to correct that fixture.

Final exact command, executed from `tests/` with every selector checked for existence first:

```sh
node node_modules/vitest/vitest.mjs run \
  unit/chatgpt-web-raw-download-5324.test.js \
  unit/port-5324-chatgpt-upload-placeholder.test.js \
  unit/chatgpt-web-http-image-cache.test.js \
  unit/chatgpt-web-http-async-image-ws-shapes-7357.test.js \
  --maxWorkers=2
```

The runner uses `subprocess.run(..., timeout=300)` and an explicit environment containing only
PATH, CI, LANG, and private temporary HOME, DATA_DIR, XDG_CACHE_HOME and TMPDIR directories.
Provider/publisher credentials are not inherited. Configured per-file isolation remains enabled.
No selector is omitted and an empty collection is not accepted. Final result is recorded below.

The new test exercises the real public `ChatGptWebHttpExecutor.execute` with the existing TLS
override fixture interface and closed WebSocket/global-fetch stubs. It verifies actual cache
bytes, both raw forms, attachment-only direct URLs without file lookup, duplicate/multiple assets,
owner context, placeholder/user/ordinary-assistant negatives, credential stripping, selected proxy,
403 without direct fallback, redirects, oversized/nonimage/network/cancel failures, one generation
POST and no generated-output token usage after failed retrieval. The old controls independently
cover placeholder waits, cache behavior, plural WebSocket frames and newest mapping recovery.

## Limits

These are closed protocol tests, not live browser/account acceptance. Browser challenge/consent
choices, image history, model/account selection and billing paths are unchanged. Real acceptance
is deferred to the owner phase. No browser/server/e2e/build/Docker/full suite/live-provider run occurred.
The shared TLS transport buffers replies: the size checks bound decoding/cache allocation, not
streamed wire bytes. MIME validation does not constitute full image decoding. CDN signed URL
formats outside the fixed supported host fail closed. Source-only browser credential changes
and broad upstream regex scraping were deliberately not copied. No baseline entries or skips added.

Final focused evidence: `/tmp/5324-final-7fl3jco0/output.log`, exit 0,
**4 files / 34 tests passed**, 3.31 seconds. New suite: 24 tests; old controls: 3 + 5 + 2.
The existence guards and empty-baseline guard passed. `git diff --check` passed.
Control SHA256 values, checked against prepared HEAD bytes before the final run:

- placeholder: `dd9aa7dbe827d18ca02f575c00a14bc1e1ec51f1d3404584564666b24ed5a99f`
- cache: `a854d8f4e13b0ebb7ca411090d1edec0d4ac664cd677269ee3fa6fe2b480f851`
- async/WebSocket: `dbee2679382d2d2e5a8c1b8e31a0fac1fa15956aa90739e19457c1219f9d9042`

Gate correction after implementation head `6d329fff6142e21c6cbd5ff1bcbaee850738cb8d`:
the native gate rejected the inline runtime `typeof` predicate in `image-wait.js`.
Reused its existing imported `isString` helper; recognition behavior is unchanged.
`node scripts/check-anti-slop.mjs` now exits 0 (0 diagnostics across 3760 files).
The same exact four-file focused command above exits 0 again (34/34 tests, 2.96s),
with existence guards, private environment, two workers and 300-second ceilings.
Evidence: `/tmp/5324-gate-fix-_y6x9het/anti-slop.log` and `focused.log`.
