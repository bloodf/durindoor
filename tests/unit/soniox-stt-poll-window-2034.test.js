// Polling window of the staged, unregistered Soniox asynchronous transcription
// adapter (#2034, #2689). The source polls for at most SONIOX_POLL_WINDOW_MS;
// the adapter stops at the earlier of that window, counted from the first poll
// pass, and its own total deadline. Closed mocks only: an injected transport,
// synthetic keys, and either an injected clock and wait or Vitest fake timers.
// Passing here says nothing about the live service.
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  SONIOX_FILES_URL,
  SONIOX_POLL_INTERVAL_MS,
  SONIOX_POLL_WINDOW_MS,
  SONIOX_STT_CALL_TIMEOUT_MS,
  SONIOX_STT_TOTAL_TIMEOUT_MS,
  SONIOX_TRANSCRIPTIONS_URL,
} from "../../open-sse/services/providerParity/native-soniox-tts-stt/config.js";
import { createSonioxSttAdapter } from "../../open-sse/services/providerParity/native-soniox-tts-stt/index.js";

const STATUS_URL = `${SONIOX_TRANSCRIPTIONS_URL}/job-1`;
const TRANSCRIPT_URL = `${STATUS_URL}/transcript`;
const CREDENTIALS = { apiKey: "soniox-SYNTHETIC-window-0001", connectionId: "conn-window" };
// Ends a loop that has no bound of its own, so a regression fails an assertion
// instead of starving the runner. Far above the 60 checks the window allows.
const RUNAWAY = 500;

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const pending = () => json({ status: "processing" });
const completed = () => json({ status: "completed" });
const transcript = () => json({ text: "soniox result" });
const hang = () => new Promise(() => {});
const stalledBody = () => new Response(new ReadableStream({
  start(controller) { controller.enqueue(new TextEncoder().encode('{"status":')); },
}), { status: 200, headers: { "content-type": "application/json" } });

/**
 * A transport routed by URL. `status(n)` answers the n-th status check (from 1).
 * `elapse` runs before the upload and the create answer.
 */
function soniox({ status = pending, read = transcript, elapse = {} } = {}) {
  const calls = [];
  let checks = 0;
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), method: init.method, at: Date.now(), signal: init.signal });
    if (url === SONIOX_FILES_URL) {
      elapse.upload?.();
      return json({ id: "file-1" });
    }
    if (url === SONIOX_TRANSCRIPTIONS_URL) {
      elapse.create?.();
      return json({ id: "job-1", status: "queued" });
    }
    if (url === STATUS_URL) {
      checks += 1;
      return checks > RUNAWAY ? json({ status: "runaway" }) : status(checks, init);
    }
    if (url === TRANSCRIPT_URL) return read(init);
    throw new Error(`Unexpected request: ${url}`);
  };
  const count = (url) => calls.filter((call) => call.url === url).length;
  return { fetchImpl, calls, count };
}

/** An injected clock that only `wait` and explicit `tick` calls move. */
function manualClock() {
  const state = { time: 0, waits: [] };
  state.now = () => state.time;
  state.tick = (ms) => () => { state.time += ms; };
  state.wait = async (ms, signal) => {
    if (signal?.aborted) throw signal.reason;
    state.waits.push(ms);
    state.time += ms;
  };
  return state;
}

const run = (adapter, { signal } = {}) => {
  const formData = new FormData();
  formData.append("file", new File([Buffer.from("RIFFfakeaudio")], "clip.wav", { type: "audio/wav" }));
  return adapter.transcribe({ model: "stt-async-v5", formData, credentials: CREDENTIALS, kind: "transcription", signal });
};

/** One upload and one create: an accepted job is never created again. */
const expectCreatedOnce = (upstream) => {
  expect(upstream.count(SONIOX_FILES_URL)).toBe(1);
  expect(upstream.count(SONIOX_TRANSCRIPTIONS_URL)).toBe(1);
};

const expectUnknownJob = (result, status, jobState) => {
  expect(result.success).toBe(false);
  expect(result.status).toBe(status);
  expect(result.accounting).toBeUndefined();
  expect(result.acceptedJob).toMatchObject({ modality: "stt", cost: null, costStatus: "unknown", costSource: "accepted-job" });
  expect(result.acceptedJob.meta).toEqual({ jobState, jobId: "job-1" });
};

