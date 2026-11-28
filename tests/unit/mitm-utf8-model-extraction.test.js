// #2784: the MITM model extractor told text from binary with an ASCII ratio,
// so valid UTF-8 JSON (CJK, emoji) counted as binary and the model was lost.
// The harness below evaluates the real src/mitm/server.js source with every
// dependency inert, so no listener, certificate, host file, DNS lookup,
// process launch or upstream request can happen while the extractor runs.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const serverSource = readFileSync(new URL("../../src/mitm/server.js", import.meta.url), "utf8");

const CHAT_URL = "/v1/chat/completions";
const MODEL = "gpt-5.6";
const CJK_PROMPT = "请用中文回答这个问题。".repeat(8);
const EMOJI_PROMPT = "🚀🌏✨".repeat(20);

/** AWS EventStream-like frame: length prefix, control bytes and invalid UTF-8. */
function binaryBody() {
  return Buffer.from([
    0x00, 0x00, 0x01, 0x2a, 0xff, 0xfe, 0xfd, 0x00,
    0x00, 0x01, 0x02, 0x03, 0x00, 0xff, 0xfe, 0xfd,
  ]);
}

function inertHarness() {
  const calls = { exit: 0, logged: 0 };
  const processStub = {
    env: {},
    // The MITM entry marker is absent, so the module cannot start itself.
    argv: ["node", "mitm-utf8-harness"],
    platform: process.platform,
    exit() {
      calls.exit += 1;
      throw new Error("the MITM harness must never exit the process");
    },
    on() { return processStub; },
  };
  const stubs = {
    // Transport, filesystem, DNS, crypto and util stay inert: the module may
    // not open a listener, read host data, resolve a name or forward a request.
    https: {},
    http2: {},
    tls: {},
    fs: {},
    dns: {},
    crypto: { createHmac: () => ({ update: () => ({ digest: () => "" }) }) },
    util: { promisify: (fn) => fn },
    "node-forge": { pki: {} },
    "./logger": {
      log() {},
      err() { calls.logged += 1; },
      dumpRequest() {},
      createResponseDumper: () => null,
      clearDumpDir() {},
    },
    "./config": {
      IS_DEV: false,
      MITM_ENTRY_ARG: "--durindoor-mitm-entry",
      MITM_NODE_PORT: 8443,
      TARGET_HOSTS: [],
      MODEL_SYNONYMS: {},
      MODEL_PATTERNS: {},
      MODEL_NO_MAP: {},
      getToolForHost: () => null,
      isChatRequest: () => false,
    },
    "./cert/generate": { getCertForDomain: () => null },
    "./serverBootstrap": { loadRootCATls: async () => ({ key: Buffer.alloc(0), cert: Buffer.alloc(0), rootCAPem: "" }) },
    "./dbReader": { getMitmAlias: () => null },
    "./antigravityIdeVersion": { applyAntigravityIdeVersionOverride: (bodyBuffer) => ({ bodyBuffer, headers: {} }) },
    "./peerOwner": { createPeerOwnerVerifier: () => async () => true },
    "./launchGate": { waitForLaunchAuthorization: async () => true },
    "./handlers/antigravity": { intercept() {} },
    "./handlers/copilot": { intercept() {} },
    "./handlers/kiro": { intercept() {} },
    "./handlers/cursor": { intercept() {} },
  };
  const requireStub = (name) => {
    if (!Object.prototype.hasOwnProperty.call(stubs, name)) {
      throw new Error(`unexpected MITM dependency: ${name}`);
    }
    return stubs[name];
  };
  const sandboxModule = { exports: {} };
  vm.runInNewContext(serverSource, {
    module: sandboxModule,
    exports: sandboxModule.exports,
    require: requireStub,
    process: processStub,
    console,
    Buffer,
    TextDecoder,
    URL,
    setTimeout,
    clearTimeout,
    globalThis: {},
  }, { filename: "src/mitm/server.js" });
  return { server: sandboxModule.exports, calls };
}

const { server, calls } = inertHarness();

function chatBody(content) {
  return Buffer.from(JSON.stringify({ model: MODEL, messages: [{ role: "user", content }] }), "utf8");
}

