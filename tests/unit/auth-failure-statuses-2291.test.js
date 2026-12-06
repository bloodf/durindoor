// One module owns the auth-failure status set (#2291).
//
// The set used to be declared three times — in the health probe, in the shared
// provider probe and in the Gemini Web executor — so a status added to one copy
// silently missed the others. This test pins the shared module as the only
// owner and keeps the classification itself (401/403 in, 200/500 out).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AUTH_FAILURE_STATUSES, isAuthFailureStatus } from "../../open-sse/utils/authFailureStatuses.js";

const SOURCE_FILES = [
  "src/lib/providerHealthProbe.js",
  "src/lib/providerProbe.js",
  "open-sse/executors/gemini-web.js",
];

const readSource = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

describe("shared auth failure statuses", () => {
  it("declares exactly 401 and 403", () => {
    expect(AUTH_FAILURE_STATUSES).toBeInstanceOf(Set);
    expect([...AUTH_FAILURE_STATUSES].sort()).toEqual([401, 403]);
  });

  it("treats 401 and 403 as auth failures", () => {
    expect(isAuthFailureStatus(401)).toBe(true);
    expect(isAuthFailureStatus(403)).toBe(true);
  });

  it("does not treat 200 and 500 as auth failures", () => {
    expect(isAuthFailureStatus(200)).toBe(false);
    expect(isAuthFailureStatus(500)).toBe(false);
  });

  it.each(SOURCE_FILES)("%s no longer declares its own status set", (file) => {
    const source = readSource(file);
    expect(source).not.toMatch(/new\s+Set\(\s*\[\s*401\s*,\s*403\s*\]\s*\)/);
  });

  it.each(SOURCE_FILES)("%s imports the shared module", (file) => {
    const source = readSource(file);
    expect(source).toMatch(/from\s+["'][^"']*authFailureStatuses\.js["']/);
  });
});