describe("Soniox poll window bounds", () => {
  it("uses the existing source constants", () => {
    expect([SONIOX_POLL_INTERVAL_MS, SONIOX_POLL_WINDOW_MS, SONIOX_STT_CALL_TIMEOUT_MS, SONIOX_STT_TOTAL_TIMEOUT_MS])
      .toEqual([2_000, 120_000, 60_000, 240_000]);
  });

  it.each([
    ["the default 240 s total deadline", {}],
    ["a longer total deadline", { totalTimeoutMs: 600_000 }],
  ])("stops polling at 120 s under %s", async (_label, options) => {
    const clock = manualClock();
    const upstream = soniox();
    const result = await run(createSonioxSttAdapter({ ...options, fetchImpl: upstream.fetchImpl, now: clock.now, wait: clock.wait }));
    expectUnknownJob(result, 504, "poll-timeout");
    expect(clock.time).toBe(120_000);
    expect(clock.waits).toEqual(Array(60).fill(2_000));
    // Checks at 2 s through 118 s; the last wait ends the window and sends nothing.
    expect(upstream.count(STATUS_URL)).toBe(59);
    expect(upstream.count(TRANSCRIPT_URL)).toBe(0);
    expectCreatedOnce(upstream);
  });

  it("starts the window after the upload and the create, not before them", async () => {
    const clock = manualClock();
    const upstream = soniox({ elapse: { upload: clock.tick(50_000), create: clock.tick(50_000) } });
    const result = await run(createSonioxSttAdapter({ fetchImpl: upstream.fetchImpl, now: clock.now, wait: clock.wait }));
    expectUnknownJob(result, 504, "poll-timeout");
    expect(clock.time).toBe(100_000 + 120_000);
    expect(upstream.count(STATUS_URL)).toBe(59);
    expectCreatedOnce(upstream);
  });

  it("lets what is left of the total deadline win when it is shorter than the window", async () => {
    const clock = manualClock();
    const upstream = soniox({ elapse: { upload: clock.tick(100_000), create: clock.tick(50_000) } });
    const result = await run(createSonioxSttAdapter({ fetchImpl: upstream.fetchImpl, now: clock.now, wait: clock.wait }));
    expectUnknownJob(result, 504, "poll-timeout");
    expect(clock.time).toBe(240_000);
    expect(upstream.count(STATUS_URL)).toBe(44);
    expectCreatedOnce(upstream);
  });

  it("lets a lower total deadline win and clips the last wait to it", async () => {
    const clock = manualClock();
    const upstream = soniox();
    const result = await run(createSonioxSttAdapter({ fetchImpl: upstream.fetchImpl, totalTimeoutMs: 5_000, now: clock.now, wait: clock.wait }));
    expectUnknownJob(result, 504, "poll-timeout");
    expect(clock.waits).toEqual([2_000, 2_000, 1_000]);
    expect(clock.time).toBe(5_000);
    expect(upstream.count(STATUS_URL)).toBe(2);
    expectCreatedOnce(upstream);
  });

  it("keeps a custom poll interval inside the same window", async () => {
    const clock = manualClock();
    const upstream = soniox();
    const result = await run(createSonioxSttAdapter({ fetchImpl: upstream.fetchImpl, pollIntervalMs: 50_000, now: clock.now, wait: clock.wait }));
    expectUnknownJob(result, 504, "poll-timeout");
    expect(clock.waits).toEqual([50_000, 50_000, 20_000]);
    expect(clock.time).toBe(120_000);
    expect(upstream.count(STATUS_URL)).toBe(2);
  });

  it("applies the window to repeated transient status failures", async () => {
    const clock = manualClock();
    const upstream = soniox({ status: () => json({}, 503) });
    const result = await run(createSonioxSttAdapter({ fetchImpl: upstream.fetchImpl, now: clock.now, wait: clock.wait }));
    expectUnknownJob(result, 504, "poll-timeout");
    expect(clock.time).toBe(120_000);
    expect(upstream.count(STATUS_URL)).toBe(59);
    expectCreatedOnce(upstream);
  });
});

describe("Soniox polling with a clock that does not advance", () => {
  const frozen = { now: () => 0, wait: async () => {} };

  it.each([
    ["the source 2 s interval", undefined, 60],
    ["a 500 ms interval", 500, 240],
    ["a 7 s interval", 7_000, 18],
    ["an interval longer than the window", 200_000, 1],
    ["an unbounded interval", Number.POSITIVE_INFINITY, 1],
  ])("ends after window / interval status checks with %s", async (_label, pollIntervalMs, expected) => {
    const upstream = soniox();
    const result = await run(createSonioxSttAdapter({ ...frozen, fetchImpl: upstream.fetchImpl, pollIntervalMs }));
    expectUnknownJob(result, 504, "poll-timeout");
    expect(upstream.count(STATUS_URL)).toBe(expected);
    expect(upstream.count(TRANSCRIPT_URL)).toBe(0);
    expectCreatedOnce(upstream);
  });

  it("derives the count from the window, not from a shorter total deadline", async () => {
    const upstream = soniox();
    const result = await run(createSonioxSttAdapter({ ...frozen, fetchImpl: upstream.fetchImpl, totalTimeoutMs: 5_000 }));
    expectUnknownJob(result, 504, "poll-timeout");
    expect(upstream.count(STATUS_URL)).toBe(60);
  });

  it("also counts transient failures, which never re-create the job", async () => {
    const upstream = soniox({ status: () => Promise.reject(new TypeError("fetch failed")) });
    const result = await run(createSonioxSttAdapter({ ...frozen, fetchImpl: upstream.fetchImpl }));
    expectUnknownJob(result, 504, "poll-timeout");
    expect(upstream.count(STATUS_URL)).toBe(60);
    expectCreatedOnce(upstream);
  });

  it("still reads the transcript when the last allowed check completes", async () => {
    const upstream = soniox({ status: (n) => (n === 60 ? completed() : pending()) });
    const result = await run(createSonioxSttAdapter({ ...frozen, fetchImpl: upstream.fetchImpl }));
    expect(result.success).toBe(true);
    expect(await result.response.json()).toEqual({ text: "soniox result" });
    expect(upstream.count(TRANSCRIPT_URL)).toBe(1);
  });
});

