import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rows: new Map(), beforeWrite: null, writes: [] }));
vi.mock("@/lib/localDb", () => ({
  getProviderConnectionById: async (id) => structuredClone(db.rows.get(id) ?? null),
  updateProviderConnection: async (id, patch, options) => {
    db.writes.push(id);
    if (db.beforeWrite) await db.beforeWrite(patch);
    const row = db.rows.get(id);
    if (options.shouldCommitConnection && !options.shouldCommitConnection(row)) return { applied: false, connection: structuredClone(row) };
    const next = { ...row, ...patch, providerSpecificData: { ...row.providerSpecificData, ...patch.providerSpecificData } };
    db.rows.set(id, next);
    return options.returnCommitResult ? { applied: true, connection: structuredClone(next) } : structuredClone(next);
  },
}));
vi.mock("@/lib/providerRouteHandlers", () => ({ createProvider: () => { throw new Error("unexpected create"); } }));

import { handleCookieImport } from "@/lib/providers/cookieImport/handlers";
import { clearPairings, issuePairing } from "@/lib/providers/cookieImport/pairing";

const session = "__Secure-next-auth.session-token";
const row = (id, provider, apiKey, providerSpecificData) => ({ id, provider, authType: "cookie", name: id, apiKey, providerSpecificData });
function submit(provider, id, value) {
  const pairing = issuePairing({ provider, owner: id, target: { action: "update", connectionId: id } });
  const payload = provider === "zai-web"
    ? { origin: "https://chat.z.ai", localStorage: { token: value } }
    : { origin: "https://chatgpt.com", cookies: [{ name: session, value }] };
  return handleCookieImport(new Request("http://localhost/api/providers/cookie-import", {
    method: "POST", headers: { "content-type": "application/json", "x-durindoor-pairing-token": pairing.token },
    body: JSON.stringify({ provider, connectionId: id, ...payload }),
  }));
}

beforeEach(() => { db.rows.clear(); db.writes = []; db.beforeWrite = null; clearPairings(); });
describe("cookie replacement import CAS and proof invalidation", () => {
  it.each(["chatgpt-web", "chatgpt-web-codex"])("refuses a stale %s import after a concurrent replacement", async (provider) => {
    const initial = row("selected", provider, `${session}=old`, { storageState: { marker: "old" }, browser: "old" });
    const sibling = row("sibling", provider, `${session}=sibling`, { storageState: { marker: "sibling" } });
    db.rows.set(initial.id, initial); db.rows.set(sibling.id, sibling);
    let release, entered;
    const waiting = new Promise((resolve) => { entered = resolve; });
    const gate = new Promise((resolve) => { release = resolve; });
    db.beforeWrite = async (patch) => { if (patch.apiKey === `${session}=stale`) { entered(); await gate; } };
    const stale = submit(provider, initial.id, "stale");
    await Promise.race([waiting, stale.then(async (response) => { throw new Error(`import did not reach write: ${response.status} ${await response.text()}`); })]);
    expect((await submit(provider, initial.id, "newer")).status).toBe(200);
    const newer = { ...db.rows.get(initial.id), providerSpecificData: { storageState: { marker: "newer" }, browser: "newer" } };
    db.rows.set(initial.id, newer);
    release();
    expect((await stale).status).toBe(409);
    expect(db.rows.get(initial.id)).toEqual(newer);
    expect(db.rows.get(sibling.id)).toEqual(sibling);
    expect(db.writes).toEqual([initial.id, initial.id]);
  });

  it.each([["new-token", "new-token", null], [" old-token ", "old-token", "proof"]])("updates only the selected Z.ai row for token %s", async (token, storedToken, expectedProof) => {
    const proofs = { captcha_verify_param: "proof", captchaVerifyParam: "proof", zaiCaptchaVerifyParam: "proof" };
    const selected = row("selected", "zai-web", null, { token: "old-token", ...proofs, keep: "value" });
    const sibling = row("sibling", "zai-web", null, { token: "old-token", ...proofs });
    db.rows.set(selected.id, selected); db.rows.set(sibling.id, sibling);
    expect((await submit("zai-web", selected.id, token)).status).toBe(200);
    expect(db.rows.get(selected.id).providerSpecificData).toEqual({ token: storedToken, keep: "value", captcha_verify_param: expectedProof, captchaVerifyParam: expectedProof, zaiCaptchaVerifyParam: expectedProof });
    expect(db.rows.get(sibling.id)).toEqual(sibling);
    expect(db.writes).toEqual([selected.id]);
  });
});
