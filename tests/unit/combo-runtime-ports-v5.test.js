import { afterEach, describe, expect, it, vi } from "vitest";

// The app wrapper must bind the app DB lookup; the core must never import it.
vi.mock("@/lib/localDb", () => ({ getComboByName: vi.fn() }));

import { getComboByName as appGetComboByName } from "@/lib/localDb";
import { getComboRoutingPolicy, mergeComboRouting } from "../../open-sse/services/comboRoutingPolicy.js";
import { handleComboChat } from "../../open-sse/services/combo.js";
import * as appCombo from "../../src/sse/services/combo.js";

const NOTICE = "The account behind this API key doesn't have enough credits. Please top up or complete a quest, then try again.";
const frame = (payload) => `data: ${JSON.stringify(payload)}\n\n`;
const sse = (...frames) => {
  const encoder = new TextEncoder();
  const queue = [...frames];
  return new Response(new ReadableStream({
    pull(controller) {
      if (queue.length) controller.enqueue(encoder.encode(queue.shift()));
      else controller.close();
    }
  }), { headers: { "content-type": "text/event-stream" } });
};
const answer = (text) => sse(frame({ choices: [{ delta: { content: text } }] }), "data: [DONE]\n\n");

function comboRun(run, extra = {}) {
  const handleSingleModel = vi.fn()
    .mockResolvedValueOnce(answer(NOTICE))
    .mockResolvedValueOnce(answer("sibling answer"));
  const result = run({
    body: { messages: [{ role: "user", content: "hi" }], stream: true },
    models: ["pol/openai", "openai/gpt-5.4"],
    handleSingleModel,
    log: { info: vi.fn(), warn: vi.fn() },
    comboName: "ports",
    comboStrategy: "fallback",
    ...extra
  });
  return { result, handleSingleModel };
}

afterEach(() => vi.clearAllMocks());

describe("core getComboRoutingPolicy callback boundary", () => {
  it.each([["empty", ""], ["null", null], ["number", 42], ["object", { name: "x" }]])(
    "short-circuits an invalid %s name before the lookup, even without a callback",
    async (_label, name) => {
      const lookup = vi.fn();
      await expect(getComboRoutingPolicy(name, { getComboByName: lookup })).resolves.toBeNull();
      await expect(getComboRoutingPolicy(name)).resolves.toBeNull();
      expect(lookup).not.toHaveBeenCalled();
      expect(appGetComboByName).not.toHaveBeenCalled();
    }
  );

  it("fails closed when the lookup callback is missing or not a function", async () => {
    await expect(getComboRoutingPolicy("combo")).rejects.toThrow(TypeError);
    await expect(getComboRoutingPolicy("combo", {})).rejects.toThrow(/getComboByName/);
    await expect(getComboRoutingPolicy("combo", { getComboByName: "db" })).rejects.toThrow(TypeError);
    // No hidden fallback: the app DB is never consulted by the core.
    expect(appGetComboByName).not.toHaveBeenCalled();
  });

  it("propagates a lookup error instead of treating the combo as unrestricted", async () => {
    const failure = new Error("db offline");
    const lookup = vi.fn().mockRejectedValue(failure);
    await expect(getComboRoutingPolicy("combo", { getComboByName: lookup })).rejects.toBe(failure);
    expect(lookup).toHaveBeenCalledWith("combo");
  });

  it("returns null for an unknown combo and keeps strict noLog and allow-list semantics", async () => {
    await expect(getComboRoutingPolicy("missing", { getComboByName: async () => null })).resolves.toBeNull();
    const ids = ["conn-a", "conn-b"];
    const restricted = await getComboRoutingPolicy("c", {
      getComboByName: async () => ({ id: "id-1", name: "c", allowedConnectionIds: ids, noLog: true })
    });
    expect(restricted).toEqual({ id: "id-1", name: "c", allowedConnectionIds: ids, noLog: true, restrictionApplied: true });
    expect(restricted.allowedConnectionIds).not.toBe(ids);
    const open = await getComboRoutingPolicy("c", {
      getComboByName: async () => ({ id: "id-2", name: "c", allowedConnectionIds: [], noLog: "true" })
    });
    expect(open).toMatchObject({ allowedConnectionIds: null, restrictionApplied: false, noLog: false });
  });
});