// The default `wait` and `now`, driven by fake timers, so the per-call abort
// timers are exercised too.
describe("Soniox poll window on the default timers", () => {
  afterEach(() => vi.useRealTimers());

  /** Start a transcription and report when, in fake milliseconds, it settled. */
  function start(upstream, options = {}, request = {}) {
    vi.useFakeTimers({ now: 0 });
    const outcome = { settledAt: null, result: null };
    run(createSonioxSttAdapter({ ...options, fetchImpl: upstream.fetchImpl }), request).then((result) => {
      outcome.settledAt = Date.now();
      outcome.result = result;
    });
    return outcome;
  }

  /** Move to one millisecond before `ms`, check nothing settled, then reach it. */
  async function settlesAt(outcome, ms) {
    await vi.advanceTimersByTimeAsync(ms - 1 - Date.now());
    expect(outcome.settledAt).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(outcome.settledAt).toBe(ms);
  }

  it("times out a pending job at 120 s", async () => {
    const upstream = soniox();
    const outcome = start(upstream);
    await settlesAt(outcome, 120_000);
    expectUnknownJob(outcome.result, 504, "poll-timeout");
    expect(upstream.count(STATUS_URL)).toBe(59);
    expectCreatedOnce(upstream);
  });

  it("aborts a hung status check at the window end instead of its 60 s ceiling", async () => {
    const upstream = soniox({ status: (n) => (n === 50 ? hang() : pending()) });
    const outcome = start(upstream);
    await settlesAt(outcome, 120_000);
    expectUnknownJob(outcome.result, 504, "poll-timeout");
    expect(upstream.calls.at(-1).at).toBe(100_000);
    expect(upstream.calls.at(-1).signal.aborted).toBe(true);
    expectCreatedOnce(upstream);
  });

  it("keeps the 60 s per-call ceiling for a status check early in the window", async () => {
    const upstream = soniox({ status: (n) => (n === 1 ? hang() : completed()) });
    const outcome = start(upstream);
    await settlesAt(outcome, 2_000 + 60_000 + 2_000);
    expect(outcome.result.success).toBe(true);
  });

  it("ends a stalled status body at the window end with the existing poll-failed result", async () => {
    const upstream = soniox({ status: (n) => (n === 50 ? stalledBody() : pending()) });
    const outcome = start(upstream);
    await settlesAt(outcome, 120_000);
    expectUnknownJob(outcome.result, 502, "poll-failed");
    expectCreatedOnce(upstream);
  });

  it.each([
    ["the 60 s per-call ceiling, past the poll window", {}, 118_000 + 60_000],
    ["what is left of a lower total deadline", { totalTimeoutMs: 150_000 }, 150_000],
  ])("bounds a hung transcript read of a completed job by %s", async (_label, options, end) => {
    const upstream = soniox({ status: (n) => (n === 59 ? completed() : pending()), read: hang });
    const outcome = start(upstream, options);
    await settlesAt(outcome, end);
    expectUnknownJob(outcome.result, 504, "accepted");
    expectCreatedOnce(upstream);
    expect(upstream.count(TRANSCRIPT_URL)).toBe(1);
  });

  it("returns a transcript that arrives after the window for a job completed inside it", async () => {
    const upstream = soniox({
      status: (n) => (n === 59 ? completed() : pending()),
      read: () => new Promise((resolve) => setTimeout(() => resolve(transcript()), 30_000)),
    });
    const outcome = start(upstream);
    await settlesAt(outcome, 148_000);
    expect(outcome.result.success).toBe(true);
    expect(await outcome.result.response.json()).toEqual({ text: "soniox result" });
    expect(outcome.result.accounting.meta.jobId).toBe("job-1");
  });

  it.each([
    ["during the poll wait", pending, 61_000],
    ["during a hung status check", () => hang(), 3_000],
  ])("records the running job when the caller aborts %s", async (_label, status, at) => {
    const controller = new AbortController();
    const upstream = soniox({ status });
    const outcome = start(upstream, {}, { signal: controller.signal });
    await vi.advanceTimersByTimeAsync(at);
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(outcome.settledAt).toBe(at);
    expectUnknownJob(outcome.result, 499, "accepted");
    expectCreatedOnce(upstream);
  });

  it("keeps a job Soniox reports as failed free of accepted-job accounting", async () => {
    const upstream = soniox({ status: (n) => (n === 59 ? json({ status: "error" }) : pending()) });
    const outcome = start(upstream);
    await settlesAt(outcome, 118_000);
    expect(outcome.result).toMatchObject({ success: false, status: 502 });
    expect(outcome.result.acceptedJob).toBeUndefined();
    expectCreatedOnce(upstream);
  });
});
