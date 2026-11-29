/**
 * Restored PR2741 contracts (#2799).
 *
 * The shared-session-transport reconcile dropped two contracts that PR2741
 * had verified. Both are guarded here against the real executor and the real
 * shared transport; every upstream call is answered by an inert mock, so no
 * network, provider or account is contacted.
 *
 * Scope of the evidence: these cases drive the real executor, the real shared
 * transport, the real quota terminal classifier and the standalone
 * account-fallback classifier. They do not run the full chatCore request
 * loop, so they prove the classification each layer reads, not an end-to-end
 * replay, account-rotation or billing outcome.
 *
 * 1. Grok Web transport catch.
 *    The reconcile merged the quota refusal and the caller abort into one raw
 *    rethrow. A caller abort whose reason is not an AbortError
 *    (AbortSignal.timeout() supplies a TimeoutError) then reached the gateway
 *    as a TimeoutError, which the terminal classifier reads as a timeout
 *    rather than a client abort, so the gateway's transport catch did not take
 *    its client-abort branch. The split is restored: a quota refusal rethrows
 *    unchanged, a caller abort throws requestAbortError(signal.reason), which
 *    normalizes any caller reason to AbortError.
 *
 * 2. TinyCMS Web public IP probe.
 *    getPublicIp() lost its own 5s probe deadline and inherited the shared 60s
 *    header deadline, so a stalled IP lookup held the whole request for a
 *    minute before the fallback ran. The probe keeps its own 5s local bound,
 *    the caller signal, the cached route key, credential-free follow redirects
 *    and its non-billable setup sends.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The transport seam: the shared sender resolves proxyAwareFetch at call time,
// so this inert stand-in keeps every physical send inside the test process.
// It keeps the real shape of the transport: one provider attempt dispatch per
// physical send.
const proxyFetch = vi.hoisted(() => vi.fn());
vi.mock("../../open-sse/utils/proxyFetch.js", async () => {
  const { runProviderAttemptDispatch } = await import("../../open-sse/services/providerAttemptContext.js");
  return {
    proxyAwareFetch: (url, options, proxyOptions) => runProviderAttemptDispatch(() => proxyFetch(url, options, proxyOptions)),
    // Only reached on an upstream 401/403 refresh, which these tests never hit.
    evictResponseDispatcher: vi.fn(),
  };
});

import { GrokWebExecutor } from "../../open-sse/executors/grok-web.js";
import { TinyCmsExecutor } from "../../open-sse/executors/tinycms-web.js";
import { QuotaDispatchUnavailableError } from "../../open-sse/services/quota/dispatch.js";
import { isQuotaBearingProviderRequest, runWithProviderAttemptContext } from "../../open-sse/services/providerAttemptContext.js";
import { classifyQuotaTerminalReason } from "../../open-sse/utils/quotaTerminalReason.js";
import { checkFallbackError } from "../../open-sse/services/accountFallback.js";

const IP_HOST = "api64.ipify.org";
const CHALLENGE_URL = "https://gov.freegpt.win/api/challenge";
const CHAT_URL = "https://gov.freegpt.win/api/openai/oneapi/v1/chat/completions";
const TINYCMS_HOST = "gov.freegpt.win";
const DEVICE_UUID = "Rsynthetic-device-2799";
const PROBED_IP = "203.0.113.9";
const FALLBACK_IP = "127.0.0.1";
const CHALLENGE_FIXTURE = {
  challengeId: "synthetic-challenge-2799",
  challenge: "synthetic-challenge-payload",
  expiresAt: 4102444800000,
  version: "1",
  difficulty: 2,
};
const completion = (content) => ({
  id: "chatcmpl-tinycms-2799",
  object: "chat.completion",
  created: 1,
  model: "gpt-5.5",
  choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
  usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
});

const grokInput = (overrides = {}) => ({
  model: "grok-4",
  body: { model: "grok-4", messages: [{ role: "user", content: "ping" }] },
  stream: false,
  credentials: { apiKey: "sso=synthetic-session" },
  proxyOptions: null,
  ...overrides,
});

/**
 * The gateway's own call shape: chatCore runs every executor inside a provider
 * attempt context, which is what arms the quota-bearing send marker.
 */
