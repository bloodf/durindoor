import { describe, expect, it } from "vitest";
import { handleComboChat } from "../../open-sse/services/combo.js";

const log = { info() {}, warn() {}, error() {}, debug() {} };

// The retry body is empty, so fallback would continue without the partial-output guard.
const emptyChat = () => Response.json({ choices: [{ message: { content: "" }, finish_reason: "stop" }] });

describe("classified empty-body retry keeps upstream partial output", () => {
  it("returns that retry response and does not call the next member or replay again", async () => {
    const partial = emptyChat();
    partial.upstreamPartialOutput = true;
    const calls = [];
    const response = await handleComboChat({
      body: { stream: false, messages: [{ role: "user", content: "hello" }] },
      models: ["p/first", "p/second"],
      handleSingleModel: async (_body, model) => {
        calls.push(model);
        return calls.length === 1 ? emptyChat() : partial;
      },
      log,
      comboName: "review-composition",
      comboStrategy: "fallback",
    });

    expect(response.status).toBe(partial.status);
    expect(response.statusText).toBe(partial.statusText);
    expect(response.body).toBe(partial.body);
    expect(response.headers.get("x-durindoor-combo")).toBe("review-composition");
    expect(response.upstreamPartialOutput).toBe(true);
    expect(response.bodyUsed).toBe(false);
    expect(calls).toEqual(["p/first", "p/first"]);
  });
});
