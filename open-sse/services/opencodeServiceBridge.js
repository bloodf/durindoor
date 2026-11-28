/**
 * Default-off OpenCode service bridge contract for frozen 9router #5298
 * (base 1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d, head
 * 7db4acfebf6723e0c8debceac39c7bb29792e6fc).
 *
 * The future executor calls `selectOpencodeServiceBridge` only after an
 * explicit per-connection selection. Hosted HTTP stays the executor default.
 * This module does not spawn, listen, or call the network. A trusted
 * isolation collaborator owns the child. Event interception is not isolation.
 * Missing or unsupported isolation fails closed and does not fall back to
 * hosted HTTP, another credential, or another proxy.
 *
 * Core contract only. Not a live daemon, not full #5298 parity.
 */

import {
  isBoolean,
  isFunction,
  isNumber,
  isRecord,
  isString,
} from "../../src/shared/utils/typeChecks.js";

export const OPENCODE_SERVICE_BRIDGE_ID = "opencode-service-bridge";
export const CLIENT_MCP_PATH = "/api/experimental/client-mcp";
export const MCP_PROTOCOL_VERSION = "2025-11-25";
export const RATE_LIMIT_PUBLIC_MESSAGE = "Free usage limit reached.";

const SERVE_ARGS = Object.freeze(["serve", "--port", "0"]);
const ENV_ALLOWLIST = Object.freeze([
  "OPENCODE_CONFIG_DIR",
  "NO_PROXY",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "OPENCODE_API_KEY",
]);
const LOOPBACK_NO_PROXY = "localhost,127.0.0.1,::1";
const STARTUP_TIMEOUT_MS = 5_000;
const EVENT_TIMEOUT_MS = 5_000;
const LIFECYCLE_TIMEOUT_MS = 300_000;
const TOOL_TIMEOUT_MS = 360_000;
const MAX_SESSION_TURNS = 8;
const SHELL_META = /[\s$`;&|<>'"\\\n\r]/;
const DOCKER_SOCKET = /docker\.sock/i;
const TOOL_TOKEN = /^[A-Za-z0-9_-]{1,128}$/;
const DENIED_LOCAL_TOOLS = new Set([
  "read",
  "shell",
  "bash",
  "execute",
  "eval",
  "code_mode",
  "write",
  "edit",
  "grep",
  "glob",
  "patch",
  "webfetch",
  "websearch",
  "question",
  "skill",
  "subagent",
]);
const EXECUTION_TERMINALS = Object.freeze({
  "session.execution.succeeded": "completed",
  "session.execution.failed": "failed",
  "session.execution.interrupted": "cancelled",
});

export const OPENCODE_EXECUTOR_ADAPTER_CONTRACT = Object.freeze({
  id: OPENCODE_SERVICE_BRIDGE_ID,
  version: 1,
  source: Object.freeze({
    pr: 5298,
    base: "1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d",
    head: "7db4acfebf6723e0c8debceac39c7bb29792e6fc",
  }),
  defaultSelected: false,
  hostedHttpRemainsDefault: true,
  entry: "createOpencodeServiceBridge",
  select: "selectOpencodeServiceBridge",
  methods: Object.freeze([
    "dispatch",
    "deliver",
    "completeTool",
    "cancel",
    "recycle",
    "cleanup",
  ]),
  clientMcpPath: CLIENT_MCP_PATH,
  mcpProtocolVersion: MCP_PROTOCOL_VERSION,
  serveArgs: SERVE_ARGS,
  envAllowlist: ENV_ALLOWLIST,
  deniedLocalTools: Object.freeze([...DENIED_LOCAL_TOOLS]),
  timeouts: Object.freeze({
    startupMs: STARTUP_TIMEOUT_MS,
    eventMs: EVENT_TIMEOUT_MS,
    lifecycleMs: LIFECYCLE_TIMEOUT_MS,
    toolMs: TOOL_TIMEOUT_MS,
  }),
  maxSessionTurns: MAX_SESSION_TURNS,
  incomplete: true,
  handoff: Object.freeze({
    executor: "after-actual-5381-hunk-release",
    enforcedIsolationRuntime: "required",
    ui: "required",
    authModelCredentialSession: "forbidden-in-this-module",
  }),
});

function isExplicitConnection(connection) {
  return isRecord(connection)
    && connection.enabled === true
    && connection.transport === OPENCODE_SERVICE_BRIDGE_ID
    && isToken(connection.id)
    && isToken(connection.accountId)
    && isToken(connection.workspaceId);
}

function isToken(value) {
  return isString(value) && TOOL_TOKEN.test(value);
}

function isolationCapability(isolation) {
  if (!isRecord(isolation)) return "absent";
  if (isolation.capability !== "enforced") return "unsupported";
  if (!isFunction(isolation.start) || !isFunction(isolation.cleanup) || !isFunction(isolation.signal)) {
    return "unsupported";
  }
  return "enforced";
}

function trustOk(connection, isolation) {
  return isExplicitConnection(connection) && isolationCapability(isolation) === "enforced";
}

function isAbsolutePath(value) {
  return isString(value)
    && value.startsWith("/")
    && value.length > 1
    && value.length <= 4096
    && !value.includes("\0")
    && !value.includes("..")
    && !DOCKER_SOCKET.test(value)
    && !SHELL_META.test(value);
}

function isUnderRoot(root, target) {
  if (!isAbsolutePath(root) || !isAbsolutePath(target)) return false;
  const prefix = root.endsWith("/") ? root : `${root}/`;
  return target.startsWith(prefix);
}

function isSafeProxyUrl(value) {
  if (!isString(value) || value.length > 2048) return false;
  if (!value.startsWith("http://") && !value.startsWith("https://")) return false;
  if (value.includes("@") || value.includes(" ") || value.includes("\\") || value.includes("\n")) return false;
  return true;
}

function isOwnedChild(value) {
  return isRecord(value)
    && value.owned === true
    && isToken(value.childId)
    && isNumber(value.pid)
    && Number.isInteger(value.pid)
    && value.pid > 0;
}

function isJsonValue(value) {
  if (value === null || isString(value) || isBoolean(value)) return true;
  if (isNumber(value)) return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((entry) => isJsonValue(entry));
  if (isRecord(value)) return Object.values(value).every((entry) => isJsonValue(entry));
  return false;
}

function isDeniedLocal(name) {
  return isString(name) && DENIED_LOCAL_TOOLS.has(name.toLowerCase());
}

function isToolResult(value) {
  if (!isRecord(value) || !isBoolean(value.isError) || !Array.isArray(value.content)) return false;
  return value.content.every((part) => isRecord(part)
    && part.type === "text"
    && isString(part.text));
}

function scopeKey(connection, sessionId) {
  return [connection.id, connection.accountId, connection.workspaceId, sessionId].join("\0");
}

function httpFor(status) {
  if (status === "rate_limited") return 429;
  if (status.endsWith("_timeout")) return 504;
  if (status === "cancelled") return 408;
  if (status === "failed" || status === "cleanup_pending") return 502;
  if (status === "disabled") return 0;
  return 403;
}

function denial(status) {
  const selected = status !== "disabled";
  return {
    ok: false,
    status,
    httpStatus: httpFor(status),
    selected,
    hostedHttp: selected === false,
    child: null,
    network: false,
    bridgeId: OPENCODE_SERVICE_BRIDGE_ID,
  };
}

function rateLimitStatus() {
  return {
    ok: false,
    status: "rate_limited",
    httpStatus: 429,
    code: "rate_limit_exceeded",
    type: "rate_limit_error",
    message: RATE_LIMIT_PUBLIC_MESSAGE,
    selected: true,
    hostedHttp: false,
    child: null,
    network: false,
    bridgeId: OPENCODE_SERVICE_BRIDGE_ID,
  };
}

function readyOutcome(session) {
  return {
    ok: true,
    status: "ready",
    selected: true,
    hostedHttp: false,
    child: { childId: session.child.childId, owned: true },
    network: true,
    daemonSessionId: session.daemonSessionId,
    sessionId: session.sessionId,
    requestId: session.requestId,
    bridgeId: OPENCODE_SERVICE_BRIDGE_ID,
  };
}

function arm(schedule, ms, fn) {
  if (isFunction(schedule)) {
    const handle = schedule(fn, ms);
    return {
      cancel() {
        if (isRecord(handle) && isFunction(handle.cancel)) handle.cancel();
      },
    };
  }
  const timer = setTimeout(fn, ms);
  if (isRecord(timer) && isFunction(timer.unref)) timer.unref();
  return { cancel() { clearTimeout(timer); } };
}

function copyDeclarations(declaredTools) {
  if (!Array.isArray(declaredTools)) return [];
  const copies = [];
  const seen = new Set();
  for (const tool of declaredTools) {
    if (!isRecord(tool) || !isToken(tool.id) || !isToken(tool.name)) continue;
    const key = `${tool.id}\0${tool.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const copy = { id: tool.id, name: tool.name };
    if (isRecord(tool.inputSchema)) copy.inputSchema = tool.inputSchema;
    copies.push(copy);
  }
  return copies;
}

