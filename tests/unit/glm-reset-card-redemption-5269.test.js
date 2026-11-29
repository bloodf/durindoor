import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";

const m = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: m.fetch }));
import { redeemGlmResetCard } from "../../open-sse/services/usage/glmResetCardRedemption.js";

const proxy = { connectionProxyEnabled: true, connectionProxyUrl: "http://selected.test:8080", strictProxy: true, disableEnvProxy: true };
const card = { recordId: 7, type: "FIVE_HOUR", expiresAt: "2099-01-01T00:00:00.000Z" };
beforeEach(() => vi.resetAllMocks());
afterEach(() => vi.restoreAllMocks());

describe("frozen5269 real consuming helper", () => {
  it("validates helper input before egress and never returns fabricated success", async () => {
    await expect(redeemGlmResetCard("key", { ...card, expiresAt: "invalid" }, proxy)).rejects.toMatchObject({ code: "invalid_card" });
    expect(m.fetch).not.toHaveBeenCalled();
  });
  it.each([0, 200])("accepts only the frozen success envelope code %s through the selected proxy", async (code) => {
    m.fetch.mockResolvedValue(new Response(JSON.stringify({ success: true, code })));
    await expect(redeemGlmResetCard("synthetic-key", card, proxy)).resolves.toEqual({ reset: true, uncertain: false });
    expect(m.fetch).toHaveBeenCalledTimes(1);
    const [url, options, egress] = m.fetch.mock.calls[0];
    expect(url).toBe("https://api.z.ai/api/biz/customer-package-reset/use");
    expect(egress).toBe(proxy);
    expect(options).toMatchObject({ method: "POST", redirect: "error", noTransportReplay: true, strictTls: true, forceFreshSocket: true });
    expect(JSON.parse(options.body)).toEqual({ targetType: "PERSONAL", resetType: "FIVE_HOUR", recordId: 7, requestId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
  });
  it.each([null, "", " "])("refuses missing credentials %j without dispatch", async (key) => {
    await expect(redeemGlmResetCard(key, card, proxy)).rejects.toMatchObject({ code: "missing_credential", status: 401 });
    expect(m.fetch).not.toHaveBeenCalled();
  });
  it.each(["transport", "malformed", "provider"])("keeps %s failures unknown without replay or leaking private details", async (mode) => {
    if (mode === "transport") m.fetch.mockRejectedValue(new Error("private-key"));
    else m.fetch.mockResolvedValue(new Response(mode === "malformed" ? "private-key" : JSON.stringify({ success: false, code: 401, error: "private-key" })));
    const error = await redeemGlmResetCard("synthetic-key", card, proxy).catch((failure) => failure);
    expect(error).toMatchObject({ code: "unknown_outcome", status: 502 });
    expect(error.message).not.toContain("private-key");
    expect(m.fetch).toHaveBeenCalledTimes(1);
  });
});

it("guards the five actual transfer files and immutable readonly source bytes", () => {
  const files = {
    "internal/docs/port-reports/5269-glm-readonly-reset-inventory.md": "49cf0c20df46dceb2bcb391d8c39dcf611b1c940",
    "open-sse/services/usage/glmResetCards.js": "fdc548b02ae69fbe7523044e5d06e4a2dba7feec",
    "src/app/api/usage/[connectionId]/glm-reset-cards/route.js": "bed15a5d858dbc473b0814e31046214a33e381b1",
    "tests/unit/glm-reset-card-inventory-5269.test.js": "eb723cdeb9dda173f4673e176e1a48072d444652",
    "tests/unit/glm-reset-cards-route-5269.test.js": "36d411a16da0e9be12c66a4186ece17ef38e211d",
  };
  for (const [path, sha] of Object.entries(files)) {
    const url = new URL(`../../${path}`, import.meta.url); expect(existsSync(url), path).toBe(true);
    const bytes = readFileSync(url);
    const hash = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
    expect(hash, `${path} at a93a63855decb2f96bf893a347030ef92164e0fc`).toBe(sha);
  }
});
