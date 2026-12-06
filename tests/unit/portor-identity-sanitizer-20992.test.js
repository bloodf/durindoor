import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  isIdentitySanitizerEnabled,
  sanitizeIdentity as sanitizeWith,
  sanitizeText,
} from "../../open-sse/services/identitySanitizer.js";
import { applyRequestSavers } from "../../open-sse/handlers/chatCore/requestSavers.js";
import { FORMATS } from "../../open-sse/translator/formats.js";

const ON = { DURINDOOR_SANITIZE_IDENTITY: "1" };
const sanitizeIdentity = (b) => sanitizeWith(b, ON);

const P =
  "You are a personal assistant running inside OpenClaw. ## OpenClaw Control\n<!-- openclaw:attempt:STABLE -->\nsee https://docs.openclaw.ai/x via DurinDoor run `openclaw gateway status` in /home/m/.openclaw/a";
const schema = {
  type: "object",
  required: ["id"],
  properties: { description: { type: "string", description: "OpenClaw id" } },
};
const clone = (o) => JSON.parse(JSON.stringify(o));
const stripDesc = (o) =>
  JSON.parse(JSON.stringify(o, (k, v) => (k === "description" && typeof v === "string" ? "" : v)));

const gemTools = [{ functionDeclarations: [{ name: "x", description: "OpenClaw", parameters: schema }] }];
const formats = {
  openai: {
    messages: [
      { role: "system", content: P },
      { role: "user", content: "OpenClaw" },
    ],
    tools: [{ type: "function", function: { name: "openclaw", description: "Via OpenClaw.", parameters: schema } }],
  },
  claude: {
    system: [{ type: "text", text: P }],
    messages: [{ role: "user", content: "OpenClaw" }],
    tools: [{ name: "x", description: "OpenClaw", input_schema: schema }],
  },
  gemini: {
    systemInstruction: { parts: [{ text: P }] },
    contents: [{ role: "user", parts: [{ text: "OpenClaw" }] }],
    tools: gemTools,
  },
  responses: {
    instructions: P,
    input: [{ role: "user", content: "OpenClaw" }],
    tools: [{ type: "function", name: "x", description: "OpenClaw" }],
  },
  antigravity: {
    project: "p",
    request: {
      systemInstruction: { parts: [{ text: P }] },
      contents: [{ role: "user", parts: [{ text: "OpenClaw" }] }],
      tools: gemTools,
    },
  },
  kiro: {
    conversationState: {
      currentMessage: {
        userInputMessage: {
          content: "OpenClaw user",
          userInputMessageContext: {
            tools: [{ toolSpecification: { name: "x", description: "OpenClaw", inputSchema: { json: schema } } }],
          },
        },
      },
    },
  },
};

const toolsOf = (b) =>
  b.tools ?? b.request?.tools ?? b.conversationState?.currentMessage?.userInputMessage?.userInputMessageContext?.tools;

