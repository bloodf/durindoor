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
| Local baseline | `5342aa2bcf7` (native WorkBuddy contract, unchanged apart from the targeted Intl message field) |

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
  China gateway keeps the shared request/message alias. The international WorkBuddy mode is
  served by this executor, so it inherits the fresh conversation-message id as well.

The contract is documented in JSDoc on the class and on `buildHeaders()`.

## Deliberately not ported

- The frozen diff seeds `X-Conversation-ID` from the connection alone. Connection-only
  bucketing is excluded, so the Intl conversation stays scoped to the account/session pair.
- No shared-helper or `Default.js` rewrite, and no raw client-hint identity.

## Preserved contracts

The `#5342` API-key / WorkBuddy, OAuth, mixed-credential, regional, config-probe and proxy
contracts are unchanged; only the Intl conversation-message wire field differs. The China
gateway is byte-for-byte unchanged on the wire. The international WorkBuddy mode (pure API
key) is not: it carries the fresh conversation-message uuid instead of the shared request-id
alias, and every other field of that request — the `X-API-Key`, `X-User-Id`, `X-Product`,
`X-IDE-Type`/`X-IDE-Name`/`X-IDE-Version`, `X-Agent-Intent`/`X-Agent-Purpose`/`X-Agent-Type`/
`X-Agent-Runtime` headers, the `Authorization` and `User-Agent` values, the
request/root-request relationship and the account/session conversation derivation — is
unchanged.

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

## Decision 39 clarification

The sections above described the international WorkBuddy mode as keeping the shared
request/message alias and as byte-for-byte unchanged on the wire. That claim was false: the
international WorkBuddy mode is served by `CodeBuddyIntlExecutor`, so it receives the fresh
conversation-message uuid like every other international credential mode. Decision 39
(`#2034`) settles the mode question against the combined frozen `#5132` + `#5342` sources:
every international credential mode — OAuth, mixed credentials and the pure API-key
WorkBuddy mode — receives a fresh, distinct conversation-message uuid.

This clarification changed prose only. No runtime statement, import, branch, export or test
was touched: the override in `buildHeaders()` already applied to every credential mode, and
`tests/unit/codebuddy-intl-identity-5132.test.js` already asserted the pure API-key case
(`X-IDE-Type: WorkBuddy` together with a message id distinct from the request id).

Corrected here:

- `open-sse/executors/codebuddy-intl.js`: the class comment and the `buildHeaders()` JSDoc no
  longer claim that the WorkBuddy gateway keeps the shared alias.
- this report: the local-baseline note, the implementation note and the preserved-contracts
  note now separate the China gateway (alias retained, byte-for-byte unchanged on the wire)
  from the international WorkBuddy mode (fresh message id, every other field unchanged).

Preserved: the China alias, the international WorkBuddy auth, channel, config, regional, proxy
and account/session contracts, and the `#5342`/CN/Intl/CLI identity suites. The `#5132`
evidence above is left as recorded.

### Clarification evidence

The parent plan unit `clarify-codebuddy-intl-mode-prose-39` evidence command was run
literally: private `HOME`/`DATA_DIR`/`TMPDIR`/`XDG_CACHE_HOME`, seven existence guards, the
seven named suites, `--maxWorkers=2` and a 300 s ceiling. Seven files and 57 tests passed
with no provider request.

### Clarification limits

No live provider request was made. The cross-family scoped review of this diff is still
pending, so this record is source-review pending, not READY.
