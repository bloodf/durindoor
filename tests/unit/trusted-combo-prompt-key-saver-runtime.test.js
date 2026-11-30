import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import "../translator/registerAll.js";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

const fixture = vi.hoisted(() => ({ prompts: new Map() }));

vi.mock("@/lib/localDb", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    async getComboForModel(name) {
      const record = await actual.getComboForModel(name);
      if (!record || !fixture.prompts.has(record.name)) return record;
      return { ...record, customPrompt: fixture.prompts.get(record.name) };
    },
  };
});

const oldDir = process.env.DATA_DIR;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "trusted-runtime-"));
process.env.DATA_DIR = dir;
delete global._dbAdapter;
vi.resetModules();

const db = await import("../../src/lib/db/index.js");
const { handleChat } = await import("../../src/sse/handlers/chat.js");
const { __setOriginalFetchForTesting } = await import("../../open-sse/utils/proxyFetch.js");
const { CursorExecutor } = await import("../../open-sse/executors/cursor.js");

const CAVEMAN = "Respond terse like smart caveman";
const six = (over = {}) => ({
  overrideEnabled: true,
  enabled: true,
  rtkEnabled: true,
  headroomEnabled: true,
  cavemanEnabled: true,
  ponytailEnabled: true,
  ...over,
});

let adapter;
let restoreFetch;
let cursorSpy;
const state = { wire: [], cursorBodies: [], headroom: 0, failOnce: false };

function systemText(body) {
  const message = body?.messages?.find((entry) => entry.role === "system");
  return typeof message?.content === "string" ? message.content : JSON.stringify(body?.messages || []);
}

function invoke(model, { headers = {}, body = {}, messages } = {}) {
  return handleChat(new Request("http://fixture.invalid/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer sk-trusted-runtime", ...headers },
    body: JSON.stringify({
      model,
      stream: false,
      messages: messages || [{ role: "system", content: "client" }, { role: "user", content: "hello" }],
      ...body,
    }),
  }));
}

function makeLongDiff() {
  const lines = ["diff --git a/foo.js b/foo.js", "index abc..def 100644", "--- a/foo.js", "+++ b/foo.js", "@@ -1,3 +1,200 @@"];
  for (let i = 0; i < 200; i++) lines.push(`+added line ${i} UNIQUE_PADDING_${i} ${"x".repeat(20)}`);
  return lines.join("\n");
}

function frozenFooDiff() {
  const lines = ["", "foo.js", "@@ -1,3 +1,200 @@"];
  for (let i = 0; i < 100; i++) lines.push(`+added line ${i} UNIQUE_PADDING_${i} ${"x".repeat(20)}`);
  lines.push("  ... (100 additions truncated)", "  +200 -0", "[full diff: rtk git diff --no-compact]");
  return lines.join("\n");
}

function cursorMessages() {
  const diff = makeLongDiff();
  return [
    { role: "system", content: "hi" },
    { role: "user", content: "run git diff" },
    { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "Bash", arguments: JSON.stringify({ command: "git diff" }) } }] },
    { role: "tool", tool_call_id: "call_1", content: diff },
    { role: "user", content: "summarize" },
  ];
}

