import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The guard must read the flag through the repository's async API. This seam
// exposes only that async entry point, so a regression back to the sync read
// has no callable export left to reach for and the cold-start timing below
// fails instead of silently passing.
const mocks = vi.hoisted(() => ({ getSettings: vi.fn() }));

vi.mock("@/lib/db/repos/settingsRepo.js", () => ({
  getSettings: mocks.getSettings
}));

import {
  DEFAULT_SERVER_HOST,
  resolveServerHost,
  warnIfInferenceServerExposed,
  warnIfNonLoopbackWithoutApiKey
} from "@/lib/startup/nonLoopbackApiKeyGuard.js";

describe("nonLoopbackApiKeyGuard", () => {
  let warnSpy;
  let logSpy;
  const originalHostname = process.env.HOSTNAME;

  beforeEach(() => {
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    mocks.getSettings.mockReset();
    delete process.env.HOSTNAME;
  });

  afterEach(() => {
    warnSpy.mockRestore();
    logSpy.mockRestore();
    if (originalHostname === undefined) delete process.env.HOSTNAME;
    else process.env.HOSTNAME = originalHostname;
  });

  it("resolves the loopback default when HOSTNAME is unset", () => {
    expect(resolveServerHost()).toBe(DEFAULT_SERVER_HOST);
    expect(DEFAULT_SERVER_HOST).toBe("127.0.0.1");
  });

  it("resolves HOSTNAME when the operator sets one", () => {
    process.env.HOSTNAME = "0.0.0.0";
    expect(resolveServerHost()).toBe("0.0.0.0");
  });

  it("warns on a non-loopback bind with requireApiKey off", () => {
    warnIfNonLoopbackWithoutApiKey("test server", "0.0.0.0", false);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).toMatch(/non-loopback host "0\.0\.0\.0"/);
    expect(warnSpy.mock.calls[0][0]).toMatch(/requireApiKey/);
  });

  it("stays silent on loopback binds", () => {
    warnIfNonLoopbackWithoutApiKey("test server", "127.0.0.1", false);
    warnIfNonLoopbackWithoutApiKey("test server", "::1", false);
    warnIfNonLoopbackWithoutApiKey("test server", "localhost", false);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("stays silent on a non-loopback bind once requireApiKey is on", () => {
    warnIfNonLoopbackWithoutApiKey("test server", "192.168.1.5", true);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("warnIfInferenceServerExposed reads the live setting and the bound host", async () => {
    process.env.HOSTNAME = "0.0.0.0";
    mocks.getSettings.mockResolvedValue({ requireApiKey: false });
    await warnIfInferenceServerExposed();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).toMatch(/Dashboard\/API server/);
  });

  it("warnIfInferenceServerExposed stays silent once requireApiKey is on", async () => {
    process.env.HOSTNAME = "0.0.0.0";
    mocks.getSettings.mockResolvedValue({ requireApiKey: true });
    await warnIfInferenceServerExposed();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("warnIfInferenceServerExposed fails open when settings cannot be read", async () => {
    process.env.HOSTNAME = "0.0.0.0";
    mocks.getSettings.mockRejectedValue(new Error("db unavailable"));
    await expect(warnIfInferenceServerExposed()).resolves.toBeUndefined();
    expect(logSpy).toHaveBeenCalledWith("[startup] exposure check skipped: db unavailable");
    expect(warnSpy).not.toHaveBeenCalled();
  });

  // Cold start: the settings store is read while the database adapter is
  // still initializing, so the flag is not available synchronously. The
  // warning must wait for the real async result instead of reading an
  // uninitialized adapter and skipping the exposure check.
  it("warnIfInferenceServerExposed waits for the deferred settings result before warning", async () => {
    process.env.HOSTNAME = "0.0.0.0";
    let releaseSettings;
    mocks.getSettings.mockReturnValue(new Promise((resolve) => { releaseSettings = resolve; }));

    let settled = false;
    const guard = warnIfInferenceServerExposed().then(() => { settled = true; });

    await vi.waitFor(() => expect(mocks.getSettings).toHaveBeenCalledTimes(1));
    expect(settled).toBe(false);
    expect(warnSpy).not.toHaveBeenCalled();
    expect(logSpy).not.toHaveBeenCalled();

    releaseSettings({ requireApiKey: false });
    await guard;

    expect(settled).toBe(true);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).toMatch(/Dashboard\/API server/);
    expect(warnSpy.mock.calls[0][0]).toMatch(/non-loopback host "0\.0\.0\.0"/);
  });

  it("warnIfInferenceServerExposed stays quiet when the deferred result turns requireApiKey on", async () => {
    process.env.HOSTNAME = "0.0.0.0";
    let releaseSettings;
    mocks.getSettings.mockReturnValue(new Promise((resolve) => { releaseSettings = resolve; }));

    const guard = warnIfInferenceServerExposed();
    await vi.waitFor(() => expect(mocks.getSettings).toHaveBeenCalledTimes(1));
    expect(warnSpy).not.toHaveBeenCalled();

    releaseSettings({ requireApiKey: true });
    await guard;

    expect(warnSpy).not.toHaveBeenCalled();
    expect(logSpy).not.toHaveBeenCalled();
  });

  it("warnIfInferenceServerExposed stays quiet on a loopback bind once the deferred result resolves", async () => {
    process.env.HOSTNAME = "127.0.0.1";
    let releaseSettings;
    mocks.getSettings.mockReturnValue(new Promise((resolve) => { releaseSettings = resolve; }));

    const guard = warnIfInferenceServerExposed();
    await vi.waitFor(() => expect(mocks.getSettings).toHaveBeenCalledTimes(1));
    expect(warnSpy).not.toHaveBeenCalled();

    releaseSettings({ requireApiKey: false });
    await guard;

    expect(warnSpy).not.toHaveBeenCalled();
    expect(logSpy).not.toHaveBeenCalled();
  });

  it("warnIfInferenceServerExposed fails open when the deferred settings read rejects", async () => {
    process.env.HOSTNAME = "0.0.0.0";
    let rejectSettings;
    mocks.getSettings.mockReturnValue(new Promise((_, reject) => { rejectSettings = reject; }));

    const guard = warnIfInferenceServerExposed();
    await vi.waitFor(() => expect(mocks.getSettings).toHaveBeenCalledTimes(1));
    expect(logSpy).not.toHaveBeenCalled();

    rejectSettings(new Error("db unavailable"));
    await expect(guard).resolves.toBeUndefined();

    expect(logSpy).toHaveBeenCalledWith("[startup] exposure check skipped: db unavailable");
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
