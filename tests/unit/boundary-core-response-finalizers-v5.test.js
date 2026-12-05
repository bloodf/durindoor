// Exercises the real response-finalizer module with fake effect ports: the
// runtime, quota settlement, stream controller, timeline and receipt recorder
// are in-memory spies. Nothing here writes a database, opens a socket or calls
// a provider.
import { describe, expect, it, vi } from "vitest";
import { createChatResponseFinalizers } from "../../open-sse/handlers/chatCore/responseFinalizers.js";

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function okResult(body = "{}", headers = { "content-type": "application/json" }) {
  return { success: true, response: new Response(body, { status: 200, headers }) };
}

function failResult(extra = {}) {
  return { success: false, status: 502, response: new Response("bad", { status: 502 }), ...extra };
}

function setup(overrides = {}) {
  const events = [];
  const flags = { cookie: false, selected: false };
  const ports = {
    runtime: { appendRequestLog: vi.fn(async () => { events.push("log"); }) },
    cleanModel: "model-a",
    provider: "provider-a",
    connectionId: "conn-a",
    claudeFast: false,
    compressionHeaderValue: null,
    contentMasking: null,
    log: null,
    responsesEchoModel: null,
    claudeEchoModel: null,
    providerSignal: null,
    streamController: {
      handleError: vi.fn((error) => { events.push(["handleError", error]); }),
      handleComplete: vi.fn(() => { events.push("handleComplete"); }),
    },
    finishProviderRequest: vi.fn(() => { events.push("finishProviderRequest"); }),
    finishActiveDashboardSession: vi.fn((status) => { events.push(["dashboard", status]); }),
    finishTimeline: vi.fn((...args) => { events.push(["timeline", ...args]); }),
    settleQuota: vi.fn(async (success, reason) => { events.push(["settle", success, reason]); return { changed: true }; }),
    recordCookieUnknown: vi.fn(async () => { events.push("unknown"); }),
    createErrorResult: vi.fn((status, message) => ({
      success: false, status, error: message, response: new Response(message, { status }),
    })),
    withCompressionHeader: vi.fn((result, value) => {
      events.push(["compression", value]);
      return value ? { ...result, compressed: value } : result;
    }),
    getCookieAccepted: () => flags.cookie,
    getSelectedAccepted: () => flags.selected,
    ...overrides,
  };
  return { events, flags, ports, f: createChatResponseFinalizers(ports) };
}