beforeAll(async () => {
  await db.initDb();
  adapter = await import("../../src/lib/db/driver.js").then((mod) => mod.getAdapter());
  const now = new Date().toISOString();
  adapter.run(
    `INSERT INTO providerConnections(id, provider, authType, name, priority, isActive, data, createdAt, updatedAt) VALUES('trusted-openai', 'openai', 'apikey', 'fixture', 1, 1, ?, ?, ?)`,
    [JSON.stringify({ apiKey: "fixture" }), now, now]
  );
  adapter.run(
    `INSERT INTO providerConnections(id, provider, authType, name, priority, isActive, data, createdAt, updatedAt) VALUES('trusted-cursor', 'cursor', 'oauth', 'cursor', 1, 1, ?, ?, ?)`,
    [JSON.stringify({ accessToken: "cursor-fixture" }), now, now]
  );
  adapter.run(
    `INSERT INTO apiKeys(id, key, name, machineId, isActive, allowedCombos, createdAt) VALUES('trusted-key', 'sk-trusted-runtime', 'fixture', 'fixture', 1, '[]', ?)`,
    [now]
  );
  await db.createCombo({ name: "inner", models: ["openai/gpt-4o-mini"] });
  await db.createCombo({ name: "outer", models: ["inner"] });
  cursorSpy = vi.spyOn(CursorExecutor.prototype, "execute").mockImplementation(async (input) => {
    state.cursorBodies.push(input.body);
    return {
      response: Response.json({ id: "cursor", object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] }),
      url: "https://api2.cursor.sh/agent",
      headers: {},
      transformedBody: null,
    };
  });
  restoreFetch = __setOriginalFetchForTesting(async (url, init) => {
    const target = String(url);
    if (target.includes("/v1/compress")) {
      state.headroom += 1;
      const incoming = JSON.parse(init.body);
      return Response.json({ messages: incoming.messages, tokens_before: 10, tokens_after: 8, tokens_saved: 2 });
    }
    const body = JSON.parse(init.body);
    state.wire.push(body);
    if (state.failOnce) {
      state.failOnce = false;
      return new Response(JSON.stringify({ error: { message: "bad gateway" } }), { status: 502, headers: { "content-type": "application/json" } });
    }
    return Response.json({
      id: "fixture",
      object: "chat.completion",
      model: body.model,
      choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
    });
  });
});

beforeEach(async () => {
  state.wire = [];
  state.cursorBodies = [];
  state.headroom = 0;
  state.failOnce = false;
  fixture.prompts.clear();
  await db.updateSettings({
    requireApiKey: true,
    comboStrategy: "fallback",
    comboStrategies: { outer: { customPrompt: "strategy-must-not-apply", systemPrompt: "legacy ignored" } },
    comboPrompts: {},
    customPromptEnabled: false,
    customPrompt: "global prompt",
    rtkEnabled: false,
    headroomEnabled: false,
    cavemanEnabled: false,
    ponytailEnabled: false,
    compressionEnabled: false,
    compressionEngines: {},
  });
  await db.updateApiKey("trusted-key", { allowedCombos: [], policy: {}, providerConnectionIds: ["trusted-openai", "trusted-cursor"] });
});

