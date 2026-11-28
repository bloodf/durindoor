import { describe, expect, it, vi } from "vitest";
import { getComboModelQuotaHealth, handleComboChat, LOCAL_POLICY_REJECTION, resetComboScoring } from "../../open-sse/services/combo.js";

const log = { info() {}, warn() {}, error() {}, debug() {} };

async function run(first, second = { text: "fallback" }) {
  const attempted = [];
  const response = await handleComboChat({
    body: { stream: false, messages: [{ role: "user", content: "hello" }] },
    models: ["p1/first", "p2/second"],
    handleSingleModel: async (_body, model) => {
      attempted.push(model);
      return Response.json(model === "p1/first" ? first : second);
    },
    log, comboName: "empty-json-port", comboStrategy: "fallback",
  });
  return { attempted, response, body: await response.json() };
}

describe("combo empty JSON failover (#5646)", () => {
  it.each([
    { text: "  " }, {}, { choices: [{ message: { content: "" }, finish_reason: "stop" }] },
    { content: [{ type: "text", text: " " }] },
    { candidates: [{ content: { parts: [{ text: "" }] }, finishReason: "STOP" }] },
    { output: [{ type: "message", content: [{ type: "output_text", text: "" }] }] },
  ])("retries and falls through for empty output %#", async (first) => {
    const result = await run(first);
    expect(result.attempted).toEqual(["p1/first", "p1/first", "p2/second"]);
    expect(result.body).toEqual({ text: "fallback" });
  });

  it.each([
    { choices: [{ message: { content: "answer" } }] },
    { choices: [{ message: { tool_calls: [{ id: "call" }] } }] },
    { choices: [{ message: { content: [{ type: "image_url", image_url: { url: "data:image/png;base64,AA" } }] } }] },
    { content: [{ type: "thinking", thinking: "reason" }] },
    { candidates: [{ content: { parts: [{ inlineData: { data: "AA" } }] } }] },
    { output: [{ type: "function_call", name: "tool" }] },
    { choices: [{ message: { content: "" }, finish_reason: "content_filter" }] },
    { candidates: [{ finishReason: "SAFETY" }] },
    { stop_reason: "refusal", content: [] },
    { provider_specific: true },
  ])("preserves usable or legitimate output %#", async (first) => {
    const result = await run(first);
    expect(result.attempted).toEqual(["p1/first"]);
    expect(result.body).toEqual(first);
  });

  it("returns a gateway error when both members remain empty", async () => {
    const result = await run({ text: "" }, { output: [] });
    expect(result.attempted).toEqual(["p1/first", "p1/first", "p2/second", "p2/second"]);
    expect(result.response.status).toBe(502);
    expect(result.body.error.message).toContain("empty content");
  });
});

const emptyChat = () => Response.json({ choices: [{ message: { content: "" } }] });
const chat = (text) => Response.json({ choices: [{ message: { content: text } }] });

async function dispatch(models, responders, options = {}) {
  const attempted = [];
  const response = await handleComboChat({
    body: { stream: false, messages: [{ role: "user", content: "hello" }] },
    models,
    handleSingleModel: async (_body, model) => {
      attempted.push(model);
      const visit = attempted.filter((item) => item === model).length;
      return responders[model](visit);
    },
    log,
    comboName: options.comboName,
    comboStrategy: options.comboStrategy || "fallback",
    autoSwitch: false,
  });
  return { attempted, response, body: await response.json() };
}

