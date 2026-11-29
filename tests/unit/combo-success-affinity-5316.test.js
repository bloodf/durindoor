import { afterEach, describe, expect, it, vi } from "vitest";
import { handleComboChat, resetComboRotation } from "../../open-sse/services/combo.js";

const log = { info() {}, warn() {}, debug() {}, error() {} };
const A = "provider/a";
const B = "provider/b";
const C = "provider/c";
const ONE_HOUR_MS = 60 * 60 * 1000;
const AFFINITY_CAP = 1000;

afterEach(() => {
  vi.useRealTimers();
  resetComboRotation();
});

function ok(model) {
  return Response.json({ choices: [{ message: { role: "assistant", content: `out:${model}` } }] });
}

function fail(status, message) {
  return new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

async function chat({
  comboName,
  strategy = "fallback",
  stickyLimit = 1,
  session = "session-1",
  apiKeyId = "key-1",
  models = [A, B, C],
  members = [],
  message = "hello",
  stateless = false,
  body: requestBody = null,
  signal = null,
  serve = (model) => (model === A ? fail(429, "rate limit") : ok(model))
}) {
  const attempts = [];
  const body = requestBody || (stateless ? { messages: [] } : {
    conversation_id: session,
    messages: [{ role: "user", content: message }]
  });
  const response = await handleComboChat({
    body,
    models,
    comboName,
    comboStrategy: strategy,
    comboStickyLimit: stickyLimit,
    apiKeyId,
    comboMembers: members,
    autoSwitch: false,
    signal,
    log,
    handleSingleModel: async (_body, model) => {
      attempts.push(model);
      return serve(model);
    }
  });
  const payload = response.status === 200 ? await response.json() : null;
  return {
    attempts,
    status: response.status,
    output: payload?.choices?.[0]?.message?.content ?? null
  };
}

describe("successful combo member affinity", () => {
  it("retries the member that succeeded, not the member selected first", async () => {
    const comboName = "success-fallback";
    const first = await chat({ comboName });
    const second = await chat({
      comboName,
      message: "a later turn in the same session",
      serve: (model) => ok(model)
    });

    expect(first.attempts).toEqual([A, B]);
    expect(first.output).toBe(`out:${B}`);
    expect(second.attempts).toEqual([B]);
    expect(second.output).toBe(`out:${B}`);
  });

  it("commits the served member after its real empty-body retry succeeds", async () => {
    const comboName = "success-after-empty-retry";
    let callsToB = 0;
    const first = await chat({
      comboName,
      serve: (model) => {
        if (model === A) return fail(429, "rate limit");
        if (model === B && callsToB++ === 0) return Response.json({ choices: [] });
        return ok(model);
      }
    });
    const second = await chat({ comboName, serve: (model) => ok(model) });

    expect(first.attempts).toEqual([A, B, B]);
    expect(first.output).toBe(`out:${B}`);
    expect(second.attempts).toEqual([B]);
    expect(second.output).toBe(`out:${B}`);
  });

  it("does not pin a repeated prompt or url that has no conversation id", async () => {
    const undeclared = [
      { comboName: "success-undeclared-prompt", body: { messages: [{ role: "user", content: "hi" }] } },
      { comboName: "success-undeclared-url", body: { url: "https://example.com/page" } }
    ];
    for (const request of undeclared) {
      const first = await chat(request);
      const second = await chat({ ...request, serve: (model) => ok(model) });
      expect(first.attempts).toEqual([A, B]);
      expect(first.output).toBe(`out:${B}`);
      expect(second.attempts).toEqual([A]);
      expect(second.output).toBe(`out:${A}`);
    }
  });

  it("keeps keys, sessions, and combos on separate members", async () => {
    const comboName = "success-scope";
    await chat({ comboName, session: "s1", apiKeyId: "key-1" });

    const otherKey = await chat({ comboName, session: "s1", apiKeyId: "key-2" });
    const otherSession = await chat({ comboName, session: "s2", apiKeyId: "key-1" });
    const otherCombo = await chat({ comboName: "success-other-combo", session: "s1", apiKeyId: "key-1" });
    const same = await chat({
      comboName,
      session: "s1",
      apiKeyId: "key-1",
      serve: (model) => ok(model)
    });

    expect(otherKey.attempts).toEqual([A, B]);
    expect(otherKey.output).toBe(`out:${B}`);
    expect(otherSession.attempts).toEqual([A, B]);
    expect(otherSession.output).toBe(`out:${B}`);
    expect(otherCombo.attempts).toEqual([A, B]);
    expect(otherCombo.output).toBe(`out:${B}`);
    expect(same.attempts).toEqual([B]);
    expect(same.output).toBe(`out:${B}`);
  });

  it("does not commit a failure-only request or a cancelled request", async () => {
    const failed = await chat({
      comboName: "success-fail-only",
      serve: () => fail(429, "rate limit")
    });
    const afterFailure = await chat({
      comboName: "success-fail-only",
      serve: (model) => (model === A ? fail(429, "rate limit") : ok(model))
    });

    const cancelled = await chat({
      comboName: "success-cancel",
      signal: AbortSignal.abort()
    });
    const afterCancel = await chat({ comboName: "success-cancel" });

    expect(failed.attempts).toEqual([A, B, C]);
    expect(failed.output).toBeNull();
    expect(afterFailure.attempts[0]).toBe(A);
    expect(afterFailure.output).toBe(`out:${B}`);
    expect(cancelled.status).toBe(499);
    expect(cancelled.attempts).toEqual([]);
    expect(afterCancel.attempts).toEqual([A, B]);
    expect(afterCancel.output).toBe(`out:${B}`);
  });

  it("does not commit an aborted member or a terminal error", async () => {
    const aborted = await chat({
      comboName: "success-abort-member",
      serve: () => {
        throw new DOMException("aborted", "AbortError");
      }
    });
    const afterAbort = await chat({ comboName: "success-abort-member" });
    const terminal = await chat({
      comboName: "success-terminal",
      serve: (model) => (model === A ? fail(501, "provider_port_pending: not wired") : ok(model))
    });
    const afterTerminal = await chat({ comboName: "success-terminal" });

    expect(aborted.output).toBeNull();
    expect(afterAbort.attempts[0]).toBe(A);
    expect(afterAbort.output).toBe(`out:${B}`);
    expect(terminal.status).toBe(501);
    expect(terminal.attempts).toEqual([A]);
    expect(afterTerminal.attempts[0]).toBe(A);
    expect(afterTerminal.output).toBe(`out:${B}`);
  });

  it("drops a committed member when that member fails and nobody else succeeds", async () => {
    const comboName = "success-drop-failed";
    const pinned = await chat({ comboName });
    const lost = await chat({
      comboName,
      serve: () => fail(429, "rate limit")
    });
    const again = await chat({ comboName });

    expect(pinned.output).toBe(`out:${B}`);
    expect(lost.attempts[0]).toBe(B);
    expect(lost.output).toBeNull();
    expect(again.attempts[0]).toBe(A);
    expect(again.output).toBe(`out:${B}`);
  });

  it("forgets a committed member after the affinity TTL and when it leaves the combo", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const comboName = "success-expiry";
    const pinned = await chat({ comboName });
    vi.advanceTimersByTime(ONE_HOUR_MS + 1);
    const expired = await chat({ comboName });
    const removed = await chat({
      comboName: "success-removed-member",
      models: [A, B]
    });
    const withoutMember = await chat({
      comboName: "success-removed-member",
      models: [A, C]
    });

    expect(pinned.output).toBe(`out:${B}`);
    expect(expired.attempts[0]).toBe(A);
    expect(expired.output).toBe(`out:${B}`);
    expect(removed.output).toBe(`out:${B}`);
    expect(withoutMember.attempts).toEqual([A, C]);
    expect(withoutMember.output).toBe(`out:${C}`);
  });

  it("evicts the oldest conversation when the shared affinity cap is full", async () => {
    const comboName = "success-capacity";
    const apiKeyId = "capacity-key";
    for (let i = 0; i < AFFINITY_CAP + 1; i++) {
      const result = await chat({ comboName, apiKeyId, session: `cap-${i}` });
      expect(result.output).toBe(`out:${B}`);
    }

    const oldest = await chat({
      comboName,
      apiKeyId,
      session: "cap-0",
      serve: (model) => (model === A ? fail(429, "rate limit") : ok(model))
    });
    const newest = await chat({
      comboName,
      apiKeyId,
      session: `cap-${AFFINITY_CAP}`,
      serve: (model) => ok(model)
    });

    expect(oldest.attempts[0]).toBe(A);
    expect(oldest.output).toBe(`out:${B}`);
    expect(newest.attempts).toEqual([B]);
    expect(newest.output).toBe(`out:${B}`);
  });

  it("preserves stateless round-robin, the sticky request counter, and weighted order", async () => {
    const stateless = [];
    for (let request = 0; request < 2; request++) {
      stateless.push(await chat({
        comboName: "success-stateless",
        strategy: "round-robin",
        stickyLimit: 1,
        stateless: true
      }));
    }

    const sticky = [];
    for (let request = 0; request < 4; request++) {
      sticky.push(await chat({
        comboName: "success-sticky-count",
        strategy: "round-robin",
        stickyLimit: 3,
        session: `sticky-${request}`,
        message: `sticky-three-${request}`
      }));
    }

    const random = Math.random;
    Math.random = () => 0.25;
    let weightedFirst;
    let weightedSecond;
    try {
      weightedFirst = await chat({
        comboName: "success-weighted",
        strategy: "weighted",
        session: "weighted-session"
      });
      weightedSecond = await chat({
        comboName: "success-weighted",
        strategy: "weighted",
        session: "weighted-session",
        message: "same weighted session, later turn"
      });
    } finally {
      Math.random = random;
    }

    const rotatedSession = [];
    for (let request = 0; request < 2; request++) {
      rotatedSession.push(await chat({
        comboName: "success-rr-sticky-one",
        strategy: "round-robin",
        stickyLimit: 1,
        session: "same-rr-session",
        message: "hi"
      }));
    }

    const stickySession = [];
    for (let request = 0; request < 3; request++) {
      stickySession.push(await chat({
        comboName: "success-rr-sticky-session",
        strategy: "round-robin",
        stickyLimit: 3,
        session: "same-sticky-session",
        message: request === 0 ? "hello" : `later-${request}`,
        serve: (model) => (request === 0 && model === A ? fail(429, "rate limit") : ok(model))
      }));
    }

    expect(stateless.map((result) => result.output)).toEqual([`out:${B}`, `out:${C}`]);
    expect(sticky.map((result) => result.output)).toEqual([`out:${B}`, `out:${B}`, `out:${B}`, `out:${C}`]);
    expect(weightedFirst.attempts).toEqual([A, B]);
    expect(weightedFirst.output).toBe(`out:${B}`);
    expect(weightedSecond.attempts).toEqual([A, B]);
    expect(weightedSecond.output).toBe(`out:${B}`);
    expect(rotatedSession.map((result) => result.output)).toEqual([`out:${B}`, `out:${C}`]);
    expect(stickySession.map((result) => result.attempts[0])).toEqual([A, B, B]);
    expect(stickySession.map((result) => result.output)).toEqual([`out:${B}`, `out:${B}`, `out:${B}`]);
  });
});
