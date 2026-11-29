import { describe, expect, it, vi } from "vitest";
import { refreshAndUpdateCredentials } from "../../src/shared/services/providerCredentials.js";
import { providerRefreshContext } from "../../src/shared/utils/providerCredentialContext.js";

const session = { issuer: "https://tenant.example.test", clientId: "client", apiOrigin: "https://tenant.example.test", kind: "session", tokenHash: "a".repeat(64) };
const original = () => ({ id: "selected", provider: "ghe-copilot", accessToken: "oauth", refreshToken: "refresh", providerSpecificData: { copilotApiUrl: "https://api.enterprise.githubcopilot.com", gheSession: session, keep: "value" } });
function fixture(result, row = original()) {
  const rows = { selected: structuredClone(row), sibling: { id: "sibling", marker: "untouched" } };
  const executor = { refreshCredentials: vi.fn().mockResolvedValue(result) };
  const update = vi.fn(async (id, patch) => {
    rows[id] = { ...rows[id], ...patch, providerSpecificData: { ...rows[id].providerSpecificData, ...patch.providerSpecificData } };
    return { applied: true, connection: rows[id] };
  });
  const deps = { getExecutorImpl: () => executor, updateProviderConnectionImpl: update, getProviderConnectionByIdImpl: vi.fn(), now: () => Date.parse("2026-01-01T00:00:00Z"), log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  return { rows, executor, update, run: () => refreshAndUpdateCredentials(row, true, null, deps) };
}

describe("GHE coordinator credential persistence", () => {
  it.each(["session", "issuer-oauth"])("persists the exact allowed %s provenance shape", async kind => {
    const next = { ...session, kind, tokenHash: "b".repeat(64) };
    const f = fixture({ accessToken: "oauth-new", providerSpecificData: { gheSession: next } });
    await f.run();
    expect(f.update).toHaveBeenCalledOnce();
    expect(f.update).toHaveBeenCalledWith("selected", { accessToken: "oauth-new", updatedAt: "2026-01-01T00:00:00.000Z", providerSpecificData: { gheSession: next } }, { expectedRefreshContext: providerRefreshContext(original()), returnCommitResult: true });
    expect(f.rows.sibling).toEqual({ id: "sibling", marker: "untouched" });
  });

  it("clears stale API on re-mint while omitting deeply equal provenance", async () => {
    const f = fixture({ accessToken: "oauth-new", providerSpecificData: { gheSession: { ...session }, copilotApiUrl: null } });
    await f.run();
    expect(f.update).toHaveBeenCalledOnce();
    expect(f.update).toHaveBeenCalledWith("selected", { accessToken: "oauth-new", updatedAt: "2026-01-01T00:00:00.000Z", providerSpecificData: { copilotApiUrl: null } }, { expectedRefreshContext: providerRefreshContext(original()), returnCommitResult: true });
    expect(f.rows.selected.providerSpecificData).toEqual({ ...original().providerSpecificData, copilotApiUrl: null });
    expect(f.rows.sibling).toEqual({ id: "sibling", marker: "untouched" });
  });

  it("does not clear the API for null metadata without a session re-mint", async () => {
    const f = fixture({ accessToken: "oauth-new", providerSpecificData: { copilotApiUrl: null } });
    await f.run();
    expect(f.update.mock.calls[0][1]).toEqual({ accessToken: "oauth-new", updatedAt: "2026-01-01T00:00:00.000Z" });
  });

  it.each([
    ["extra key", { ...session, extra: true }], ["missing key", (({ clientId, ...rest }) => rest)(session)],
    ["array", []], ["kind", { ...session, kind: "other" }], ["hash", { ...session, tokenHash: "A".repeat(64) }],
    ["issuer", { ...session, issuer: "http://tenant.example.test" }], ["API", { ...session, apiOrigin: "https://user:pass@tenant.example.test" }],
    ["client", { ...session, clientId: " " }],
  ])("rejects %s provenance without a partial write", async (_label, gheSession) => {
    const f = fixture({ accessToken: "oauth-new", providerSpecificData: { gheSession, copilotApiUrl: null } });
    await expect(f.run()).rejects.toMatchObject({ code: "PROVIDER_REFRESH_RESULT_MALFORMED" });
    expect(f.update).not.toHaveBeenCalled();
    expect(f.rows.sibling).toEqual({ id: "sibling", marker: "untouched" });
  });
});
