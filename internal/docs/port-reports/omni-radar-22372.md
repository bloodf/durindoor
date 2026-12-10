# OmniRoute #22372 Provider Radar Dispositions

Upstream source: `cheaper-inference/OmniRoute` commit `b41111a9004aad1e57fc8abbd48607df2cab3b15` (7 OpenAI-compatible registry entries).
Local base: `c65f84b55a9ac81c1e917c5d4485884e5b499638`.

## Summary

| Provider | Upstream Base URL | Unauthenticated `/models` Probe | Disposition |
| --- | --- | --- | --- |
| `apimart` | `https://api.apimart.ai/v1/chat/completions` | HTTP 401 (`invalid API key`) | Landed in PR #2939 |
| `crazyrouter` | `https://api.crazyrouter.com/v1/chat/completions` | HTTP 401 | Landed in PR #2939 |
| `siliconflow-cn` | `https://api.siliconflow.cn/v1/chat/completions` | HTTP 401 (`Token is invalid.`) | Landed in PR #2939 |
| `amux` | `https://gateway.amux.ai/v1/chat/completions` | HTTP 200 (public catalog, 116 models) | Landed on `port/amux-provider-radar-22372` |
| `dreamprompting` | `https://dreamprompting.com/api/v1/chat/completions` | HTTP 403 Cloudflare Error 1010 | Deferred / blocked |
| `netwrck` | `https://netwrck.com/v1/chat/completions` | HTTP 403 Cloudflare Error 1010 | Deferred / blocked |
| `rewind` | `https://api.rewind.ai/v1/chat/completions/` | HTTP 403 Cloudflare JS challenge | Deferred / blocked |

## Landed in PR #2939

- `apimart`, `crazyrouter`, and `siliconflow-cn` were landed in PR #2939 (`c65f84b55a9ac81c1e917c5d4485884e5b499638`).
- Each rejected unauthenticated `GET .../v1/models` with HTTP 401, so all three use `validateUrl: ".../v1/models"` with `quirks: { validationChatFallback: false }`, authenticated `modelsFetcher`, and `passthroughModels: true`.

## Amux AI (`amux`)

- Implemented in `open-sse/providers/registry/amux.js` on `port/amux-provider-radar-22372`, with derived outputs regenerated in `open-sse/providers/registry/index.js`, `open-sse/AGENT-INDEX.md`, and `docs/providers/catalog.mdx`.
- Public catalog security finding: `GET https://gateway.amux.ai/v1/models` returns HTTP 200 without credentials (116 models; no `auto` model present). Official Amux List Models documentation (`https://amux.ai/api-reference/models/list-models`) states that missing, invalid, expired, and disabled keys receive the full public catalog without an error and directs key verification to Verify Key (`GET https://gateway.amux.ai/v1/me`, documented at `https://amux.ai/api-reference/platform/me`).
- Read-only verification against `https://gateway.amux.ai/v1/me` confirmed HTTP 401 (`authentication`) when unauthenticated or when given a synthetic invalid `amux-` Bearer token, while unknown paths return HTTP 404 (`Not found`).
- Authentication contract: `amux.js` sets `validateUrl: "https://gateway.amux.ai/v1/me"` and `quirks: { validationChatFallback: false }`. Both `probeRegistryProvider` and `probeConnectionHealth` (including saved-proxy health checks) route only to `GET https://gateway.amux.ai/v1/me` with Bearer auth and `redirect: "manual"`, never accept public `/v1/models` HTTP 200 as credential proof, and never spend inference quota on a chat probe.
- Host pinning: chat dispatch (`DefaultExecutor.buildUrl`), key validation, proxy health probes, and `fetchConnectionModels` pin `https://gateway.amux.ai`, ignoring caller-supplied `providerSpecificData.baseUrl`.
- Keyless discovery guard: `fetchRegistryFetcherModels` and `canDiscoverModels` require a non-empty `apiKey` for required-key registry `modelsFetcher` providers (`amux`), returning HTTP 401 with zero outbound requests when `apiKey` is missing or whitespace-only, while preserving keyless discovery for `noAuth: true` and `authType: "optional"` / `"none"` providers (`registryAllowsKeylessCredential`, such as `kilo-gateway`, `naga-ac`, and `ovhcloud`).
- Offline tests in `tests/unit/omni-amux-connection-22372.test.js` verify registry metadata, chat dispatch with `stream` passthrough and host pinning, key validation status handling (`200`, `400`, `401`, `403`, `302`, `404`, `503`, network failure), saved-proxy health probing, model discovery, and keyless model-discovery rejection.
- Limitation: no live paid Amux API key acceptance check was executed; runtime behavior with a valid funded key is inferred from official API documentation and read-only HTTP 401 checks.

## Deferred / Blocked Tail Entries

No Cloudflare or anti-bot bypass was attempted, and no unverified endpoint assumptions were committed for the remaining three entries:

- `dreamprompting`: unauthenticated probe to `GET https://dreamprompting.com/api/v1/models` failed with HTTP 403 Cloudflare Error 1010 (`browser_signature_banned`, `access_denied`).
- `netwrck`: unauthenticated probe to `GET https://netwrck.com/v1/models` failed with HTTP 403 Cloudflare Error 1010 (`browser_signature_banned`, `access_denied`).
- `rewind`: unauthenticated probe to `GET https://api.rewind.ai/v1/models` failed with HTTP 403 Cloudflare JavaScript challenge (`Just a moment...`, `challenges.cloudflare.com`).
