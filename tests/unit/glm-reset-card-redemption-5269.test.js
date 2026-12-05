import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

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

// Frozen #5269 transfer provenance.
//
// The upstream port commit holds the original transfer source bytes in the git
// object database, so the frozen transfer stays provable from immutable
// evidence even after an accepted refactor moves a file in the working tree.
// The working tree is then pinned to the accepted bytes that follow that
// commit, and the one accepted delta is proved to be exactly the recorded
// import relocation, so no unauthorized drift can hide behind a new hash.
const repoRoot = resolve(import.meta.dirname, "../..");
const FROZEN_TRANSFER_COMMIT = "a93a63855decb2f96bf893a347030ef92164e0fc";
const ACCEPTED_REFACTOR_COMMIT = "704313b95b3251447c04c8221e61a95479e0d2a2";
const HELPER_PATH = "open-sse/services/usage/glmResetCards.js";

// Frozen transfer source bytes, as recorded by the upstream port commit.
const FROZEN_TRANSFER_FILES = {
  "internal/docs/port-reports/5269-glm-readonly-reset-inventory.md": "49cf0c20df46dceb2bcb391d8c39dcf611b1c940",
  [HELPER_PATH]: "fdc548b02ae69fbe7523044e5d06e4a2dba7feec",
  "src/app/api/usage/[connectionId]/glm-reset-cards/route.js": "bed15a5d858dbc473b0814e31046214a33e381b1",
  "tests/unit/glm-reset-card-inventory-5269.test.js": "eb723cdeb9dda173f4673e176e1a48072d444652",
  "tests/unit/glm-reset-cards-route-5269.test.js": "36d411a16da0e9be12c66a4186ece17ef38e211d",
};

// Accepted bytes after the runtime-layering refactor. Only the helper moved:
// its typeChecks import now comes from the open-sse runtime module instead of
// the app layer, which the accepted commit records as a one-line relocation.
const ACCEPTED_FILES = {
  ...FROZEN_TRANSFER_FILES,
  [HELPER_PATH]: "37cf66c913c862eb620cb522a419f7e40aee36e1",
};

const git = (args) => execFileSync("git", ["-C", repoRoot, ...args], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
const gitBlob = (revision) => git(["cat-file", "blob", revision]);
const gitBlobId = (revision) => git(["rev-parse", revision]).trim();
const blobHash = (bytes) => createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");

describe("frozen5269 transfer provenance", () => {
  it("records the five frozen transfer source bytes at the immutable upstream port commit", () => {
    for (const [path, sha] of Object.entries(FROZEN_TRANSFER_FILES)) {
      expect(gitBlobId(`${FROZEN_TRANSFER_COMMIT}:${path}`), `${path} at ${FROZEN_TRANSFER_COMMIT}`).toBe(sha);
    }
  });

  it("pins the working tree to the accepted bytes of the same five files", () => {
    for (const [path, sha] of Object.entries(ACCEPTED_FILES)) {
      const url = new URL(`../../${path}`, import.meta.url); expect(existsSync(url), path).toBe(true);
      expect(blobHash(readFileSync(url)), path).toBe(sha);
      expect(gitBlobId(`${ACCEPTED_REFACTOR_COMMIT}:${path}`), `${path} at ${ACCEPTED_REFACTOR_COMMIT}`).toBe(sha);
    }
  });

  it("proves the accepted helper change is only the recorded typeChecks import relocation", () => {
    const frozen = gitBlob(`${FROZEN_TRANSFER_COMMIT}:${HELPER_PATH}`).split("\n");
    const accepted = gitBlob(`${ACCEPTED_REFACTOR_COMMIT}:${HELPER_PATH}`).split("\n");
    expect(accepted.length).toBe(frozen.length);
    const changed = frozen
      .map((line, index) => ({ index, line, accepted: accepted[index] }))
      .filter((row) => row.line !== row.accepted);
    expect(changed).toEqual([{
      index: 1,
      line: 'import { isString } from "../../../src/shared/utils/typeChecks.js";',
      accepted: 'import { isString } from "../../utils/typeChecks.js";',
    }]);
  });

  it("keeps the relocated predicate identical to the one the frozen import resolved", () => {
    const predicate = /export function isString\(value\) \{[\s\S]*?\n\}/;
    const frozen = gitBlob(`${FROZEN_TRANSFER_COMMIT}:src/shared/utils/typeChecks.js`).match(predicate);
    const relocated = readFileSync(new URL("../../open-sse/utils/typeChecks.js", import.meta.url), "utf8").match(predicate);
    expect(frozen, "frozen src/shared/utils/typeChecks.js exported isString").not.toBeNull();
    expect(relocated, "open-sse/utils/typeChecks.js exports isString").not.toBeNull();
    expect(relocated[0]).toBe(frozen[0]);
    // The frozen import path still resolves to that same implementation.
    expect(readFileSync(new URL("../../src/shared/utils/typeChecks.js", import.meta.url), "utf8"))
      .toContain('export * from "../../../open-sse/utils/typeChecks.js";');
  });
});
