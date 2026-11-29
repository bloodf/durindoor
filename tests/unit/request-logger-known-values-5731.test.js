import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let temp;
let cwd;
const read = (logger, file) => JSON.parse(fs.readFileSync(path.join(logger.sessionPath, file), "utf8"));
const metadata = (value) => ({ redacted: true, present: true, type: "string", bytes: Buffer.byteLength(value) });

beforeEach(() => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), "logger-5731-"));
  cwd = process.cwd();
  process.chdir(temp);
  vi.stubEnv("ENABLE_REQUEST_LOGS", "true");
  vi.resetModules();
});
afterEach(() => {
  process.chdir(cwd);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
  fs.rmSync(temp, { recursive: true, force: true });
});

async function factory() {
  return (await import("../../open-sse/utils/requestLogger.js")).createRequestLogger;
}

describe("request-local known-value diagnostics staging", () => {
  it("masks whole neutral header and URL values before truncation; preserves content-free lifecycle", async () => {
    const create = await factory();
    const raw = "prefix-{{API_KEY}}-suffix";
    const expanded = 'synthetic-"quoted"-\\-value';
    const seeds = [raw, raw, expanded, ""];
    const logger = await create("openai", "compatible", "model", { redactValues: seeds });
    seeds.length = 0;
    const body = JSON.stringify({ neutral: expanded, template: raw });
    const headers = { "X-Neutral": `echo ${expanded}`, "X-Template": raw, "X-Long": "z".repeat(1100) + raw, "X-Visible": "ordinary", Authorization: "Bearer synthetic-fixed" };
    logger.logClientRawRequest(`https://example.test/${raw}?q=gone`, body, headers);
    logger.logRawRequest(body, headers);
    logger.logOpenAIRequest(body);
    logger.logTargetRequest("https://example.test/path?discard=yes", headers, body);
    logger.logProviderResponse(429, expanded, headers, body);
    logger.logConvertedResponse(body);
    logger.appendProviderChunk(body);
    logger.appendProviderChunk(new Uint8Array([1, 2]));
    logger.appendOpenAIChunk(body);
    logger.appendConvertedChunk(body);
    logger.logError(new Error(body));
    logger.flushStreams();
    for (const file of ["1_req_client.json", "2_req_source.json", "4_req_target.json", "5_res_provider.json"]) {
      const diagnostic = read(logger, file);
      expect(diagnostic.headers).toEqual({ "X-Neutral": "[redacted]", "X-Template": "[redacted]", "X-Long": "[redacted]", "X-Visible": "ordinary", Authorization: "[redacted]" });
      expect(diagnostic.body).toEqual(metadata(body));
      expect(diagnostic.timestamp).toEqual(expect.any(String));
    }
    expect(read(logger, "1_req_client.json").endpoint).toBe("[redacted]");
    expect(read(logger, "4_req_target.json").url).toBe("https://example.test/path");
    expect(read(logger, "5_res_provider.json").status).toBe(429);
    for (const file of ["3_req_openai.json", "7_res_client.json"]) expect(read(logger, file).body).toEqual(metadata(body));
    expect(read(logger, "6_error.json").error).toEqual({ name: "Error", message: metadata(body) });
    expect(read(logger, "5_res_provider.txt")).toMatchObject({ body: { redacted: true, present: true, type: "bytes", bytes: Buffer.byteLength(body) + 2 }, chunks: 2 });
    for (const file of ["6_res_openai.txt", "7_res_client.txt"]) expect(read(logger, file)).toMatchObject({ body: metadata(body), chunks: 1 });
    expect(fs.statSync(logger.sessionPath).mode & 0o777).toBe(0o700);
    for (const file of fs.readdirSync(logger.sessionPath)) expect(fs.statSync(path.join(logger.sessionPath, file)).mode & 0o777).toBe(0o600);
  });

  it("adds retry values cumulatively and copies inputs, including short and overlapping values", async () => {
    const create = await factory();
    const logger = await create("source", "target", "model", { redactValues: ["synthetic-original"] });
    logger.logTargetRequest("/initial", { "X-Neutral": "synthetic-original", "X-New": "synthetic-retry" }, "body");
    expect(read(logger, "4_req_target.json").headers["X-New"]).toBe("synthetic-retry");
    const added = ["synthetic-retry", "a", "42", "synthetic", ""];
    logger.addRedactionValues(added);
    added.splice(0, added.length, "visible");
    logger.logTargetRequest("/retry", { a: "a", "42": "1420", "X-Old": "synthetic-original", "X-New": "synthetic-retry", "X-Clear": "visible", "X-Empty": "" }, "body");
    expect(read(logger, "4_req_target.json").headers).toEqual({ a: "[redacted]", "42": "[redacted]", "X-Old": "[redacted]", "X-New": "[redacted]", "X-Clear": "visible", "X-Empty": "" });
    expect(path.basename(logger.sessionPath)).toMatch(/^source_target_model_/);
    expect(read(logger, "4_req_target.json").url).toBe("/retry");
  });

  it("keeps concurrent instances independent and retains three-argument behavior", async () => {
    const create = await factory();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-28T00:00:00.000Z"));
    const [a, b, legacy] = await Promise.all([
      create("source", "target", "same", { redactValues: ["synthetic-one"] }),
      create("source", "target", "same", { redactValues: ["synthetic-two"] }),
      create("source", "target", "same")
    ]);
    expect(new Set([a.sessionPath, b.sessionPath, legacy.sessionPath]).size).toBe(3);
    a.addRedactionValues(["synthetic-later"]);
    const headers = { "X-One": "synthetic-one", "X-Two": "synthetic-two", "X-Later": "synthetic-later", Cookie: "synthetic-cookie" };
    for (const logger of [a, b, legacy]) logger.logRawRequest("body", headers);
    expect(read(a, "2_req_source.json").headers).toEqual({ "X-One": "[redacted]", "X-Two": "synthetic-two", "X-Later": "[redacted]", Cookie: "[redacted]" });
    expect(read(b, "2_req_source.json").headers).toEqual({ "X-One": "synthetic-one", "X-Two": "[redacted]", "X-Later": "synthetic-later", Cookie: "[redacted]" });
    expect(read(legacy, "2_req_source.json").headers).toEqual({ ...headers, Cookie: "[redacted]" });
  });

  it("exposes the same no-op API while disabled without creating files", async () => {
    vi.stubEnv("ENABLE_REQUEST_LOGS", "false");
    const create = await factory();
    const logger = await create("source", "target", "model", { redactValues: ["synthetic"] });
    expect(logger.sessionPath).toBeNull();
    expect(logger.addRedactionValues(["a", "42", ""])).toBeUndefined();
    logger.logRawRequest("synthetic");
    logger.logError(new Error("synthetic"));
    logger.flushStreams();
    expect(fs.readdirSync(temp)).toEqual([]);
    vi.stubEnv("ENABLE_REQUEST_LOGS", "true");
    vi.resetModules();
    const enabled = await (await factory())("source", "target", "model");
    expect(Object.keys(logger).sort()).toEqual(Object.keys(enabled).sort());
  });
  it("discards secret query and userinfo before matching retained URL content", async () => {
    const logger = await (await factory())("source", "target", "url", { redactValues: ["synthetic-secret"] });
    logger.logTargetRequest("https://user:synthetic-secret@example.test/v1/models?q=synthetic-secret#synthetic-secret", {}, "body");
    expect(read(logger, "4_req_target.json").url).toBe("https://example.test/v1/models");
    logger.logTargetRequest("https://example.test/v1/synthetic-secret/path", {}, "body");
    expect(read(logger, "4_req_target.json").url).toBe("[redacted]");
  });
  it("ignores malformed optional registration inputs consistently", async () => {
    const create = await factory();
    const logger = await create("source", "target", "optional", null);
    for (const value of [undefined, null, 42, {}, "xy"]) expect(() => logger.addRedactionValues(value)).not.toThrow();
    logger.logRawRequest("body", { "X-Neutral": "any value" });
    expect(read(logger, "2_req_source.json").headers["X-Neutral"]).toBe("any value");
  });

  it.each([
    ["syn secret", "https://syn%20secret.example.test/v1"],
    ["café-token", "https://café-token.example.test/v1"],
    ["{{API_KEY}}", "https://{{API_KEY}}.example.test/v1"]
  ])("masks retained raw or escaped host value %s before URL normalization", async (secret, url) => {
    const logger = await (await factory())("source", "target", "host", { redactValues: [secret] });
    logger.logTargetRequest(url, {}, "body");
    expect(read(logger, "4_req_target.json").url).toBe("[redacted]");
  });

});