const gatewayExecute = (executor, input) =>
  runWithProviderAttemptContext(() => Date.now(), () => executor.execute(input));

const tinyCmsInput = ({ route = "default", signal, ...rest } = {}) => ({
  model: "gpt-5.5",
  body: { model: "gpt-5.5", messages: [{ role: "user", content: "ping" }] },
  stream: false,
  credentials: { apiKey: DEVICE_UUID },
  // The IP cache is keyed by the route, so every case owns its own key.
  proxyOptions: { proxyPoolId: `route-${route}` },
  ...(signal ? { signal } : null),
  ...rest,
});

describe("Grok Web transport catch (#2799)", () => {
  afterEach(() => {
    proxyFetch.mockReset();
    vi.restoreAllMocks();
  });

  it("rethrows a quota dispatch refusal unchanged", async () => {
    const refusal = new QuotaDispatchUnavailableError("capacity_exhausted");
    proxyFetch.mockRejectedValue(refusal);

    const error = await gatewayExecute(new GrokWebExecutor(), grokInput())
      .then(() => null, (thrown) => thrown);

    // The refusal is a local capacity failure, not provider evidence: it keeps
    // its identity and its code so the quota layer can answer 503.
    expect(error).toBe(refusal);
    expect(error?.code).toBe("QUOTA_DISPATCH_UNAVAILABLE");
    expect(error?.status).toBe(503);
  });

  it("normalizes a caller abort with a non-AbortError reason and keeps the request terminal", async () => {
    const controller = new AbortController();
    // AbortSignal.timeout() aborts with a TimeoutError, not an AbortError.
    const reason = new DOMException("The operation was aborted due to timeout", "TimeoutError");
    proxyFetch.mockImplementation(async (_url, options = {}) => {
      controller.abort(reason);
      throw options?.signal?.reason ?? reason;
    });

    const error = await gatewayExecute(new GrokWebExecutor(), grokInput({ signal: controller.signal }))
      .then(() => null, (thrown) => thrown);

    expect(error).toBeTruthy();
    expect(error.name).toBe("AbortError");
    expect(error).not.toBe(reason);
    expect(error.message).toBe("Provider request aborted");

    // The real quota terminal classifier reads the normalized abort.
    expect(classifyQuotaTerminalReason(error, { providerSignal: controller.signal, fallback: "transport_error" })).toBe("abort");
    // The standalone account-fallback classifier treats 499 as terminal.
    expect(checkFallbackError(499, "Request aborted", 0, "grok-web")).toMatchObject({ shouldFallback: false });

    // What the merged catch lost: the raw reason is a timeout, so the terminal
    // classifier answers "timeout" and the gateway's transport catch does not
    // take its client-abort branch. The end-to-end replay decision is not
    // observed here: the request-aborted guards read the signal, not the
    // error name.
    expect(classifyQuotaTerminalReason(reason, { providerSignal: controller.signal, fallback: "transport_error" })).toBe("timeout");
    expect(checkFallbackError(502, "Grok connection failed", 0, "grok-web")).toMatchObject({ shouldFallback: true });
  });

  it("keeps an AbortError caller reason verbatim", async () => {
    const controller = new AbortController();
    const reason = new DOMException("client went away", "AbortError");
    proxyFetch.mockImplementation(async (_url, options = {}) => {
      controller.abort(reason);
      throw options?.signal?.reason ?? reason;
    });

    const error = await gatewayExecute(new GrokWebExecutor(), grokInput({ signal: controller.signal }))
      .then(() => null, (thrown) => thrown);

    expect(error).toBe(reason);
    expect(error?.name).toBe("AbortError");
  });

  it("still answers 502 for a plain transport failure", async () => {
    proxyFetch.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.1:443"));

    const result = await gatewayExecute(new GrokWebExecutor(), grokInput());

    expect(result.response.status).toBe(502);
    const body = await result.response.json();
    expect(body.error).toMatchObject({ type: "upstream_error" });
  });
});

