import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const modulePath = require.resolve("../../cli/src/cli/launcherSpinner.js");
const { createSpinner } = require(modulePath);

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const RESET = "\r\x1b[K";

// Fake terminal and timers that record every effect in one ordered log.
function fakeEffects({ isTTY = true } = {}) {
  const log = [];
  const timers = [];
  const stdout = { isTTY, write: (chunk) => log.push(["write", chunk]) };
  const setInterval = (callback, ms) => {
    const handle = { callback, ms };
    timers.push(handle);
    log.push(["setInterval", ms]);
    return handle;
  };
  const clearInterval = (handle) => log.push(["clearInterval", timers.indexOf(handle)]);
  const writes = () => log.filter(([kind]) => kind === "write").map(([, chunk]) => chunk);
  return { log, timers, writes, ports: { stdout, setInterval, clearInterval } };
}

// Runs the real module file in an isolated realm, so its default globals and
// console output are fakes without patching this process.
function loadInSandbox(effects) {
  const sandbox = {
    module: { exports: {} },
    process: { stdout: effects.ports.stdout },
    setInterval: effects.ports.setInterval,
    clearInterval: effects.ports.clearInterval,
    console: { log: (...args) => effects.log.push(["log", ...args]) },
  };
  vm.runInNewContext(readFileSync(modulePath, "utf8"), sandbox, { filename: modulePath });
  return { sandbox, createSpinner: sandbox.module.exports.createSpinner };
}

describe("launcher spinner module", () => {
  it("exports only createSpinner and returns the four spinner methods", () => {
    expect(Object.keys(require(modulePath))).toEqual(["createSpinner"]);
    const effects = fakeEffects({ isTTY: false });
    const spinner = createSpinner("work", effects.ports);
    expect(Object.keys(spinner)).toEqual(["start", "stop", "succeed", "fail"]);
    expect(effects.log).toEqual([]);
  });

  it("writes nothing and starts no timer without a TTY", () => {
    const effects = fakeEffects({ isTTY: false });
    const spinner = createSpinner("work", effects.ports);
    expect(spinner.start()).toBe(spinner);
    expect(spinner.stop()).toBeUndefined();
    expect(effects.log).toEqual([]);
  });

  it("draws the first frame at once, then cycles every 80 ms and wraps", () => {
    const effects = fakeEffects();
    const spinner = createSpinner("Checking for updates...", effects.ports);
    expect(spinner.start()).toBe(spinner);
    expect(effects.log).toEqual([
      ["write", `\r${FRAMES[0]} Checking for updates...`],
      ["setInterval", 80],
    ]);
    for (let tick = 0; tick < FRAMES.length + 2; tick++) effects.timers[0].callback();
    const redraws = [...FRAMES, FRAMES[0], FRAMES[1]];
    expect(effects.writes().slice(1)).toEqual(redraws.map((frame) => `\r${frame} Checking for updates...`));
  });

  it("clears its timer once and resets the cursor on every TTY stop", () => {
    const effects = fakeEffects();
    const spinner = createSpinner("work", effects.ports).start();
    effects.log.length = 0;
    spinner.stop();
    spinner.stop();
    expect(effects.log).toEqual([["clearInterval", 0], ["write", RESET], ["write", RESET]]);
  });

  it("resets the cursor without clearing a timer when never started", () => {
    const effects = fakeEffects();
    createSpinner("work", effects.ports).stop();
    expect(effects.log).toEqual([["write", RESET]]);
  });

  it("restarts with the first frame and keeps its frame position", () => {
    const effects = fakeEffects();
    const spinner = createSpinner("work", effects.ports).start();
    effects.timers[0].callback();
    effects.timers[0].callback();
    spinner.stop();
    effects.log.length = 0;
    spinner.start();
    effects.timers[1].callback();
    expect(effects.writes()).toEqual([`\r${FRAMES[0]} work`, `\r${FRAMES[2]} work`]);
  });

  it("keeps frame and timer state separate between spinners", () => {
    const effects = fakeEffects();
    const first = createSpinner("first", effects.ports).start();
    createSpinner("second", effects.ports).start();
    effects.timers[0].callback();
    effects.timers[0].callback();
    effects.log.length = 0;
    effects.timers[1].callback();
    first.stop();
    expect(effects.log).toEqual([
      ["write", `\r${FRAMES[0]} second`],
      ["clearInterval", 0],
      ["write", RESET],
    ]);
  });

  it("reads isTTY at call time and still clears the timer if the TTY goes away", () => {
    const effects = fakeEffects({ isTTY: false });
    const spinner = createSpinner("work", effects.ports);
    effects.ports.stdout.isTTY = true;
    spinner.start();
    effects.ports.stdout.isTTY = false;
    effects.log.length = 0;
    spinner.stop();
    expect(effects.log).toEqual([["clearInterval", 0]]);
  });

  it("propagates terminal write errors without starting a timer", () => {
    const effects = fakeEffects();
    const failure = new Error("EPIPE");
    effects.ports.stdout.write = () => { throw failure; };
    expect(() => createSpinner("work", effects.ports).start()).toThrow(failure);
    expect(effects.timers).toEqual([]);
  });

  it.each([
    ["succeed", "✅ Updated to 1.2.3"],
    ["fail", "❌ Updated to 1.2.3"],
  ])("%s stops first, then logs the exact message", (method, line) => {
    const effects = fakeEffects();
    const spinner = loadInSandbox(effects).createSpinner("work").start();
    effects.log.length = 0;
    expect(spinner[method]("Updated to 1.2.3")).toBeUndefined();
    expect(effects.log).toEqual([["clearInterval", 0], ["write", RESET], ["log", line]]);
  });

  it.each([
    ["succeed", "✅ done"],
    ["fail", "❌ done"],
  ])("%s still logs without a TTY", (method, line) => {
    const effects = fakeEffects({ isTTY: false });
    loadInSandbox(effects).createSpinner("work").start()[method]("done");
    expect(effects.log).toEqual([["log", line]]);
  });

  it("uses the process and timer globals for one-argument callers, looked up at use time", () => {
    const initial = fakeEffects();
    const replacement = fakeEffects();
    const { sandbox, createSpinner: create } = loadInSandbox(initial);
    const spinner = create("work");
    sandbox.process.stdout = replacement.ports.stdout;
    sandbox.setInterval = replacement.ports.setInterval;
    sandbox.clearInterval = replacement.ports.clearInterval;
    spinner.start();
    spinner.stop();
    expect(initial.log).toEqual([]);
    expect(replacement.log).toEqual([
      ["write", `\r${FRAMES[0]} work`],
      ["setInterval", 80],
      ["clearInterval", 0],
      ["write", RESET],
    ]);
  });

  it("falls back to the global timers when only stdout is supplied", () => {
    const globals = fakeEffects();
    const terminal = fakeEffects();
    const { createSpinner: create } = loadInSandbox(globals);
    create("work", { stdout: terminal.ports.stdout }).start().stop();
    expect(globals.log).toEqual([["setInterval", 80], ["clearInterval", 0]]);
    expect(terminal.writes()).toEqual([`\r${FRAMES[0]} work`, RESET]);
  });
});
