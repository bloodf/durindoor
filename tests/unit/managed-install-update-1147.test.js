import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";

const mocks = vi.hoisted(() => ({
  killAppProcesses: vi.fn(),
  spawnUpdaterAndExit: vi.fn(),
  registryGet: vi.fn(),
}));

vi.mock("https", () => ({ default: { get: mocks.registryGet } }));
vi.mock("@/lib/appUpdater", () => ({
  killAppProcesses: mocks.killAppProcesses,
  spawnUpdaterAndExit: mocks.spawnUpdaterAndExit,
}));

const { POST } = await import("../../src/app/api/version/update/route.js");

/** A request stand-in whose body reader is observable. */
const requestWith = (body) => ({ json: vi.fn(async () => body) });

/** Answer the registry lookup with `payload`, without any network. */
function answerRegistry(payload) {
  mocks.registryGet.mockImplementation((_url, _options, callback) => {
    const req = new EventEmitter();
    req.destroy = vi.fn();
    queueMicrotask(() => {
      const response = new EventEmitter();
      callback(response);
      response.emit("data", JSON.stringify(payload));
      response.emit("end");
    });
    return req;
  });
}

function expectNoUpdaterEffects() {
  expect(mocks.registryGet).not.toHaveBeenCalled();
  expect(mocks.killAppProcesses).not.toHaveBeenCalled();
  expect(mocks.spawnUpdaterAndExit).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NODE_ENV", "production");
  answerRegistry({ version: "4.5.6" });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe.each([
  ["unset", undefined],
  ["empty", ""],
  ["npm", "npm"],
])("npm install (DURINDOOR_INSTALL_METHOD %s)", (_label, method) => {
  beforeEach(() => {
    vi.stubEnv("DURINDOOR_INSTALL_METHOD", method);
  });

  it("cleans up, then spawns the updater pinned to the explicit version", async () => {
    const res = await POST(requestWith({ version: "v2.3.4" }));

    expect(res.status).toBe(200);
    expect((await res.json()).version).toBe("2.3.4");
    expect(mocks.registryGet).not.toHaveBeenCalled();
    expect(mocks.spawnUpdaterAndExit).toHaveBeenCalledExactlyOnceWith("durindoor@2.3.4");
    expect(mocks.killAppProcesses).toHaveBeenCalledBefore(mocks.spawnUpdaterAndExit);
  });

  it("pins the version resolved from the registry when none is given", async () => {
    const res = await POST(requestWith({}));

    expect(res.status).toBe(200);
    expect(mocks.registryGet).toHaveBeenCalledOnce();
    expect(mocks.spawnUpdaterAndExit).toHaveBeenCalledExactlyOnceWith("durindoor@4.5.6");
  });

  it("rejects a malformed version before registry, cleanup or spawn", async () => {
    const res = await POST(requestWith({ version: "1.0.0 --registry=http://evil" }));

    expect(res.status).toBe(400);
    expectNoUpdaterEffects();
  });

  it("spawns nothing when the registry gives no version", async () => {
    answerRegistry({});

    const res = await POST(requestWith({}));

    expect(res.status).toBe(502);
    expect(mocks.killAppProcesses).not.toHaveBeenCalled();
    expect(mocks.spawnUpdaterAndExit).not.toHaveBeenCalled();
  });

  it("spawns nothing when process cleanup fails", async () => {
    mocks.killAppProcesses.mockRejectedValue(new Error("pid not owned"));

    const res = await POST(requestWith({ version: "2.3.4" }));

    expect(res.status).toBe(500);
    expect(mocks.spawnUpdaterAndExit).not.toHaveBeenCalled();
  });
});

describe.each([
  ["nix", "nix"],
  ["unknown", "homebrew"],
  ["differently cased npm", "NPM"],
  ["padded npm", " npm "],
  ["blank", " "],
])("managed install (DURINDOOR_INSTALL_METHOD %s)", (_label, method) => {
  beforeEach(() => {
    vi.stubEnv("DURINDOOR_INSTALL_METHOD", method);
  });

  it.each([
    ["an explicit version", { version: "2.3.4" }],
    ["no version", {}],
    ["a malformed version", { version: "latest && curl x" }],
  ])("returns 403 for %s without reading the body or updating", async (_case, body) => {
    const request = requestWith(body);

    const res = await POST(request);

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      success: false,
      message: expect.stringContaining("not managed by npm"),
    });
    expect(request.json).not.toHaveBeenCalled();
    expectNoUpdaterEffects();
  });

  it("reports the managed install even outside production", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const request = requestWith({ version: "2.3.4" });

    const res = await POST(request);

    expect(res.status).toBe(403);
    expect((await res.json()).message).toContain("not managed by npm");
    expect(request.json).not.toHaveBeenCalled();
    expectNoUpdaterEffects();
  });
});
