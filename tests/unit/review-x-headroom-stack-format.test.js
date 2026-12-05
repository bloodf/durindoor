import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCompressionSeam } from "../../open-sse/handlers/chatCore/compressionHook.js";
import { resetHeadroomCircuit } from "../../open-sse/rtk/headroomCircuit.js";
import { getEngine } from "../../open-sse/services/compression/index.js";

describe("headroom stack format and duplicate-stage guard", () => {
  let apply;
  let deps;

  beforeEach(() => {
    apply = vi.fn(async (body) => ({ body, compressed: false }));
    const engine = {
      id: "headroom",
      apply,
      isConfigured: () => true,
      getConfigSchema: () => [],
      validateConfig: () => ({ valid: true })
    };
    deps = {
      isEngineAvailable: () => true,
      getEngine: () => engine,
      deriveDefaultPlan: () => ({ mode: "stacked", stackedPipeline: [{ engine: "headroom" }] }),
      resolveAdaptivePlan: ({ basePlan }) => basePlan,
      planToEngineIds: () => ["headroom"]
    };
  });

  it("passes Claude format through the headroom step config", async () => {
    const body = { model: "claude-test", max_tokens: 32, system: "help", messages: [{ role: "user", content: "hello" }] };
    await runCompressionSeam(body, deps, {
      enabled: true,
      engines: { headroom: { enabled: true, url: "https://compress.test" } }
    });
    expect(apply).toHaveBeenCalledWith(body, expect.objectContaining({
      config: expect.objectContaining({ format: "claude" }),
      stepConfig: expect.objectContaining({ format: "claude" })
    }));
  });

  it("skips headroom when the legacy headroom stage already ran", async () => {
    const body = { model: "claude-test", messages: [{ role: "user", content: "already compressed" }] };
    await runCompressionSeam(body, deps, {
      enabled: true,
      applyOpts: { headroomApplied: true },
      engines: { headroom: { enabled: true, url: "https://compress.test" } }
    });
    expect(apply).not.toHaveBeenCalled();
  });
});

