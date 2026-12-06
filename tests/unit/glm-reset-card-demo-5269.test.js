// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByRole, queryByRole } from "@testing-library/dom";
import { createRouter } from "../../website/src/mock/router.js";
import { registerAll } from "../../website/src/mock/handlers/index.js";
import { store, resetDemoData } from "../../website/src/mock/store.js";
import { toResponse } from "../../website/src/mock/http.js";
import { GLM_RESET_DEMO_CONTROLS } from "../../website/src/mock/handlers/usage/glmResetCards.js";
import ResetCreditsModal from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/ResetCreditsModal.js";

const a = { id: "synthetic-a", provider: "glm", authType: "apikey", name: "Synthetic GLM A" };
const b = { ...a, id: "synthetic-b", name: "Synthetic GLM B" };
const path = (id = a.id) => `/api/usage/${id}/glm-reset-cards`;
const selection = (id = a.id) => ({ recordId: `demo-${id}-five-hour`, type: "FIVE_HOUR" });
let router, root, container, fetchMock, refresh;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
async function call(method, url, body) {
  const hit = router.match(method, url);
  expect(hit).not.toBeNull();
  return toResponse(await hit.route.handler({ params: hit.params, body }));
}
const click = async (name, role = "button") => act(async () => fireEvent.click(getByRole(document.body, role, { name })));
const mount = async (account = a) => act(async () => root.render(React.createElement(ResetCreditsModal, {
  resetCreditsState: { connection: account, data: { kind: "glm" } }, setResetCreditsState: vi.fn(), onGlmRefresh: refresh,
})));
async function confirm() {
  await click(`Select 5-hour window card demo-${a.id}-five-hour`, "radio");
  await click("Use selected card");
}
const posts = () => fetchMock.mock.calls.filter(([, options]) => options?.method === "POST");
beforeEach(() => {
  window.localStorage.clear(); resetDemoData(); router = createRouter(); registerAll(router, { store, external: vi.fn() });
  store.set("providers.connections", [a, b, { id: "other", provider: "glm-cn" }]);
  fetchMock = vi.fn(async (url, options) => call(options?.method || "GET", url, options?.body ? JSON.parse(options.body) : undefined));
  vi.stubGlobal("fetch", fetchMock); refresh = vi.fn().mockResolvedValue(true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); resetDemoData(); });