describe("createChatResponseFinalizers", () => {
  it("exposes exactly the five routines routeProviderResponse consumes", () => {
    const { f } = setup();
    expect(Object.keys(f).sort()).toEqual(
      ["appendLog", "failPostResponseHandling", "finalizeBufferedResult", "finalizeResponse", "trackDone"],
    );
  });

  it("rejects a missing required port instead of dropping it", () => {
    for (const name of ["runtime", "settleQuota", "streamController", "withCompressionHeader", "getSelectedAccepted"]) {
      const { ports } = setup();
      expect(() => createChatResponseFinalizers({ ...ports, [name]: undefined })).toThrow(new RegExp(name));
    }
  });

  it("appendLog tags model/provider/connection, lets extra override, and swallows a rejected write", async () => {
    const appendRequestLog = vi.fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("disk full"));
    const { f } = setup({ runtime: { appendRequestLog } });
    await f.appendLog({ status: "200 OK", tokens: { in: 1 } });
    expect(appendRequestLog).toHaveBeenLastCalledWith({
      model: "model-a", provider: "provider-a", connectionId: "conn-a", status: "200 OK", tokens: { in: 1 },
    });
    await expect(f.appendLog({ status: "FAILED 502", model: "override" })).resolves.toBeUndefined();
    expect(appendRequestLog.mock.calls[1][0].model).toBe("override");
  });

  it("trackDone releases the provider request before closing the dashboard session as done", () => {
    const { f, events } = setup();
    f.trackDone();
    expect(events).toEqual(["finishProviderRequest", ["dashboard", "done"]]);
  });

  describe("finalizeBufferedResult", () => {
    it("closes a success as complete after the awaited settlement and returns the same object", async () => {
      const gate = deferred();
      const { f, events, ports, flags } = setup({
        settleQuota: vi.fn(async (...args) => { events.push(["settle", ...args]); await gate.promise; }),
      });
      flags.cookie = true;
      const result = okResult();
      const pending = f.finalizeBufferedResult(result);
      await Promise.resolve();
      await Promise.resolve();
      expect(ports.streamController.handleComplete).not.toHaveBeenCalled();
      gate.resolve();
      expect(await pending).toBe(result);
      expect(events).toEqual([
        ["settle", false, "malformed_terminal"],
        "handleComplete",
        ["timeline", "ok", null, null],
      ]);
      expect(ports.recordCookieUnknown).not.toHaveBeenCalled();
      expect(result.upstreamPartialOutput).toBeUndefined();
    });

    it("marks partial output from the live accepted flag and settles an abort before resolving", async () => {
      const gate = deferred();
      const { f, events, ports, flags } = setup({
        claudeFast: true,
        settleQuota: vi.fn(async (...args) => { events.push(["settle", ...args]); await gate.promise; }),
      });
      // Flipped after construction: the getter must be read live, not snapshotted.
      flags.selected = true;
      const result = failResult({ quotaTerminalReason: "abort" });
      const pending = f.finalizeBufferedResult(result);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      expect(ports.streamController.handleError).not.toHaveBeenCalled();
      gate.resolve();
      const out = await pending;
      expect(events.map((e) => (Array.isArray(e) ? e[0] : e))).toEqual(["unknown", "settle", "handleError", "timeline"]);
      expect(ports.settleQuota).toHaveBeenCalledWith(false, "abort");
      const error = ports.streamController.handleError.mock.calls[0][0];
      expect(error).toBeInstanceOf(Error);
      expect(error.name).toBe("AbortError");
      expect(error.message).toBe("abort");
      expect(ports.finishTimeline).toHaveBeenCalledWith("aborted", "abort", "abort");
      expect(result.upstreamPartialOutput).toBe(true);
      expect(result.response.upstreamPartialOutput).toBe(true);
      expect(out).not.toBe(result);
      expect(out).toMatchObject({ success: false, claudeRequestScoped: true, upstreamPartialOutput: true });
      expect(out.response).toBe(result.response);
    });

    it.each([
      ["timeout", "TimeoutError", "error", "error"],
      ["stream_error", "Error", "error", "error"],
    ])("names a %s terminal %s and records an error timeline", async (reason, name, status, type) => {
      const { f, ports } = setup();
      const result = failResult({ quotaTerminalReason: reason });
      expect(await f.finalizeBufferedResult(result)).toBe(result);
      expect(ports.settleQuota).toHaveBeenCalledWith(false, reason);
      expect(ports.streamController.handleError.mock.calls[0][0].name).toBe(name);
      expect(ports.finishTimeline).toHaveBeenCalledWith(status, type, reason);
      expect(ports.recordCookieUnknown).not.toHaveBeenCalled();
      expect(result.upstreamPartialOutput).toBeUndefined();
    });

    it("closes a failure without a terminal reason as malformed", async () => {
      const { f, events, flags } = setup();
      flags.cookie = true;
      const result = failResult();
      expect(await f.finalizeBufferedResult(result)).toBe(result);
      expect(events).toEqual([
        "unknown",
        ["settle", false, "malformed_terminal"],
        "handleComplete",
        ["timeline", "error", "error", "malformed terminal"],
      ]);
      expect(result.response.upstreamPartialOutput).toBe(true);
    });

    it("propagates a receipt failure without settling or closing", async () => {
      const { f, ports, flags } = setup({ recordCookieUnknown: vi.fn(async () => { throw new Error("receipt"); }) });
      flags.cookie = true;
      await expect(f.finalizeBufferedResult(failResult({ quotaTerminalReason: "abort" }))).rejects.toThrow("receipt");
      expect(ports.settleQuota).not.toHaveBeenCalled();
      expect(ports.streamController.handleError).not.toHaveBeenCalled();
    });
  });

  describe("failPostResponseHandling", () => {
    it("returns a 502 for a generic failure after settlement, then stamps the compression header", async () => {
      const gate = deferred();
      const { f, events, ports } = setup({
        compressionHeaderValue: "rtk|10",
        settleQuota: vi.fn(async (...args) => { events.push(["settle", ...args]); await gate.promise; }),
      });
      const error = new Error("boom");
      const pending = f.failPostResponseHandling(error);
      await Promise.resolve();
      await Promise.resolve();
      expect(ports.streamController.handleError).not.toHaveBeenCalled();
      gate.resolve();
      const out = await pending;
      expect(events).toEqual([
        ["settle", false, "stream_error"],
        ["handleError", error],
        ["timeline", "error", "error", "failed to process provider response"],
        ["compression", "rtk|10"],
      ]);
      expect(ports.createErrorResult).toHaveBeenCalledWith(502, "Failed to process provider response");
      expect(out).toMatchObject({ status: 502, compressed: "rtk|10" });
      expect(out.claudeRequestScoped).toBeUndefined();
      expect(out.upstreamPartialOutput).toBeUndefined();
    });

    it("treats an aborted provider signal as a 499 and wraps a non-Error throw", async () => {
      const controller = new AbortController();
      controller.abort();
      const { f, ports } = setup({ providerSignal: controller.signal, claudeFast: true });
      const out = await f.failPostResponseHandling("not an error");
      expect(ports.settleQuota).toHaveBeenCalledWith(false, "abort");
      const handled = ports.streamController.handleError.mock.calls[0][0];
      expect(handled).toBeInstanceOf(Error);
      expect(handled.message).toBe("provider response handling failed");
      expect(ports.finishTimeline).toHaveBeenCalledWith("aborted", "abort", "failed to process provider response");
      expect(ports.createErrorResult).toHaveBeenCalledWith(499, "Request aborted");
      expect(out).toMatchObject({ status: 499, claudeRequestScoped: true });
    });

    it("classifies timeout evidence before abort evidence", async () => {
      const { f, ports } = setup();
      const error = Object.assign(new Error("relay timeout"), { name: "AbortError" });
      const out = await f.failPostResponseHandling(error);
      expect(ports.settleQuota).toHaveBeenCalledWith(false, "timeout");
      expect(out.status).toBe(502);
    });

    it("records the unknown receipt and marks partial output when work was accepted", async () => {
      const { f, events, flags } = setup();
      flags.cookie = true;
      const out = await f.failPostResponseHandling(new Error("boom"));
      expect(events[0]).toBe("unknown");
      expect(out.upstreamPartialOutput).toBe(true);
      expect(out.response.upstreamPartialOutput).toBe(true);
    });
  });

  describe("finalizeResponse", () => {
    it("runs Codex echo, Claude echo, masking, then the compression header with the bound values", async () => {
      const order = [];
      const r0 = okResult();
      const r1 = { ...r0, step: 1 };
      const r2 = { ...r0, step: 2 };
      const r3 = { ...r0, step: 3 };
      const log = { warn: vi.fn() };
      const masking = { mode: "mask" };
      const applyResponseModelEcho = vi.fn(async (result, model) => { order.push(["codex", result, model]); return r1; });
      const applyClaudeResponseModelEcho = vi.fn((result, model) => { order.push(["claude", result, model]); return r2; });
      const applyResponseMasking = vi.fn(async (result, config, logger) => { order.push(["mask", result, config, logger]); return r3; });
      const { f, ports } = setup({
        responsesEchoModel: "codex-x", claudeEchoModel: "claude-y", contentMasking: masking, log,
        compressionHeaderValue: "rtk|5",
        applyResponseModelEcho, applyClaudeResponseModelEcho, applyResponseMasking,
      });
      const out = await f.finalizeResponse(r0);
      expect(order).toEqual([
        ["codex", r0, "codex-x"],
        ["claude", r1, "claude-y"],
        ["mask", r2, masking, log],
      ]);
      expect(ports.withCompressionHeader).toHaveBeenCalledWith(r3, "rtk|5");
      expect(out).toMatchObject({ step: 3, compressed: "rtk|5" });
    });

    it("returns the same result and Response through the canonical steps when nothing applies", async () => {
      const { f } = setup();
      const result = okResult('{"model":"upstream"}');
      const response = result.response;
      const out = await f.finalizeResponse(result);
      expect(out).toBe(result);
      expect(out.response).toBe(response);
    });

    it("uses the canonical Codex echo by default", async () => {
      const { f } = setup({ responsesEchoModel: "codex-client" });
      const out = await f.finalizeResponse(okResult('{"model":"upstream","id":"r1"}'));
      expect(await out.response.json()).toMatchObject({ model: "codex-client", id: "r1" });
    });

    it("propagates a step failure instead of returning a partial result", async () => {
      const { f, ports } = setup({
        applyResponseModelEcho: vi.fn(async () => { throw new Error("body read failed"); }),
      });
      await expect(f.finalizeResponse(okResult())).rejects.toThrow("body read failed");
      expect(ports.withCompressionHeader).not.toHaveBeenCalled();
    });
  });
});
