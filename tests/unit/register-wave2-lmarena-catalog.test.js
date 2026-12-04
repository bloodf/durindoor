// register-wave2-lmarena-catalog: the Arena (lmarena) registry lists the 48
// source chat rows (Text + Search, never Image) and the executor resolves the
// requested model to its pinned Arena UUID before it reads the cookie. Every
// credential is synthetic, global.fetch throws if called, and the Arena TLS
// client is an injected mock.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const tls = vi.hoisted(() => vi.fn());
vi.mock("../../open-sse/services/lmarenaTlsClient.js", () => ({ tlsFetchLMArena: tls }));

import entry, { cookieCaptureProfile } from "../../open-sse/providers/registry/lmarena.js";
import { LmarenaExecutor } from "../../open-sse/executors/lmarena.js";
import {
  LMARENA_CHAT_MODEL_IDS,
  LMARENA_CHAT_MODELS,
} from "../../open-sse/services/providerParity/native-lmarena-chat-catalog/config.js";
import { LMARENA_IMAGE_MODELS } from "../../open-sse/services/providerParity/native-lmarena-image/config.js";

const ROOT = new URL("../../", import.meta.url);
const registration = JSON.parse(readFileSync(new URL(
  "open-sse/services/providerParity/native-lmarena-chat-catalog/registration.json", ROOT), "utf8"));
const URL_ = "https://arena.ai/nextjs-api/stream/create-evaluation";
const COOKIE = "arena-auth-prod-v1=SYNTHETIC-wave2-arena-session";
const LOG = { debug() {}, info() {}, warn() {}, error() {} };
const WIRE = `data: ${JSON.stringify({ text: "hi" })}\n\n`;

const EXISTING = [
  { id: "amazon.nova-pro-v1:0", name: "amazon.nova-pro-v1:0", contextLength: 300000, supportsVision: true },
  { id: "claude-haiku-4-5-20251001", name: "Claude Haiku 4.5", contextLength: 200000 },
  { id: "claude-sonnet-5", name: "Claude Sonnet 5", contextLength: 1000000, supportsVision: true },
  { id: "deepseek-v4-pro-thinking", name: "DeepSeek V4 Pro Thinking", contextLength: 1000000 },
  { id: "gemini-3.1-pro-preview", name: "Gemini 3.1 Pro Preview", contextLength: 1000000, supportsVision: true },
  { id: "gpt-oss-120b", name: "GPT OSS 120B", contextLength: 131000 },
  { id: "gpt-5.2-high", name: "GPT 5.2 High", contextLength: 1000000, supportsVision: true },
];

let fetchSpy;
beforeEach(() => {
  fetchSpy = vi.fn(async () => { throw new Error("network is closed in this test"); });
  vi.stubGlobal("fetch", fetchSpy);
  tls.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function run(model, extra = {}) {
  return new LmarenaExecutor().execute({
    model, body: { messages: [{ role: "user", content: "hi" }] }, stream: false, credentials: { cookie: COOKIE }, log: LOG, ...extra,
  });
}

describe("registry", () => {
  it("lists the 48 source chat rows in source order and no Image row", () => {
    expect(entry.models).toHaveLength(48);
    expect(entry.models.map((m) => m.id)).toEqual(LMARENA_CHAT_MODEL_IDS);
    expect(registration.models.map((m) => m.id)).toEqual(LMARENA_CHAT_MODEL_IDS);
    const imageIds = new Set(LMARENA_IMAGE_MODELS.map((m) => m.id));
    for (const m of entry.models) expect(imageIds.has(m.id), m.id).toBe(false);
    const categories = LMARENA_CHAT_MODELS.map((m) => m.category);
    expect(categories.filter((c) => c === "Text")).toHaveLength(42);
    expect(categories.filter((c) => c === "Search")).toHaveLength(6);
  });

  it("keeps the 7 existing rows' name and contextLength", () => {
    for (const existing of EXISTING) {
      expect(entry.models.find((m) => m.id === existing.id), existing.id).toMatchObject(existing);
    }
    expect(entry.models.filter((m) => Number.isFinite(m.contextLength))).toHaveLength(7);
  });

  it("keeps provider id, alias, cookie auth, cookie import and serviceKinds", () => {
    expect(entry).toMatchObject({
      id: "lmarena", alias: "lma", category: "webCookie", authType: "cookie", serviceKinds: ["llm"], passthroughModels: true,
      transport: { baseUrl: URL_, format: "openai", executor: "lmarena", authType: "cookie" },
    });
    expect(entry.cookieImport).toMatchObject({ ...cookieCaptureProfile, extensionCapture: true });
    expect(cookieCaptureProfile.cookieNames).toEqual(["arena-auth-prod-v1"]);
  });

  it("marks the module registered", () => {
    expect(registration).toMatchObject({ status: "registered", registeredBy: "register-wave2-lmarena-catalog" });
  });
});

describe("executor model resolution (injected TLS fetch)", () => {
  async function sentModelAId(model) {
    tls.mockResolvedValueOnce({ status: 200, text: WIRE });
    const result = await run(model);
    expect(result.response.status).toBe(200);
    expect(tls).toHaveBeenCalledTimes(1);
    const [url, init] = tls.mock.calls[0];
    expect(url).toBe(URL_);
    expect(init.headers.Cookie).toBe(COOKIE);
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ mode: "direct-battle", modality: "chat" });
    tls.mockReset();
    return body.modelAId;
  }

  it("sends the pinned UUID for every one of the 48 rows", async () => {
    for (const row of LMARENA_CHAT_MODELS) {
      expect(await sentModelAId(row.id), row.id).toBe(row.arenaId);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("strips one lmarena/, lma/ or arena/ prefix", async () => {
    for (const prefix of ["lmarena/", "lma/", "arena/", "LMArena/"]) {
      expect(await sentModelAId(`${prefix}deepseek-v4-pro-thinking`), prefix).toBe("019dc1c1-c62d-7b70-85a1-e0565e29fce1");
    }
  });

  it("resolves the shared grok-4.3 public name to the Text row", async () => {
    expect(await sentModelAId("grok-4.3")).toBe("019f42aa-9c3b-76d1-8bdf-2e883b1ca227");
    expect(await sentModelAId("grok-4.3/search")).toBe("019de22d-1445-7296-9c88-a5877bc66ef8");
  });

  it("matches display names case-insensitively", async () => {
    expect(await sentModelAId("Claude-Sonnet-5-High")).toBe("019f19f2-41f1-7c6d-9891-48d02fd9952c");
    expect(await sentModelAId("gemma-4-31b")).toBe("019d2cd2-dd83-75ab-a421-d0ba2e22b1e3");
  });

  it.each([
    ["no-such-arena-model", "lmarena_unknown_model"],
    ["gpt-image-1", "lmarena_image_model_not_chat"],
    ["", "lmarena_invalid_model"],
  ])("refuses %j with a 400 and no send", async (model, code) => {
    const credentials = { get cookie() { throw new Error("cookie read before resolution"); } };
    const result = await run(model, { credentials });
    expect(result.response.status).toBe(400);
    expect(result.transformedBody).toBeNull();
    const payload = await result.response.json();
    expect(payload.error).toMatchObject({ type: "invalid_request_error", code });
    if (model) expect(JSON.stringify(payload)).not.toContain(model);
    expect(tls).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("still requires the cookie for a resolved model", async () => {
    const result = await run("claude-sonnet-5", { credentials: {} });
    expect(result.response.status).toBe(401);
    expect(tls).not.toHaveBeenCalled();
  });
});
