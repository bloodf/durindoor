# 5298 OpenCode service bridge contract

Mock-only contract for frozen 9router [#5298](https://github.com/decolua/9router/pull/5298). This unit does not start a daemon, open a socket, or change hosted OpenCode HTTP. The core module is not full #5298 parity and is not a live bridge.

## Source pin

- Base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`
- Head `7db4acfebf6723e0c8debceac39c7bb29792e6fc`
- Compared read-only: https://github.com/decolua/9router/compare/1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d...7db4acfebf6723e0c8debceac39c7bb29792e6fc
- No new intake.

The frozen head adds `open-sse/services/opencodeServiceBridge.js` and teaches `open-sse/executors/opencode.js` to call `getDaemonForProxy` and `executeServiceStream` when `useServiceDaemon !== false`. The vendor relay speaks JSON-RPC on `/api/experimental/client-mcp` (`initialize`, `tools/list`, `tools/call`, protocol `2025-11-25`) and consumes daemon events `session.tool.called`, `permission.asked`, and `session.execution.*`. A tool result is a JSON-RPC result `{ isError, content: [{ type: "text", text }] }`. The client-facing call in that head is an OpenAI function tool call. Those are the shapes this contract keeps.

That head also defaults the daemon on, copies `process.env` in `buildOpenCodeServiceEnv`, spawns a PATH-selected `opencode`, writes host state, and answers `permission.asked` with `{ decision: "once" }`. Event regex and script sanitizing are the head's permission boundary. None of those behaviors are copied. Decision 17 requires the opposite: default off, explicit selection, enforced isolation, and no auto-approve.

## Exported executor adapter contract

`OPENCODE_EXECUTOR_ADAPTER_CONTRACT` in [open-sse/services/opencodeServiceBridge.js](../../../open-sse/services/opencodeServiceBridge.js):

| Field | Value |
| --- | --- |
| `id` | `opencode-service-bridge` |
| `version` | `1` |
| `defaultSelected` | `false` |
| `hostedHttpRemainsDefault` | `true` |
| `entry` | `createOpencodeServiceBridge` |
| `select` | `selectOpencodeServiceBridge` |
| `methods` | `dispatch`, `deliver`, `completeTool`, `cancel`, `recycle`, `cleanup` |
| `clientMcpPath` | `/api/experimental/client-mcp` |
| `mcpProtocolVersion` | `2025-11-25` |
| `serveArgs` | `["serve", "--port", "0"]` |
| `envAllowlist` | `OPENCODE_CONFIG_DIR`, `NO_PROXY`, `HTTP_PROXY`, `HTTPS_PROXY`, `OPENCODE_API_KEY` |
| `incomplete` | `true` |
| `handoff.executor` | `after-actual-5381-hunk-release` |
| `handoff.enforcedIsolationRuntime` | `required` |
| `handoff.ui` | `required` |
| `handoff.authModelCredentialSession` | `forbidden-in-this-module` |

Call sequence for a future executor, after that executor already holds the trusted connection:

1. `selectOpencodeServiceBridge(connection, collaborators)`. `connection.enabled === true` and `connection.transport === "opencode-service-bridge"` are both required. Any other connection returns `{ selected: false, hostedHttp: true, bridge: null }`. The current `OpenCodeExecutor.execute` path stays hosted HTTP. This module does not call it.
2. Collaborators are `isolation` (`capability: "enforced"` plus `start`, `signal`, `cleanup`), `identity.resolve(connection)`, and `transport` (`connect`, `send`). `schedule(fn, ms)` is optional. The request body is not a collaborator. `turn.executable`, `turn.env`, `turn.workspace`, `turn.credentials`, and `turn.proxy` are ignored.
3. `dispatch(connection, turn)` with `turn.requestId`, `turn.sessionId`, and `turn.declaredTools` of `{ id, name }`. Identity is resolved only after isolation capability is `enforced`. The child spec is an absolute executable, `shell: false`, the fixed serve args, a workspace under the identity's container root, and the allowlisted env. `OPENCODE_API_KEY` is the selected credential only. Proxy URLs with userinfo are rejected. No `PATH`, no process environment, no Docker socket, no host-home discovery.
4. `deliver(connection, sessionId, event)` accepts the vendor MCP methods and the daemon events above. A client tool runs only when both the declared id and the declared name match, the name is not a daemon-local tool (`read`, `shell`, `bash`, `execute`, `eval`, `code_mode`, and the other names in `deniedLocalTools`), and the arguments are JSON without a `code` string. The outbound call is `{ id, type: "function", function: { name, arguments } }` using those exact ids and names. `completeTool` writes the JSON-RPC result once, passing `content` through.
5. `permission.asked` always replies `{ decision: "deny" }`. There is no allow, once, or always reply. Trust (`enabled`, transport, and `capability: "enforced"`) is checked again before tool and permission handling. A regex or event-intercept capability is not isolation and does not open a child.
6. The same child is reused only for the same connection, account, workspace, and session while it is owned, under the turn cap (`8`), and not poisoned. Daemon session ids are separate from the downstream session id. Cancel, cleanup, and recycle signal `SIGTERM` only for that owned `{ childId, pid, owned: true }` record, then clean it up. A second call does not signal again. A pid that isolation did not mark owned is never signaled. Startup (`5000`), event (`5000`), lifecycle (`300000`), and tool (`360000`) deadlines fence the turn. An unknown `session.execution.*` terminal and a thrown send after dispatch fence the call. Neither is replayed.
7. A log line containing `Free usage limit reached` becomes HTTP 429 `rate_limit_exceeded` with the fixed message `Free usage limit reached.` The raw line, credential, proxy URL, and workspace are not copied onto that status. The session is not reused.

Denial statuses used by the contract include `disabled`, `isolation_required`, `isolation_unsupported`, `executable_rejected`, `workspace_rejected`, `proxy_rejected`, `credential_required`, `tool_denied`, `tool_undeclared`, `permission_denied`, `startup_timeout`, `event_timeout`, `lifecycle_timeout`, `unverified_child`, `failed`, `cleanup_pending`, `cancelled`, `unknown`, `duplicate`, `uncertain`, and `fenced`. Selected-path denials set `hostedHttp: false`. They do not call a hosted, direct, credential, or proxy fallback.

## What this unit does not hand off

- Enforced isolation runtime. `isolation.start` is a trusted boundary supplied by a later runtime. This file never spawns, mounts a Docker socket, or discovers host state. A fake that only matches events is rejected.
- Executor wiring. `open-sse/executors/opencode.js` is unchanged. Root and Auth wire `selectOpencodeServiceBridge` into the OpenCode executor after the actual #5381 hunk is released. This unit does not wait on the rest of the auth chain and does not edit auth, session minting, or model selection.
- UI. No dashboard toggle and no settings write. Selection stays an explicit connection field until that UI exists.
- Live protocol. No real OpenCode process, no WebSocket, and no hosted `opencode.ai` call. Account acceptance is not claimed.

## Proof

`tests/unit/opencode-service-bridge-5298.test.js` drives the module with a fake isolation process, a fake identity, and a fake event transport. The assertions check child and network counts, credential read order, the env object, tenant child ids, denied and undeclared tools, the preserved tool call and result, duplicate and uncertain fences, cancel, the four timeouts, recycle, unverified pids, and the redacted 429 body.

The gate is `pnpm run lint:anti-slop` and that file under Vitest `--maxWorkers=2`, inside a private `HOME`, `DATA_DIR`, and cache, with a 295 second bound. No full suite, browser, build, production host, or real account.