describe("synthetic GLM demo router and released modal", () => {
  it("registers literal GET and POST routes and returns the real DTO without consuming on read", async () => {
    expect(router.match("GET", path()).route.pattern).toBe("/api/usage/:connectionId/glm-reset-cards");
    expect(router.match("POST", `${path()}/redeem`).route.pattern).toBe("/api/usage/:connectionId/glm-reset-cards/redeem");
    const first = await (await call("GET", path())).json();
    expect(first).toEqual({ availableCount: 2, cards: [
      { recordId: `demo-${a.id}-five-hour`, type: "FIVE_HOUR", expiresAt: expect.any(String) },
      { recordId: `demo-${a.id}-week`, type: "WEEK", expiresAt: expect.any(String) },
    ] });
    expect(await (await call("GET", path())).json()).toEqual(first);
    expect(await (await call("POST", `${path()}/redeem`, selection())).json()).toEqual({ reset: true, uncertain: false });
    expect((await (await call("GET", path())).json()).availableCount).toBe(1);
    expect((await (await call("GET", path(b.id))).json()).availableCount).toBe(2);
    const repeated = await call("POST", `${path()}/redeem`, selection());
    expect(repeated.status).toBe(409);
    expect(await repeated.json()).toEqual({ reset: false, uncertain: false, code: "unavailable_card", error: "Selected card is unavailable or expired. Refresh inventory." });
  });
  it.each([null, {}, { ...selection(), url: "https://untrusted.invalid" }, { ...selection(), type: "DAY" }])("rejects malformed selection %j without changing inventory", async (body) => {
    const response = await call("POST", `${path()}/redeem`, body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ reset: false, uncertain: false, code: "invalid_card", error: "Select a valid GLM reset card." });
    expect((await (await call("GET", path())).json()).availableCount).toBe(2);
  });
  it("isolates missing, foreign and expired cards and provider mismatch", async () => {
    for (const body of [selection(b.id), { ...selection(), recordId: "missing" }]) expect((await call("POST", `${path()}/redeem`, body)).status).toBe(409);
    store.set("usage.glmResetCards", { [a.id]: [{ ...selection(), expiresAt: "2000-01-01T00:00:00Z" }] });
    expect(await (await call("GET", path())).json()).toEqual({ availableCount: 0, cards: [] });
    expect((await call("POST", `${path()}/redeem`, selection())).status).toBe(409);
    expect((await call("GET", path("other"))).status).toBe(400);
    expect((await call("POST", `${path("other")}/redeem`, selection())).status).toBe(400);
    expect((await call("GET", path("missing"))).status).toBe(404);
    expect((await call("POST", `${path("missing")}/redeem`, selection())).status).toBe(404);
  });
  it("requires selection and explicit confirmation, blocks double click then refreshes synthetic inventory", async () => {
    await mount(); expect(posts()).toHaveLength(0); await confirm(); expect(posts()).toHaveLength(0);
    let finish;
    fetchMock.mockImplementationOnce((url, options) => new Promise((resolve) => { finish = async () => resolve(await call("POST", url, JSON.parse(options.body))); }));
    await act(async () => { const button = getByRole(document.body, "button", { name: "Reset limit" }); fireEvent.click(button); fireEvent.click(button); });
    expect(posts()).toHaveLength(1); expect(getByRole(document.body, "button", { name: "Resetting…" }).disabled).toBe(true);
    await act(async () => finish());
    expect(getByRole(document.body, "status").textContent).toContain("successfully");
    expect(refresh).toHaveBeenCalledExactlyOnceWith(a);
    expect(queryByRole(document.body, "radio", { name: /five-hour/ })).toBeNull();
    expect(posts()).toHaveLength(1);
  });
  it.each(["denied", "unknown"])("refreshes %s outcomes without replay and preserves account isolation", async (outcome) => {
    store.set(GLM_RESET_DEMO_CONTROLS, { [a.id]: { outcome } });
    await mount(); await confirm(); await click("Reset limit");
    expect(posts()).toHaveLength(1); expect(refresh).not.toHaveBeenCalled();
    expect(getByRole(document.body, "alert").textContent).toContain(outcome === "denied" ? "Operator authorization required" : "unknown");
    expect(Boolean(queryByRole(document.body, "checkbox"))).toBe(outcome === "unknown");
    await click("Refresh inventory"); expect(posts()).toHaveLength(1);
    if (outcome === "denied") { await confirm(); expect(posts()).toHaveLength(1); await click("Cancel"); }
    await mount(b); expect(queryByRole(document.body, "checkbox")).toBeNull();
    expect((await (await call("GET", path(b.id))).json()).availableCount).toBe(2);
  });
  it("renders inventory errors, explicit retry and empty synthetic inventory", async () => {
    store.set(GLM_RESET_DEMO_CONTROLS, { [a.id]: { inventoryError: true } });
    await mount(); expect(getByRole(document.body, "alert").textContent).toContain("Could not load"); expect(posts()).toHaveLength(0);
    store.set(GLM_RESET_DEMO_CONTROLS, {}); store.set("usage.glmResetCards", { [a.id]: [] });
    await click("Refresh inventory"); expect(document.body.textContent).toContain("No reset cards available"); expect(posts()).toHaveLength(0);
  });
});

