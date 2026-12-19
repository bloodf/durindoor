// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { formatCompactToken, formatUsageCost } from "../../src/shared/utils/formatCompact.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("@/shared/components/Card", () => ({ default: ({ children }) => React.createElement("section", null, children) }));

const { fmtTokens } = await import("@/app/(dashboard)/dashboard/usage/components/UsageChart.js");
const { default: OverviewCards } = await import("@/app/(dashboard)/dashboard/usage/components/OverviewCards.js");

describe("formatCompactToken", () => {
  it.each([
    [0, "0"],
    [999, "999"],
    [1_000, "1.0k"],
    [999_999, "1.0M"],
    [1_500_000, "1.5M"],
    [999_999_999, "1.0B"],
    [1_500_000_000, "1.5B"],
  ])("formats %i as %s and preserves exact total", (value, display) => {
    expect(formatCompactToken(value)).toEqual({ display, title: new Intl.NumberFormat().format(value) });
  });

  it("formats chart labels in billions and trillions", () => {
    expect(fmtTokens(1_500_000_000)).toBe("1.5B");
    expect(fmtTokens(1_500_000_000_000)).toBe("1.5T");
  });

  it("renders compact total with exact accessible tooltip", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(React.createElement(OverviewCards, {
        stats: { totalRequests: 1, totalPromptTokens: 1_000, totalCachedTokens: 0, totalCompletionTokens: 0, totalCost: 0 },
      }));
    });

    const total = container.querySelector('[title="1,000"]');
    expect(total?.textContent).toBe("1.0k");
    expect(total?.getAttribute("aria-label")).toBe("1,000");
    await act(async () => root.unmount());
    container.remove();
  });
});

describe("formatUsageCost", () => {
  it.each([
    [0, "$0.00"],
    [0.00001, "<$0.0001"],
    [0.0001, "$0.0001"],
    [0.00326, "$0.0033"],
    [0.01, "$0.01"],
    [1.236, "$1.24"],
    [-0.00001, ">-$0.0001"],
    [-0.002, "-$0.0020"],
    [-1, "-$1.00"],
  ])("formats %s as %s", (value, expected) => {
    expect(formatUsageCost(value)).toBe(expected);
  });
});

describe("OverviewCards cost estimates", () => {
  const costHint = async (stats) => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(React.createElement(OverviewCards, {
        stats: { totalRequests: 3, totalPromptTokens: 0, totalCachedTokens: 0, totalCompletionTokens: 0, totalCost: 1, ...stats },
      }));
    });
    const text = container.textContent;
    await act(async () => root.unmount());
    container.remove();
    return text;
  };

  it("keeps the estimate cue without stacking prefixes on bounds", async () => {
    expect(await costHint({ totalCost: 0.002 })).toContain("~$0.0020");
    const text = await costHint({ totalCost: 0.00001 });
    expect(text).toContain("Est. cost");
    expect(text).toContain("<$0.0001");
    expect(text).not.toContain("~<");
  });

  it("says how many requests the estimate leaves out", async () => {
    expect(await costHint({ unknownCostRequests: 1 })).toContain("Estimated, not actual billing. Excludes 1 request with unknown cost");
    expect(await costHint({ unknownCostRequests: 1200 })).toContain("Excludes 1,200 requests with unknown cost");
  });

  it("keeps the plain hint when every request is priced", async () => {
    for (const stats of [{ unknownCostRequests: 0 }, {}]) {
      const text = await costHint(stats);
      expect(text).toContain("Estimated, not actual billing");
      expect(text).not.toContain("unknown cost");
    }
  });
});
