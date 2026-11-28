import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: vi.fn() }));
import { proxyAwareFetch } from "../../open-sse/utils/proxyFetch.js";
import * as inventoryModule from "../../open-sse/services/usage/glmResetCards.js";

const { getGlmResetCards } = inventoryModule;
const inventory = (fiveHourResets = [], weekResets = []) => ({ success: true, code: 200, data: { fiveHourResets, weekResets } });
const card = (recordId, expireTime = "2099-01-02 08:00:00", available = true) => ({ recordId, expireTime, available });
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
const proxy = { connectionProxyEnabled: true, connectionProxyUrl: "http://selected.test:8080", strictProxy: true, disableEnvProxy: true };

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-28T00:00:00Z"));
});
afterEach(() => vi.restoreAllMocks());

describe("#5269 real read-only GLM inventory helper", () => {
  it.each([0, 200])("returns a verified empty inventory for business code %s", async (code) => {
    proxyAwareFetch.mockResolvedValue(reply({ ...inventory(), code }));
    expect(await getGlmResetCards("synthetic-key", proxy)).toEqual({ availableCount: 0, cards: [] });
    expect(proxyAwareFetch).toHaveBeenCalledExactlyOnceWith(
      "https://api.z.ai/api/biz/customer-package-reset/list?targetType=PERSONAL",
      expect.objectContaining({ method: "GET", headers: { Authorization: "Bearer synthetic-key", Accept: "application/json", "Content-Type": "application/json" }, redirect: "error", strictTls: true, cache: "no-store", signal: expect.any(AbortSignal) }),
      proxy,
    );
    expect(proxyAwareFetch.mock.calls[0][1]).not.toHaveProperty("body");
  });

  it("normalizes counts, excludes used/expired/invalid cards and sorts both buckets without leaking extra fields", async () => {
    proxyAwareFetch.mockResolvedValue(reply({ ...inventory([
      { ...card(1), token: "private-card-secret", count: 900 },
      card(2, "2000-01-01 00:00:00"), card(3, "invalid-used-expiry", false),
      card(4, "2026-11-28 08:00:00"), card(5, undefined, 1),
      card(true), card(null), card(" "), card(1.5), card({}), null,
    ], [card("weekly", "2099-01-01T01:00:00Z"), card(0, "2099-01-03T00:00:00Z")]), availableCount: 500 }));
    expect(await getGlmResetCards("synthetic-key")).toEqual({
      availableCount: 3,
      cards: [
        { recordId: "weekly", type: "WEEK", expiresAt: "2099-01-01T01:00:00.000Z" },
        { recordId: 1, type: "FIVE_HOUR", expiresAt: "2099-01-02T00:00:00.000Z" },
        { recordId: 0, type: "WEEK", expiresAt: "2099-01-03T00:00:00.000Z" },
      ],
    });
  });

  it("preserves explicit offsets, fractional seconds and bucket-specific IDs", async () => {
    proxyAwareFetch.mockResolvedValue(reply(inventory([
      card(1, "2099-01-02 08:00:00.123456"),
      card(2, "2099-01-02T08:00:00+0800"),
      card(3, "2099-01-01T21:00:00-03:00"),
    ], [card(1, "2099-01-02T00:00:00Z")])));
    expect((await getGlmResetCards("key")).cards).toEqual([
      { recordId: 2, type: "FIVE_HOUR", expiresAt: "2099-01-02T00:00:00.000Z" },
      { recordId: 3, type: "FIVE_HOUR", expiresAt: "2099-01-02T00:00:00.000Z" },
      { recordId: 1, type: "WEEK", expiresAt: "2099-01-02T00:00:00.000Z" },
      { recordId: 1, type: "FIVE_HOUR", expiresAt: "2099-01-02T00:00:00.123Z" },
    ]);
  });

  it("returns zero for wholly expired and used inventory", async () => {
    proxyAwareFetch.mockResolvedValue(reply(inventory([card(1, "2000-01-01 00:00:00")], [card(2, "invalid", false)])));
    expect(await getGlmResetCards("key")).toEqual({ availableCount: 0, cards: [] });
  });

  it.each([null, {}, { success: 1, code: 200 }, { success: true, code: "200" }, { success: false, code: 200 },
    { success: true, code: 200, data: {} }, inventory(null), inventory([], {}), inventory({}, [])])(
    "rejects malformed envelopes rather than claiming empty inventory: %j", async (payload) => {
      proxyAwareFetch.mockResolvedValue(reply(payload));
      await expect(getGlmResetCards("key")).rejects.toMatchObject({ status: 502, code: "malformed" });
    },
  );

  it.each([null, "", "garbage", "2099-02-30 00:00:00", "2099-01-01T24:00:00Z", "2099-01-01T00:60:00Z", 123])(
    "rejects malformed expiry %j", async (expiry) => {
      proxyAwareFetch.mockResolvedValue(reply(inventory([card(1, expiry)])));
      await expect(getGlmResetCards("key")).rejects.toMatchObject({ status: 502, code: "malformed" });
    },
  );

  it.each([[401, "unauthorized"], [403, "permission_denied"], [404, "unavailable"], [429, "rate_limited"], [500, "provider_error"]])(
    "preserves HTTP %s meaning and redacts provider content", async (status, code) => {
      proxyAwareFetch.mockResolvedValue(reply({ message: "private-token", cards: ["private-card"] }, status));
      await expect(getGlmResetCards("key")).rejects.toMatchObject({ status: status === 500 ? 502 : status, code });
      await expect(getGlmResetCards("key")).rejects.not.toThrow("private");
    },
  );

  it.each([[401, "unauthorized"], [403, "permission_denied"], [404, "unavailable"], [429, "rate_limited"]])(
    "preserves business rejection %s", async (code, outcome) => {
      proxyAwareFetch.mockResolvedValue(reply({ success: false, code, message: "private-token" }));
      await expect(getGlmResetCards("key")).rejects.toMatchObject({ status: code, code: outcome });
      expect(proxyAwareFetch).toHaveBeenCalledTimes(1);
    },
  );

  it("redacts transport failures and emits no raw secret logs", async () => {
    const logs = ["warn", "error", "log"].map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
    proxyAwareFetch.mockRejectedValue(new Error("private-token private-card proxy://user:password@host"));
    await expect(getGlmResetCards("key", proxy)).rejects.toMatchObject({ code: "transport_error", status: 502, message: "GLM reset-card request failed." });
    expect(proxyAwareFetch).toHaveBeenCalledTimes(1);
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON", async () => {
    proxyAwareFetch.mockResolvedValue(new Response("private-token is not JSON"));
    await expect(getGlmResetCards("key")).rejects.toMatchObject({ code: "malformed", status: 502 });
  });

  it("distinguishes a broken response stream from malformed JSON", async () => {
    proxyAwareFetch.mockResolvedValue({ ok: true, json: async () => { throw new TypeError("private-token socket closed"); } });
    await expect(getGlmResetCards("key")).rejects.toMatchObject({ code: "transport_error", status: 502, message: "GLM reset-card request failed." });
  });

  it.each([null, "", "  ", 123])("refuses missing credential %j before transport", async (key) => {
    await expect(getGlmResetCards(key)).rejects.toMatchObject({ code: "missing_credential", status: 401 });
    expect(proxyAwareFetch).not.toHaveBeenCalled();
  });

  it("exports no redemption function", () => {
    expect(Object.keys(inventoryModule).sort()).toEqual(["GlmResetCardsError", "getGlmResetCards"]);
  });
});