// Frozen #5269 demo provenance.
//
// The native evidence inventory must collect these exact seven suites. Keep the
// original read-only GET/tests and the website contract independent of this fix.
//
// The website demo contract is not a frozen transfer file. It kept growing
// after the public #5269 adoption, so hashing the working tree and comparing
// that hash to a literal only proves that whatever is on disk hashes to
// itself: the assertion is satisfied by the very bytes it is meant to police,
// and every later accepted change breaks it without ever saying why. That
// blind self-validating refresh is what this guard replaces.
//
// The claim is therefore split in two.
//
// The immutable side is anchored in reachable public history. The public
// adoption commit fc0d7cdcdc is the commit that brought the #5269 demo slice
// into this repository through #2791. It is an ancestor of public main, so
// every clone carries it, and it still holds the ORIGINAL contract bytes. The
// original #5269 port commit a93a63855 is the historical origin of that
// transfer, but it is not an ancestor of public main and carries no tag, so it
// is only named here and is never required as a runtime git object.
//
// The mutable side is the accepted current contract. The accepted public
// baseline of the contract file is the state the accepted refactor commit
// holds, and the accepted current contract is the rewrite that followed it.
// Every accepted step between the immutable original and the working tree is
// recorded here as an explicit delta, so the current byte hash is only pinned
// once the correspondence has been established instead of assumed.
//
// The accepted current contract is adopted from public main itself (the #2901
// merge), not from the local rewrite commit that first produced those bytes.
// That rewrite commit is not an ancestor of public main and carries no tag,
// so it survives only through a merged feature branch and a clone that never
// fetched it cannot resolve it. The public merge carries the identical
// contract blob, so the accepted bytes do not move while the anchor becomes
// one every clone of the public repository reaches.
const repoRoot = resolve(import.meta.dirname, "../..");
const PUBLIC_ADOPTION_COMMIT = "fc0d7cdcdc61ca7cb8829eeb9a16755423e1e7af";
const PASSKEY_ADOPTION_COMMIT = "73757cb4cbd9acfbfebb07c5af270428306f1c35";
const ACCEPTED_REFACTOR_COMMIT = "704313b95b3251447c04c8221e61a95479e0d2a2";
const ACCEPTED_CURRENT_COMMIT = "7f5ee9fff266e4e63d9f0420a0cdd0f66f9134fc";
const CONTRACT_PATH = "tests/unit/website-demo-contract.test.js";

// The immutable original contract, the two accepted public states that
// followed it, and the accepted current contract. Each one is a recorded git
// object, so none of them can be satisfied by the working tree alone.
const ORIGINAL_CONTRACT_BLOB = "b38c407889b4a28816c8960545eb7e4d2ae1736c";
const PASSKEY_CONTRACT_BLOB = "b5ad8806d4932723bbf1366b52c92741de2b3659";
const ACCEPTED_CONTRACT_BLOB = "f5a9d7462ac1814da605e1e569c6e8ab930092b8";
const CURRENT_CONTRACT_BLOB = "a6fe1baa7e1e44bd8d7a2d4ab6ae475a88abde5b";

// Public-main refs a checkout of this repository may carry. The public
// adoption must sit inside the history that public main points at.
const PUBLIC_MAIN_REFS = [
  "refs/remotes/origin/main",
  "refs/heads/main",
  "refs/remotes/origin/master",
  "refs/heads/master",
];

// The public main refs under the remote namespace. The accepted current
// anchor is adopted from public main, so it must sit inside the history those
// refs point at. A local branch tip is deliberately not listed here: a local
// main that lags behind public main carries the older public states but not
// the accepted current anchor, and requiring it would make the guard depend
// on a local branch object the public repository does not require.
const PUBLIC_ORIGIN_MAIN_REFS = [
  "refs/remotes/origin/main",
  "refs/remotes/origin/master",
];

// The single import the accepted current contract adds over the accepted
// public baseline.
const RECORDED_IMPORT = 'import { CONNECTIONS } from "../../website/src/mock/handlers/providers/shared.js";';

// The enrollment routes the original contract excused.
const ORIGINAL_ENROLLMENT_ROUTES = [
  "/api/auth/mfa/disable", "/api/auth/mfa/enable", "/api/auth/mfa/setup", "/api/auth/mfa/verify", "/api/auth/oidc/callback",
];

// The passkey routes the first accepted public state added to the excusal.
const RECORDED_PASSKEY_ROUTES = [
  "/api/auth/passkey/credentials", "/api/auth/passkey/credentials/:param",
  "/api/auth/passkey/register/options", "/api/auth/passkey/register/verify",
];

