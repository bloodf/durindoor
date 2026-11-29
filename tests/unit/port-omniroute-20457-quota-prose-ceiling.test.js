import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseRateLimitEvidence, parseUpstreamError } from "../../open-sse/utils/error.js";
import { validateSettingsPatch } from "../../src/lib/settings/settingsSchema.js";

const mocks = vi.hoisted(() => ({
  getProviderConnections: vi.fn(),
  updateProviderConnection: vi.fn(),
  getSettings: vi.fn(),
  recordProviderRateLimitEvidence: vi.fn(),
}));

vi.mock("@/lib/localDb", () => ({
  getProviderConnections: mocks.getProviderConnections,
  updateProviderConnection: mocks.updateProviderConnection,
  getSettings: mocks.getSettings,
}));
vi.mock("@/shared/services/providerRateLimitEvidence", () => ({
  recordProviderRateLimitEvidence: mocks.recordProviderRateLimitEvidence,
  clearProviderRateLimitEvidence: vi.fn(),
}));

const { markAccountUnavailable } = await import("../../src/sse/services/auth/accountErrors.js");

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const PROSE = "Individual quota reached. Resets in 76h25m43s.";

const evidenceFor = (options) => parseRateLimitEvidence({ status: 429, now: NOW, ...options });

async function lockMs(errorText, context = {}) {
  const result = await markAccountUnavailable("conn-1", 429, errorText, "openai", "gpt-4o", null, context);
  return result.cooldownMs;
}

describe("OmniRoute #20457 - relative quota countdowns get their own ceiling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mocks.getProviderConnections.mockResolvedValue([{ id: "conn-1", provider: "openai" }]);
    mocks.updateProviderConnection.mockResolvedValue({});
    mocks.getSettings.mockResolvedValue({});
  });
  afterEach(() => vi.useRealTimers());

  it("marks only the compact countdown as relative prose", () => {
    expect(evidenceFor({ bodyText: PROSE })).toMatchObject({ source: "quota_text", relativeCountdown: true });
    expect(evidenceFor({ bodyText: "Your quota will reset after 1h2m3s" }).relativeCountdown).toBe(true);
    expect(evidenceFor({ bodyText: "Quota exceeded; reset in 14 days" }).relativeCountdown).toBeUndefined();
    expect(evidenceFor({ bodyText: "Quota reached. Resets at 2027-01-16 02:00:00" }).relativeCountdown).toBeUndefined();
    expect(evidenceFor({ bodyText: PROSE, headers: new Headers({ "retry-after": "270000" }) }).relativeCountdown).toBeUndefined();
  });

  it("caps a 76 hour countdown at 6 hours by default", async () => {
    expect(await lockMs("Rate limit exceeded", { rateLimitEvidence: evidenceFor({ bodyText: PROSE }) })).toBe(6 * HOUR);
    expect(await lockMs(PROSE)).toBe(6 * HOUR);
  });

  it("honors the operator ceiling", async () => {
    mocks.getSettings.mockResolvedValue({ quotaProseMaxCooldownMs: 24 * HOUR });
    expect(await lockMs(PROSE)).toBe(24 * HOUR);
  });

  it("keeps a countdown below the ceiling, and a header reset above it", async () => {
    expect(await lockMs("Individual quota reached. Resets in 1h2m3s.")).toBe(HOUR + 123_000);
    const header = evidenceFor({ bodyText: PROSE, headers: new Headers({ "retry-after": "270000" }) });
    expect(await lockMs("Rate limit exceeded", { rateLimitEvidence: header })).toBe(270_000_000);
  });

  it("keeps the Claude OAuth shared header deadline and its provenance over prose", async () => {
    const deadline = NOW + 100 * HOUR;
    const response = new Response(PROSE, { status: 429, headers: {
      "anthropic-ratelimit-unified-7d-status": "rejected",
      "anthropic-ratelimit-unified-7d-reset": String(deadline / 1000),
    } });
    const parsed = await parseUpstreamError(response, { provider: "claude", parseError: () => ({}) }, {
      now: NOW, credentials: { accessToken: "mock-token" },
    });
    expect(parsed.rateLimitEvidence).toMatchObject({ state: "exhausted", scope: "connection", source: "reset_header", resetAtMs: deadline });
    expect(parsed.rateLimitEvidence.relativeCountdown).toBeUndefined();
    expect(await lockMs("Rate limit exceeded", { rateLimitEvidence: parsed.rateLimitEvidence })).toBe(100 * HOUR);
  });

  it("requires prose provenance at both lock updates even with a stale countdown marker", async () => {
    const evidence = { state: "exhausted", source: "reset_header", resetAtMs: NOW + 10 * HOUR, relativeCountdown: true };
    expect(await lockMs("Rate limit exceeded", { rateLimitEvidence: evidence })).toBe(10 * HOUR);
    const result = await markAccountUnavailable("conn-1", 429, "Quota exceeded", "openai", "gpt-4o", evidence.resetAtMs, { rateLimitEvidence: evidence });
    expect(result.cooldownMs).toBe(10 * HOUR);
  });

  it("keeps a stated credit-pause reset despite stale relative prose evidence", async () => {
    const deadline = NOW + 72 * HOUR;
    const message = `You have reached your specified API usage limits. You will regain access on ${new Date(deadline).toISOString()}.`;
    const result = await markAccountUnavailable("conn-1", 400, message, "anthropic", "claude-sonnet-4-5", NOW + 60_000, {
      errorBody: { type: "error", error: { type: "invalid_request_error", message } },
      rateLimitEvidence: { source: "quota_text", relativeCountdown: true, state: "exhausted", resetAtMs: NOW + 60_000 },
    });
    expect(result.shouldFallback).toBe(true);
    expect(result.cooldownMs).toBe(72 * HOUR);
  });

  it("keeps the default when the settings read fails", async () => {
    mocks.getSettings.mockRejectedValue(new Error("db down"));
    expect(await lockMs(PROSE)).toBe(6 * HOUR);
  });

  it("validates the setting between 1 minute and 24 hours", () => {
    expect(validateSettingsPatch({ quotaProseMaxCooldownMs: 6 * HOUR })).toEqual([]);
    for (const bad of [59_999, 24 * HOUR + 1, 60_000.5, "3600000"]) {
      expect(validateSettingsPatch({ quotaProseMaxCooldownMs: bad })).toEqual(["quotaProseMaxCooldownMs"]);
    }
  });
});
