import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CLIENT_MCP_PATH,
  MCP_PROTOCOL_VERSION,
  OPENCODE_EXECUTOR_ADAPTER_CONTRACT,
  OPENCODE_SERVICE_BRIDGE_ID,
  RATE_LIMIT_PUBLIC_MESSAGE,
  createOpencodeServiceBridge,
  selectOpencodeServiceBridge,
} from "../../open-sse/services/opencodeServiceBridge.js";

const SECRET = "selected-secret";
const ENV_SECRET = "env-secret";
const WORKSPACE_ROOT = "/var/lib/durindoor/opencode";
const PROXY_URL = "http://proxy.internal:8080";
const timeouts = OPENCODE_EXECUTOR_ADAPTER_CONTRACT.timeouts;

function connection(id, accountId = "acct_a", workspaceId = "ws_a", enabled = true) {
  return {
    id,
    accountId,
    workspaceId,
    enabled,
    transport: OPENCODE_SERVICE_BRIDGE_ID,
  };
}

function turn(sessionId, fields = {}) {
  return {
    requestId: fields.requestId || `req_${sessionId}`,
    sessionId,
    declaredTools: fields.declaredTools || [{ id: "tool_1", name: "lookup" }],
    clientTool: fields.clientTool,
    workspace: "/etc/passwd",
    executable: "opencode",
    env: { PATH: "/from-turn", OPENCODE_API_KEY: ENV_SECRET },
    credentials: { secret: ENV_SECRET },
    proxy: "http://user:turnpass@evil.example",
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush() {
  for (let step = 0; step < 8; step += 1) await Promise.resolve();
}

function schedulerFor() {
  const timers = [];
  return {
    timers,
    schedule(fn, ms) {
      const entry = { fn, ms, cancelled: false, fired: false };
      timers.push(entry);
      return {
        cancel() {
          entry.cancelled = true;
        },
      };
    },
    fire(ms) {
      for (const entry of timers) {
        if (entry.cancelled || entry.fired || entry.ms !== ms) continue;
        entry.fired = true;
        entry.fn();
      }
    },
  };
}

function harness(options = {}) {
  const starts = [];
  const signals = [];
  const cleanups = [];
  const resolves = [];
  const connects = [];
  const sent = [];
  let sendImpl = (message) => {
    sent.push(message);
  };
  const isolation = {
    capability: options.capability === undefined ? "enforced" : options.capability,
    async start(spec) {
      starts.push(spec);
      if (options.start) return options.start(spec, starts.length);
      return { childId: `child_${starts.length}`, pid: 1000 + starts.length, owned: true };
    },
    signal(child, signalName) {
      signals.push({ childId: child.childId, pid: child.pid, owned: child.owned, signalName });
    },
    async cleanup(child) {
      if (options.failCleanup) throw new Error("cleanup failed");
      cleanups.push(child.childId);
    },
  };
  if (options.stripSignal) delete isolation.signal;
  const identity = {
    async resolve(selected) {
      resolves.push(selected.id);
      if (options.rejectIdentity) throw new Error("identity down");
      return {
        executable: options.executable || "/opt/opencode/bin/opencode",
        workspaceRoot: options.workspaceRoot || WORKSPACE_ROOT,
        workspace: options.workspace || `${WORKSPACE_ROOT}/${selected.id}`,
        env: {
          PATH: "/evil",
          HOME: "/home/leak",
          SECRET_TOKEN: "sek-env",
          OPENCODE_API_KEY: ENV_SECRET,
          HTTP_PROXY: "http://evil.example",
          OPENCODE_CONFIG_DIR: "/tmp/wrong",
        },
        proxy: options.proxy === undefined ? { id: "proxy_a", url: PROXY_URL } : options.proxy,
        credential: options.credential === undefined ? { id: "cred_a", secret: SECRET } : options.credential,
      };
    },
  };
  const transport = {
    async connect(info) {
      connects.push(info);
      if (options.failConnect) throw new Error("connect failed");
      return { daemonSessionId: `daemon_${info.childId}` };
    },
    send(message) {
      sendImpl(message);
    },
  };
  const schedule = schedulerFor();
  let fallbackCalls = 0;
  const bridge = createOpencodeServiceBridge({
    isolation: options.isolation === undefined ? isolation : options.isolation,
    identity: options.identity === undefined ? identity : options.identity,
    transport,
    schedule: schedule.schedule,
    fallback() {
      fallbackCalls += 1;
    },
  });
  return {
    bridge,
    isolation,
    identity,
    transport,
    schedule,
    starts,
    signals,
    cleanups,
    resolves,
    connects,
    sent,
    fallbackCalls: () => fallbackCalls,
    setSend(next) {
      sendImpl = next;
    },
  };
}

function toolEvent(daemonSessionId, id, name, args, rpcId) {
  return {
    type: "session.tool.called",
    data: {
      sessionID: daemonSessionId,
      id,
      name,
      arguments: args,
    },
    rpcId,
  };
}

const source = readFileSync(new URL("../../open-sse/services/opencodeServiceBridge.js", import.meta.url), "utf8");

describe("opencode service bridge contract #5298", () => {
  it("exports the executor adapter contract and does not own a live spawn path", () => {
    expect(OPENCODE_EXECUTOR_ADAPTER_CONTRACT).toMatchObject({
      id: OPENCODE_SERVICE_BRIDGE_ID,
      version: 1,
      defaultSelected: false,
      hostedHttpRemainsDefault: true,
      incomplete: true,
      entry: "createOpencodeServiceBridge",
      select: "selectOpencodeServiceBridge",
      clientMcpPath: CLIENT_MCP_PATH,
      mcpProtocolVersion: MCP_PROTOCOL_VERSION,
      source: {
        pr: 5298,
        base: "1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d",
        head: "7db4acfebf6723e0c8debceac39c7bb29792e6fc",
      },
      handoff: {
        executor: "after-actual-5381-hunk-release",
        enforcedIsolationRuntime: "required",
        ui: "required",
        authModelCredentialSession: "forbidden-in-this-module",
      },
    });
    expect([...OPENCODE_EXECUTOR_ADAPTER_CONTRACT.methods]).toEqual([
      "dispatch",
      "deliver",
      "completeTool",
      "cancel",
      "recycle",
      "cleanup",
    ]);
    expect([...OPENCODE_EXECUTOR_ADAPTER_CONTRACT.serveArgs]).toEqual(["serve", "--port", "0"]);
    expect(source.includes("child_process")).toBe(false);
    expect(source.includes("process.env")).toBe(false);
    expect(source.includes("homedir")).toBe(false);
    expect(source.includes("spawn(")).toBe(false);
    expect(source.includes('decision: "allow"')).toBe(false);
    expect(source.includes('decision: "once"')).toBe(false);
    expect(source.includes('decision: "always"')).toBe(false);
  });

  it("stays off with zero child and zero network until the connection is selected", async () => {
    const fetched = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (...args) => {
      fetched.push(args[0]);
      throw new Error("network");
    };
    try {
      const gate = harness();
      const hidden = selectOpencodeServiceBridge(
        { ...connection("conn_a"), enabled: false },
        { isolation: gate.isolation, identity: gate.identity, transport: gate.transport }
      );
      expect(hidden).toEqual({ selected: false, hostedHttp: true, bridge: null });
      const off = await gate.bridge.dispatch(
        { ...connection("conn_a"), enabled: false },
        turn("ses_a")
      );
      const wrongTransport = await gate.bridge.dispatch(
        { ...connection("conn_a"), transport: "hosted-http" },
        turn("ses_a")
      );
      expect(off).toMatchObject({
        status: "disabled",
        selected: false,
        hostedHttp: true,
        child: null,
        network: false,
      });
      expect(wrongTransport.status).toBe("disabled");
      expect(gate.starts).toEqual([]);
      expect(gate.connects).toEqual([]);
      expect(gate.resolves).toEqual([]);
      expect(gate.signals).toEqual([]);
      expect(fetched).toEqual([]);
      expect(gate.fallbackCalls()).toBe(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("denies a missing or non-enforced isolation boundary before any credential is read", async () => {
    const absent = harness({ isolation: null });
    const absentResult = await absent.bridge.dispatch(connection("conn_a"), turn("ses_a"));
    expect(absentResult).toMatchObject({
      status: "isolation_required",
      hostedHttp: false,
      child: null,
      network: false,
    });
    expect(absent.resolves).toEqual([]);
    expect(JSON.stringify(absentResult).includes(SECRET)).toBe(false);

    const regex = harness({ capability: "regex" });
    const regexResult = await regex.bridge.dispatch(connection("conn_a"), turn("ses_a"));
    expect(regexResult.status).toBe("isolation_unsupported");
    expect(regex.resolves).toEqual([]);
    expect(regex.starts).toEqual([]);
    expect(regex.fallbackCalls()).toBe(0);

    const partial = harness();
    delete partial.isolation.capability;
    partial.isolation.capability = "event-intercept";
    const partialResult = await partial.bridge.dispatch(connection("conn_a"), turn("ses_a"));
    expect(partialResult.status).toBe("isolation_unsupported");
    expect(partial.resolves).toEqual([]);
  });

  it("builds an allowlisted env and a container workspace from the trusted identity only", async () => {
    const previousKey = process.env.OPENCODE_API_KEY;
    const previousPath = process.env.PATH;
    process.env.OPENCODE_API_KEY = ENV_SECRET;
    process.env.PATH = "/host/bin";
    try {
      const gate = harness();
      const selected = connection("conn_a");
      const ready = await gate.bridge.dispatch(selected, turn("ses_a"));
      expect(ready.status).toBe("ready");
      expect(gate.starts).toHaveLength(1);
      const spec = gate.starts[0];
      expect(spec.executable).toBe("/opt/opencode/bin/opencode");
      expect(spec.args).toEqual(["serve", "--port", "0"]);
      expect(spec.shell).toBe(false);
      expect(spec.cwd).toBe(`${WORKSPACE_ROOT}/conn_a`);
      expect(spec.env).toEqual({
        OPENCODE_CONFIG_DIR: `${WORKSPACE_ROOT}/conn_a`,
        NO_PROXY: "localhost,127.0.0.1,::1",
        HTTP_PROXY: PROXY_URL,
        HTTPS_PROXY: PROXY_URL,
        OPENCODE_API_KEY: SECRET,
      });
      expect(Object.keys(spec.env)).toEqual([...OPENCODE_EXECUTOR_ADAPTER_CONTRACT.envAllowlist]);
      expect(JSON.stringify(spec).includes(ENV_SECRET)).toBe(false);
      expect(JSON.stringify(spec).includes("/etc/passwd")).toBe(false);
      expect(JSON.stringify(spec).includes("/host/bin")).toBe(false);
      expect(JSON.stringify(ready).includes(SECRET)).toBe(false);
      expect(gate.connects[0]).toMatchObject({
        path: CLIENT_MCP_PATH,
        sessionId: "ses_a",
        connectionId: "conn_a",
        accountId: "acct_a",
        workspaceId: "ws_a",
      });
      expect(ready.daemonSessionId).not.toBe("ses_a");
    } finally {
      if (previousKey === undefined) delete process.env.OPENCODE_API_KEY;
      else process.env.OPENCODE_API_KEY = previousKey;
      process.env.PATH = previousPath;
    }
  });

  it("rejects path search, shell text, host escape, docker socket, and proxy userinfo before start", async () => {
    const pathName = harness({ executable: "opencode" });
    const pathResult = await pathName.bridge.dispatch(connection("conn_a"), turn("ses_a"));
    expect(pathResult.status).toBe("executable_rejected");
    expect(pathName.starts).toEqual([]);
    expect(JSON.stringify(pathResult).includes(SECRET)).toBe(false);

    const shell = harness({ executable: "/opt/opencode/bin/opencode;rm" });
    expect((await shell.bridge.dispatch(connection("conn_a"), turn("ses_a"))).status).toBe("executable_rejected");
    expect(shell.starts).toEqual([]);

    const escaped = harness({ workspace: `${WORKSPACE_ROOT}/conn_a/../../etc` });
    expect((await escaped.bridge.dispatch(connection("conn_a"), turn("ses_a"))).status).toBe("workspace_rejected");
    expect(escaped.starts).toEqual([]);

    const socket = harness({
      workspaceRoot: "/var/run",
      workspace: "/var/run/docker.sock",
    });
    expect((await socket.bridge.dispatch(connection("conn_a"), turn("ses_a"))).status).toBe("workspace_rejected");
    expect(socket.starts).toEqual([]);

    const proxy = harness({ proxy: { id: "proxy_a", url: "http://user:s3cret@proxy.internal" } });
    const proxyResult = await proxy.bridge.dispatch(connection("conn_a"), turn("ses_a"));
    expect(proxyResult.status).toBe("proxy_rejected");
    expect(proxy.starts).toEqual([]);
    expect(JSON.stringify(proxyResult).includes("s3cret")).toBe(false);
    expect(proxy.fallbackCalls()).toBe(0);
  });

  it("keeps connection, account, workspace, and session children apart", async () => {
    const gate = harness();
    const accountA = connection("conn_a", "acct_a", "ws_a");
    const accountB = connection("conn_a", "acct_b", "ws_a");
    const workspaceB = connection("conn_a", "acct_a", "ws_b");
    const first = await gate.bridge.dispatch(accountA, turn("ses_a", { requestId: "req_1" }));
    const reuse = await gate.bridge.dispatch(accountA, turn("ses_a", { requestId: "req_2" }));
    const otherSession = await gate.bridge.dispatch(accountA, turn("ses_b"));
    const otherAccount = await gate.bridge.dispatch(accountB, turn("ses_a"));
    const otherWorkspace = await gate.bridge.dispatch(workspaceB, turn("ses_a"));
    expect(first.child).toEqual({ childId: "child_1", owned: true });
    expect(reuse.child).toEqual(first.child);
    expect(reuse.requestId).toBe("req_2");
    expect(otherSession.child.childId).not.toBe(first.child.childId);
    expect(otherAccount.child.childId).not.toBe(first.child.childId);
    expect(otherWorkspace.child.childId).not.toBe(first.child.childId);
    expect(gate.starts).toHaveLength(4);
    expect(gate.resolves).toEqual(["conn_a", "conn_a", "conn_a", "conn_a"]);
    expect(new Set(gate.starts.map((spec) => spec.sessionId))).toEqual(new Set(["ses_a", "ses_b"]));
    expect(gate.starts.map((spec) => `${spec.accountId}:${spec.workspaceId}`)).toEqual([
      "acct_a:ws_a",
      "acct_a:ws_a",
      "acct_b:ws_a",
      "acct_a:ws_b",
    ]);

    const calls = [];
    const client = await gate.bridge.dispatch(accountA, turn("ses_a", {
      clientTool(toolCall) {
        calls.push(toolCall);
        return { isError: false, content: [{ type: "text", text: "no" }] };
      },
    }));
    const foreign = await gate.bridge.deliver(accountB, "ses_a", toolEvent(
      client.daemonSessionId,
      "tool_1",
      "lookup",
      { q: "a" }
    ));
    expect(foreign).toMatchObject({ status: "foreign_session", applied: false, replayed: false });
    expect(calls).toEqual([]);
  });

  it("denies daemon-local tools, code payloads, and undeclared client tools", async () => {
    const calls = [];
    const gate = harness();
    const selected = connection("conn_a");
    const ready = await gate.bridge.dispatch(selected, turn("ses_a", {
      declaredTools: [
        { id: "tool_1", name: "lookup" },
        { id: "tool_shell", name: "shell" },
        { id: "tool_read", name: "Read" },
      ],
      clientTool(toolCall) {
        calls.push(toolCall);
        return { isError: false, content: [{ type: "text", text: "ran" }] };
      },
    }));
    const listed = await gate.bridge.deliver(selected, "ses_a", {
      jsonrpc: "2.0",
      id: "list_1",
      method: "tools/list",
    });
    expect(listed.status).toBe("listed");
    expect(gate.sent.at(-1).result.tools).toEqual([{ name: "lookup", id: "tool_1" }]);

    const shell = await gate.bridge.deliver(selected, "ses_a", toolEvent(
      ready.daemonSessionId,
      "tool_shell",
      "shell",
      { command: "id" }
    ));
    const code = await gate.bridge.deliver(selected, "ses_a", toolEvent(
      ready.daemonSessionId,
      "tool_1",
      "lookup",
      { code: "process.exit(1)" }
    ));
    const undeclared = await gate.bridge.deliver(selected, "ses_a", toolEvent(
      ready.daemonSessionId,
      "tool_9",
      "lookup",
      { q: "a" }
    ));
    const wrongName = await gate.bridge.deliver(selected, "ses_a", {
      jsonrpc: "2.0",
      id: "rpc_missing",
      method: "tools/call",
      params: { name: "other", id: "tool_1", arguments: { q: "a" } },
    });
    expect(shell.status).toBe("tool_denied");
    expect(code.status).toBe("tool_denied");
    expect(undeclared.status).toBe("tool_undeclared");
    expect(wrongName.status).toBe("tool_undeclared");
    expect(calls).toEqual([]);
    expect(gate.sent.filter((message) => message.error).every((message) => message.error.message === "Tool denied")).toBe(true);

    const shellPermission = await gate.bridge.deliver(selected, "ses_a", {
      type: "permission.asked",
      data: { id: "perm_shell", action: "shell", sessionID: ready.daemonSessionId },
    });
    const declaredPermission = await gate.bridge.deliver(selected, "ses_a", {
      type: "permission.asked",
      data: { id: "perm_lookup", action: "lookup", sessionID: ready.daemonSessionId },
    });
    expect(shellPermission.status).toBe("permission_denied");
    expect(declaredPermission.status).toBe("permission_denied");
    const decisions = gate.sent
      .filter((message) => message.type === "permission.replied")
      .map((message) => message.data.decision);
    expect(decisions).toEqual(["deny", "deny"]);
    expect(calls).toEqual([]);
  });

  it("relays one declared client tool and preserves the call and result", async () => {
    const content = [{ type: "text", text: "pong" }];
    const seen = [];
    const gate = harness();
    const selected = connection("conn_a");
    const ready = await gate.bridge.dispatch(selected, turn("ses_a", {
      clientTool(toolCall) {
        seen.push(toolCall);
        return { isError: false, content };
      },
    }));
    const outcome = await gate.bridge.deliver(selected, "ses_a", {
      jsonrpc: "2.0",
      id: "rpc_1",
      method: "tools/call",
      params: {
        name: "lookup",
        id: "tool_1",
        arguments: { q: "a" },
        _meta: { "ai.opencode/sessionID": ready.daemonSessionId },
      },
    });
    expect(outcome.status).toBe("completed");
    expect(outcome.replayed).toBe(false);
    expect(seen).toEqual([{
      id: "tool_1",
      type: "function",
      function: { name: "lookup", arguments: "{\"q\":\"a\"}" },
    }]);
    expect(gate.sent.at(-1)).toEqual({
      jsonrpc: "2.0",
      id: "rpc_1",
      result: { isError: false, content },
    });
    expect(gate.sent.at(-1).result.content).toBe(content);

    const deferredCall = await gate.bridge.deliver(selected, "ses_a", toolEvent(
      ready.daemonSessionId,
      "tool_2",
      "lookup",
      { q: "b" }
    ));
    expect(deferredCall.status).toBe("tool_undeclared");
    const second = await gate.bridge.dispatch(selected, turn("ses_a", {
      declaredTools: [{ id: "tool_2", name: "lookup" }],
    }));
    expect(second.child.childId).toBe(ready.child.childId);
    const pending = await gate.bridge.deliver(selected, "ses_a", toolEvent(
      ready.daemonSessionId,
      "tool_2",
      "lookup",
      { q: "b" }
    ));
    expect(pending).toMatchObject({
      status: "dispatched",
      replayed: false,
      toolCall: {
        id: "tool_2",
        type: "function",
        function: { name: "lookup", arguments: "{\"q\":\"b\"}" },
      },
    });
    const finished = gate.bridge.completeTool(
      selected,
      "ses_a",
      "tool_2",
      { isError: false, content }
    );
    expect(finished.status).toBe("completed");
    expect(gate.sent.at(-1).result.content).toBe(content);
    expect(gate.sent.at(-1).id).toBe("tool_2");
  });

  it("does not replay a completed call or an uncertain post-dispatch call", async () => {
    let sends = 0;
    const calls = [];
    const gate = harness();
    const selected = connection("conn_a");
    const content = [{ type: "text", text: "once" }];
    const ready = await gate.bridge.dispatch(selected, turn("ses_a", {
      clientTool(toolCall) {
        calls.push(toolCall.id);
        return { isError: false, content };
      },
    }));
    const event = {
      jsonrpc: "2.0",
      id: "rpc_1",
      method: "tools/call",
      params: {
        name: "lookup",
        id: "tool_1",
        arguments: { q: "a" },
        _meta: { "ai.opencode/sessionID": ready.daemonSessionId },
      },
    };
    expect((await gate.bridge.deliver(selected, "ses_a", event)).status).toBe("completed");
    const duplicate = await gate.bridge.deliver(selected, "ses_a", event);
    expect(duplicate).toMatchObject({ status: "duplicate", replayed: false });
    expect(calls).toEqual(["tool_1"]);
    expect(gate.sent.filter((message) => message.result).length).toBe(1);

    const undeclared = await gate.bridge.deliver(selected, "ses_a", {
      ...event,
      id: "rpc_2",
      params: { ...event.params, id: "tool_3" },
    });
    expect(undeclared.status).toBe("tool_undeclared");
    expect(sends).toBe(0);
    gate.setSend(() => {
      sends += 1;
      throw new Error(`socket down ${SECRET} ${WORKSPACE_ROOT}`);
    });
    const again = await gate.bridge.dispatch(selected, turn("ses_a", {
      declaredTools: [{ id: "tool_3", name: "lookup" }],
      clientTool(toolCall) {
        calls.push(toolCall.id);
        return { isError: false, content };
      },
    }));
    expect(again.child.childId).toBe(ready.child.childId);
    const failedSend = await gate.bridge.deliver(selected, "ses_a", {
      jsonrpc: "2.0",
      id: "rpc_3",
      method: "tools/call",
      params: {
        name: "lookup",
        id: "tool_3",
        arguments: { q: "c" },
        _meta: { "ai.opencode/sessionID": ready.daemonSessionId },
      },
    });
    expect(failedSend.status).toBe("uncertain");
    expect(JSON.stringify(failedSend).includes(SECRET)).toBe(false);
    expect(sends).toBe(1);
    const fenced = await gate.bridge.deliver(selected, "ses_a", {
      jsonrpc: "2.0",
      id: "rpc_3",
      method: "tools/call",
      params: {
        name: "lookup",
        id: "tool_3",
        arguments: { q: "c" },
        _meta: { "ai.opencode/sessionID": ready.daemonSessionId },
      },
    });
    expect(fenced).toMatchObject({ status: "fenced", replayed: false });
    expect(calls.filter((id) => id === "tool_3")).toEqual(["tool_3"]);
    const late = gate.bridge.completeTool(
      selected,
      "ses_a",
      "tool_3",
      { isError: false, content },
      "rpc_3"
    );
    expect(late).toMatchObject({ status: "fenced", replayed: false });
    expect(sends).toBe(1);
  });

  it("fences cancellation, unknown terminals, and each bounded timeout", async () => {
    const content = [{ type: "text", text: "late" }];
    const gate = harness();
    const selected = connection("conn_a");
    let release;
    let entered = false;
    const ready = await gate.bridge.dispatch(selected, turn("ses_a", {
      clientTool() {
        entered = true;
        return new Promise((resolve) => {
          release = resolve;
        });
      },
    }));
    const pending = gate.bridge.deliver(selected, "ses_a", toolEvent(
      ready.daemonSessionId,
      "tool_1",
      "lookup",
      { q: "a" }
    ));
    await flush();
    expect(entered).toBe(true);
    const cancelled = await gate.bridge.cancel(selected, "ses_a");
    expect(cancelled).toMatchObject({ status: "cancelled", already: false, hostedHttp: false, network: false });
    expect(gate.signals).toEqual([{ childId: "child_1", pid: 1001, owned: true, signalName: "SIGTERM" }]);
    release({ isError: false, content });
    expect((await pending).status).toBe("fenced");
    expect(gate.sent.filter((message) => message.result)).toEqual([]);
    const second = await gate.bridge.cancel(selected, "ses_a");
    expect(second.already).toBe(true);
    expect(gate.signals).toHaveLength(1);
    expect(gate.cleanups).toEqual(["child_1"]);

    const unknownGate = harness();
    const unknownReady = await unknownGate.bridge.dispatch(selected, turn("ses_b"));
    const openCall = await unknownGate.bridge.deliver(selected, "ses_b", toolEvent(
      unknownReady.daemonSessionId,
      "tool_1",
      "lookup",
      { q: "a" }
    ));
    expect(openCall.status).toBe("dispatched");
    const unknown = await unknownGate.bridge.deliver(selected, "ses_b", {
      type: "session.execution.mystery",
      data: { sessionID: unknownReady.daemonSessionId, line: SECRET },
    });
    expect(unknown).toMatchObject({ status: "unknown", replayed: false });
    expect(JSON.stringify(unknown).includes(SECRET)).toBe(false);
    const afterUnknown = unknownGate.bridge.completeTool(
      selected,
      "ses_b",
      "tool_1",
      { isError: false, content }
    );
    expect(afterUnknown.status).toBe("fenced");

    const startup = harness();
    const blocked = deferred();
    startup.isolation.start = () => blocked.promise;
    const starting = startup.bridge.dispatch(selected, turn("ses_c"));
    await flush();
    startup.schedule.fire(timeouts.startupMs);
    const startupResult = await starting;
    expect(startupResult).toMatchObject({
      status: "startup_timeout",
      hostedHttp: false,
      network: false,
      child: null,
    });
    blocked.resolve({ childId: "child_late", pid: 77, owned: true });
    await flush();
    expect(startup.signals).toEqual([{ childId: "child_late", pid: 77, owned: true, signalName: "SIGTERM" }]);
    expect(startup.cleanups).toEqual(["child_late"]);
    expect(startup.connects).toEqual([]);

    const events = harness();
    const eventReady = await events.bridge.dispatch(selected, turn("ses_d"));
    events.schedule.fire(timeouts.eventMs);
    await flush();
    const eventResult = await events.bridge.deliver(selected, "ses_d", { method: "ping", id: "ping_1" });
    expect(eventResult.status).toBe("event_timeout");
    expect(events.cleanups).toEqual([eventReady.child.childId]);

    const life = harness();
    await life.bridge.dispatch(selected, turn("ses_e"));
    life.bridge.deliver(selected, "ses_e", { method: "ping", id: "ping_2" });
    life.schedule.fire(timeouts.lifecycleMs);
    await flush();
    expect((await life.bridge.deliver(selected, "ses_e", { method: "ping", id: "ping_3" })).status).toBe("lifecycle_timeout");
    expect(life.cleanups).toHaveLength(1);

    const tools = harness();
    const toolReady = await tools.bridge.dispatch(selected, turn("ses_f", {
      clientTool() {
        return new Promise(() => {});
      },
    }));
    const hanging = tools.bridge.deliver(selected, "ses_f", toolEvent(
      toolReady.daemonSessionId,
      "tool_1",
      "lookup",
      { q: "a" }
    ));
    await flush();
    tools.schedule.fire(timeouts.toolMs);
    expect((await hanging).status).toBe("fenced");
    expect(tools.bridge.completeTool(
      selected,
      "ses_f",
      "tool_1",
      { isError: false, content }
    ).status).toBe("fenced");
  });

  it("recycles only the owned child and refuses an unverified pid", async () => {
    const gate = harness();
    const selected = connection("conn_a");
    const other = connection("conn_b");
    const ready = await gate.bridge.dispatch(selected, turn("ses_a"));
    await gate.bridge.dispatch(other, turn("ses_a"));
    for (let turnIndex = 0; turnIndex < OPENCODE_EXECUTOR_ADAPTER_CONTRACT.maxSessionTurns; turnIndex += 1) {
      const done = await gate.bridge.deliver(selected, "ses_a", {
        type: "session.execution.succeeded",
        data: { sessionID: ready.daemonSessionId },
      });
      expect(done.status).toBe("completed");
    }
    const recycledByLimit = await gate.bridge.dispatch(selected, turn("ses_a", { requestId: "req_next" }));
    expect(recycledByLimit.child.childId).not.toBe(ready.child.childId);
    expect(gate.cleanups).toContain(ready.child.childId);
    expect(gate.cleanups).not.toContain("child_2");

    const again = await gate.bridge.recycle(selected, "ses_a");
    expect(again).toMatchObject({ status: "recycled", already: false });
    const repeated = await gate.bridge.recycle(selected, "ses_a");
    expect(repeated).toMatchObject({ status: "recycled", already: true });
    const signalCount = gate.signals.length;
    expect((await gate.bridge.recycle(selected, "ses_a")).already).toBe(true);
    expect(gate.signals).toHaveLength(signalCount);
    const replacement = await gate.bridge.dispatch(selected, turn("ses_a", { requestId: "req_new" }));
    expect(replacement.child.childId).not.toBe(recycledByLimit.child.childId);
    const otherStill = await gate.bridge.dispatch(other, turn("ses_a", { requestId: "req_other" }));
    expect(otherStill.child.childId).toBe("child_2");

    const unverified = harness({
      start() {
        return { pid: 4242 };
      },
    });
    const unverifiedResult = await unverified.bridge.dispatch(selected, turn("ses_z"));
    expect(unverifiedResult.status).toBe("unverified_child");
    expect(unverified.signals).toEqual([]);
    expect(unverified.cleanups).toEqual([]);
    expect(unverified.connects).toEqual([]);

    const failed = harness({
      start() {
        throw new Error(`spawn failed ${SECRET}`);
      },
    });
    const failedResult = await failed.bridge.dispatch(selected, turn("ses_y"));
    expect(failedResult).toMatchObject({ status: "failed", hostedHttp: false, network: false, child: null });
    expect(JSON.stringify(failedResult).includes(SECRET)).toBe(false);
    expect(failed.connects).toEqual([]);
    expect(failed.fallbackCalls()).toBe(0);

    const brokenConnect = harness({ failConnect: true });
    const broken = await brokenConnect.bridge.dispatch(selected, turn("ses_x"));
    expect(broken.status).toBe("failed");
    expect(brokenConnect.signals).toHaveLength(1);
    expect(brokenConnect.cleanups).toEqual(["child_1"]);

    const sticky = harness({ failCleanup: true });
    await sticky.bridge.dispatch(selected, turn("ses_w"));
    const pending = await sticky.bridge.cleanup(selected, "ses_w");
    expect(pending.status).toBe("cleanup_pending");
    const blocked = await sticky.bridge.dispatch(selected, turn("ses_w", { requestId: "req_blocked" }));
    expect(blocked.status).toBe("cleanup_pending");
    expect(sticky.starts).toHaveLength(1);
  });

  it("returns a redacted rate limit and drops trust on the next boundary", async () => {
    const gate = harness();
    const selected = connection("conn_a");
    const calls = [];
    const ready = await gate.bridge.dispatch(selected, turn("ses_a", {
      clientTool(toolCall) {
        calls.push(toolCall);
        return { isError: false, content: [{ type: "text", text: "x" }] };
      },
    }));
    const quiet = await gate.bridge.deliver(selected, "ses_a", {
      type: "log",
      data: { line: `listening token=${SECRET} workspace=${WORKSPACE_ROOT}/conn_a` },
    });
    expect(quiet.status).toBe("ignored");
    expect(JSON.stringify(quiet).includes(SECRET)).toBe(false);
    expect(JSON.stringify(quiet).includes(WORKSPACE_ROOT)).toBe(false);

    const limited = await gate.bridge.deliver(selected, "ses_a", {
      type: "log",
      data: {
        sessionID: ready.daemonSessionId,
        line: `Free usage limit reached token=${SECRET} workspace=${WORKSPACE_ROOT}/conn_a proxy=${PROXY_URL}`,
      },
    });
    expect(limited).toEqual({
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
    });
    const limitedText = JSON.stringify(limited);
    expect(limitedText.includes(SECRET)).toBe(false);
    expect(limitedText.includes(WORKSPACE_ROOT)).toBe(false);
    expect(limitedText.includes(PROXY_URL)).toBe(false);
    expect(limitedText.includes("token=")).toBe(false);
    expect(gate.cleanups).toContain(ready.child.childId);

    const next = await gate.bridge.dispatch(selected, turn("ses_a", { requestId: "req_after_limit" }));
    expect(next.status).toBe("ready");
    expect(next.child.childId).not.toBe(ready.child.childId);
    expect(next.hostedHttp).toBe(false);

    selected.enabled = false;
    const dropped = await gate.bridge.deliver(selected, "ses_a", {
      type: "permission.asked",
      data: { id: "perm_2", action: "lookup", sessionID: next.daemonSessionId },
    });
    expect(dropped.status).toBe("isolation_required");
    expect(calls).toEqual([]);
    const decisions = gate.sent
      .filter((message) => message.type === "permission.replied")
      .map((message) => message.data.decision);
    expect(decisions).toEqual(["deny"]);
    expect(decisions.includes("allow")).toBe(false);
    expect(decisions.includes("once")).toBe(false);
  });
});