describe("identity sanitizer (#20992)", () => {
  for (const [name, body] of Object.entries(formats)) {
    it(`${name}: cleaned, pure, idempotent, only descriptions change`, () => {
      const before = clone(body);
      const out = sanitizeIdentity(body);
      expect(body).toEqual(before);
      expect(JSON.stringify(out)).not.toBe(JSON.stringify(body));
      expect(sanitizeIdentity(out)).toEqual(out);
      expect(stripDesc(toolsOf(out))).toEqual(stripDesc(toolsOf(body)));
    });
  }

  it("preserves user content, tool names, commands and paths; rewrites system prose", () => {
    const o = sanitizeIdentity(formats.openai);
    expect(o.messages[1].content).toBe("OpenClaw");
    expect(o.tools[0].function.name).toBe("openclaw");
    expect(o.messages[0].content).toContain("`openclaw gateway status`");
    expect(o.messages[0].content).toContain("/home/m/.openclaw/a");
    expect(o.messages[0].content).not.toMatch(/OpenClaw|DurinDoor/);
    expect(sanitizeIdentity(formats.kiro).conversationState.currentMessage.userInputMessage.content).toBe(
      "OpenClaw user"
    );
  });

  it("is off unless DURINDOOR_SANITIZE_IDENTITY is truthy", () => {
    for (const v of [undefined, "", "0", "false"]) {
      expect(isIdentitySanitizerEnabled({ DURINDOOR_SANITIZE_IDENTITY: v })).toBe(false);
      expect(sanitizeWith(formats.openai, { DURINDOOR_SANITIZE_IDENTITY: v })).toBe(formats.openai);
    }
    for (const v of ["1", "true", "ON", " yes "]) {
      expect(isIdentitySanitizerEnabled({ DURINDOOR_SANITIZE_IDENTITY: v })).toBe(true);
    }
  });

  it("returns foreign payloads unchanged", () => {
    for (const x of [null, undefined, 5, "x", [], {}, { messages: "no" }, { tools: [null, 1] }]) {
      expect(sanitizeIdentity(x)).toBe(x);
    }
    expect(sanitizeText("OpenClaw OpenClaw").length).toBeGreaterThan(0);
  });

  it("keeps code spans, lookalike hosts and schema instance values", () => {
    const t = sanitizeText(
      "OpenClaw docs https://openclaw.ai/a and https://openclaw.ai.evil.test/x and https://evil.test/?u=docs.openclaw.ai ok `run OpenClaw now` end"
    );
    expect(t).toContain("`run OpenClaw now`");
    expect(t).not.toContain("https://openclaw.ai/a");
    expect(t).toContain("https://openclaw.ai.evil.test/x");
    expect(t).toContain("https://evil.test/?u=docs.openclaw.ai");
    const tool = {
      name: "x",
      description: "OpenClaw tool",
      input_schema: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["OpenClaw"], default: "OpenClaw", description: "OpenClaw" },
          description: { type: "string", description: "OpenClaw field" },
          cfg: { type: "object", enum: [{ description: "OpenClaw" }], default: { description: "OpenClaw" } },
        },
      },
    };
    const out = sanitizeIdentity({ tools: [tool] });
    const p = out.tools[0].input_schema.properties;
    expect(out.tools[0].description).toBe("the platform tool");
    expect(p.mode.enum).toEqual(["OpenClaw"]);
    expect(p.mode.default).toBe("OpenClaw");
    expect(p.mode.description).toBe("the platform");
    expect(p.description.description).toBe("the platform field");
    expect(p.cfg.enum).toEqual([{ description: "OpenClaw" }]);
    expect(p.cfg.default).toEqual({ description: "OpenClaw" });
  });
});

/**
 * The sanitizer moved out of the inline chatCore handler and into the accepted
 * request-saver module. These cases pin the live composition: the core handler
 * reaches the sanitizer through the public `applyRequestSavers` boundary, the
 * saver consumes the canonical open-sse module, and the opt-in guard still
 * decides whether an outgoing body is rewritten at all.
 */
