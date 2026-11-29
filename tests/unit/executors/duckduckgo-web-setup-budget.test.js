import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __setOriginalFetchForTesting } from "../../../open-sse/utils/proxyFetch.js";
import { DuckDuckGoWebExecutor } from "../../../open-sse/executors/duckduckgo-web.js";
import { QuotaDispatchUnavailableError } from "../../../open-sse/services/quota/dispatch.js";
import {
  runWithProviderAttemptContext,
  settleProviderAttemptDispatch
} from "../../../open-sse/services/providerAttemptContext.js";

// DuckDuckGo mints a VQD token with a status GET before the chat send. That
// GET is setup, not quota-bearing, and it carries its own 30s budget so a
// stalled token request cannot eat the shared 60s header deadline (#2800).
//
// The executor and the shared sender run for real here; only the network is
// inert. The transport is replaced at the original fetch, so the quota
// dispatch, the redirect policy and the dispatch clock stay in the loop.

const messages = [{ role: "user", content: "hi" }];
const SETUP_BUDGET_MS = 30_000;
// The shared sender stops a send that returns no headers within
// FETCH_CONNECT_TIMEOUT_MS (60s by default). The setup budget must win
// before that, so the header deadline must not be what ends the request.
const HEADER_DEADLINE_MESSAGE = "fetch connect timeout";
const PROXY_ENV_KEYS = [
  "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY",
  "http_proxy", "https_proxy", "all_proxy", "no_proxy"
];

// Captured before any fake timer is installed, so a test can yield to the
// real event loop without moving the clock the deadline lives on.
const realSetTimeout = globalThis.setTimeout;

let sends;
let fetch;
let restoreFetch;
let armedTimeouts;

beforeEach(() => {
  sends = [];
  armedTimeouts = [];
  fetch = vi.fn();
  restoreFetch = __setOriginalFetchForTesting(fetch);
  for (const key of PROXY_ENV_KEYS) vi.stubEnv(key, undefined);
  // AbortSignal.timeout drives an internal timer that fake timers cannot
  // reach, so the timeout signal is rebuilt here from the faked setTimeout.
  // The signal contract is unchanged: a signal that aborts with a
  // TimeoutError once the deadline passes.
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
    }, ms);
    timer.unref?.();
    armedTimeouts.push({ ms, timer });
    return controller.signal;
  });
});

afterEach(() => {
  for (const { timer } of armedTimeouts) clearTimeout(timer);
  armedTimeouts = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  restoreFetch();
});

/** Yield to the real event loop so the pending microtask chain settles. */
function flush() {
  return new Promise((resolve) => realSetTimeout(resolve, 0));
}

/** Answer the status GET and the chat POST. */
function serveDuck() {
  fetch.mockImplementation(async (url, options) => {
    sends.push({ url: String(url), options });
    if (String(url).endsWith("/status")) {
      return new Response("{}", { headers: { "x-vqd-4": "vqd" } });
    }
    return new Response('data: {"content":"hi"}\ndata: [DONE]\n', {
      headers: { "content-type": "text/event-stream" }
    });
  });
}

