import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getGitHubUsage: vi.fn(),
  proxyAwareFetch: vi.fn(),
  realGetGitHubUsage: null,
}));

// Only the HTTP transport is stubbed. The usage producer stays real, so the
// raw `credits_used` contract is exercised end to end: producer to cutoff.
vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => ({
  ...(await importOriginal()),
  proxyAwareFetch: mocks.proxyAwareFetch,
}));

// A spy wrapper that forwards to the real producer. A stubbed producer cannot
// catch a raw-type bug in the producer: the stub hands the cutoff an
// already-normalized number, so the conversion under test never runs.
vi.mock("../../open-sse/services/usage/github.js", async (importOriginal) => {
  const actual = await importOriginal();
  mocks.realGetGitHubUsage = actual.getGitHubUsage;
  return { getGitHubUsage: mocks.getGitHubUsage };
});

const { checkGitHubCreditLimit, isValidGitHubCreditLimit } =
  await import("../../open-sse/services/githubCreditLimit.js");

// A fresh token per case keeps the module-level usage cache from leaking a
// reading between tests.
let tokenSeq = 0;
const credentials = (aiCreditLimit) => ({
  accessToken: `token-${++tokenSeq}`,
  providerSpecificData: aiCreditLimit === undefined ? {} : { aiCreditLimit },
});
const reportsCredits = (creditsUsed) =>
  mocks.getGitHubUsage.mockResolvedValue({ quotas: { premium_interactions: { creditsUsed } } });

beforeEach(() => vi.clearAllMocks());

describe("GitHub AI Credits limit validation", () => {
  it.each([null, 0, 1, 12.5, 1000])("accepts %p", (limit) => {
    expect(isValidGitHubCreditLimit(limit)).toBe(true);
  });

  it.each([-1, Number.NaN, Infinity, "100", undefined, {}, []])("rejects %p", (limit) => {
    expect(isValidGitHubCreditLimit(limit)).toBe(false);
  });
});

describe("GitHub AI Credits cutoff", () => {
  it("allows the request when no limit is configured", async () => {
    reportsCredits(9999);
    expect(await checkGitHubCreditLimit(credentials(undefined))).toBeNull();
    // No limit means no reason to spend an upstream call.
    expect(mocks.getGitHubUsage).not.toHaveBeenCalled();
  });

  it("treats an explicit null limit as disabled", async () => {
    expect(await checkGitHubCreditLimit(credentials(null))).toBeNull();
    expect(mocks.getGitHubUsage).not.toHaveBeenCalled();
  });

  it("allows the request while usage is below the limit", async () => {
    reportsCredits(40);
    expect(await checkGitHubCreditLimit(credentials(100))).toBeNull();
  });

  it("blocks at the limit, not only past it", async () => {
    reportsCredits(100);
    const refusal = await checkGitHubCreditLimit(credentials(100));
    expect(refusal?.status).toBe(429);
    expect(refusal?.message).toContain("100 / 100");
  });

  it("blocks a zero limit without calling upstream", async () => {
    const refusal = await checkGitHubCreditLimit(credentials(0));
    expect(refusal?.status).toBe(429);
    expect(mocks.getGitHubUsage).not.toHaveBeenCalled();
  });

  // The limit exists to protect money. An unverifiable limit must not behave
  // like no limit at all, so every unknown-usage path fails closed.
  it("blocks when the usage fetch throws", async () => {
    mocks.getGitHubUsage.mockRejectedValue(new Error("network down"));
    expect((await checkGitHubCreditLimit(credentials(100)))?.status).toBe(503);
  });

  it.each([undefined, null, Number.NaN, -5, "40"])(
    "blocks when reported usage is unusable (%p)",
    async (creditsUsed) => {
      reportsCredits(creditsUsed);
      expect((await checkGitHubCreditLimit(credentials(100)))?.status).toBe(503);
    },
  );

  it("blocks when the stored limit is malformed rather than ignoring it", async () => {
    reportsCredits(1);
    expect((await checkGitHubCreditLimit(credentials(-1)))?.status).toBe(503);
    expect((await checkGitHubCreditLimit(credentials("100")))?.status).toBe(503);
  });

  it("serves concurrent checks from a single upstream call", async () => {
    reportsCredits(10);
    const shared = credentials(100);
    const [a, b, c] = await Promise.all([
      checkGitHubCreditLimit(shared),
      checkGitHubCreditLimit(shared),
      checkGitHubCreditLimit(shared),
    ]);
    expect([a, b, c]).toEqual([null, null, null]);
    expect(mocks.getGitHubUsage).toHaveBeenCalledTimes(1);
  });

  it("keeps separate accounts on separate cache entries", async () => {
    reportsCredits(10);
    await checkGitHubCreditLimit(credentials(100));
    await checkGitHubCreditLimit(credentials(100));
    // Distinct tokens must not share a cached reading, or one account's usage
    // would authorize another's spend.
    expect(mocks.getGitHubUsage).toHaveBeenCalledTimes(2);
  });
});

