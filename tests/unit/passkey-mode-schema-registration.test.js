import { beforeEach, describe, expect, it, vi } from "vitest";

// The settings DB and the operator check are closed: no row may be read or
// written unless a case proves it, and every write attempt shows up as a mock
// call. The password-epoch writer is mocked too, so a passkey-mode body that
// reached the persistence layer would change the epoch and be caught here.
const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  updateSettings: vi.fn(),
  updateSettingsWithPasswordEpoch: vi.fn(),
}));
vi.mock("@/lib/localDb", () => ({
  getSettings: mocks.getSettings,
  updateSettings: mocks.updateSettings,
  updateSettingsWithPasswordEpoch: mocks.updateSettingsWithPasswordEpoch,
  PasswordEpochMismatchError: class PasswordEpochMismatchError extends Error {},
}));
vi.mock("@/lib/network/outboundProxy", () => ({ applyOutboundProxyEnv: vi.fn() }));
vi.mock("open-sse/services/combo.js", () => ({ resetComboRotation: vi.fn(), resetComboScoring: vi.fn() }));
vi.mock("@/lib/settings/settingsPatchAuth", async (importOriginal) => ({
  ...await importOriginal(), canModifySecurityCriticalSettings: vi.fn(async () => true),
}));

import {
  DEFAULT_SETTINGS_SCHEMA,
  SCOPED_SETTING_KEYS,
  SETTINGS_SCHEMA,
  validateSettingsPatch,
} from "../../src/lib/settings/settingsSchema.js";
import { PATCH } from "../../src/app/api/settings/route.js";

/** The only three values the mode may take. */
const MODES = ["off", "on", "only"];

/**
 * Every value the pure validator must refuse: a wrong type, a wrong shape, an
 * unknown mode, a padded mode, and a differently cased mode. No coercion is
 * allowed -- each of these is invalid, not "off".
 */
const REJECTED = [
  null, undefined, true, false, 0, 1, -1, 1.5, NaN,
  [], ["off"], ["on", "only"], {}, { mode: "on" }, { enabled: true }, { mode: "only", extra: 1 },
  "", " ", "\t", "unknown", "enabled", "always", "auto", "passkey", "passkeys",
  "off ", " off", "off\t", "off\n", "off\u0000", "only ", " on",
  "Off", "OFF", "oFF", "On", "ON", "Only", "ONLY", "nOnly",
];

/** The same set, minus the two values JSON cannot carry across the wire. */
const REJECTED_ON_THE_WIRE = REJECTED.filter((value) => value !== undefined && !Number.isNaN(value));

beforeEach(() => {
  mocks.getSettings.mockReset();
  mocks.updateSettings.mockReset();
  mocks.updateSettingsWithPasswordEpoch.mockReset();
});

async function patch(body) {
  return await PATCH(new Request("http://localhost/api/settings", {
    method: "PATCH", headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }));
}

/** No row was read, no row was written, and no password epoch moved. */
function expectNoSettingsTouch() {
  expect(mocks.getSettings).not.toHaveBeenCalled();
  expect(mocks.updateSettings).not.toHaveBeenCalled();
  expect(mocks.updateSettingsWithPasswordEpoch).not.toHaveBeenCalled();
}

describe("passkey mode schema registration (#1072, #2034)", () => {
  it("registers the default-off scoped declaration", () => {
    expect(DEFAULT_SETTINGS_SCHEMA.passkeyMode).toBe("off");
    expect(SETTINGS_SCHEMA.passkeyMode.type).toBe("string");
    expect(SETTINGS_SCHEMA.passkeyMode.default).toBe("off");
    expect(SETTINGS_SCHEMA.passkeyMode.enum).toEqual(MODES);
    expect(SETTINGS_SCHEMA.passkeyMode.secret).toBe(false);
    // The mode decides who may sign in, so the entry carries the auth-critical
    // declaration. The key is scoped as well: the generic settings API refuses
    // it outright, before the auth-critical strip and before any write.
    expect(SETTINGS_SCHEMA.passkeyMode.authCritical).toBe(true);
    expect(SETTINGS_SCHEMA.passkeyMode.scoped).toBe(true);
    expect(SETTINGS_SCHEMA.passkeyMode.redactOnGet).toBe(false);
    expect(SETTINGS_SCHEMA.passkeyMode.merge).toBeNull();
    expect(SCOPED_SETTING_KEYS).toContain("passkeyMode");
  });

  it("accepts exactly the three declared modes", () => {
    expect(validateSettingsPatch({})).toEqual([]);
    for (const mode of MODES) {
      expect(validateSettingsPatch({ passkeyMode: mode })).toEqual([]);
    }
  });

  it("rejects every other mode value without coercing it", () => {
    for (const value of REJECTED) {
      expect(validateSettingsPatch({ passkeyMode: value })).toEqual(["passkeyMode"]);
    }
    // A rejected value is never silently replaced by a mode.
    expect(validateSettingsPatch({ passkeyMode: "bogus" })).not.toEqual([]);
    expect(validateSettingsPatch({ passkeyMode: null })).not.toEqual([]);
  });

  it("refuses every accepted mode payload in the generic settings PATCH", async () => {
    for (const mode of MODES) {
      const response = await patch({ passkeyMode: mode });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: expect.any(String) });
      expectNoSettingsTouch();
    }
  });

  it("refuses every rejected mode payload in the generic settings PATCH", async () => {
    for (const value of REJECTED_ON_THE_WIRE) {
      const response = await patch({ passkeyMode: value });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: expect.any(String) });
      expectNoSettingsTouch();
    }
  });

  it("refuses a mode payload that also carries ordinary settings", async () => {
    const response = await patch({ passkeyMode: "on", ccFilterNaming: true });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: expect.any(String) });
    expectNoSettingsTouch();
  });

  it("keeps the auto-ping and check-in refusals intact", async () => {
    const autoPing = await patch({ claudeAutoPing: { enabled: true, connections: {} } });
    expect(autoPing.status).toBe(400);
    expect(await autoPing.json()).toEqual({
      error: "Auto-ping must be updated through the connection-scoped endpoint",
    });

    const checkin = await patch({ autoCheckin: { enabled: true, selections: [{ provider: "codebuddy-cn", accountId: "acct-1" }] } });
    expect(checkin.status).toBe(400);
    expect(await checkin.json()).toEqual({
      error: "Check-in settings must be updated through the check-in endpoint",
    });
    expectNoSettingsTouch();
  });

  it("leaves ordinary settings writes unchanged", async () => {
    mocks.getSettings.mockResolvedValue({});
    mocks.updateSettings.mockImplementation(async (body) => body);
    const response = await patch({ ccFilterNaming: true });
    expect(response.status).toBe(200);
    expect(mocks.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ ccFilterNaming: true }));
    expect(mocks.updateSettingsWithPasswordEpoch).not.toHaveBeenCalled();
  });
});