function validateLaunch(connection, turn, resolved) {
  if (!isRecord(resolved)) return { ok: false, denial: denial("identity_rejected") };
  if (!isAbsolutePath(resolved.executable)) return { ok: false, denial: denial("executable_rejected") };
  if (!isUnderRoot(resolved.workspaceRoot, resolved.workspace)) {
    return { ok: false, denial: denial("workspace_rejected") };
  }
  if (!isRecord(resolved.credential) || !isToken(resolved.credential.id) || !isString(resolved.credential.secret) || resolved.credential.secret.length === 0) {
    return { ok: false, denial: denial("credential_required") };
  }
  let proxyUrl = null;
  if (resolved.proxy != null) {
    if (!isRecord(resolved.proxy) || !isToken(resolved.proxy.id) || !isSafeProxyUrl(resolved.proxy.url)) {
      return { ok: false, denial: denial("proxy_rejected") };
    }
    proxyUrl = resolved.proxy.url;
  }
  const env = {
    OPENCODE_CONFIG_DIR: resolved.workspace,
    NO_PROXY: LOOPBACK_NO_PROXY,
  };
  if (proxyUrl) {
    env.HTTP_PROXY = proxyUrl;
    env.HTTPS_PROXY = proxyUrl;
  }
  env.OPENCODE_API_KEY = resolved.credential.secret;
  return {
    ok: true,
    spec: {
      executable: resolved.executable,
      args: SERVE_ARGS,
      cwd: resolved.workspace,
      env,
      shell: false,
      connectionId: connection.id,
      accountId: connection.accountId,
      workspaceId: connection.workspaceId,
      sessionId: turn.sessionId,
    },
  };
}

