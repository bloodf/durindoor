# #2034 CodeBuddy Intl conversation-message identity (#5132)

Implementation record for the bounded `#5132` port. The international gateway follows one
conversation message per request and expects its own message id; the shared executor aliased
the conversation-message id to the request id. This port adds a provider-local override for
that single wire field and keeps every other identity contract as it was.

## Pinned source

| Field | Value |
| --- | --- |
| Project | `decolua/9router` |
| Exact base | `f39d8f07481ae8518e93175f0ecaaafa61573c6c` |
| Exact head | `7e6c7aec28390af0e1c905f33865898501051237` |
| Pinned file | `open-sse/executors/codebuddy-intl.js` |
| Cached diff | `.orq/orders/frozen-auth-packet-20261128/diffs/5132-7e6c7aec28390af0e1c905f33865898501051237.diff` |
| Cached diff SHA-256 | `918f9317e6f5b9b81202d0cec4ea3e278cec00ebaed4751bad430e5746286468` (5200 bytes, matches the packet SHA-256) |
| Local baseline | `5342aa2bcf7` (native WorkBuddy contract, preserved unchanged) |

The cached comparison bytes were verified against the packet SHA-256 before the port. No new
source intake: the implementation is derived from this pinned comparison and the local
`#5342` WorkBuddy contract only.

## Implementation

`open-sse/executors/codebuddy-intl.js` is the only production file changed. `buildHeaders()`
runs the shared header build and the shared CodeBuddy header helper unchanged, then replaces
one field:

```js
headers["X-Conversation-Message-ID"] = randomUUID();
```

- The conversation-message id becomes a fresh uuid per dispatch, distinct from the request id.
- `X-Request-ID`, `X-Conversation-Request-ID` and `X-Root-Request-ID` keep their shared
  relationship (`open-sse/executors/default.js:324-330`, `open-sse/executors/codebuddy-auth.js:62`).
- `X-Conversation-ID` keeps the account/session derivation, and a request without a session
  still gets a fresh conversation (`open-sse/executors/codebuddy-auth.js:63-68`).
- `open-sse/executors/default.js` and the shared CodeBuddy helpers are not rewritten, so the
  China gateway and the WorkBuddy gateway keep the shared request/message alias.

The contract is documented in JSDoc on the class and on `buildHeaders()`.

## Deliberately not ported

- The frozen diff seeds `X-Conversation-ID` from the connection alone. Connection-only
  bucketing is excluded, so the Intl conversation stays scoped to the account/session pair.
- No shared-helper or `Default.js` rewrite, and no raw client-hint identity.

## Preserved contracts

The `#5342` API-key / WorkBuddy, OAuth, mixed-credential, regional, config-probe and proxy
contracts are unchanged; only the Intl conversation-message wire field differs. The China and
WorkBuddy gateways are byte-for-byte unchanged on the wire.

## Fixtures

- `tests/unit/codebuddy-intl-identity-5132.test.js` (new, exact fixture for this unit): over
  the real executors, two turns x two sessions x two accounts. It asserts one conversation per
  account/session pair, distinct conversations across pairs, a fresh conversation without a
  session, fresh and mutually distinct request/message uuids per dispatch, the retained
  request/root-request relationship, and the unchanged apikey/oauth/mixed identity, channel,
  proxy, body and SSE behavior. The file was run red before the override existed: four
  assertions failed on the aliased message id.
- `tests/unit/port-omni-20228-codebuddy-conversation-headers.test.js`: the Intl
  message-equals-request expectation migrated to a strict `not.toBe`. The China expectation and
  every other case are retained.
- `tests/unit/codebuddy-channel-verification-5032.test.js`: the same Intl
  message-equals-request expectation migrated to a strict `not.toBe` for the same reason — the
  shared channel-verification fixture asserts both providers. The China expectation and every
  other case are retained, and no case was deleted or weakened.

## Evidence

The parent plan unit `separate-codebuddy-intl-message-id-5132` evidence command was run
literally: private `HOME`/`DATA_DIR`/`TMPDIR`/`XDG_CACHE_HOME`, six existence guards, the six
named suites, `--maxWorkers=2` and a 300 s ceiling. All six suites passed with no provider
request. Root lint (`pnpm run lint`), the anti-slop gate, the scoped eslint over the changed
files, the docs check, the agent-index check and the registry-index check passed.

`pnpm run check:provider-catalog` reports pre-existing drift in `docs/providers/catalog.mdx`.
It reproduces on the unmodified tree at the same head, no registry or catalog file was touched
by this port, and catalog changes are out of scope here.

## Limits

No live provider request was made; account-only live checks stay waived. This records the
pinned wire shape, not an observed upstream rejection.
