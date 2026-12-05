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
// Public adoption: the read-only GLM reset-card slice from #5269 reached the
// public repository through #2791, whose public-main commit
// fc0d7cdcdc61ca7cb8829eeb9a16755423e1e7af is an ancestor of public main.
// That public adoption commit is the provenance anchor for this suite. It
// holds the same five frozen transfer blobs as the original #5269 port
// commit, and it holds the same shared typeChecks source that the frozen
// import resolved, so the historical read-only bytes and the predicate
// resolution are both anchored to reachable public history.
//
// The original #5269 port commit a93a63855decb2f96bf893a347030ef92164e0fc is
// the historical origin of the transfer, but it is not an ancestor of public
// main and carries no tag; only unmerged remote branches happen to retain it.
// It is therefore never required as a runtime object here: every git object
// this suite reads is reachable from public main.
//
// The working tree is then pinned to the accepted bytes that follow the
// accepted refactor, and the one accepted delta is proved to be exactly the
// recorded import relocation, so no unauthorized drift can hide behind a new
// hash.
const repoRoot = resolve(import.meta.dirname, "../..");
const PUBLIC_ADOPTION_COMMIT = "fc0d7cdcdc61ca7cb8829eeb9a16755423e1e7af";
const ACCEPTED_REFACTOR_COMMIT = "704313b95b3251447c04c8221e61a95479e0d2a2";
const HELPER_PATH = "open-sse/services/usage/glmResetCards.js";
const SHARED_TYPE_CHECKS_PATH = "src/shared/utils/typeChecks.js";
const RELOCATED_TYPE_CHECKS_PATH = "open-sse/utils/typeChecks.js";

// Public-main refs a checkout of this repository may carry. The public
// adoption must sit inside the history that public main points at.
const PUBLIC_MAIN_REFS = [
  "refs/remotes/origin/main",
  "refs/heads/main",
  "refs/remotes/origin/master",
  "refs/heads/master",
];

// Frozen transfer source bytes, as recorded by the upstream port commit and
// carried unchanged by the public adoption commit.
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
// Quiet variant for probes whose expected answer is "absent" or "not related".
const gitQuiet = (args) => execFileSync("git", ["-C", repoRoot, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const hasCommit = (ref) => {
  try {
    gitQuiet(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
};
const isAncestor = (ancestor, descendant) => {
  try {
    gitQuiet(["merge-base", "--is-ancestor", ancestor, descendant]);
    return true;
  } catch {
    return false;
  }
};

describe("frozen5269 transfer provenance", () => {
  it("anchors the frozen provenance to a commit inside the reachable public history", () => {
    expect(git(["cat-file", "-t", PUBLIC_ADOPTION_COMMIT]).trim()).toBe("commit");

    // The anchor must precede the accepted refactor commit, so it is part of
    // the recorded history every clone of this repository carries and not a
    // dangling object that only unmerged remote branches retain.
    expect(
      isAncestor(PUBLIC_ADOPTION_COMMIT, ACCEPTED_REFACTOR_COMMIT),
      `${PUBLIC_ADOPTION_COMMIT} must be an ancestor of ${ACCEPTED_REFACTOR_COMMIT}`,
    ).toBe(true);

    // It must also sit inside the history that public main points at.
    const publicMainRefs = PUBLIC_MAIN_REFS.filter((ref) => hasCommit(ref));
    expect(publicMainRefs.length, "no public main ref is resolvable in this checkout").toBeGreaterThan(0);
    for (const ref of publicMainRefs) {
      expect(
        isAncestor(PUBLIC_ADOPTION_COMMIT, ref),
        `${PUBLIC_ADOPTION_COMMIT} must be an ancestor of ${ref}`,
      ).toBe(true);
    }
  });

  it("records the five frozen transfer source bytes at the public adoption commit", () => {
    for (const [path, sha] of Object.entries(FROZEN_TRANSFER_FILES)) {
      expect(gitBlobId(`${PUBLIC_ADOPTION_COMMIT}:${path}`), `${path} at ${PUBLIC_ADOPTION_COMMIT}`).toBe(sha);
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
    const frozen = gitBlob(`${PUBLIC_ADOPTION_COMMIT}:${HELPER_PATH}`).split("\n");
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
    const frozen = gitBlob(`${PUBLIC_ADOPTION_COMMIT}:${SHARED_TYPE_CHECKS_PATH}`).match(predicate);
    const relocated = readFileSync(new URL(`../../${RELOCATED_TYPE_CHECKS_PATH}`, import.meta.url), "utf8").match(predicate);
    expect(frozen, "frozen src/shared/utils/typeChecks.js exported isString").not.toBeNull();
    expect(relocated, "open-sse/utils/typeChecks.js exports isString").not.toBeNull();
    expect(relocated[0]).toBe(frozen[0]);
    // The frozen import path still resolves to that same implementation.
    expect(readFileSync(new URL(`../../${SHARED_TYPE_CHECKS_PATH}`, import.meta.url), "utf8"))
      .toContain('export * from "../../../open-sse/utils/typeChecks.js";');
  });
});