describe("GitHub AI Credits cutoff against the real usage producer", () => {
  // A paid-plan quota payload. `credits_used` is carried exactly as GitHub
  // sent it, so each case can model a raw shape the field really can hold.
  // An absent field is modelled by leaving the key out entirely.
  const paidQuotaPayload = (creditsUsed) => {
    const premium = { entitlement: 100, remaining: 100, unlimited: false };
    if (creditsUsed !== undefined) premium.credits_used = creditsUsed;
    return {
      copilot_plan: "business",
      quota_reset_date: "2026-12-31T00:00:00Z",
      quota_snapshots: {
        chat: { entitlement: 300, remaining: 250, unlimited: false },
        completions: { entitlement: 300, remaining: 300, unlimited: false },
        premium_interactions: premium,
      },
    };
  };

  // A transport-level response. It is deliberately not a real `Response`:
  // `JSON.stringify` would turn Infinity and NaN into null, and the raw
  // contract under test includes those values.
  const githubUsageResponse = (payload) => ({
    ok: true,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  });

  const servesGitHubUsage = (payload) => {
    mocks.proxyAwareFetch.mockResolvedValue(githubUsageResponse(payload));
  };

  beforeEach(() => {
    // Restore the real producer: an earlier case may have pinned a reading.
    mocks.getGitHubUsage.mockImplementation(mocks.realGetGitHubUsage);
    mocks.proxyAwareFetch.mockReset();
  });

  // A raw value that is not a usable credit count must not be read as zero
  // credits spent. `Number(null)`, `Number("")` and `Number(false)` all
  // fabricate 0, so a blind conversion turns "no reading" into "no credits
  // used" and lets the request past a configured cutoff.
  it.each([
    ["null", null],
    ["a blank string", ""],
    ["a whitespace-only string", "   "],
    ["false", false],
    ["true", true],
    ["an empty array", []],
    ["an array holding a number", ["5"]],
    ["an empty object", {}],
    ["an object holding a number", { value: 5 }],
    ["a negative number", -5],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["NaN", Number.NaN],
    ["an absent counter", undefined],
  ])("blocks with 503 when the raw credit counter is %s", async (_label, raw) => {
    servesGitHubUsage(paidQuotaPayload(raw));
    const refusal = await checkGitHubCreditLimit(credentials(100));
    expect(refusal?.status).toBe(503);
    // The real producer ran: the reading came from the transport stub.
    expect(mocks.proxyAwareFetch).toHaveBeenCalledTimes(1);
  });

  it("allows the request when GitHub reports a genuine zero", async () => {
    servesGitHubUsage(paidQuotaPayload(0));
    expect(await checkGitHubCreditLimit(credentials(100))).toBeNull();
    expect(mocks.proxyAwareFetch).toHaveBeenCalledTimes(1);
  });

  it("allows the request while the reported usage is below the limit", async () => {
    servesGitHubUsage(paidQuotaPayload(40));
    expect(await checkGitHubCreditLimit(credentials(100))).toBeNull();
  });

  it("reads a numeric string counter as a number", async () => {
    servesGitHubUsage(paidQuotaPayload("40"));
    expect(await checkGitHubCreditLimit(credentials(100))).toBeNull();
  });

  it("blocks at the limit, not only past it", async () => {
    servesGitHubUsage(paidQuotaPayload(100));
    const refusal = await checkGitHubCreditLimit(credentials(100));
    expect(refusal?.status).toBe(429);
    expect(refusal?.message).toContain("100 / 100");
  });

  it("blocks an explicit zero limit without an upstream call", async () => {
    const refusal = await checkGitHubCreditLimit(credentials(0));
    expect(refusal?.status).toBe(429);
    expect(mocks.proxyAwareFetch).not.toHaveBeenCalled();
  });
});