// The Entra settings routes the second accepted public state added.
const RECORDED_ENTRA_ROUTES = [
  "/api/auth/entra-settings", "/api/auth/entra-settings/principals",
];

// Every enrollment route the accepted public baseline excused, and that the
// accepted current contract answers with an explicit refusal instead.
const RECORDED_ENROLLMENT_ROUTES = [
  ...RECORDED_ENTRA_ROUTES,
  ...ORIGINAL_ENROLLMENT_ROUTES,
  ...RECORDED_PASSKEY_ROUTES,
];

// The coverage the accepted current contract adds over the accepted baseline.
const RECORDED_ACCEPTED_TITLES = [
  "answers the UC consumer sign-in routes instead of listing them unsupported",
  "runs the UC consumer sign-in flow on synthetic demo data only",
  "refuses the deliberately unsupported security management routes explicitly",
];

const git = (args) => execFileSync("git", ["-C", repoRoot, ...args], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
const gitBytes = (args) => execFileSync("git", ["-C", repoRoot, ...args], { maxBuffer: 8 * 1024 * 1024 });
const gitBlobBytes = (revision) => gitBytes(["cat-file", "blob", revision]);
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
// The import block of a contract revision, in source order.
const importLines = (text) => text.split("\n").filter((line) => line.startsWith("import "));
// The route literals a contract revision excuses in its unsupported set.
const unsupportedRoutes = (text) => {
  const literal = text.match(/const unsupported = new Set\(\[([\s\S]*?)\]\);/);
  if (!literal) return [];
  return [...literal[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
};
// The recorded enrollment routes a contract revision still excuses. The
// accepted current contract must excuse none of them. This names every
// offender instead of answering whether the whole list is absent, because a
// set comparison over the whole list accepts a partial excusal.
const excusedEnrollmentRoutes = (text) => {
  const routes = unsupportedRoutes(text);
  return RECORDED_ENROLLMENT_ROUTES.filter((route) => routes.includes(route));
};
// One named case of a contract revision, so a recorded predicate can be read
// in the block that owns it.
const caseBlock = (text, title) => {
  const start = text.indexOf(`it("${title}"`);
  if (start < 0) return null;
  const end = text.indexOf("\n  });", start);
  return end < 0 ? text.slice(start) : text.slice(start, end);
};

describe("frozen5269 demo provenance", () => {
  it("keeps the seven actual evidence suites present", () => {
    for (const name of ["glm-reset-card-inventory-5269", "glm-reset-cards-route-5269", "glm-reset-card-redemption-5269", "glm-reset-card-redemption-route-5269", "glm-reset-card-workflow-ui-5269", "glm-reset-card-demo-5269", "website-demo-contract"]) {
      expect(existsSync(new NodeURL(`./${name}.test.js`, import.meta.url)), name).toBe(true);
    }
  });

  it("anchors the immutable original contract to a commit inside the reachable public history", () => {
    expect(git(["cat-file", "-t", PUBLIC_ADOPTION_COMMIT]).trim()).toBe("commit");

    // The anchor must precede the accepted public states, so it is part of the
    // recorded history every clone of this repository carries and not a
    // dangling object that only unmerged remote branches retain.
    expect(
      isAncestor(PUBLIC_ADOPTION_COMMIT, PASSKEY_ADOPTION_COMMIT),
      `${PUBLIC_ADOPTION_COMMIT} must be an ancestor of ${PASSKEY_ADOPTION_COMMIT}`,
    ).toBe(true);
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

    // The original contract bytes are read from the frozen anchor and never
    // from the working tree, so a later accepted change cannot rewrite them.
    expect(gitBlobId(`${PUBLIC_ADOPTION_COMMIT}:${CONTRACT_PATH}`)).toBe(ORIGINAL_CONTRACT_BLOB);
    expect(blobHash(gitBlobBytes(`${PUBLIC_ADOPTION_COMMIT}:${CONTRACT_PATH}`))).toBe(ORIGINAL_CONTRACT_BLOB);

    // The original contract excused exactly the recorded enrollment routes.
    const originalText = gitBlobBytes(`${PUBLIC_ADOPTION_COMMIT}:${CONTRACT_PATH}`).toString("utf8");
    expect(unsupportedRoutes(originalText)).toEqual(expect.arrayContaining(ORIGINAL_ENROLLMENT_ROUTES));
  });

  it("proves the accepted public contract grew by the recorded route additions only", () => {
    // Both accepted public states are commits public main reaches, so the
    // chain between the immutable original and the accepted baseline is a
    // recorded public history and not an invented local edit.
    expect(git(["cat-file", "-t", PASSKEY_ADOPTION_COMMIT]).trim()).toBe("commit");
    expect(git(["cat-file", "-t", ACCEPTED_REFACTOR_COMMIT]).trim()).toBe("commit");
    expect(
      isAncestor(PASSKEY_ADOPTION_COMMIT, ACCEPTED_REFACTOR_COMMIT),
      `${PASSKEY_ADOPTION_COMMIT} must be an ancestor of ${ACCEPTED_REFACTOR_COMMIT}`,
    ).toBe(true);
    expect(gitBlobId(`${PASSKEY_ADOPTION_COMMIT}:${CONTRACT_PATH}`)).toBe(PASSKEY_CONTRACT_BLOB);
    expect(gitBlobId(`${ACCEPTED_REFACTOR_COMMIT}:${CONTRACT_PATH}`)).toBe(ACCEPTED_CONTRACT_BLOB);

    const originalRoutes = unsupportedRoutes(gitBlobBytes(`${PUBLIC_ADOPTION_COMMIT}:${CONTRACT_PATH}`).toString("utf8"));
    const passkeyRoutes = unsupportedRoutes(gitBlobBytes(`${PASSKEY_ADOPTION_COMMIT}:${CONTRACT_PATH}`).toString("utf8"));
    const baselineRoutes = unsupportedRoutes(gitBlobBytes(`${ACCEPTED_REFACTOR_COMMIT}:${CONTRACT_PATH}`).toString("utf8"));

    // The first accepted public state added exactly the passkey excusals, and
    // the second added exactly the Entra settings excusals. Nothing else in
    // the unsupported set moved.
    expect(passkeyRoutes.filter((route) => !originalRoutes.includes(route))).toEqual(RECORDED_PASSKEY_ROUTES);
    expect(baselineRoutes.filter((route) => !passkeyRoutes.includes(route))).toEqual(RECORDED_ENTRA_ROUTES);
    expect(originalRoutes.filter((route) => !baselineRoutes.includes(route))).toEqual([]);
  });

  it("proves the accepted current contract is the accepted baseline plus the recorded import and security rewrite", () => {
    // The accepted current contract is a real commit in this repository's
    // history, so the accepted rewrite cannot be invented bytes.
    expect(git(["cat-file", "-t", ACCEPTED_CURRENT_COMMIT]).trim()).toBe("commit");
    expect(
      isAncestor(ACCEPTED_REFACTOR_COMMIT, ACCEPTED_CURRENT_COMMIT),
      `${ACCEPTED_REFACTOR_COMMIT} must be an ancestor of ${ACCEPTED_CURRENT_COMMIT}`,
    ).toBe(true);
    expect(gitBlobId(`${ACCEPTED_CURRENT_COMMIT}:${CONTRACT_PATH}`)).toBe(CURRENT_CONTRACT_BLOB);

    const baselineText = gitBlobBytes(`${ACCEPTED_REFACTOR_COMMIT}:${CONTRACT_PATH}`).toString("utf8");
    const currentBytes = readFileSync(new NodeURL("./website-demo-contract.test.js", import.meta.url));
    const currentText = currentBytes.toString("utf8");

    // The current pin: the working tree must carry the accepted bytes.
    expect(blobHash(currentBytes)).toBe(CURRENT_CONTRACT_BLOB);

    // One-import proof: the only import the accepted current contract adds
    // over the accepted public baseline is the recorded CONNECTIONS import.
    expect(importLines(currentText)).toEqual([...importLines(baselineText), RECORDED_IMPORT]);

    // Security rewrite proof: the accepted baseline excused the enrollment
    // routes, the accepted current contract excuses none of them and demands
    // an explicit refusal that carries no credential material.
    expect(unsupportedRoutes(baselineText)).toEqual(expect.arrayContaining(RECORDED_ENROLLMENT_ROUTES));
    // Each recorded enrollment route is checked on its own. The inverse set
    // comparison this replaces asked only whether the whole list was absent,
    // so a contract that still excused a proper subset of them passed it.
    for (const route of RECORDED_ENROLLMENT_ROUTES) {
      expect(unsupportedRoutes(currentText), route).not.toContain(route);
    }
    expect(excusedEnrollmentRoutes(currentText)).toEqual([]);
    const refusal = caseBlock(currentText, "refuses the deliberately unsupported security management routes explicitly");
    expect(refusal, "the accepted current contract must demand an explicit refusal").not.toBeNull();
    expect(refusal).toContain(".toBe(501);");
    expect(refusal).toContain('.toBe("unavailable");');
    expect(refusal).toContain("not.toMatch(/token|cookie|secret|password/i)");

    // Accepted additions proof: the recorded accepted coverage is present in
    // the current bytes and absent from the accepted baseline.
    for (const title of RECORDED_ACCEPTED_TITLES) {
      expect(currentText, title).toContain(`it("${title}"`);
      expect(baselineText, title).not.toContain(`it("${title}"`);
    }
  });

  it("anchors the accepted current contract to the public main history a clone carries", () => {
    // The accepted current anchor is a public main commit. It must be
    // reachable, not merely present: the object has to sit inside the history
    // this checkout carries, so no local or private branch object is needed to
    // prove it.
    expect(git(["cat-file", "-t", ACCEPTED_CURRENT_COMMIT]).trim()).toBe("commit");
    expect(
      isAncestor(ACCEPTED_CURRENT_COMMIT, "HEAD"),
      `${ACCEPTED_CURRENT_COMMIT} must be an ancestor of HEAD`,
    ).toBe(true);

    const originMainRefs = PUBLIC_ORIGIN_MAIN_REFS.filter((ref) => hasCommit(ref));
    expect(originMainRefs.length, "no public origin main ref is resolvable in this checkout").toBeGreaterThan(0);
    for (const ref of originMainRefs) {
      expect(
        isAncestor(ACCEPTED_CURRENT_COMMIT, ref),
        `${ACCEPTED_CURRENT_COMMIT} must be an ancestor of ${ref}`,
      ).toBe(true);
    }

    // The reachable anchor carries the accepted current contract bytes, so the
    // public history pin and the working tree pin are the same bytes and the
    // adoption moved the anchor without moving the contract.
    expect(gitBlobId(`${ACCEPTED_CURRENT_COMMIT}:${CONTRACT_PATH}`)).toBe(CURRENT_CONTRACT_BLOB);
    expect(blobHash(gitBlobBytes(`${ACCEPTED_CURRENT_COMMIT}:${CONTRACT_PATH}`))).toBe(CURRENT_CONTRACT_BLOB);
  });

  it("rejects a contract that still excuses even one recorded enrollment route", () => {
    // A proper subset of the forbidden routes must not satisfy the guard.
    const currentText = readFileSync(new NodeURL("./website-demo-contract.test.js", import.meta.url)).toString("utf8");
    const forbidden = RECORDED_ENROLLMENT_ROUTES[0];
    const partialText = currentText.replace(
      "const unsupported = new Set([",
      `const unsupported = new Set([\n  "${forbidden}",`,
    );
    expect(partialText, "the partial contract must differ from the accepted one").not.toBe(currentText);
    expect(unsupportedRoutes(partialText)).toEqual(expect.arrayContaining([forbidden]));

    // The defect this replaces: the inverse set comparison asked only whether
    // the whole forbidden list was absent, so this proper subset passed it.
    expect(unsupportedRoutes(partialText)).toEqual(expect.not.arrayContaining(RECORDED_ENROLLMENT_ROUTES));

    // The per-route guard names the offending route instead of accepting it.
    expect(excusedEnrollmentRoutes(partialText)).toEqual([forbidden]);
    expect(unsupportedRoutes(partialText)).toContain(forbidden);
  });
});
