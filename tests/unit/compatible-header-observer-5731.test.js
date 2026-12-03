import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import "../translator/registerAll.js";

const originalCwd = process.cwd();
const originalLogging = process.env.ENABLE_REQUEST_LOGS;
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "header-observer-5731-"));
const marker = "synthetic-neutral-5731-value";
const key = "synthetic-api-5731-value";
let handleChatCore;

beforeAll(async () => {
  process.chdir(temp);
  process.env.ENABLE_REQUEST_LOGS = "true";
  ({ handleAppChatCore: handleChatCore } = await import("../../src/sse/services/chatCoreRuntime.js"));
});

afterAll(() => {
  vi.unstubAllGlobals();
  process.chdir(originalCwd);
  if (originalLogging === undefined) delete process.env.ENABLE_REQUEST_LOGS;
  else process.env.ENABLE_REQUEST_LOGS = originalLogging;
  fs.rmSync(temp, { recursive: true, force: true });
});

function readLog(name) {
  const dirs = fs.readdirSync(path.join(temp, "logs"), { withFileTypes: true }).filter((entry) => entry.isDirectory());
  expect(dirs.length).toBe(1);
  return JSON.parse(fs.readFileSync(path.join(temp, "logs", dirs[0].name, name), "utf8"));
}

describe("compatible request observer boundary", () => {
  it("records the selected request and masks named credentials while retaining neutral client values", async () => {
    const calls = [];
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ id: "chatcmpl-test", object: "chat.completion", model: "fixture", choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }), { status: 200, headers: { "content-type": "application/json", "x-custom": marker, "x-api-key": key } });
    }));
    const body = { model: "fixture", messages: [{ role: "user", content: "hello" }], stream: false };
    const result = await handleChatCore({
      body, modelInfo: { provider: "openai-compatible-chat-observer", model: "fixture" },
      credentials: { id: "account-a", apiKey: key, providerSpecificData: { baseUrl: "https://selected.example.test/v1", apiType: "chat", customHeaders: [{ name: "X-Custom", value: marker }] } },
      connectionId: "account-a", clientRawRequest: { endpoint: "/v1/chat/completions", body, headers: { "x-custom": marker, authorization: `Bearer ${key}`, "x-api-key": key } },
      rtkEnabled: false, headroomEnabled: false, compressionEnabled: false,
    });
    expect(result.response.status).toBe(200);
    expect((await result.response.json()).choices[0].message.content).toBe("ok");
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe("https://selected.example.test/v1/chat/completions");
    expect(calls[0].init.redirect).toBe("error");
    const sent = new Headers(calls[0].init.headers);
    expect(sent.has("x-custom")).toBe(false);
    expect(sent.get("authorization") === `Bearer ${key}`).toBe(true);
    const client = readLog("1_req_client.json");
    const target = readLog("4_req_target.json");
    const response = readLog("5_res_provider.json");
    expect(client.headers["x-custom"] === marker).toBe(true);
    expect(JSON.stringify(client).includes(key)).toBe(false);
    expect(JSON.stringify(target).includes(key)).toBe(false);
    expect(JSON.stringify(target).includes(marker)).toBe(false);
    expect(response.headers["x-custom"] === marker).toBe(true);
    expect(JSON.stringify(response).includes(key)).toBe(false);
  });
});
