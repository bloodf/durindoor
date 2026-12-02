// The veoaifree.com nonce page and result poll are fixed-origin requests: a
// redirect is refused, never followed and never read. The real executor, shared
// sender and proxy-aware fetch run; only the physical fetch is synthetic.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";
import { VeoAIFreeWebExecutor } from "../../open-sse/executors/veoaifree-web.js";
import { QuotaDispatchUnavailableError } from "../../open-sse/services/quota/dispatch.js";
import {
  runWithProviderAttemptContext,
  settleProviderAttemptDispatch
} from "../../open-sse/services/providerAttemptContext.js";

const ORIGIN = "https://veoaifree.com";
const FOREIGN = "https://foreign.invalid/landing";
const VIDEO = "https://video.invalid/synthetic.mp4";
const NONCE_PAGE = 'nonce":"abc123"';
const REFUSED = "veoaifree.com redirected a setup request; the redirect was refused";

let sends;
let restoreFetch;
let network;

beforeEach(() => {
  vi.useFakeTimers();
  sends = [];
  network = vi.fn();
  restoreFetch = __setOriginalFetchForTesting(network);
});

afterEach(() => {
  vi.useRealTimers();
  restoreFetch();
});

const stepOf = (url, options) => {
  if (!url.endsWith("admin-ajax.php")) return url.startsWith(ORIGIN) ? "nonce" : "other";
  return new URLSearchParams(options.body).get("actionType") === "final-video-results" ? "poll" : "generate";
};

/** Answer each physical send in order, recording what reached the network. */
function serve(...answers) {
  network.mockImplementation(async (url, options) => {
    sends.push({ url: String(url), options, step: stepOf(String(url), options) });
    const answer = answers.shift();
    if (answer === undefined) throw new Error(`unexpected fetch ${url}`);
    return answer(String(url), options);
  });
}

const located = (response, url, redirected = false) => {
  Object.defineProperties(response, { url: { value: url }, redirected: { value: redirected } });
  return response;
};
const ok = (body, url) => (requested) => located(new Response(body), url ?? new URL(requested).href);

