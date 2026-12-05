import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const { createLauncherArgs } = require("../../cli/src/cli/launcherArgs.js");
const { DEFAULT_CLI_HOST, resolveListenConfig } = require("../../src/lib/startup/listenConfig.cjs");

class Exit extends Error {
  constructor(code) {
    super(`exit ${code}`);
    this.code = code;
  }
}

function build(overrides = {}) {
  const exit = vi.fn((code) => { throw new Exit(code); });
  const error = vi.fn();
  return {
    exit,
    error,
    ...createLauncherArgs({ defaultHost: DEFAULT_CLI_HOST, resolveListenConfig, exit, error, ...overrides }),
  };
}

const parse = (args, options = {}) => build().parseArgs(args, { env: {}, isTTY: true, ...options });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("validateArgs", () => {
  it.each(["--port", "-p", "--host", "-H"].flatMap((flag) => [
    [flag, []], [flag, [""]], [flag, ["--headless"]],
  ]))("exits 2 when %s is followed by %j", (flag, rest) => {
    const cli = build();
    expect(() => cli.validateArgs([flag, ...rest])).toThrow(Exit);
    expect(cli.exit.mock.calls).toEqual([[2]]);
    expect(cli.error.mock.calls).toEqual([[`Error: ${flag} requires a value.`]]);
  });

  it.each(["--port", "-p"].flatMap((flag) => ["0", "65536", "12x", "1.5", "-1", " 80"].map((value) => [flag, value])))(
    "exits 2 for %s %j",
    (flag, value) => {
      const cli = build();
      expect(() => cli.validateArgs([flag, value])).toThrow(Exit);
      expect(cli.exit.mock.calls).toEqual([[2]]);
      expect(cli.error.mock.calls).toEqual([[`Error: ${flag} must be an integer from 1 to 65535.`]]);
    },
  );

  it.each([
    [[]],
    [["--port", "1"]],
    [["-p", "65535", "--host", "localhost"]],
    // Only a "--" prefix reads as a missing value; a consumed value is not revalidated.
    [["--host", "-p"]],
    [["--unknown", "--headless"]],
  ])("accepts %j", (args) => {
    const cli = build();
    cli.validateArgs(args);
    expect(cli.exit).not.toHaveBeenCalled();
    expect(cli.error).not.toHaveBeenCalled();
  });

  it("looks up process.exit and console.error at call time by default", () => {
    const { validateArgs } = createLauncherArgs({ defaultHost: DEFAULT_CLI_HOST, resolveListenConfig });
    // Spies installed after creation only see calls if the ports are not snapshots.
    const exit = vi.spyOn(process, "exit").mockImplementation((code) => { throw new Exit(code); });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => validateArgs(["--port"])).toThrow(Exit);
    expect(exit.mock.calls).toEqual([[2]]);
    expect(exit.mock.contexts[0]).toBe(process);
    expect(error.mock.calls).toEqual([["Error: --port requires a value."]]);
    expect(error.mock.contexts[0]).toBe(console);
  });
});

describe("hasFlag", () => {
  const { hasFlag } = build();

  it("matches the long or short form", () => {
    expect(hasFlag(["--log", "--help"], "--help", "-h")).toBe(true);
    expect(hasFlag(["-v"], "--version", "-v")).toBe(true);
    expect(hasFlag(["--log"], "--help", "-h")).toBe(false);
  });

  it.each(["--port", "-p", "--host", "-H"])("ignores a flag consumed as the value of %s", (valueFlag) => {
    expect(hasFlag([valueFlag, "-h"], "--help", "-h")).toBe(false);
    expect(hasFlag([valueFlag, "-h", "--help"], "--help", "-h")).toBe(true);
  });
});

