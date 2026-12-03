import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import crypto from "node:crypto";

const require = createRequire(import.meta.url);
const { createHealthProbe } = require("../../src/mitm/healthProbe.js");
const nonce = "a".repeat(48);

function fixture(reply = "valid") {
  const requests = [];
  const options = {
    publicPort: 443, internalPort: 18443,
    crypto: { randomBytes: vi.fn(() => Buffer.alloc(32, 7)), createHmac: vi.fn(crypto.createHmac), timingSafeEqual: vi.fn(crypto.timingSafeEqual) },
    getProcessStartIdentity: vi.fn(() => "start-42"),
    net: { createServer: vi.fn() },
    https: { request: vi.fn((config, callback) => {
      const req = new EventEmitter();
      req.setTimeout = vi.fn();
      req.destroy = vi.fn((error) => req.emit("error", error));
      req.end = vi.fn(() => {
        const res = new EventEmitter();
        callback(res);
        if (reply === "hang") return;
        if (reply === "request-error") { req.emit("error", new Error("request")); return; }
        if (reply === "response-error") { res.emit("error", new Error("response")); return; }
        if (reply === "oversized") { res.emit("data", "x".repeat(4097)); return; }
        const challenge = config.headers["x-durindoor-mitm-challenge"];
        const proof = reply === "wrong" ? "0".repeat(64) : crypto.createHmac("sha256", nonce).update(challenge || "").digest("hex");
        res.emit("data", JSON.stringify({ ok: true, pid: 42, proof }));
        res.emit("end");
      });
      requests.push({ config, req });
      return req;
    }) }
  };
  return { options, requests, probe: createHealthProbe(options) };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe("CommonJS health probe", () => {
  it("exposes the extracted operations and authenticates the exact loopback challenge", async () => {
    const { probe, requests, options } = fixture();
    expect(Object.keys(probe).sort()).toEqual(["bindAuthenticatedProcessIdentity", "checkLoopbackPortFree", "pollMitmHealth"]);
    await expect(probe.pollMitmHealth(1500, undefined, nonce)).resolves.toEqual({ ok: true, pid: 42 });
    expect(requests[0].config).toEqual({ hostname: "127.0.0.1", port: 443, path: "/_mitm_health", method: "GET", rejectUnauthorized: false, headers: { "x-durindoor-mitm-challenge": "07".repeat(32) } });
    expect(options.crypto.randomBytes).toHaveBeenCalledWith(32);
    expect(options.crypto.createHmac).toHaveBeenCalledWith("sha256", nonce);
    expect(options.crypto.timingSafeEqual).toHaveBeenCalledTimes(1);
    expect(requests[0].req.setTimeout).toHaveBeenCalledWith(500, expect.any(Function));
  });

  it("rejects a wrong proof without retrying", async () => {
    const { probe, requests } = fixture("wrong");
    await expect(probe.pollMitmHealth(1500, undefined, nonce)).resolves.toBeNull();
    expect(requests).toHaveLength(1);
  });

  it.each(["oversized", "hang", "request-error", "response-error"])("bounds %s responses by the total deadline", async (reply) => {
    const { probe, requests } = fixture(reply);
    const result = probe.pollMitmHealth(650, undefined, nonce);
    await vi.advanceTimersByTimeAsync(650);
    await expect(result).resolves.toBeNull();
    expect(Date.now()).toBe(650);
    expect(requests).toHaveLength(reply === "hang" ? 2 : 7);
    if (reply === "oversized") expect(requests[0].req.destroy).toHaveBeenCalledWith(expect.objectContaining({ message: "MITM health response too large" }));
    if (reply === "hang") {
      expect(requests[1].req.setTimeout).toHaveBeenCalledWith(50, expect.any(Function));
      expect(requests[0].req.destroy).toHaveBeenCalledWith(expect.objectContaining({ code: "ETIMEDOUT" }));
    }
    const count = requests.length;
    await vi.advanceTimersByTimeAsync(2000);
    expect(requests).toHaveLength(count);
  });

  it("does not request after an expired deadline and supports unauthenticated compatibility", async () => {
    const { probe, requests } = fixture();
    await expect(probe.pollMitmHealth(0)).resolves.toBeNull();
    expect(requests).toHaveLength(0);
    await expect(probe.pollMitmHealth(100)).resolves.toEqual({ ok: true, pid: 42 });
    expect(requests[0].config.headers).toEqual({});
  });

  it("binds both process observations around confirmation using the internal port", async () => {
    const { probe, requests, options } = fixture();
    await expect(probe.bindAuthenticatedProcessIdentity(42, nonce)).resolves.toBe("start-42");
    expect(options.getProcessStartIdentity.mock.calls).toEqual([[42], [42]]);
    expect(requests[0].config.port).toBe(18443);
  });

  it("rejects PID reuse during confirmation and absent or different process identities", async () => {
    const { probe, options, requests } = fixture();
    options.getProcessStartIdentity.mockReturnValueOnce("old").mockReturnValueOnce("reused");
    await expect(probe.bindAuthenticatedProcessIdentity(42, nonce)).resolves.toBeNull();
    options.getProcessStartIdentity.mockReturnValueOnce(null);
    await expect(probe.bindAuthenticatedProcessIdentity(42, nonce)).resolves.toBeNull();
    expect(requests).toHaveLength(1);
    await expect(probe.bindAuthenticatedProcessIdentity(43, nonce)).resolves.toBeNull();
  });

  it("reads replaced dependencies live and keeps factory instances independent", async () => {
    const first = fixture("wrong");
    const second = fixture();
    first.options.https = second.options.https;
    first.options.publicPort = 2443;
    await expect(first.probe.pollMitmHealth(100, undefined, nonce)).resolves.toEqual({ ok: true, pid: 42 });
    expect(second.requests[0].config.port).toBe(2443);
    expect(first.requests).toHaveLength(0);
  });

  it.each([[null, "free"], ["EADDRINUSE", "in-use"], ["EACCES", "no-permission"]])("reports loopback outcome %s", async (code, expected) => {
    const { probe, options } = fixture();
    const server = new EventEmitter();
    server.close = vi.fn((done) => done());
    server.listen = vi.fn(() => code ? server.emit("error", { code }) : server.emit("listening"));
    options.net.createServer.mockReturnValue(server);
    await expect(probe.checkLoopbackPortFree(18443)).resolves.toBe(expected);
    expect(server.listen).toHaveBeenCalledWith(18443, "127.0.0.1");
    expect(server.close).toHaveBeenCalledTimes(code ? 0 : 1);
  });
});