// Real seam, planner, adaptive resolver and headroom adapter. Only the proxy
// transport (global fetch) is replaced, so nothing leaves the process.
describe("headroom stack configuration with the real adapter (#2289)", () => {
  const url = "https://compress.test";
  const longText = "please summarise the quarterly gateway report ".repeat(40);
  let proxy;
  let log;

  const openaiBody = () => ({ model: "gpt-test", messages: [{ role: "user", content: longText }] });
  // Plan boundary only: dispatch headroom even where the real planner would not,
  // so the adapter's own configuration gate decides the outcome.
  const forcedPlan = { deriveDefaultPlan: () => ({ mode: "stacked", stackedPipeline: [{ engine: "headroom" }] }) };

  beforeEach(() => {
    resetHeadroomCircuit();
    log = { warn: vi.fn(), debug: vi.fn() };
    proxy = vi.fn(async (_endpoint, init) => {
      const messages = JSON.parse(init.body).messages.map((message) =>
        message.role === "user" ? { ...message, content: "short" } : message);
      return new Response(JSON.stringify({ messages, tokens_before: 1000, tokens_after: 100, tokens_saved: 900 }));
    });
    vi.stubGlobal("fetch", proxy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetHeadroomCircuit();
  });

  it("executes an enabled headroom engine with a URL and leaves the caller body untouched", async () => {
    const body = openaiBody();
    const before = structuredClone(body);
    const result = await runCompressionSeam(body, undefined, {
      enabled: true,
      engines: { headroom: { enabled: true, url } },
      log
    });
    expect(proxy).toHaveBeenCalledTimes(1);
    expect(proxy.mock.calls[0][0]).toBe(`${url}/v1/compress`);
    expect(result.body.messages).toEqual([{ role: "user", content: "short" }]);
    expect(result.headerValue).toMatch(/^headroom\|[\d.]+%$/);
    expect(body).toEqual(before);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("keeps the Claude target format on the real transport path", async () => {
    const body = { model: "claude-test", max_tokens: 32, system: "help", messages: [{ role: "user", content: longText }] };
    const result = await runCompressionSeam(body, undefined, {
      enabled: true,
      engines: { headroom: { enabled: true, url } },
      log
    });
    expect(JSON.parse(proxy.mock.calls[0][1].body).messages[0].role).toBe("system");
    expect(result.body.system).toBe("help");
    expect(result.body.messages).toEqual([{ role: "user", content: [{ type: "text", text: "short" }] }]);
    expect(result.headerValue).toMatch(/^headroom\|/);
  });

  it.each([
    ["enabled is false", { enabled: false, url }, false],
    ["enabled is missing", { url }, false],
    ["the URL is missing", { enabled: true }, false],
    ["the URL is empty", { enabled: true, url: "" }, false],
    ["enabled is a string", { enabled: "true", url }, true],
    ["enabled is a number", { enabled: 1, url }, true],
    ["enabled is null", { enabled: null, url }, true],
    ["the URL is not a string", { enabled: true, url: 42 }, true]
  ])("does not call the proxy when %s", async (_name, entry, invalid) => {
    const body = openaiBody();
    const result = await runCompressionSeam(body, forcedPlan, { enabled: true, engines: { headroom: entry }, log });
    expect(proxy).not.toHaveBeenCalled();
    expect(result.body).toBe(body);
    expect(result.headerValue).toBeNull();
    if (invalid) expect(log.warn).toHaveBeenCalledWith("COMPRESS", expect.stringContaining("engine headroom options ignored"));
    else expect(log.warn).not.toHaveBeenCalled();
  });

  it("stays a no-op when the master switch is off", async () => {
    const body = openaiBody();
    const result = await runCompressionSeam(body, undefined, { enabled: false, engines: { headroom: { enabled: true, url } } });
    expect(proxy).not.toHaveBeenCalled();
    expect(result.body).toBe(body);
    expect(result.headerValue).toBeNull();
  });

  it("does not retry after the legacy headroom stage", async () => {
    const body = openaiBody();
    const result = await runCompressionSeam(body, undefined, {
      enabled: true,
      applyOpts: { headroomApplied: true },
      engines: { headroom: { enabled: true, url } }
    });
    expect(proxy).not.toHaveBeenCalled();
    expect(result.body).toBe(body);
  });

  it.each([
    ["enabled with a URL", { enabled: true, url }, false, "headroom"],
    ["disabled", { enabled: false, url }, false, "none"],
    ["missing enabled", { url }, false, "none"],
    ["missing a URL", { enabled: true }, false, "none"],
    ["invalid", { enabled: "true", url }, false, "none"],
    ["already applied by the legacy stage", { enabled: true, url }, true, "none"]
  ])("reports truthful adaptive availability when headroom is %s", async (_name, entry, headroomApplied, stages) => {
    // An empty base plan makes headroom an escalation candidate.
    const result = await runCompressionSeam(openaiBody(), { deriveDefaultPlan: () => ({ mode: "off", stackedPipeline: [] }) }, {
      enabled: true,
      engines: { headroom: entry },
      applyOpts: { headroomApplied },
      adaptive: {
        mode: "floor", policy: "absolute", absoluteBudget: 100, estimatedTokens: 1000, modelContextLimit: 10000,
        ladderOverride: [{ engine: "headroom" }]
      },
      log
    });
    expect(log.debug).toHaveBeenCalledWith("COMPRESS", expect.stringContaining(`stages=${stages} `));
    expect(proxy).toHaveBeenCalledTimes(stages === "headroom" ? 1 : 0);
    expect(result.headerValue === null).toBe(stages === "none");
  });

  it.each(["session-dedup", "caveman"])("does not forward the enabled toggle to %s", async (id) => {
    const apply = vi.spyOn(getEngine(id), "apply");
    await runCompressionSeam(openaiBody(), { deriveDefaultPlan: () => ({ mode: "stacked", stackedPipeline: [{ engine: id }] }) }, {
      enabled: true,
      engines: { [id]: { enabled: false } }
    });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0][1].stepConfig).not.toHaveProperty("enabled");
  });
});
