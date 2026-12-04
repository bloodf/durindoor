# Bedrock model discovery (#2034)

Lists the text foundation models and system-defined inference profiles one Bedrock connection
can see, through the AWS control plane. Ported from OmniRoute; provenance, operations and
credential modes are in [manifest.json](manifest.json).

## Activation

Descriptive discovery is public. Invocation is not.

| Manifest field | Caller | What it does |
| --- | --- | --- |
| `publicImports` | `fetchConnectionModels` (`GET /api/providers/[id]/models`) | Calls `discoverBedrockModels` with the stored connection, its resolved proxy route and the request signal. Returns the helper's rows with `source: "provider_api"`, and maps a `BedrockDiscoveryError` to its own message, status and code. |
| `readinessGates` | `canDiscoverModels` (`GET /api/providers` flag) | Says whether the helper would accept the connection. It checks the credential mode and, for a profile, a direct route. It never calls the helper, the network or the profile resolver. |

Rows only describe what the account can see. `registryEntries` stays empty and
`invocationActivation` stays `none`: discovery adds nothing to the executable model registry,
sends no billable request and does not retry on another account. `publicRegistrationAndPromotion`
(auth native14) now covers only invocation, registry entries and Bedrock-specific UI.

The comment at the top of `index.js` still calls the module private. That file belongs to the
helper and is outside this change. The manifest is the authority on who calls the module.

## Contract kept by the callers

- API key: bearer only. Static keys: SigV4 only, with the session token taken from the
  encrypted top-level field. Profile: resolved by `fromIni` only on a direct route.
- A profile behind a relay, a strict proxy or an environment proxy is refused before any
  request or profile resolution, by both the gate and the dispatcher.
- Pagination stops after 10 pages or on a repeated token. The body read is capped. The caller's
  abort and the discovery deadline both stop the request.

## Tests

`tests/unit/bedrock-sigv4-discovery-2034.test.js` reads this manifest. For each declared public
import it runs the real caller against a mocked transport and checks that the caller reaches the
helper, returns its rows and maps its errors. For each readiness gate it checks that the gate
agrees with the dispatcher for every credential mode and refused route, and that it never calls
the helper. A declared import that stops reaching the helper, or a gate that starts calling it,
fails those tests. The tests cannot find an undeclared caller; declare a new one here when it lands.
