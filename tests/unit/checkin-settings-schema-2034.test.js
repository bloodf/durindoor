import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ updateSettings: vi.fn(), getSettings: vi.fn() }));
vi.mock("@/lib/localDb", () => ({ getSettings: mocks.getSettings, updateSettings: mocks.updateSettings }));
vi.mock("@/lib/network/outboundProxy", () => ({ applyOutboundProxyEnv: vi.fn() }));
vi.mock("open-sse/services/combo.js", () => ({ resetComboRotation: vi.fn(), resetComboScoring: vi.fn() }));
vi.mock("@/lib/settings/settingsPatchAuth", async (importOriginal) => ({
  ...await importOriginal(), canModifySecurityCriticalSettings: vi.fn(async () => true),
}));

import {
  CHECKIN_ACCOUNT_PROVIDERS,
  DISABLED,
  currentCheckinConfig,
  validateCheckinConfig,
} from "../../src/lib/providerCheckin/config.js";
import {
  DEFAULT_SETTINGS_SCHEMA,
  SCOPED_SETTING_KEYS,
  SETTINGS_SCHEMA,
  validateSettingsPatch,
} from "../../src/lib/settings/settingsSchema.js";
import { supportedProviders } from "../../open-sse/services/providerCheckin/adapters.js";
import { PATCH } from "../../src/app/api/settings/route.js";

const CHECKIN_MESSAGE = "Check-in settings must be updated through the check-in endpoint";
const AUTO_PING_MESSAGE = "Auto-ping must be updated through the connection-scoped endpoint";
const selection = (provider, accountId) => ({ provider, accountId });

beforeEach(() => {
  mocks.getSettings.mockReset();
  mocks.updateSettings.mockReset();
});