describe("MITM UTF-8 model extraction (#2784)", () => {
  it("extracts the model from ASCII, CJK, emoji and escaped JSON bodies", () => {
    const ascii = chatBody("hello world");
    const cjk = chatBody(CJK_PROMPT);
    const emoji = chatBody(EMOJI_PROMPT);
    const escaped = Buffer.from(
      `{"model":"${MODEL}","messages":[{"role":"user","content":"\\u8bf7\\u7528\\u4e2d\\u6587\\u56de\\u7b54\\u3002"}]}`,
      "utf8",
    );

    expect(server.extractModel(CHAT_URL, ascii)).toBe(MODEL);
    expect(server.extractModel(CHAT_URL, cjk)).toBe(MODEL);
    expect(server.extractModel(CHAT_URL, emoji)).toBe(MODEL);
    expect(server.extractModel(CHAT_URL, escaped)).toBe(MODEL);
    expect(escaped.every((byte) => byte <= 0x7e)).toBe(true);
  });

  it("extracts the model regardless of JSON property order", () => {
    const modelFirst = chatBody(CJK_PROMPT);
    const contentFirst = Buffer.from(JSON.stringify({
      messages: [{ role: "user", content: CJK_PROMPT }],
      model: MODEL,
    }), "utf8");

    expect(server.extractModel(CHAT_URL, modelFirst)).toBe(MODEL);
    expect(server.extractModel(CHAT_URL, contentFirst)).toBe(MODEL);
  });

  it("keeps a body whose binary sample splits a multibyte character", () => {
    // The binary check samples the first 100 bytes, so a CJK character that
    // straddles that boundary leaves a truncated sequence in the sample.
    const prefix = `{"model":"${MODEL}","messages":[{"role":"user","content":"`;
    const padding = "A".repeat(100 - prefix.length - 1);
    const body = Buffer.from(`${prefix}${padding}${CJK_PROMPT}"}]}`, "utf8");

    expect(body[99] >= 0xc0).toBe(true);
    expect(body[100] >= 0x80 && body[100] <= 0xbf).toBe(true);
    // The truncated sample alone is not decodable, which is why the source
    // validates the whole body instead of the sample.
    expect(() => new TextDecoder("utf-8", { fatal: true }).decode(body.slice(0, 100))).toThrow();
    expect(server.isBinaryData(body)).toBe(false);
    expect(server.extractModel(CHAT_URL, body)).toBe(MODEL);
  });

  it("keeps URL-derived and tiered thinking extraction with a UTF-8 body", () => {
    const tiered = Buffer.from(JSON.stringify({
      request: {
        generationConfig: { thinkingConfig: { thinkingLevel: "high" } },
        contents: [{ role: "user", parts: [{ text: CJK_PROMPT }] }],
      },
    }), "utf8");

    expect(server.extractModel(
      "/v1internal/models/gemini-3.8-flash-tiered:streamGenerateContent",
      tiered,
    )).toBe("gemini-3.8-flash-high");
    expect(server.extractModel(
      "/v1/models/gemini-3.7-flash:generateContent",
      tiered,
    )).toBe("gemini-3.7-flash");
    // A binary body keeps the raw URL id: the tier is only known from JSON.
    expect(server.extractModel(
      "/v1internal/models/gemini-3.8-flash-tiered:streamGenerateContent",
      binaryBody(),
    )).toBe("gemini-3.8-flash-tiered");
  });

  it("keeps the Kiro conversationState model with a UTF-8 body", () => {
    const kiro = Buffer.from(JSON.stringify({
      conversationState: {
        currentMessage: {
          userInputMessage: { modelId: "claude-sonnet-4-5", content: { text: CJK_PROMPT } },
        },
      },
    }), "utf8");

    expect(server.extractModel("/generateAssistantResponse", kiro)).toBe("claude-sonnet-4-5");
  });

  it("falls back for empty, invalid and binary bodies", () => {
    const empty = Buffer.alloc(0);
    const invalid = Buffer.from("not json", "utf8");
    const binary = binaryBody();

    expect(server.isBinaryData(binary)).toBe(true);
    expect(server.extractModel(CHAT_URL, empty)).toBeNull();
    expect(server.extractModel(CHAT_URL, invalid)).toBeNull();
    expect(server.extractModel(CHAT_URL, binary)).toBeNull();
    expect(server.extractModel("/v1/models/gemini-3.7-flash:generateContent", empty)).toBe("gemini-3.7-flash");
    expect(server.extractModel("/v1/models/gemini-3.7-flash:generateContent", invalid)).toBe("gemini-3.7-flash");
    expect(server.extractModel("/v1/models/gemini-3.7-flash:generateContent", binary)).toBe("gemini-3.7-flash");
  });

  it("keeps the alias contract for a model extracted from a UTF-8 body", () => {
    const aliases = { [MODEL]: { type: "mitm", provider: "openai", model: "gpt-5.6-sol" } };
    const model = server.extractModel(CHAT_URL, chatBody(CJK_PROMPT));

    expect(model).toBe(MODEL);
    expect(server.getMappedOverride("copilot", model, aliases)).toEqual({
      type: "mitm",
      provider: "openai",
      model: "gpt-5.6-sol",
    });
  });

  it("leaves the request body bytes untouched", () => {
    const body = chatBody(CJK_PROMPT);
    const before = Buffer.from(body);

    server.extractModel(CHAT_URL, body);

    expect(body.equals(before)).toBe(true);
    expect(body.length).toBe(before.length);
  });

  it("never starts the MITM server and exposes the extractor helpers", async () => {
    await new Promise((resolve) => setImmediate(resolve));

    expect(calls.exit).toBe(0);
    expect(calls.logged).toBe(0);
    expect(server.extractModel).toBeTypeOf("function");
    expect(server.isBinaryData).toBeTypeOf("function");
  });
});