function advertisedTools(session) {
  const tools = [];
  for (const tool of session.declaredTools) {
    if (isDeniedLocal(tool.name)) continue;
    const entry = { name: tool.name, id: tool.id };
    if (isRecord(tool.inputSchema)) entry.inputSchema = tool.inputSchema;
    tools.push(entry);
  }
  return tools;
}

export function createOpencodeServiceBridge(collaborators = {}) {
  const isolation = isRecord(collaborators) ? collaborators.isolation : null;
  const identity = isRecord(collaborators) && isRecord(collaborators.identity) ? collaborators.identity : null;
  const transport = isRecord(collaborators) && isRecord(collaborators.transport) ? collaborators.transport : null;
  const schedule = isRecord(collaborators) ? collaborators.schedule : null;
  const sessions = new Map();

  function findSession(connection, sessionId) {
    if (!isRecord(connection) || !isString(sessionId)) return null;
    return sessions.get(scopeKey(connection, sessionId)) || null;
  }

  async function stopOwned(session) {
    if (!session || !isOwnedChild(session.child)) return denial("unverified_child");
    if (session.stopped) return { ok: true, status: "stopped", again: true, hostedHttp: false };
    try {
      if (session.signalled !== true) {
        isolation.signal(session.child, "SIGTERM");
        session.signalled = true;
      }
      await isolation.cleanup(session.child);
      session.stopped = true;
      session.closed = true;
      session.cleanupPending = false;
      return { ok: true, status: "stopped", again: false, hostedHttp: false };
    } catch {
      session.cleanupPending = true;
      return denial("cleanup_pending");
    }
  }

  function clearTimers(session) {
    session.eventTimer?.cancel();
    session.lifecycleTimer?.cancel();
    session.eventTimer = null;
    session.lifecycleTimer = null;
    for (const call of session.calls.values()) call.timer?.cancel();
  }

  function fenceOpenCalls(session, status) {
    for (const call of session.calls.values()) {
      if (call.state !== "dispatched") continue;
      call.state = status;
      if (isFunction(call.release)) call.release();
    }
    session.terminal = status;
  }

  async function closeSession(session, status) {
    clearTimers(session);
    fenceOpenCalls(session, status);
    session.closed = true;
    if (status === "failed" || status === "rate_limited" || status === "unknown") session.poisoned = true;
    return stopOwned(session);
  }

  function armSessionTimers(session) {
    session.eventTimer = arm(schedule, EVENT_TIMEOUT_MS, () => {
      if (session.sawEvent || session.closed) return;
      void closeSession(session, "event_timeout");
    });
    session.lifecycleTimer = arm(schedule, LIFECYCLE_TIMEOUT_MS, () => {
      if (session.closed) return;
      void closeSession(session, "lifecycle_timeout");
    });
  }

  function reusable(session, connection) {
    return session
      && session.closed !== true
      && session.poisoned !== true
      && session.cleanupPending !== true
      && session.turnCount < MAX_SESSION_TURNS
      && isOwnedChild(session.child)
      && trustOk(connection, isolation);
  }

  async function releaseOwned(connection, sessionId, status) {
    if (!isRecord(connection) || !isToken(connection.id) || !isToken(connection.accountId) || !isToken(connection.workspaceId) || !isToken(sessionId)) {
      return null;
    }
    const existing = sessions.get(scopeKey(connection, sessionId));
    if (!existing || existing.stopped === true) return existing || null;
    await closeSession(existing, status);
    return existing;
  }

  async function dispatch(connection, turn) {
    const sessionId = isRecord(turn) ? turn.sessionId : "";
    if (!isExplicitConnection(connection)) {
      await releaseOwned(connection, sessionId, "disabled");
      return denial("disabled");
    }
    if (!isRecord(turn) || !isToken(turn.sessionId) || !isToken(turn.requestId)) return denial("request_rejected");
    if (!trustOk(connection, isolation)) {
      await releaseOwned(connection, turn.sessionId, "isolation_required");
      const capability = isolationCapability(isolation);
      return denial(capability === "absent" ? "isolation_required" : "isolation_unsupported");
    }
    if (!identity || !isFunction(identity.resolve) || !transport || !isFunction(transport.connect) || !isFunction(transport.send)) {
      return denial("isolation_unsupported");
    }
    const key = scopeKey(connection, turn.sessionId);
    const existing = sessions.get(key);
    if (existing?.cleanupPending === true) return denial("cleanup_pending");
    if (reusable(existing, connection)) {
      existing.requestId = turn.requestId;
      existing.declaredTools = copyDeclarations(turn.declaredTools);
      existing.clientTool = isFunction(turn.clientTool) ? turn.clientTool : null;
      existing.connection = connection;
      return readyOutcome(existing);
    }
    if (existing) {
      const stopped = await stopOwned(existing);
      if (stopped.ok !== true) return denial(stopped.status || "cleanup_pending");
      sessions.delete(key);
    }
    let resolved;
    try {
      resolved = await identity.resolve(connection);
    } catch {
      return denial("identity_rejected");
    }
    const launch = validateLaunch(connection, turn, resolved);
    if (launch.ok !== true) return launch.denial;
    const started = await waitForChild(isolation, launch.spec, schedule);
    if (started.status !== "ready") return denial(started.status);
    let link;
    try {
      link = await transport.connect({
        path: CLIENT_MCP_PATH,
        sessionId: turn.sessionId,
        childId: started.child.childId,
        connectionId: connection.id,
        accountId: connection.accountId,
        workspaceId: connection.workspaceId,
      });
    } catch {
      const orphan = {
        child: started.child,
        signalled: false,
        stopped: false,
        closed: false,
        calls: new Map(),
      };
      const stopped = await stopOwned(orphan);
      if (stopped.ok !== true) return denial("cleanup_pending");
      return denial("failed");
    }
    const daemonSessionId = isRecord(link) && isToken(link.daemonSessionId)
      ? link.daemonSessionId
      : `daemon_${started.child.childId}`;
    if (daemonSessionId === turn.sessionId) {
      const orphan = {
        child: started.child,
        signalled: false,
        stopped: false,
        closed: false,
        calls: new Map(),
      };
      await stopOwned(orphan);
      return denial("identity_rejected");
    }
    const session = {
      key,
      connection,
      sessionId: turn.sessionId,
      requestId: turn.requestId,
      daemonSessionId,
      child: started.child,
      declaredTools: copyDeclarations(turn.declaredTools),
      clientTool: isFunction(turn.clientTool) ? turn.clientTool : null,
      calls: new Map(),
      turnCount: 0,
      sawEvent: false,
      closed: false,
      poisoned: false,
      stopped: false,
      signalled: false,
      cleanupPending: false,
      terminal: null,
      eventTimer: null,
      lifecycleTimer: null,
    };
    sessions.set(key, session);
    armSessionTimers(session);
    return readyOutcome(session);
  }

  function foreignSession(session, event) {
    const data = isRecord(event) && isRecord(event.data) ? event.data : null;
    const params = isRecord(event) && isRecord(event.params) ? event.params : null;
    const meta = params && isRecord(params._meta) ? params._meta : null;
    const announced = data?.sessionID || meta?.["ai.opencode/sessionID"] || null;
    return isString(announced) && announced !== session.daemonSessionId;
  }

  async function deliver(connection, sessionId, event) {
    const session = findSession(connection, sessionId);
    if (!session) return { ok: false, status: "unknown_session", hostedHttp: false, replayed: false };
    if (session.closed) {
      return { ok: false, status: session.terminal || "closed", hostedHttp: false, replayed: false };
    }
    if (!trustOk(session.connection, isolation)) {
      if (event?.type === "permission.asked") await replyPermission(session, event);
      await closeSession(session, "isolation_required");
      return denial("isolation_required");
    }
    if (!isRecord(event)) return denial("event_rejected");
    if (foreignSession(session, event)) {
      return { ok: false, status: "foreign_session", hostedHttp: false, applied: false, replayed: false };
    }
    session.sawEvent = true;
    session.eventTimer?.cancel();
    session.eventTimer = null;
    if (isString(event.method)) return handleRpc(session, event);
    if (event.type === "session.tool.called") return handleTool(session, event.data || {}, null);
    if (event.type === "permission.asked") return replyPermission(session, event);
    if (event.type === "rate_limit" || isRateLimitLog(event)) return finishRateLimit(session);
    if (isString(event.type) && Object.prototype.hasOwnProperty.call(EXECUTION_TERMINALS, event.type)) {
      return finishExecution(session, EXECUTION_TERMINALS[event.type]);
    }
    if (isString(event.type) && event.type.startsWith("session.execution.")) {
      await closeSession(session, "unknown");
      return { ok: false, status: "unknown", hostedHttp: false, replayed: false };
    }
    return { ok: true, status: "ignored", hostedHttp: false, replayed: false };
  }

  function isRateLimitLog(event) {
    if (event.type !== "log" || !isRecord(event.data) || !isString(event.data.line)) return false;
    return /free usage limit reached/i.test(event.data.line);
  }

  async function finishRateLimit(session) {
    await closeSession(session, "rate_limited");
    return rateLimitStatus();
  }

  async function finishExecution(session, status) {
    if (status === "completed") {
      session.turnCount += 1;
      session.terminal = "completed";
      return { ok: true, status: "completed", turnCount: session.turnCount, hostedHttp: false, replayed: false };
    }
    await closeSession(session, status === "failed" ? "failed" : "cancelled");
    return { ok: false, status, hostedHttp: false, replayed: false };
  }

  function handleRpc(session, event) {
    if (event.method === "initialize") {
      transport.send({
        jsonrpc: "2.0",
        id: event.id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: true } },
          serverInfo: { name: "durindoor-opencode-bridge", version: "5298.1" },
        },
      });
      return { ok: true, status: "initialized", hostedHttp: false, replayed: false };
    }
    if (event.method === "notifications/initialized") {
      return { ok: true, status: "ignored", hostedHttp: false, replayed: false };
    }
    if (event.method === "ping") {
      transport.send({ jsonrpc: "2.0", id: event.id, result: {} });
      return { ok: true, status: "pong", hostedHttp: false, replayed: false };
    }
    if (event.method === "tools/list") {
      transport.send({ jsonrpc: "2.0", id: event.id, result: { tools: advertisedTools(session) } });
      return { ok: true, status: "listed", hostedHttp: false, replayed: false };
    }
    if (event.method === "tools/call") {
      return handleTool(session, event.params || {}, event.id);
    }
    return denyRpc(event.id, "tool_denied");
  }

  function denyRpc(rpcId, status) {
    transport.send({
      jsonrpc: "2.0",
      id: rpcId ?? null,
      error: { code: -32601, message: "Tool denied" },
    });
    return { ok: false, status, hostedHttp: false, replayed: false };
  }

  async function replyPermission(session, event) {
    const data = isRecord(event.data) ? event.data : {};
    const permissionId = isToken(data.id) ? data.id : "unknown";
    transport.send({
      type: "permission.replied",
      data: {
        id: permissionId,
        sessionID: session.daemonSessionId,
        decision: "deny",
      },
    });
    return { ok: false, status: "permission_denied", hostedHttp: false, replayed: false };
  }

  async function handleTool(session, payload, rpcId) {
    const data = isRecord(payload) ? payload : {};
    const name = isString(data.name) ? data.name : "";
    const id = isString(data.id) ? data.id : "";
    const correlation = isString(rpcId) && rpcId.length > 0 ? rpcId : id;
    if (isDeniedLocal(name) || (isRecord(data.arguments) && isString(data.arguments.code))) {
      return denyRpc(correlation, "tool_denied");
    }
    const declared = session.declaredTools.find((tool) => tool.id === id && tool.name === name);
    if (!declared) return denyRpc(correlation, "tool_undeclared");
    if (!isRecord(data.arguments) || !isJsonValue(data.arguments)) return denyRpc(correlation, "tool_denied");
    const callKey = `${id}\0${correlation}`;
    const prior = session.calls.get(callKey);
    if (prior) {
      return {
        ok: false,
        status: prior.state === "completed" ? "duplicate" : "fenced",
        hostedHttp: false,
        replayed: false,
      };
    }
    const toolCall = {
      id,
      type: "function",
      function: {
        name,
        arguments: JSON.stringify(data.arguments),
      },
    };
    const record = { state: "dispatched", toolCall, rpcId: correlation, timer: null, release: null };
    session.calls.set(callKey, record);
    record.timer = arm(schedule, TOOL_TIMEOUT_MS, () => {
      if (record.state !== "dispatched") return;
      record.state = "tool_timeout";
      if (isFunction(record.release)) record.release();
    });
    if (isFunction(session.clientTool)) {
      let released = false;
      const fence = new Promise((resolve) => {
        record.release = () => {
          if (released) return;
          released = true;
          resolve({ fenced: true });
        };
      });
      const guarded = Promise.resolve()
        .then(() => session.clientTool(toolCall))
        .then(
          (value) => ({ fenced: false, value }),
          () => ({ fenced: false, uncertain: true })
        );
      const outcome = await Promise.race([guarded, fence]);
      if (record.state !== "dispatched" || outcome.fenced === true) {
        record.timer?.cancel();
        return { ok: false, status: "fenced", hostedHttp: false, replayed: false, toolCall };
      }
      if (outcome.uncertain === true) {
        record.state = "uncertain";
        record.timer?.cancel();
        return { ok: false, status: "uncertain", hostedHttp: false, replayed: false, toolCall };
      }
      if (isToolResult(outcome.value)) return sendResult(session, record, outcome.value);
    }
    return { ok: true, status: "dispatched", hostedHttp: false, replayed: false, rpcId: correlation, toolCall };
  }

  function sendResult(session, record, result) {
    const message = {
      jsonrpc: "2.0",
      id: record.rpcId,
      result: {
        isError: result.isError,
        content: result.content,
      },
    };
    try {
      transport.send(message);
    } catch {
      record.state = "uncertain";
      record.timer?.cancel();
      return { ok: false, status: "uncertain", hostedHttp: false, replayed: false, toolCall: record.toolCall };
    }
    record.state = "completed";
    record.timer?.cancel();
    return { ok: true, status: "completed", hostedHttp: false, replayed: false, toolCall: record.toolCall };
  }

  function completeTool(connection, sessionId, toolId, result, rpcId) {
    const session = findSession(connection, sessionId);
    if (!session || session.closed) return { ok: false, status: "fenced", hostedHttp: false, replayed: false };
    if (!trustOk(session.connection, isolation)) return denial("isolation_required");
    if (!isToken(toolId) || !isToolResult(result)) return denial("invalid_result");
    const correlation = isString(rpcId) && rpcId.length > 0 ? rpcId : toolId;
    const record = session.calls.get(`${toolId}\0${correlation}`);
    if (!record) return { ok: false, status: "unknown_tool", hostedHttp: false, replayed: false };
    if (record.state !== "dispatched") {
      return { ok: false, status: "fenced", hostedHttp: false, replayed: false };
    }
    return sendResult(session, record, result);
  }

  async function cancel(connection, sessionId) {
    const session = findSession(connection, sessionId);
    if (!session) return { ok: true, status: "cancelled", already: true, hostedHttp: false };
    if (session.stopped) return { ok: true, status: "cancelled", already: true, hostedHttp: false };
    if (session.cleanupPending === true) return denial("cleanup_pending");
    const stopped = await closeSession(session, "cancelled");
    if (!stopped || stopped.ok !== true) return denial(stopped?.status || "cleanup_pending");
    return { ok: true, status: "cancelled", already: false, hostedHttp: false, child: null, network: false };
  }

  async function recycle(connection, sessionId) {
    const session = findSession(connection, sessionId);
    if (!session) return { ok: true, status: "recycled", already: true, hostedHttp: false };
    const stopped = await stopOwned(session);
    if (stopped.ok !== true) return stopped;
    clearTimers(session);
    sessions.delete(session.key);
    return { ok: true, status: "recycled", already: false, hostedHttp: false };
  }

  async function cleanup(connection, sessionId) {
    return cancel(connection, sessionId);
  }

  return { dispatch, deliver, completeTool, cancel, recycle, cleanup };
}