/** Never answer the status GET: the request only settles when it is aborted. */
function stallStatus() {
  fetch.mockImplementation((url, options) => {
    sends.push({ url: String(url), options });
    return new Promise((_resolve, reject) => {
      const signal = options?.signal;
      if (signal?.aborted) { reject(signal.reason); return; }
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  });
}

const request = (extra = {}) => ({ model: "gpt-4o-mini", body: { messages }, stream: false, ...extra });

describe("DuckDuckGo setup budget (#2800)", () => {
  it("abandons a stalled VQD status request at the 30s setup budget, before any billable chat send", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    stallStatus();
    const executor = new DuckDuckGoWebExecutor();
    const beginQuotaDispatch = vi.fn();
    let clock = 100;
    const onProviderAttempt = vi.fn(() => ++clock);

    const outcome = { state: "pending", error: null };
    const pending = runWithProviderAttemptContext(onProviderAttempt,
      () => executor.execute(request({ signal: new AbortController().signal })),
      { beginQuotaDispatch }).then(
      (value) => { outcome.state = "resolved"; outcome.value = value; },
      (error) => { outcome.state = "rejected"; outcome.error = error; }
    );

    // The VQD status GET is in flight and stalled.
    await flush();
    expect(sends).toHaveLength(1);
    expect(sends[0].url).toContain("/duckchat/v1/status");

    // One tick before the setup budget the request is still waiting.
    await vi.advanceTimersByTimeAsync(SETUP_BUDGET_MS - 1);
    expect(outcome.state).toBe("pending");

    // The setup budget expires and the request is abandoned.
    await vi.advanceTimersByTimeAsync(1);
    await flush();

    expect(outcome.state).toBe("rejected");
    expect(outcome.error?.name).toBe("TimeoutError");
    // The shared header deadline did not end this request; the setup budget did.
    expect(outcome.error?.message).not.toBe(HEADER_DEADLINE_MESSAGE);
    expect(armedTimeouts.map((entry) => entry.ms)).toContain(SETUP_BUDGET_MS);

    // No billable chat send, and no quota ticket was taken for it.
    expect(sends.filter((send) => send.url.includes("/duckchat/v1/chat"))).toEqual([]);
    expect(beginQuotaDispatch).not.toHaveBeenCalled();
    expect(onProviderAttempt).toHaveBeenCalledTimes(1);
    await pending;
  });

  it("completes the status and chat exchange and charges the billable send once", async () => {
    serveDuck();
    const executor = new DuckDuckGoWebExecutor();
    const ticket = { tracked: true, settle: vi.fn().mockResolvedValue({ changed: true }), release: vi.fn() };
    const beginQuotaDispatch = vi.fn().mockResolvedValue(ticket);
    let clock = 100;
    const onProviderAttempt = vi.fn(() => ++clock);

    const result = await runWithProviderAttemptContext(onProviderAttempt,
      () => executor.execute(request()), { beginQuotaDispatch });

    expect(result.response.status).toBe(200);
    expect(await result.response.text()).toContain('"content":"hi"');
    expect(sends.map((send) => send.url)).toEqual([
      expect.stringContaining("/duckchat/v1/status"),
      expect.stringContaining("/duckchat/v1/chat")
    ]);
    expect(beginQuotaDispatch).toHaveBeenCalledOnce();
    expect(onProviderAttempt).toHaveBeenCalledTimes(2);
    expect(result.attemptStartedAt).toBe(102);
    await settleProviderAttemptDispatch(result.response, { success: true });
    expect(ticket.settle).toHaveBeenCalledOnce();
  });

  it("honours a pre-aborted signal without sending or charging", async () => {
    serveDuck();
    const executor = new DuckDuckGoWebExecutor();
    const beginQuotaDispatch = vi.fn();

    await expect(runWithProviderAttemptContext(() => 1,
      () => executor.execute(request({ signal: AbortSignal.abort() })), { beginQuotaDispatch }))
      .rejects.toMatchObject({ name: "AbortError" });

    expect(sends).toEqual([]);
    expect(beginQuotaDispatch).not.toHaveBeenCalled();
  });

  it("surfaces a local quota denial without making the billable send", async () => {
    serveDuck();
    const executor = new DuckDuckGoWebExecutor();
    const beginQuotaDispatch = vi.fn().mockRejectedValue(new QuotaDispatchUnavailableError());

    await expect(runWithProviderAttemptContext(() => 1,
      () => executor.execute(request()), { beginQuotaDispatch }))
      .rejects.toMatchObject({ code: "QUOTA_DISPATCH_UNAVAILABLE" });

    // The uncharged setup request still happened; the billable chat send did not.
    expect(sends.map((send) => send.url)).toEqual([
      expect.stringContaining("/duckchat/v1/status")
    ]);
  });
});