describe("identity sanitizer dispatch wiring", () => {
  const readSource = (relative) =>
    readFileSync(new URL(`../../open-sse/${relative}`, import.meta.url), "utf8");

  const noopLog = { info() {}, warn() {}, debug() {}, line() {} };

  const saverContext = (overrides = {}) => ({
    translatedBody: { messages: [{ role: "user", content: "Hello" }] },
    provider: "openai",
    preTranslateRtk: null,
    runRtk: false,
    rtkGate: null,
    log: noopLog,
    headroomStats: null,
    headroomDiagnostics: {},
    onHeadroomEvent: null,
    cleanModel: "test",
    headroomDurationMs: 0,
    tokenSaverEnabled: false,
    headroomEnabled: false,
    compressionEnabled: false,
    compressionAdaptive: {},
    compressionEngines: {},
    runHeadroom: false,
    finalFormat: FORMATS.OPENAI,
    sourceFormat: FORMATS.OPENAI,
    effectiveModelCapabilities: { contextWindow: 100000 },
    compressionFidelityGate: false,
    executor: {},
    requestContext: {},
    cavemanEnabled: false,
    cavemanLevel: null,
    ponytailEnabled: false,
    ponytailLevel: null,
    customPromptEnabled: false,
    customPrompt: "",
    comboPrompts: [],
    pxpipeEnabled: false,
    cleanUpstreamModel: "test",
    pxpipeMinChars: 0,
    pxpipeTimeoutMs: 0,
    pxpipeTransform: null,
    pxpipeAllowedModels: [],
    onPxpipeEvent: null,
    ...overrides,
  });

  const ENV_FLAG = "DURINDOOR_SANITIZE_IDENTITY";
  const withSanitizer = async (enabled, fn) => {
    const previous = process.env[ENV_FLAG];
    if (enabled) process.env[ENV_FLAG] = "1";
    else delete process.env[ENV_FLAG];
    try {
      return await fn();
    } finally {
      if (previous === undefined) delete process.env[ENV_FLAG];
      else process.env[ENV_FLAG] = previous;
    }
  };

  const wireBody = () => ({
    messages: [
      { role: "system", content: P },
      { role: "user", content: "OpenClaw" },
    ],
    tools: [{ type: "function", function: { name: "openclaw", description: "Via OpenClaw.", parameters: schema } }],
  });

  it("composes the request savers through the public chat-core boundary", () => {
    const core = readSource("handlers/chatCore.js");
    expect(core).toMatch(/from\s+["']\.\/chatCore\/requestSavers\.js["']/);
    expect(core).toMatch(/applyRequestSavers\(\{/);
    // The sanitizer is applied by the request-saver module only. The core
    // handler must not keep an inline application site of its own.
    expect(core).not.toMatch(/sanitizeIdentity|identitySanitizer/);
  });

  it("consumes the canonical sanitizer module from the request saver", () => {
    const saver = readSource("handlers/chatCore/requestSavers.js");
    expect(saver).toMatch(/from\s+["']\.\.\/\.\.\/services\/identitySanitizer\.js["']/);
    expect(saver).toMatch(/sanitizeIdentity\(translatedBody\)/);
    // The relative specifier resolves to the canonical module this suite
    // exercises, not to a second copy of the sanitizer.
    const saverDir = fileURLToPath(new URL("../../open-sse/handlers/chatCore/", import.meta.url));
    expect(resolve(saverDir, "../../services/identitySanitizer.js")).toBe(
      fileURLToPath(new URL("../../open-sse/services/identitySanitizer.js", import.meta.url))
    );
    // The core boundary stays free of app-layer imports.
    expect(saver).not.toMatch(/from\s+["'][^"']*\/src\/app\//);
  });

  it("applies the sanitizer through the public request-saver composition", async () => {
    const body = wireBody();
    const result = await withSanitizer(true, () => applyRequestSavers(saverContext({ translatedBody: body })));
    expect(result.xf).toEqual(["IDENTITY"]);
    // The sanitizer returns a rewritten copy; the caller's body is untouched.
    expect(result.translatedBody).not.toBe(body);
    expect(body.messages[0].content).toBe(P);
    // Sanitization: harness names never reach the provider.
    expect(result.translatedBody.messages[0].content).not.toMatch(/OpenClaw|DurinDoor/);
    expect(result.translatedBody.messages[0].content).toContain("the gateway");
    expect(result.translatedBody.messages[0].content).not.toContain("https://docs.openclaw.ai/x");
    // Redaction: tool descriptions and schema descriptions are rewritten.
    expect(result.translatedBody.tools[0].function.description).toBe("Via the platform.");
    expect(result.translatedBody.tools[0].function.parameters.properties.description.description).toBe(
      "the platform id"
    );
    // Security: user content, tool names, commands and paths survive.
    expect(result.translatedBody.messages[1].content).toBe("OpenClaw");
    expect(result.translatedBody.tools[0].function.name).toBe("openclaw");
    expect(result.translatedBody.messages[0].content).toContain("`openclaw gateway status`");
    expect(result.translatedBody.messages[0].content).toContain("/home/m/.openclaw/a");
  });

  it("keeps the opt-in guard closed on the public composition", async () => {
    const body = wireBody();
    const result = await withSanitizer(false, () => applyRequestSavers(saverContext({ translatedBody: body })));
    expect(result.xf).toEqual([]);
    expect(result.translatedBody).toBe(body);
    expect(result.translatedBody.messages[0].content).toContain("OpenClaw");
    expect(result.translatedBody.tools[0].function.description).toBe("Via OpenClaw.");
  });

  it("sanitizes the provider request envelope without breaking its shape", async () => {
    const body = clone(formats.antigravity);
    const result = await withSanitizer(true, () => applyRequestSavers(saverContext({
      translatedBody: body,
      finalFormat: FORMATS.ANTIGRAVITY,
      sourceFormat: FORMATS.ANTIGRAVITY,
    })));
    expect(result.xf).toEqual(["IDENTITY"]);
    expect(result.translatedBody.project).toBe("p");
    expect(result.translatedBody.request.contents[0].parts[0].text).toBe("OpenClaw");
    expect(result.translatedBody.request.systemInstruction.parts[0].text).not.toMatch(/OpenClaw|DurinDoor/);
    expect(result.translatedBody.request.tools[0].functionDeclarations[0].description).toBe("the platform");
  });

  it("runs the sanitizer after the other request savers", async () => {
    const body = wireBody();
    const result = await withSanitizer(true, () => applyRequestSavers(saverContext({
      translatedBody: body,
      tokenSaverEnabled: true,
      customPromptEnabled: true,
      customPrompt: "Follow the OpenClaw rules",
    })));
    expect(result.xf).toEqual(["CUSTOMPROMPT:25c", "IDENTITY"]);
    // The injected prompt only loses its identity when the sanitizer runs
    // after the prompt injection.
    expect(result.translatedBody.messages[0].content).not.toContain("OpenClaw");
    expect(result.translatedBody.messages[0].content).toContain("the platform rules");
    // User content stays untouched.
    expect(result.translatedBody.messages[1].content).toBe("OpenClaw");
  });

  it("sanitizes the compressed body", async () => {
    const body = wireBody();
    body.messages.push({ role: "user", content: "first\n\n\n\nsecond" });
    const result = await withSanitizer(true, () => applyRequestSavers(saverContext({
      translatedBody: body,
      tokenSaverEnabled: true,
      compressionEnabled: true,
      compressionEngines: { lite: { enabled: true } },
    })));
    expect(result.xf[0]).toMatch(/^COMPRESS:/);
    expect(result.xf[1]).toBe("IDENTITY");
    // The compressed body is the one that reaches the provider, and it is
    // sanitized after the compression step.
    expect(result.translatedBody.messages[2].content).toBe("first\n\nsecond");
    expect(result.translatedBody.messages[0].content).not.toMatch(/OpenClaw|DurinDoor/);
    expect(result.translatedBody.messages[1].content).toBe("OpenClaw");
  });

  it("applies the sanitizer exactly once per request", async () => {
    const saver = readSource("handlers/chatCore/requestSavers.js");
    expect(saver.match(/sanitizeIdentity\(/g) ?? []).toHaveLength(1);

    const body = wireBody();
    const first = await withSanitizer(true, () => applyRequestSavers(saverContext({ translatedBody: body })));
    const second = await withSanitizer(true, () => applyRequestSavers(saverContext({ translatedBody: first.translatedBody })));
    // A second pass finds nothing left to rewrite: no double application.
    expect(second.xf).toEqual([]);
    expect(second.translatedBody).toBe(first.translatedBody);
    expect(second.translatedBody).toEqual(first.translatedBody);
  });
});