/** A body that records whether anyone pulled or cancelled it. */
function watchedBody(text) {
  const seen = { pulled: false, cancelled: false };
  const stream = new ReadableStream({
    pull(controller) {
      seen.pulled = true;
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
    cancel() { seen.cancelled = true; }
  }, { highWaterMark: 0 });
  return { seen, stream };
}

/**
 * A redirect as the physical transport behaves: "follow" requests the foreign
 * Location and returns its answer, "error" rejects, "manual" returns the 3xx.
 */
function redirect(foreignText, status = 302, location = FOREIGN) {
  const first = watchedBody(foreignText);
  const final = watchedBody(foreignText);
  const answer = (url, options) => {
    if (options.redirect === "error") throw new TypeError("fetch failed", { cause: new Error("unexpected redirect") });
    if (options.redirect === "manual") return located(new Response(first.stream, { status, headers: { location } }), url);
    sends.push({ url: location, options, step: "followed" });
    return located(new Response(final.stream), location, true);
  };
  return { answer, bodies: [first.seen, final.seen] };
}

const ticket = () => ({ tracked: true, settle: vi.fn().mockResolvedValue({ changed: true }), release: vi.fn() });

function run({ model = "veo-3.1", beginQuotaDispatch, ...input } = {}) {
  const quota = ticket();
  const begin = beginQuotaDispatch ?? vi.fn().mockResolvedValue(quota);
  const pending = runWithProviderAttemptContext(() => 1, () => new VeoAIFreeWebExecutor()
    .execute({ model, body: { prompt: "synthetic rain" }, stream: false, credentials: {}, ...input }), { beginQuotaDispatch: begin });
  // Observed here so a rejection during timer advancement is not reported as unhandled.
  pending.catch(() => {});
  return { pending, quota, begin };
}

/** Run the whole bounded poll window on fake time. */
const drain = () => vi.advanceTimersByTimeAsync(600_000);
const steps = () => sends.map((send) => send.step);
const untouched = (bodies) => expect(bodies.map((body) => body.pulled)).toEqual(bodies.map(() => false));
const errorOf = async (result) => (await result.response.json()).error.message;

describe("nonce redirect (#2819)", () => {
  it.each([301, 302, 303, 307, 308])("refuses a %s before reading, with zero billable generates", async (status) => {
    const hop = redirect(NONCE_PAGE, status);
    serve(hop.answer, ok("synthetic-scene"), ok(VIDEO));
    const { pending, begin } = run();
    await drain();
    const result = await pending;

    expect(steps()).toEqual(["nonce"]);
    expect(sends[0].options.redirect).toBe("manual");
    untouched(hop.bodies);
    expect(hop.bodies[0].cancelled).toBe(true);
    expect(begin).not.toHaveBeenCalled();
    expect(result.response.status).toBe(502);
    expect(await errorOf(result)).toBe(REFUSED);
    // Nothing was billed, so ordinary failure handling still applies.
    expect(result.claudeRequestScoped).toBeUndefined();
  });

  it.each([
    ["a same-origin 3xx", `${ORIGIN}/`, false, 302],
    ["an already followed same-origin hop", `${ORIGIN}/moved`, true, 200],
    ["an already followed foreign hop", FOREIGN, true, 200],
    ["a foreign answer without the redirected flag", FOREIGN, false, 200],
    ["a plain-HTTP answer", "http://veoaifree.com/", false, 200],
    ["a lookalike host", "https://veoaifree.com.foreign.invalid/", false, 200]
  ])("refuses %s without reading it", async (_name, url, redirected, status) => {
    const body = watchedBody(NONCE_PAGE);
    serve(() => located(new Response(body.stream, { status }), url, redirected));
    const { pending, begin } = run({ model: "veo-image" });
    const result = await pending;

    expect(steps()).toEqual(["nonce"]);
    untouched([body.seen]);
    expect(begin).not.toHaveBeenCalled();
    expect(await errorOf(result)).toBe(REFUSED);
  });
});

describe("poll redirect (#2819)", () => {
  it.each([301, 302, 303, 307, 308])("ends on the first %s poll with no further send or generate", async (status) => {
    const hop = redirect(VIDEO, status);
    serve(ok(NONCE_PAGE), ok("synthetic-scene"), hop.answer);
    const { pending, quota, begin } = run();
    await drain();
    const result = await pending;

    expect(steps()).toEqual(["nonce", "generate", "poll"]);
    expect(sends[2].options.redirect).toBe("manual");
    untouched(hop.bodies);
    expect(hop.bodies[0].cancelled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(result.response.status).toBe(502);
    const text = await result.response.clone().text();
    expect(text).toContain(REFUSED);
    expect(text).not.toContain("foreign.invalid");
    // The accepted generate has an unknown outcome: terminal, never replayed.
    expect(result.claudeRequestScoped).toBe(true);
    expect(result.response.upstreamPartialOutput).toBe(true);
    // One reservation, handed to the failed response: not released as unsent.
    expect(begin).toHaveBeenCalledOnce();
    expect(quota.release).not.toHaveBeenCalled();
    expect(quota.settle).not.toHaveBeenCalled();
    await settleProviderAttemptDispatch(result.response, { success: false });
    expect(quota.settle).toHaveBeenCalledExactlyOnceWith({ success: false, reason: "fallback" });
  });

  it("refuses an already followed poll answer after an earlier clean poll", async () => {
    const body = watchedBody(VIDEO);
    serve(ok(NONCE_PAGE), ok("synthetic-scene"), ok(""), () => located(new Response(body.stream), FOREIGN, true));
    const { pending } = run();
    await drain();
    const result = await pending;

    expect(steps()).toEqual(["nonce", "generate", "poll", "poll"]);
    untouched([body.seen]);
    expect(await errorOf(result)).toBe(REFUSED);
    expect(result.claudeRequestScoped).toBe(true);
  });
});

describe("unchanged controls (#2819)", () => {
  it("completes on the fixed origin, charging the generate once", async () => {
    serve(ok(NONCE_PAGE), ok("synthetic-scene"), ok(""), ok(VIDEO));
    const { pending, begin } = run();
    await drain();
    const result = await pending;

    expect(steps()).toEqual(["nonce", "generate", "poll", "poll"]);
    expect([0, 2, 3].map((index) => sends[index].options.redirect)).toEqual(["manual", "manual", "manual"]);
    // The quota-bearing send keeps the transport's own refusal policy.
    expect(sends[1].options.redirect).toBe("error");
    expect(new URLSearchParams(sends[3].options.body).get("nonce")).toBe("abc123");
    expect(result.response.status).toBe(200);
    expect((await result.response.json()).data).toEqual([{ url: VIDEO, type: "video" }]);
    expect(result.claudeRequestScoped).toBeUndefined();
    expect(begin).toHaveBeenCalledOnce();
  });

  it("accepts the bound HTTP relay as the answering URL", async () => {
    const relay = "https://relay.invalid/";
    serve(ok(NONCE_PAGE, relay), ok("synthetic-scene", relay), ok(VIDEO, relay));
    const { pending } = run({ proxyOptions: { vercelRelayUrl: relay } });
    await drain();

    expect((await pending).response.status).toBe(200);
    expect(sends.map((send) => send.url)).toEqual([relay, relay, relay]);
  });

  it("keeps retrying a poll that fails for another reason", async () => {
    serve(ok(NONCE_PAGE), ok("synthetic-scene"), () => { throw new TypeError("synthetic reset"); }, ok(VIDEO));
    const { pending } = run();
    await drain();

    expect((await pending).response.status).toBe(200);
    expect(steps()).toEqual(["nonce", "generate", "poll", "poll"]);
  });

  it("sends and charges nothing when already aborted", async () => {
    serve();
    const begin = vi.fn();
    await expect(run({ signal: AbortSignal.abort(), beginQuotaDispatch: begin }).pending)
      .rejects.toMatchObject({ name: "AbortError" });
    expect(sends).toEqual([]);
    expect(begin).not.toHaveBeenCalled();
  });

  it("stops polling on abort and settles the accepted generate as aborted", async () => {
    serve(ok(NONCE_PAGE), ok("synthetic-scene"), ok(""));
    const controller = new AbortController();
    const { pending, quota } = run({ signal: controller.signal });
    await vi.advanceTimersByTimeAsync(20_000);
    controller.abort(new DOMException("synthetic abort", "AbortError"));

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await drain();
    expect(steps()).toEqual(["nonce", "generate", "poll"]);
    expect(quota.settle).toHaveBeenCalledExactlyOnceWith({ success: false, reason: "abort" });
  });

  it("makes no generate when quota is denied", async () => {
    serve(ok(NONCE_PAGE));
    const begin = vi.fn().mockRejectedValue(new QuotaDispatchUnavailableError());

    await expect(run({ beginQuotaDispatch: begin }).pending).rejects.toMatchObject({ code: "QUOTA_DISPATCH_UNAVAILABLE" });
    expect(steps()).toEqual(["nonce"]);
  });
});