describe("TinyCMS Web public IP probe (#2799)", () => {
  const wire = { ip: { mode: "answer", ip: PROBED_IP }, calls: [], ipStartedAt: 0, ipAbortedAt: 0 };

  const ipCalls = () => wire.calls.filter((call) => call.host === IP_HOST);
  const chatCalls = () => wire.calls.filter((call) => call.url === CHAT_URL);
  const challengeCalls = () => wire.calls.filter((call) => call.url === CHALLENGE_URL);

  beforeEach(() => {
    wire.ip = { mode: "answer", ip: PROBED_IP };
    wire.calls = [];
    wire.ipStartedAt = 0;
    wire.ipAbortedAt = 0;
    proxyFetch.mockImplementation(async (url, options = {}) => {
      const target = String(url);
      const host = new URL(target).hostname;
      wire.calls.push({ url: target, host, options });
      if (host === IP_HOST) {
        wire.ipStartedAt = Date.now();
        if (wire.ip.mode === "answer") return Response.json({ ip: wire.ip.ip });
        if (wire.ip.mode === "fail") throw new Error("ip service unreachable");
        // Stalled probe: it never answers and only settles when its signal aborts.
        return new Promise((_resolve, reject) => {
          const signal = options?.signal;
          const abort = () => {
            wire.ipAbortedAt = Date.now();
            reject(signal?.reason ?? new DOMException("Provider request aborted", "AbortError"));
          };
          if (signal?.aborted) { abort(); return; }
          signal?.addEventListener("abort", abort, { once: true });
        });
      }
      if (target === CHALLENGE_URL) return Response.json({ ...CHALLENGE_FIXTURE });
      if (target === CHAT_URL) return Response.json(completion("hello"));
      throw new Error(`unexpected mocked URL ${target}`);
    });
  });

  afterEach(() => {
    proxyFetch.mockReset();
    vi.restoreAllMocks();
  });

  it("bounds the probe with its own 5s deadline and continues with the fallback IP", async () => {
    const deadlines = [];
    const local = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      deadlines.push(ms);
      return local.signal;
    });
    wire.ip.mode = "stall";

    const pending = gatewayExecute(new TinyCmsExecutor(), tinyCmsInput({ route: "local-deadline" }));
    await vi.waitFor(() => expect(ipCalls()).toHaveLength(1));

    // The probe owns a local deadline of 5s; it does not wait for the shared
    // 60s header deadline of the transport.
    expect(deadlines).toContain(5000);
    expect(deadlines.every((ms) => ms <= 5000)).toBe(true);

    const probe = ipCalls()[0];
    expect(probe.options.redirect).toBe("follow");
    // No credential travels to the IP service.
    expect(probe.options.headers).toBeUndefined();

    local.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
    const result = await pending;

    // The probe falls back and the request keeps going.
    expect(result.response.status).toBe(200);
    expect(challengeCalls()).toHaveLength(1);
    expect(chatCalls()).toHaveLength(1);
    expect(chatCalls()[0].options.headers["x-secure-client-ip"]).toBe(FALLBACK_IP);
  });

  it("marks only the chat send as quota bearing", async () => {
    const sends = [];
    proxyFetch.mockImplementation(async (url, options = {}) => {
      const target = String(url);
      const host = new URL(target).hostname;
      wire.calls.push({ url: target, host, options });
      sends.push({ host, quotaBearing: isQuotaBearingProviderRequest() });
      if (host === IP_HOST) return Response.json({ ip: PROBED_IP });
      if (target === CHALLENGE_URL) return Response.json({ ...CHALLENGE_FIXTURE });
      if (target === CHAT_URL) return Response.json(completion("hello"));
      throw new Error(`unexpected mocked URL ${target}`);
    });

    const result = await gatewayExecute(new TinyCmsExecutor(), tinyCmsInput({ route: "billed" }));

    expect(result.response.status).toBe(200);
    // The shared transport marks the send that spends the account's quota; the
    // IP lookup and the challenge are setup sends and carry no marker.
    expect(sends.map((entry) => entry.quotaBearing)).toEqual([false, false, true]);
    expect(sends.map((entry) => entry.host)).toEqual([IP_HOST, TINYCMS_HOST, TINYCMS_HOST]);
  });

  it("aborts a stalled probe at the 5s local bound, far below the shared header deadline", async () => {
    wire.ip.mode = "stall";
    const controller = new AbortController();

    const pending = gatewayExecute(new TinyCmsExecutor(), tinyCmsInput({ route: "real-time", signal: controller.signal }));
    const settled = await Promise.race([
      pending.then(() => "resolved", (error) => `rejected:${error?.name}`),
      new Promise((resolve) => setTimeout(() => resolve("still-probing"), 15_000)),
    ]);
    if (settled === "still-probing") {
      controller.abort();
      await pending.then(() => {}, () => {});
    }

    expect(settled).toBe("resolved");
    // The probe gave up on its own 5s bound, not on the 60s header deadline.
    const probeWindow = wire.ipAbortedAt - wire.ipStartedAt;
    expect(probeWindow).toBeGreaterThanOrEqual(4_500);
    expect(probeWindow).toBeLessThan(15_000);
    // The fallback kept the request alive.
    expect(chatCalls()).toHaveLength(1);
    expect(chatCalls()[0].options.headers["x-secure-client-ip"]).toBe(FALLBACK_IP);
  });

  it("treats caller cancellation during the probe as terminal and sends no chat", async () => {
    wire.ip.mode = "stall";
    const controller = new AbortController();

    const pending = gatewayExecute(new TinyCmsExecutor(), tinyCmsInput({ route: "cancelled", signal: controller.signal }));
    await vi.waitFor(() => expect(ipCalls()).toHaveLength(1));
    controller.abort(new DOMException("client went away", "AbortError"));

    const error = await pending.then(() => null, (thrown) => thrown);
    expect(error?.name).toBe("AbortError");
    // Only the probe ran: the challenge never left and the chat was never sent.
    expect(challengeCalls()).toHaveLength(0);
    expect(chatCalls()).toHaveLength(0);
    expect(proxyFetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the probed IP for the route and reuses the cached entry", async () => {
    const first = await gatewayExecute(new TinyCmsExecutor(), tinyCmsInput({ route: "cache-a" }));
    expect(first.response.status).toBe(200);
    expect(chatCalls()).toHaveLength(1);
    expect(chatCalls()[0].options.headers["x-secure-client-ip"]).toBe(PROBED_IP);
    expect(ipCalls()).toHaveLength(1);

    // The same route reuses the cached IP and does not probe again.
    const second = await gatewayExecute(new TinyCmsExecutor(), tinyCmsInput({ route: "cache-a" }));
    expect(second.response.status).toBe(200);
    expect(ipCalls()).toHaveLength(1);
    expect(chatCalls()).toHaveLength(2);
    expect(chatCalls()[1].options.headers["x-secure-client-ip"]).toBe(PROBED_IP);

    // Another route has its own cache key and probes again.
    const third = await gatewayExecute(new TinyCmsExecutor(), tinyCmsInput({ route: "cache-b" }));
    expect(third.response.status).toBe(200);
    expect(ipCalls()).toHaveLength(2);
    expect(chatCalls()).toHaveLength(3);
    expect(chatCalls()[2].options.headers["x-secure-client-ip"]).toBe(PROBED_IP);
  });
});
