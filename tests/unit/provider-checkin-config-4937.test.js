import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  CHECKIN_ACCOUNT_PROVIDERS,
  DISABLED,
  currentCheckinConfig,
  validateCheckinConfig,
} from "../../src/lib/providerCheckin/config.js";
import { supportedProviders } from "../../open-sse/services/providerCheckin/adapters.js";

/**
 * Pure check-in configuration boundary (#2034).
 *
 * The inputs are the ones already qualified in the Auth handoff
 * `d2f5152e4a73f2f4aa0acc325779021185cc7734`: the same account provider ids,
 * account ids and timezones, plus the frozen adapter set already staged in this
 * checkout. Only the pure module is exercised — no settings schema, no route,
 * no startup and no transport is reached.
 */

const selection = (provider, accountId) => ({ provider, accountId });
const configSource = readFileSync(
  fileURLToPath(new URL("../../src/lib/providerCheckin/config.js", import.meta.url)),
  "utf8",
);

describe("pure check-in config boundary (#2034)", () => {
  it("keeps the account-provider set equal to the frozen adapter set", () => {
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

  it("normalizes an exact selection and keeps the selection order", () => {
    expect(validateCheckinConfig({ enabled: true, selections: [selection("codebuddy-cn", "acct-1")] }))
      .toEqual({ enabled: true, selections: [selection("codebuddy-cn", "acct-1")] });
    expect(validateCheckinConfig({ enabled: false, selections: [] })).toEqual({ enabled: false, selections: [] });
    expect(validateCheckinConfig({ enabled: true, selections: [selection("qoder-cn", "acct-1"), selection("qoder", "acct-2")] }))
      .toEqual({ enabled: true, selections: [selection("qoder-cn", "acct-1"), selection("qoder", "acct-2")] });
    // Disabled with stored selections stays disabled and keeps the selections.
    expect(validateCheckinConfig({ enabled: false, selections: [selection("codebuddy-intl", "acct-1")] }))
      .toEqual({ enabled: false, selections: [selection("codebuddy-intl", "acct-1")] });
  });

  it("rejects unknown providers, duplicate selections, and unknown fields", () => {
    expect(validateCheckinConfig({ enabled: true, selections: [selection("unknown-provider", "acct-1")] })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [selection("codebuddy-cn", "acct-1"), selection("codebuddy-cn", "acct-1")] })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [], extra: 1 })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [{ ...selection("codebuddy-cn", "acct-1"), extra: 1 }] })).toBeNull();
  });

  it("rejects malformed shapes and an enabled config without a selection", () => {
    expect(validateCheckinConfig(null)).toBeNull();
    expect(validateCheckinConfig([])).toBeNull();
    expect(validateCheckinConfig("enabled")).toBeNull();
    expect(validateCheckinConfig({ enabled: "true", selections: [] })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [] })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: {} })).toBeNull();
  });

  it("enforces the selection count and the account id limits", () => {
    const hundred = Array.from({ length: 100 }, (_, index) => selection("codebuddy-cn", `acct-${index}`));
    expect(validateCheckinConfig({ enabled: true, selections: hundred })).not.toBeNull();
    const over = [...hundred, selection("codebuddy-cn", "acct-100")];
    expect(validateCheckinConfig({ enabled: true, selections: over })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [selection("codebuddy-cn", "")] })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [selection("codebuddy-cn", "a".repeat(256))] })).not.toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [selection("codebuddy-cn", "a".repeat(257))] })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [selection("codebuddy-cn", "acct\u00001")] })).toBeNull();
  });

  it("enforces the MiniMax timezone control", () => {
    expect(validateCheckinConfig({ enabled: true, selections: [selection("minimax-code", "acct-1")] })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [selection("minimax-code", "acct-1")], timezoneId: "Asia/Shanghai" }))
      .toEqual({ enabled: true, selections: [selection("minimax-code", "acct-1")], timezoneId: "Asia/Shanghai" });
    expect(validateCheckinConfig({ enabled: true, selections: [selection("minimax-code", "acct-1")], timezoneId: "Mars/Olympus" })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [selection("codebuddy-cn", "acct-1")], timezoneId: "Mars/Olympus" })).toBeNull();
    expect(validateCheckinConfig({ enabled: true, selections: [selection("codebuddy-cn", "acct-1")], timezoneId: "Asia/Shanghai" }))
      .toEqual({ enabled: true, selections: [selection("codebuddy-cn", "acct-1")], timezoneId: "Asia/Shanghai" });
    expect(validateCheckinConfig({ enabled: true, selections: [selection("codebuddy-cn", "acct-1")], timezoneId: "" })).toBeNull();
  });

  it("keeps a missing or malformed stored value disabled", () => {
    expect(DISABLED).toEqual({ enabled: false, selections: [] });
    expect(Object.isFrozen(DISABLED)).toBe(true);
    expect(Object.isFrozen(CHECKIN_ACCOUNT_PROVIDERS)).toBe(true);
    expect(currentCheckinConfig({})).toEqual(DISABLED);
    expect(currentCheckinConfig(undefined)).toEqual(DISABLED);
    expect(currentCheckinConfig({ autoCheckin: "nonsense" })).toEqual(DISABLED);
    expect(currentCheckinConfig({ autoCheckin: { enabled: true, selections: [selection("minimax", "acct-1")] } })).toEqual(DISABLED);
    expect(currentCheckinConfig({ autoCheckin: { enabled: true, selections: [selection("codebuddy-cn", "acct-1")] } }))
      .toEqual({ enabled: true, selections: [selection("codebuddy-cn", "acct-1")] });
  });

  it("keeps the module free of provider transports", () => {
    const imports = [...configSource.matchAll(/from\s+["']([^"']+)["']/g)].map((match) => match[1]);
    expect(imports).toEqual(["@/shared/utils/typeChecks.js"]);
    expect(imports.some((specifier) => specifier.includes("providerCheckin"))).toBe(false);
  });
});
