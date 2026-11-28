/**
 * #4957 — Cloudflare Workers AI neuron quota normalization.
 *
 * Source: decolua/9router PR #4957, frozen head
 * 5e0bb52d7d5f95d876e7e320745c5235c72f1aaf. The upstream backend reports one
 * daily free-allocation bucket in "neurons"; there is no quota API and no
 * spending cap, so the reported total is a reference allocation only.
 *
 * This file drives the dashboard normalizer with that exact payload shape.
 * No backend, network, or live-account call is made.
 */
import { describe, expect, it } from "vitest";

import {
  parseQuotaData,
  getEarliestQuotaResetTime,
  getQuotaAvailability,
  getRemainingPercentage,
  isQuotaCollectionDepleted,
  withCachedQuotaFallback
} from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js";
import { parseQuotaData as parseSharedQuotaData } from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/quotaParsers.js";

const FREE_ALLOCATION = 10000;
const RESET_AT = "2026-10-17T00:00:00.000Z";

/** The upstream #4957 neuron bucket, field for field. `name: null` omits the label. */
function neuronsBucket({ used, name = "Daily free allocation", resetAt = RESET_AT }) {
  const bucket = {
    used,
    total: FREE_ALLOCATION,
    unit: "neurons",
    unlimited: false,
    remainingPercentage: Math.max(0, Math.round((FREE_ALLOCATION - used) / FREE_ALLOCATION * 100)),
    resetAt
  };
  if (name === null) return bucket;
  return { name, ...bucket };
}

/** The upstream #4957 backend payload, field for field. */
function cloudflareUsage({ used, requests = 0, name = "Daily free allocation", resetAt = RESET_AT }) {
  return {
    plan: "Workers AI · daily free allocation",
    requests,
    resetDate: resetAt,
    quotas: { neurons: neuronsBucket({ used, name, resetAt }) }
  };
}

describe("parseQuotaData cloudflare-ai (#4957)", () => {
  it("normalizes the daily free allocation into a labelled neuron row", () => {
    const usage = cloudflareUsage({ used: 2500, requests: 4 });
    const rows = parseQuotaData("cloudflare-ai", usage);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "Daily free allocation",
      used: 2500,
      total: 10000,
      unit: "neurons",
      unlimited: false,
      remainingPercentage: 75,
      resetAt: RESET_AT
    });
    expect(getRemainingPercentage(rows[0])).toBe(75);
    expect(usage.quotas.neurons.used).toBe(2500);
  });

  it("keeps a fractional neuron count", () => {
    const rows = parseQuotaData("cloudflare-ai", cloudflareUsage({ used: 1234.5 }));

    expect(rows[0].used).toBe(1234.5);
    expect(rows[0].remainingPercentage).toBe(88);
    expect(getRemainingPercentage(rows[0])).toBe(88);
  });

  it("keeps an over-allocation count with a floored remaining percentage", () => {
    const rows = parseQuotaData("cloudflare-ai", cloudflareUsage({ used: 15000, requests: 20 }));

    expect(rows[0].used).toBe(15000);
    expect(rows[0].total).toBe(10000);
    expect(rows[0].remainingPercentage).toBe(0);
    expect(getRemainingPercentage(rows[0])).toBe(0);
    expect(getQuotaAvailability(rows)).toBe("depleted");
  });

  it("treats an authorized empty day as a zero balance with its reset", () => {
    const rows = parseQuotaData("cloudflare-ai", cloudflareUsage({ used: 0, requests: 0 }));

    expect(rows[0].used).toBe(0);
    expect(rows[0].remainingPercentage).toBe(100);
    expect(getRemainingPercentage(rows[0])).toBe(100);
    expect(getEarliestQuotaResetTime(rows)).toBe(new Date(RESET_AT).getTime());
    expect(getQuotaAvailability(rows)).toBe("available");
    expect(isQuotaCollectionDepleted(rows)).toBe(false);
  });

  it("falls back to the quota key when the bucket carries no name", () => {
    const rows = parseQuotaData("cloudflare-ai", cloudflareUsage({ used: 40, name: null }));

    expect(rows[0].name).toBe("neurons");
    expect(rows[0].used).toBe(40);
    expect(rows[0].unit).toBe("neurons");
  });

  it("never presents unavailable analytics as a zero balance", () => {
    const unavailable = { message: "Cloudflare analytics unavailable: not authorized for that account" };
    const rows = parseQuotaData("cloudflare-ai", unavailable);

    expect(rows).toEqual([]);
    expect(rows.some((row) => row.used === 0)).toBe(false);
    expect(getQuotaAvailability(rows)).toBe("unknown");
    expect(isQuotaCollectionDepleted(rows)).toBe(false);
    expect(getEarliestQuotaResetTime(rows)).toBe(Number.POSITIVE_INFINITY);
    expect(withCachedQuotaFallback("conn-4957", rows, unavailable)).toEqual({ quotas: [], staleReason: null });
  });

  it("keeps the free allocation a quota pool instead of a spending cap", () => {
    const row = parseQuotaData("cloudflare-ai", cloudflareUsage({ used: 2500 }))[0];

    expect(row.unit).toBe("neurons");
    expect(row.isSpend).toBeUndefined();
    expect(row.isCredits).toBeUndefined();
    expect(row.isEstimate).toBeUndefined();
    expect(row.total).toBe(FREE_ALLOCATION);
    expect(row.unlimited).toBe(false);
  });
});

describe("parseQuotaData other providers (#4957 control)", () => {
  const controls = [
    ["github", { quotas: { core: { used: 1, total: 2, resetAt: RESET_AT } } }],
    ["kiro", { quotas: { limit: { used: 1, total: 2 } } }],
    ["codex", { quotas: { primary: { used: 1, total: 2, remaining: 1 } } }],
    ["claude", { quotas: { "session (5h)": { used: 1, total: 2, remainingPercentage: 50 } } }],
    ["nan", { quotas: { tokens: { used: 1, total: 2, unit: "tokens" } } }],
    ["opendesign-go", { quotas: { pool: { name: "Pool", used: 1, total: 2, unit: "credits" } } }],
    ["some-unknown-provider", { quotas: { pool: { used: 1, total: 2 } } }]
  ];

  it.each(controls)("keeps %s on the shared parser", (provider, data) => {
    expect(parseQuotaData(provider, data)).toEqual(parseSharedQuotaData(provider, data));
  });

  it("keeps the unit of another provider's row", () => {
    const rows = parseQuotaData("nan", { quotas: { tokens: { used: 1, total: 2, unit: "tokens" } } });

    expect(rows[0].unit).toBe("tokens");
  });

  it("keeps the name fallback of another provider's row", () => {
    const rows = parseQuotaData("opendesign-go", { quotas: { pool: { name: "Pool", used: 1, total: 2 } } });

    expect(rows[0].name).toBe("Pool");
  });
});
