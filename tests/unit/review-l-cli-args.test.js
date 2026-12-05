import fs from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = fs.readFileSync(new URL("../../cli/cli.js", import.meta.url), "utf8");

// validateArgs is the launcher's binding of the real argument module
// (cli/src/cli/launcherArgs.js); run the CLI's own wiring lines against it.
const require = createRequire(import.meta.url);
const wiring = source.match(/^const \{ createLauncherArgs \} = require\([^)]*\);$/m)[0];
const factoryStart = source.indexOf("const launcherArgs = createLauncherArgs(");
const factory = source.slice(factoryStart, source.indexOf("\n\n", factoryStart));

function run(args) {
  const error = vi.fn();
  const context = {
    args, DEFAULT_HOST: "127.0.0.1", resolveListenConfig: () => { throw new Error("not parsed"); },
    process: { exit: (code) => { throw { code }; } }, console: { error },
    require: (id) => {
      if (id !== "./src/cli/launcherArgs") throw new Error(`Unexpected require ${id}`);
      return require("../../cli/src/cli/launcherArgs.js");
    },
  };
  try {
    vm.runInNewContext(`${wiring}\n${factory}\nvalidateArgs(args)`, context);
    return { error, code: 0 };
  } catch (result) {
    if (result?.code !== undefined) return { error, code: result.code };
    throw result;
  }
}

describe("launcher host and port arguments", () => {
  it.each([["--host"], ["--host", "--headless"], ["-H", "--skip-update"], ["--port"], ["-p", "--host"]])
    ("rejects missing value in %j with exit 2", (...args) => {
      const result = run(args);
      expect(result.code).toBe(2);
      expect(result.error).toHaveBeenCalledOnce();
    });

  it.each([["--port", "0"], ["--port", "65536"], ["--port", "12x"], ["-p", "1.5"]])
    ("rejects invalid port in %j with exit 2", (...args) => {
      const result = run(args);
      expect(result.code).toBe(2);
      expect(result.error).toHaveBeenCalledOnce();
    });

  it.each([["--port", "1"], ["-p", "65535"], ["--host", "localhost"]])
    ("accepts valid argument %j", (...args) => {
      const result = run(args);
      expect(result.code).toBe(0);
      expect(result.error).not.toHaveBeenCalled();
    });
});

it("documents launcher headless and admin commands", () => {
  const docs = fs.readFileSync(new URL("../../docs/reference/cli.mdx", import.meta.url), "utf8");
  expect(docs).toContain("--headless");
  expect(docs).toContain("durindoor admin combos get <id>");
});