describe("mergeComboRouting deny-all and noLog", () => {
  it("intersects disjoint allow-lists to an explicit deny-all and keeps outer attribution", () => {
    const outer = { id: "outer", name: "outer", allowedConnectionIds: ["a"], restrictionApplied: true, noLog: false };
    const inner = { id: "inner", name: "inner", allowedConnectionIds: ["b"], restrictionApplied: true, noLog: true };
    expect(mergeComboRouting(outer, inner)).toEqual({
      id: "outer", name: "outer", allowedConnectionIds: [], restrictionApplied: true, noLog: true
    });
  });

  it("never widens an inner allow-list when the outer combo is unrestricted", () => {
    const outer = { id: "outer", name: "outer", allowedConnectionIds: null, restrictionApplied: false, noLog: false };
    const inner = { id: "inner", name: "inner", allowedConnectionIds: ["b"], restrictionApplied: true, noLog: false };
    expect(mergeComboRouting(outer, inner)).toMatchObject({ id: "outer", allowedConnectionIds: ["b"], restrictionApplied: true, noLog: false });
  });
});

describe("app combo wrapper binds the app ports per call", () => {
  it("resolves policy through the app DB lookup and propagates its errors", async () => {
    appGetComboByName.mockResolvedValueOnce({ id: "id-9", name: "app", allowedConnectionIds: ["x"], noLog: true });
    await expect(appCombo.getComboRoutingPolicy("app")).resolves.toMatchObject({ id: "id-9", allowedConnectionIds: ["x"], noLog: true, restrictionApplied: true });
    expect(appGetComboByName).toHaveBeenCalledWith("app");

    appGetComboByName.mockRejectedValueOnce(new Error("lookup failed"));
    await expect(appCombo.getComboRoutingPolicy("app")).rejects.toThrow("lookup failed");

    await expect(appCombo.getComboRoutingPolicy("")).resolves.toBeNull();
    expect(appGetComboByName).toHaveBeenCalledTimes(2);
  });

  it("re-exports the compatibility API", () => {
    expect(appCombo.mergeComboRouting).toBe(mergeComboRouting);
    expect(typeof appCombo.handleFusionChat).toBe("function");
    expect(appCombo.handleComboChat).not.toBe(handleComboChat);
  });

  it("resolves a provider alias so a billing notice from `pol` fails over", async () => {
    const { result, handleSingleModel } = comboRun(appCombo.handleComboChat);
    const response = await result;
    expect(handleSingleModel).toHaveBeenCalledTimes(2);
    expect(await response.text()).toContain("sibling answer");
    // The resolver is a call argument only: never forwarded into member payloads.
    for (const args of handleSingleModel.mock.calls) {
      expect(JSON.stringify(args[0])).not.toContain("resolveProviderId");
      expect(Object.values(args[0] || {}).some((value) => typeof value === "function")).toBe(false);
    }
  });
});

describe("core handleComboChat alias resolution port", () => {
  it("classifies the billing notice through the injected synchronous resolver", async () => {
    const resolveProviderId = vi.fn((value) => (value === "pol" ? "pollinations" : value));
    const { result, handleSingleModel } = comboRun(handleComboChat, { resolveProviderId });
    const response = await result;
    expect(resolveProviderId).toHaveBeenCalledWith("pol");
    expect(handleSingleModel).toHaveBeenCalledTimes(2);
    expect(await response.text()).toContain("sibling answer");
  });

  it("does not resolve aliases on its own when no resolver is injected", async () => {
    const { result, handleSingleModel } = comboRun(handleComboChat);
    const response = await result;
    // `pol` stays an unknown id: the notice is replayed, not reclassified by a hidden table.
    expect(handleSingleModel).toHaveBeenCalledTimes(1);
    expect(await response.text()).toContain("enough credits");
  });

  it("rejects a non-function resolver before dispatching any member", async () => {
    const { result, handleSingleModel } = comboRun(handleComboChat, { resolveProviderId: { pol: "pollinations" } });
    await expect(result).rejects.toThrow(TypeError);
    expect(handleSingleModel).not.toHaveBeenCalled();
  });
});