describe("parseArgs", () => {
  const defaults = {
    port: 20128, host: DEFAULT_CLI_HOST, noBrowser: false, skipUpdate: false,
    showLog: false, trayMode: false, headless: false, foreground: false,
  };

  it("returns the launcher defaults", () => {
    expect(parse([])).toEqual(defaults);
  });

  it.each([
    [["--port", "3000", "--host", "::1", "--no-browser", "--log", "--skip-update", "--tray"]],
    [["-p", "3000", "-H", "::1", "-n", "-l", "--skip-update", "-t"]],
  ])("reads every option from %j", (args) => {
    expect(parse(args)).toEqual({
      ...defaults, port: 3000, host: "::1", noBrowser: true, showLog: true, skipUpdate: true, trayMode: true,
    });
  });

  it("does not read a consumed host value as a flag", () => {
    expect(parse(["--host", "-n"])).toEqual({ ...defaults, host: "-n" });
  });

  it("takes PORT from env unless --port is given, and never HOSTNAME over the CLI default", () => {
    const env = { PORT: "4100", HOSTNAME: "machine-name" };
    expect(parse([], { env })).toMatchObject({ port: 4100, host: DEFAULT_CLI_HOST });
    expect(parse(["--port", "4200"], { env })).toMatchObject({ port: 4200 });
    expect(parse(["--host", ""], { env })).toMatchObject({ host: DEFAULT_CLI_HOST });
  });

  it("passes the bound resolver an empty argv and returns its normalized values", () => {
    const resolver = vi.fn(() => ({ port: 1234, host: "resolved" }));
    const { parseArgs } = build({ defaultHost: "bound-default", resolveListenConfig: resolver });
    const env = {};
    expect(parseArgs(["--port", "80"], { env, isTTY: true })).toMatchObject({ port: 1234, host: "resolved" });
    expect(resolver.mock.calls).toEqual([[{ argv: [], env, port: 80, host: "bound-default" }]]);
    expect(resolver.mock.calls[0][0].env).toBe(env);
  });

  it.each([[["--port", "0"], {}], [[], { PORT: "nope" }]])("throws for args %j with env %j", (args, env) => {
    expect(() => parse(args, { env })).toThrow("Invalid server port");
  });

  it.each([
    [["--foreground", "--tray"]],
    [["-t", "--foreground"]],
    [["--headless", "--tray", "--foreground"]],
  ])("refuses %j", (args) => {
    expect(() => parse(args)).toThrow("--foreground cannot be combined with --tray");
  });

  it("makes foreground headless with logs", () => {
    expect(parse(["--foreground", "--skip-update"], { isTTY: false })).toMatchObject({
      foreground: true, headless: true, showLog: true, noBrowser: true, trayMode: false,
    });
  });

  it.each([
    [["--headless", "--tray"]],
    [["--tray", "--headless"]],
    [["--headless", "--skip-update"]],
  ])("lets headless win for %j", (args) => {
    expect(parse(args, { isTTY: false })).toMatchObject({ headless: true, trayMode: false, noBrowser: true });
  });

  it.each([
    [["--skip-update"], false, true],
    [["--skip-update"], undefined, true],
    [["--skip-update"], true, false],
    [[], false, false],
  ])("falls back to tray for %j with isTTY=%s: %s", (args, isTTY, trayMode) => {
    // `isTTY: undefined` takes the live default, so pin the stream for this case.
    const original = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
    Object.defineProperty(process.stdin, "isTTY", { configurable: true, value: undefined });
    try {
      expect(parse(args, { isTTY }).trayMode).toBe(trayMode);
    } finally {
      if (original) Object.defineProperty(process.stdin, "isTTY", original);
      else delete process.stdin.isTTY;
    }
  });

  it("reads live process.env and stdin.isTTY when options are omitted", () => {
    const { parseArgs } = build();
    const original = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
    try {
      vi.stubEnv("PORT", "4300");
      Object.defineProperty(process.stdin, "isTTY", { configurable: true, value: true });
      expect(parseArgs(["--skip-update"])).toMatchObject({ port: 4300, trayMode: false });
      vi.stubEnv("PORT", "4400");
      Object.defineProperty(process.stdin, "isTTY", { configurable: true, value: false });
      expect(parseArgs(["--skip-update"])).toMatchObject({ port: 4400, trayMode: true });
    } finally {
      if (original) Object.defineProperty(process.stdin, "isTTY", original);
      else delete process.stdin.isTTY;
    }
  });
});

describe("compareVersions", () => {
  const { compareVersions } = build();

  it.each([
    ["4.11.0", "4.11.0", 0],
    ["4.11.1", "4.11.0", 1],
    ["4.9.0", "4.11.0", -1],
    ["5.0.0", "4.99.99", 1],
    ["1.2.3.9", "1.2.3.1", 0],
    // Non-numeric and missing parts compare as neither greater nor smaller.
    ["1.2.3-beta", "1.2.3", 0],
    ["1.2", "1.2.5", 0],
  ])("compares %s with %s as %i", (a, b, expected) => {
    expect(compareVersions(a, b)).toBe(expected);
  });
});