function waitForChild(isolation, spec, schedule) {
  return new Promise((resolve) => {
    let finished = false;
    const finish = (value) => {
      if (finished) return;
      finished = true;
      resolve(value);
    };
    const timer = arm(schedule, STARTUP_TIMEOUT_MS, () => finish({ status: "startup_timeout" }));
    Promise.resolve()
      .then(() => isolation.start(spec))
      .then((child) => {
        timer.cancel();
        if (finished) {
          if (isOwnedChild(child)) {
            try {
              isolation.signal(child, "SIGTERM");
              void Promise.resolve(isolation.cleanup(child));
            } catch {
              // A late child is still the isolation owner's record. Swallow here;
              // the timeout outcome is already reported.
            }
          }
          return;
        }
        if (!isOwnedChild(child)) {
          finish({ status: "unverified_child" });
          return;
        }
        finish({ status: "ready", child });
      })
      .catch(() => {
        timer.cancel();
        if (!finished) finish({ status: "failed" });
      });
  });
}

export function selectOpencodeServiceBridge(connection, collaborators) {
  if (!isExplicitConnection(connection)) {
    return { selected: false, hostedHttp: true, bridge: null };
  }
  const bridge = createOpencodeServiceBridge(collaborators);
  return {
    selected: true,
    hostedHttp: false,
    bridge: {
      dispatch(turn) {
        return bridge.dispatch(connection, turn);
      },
      deliver(sessionId, event) {
        return bridge.deliver(connection, sessionId, event);
      },
      completeTool(sessionId, toolId, result, rpcId) {
        return bridge.completeTool(connection, sessionId, toolId, result, rpcId);
      },
      cancel(sessionId) {
        return bridge.cancel(connection, sessionId);
      },
      recycle(sessionId) {
        return bridge.recycle(connection, sessionId);
      },
      cleanup(sessionId) {
        return bridge.cleanup(connection, sessionId);
      },
    },
  };
}