describe("dedicated check-in settings registration (#2034)", () => {
  it("keeps the pure account-provider set equal to the frozen adapter mapping", () => {
    // The MiniMax wire adapter is CN account-only: the API-key provider id is
    // replaced by the account id, never both.
    expect([...CHECKIN_ACCOUNT_PROVIDERS]).toEqual(
      supportedProviders.filter((provider) => provider !== "minimax").concat("minimax-code"),
    );
    expect(CHECKIN_ACCOUNT_PROVIDERS).not.toContain("minimax");
    expect(validateCheckinConfig({ enabled: true, selections: [selection("minimax", "acct-1")] })).toBeNull();
    for (const provider of CHECKIN_ACCOUNT_PROVIDERS) {
      const config = { enabled: true, selections: [selection(provider, "acct-1")] };
      if (provider === "minimax-code") config.timezoneId = "Asia/Shanghai";
      expect(validateCheckinConfig(config)).not.toBeNull();
    }
  });

  it("accepts an exact selected account and normalizes it", () => {
    expect(validateCheckinConfig({ enabled: true, selections: [selection("codebuddy-cn", "acct-1")] }))
      .toEqual({ enabled: true, selections: [selection("codebuddy-cn", "acct-1")] });
    expect(validateCheckinConfig({ enabled: false, selections: [] })).toEqual({ enabled: false, selections: [] });
    expect(validateCheckinConfig({ enabled: true, selections: [selection("qoder-cn", "acct-1"), selection("qoder", "acct-2")] }))
      .toEqual({ enabled: true, selections: [selection("qoder-cn", "acct-1"), selection("qoder", "acct-2")] });
  });

  it("rejects unknown providers, duplicate selections, and excess selections", () => {
    expect(validateCheckinConfig({ enabled: true, selections: [selection("unknown-provider", "acct-1")] })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [selection("codebuddy-cn", "acct-1"), selection("codebuddy-cn", "acct-1")] })).toBeNull();
    const hundred = Array.from({ length: 100 }, (_, index) => selection("codebuddy-cn", `acct-${index}`));
    expect(validateCheckinConfig({ enabled: true, selections: hundred })).not.toBeNull();
    const over = [...hundred, selection("codebuddy-cn", "acct-100")];
    expect(validateCheckinConfig({ enabled: true, selections: over })).toBeNull();
  });

  it("rejects unknown fields and malformed shapes", () => {
    expect(validateCheckinConfig({ enabled: true, selections: [], extra: 1 })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [{ ...selection("codebuddy-cn", "acct-1"), extra: 1 }] })).toBeNull();
    expect(validateCheckinConfig(null)).toBeNull();
    expect(validateCheckinConfig([])).toBeNull();
    expect(validateCheckinConfig("enabled")).toBeNull();
    expect(validateCheckinConfig({ enabled: "true", selections: [] })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [] })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [selection("codebuddy-cn", "")] })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [selection("codebuddy-cn", "a".repeat(257))] })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [selection("codebuddy-cn", "acct\u00001")] })).toBeNull();
  });

  it("enforces the MiniMax timezone control", () => {
    expect(validateCheckinConfig({ enabled: true, selections: [selection("minimax-code", "acct-1")] })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [selection("minimax-code", "acct-1")], timezoneId: "Asia/Shanghai" }))
      .toEqual({ enabled: true, selections: [selection("minimax-code", "acct-1")], timezoneId: "Asia/Shanghai" });
    expect(validateCheckinConfig({ enabled: true, selections: [selection("minimax-code", "acct-1")], timezoneId: "Mars/Olympus" })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [selection("codebuddy-cn", "acct-1")], timezoneId: "Mars/Olympus" })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [selection("codebuddy-cn", "acct-1")] })).not.toBeNull();
  });

  it("keeps a missing or malformed stored value disabled", () => {
    expect(currentCheckinConfig({})).toEqual(DISABLED);
    expect(currentCheckinConfig(undefined)).toEqual(DISABLED);
    expect(currentCheckinConfig({ autoCheckin: "nonsense" })).toEqual(DISABLED);
    expect(currentCheckinConfig({ autoCheckin: { enabled: true, selections: [selection("minimax", "acct-1")] } })).toEqual(DISABLED);
    expect(currentCheckinConfig({ autoCheckin: { enabled: true, selections: [selection("codebuddy-cn", "acct-1")] } }))
      .toEqual({ enabled: true, selections: [selection("codebuddy-cn", "acct-1")] });
  });

  it("registers the default-off scoped schema entry", () => {
    expect(DEFAULT_SETTINGS_SCHEMA.autoCheckin).toEqual({ enabled: false, selections: [] });
    expect(SETTINGS_SCHEMA.autoCheckin.type).toBe("object");
    expect(SETTINGS_SCHEMA.autoCheckin.default).toEqual({ enabled: false, selections: [] });
    expect(SETTINGS_SCHEMA.autoCheckin.secret).toBe(false);
    expect(SETTINGS_SCHEMA.autoCheckin.authCritical).toBe(false);
    expect(SETTINGS_SCHEMA.autoCheckin.scoped).toBe(true);
    expect(SETTINGS_SCHEMA.autoCheckin.redactOnGet).toBe(false);
    expect(SETTINGS_SCHEMA.autoCheckin.merge).toBeNull();
    expect(SCOPED_SETTING_KEYS).toContain("autoCheckin");
    expect(SCOPED_SETTING_KEYS).toContain("claudeAutoPing");
    expect(SCOPED_SETTING_KEYS).toContain("codexAutoPing");
  });

  it("validates the schema patch with the one shared check-in validator", () => {
    expect(validateSettingsPatch({})).toEqual([]);
    expect(validateSettingsPatch({ autoCheckin: { enabled: false, selections: [] } })).toEqual([]);
    expect(validateSettingsPatch({ autoCheckin: { enabled: true, selections: [selection("codebuddy-cn", "acct-1")] } })).toEqual([]);
    expect(validateSettingsPatch({ autoCheckin: { enabled: true, selections: [selection("unknown-provider", "acct-1")] } })).toEqual(["autoCheckin"]);
    expect(validateSettingsPatch({ autoCheckin: { enabled: true, selections: [] } })).toEqual(["autoCheckin"]);
    expect(validateSettingsPatch({ autoCheckin: { enabled: true, selections: [], extra: 1 } })).toEqual(["autoCheckin"]);
    expect(validateSettingsPatch({ autoCheckin: "nonsense" })).toEqual(["autoCheckin"]);
  });

  it("refuses a valid autoCheckin body in the generic settings PATCH without writing", async () => {
    const fetchStub = vi.fn(async () => { throw new Error("no outbound request is allowed"); });
    vi.stubGlobal("fetch", fetchStub);
    try {
      const response = await PATCH(new Request("http://localhost/api/settings", {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ autoCheckin: { enabled: true, selections: [selection("codebuddy-cn", "acct-1")] } }),
      }));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: CHECKIN_MESSAGE });
      expect(mocks.updateSettings).not.toHaveBeenCalled();
      expect(fetchStub).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("refuses a malformed autoCheckin body in the generic settings PATCH without writing", async () => {
    const fetchStub = vi.fn(async () => { throw new Error("no outbound request is allowed"); });
    vi.stubGlobal("fetch", fetchStub);
    try {
      const response = await PATCH(new Request("http://localhost/api/settings", {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ autoCheckin: { enabled: true, selections: [selection("unknown-provider", "acct-1")] } }),
      }));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: CHECKIN_MESSAGE });
      expect(mocks.updateSettings).not.toHaveBeenCalled();
      expect(fetchStub).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps the auto-ping refusal message for the old scoped keys", async () => {
    const response = await PATCH(new Request("http://localhost/api/settings", {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ claudeAutoPing: { enabled: true, connections: {} } }),
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: AUTO_PING_MESSAGE });
    expect(mocks.updateSettings).not.toHaveBeenCalled();
  });

  it("leaves ordinary settings writes unchanged", async () => {
    mocks.getSettings.mockResolvedValue({});
    mocks.updateSettings.mockImplementation(async (patch) => patch);
    const response = await PATCH(new Request("http://localhost/api/settings", {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ccFilterNaming: true }),
    }));
    expect(response.status).toBe(200);
    expect(mocks.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ ccFilterNaming: true }));
    mocks.updateSettings.mockReset();
  });
});
