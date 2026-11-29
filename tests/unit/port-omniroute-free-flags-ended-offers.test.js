import { describe, expect, it } from "vitest";
import { AI_PROVIDERS } from "../../src/shared/constants/providers.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import { FREE_MODEL_BUDGETS } from "../../open-sse/config/freeModelCatalog.data.js";
import { RETIRED_FREE_ROWS } from "../../open-sse/config/freeModelCatalog.retired.data.js";

const entry = (id) => REGISTRY.find((p) => p.id === id);
const note = (id) => entry(id).display.notice.text;

describe("OmniRoute #21123 (49a2394efd4b) provider copy for ended free offers", () => {
  it("drops the free flag from ended offers", () => {
    for (const id of ["huggingface", "ollama"]) expect(AI_PROVIDERS[id].hasFree, id).not.toBe(true);
  });

  it("states why each ended offer ended, with the check date", () => {
    for (const id of ["huggingface", "ollama", "bluesminds", "navy", "dxnt", "stepfun", "poolside", "amazon-q"]) {
      expect(note(id), id).toContain("checked 2026-11-23");
    }
    expect(note("bluesminds")).not.toMatch(/free daily credits/i);
    expect(note("nara")).toContain("checked 2026-11-27");
    expect(note("nara")).toContain("Agnes 2.5 Flash shares 7M tokens/day");
    expect(note("nara")).toContain("Link Telegram before calling /v1");
    expect(note("navy")).not.toMatch(/150K tokens/i);
    expect(note("ollama")).not.toMatch(/Free tier:/i);
    expect(note("amazon-q")).toContain("2026-05-15");
  });

  // #21435 refreshes only Agnes 2.5; the November 23 empty-list evidence remains historical.
  it("records the restored Nara allowance and preserves the other retired models", () => {
    const rows = FREE_MODEL_BUDGETS.filter((row) => row.provider === "nara");
    expect(rows.filter((row) => row.freeType !== "discontinued")).toEqual([
      expect.objectContaining({
        modelId: "agnes-2.5-flash", freeType: "recurring-daily",
        monthlyTokens: 210_000_000, creditTokens: 0, poolKey: "nara-free",
        gates: ["telegram"],
      }),
    ]);
    const retiredIds = [
      "agnes-2.0-flash", "laguna-s-2.1", "minimax-m3-free", "mistral-large",
      "mistral-medium-3-5", "qwen3.8-27b", "stepfun-3.7-flash",
    ];
    const retired = RETIRED_FREE_ROWS.filter((row) => row.provider === "nara");
    expect(retired.map((row) => row.modelId).sort()).toEqual([...retiredIds].sort());
    for (const modelId of retiredIds) {
      expect(rows.find((row) => row.modelId === modelId)).toMatchObject({
        freeType: "discontinued", monthlyTokens: 0, creditTokens: 0, poolKey: "nara-free",
      });
      expect(retired.find((row) => row.modelId === modelId)).toMatchObject({
        retiredAt: "2026-11-23", reason: "no-models", poolKey: "nara-free",
        lastListedMonthlyTokens: 210_000_000,
        evidence: 'api-public https://router.bynara.id/api/plans (2026-11-23) — plan "free": "token_cap_daily":7000000 … "models":[]',
      });
    }
  });

  it("keeps upstream's remaining offers and names their gate", () => {
    expect(note("vertex")).toMatch(/payment method/i);
    expect(note("aion")).toMatch(/payment card/i);
    expect(note("bazaarlink")).toMatch(/60 weighted/);
    expect(note("bazaarlink")).not.toMatch(/4M tokens/);
  });
});