afterAll(async () => {
  cursorSpy?.mockRestore();
  restoreFetch?.();
  await disposeLoadedRequestDetailsRepo();
  global._dbAdapter?.instance?.close?.();
  delete global._dbAdapter;
  if (oldDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = oldDir;
  fs.rmSync(dir, { recursive: true, force: true });
});

it("uses the nearest nonempty combo record prompt and keeps the ordered map", async () => {
  fixture.prompts.set("outer", "from-outer");
  fixture.prompts.set("inner", "  from-inner  ");
  await db.updateSettings({ comboPrompts: { outer: "map-outer", inner: "map-inner" }, customPromptEnabled: true });
  expect((await invoke("outer", { body: { customPrompt: "BODY PROMPT", tokenSaver: six({ enabled: false }) } })).status).toBe(200);
  expect(state.wire).toHaveLength(1);
  expect(systemText(state.wire[0])).toBe("client\n\nfrom-inner\n\nmap-outer\n\nmap-inner");
  expect(systemText(state.wire[0])).not.toContain("BODY PROMPT");
  expect(systemText(state.wire[0])).not.toContain("strategy-must-not-apply");
  expect(systemText(state.wire[0])).not.toContain("from-outer");
});

it("inherits a null or blank child from the parent, then the global prompt", async () => {
  fixture.prompts.set("outer", "from-outer");
  fixture.prompts.set("inner", null);
  await db.updateSettings({ customPromptEnabled: false, comboPrompts: { outer: "map-outer" } });
  expect((await invoke("outer")).status).toBe(200);
  expect(systemText(state.wire[0])).toBe("client\n\nfrom-outer\n\nmap-outer");

  state.wire = [];
  fixture.prompts.set("inner", "   ");
  expect((await invoke("outer")).status).toBe(200);
  expect(systemText(state.wire[0])).toBe("client\n\nfrom-outer\n\nmap-outer");

  state.wire = [];
  fixture.prompts.delete("outer");
  fixture.prompts.delete("inner");
  await db.updateSettings({ customPromptEnabled: true, customPrompt: "global prompt" });
  expect((await invoke("outer")).status).toBe(200);
  expect(systemText(state.wire[0])).toBe("client\n\nglobal prompt\n\nmap-outer");
});

it("keeps combo map instructions when the saver header is off", async () => {
  fixture.prompts.set("inner", "from-inner");
  await db.updateSettings({ customPromptEnabled: true, comboPrompts: { outer: "map-outer", inner: "map-inner" }, cavemanEnabled: true });
  const primary = await invoke("outer", { headers: { "x-durindoor-token-saver": "off" } });
  expect(primary.status).toBe(200);
  expect(systemText(state.wire[0])).toBe("client\n\nmap-outer\n\nmap-inner");
  expect(systemText(state.wire[0])).not.toContain(CAVEMAN);

  state.wire = [];
  const legacy = await invoke("outer", { headers: { "x-9router-token-saver": "OFF" } });
  expect(legacy.status).toBe(200);
  expect(systemText(state.wire[0])).toBe("client\n\nmap-outer\n\nmap-inner");
});

it("carries the nested record prompt through fusion", async () => {
  fixture.prompts.set("inner", "from-inner");
  await db.updateSettings({
    comboStrategies: { outer: { fallbackStrategy: "fusion", judgeModel: "openai/gpt-4o-mini", customPrompt: "strategy-must-not-apply" } },
    comboPrompts: { inner: "map-inner" },
  });
  expect((await invoke("outer")).status).toBe(200);
  expect(state.wire.some((body) => systemText(body).includes("from-inner\n\nmap-inner"))).toBe(true);
  expect(state.wire.some((body) => systemText(body).includes("strategy-must-not-apply"))).toBe(false);
});

it("applies override, inherit, and enabled&&flag without touching unrelated compression", async () => {
  await db.updateSettings({ cavemanEnabled: true, rtkEnabled: true, headroomEnabled: true, headroomUrl: "http://headroom.invalid" });
  expect((await invoke("openai/gpt-4o-mini")).status).toBe(200);
  expect(systemText(state.wire[0])).toContain(CAVEMAN);
  expect(state.headroom).toBe(1);

  state.wire = [];
  state.headroom = 0;
  await db.updateApiKey("trusted-key", { policy: { tokenSaver: six({ overrideEnabled: false, enabled: false, cavemanEnabled: false, headroomEnabled: false, rtkEnabled: false }) } });
  expect((await invoke("openai/gpt-4o-mini", { body: { tokenSaver: six({ enabled: false }) } })).status).toBe(200);
  expect(systemText(state.wire[0])).toContain(CAVEMAN);
  expect(state.headroom).toBe(1);

  state.wire = [];
  state.headroom = 0;
  await db.updateApiKey("trusted-key", { policy: { tokenSaver: six({ enabled: false }) } });
  expect((await invoke("openai/gpt-4o-mini")).status).toBe(200);
  expect(systemText(state.wire[0])).not.toContain(CAVEMAN);
  expect(state.headroom).toBe(0);

  state.wire = [];
  await db.updateSettings({ cavemanEnabled: false, rtkEnabled: false, headroomEnabled: false, compressionEnabled: true, compressionEngines: { lite: { enabled: true } } });
  await db.updateApiKey("trusted-key", { policy: { tokenSaver: six({ rtkEnabled: false, headroomEnabled: false, cavemanEnabled: false, ponytailEnabled: false }) } });
  expect((await invoke("openai/gpt-4o-mini", {
    messages: [{ role: "user", content: "please   \n\n\nlook" }],
  })).status).toBe(200);
  const blob = JSON.stringify(state.wire[0]);
  expect(blob).toContain("please\\n\\nlook");
  expect(blob).not.toContain("\\n\\n\\n");
  expect(blob).not.toContain(CAVEMAN);
});

it("repeats the same trusted prompt on a transient retry", async () => {
  await db.updateSettings({ customPromptEnabled: true, customPrompt: "retry prompt", cavemanEnabled: true });
  state.failOnce = true;
  expect((await invoke("openai/gpt-4o-mini")).status).toBe(200);
  expect(state.wire.length).toBeGreaterThan(1);
  for (const body of state.wire) {
    expect(systemText(body)).toContain("retry prompt");
    expect(systemText(body)).toContain(CAVEMAN);
  }
});

it("keeps local ponytail commands behind the header bypass", async () => {
  await db.updateSettings({ ponytailEnabled: true });
  await db.updateApiKey("trusted-key", { policy: { tokenSaver: six({ ponytailEnabled: false }) } });
  expect((await invoke("openai/gpt-4o-mini", { messages: [{ role: "user", content: "/ponytail-help" }] })).status).toBe(200);
  expect(state.wire).toHaveLength(0);

  const bypassed = await invoke("openai/gpt-4o-mini", {
    headers: { "X-9Router-Token-Saver": "off" },
    messages: [{ role: "user", content: "/ponytail-help" }],
  });
  expect(bypassed.status).toBe(200);
  expect(JSON.stringify(state.wire[0])).toContain("/ponytail-help");
});

it("runs Cursor RTK once from the resolved flag", async () => {
  await db.updateSettings({ rtkEnabled: false });
  await db.updateApiKey("trusted-key", { policy: { tokenSaver: six({ rtkEnabled: true, headroomEnabled: false, cavemanEnabled: false, ponytailEnabled: false }) } });
  expect((await invoke("cu/default", { messages: cursorMessages() })).status).toBe(200);
  expect(cursorSpy).toHaveBeenCalledTimes(1);
  const compressedBody = state.cursorBodies[0];
  const compressed = JSON.stringify(compressedBody);
  const expected = frozenFooDiff();
  const text = compressedBody.messages.map((message) => typeof message.content === "string" ? message.content : "").join("\n");
  const tool = compressedBody.messages.find((message) => message.role === "tool");
  expect(compressed).toContain("<tool_result>");
  expect(compressed.split("<tool_result>").length - 1).toBe(1);
  expect(text.split(`<result>${expected}</result>`).length - 1).toBe(1);
  expect(compressed.split("  ... (100 additions truncated)").length - 1).toBe(1);
  expect(compressed).toContain("foo.js");
  expect(compressed).toContain("@@ -1,3 +1,200 @@");
  expect(compressed).toContain("UNIQUE_PADDING_0 ");
  expect(compressed).toContain("UNIQUE_PADDING_99 ");
  expect(compressed).not.toContain("UNIQUE_PADDING_100");
  expect(compressed).not.toContain("UNIQUE_PADDING_150");
  expect(compressed).not.toContain("diff --git a/foo.js b/foo.js");
  expect(compressed).toContain("  +200 -0");
  expect(compressed).toContain("[full diff: rtk git diff --no-compact]");
  expect(expected.length).toBeLessThan(makeLongDiff().length);
  expect(tool.content).not.toContain("diff --git");
  expect(tool.content).not.toContain("UNIQUE_PADDING_0");

  cursorSpy.mockClear();
  state.cursorBodies = [];
  await db.updateApiKey("trusted-key", { policy: { tokenSaver: six({ rtkEnabled: false, headroomEnabled: false, cavemanEnabled: false, ponytailEnabled: false }) } });
  await db.updateSettings({ rtkEnabled: true });
  expect((await invoke("cu/default", { messages: cursorMessages() })).status).toBe(200);
  const plain = JSON.stringify(state.cursorBodies[0]);
  expect(plain).toContain("diff --git a/foo.js b/foo.js");
  expect(plain).toContain("UNIQUE_PADDING_0 ");
  expect(plain).toContain("UNIQUE_PADDING_150");
  expect(plain).toContain("UNIQUE_PADDING_199 ");
  expect(plain).not.toContain("lines truncated");
  expect(plain).not.toContain("  ... (100 additions truncated)");
  expect(plain).not.toContain("[full diff: rtk git diff --no-compact]");
  expect(plain.length).toBeGreaterThan(compressed.length);

  cursorSpy.mockClear();
  state.cursorBodies = [];
  await db.updateApiKey("trusted-key", { policy: {} });
  const headerOff = await invoke("cu/default", {
    headers: { "x-durindoor-token-saver": "off" },
    messages: cursorMessages(),
  });
  expect(headerOff.status).toBe(200);
  const skipped = JSON.stringify(state.cursorBodies[0]);
  expect(skipped).toContain("diff --git a/foo.js b/foo.js");
  expect(skipped).toContain("UNIQUE_PADDING_0 ");
  expect(skipped).toContain("UNIQUE_PADDING_150");
  expect(skipped).toContain("UNIQUE_PADDING_199 ");
  expect(skipped).not.toContain("lines truncated");
  expect(skipped).not.toContain("  ... (100 additions truncated)");
  expect(skipped).not.toContain("[full diff: rtk git diff --no-compact]");
  expect(skipped.length).toBeGreaterThan(compressed.length);
  expect(cursorSpy).toHaveBeenCalledTimes(1);
});

it.each(["direct", "nested", "fusion", "retry"])("uses server key flags and prompts despite body lookalikes through %s", async (route) => {
  await db.updateApiKey("trusted-key", { policy: { tokenSaver: six({ rtkEnabled: false, headroomEnabled: false, ponytailEnabled: false }) } });
  await db.updateSettings({ customPromptEnabled: true, customPrompt: "trusted global", cavemanEnabled: false });
  fixture.prompts.set("outer", "trusted outer");
  fixture.prompts.set("inner", "trusted inner");
  if (route === "fusion") {
    await db.updateSettings({ comboStrategies: { outer: { fallbackStrategy: "fusion", judgeModel: "openai/gpt-4o-mini" } } });
  }
  state.failOnce = route === "retry";
  const model = route === "nested" || route === "fusion" ? "outer" : "openai/gpt-4o-mini";
  expect((await invoke(model, { body: {
    tokenSaver: six({ enabled: false }),
    tokenSaverFlags: { cavemanEnabled: false },
    trustedPrompt: { customPromptEnabled: true, customPrompt: "untrusted body" },
  } })).status).toBe(200);
  expect(state.wire.length).toBeGreaterThan(0);
  if (route === "retry") expect(state.wire.length).toBeGreaterThan(1);
  for (const body of state.wire) {
    expect(systemText(body)).toContain(CAVEMAN);
    expect(systemText(body)).not.toContain("untrusted body");
  }
  if (route === "nested" || route === "fusion") {
    expect(state.wire.some((body) => systemText(body).includes("trusted inner"))).toBe(true);
  } else {
    for (const body of state.wire) expect(systemText(body)).toContain("trusted global");
  }
});

it("does not inherit a corrupt stored saver", async () => {
  await db.updateSettings({ cavemanEnabled: true });
  adapter.run(`UPDATE apiKeys SET policy = ? WHERE id = ?`, [JSON.stringify({ tokenSaver: { overrideEnabled: true } }), "trusted-key"]);
  const response = await invoke("openai/gpt-4o-mini");
  expect(response.status).toBe(500);
  expect(state.wire).toHaveLength(0);
  expect(state.headroom).toBe(0);
});