describe("empty-body retry classification (#2766)", () => {
  it("classifies a retry HTTP 200 error envelope instead of returning it as success", async () => {
    const alone = await dispatch(["p/only"], {
      "p/only": (visit) => visit === 1 ? emptyChat() : Response.json({ error: { message: "quota" } }),
    }, { comboName: "empty-retry-200-error" });
    expect(alone.attempted).toEqual(["p/only", "p/only"]);
    expect(alone.response.status).toBe(503);
    expect(alone.body).toEqual({ error: { message: "quota" } });

    const fallback = await dispatch(["p/first", "p/second"], {
      "p/first": (visit) => visit === 1 ? emptyChat() : Response.json({ error: { message: "quota" } }),
      "p/second": () => chat("fallback"),
    }, { comboName: "empty-retry-200-fallback" });
    expect(fallback.attempted).toEqual(["p/first", "p/first", "p/second"]);
    expect(fallback.response.status).toBe(200);
    expect(fallback.body).toEqual({ choices: [{ message: { content: "fallback" } }] });
  });

  it("returns a failed non-fallback retry unchanged and does not call the next member", async () => {
    const payload = { error: { message: "payload too large" } };
    const result = await dispatch(["p/first", "p/second"], {
      "p/first": (visit) => visit === 1 ? emptyChat() : new Response(JSON.stringify(payload), {
        status: 413,
        headers: { "content-type": "application/json", "x-member-flag": "kept" },
      }),
      "p/second": () => chat("should-not-run"),
    }, { comboName: "empty-retry-non-fallback" });
    expect(result.attempted).toEqual(["p/first", "p/first"]);
    expect(result.response.status).toBe(413);
    expect(result.response.headers.get("x-member-flag")).toBe("kept");
    expect(result.body).toEqual(payload);
  });

  it("keeps a request-scoped retry status, body and header", async () => {
    const payload = { error: { message: "unsupported parameter: reasoning_effort" } };
    const result = await dispatch(["p/only"], {
      "p/only": (visit) => visit === 1 ? emptyChat() : new Response(JSON.stringify(payload), {
        status: 422,
        headers: { "content-type": "application/json", "x-member-flag": "scoped" },
      }),
    }, { comboName: "empty-retry-request-scoped" });
    expect(result.attempted).toEqual(["p/only", "p/only"]);
    expect(result.response.status).toBe(422);
    expect(result.response.headers.get("x-member-flag")).toBe("scoped");
    expect(result.body).toEqual(payload);
  });

  it("preserves retry-after and status from a rate-limited retry", async () => {
    const now = Date.parse("2026-11-28T00:00:00Z");
    vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      const result = await dispatch(["p/only"], {
        "p/only": (visit) => visit === 1 ? emptyChat() : new Response(JSON.stringify({ error: { message: "rate limit" } }), {
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "30" },
        }),
      }, { comboName: "empty-retry-after" });
      expect(result.attempted).toEqual(["p/only", "p/only"]);
      expect(result.response.status).toBe(429);
      expect(result.response.headers.get("retry-after")).toBe("30");
      expect(result.body.error.message).toBe("rate limit (reset after 30s)");
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("keeps a 429 retry status when the retry-after control is unusable", async () => {
    const result = await dispatch(["p/only"], {
      "p/only": (visit) => visit === 1 ? emptyChat() : new Response(JSON.stringify({ error: { message: "slow down" } }), {
        status: 429,
        headers: { "content-type": "application/json", "retry-after": "invalid" },
      }),
    }, { comboName: "empty-retry-after-invalid" });
    expect(result.response.status).toBe(429);
    expect(result.response.headers.has("retry-after")).toBe(false);
    expect(result.body.error.message).toBe("slow down");
  });

  it("accepts one recovered retry and does not dispatch a third time", async () => {
    const result = await dispatch(["p/first", "p/second"], {
      "p/first": (visit) => visit === 1 ? emptyChat() : chat("recovered"),
      "p/second": () => chat("should-not-run"),
    }, { comboName: "empty-retry-recovered" });
    expect(result.attempted).toEqual(["p/first", "p/first"]);
    expect(result.response.status).toBe(200);
    expect(result.body).toEqual({ choices: [{ message: { content: "recovered" } }] });
  });

  it("retries an empty body only once before the next member", async () => {
    const result = await dispatch(["p/first", "p/second"], {
      "p/first": () => emptyChat(),
      "p/second": () => chat("fallback"),
    }, { comboName: "empty-retry-once" });
    expect(result.attempted).toEqual(["p/first", "p/first", "p/second"]);
    expect(result.body).toEqual({ choices: [{ message: { content: "fallback" } }] });
  });

  it("does not advertise retry-after for a terminal billing retry", async () => {
    const result = await dispatch(["p/only"], {
      "p/only": (visit) => visit === 1 ? emptyChat() : new Response(JSON.stringify({
        error: { message: "credit balance is too low" },
      }), {
        status: 400,
        headers: { "content-type": "application/json", "retry-after": "60" },
      }),
    }, { comboName: "empty-retry-terminal" });
    expect(result.attempted).toEqual(["p/only", "p/only"]);
    expect(result.response.status).toBe(400);
    expect(result.response.headers.has("retry-after")).toBe(false);
    expect(result.body.error.message).toBe("credit balance is too low");
  });

  it("honors a local policy rejection and a local schema error on the retry", async () => {
    const policy = await dispatch(["p/only"], {
      "p/only": (visit) => {
        if (visit === 1) return emptyChat();
        const rejected = Response.json({ error: { message: "schema denied" } }, { status: 400 });
        rejected[LOCAL_POLICY_REJECTION] = true;
        return rejected;
      },
    }, { comboName: "empty-retry-policy" });
    expect(policy.attempted).toEqual(["p/only", "p/only"]);
    expect(policy.response.status).toBe(403);
    expect(policy.response[LOCAL_POLICY_REJECTION]).toBe(true);
    expect(policy.body.error.message).toBe("Access denied");

    const schema = await dispatch(["p/first", "p/second"], {
      "p/first": (visit) => {
        if (visit === 1) return emptyChat();
        const rejected = Response.json({ error: { message: "bad schema" } }, { status: 400 });
        rejected[Symbol.for("durindoor.localSchemaError")] = true;
        return rejected;
      },
      "p/second": () => chat("should-not-run"),
    }, { comboName: "empty-retry-schema" });
    expect(schema.attempted).toEqual(["p/first", "p/first"]);
    expect(schema.response.status).toBe(400);
    expect(schema.response[Symbol.for("durindoor.localSchemaError")]).toBe(true);
    expect(schema.body.error.message).toBe("bad schema");
  });

  it("scores a tunneled retry error as a failure and a recovered retry as success", async () => {
    resetComboScoring("empty-retry-score-fail");
    resetComboScoring("empty-retry-score-ok");
    await dispatch(["p/only"], {
      "p/only": (visit) => visit === 1 ? emptyChat() : Response.json({ error: { message: "quota" } }),
    }, { comboName: "empty-retry-score-fail", comboStrategy: "smart-scoring" });
    expect(getComboModelQuotaHealth("empty-retry-score-fail", "p/only")).toBe("degraded");

    await dispatch(["p/only"], {
      "p/only": (visit) => visit === 1 ? emptyChat() : chat("recovered"),
    }, { comboName: "empty-retry-score-ok", comboStrategy: "smart-scoring" });
    expect(getComboModelQuotaHealth("empty-retry-score-ok", "p/only")).toBe("healthy");
  });
});
