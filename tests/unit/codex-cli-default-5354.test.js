import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const path = (relative) => fileURLToPath(new URL(`../../cli/src/cli/${relative}.js`, import.meta.url));
const paths = Object.fromEntries(["api/client", "utils/input", "utils/display", "utils/modelSelector", "utils/menuHelper", "utils/endpoint", "menus/cliTools"].map((name) => [name, path(name)]));
const mock = {
  getApiKeys: vi.fn(), getAvailableModels: vi.fn(), applyCliToolSettings: vi.fn(),
  prompt: vi.fn(), promptSecret: vi.fn(), pause: vi.fn(), showStatus: vi.fn(),
  clearScreen: vi.fn(), getEndpoint: vi.fn(), showMenuWithBack: vi.fn(),
};
let saved;
let selector;
let cli;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  saved = new Map(Object.values(paths).map((p) => [p, require.cache[p]]));
  const modules = {
    "api/client": mock,
    "utils/input": { ...mock, confirm: vi.fn(), select: vi.fn() },
    "utils/display": mock,
    "utils/menuHelper": mock,
    "utils/endpoint": mock,
  };
  for (const [name, exports] of Object.entries(modules)) {
    const p = paths[name];
    require.cache[p] = { id: p, filename: p, loaded: true, exports };
  }
  delete require.cache[paths["utils/modelSelector"]];
  delete require.cache[paths["menus/cliTools"]];
  selector = require(paths["utils/modelSelector"]);
  const selectSpy = vi.fn(selector.selectModelFromList);
  require.cache[paths["utils/modelSelector"]].exports = { ...selector, selectModelFromList: selectSpy };
  cli = require(paths["menus/cliTools"]);
  mock.getAvailableModels.mockResolvedValue({ success: true, data: { data: [
    { id: "cx/gpt-6.1-sol", owned_by: "cx" },
    { id: "cx/other", owned_by: "cx" },
    { id: "combo/default", owned_by: "combo" },
  ] } });
  mock.getApiKeys.mockResolvedValue({ success: true, data: { keys: [{ name: "test", maskedKey: "***" }] } });
  mock.promptSecret.mockResolvedValue("private-fixture-key");
  mock.getEndpoint.mockResolvedValue({ endpoint: "http://localhost:20128/v1" });
  mock.applyCliToolSettings.mockResolvedValue({ success: true });
  mock.prompt.mockResolvedValue("");
});

afterEach(() => {
  for (const [p, previous] of saved) {
    if (previous) require.cache[p] = previous;
    else delete require.cache[p];
  }
  vi.restoreAllMocks();
});

describe("Codex CLI default", () => {
  it("accepts an available exact default on Enter and preserves manual choices", async () => {
    const options = { excludeCombos: true, defaultModel: "cx/gpt-6.1-sol" };
    expect(await selector.selectModelFromList("Select", "", options)).toBe("cx/gpt-6.1-sol");
    expect(console.log).toHaveBeenCalledWith("Default: cx/gpt-6.1-sol\n");
    mock.prompt.mockResolvedValueOnce("2");
    expect(await selector.selectModelFromList("Select", "", options)).toBe("cx/other");
    mock.prompt.mockResolvedValueOnce("0");
    expect(await selector.selectModelFromList("Select", "", options)).toBeNull();
    mock.prompt.mockResolvedValueOnce("99");
    expect(await selector.selectModelFromList("Select", "", options)).toBeNull();
  });

  it("does not select an unavailable or excluded default", async () => {
    expect(await selector.selectModelFromList("Select", "", { defaultModel: "cx/missing" })).toBeNull();
    expect(await selector.selectModelFromList("Select", "", { excludeCombos: true, defaultModel: "combo/default" })).toBeNull();
  });

  it("keeps the current-value selector behavior without a default", async () => {
    expect(await selector.selectModelFromList("Droid", "cc/current", { excludeCombos: true })).toBeNull();
    expect(console.log).toHaveBeenCalledWith("Current: cc/current\n");
    mock.prompt.mockResolvedValueOnce("2");
    expect(await selector.selectModelFromList("Droid", "cc/current", { excludeCombos: true })).toBe("cx/other");
  });

  it.each([
    ["", "cx/gpt-6.1-sol"], ["2", "cx/other"], ["0", null],
  ])("passes the canonical default through quick setup for input %j", async (input, expected) => {
    mock.prompt.mockResolvedValue(input);
    mock.showMenuWithBack.mockImplementation(async ({ title, items }) => {
      if (title === "🔧 CLI Tools") await items.find((item) => item.label === "Codex CLI").action();
      if (title === "🤖 Codex CLI Settings") await items.find((item) => item.label === "⚡ Quick Setup").action();
    });
    await cli.showCliToolsMenu(20128);
    expect(require(paths["utils/modelSelector"]).selectModelFromList).toHaveBeenCalledWith("Select Codex Model", "", { excludeCombos: true, defaultModel: "cx/gpt-6.1-sol" });
    expect(mock.getEndpoint).toHaveBeenCalledWith(20128);
    expect(mock.promptSecret).toHaveBeenCalledWith("Enter the secret for test (***): ");
    if (expected) expect(mock.applyCliToolSettings).toHaveBeenCalledWith("codex", { baseUrl: "http://localhost:20128/v1", apiKey: "private-fixture-key", model: expected });
    else expect(mock.applyCliToolSettings).not.toHaveBeenCalled();
  });

  it("keeps Droid quick setup on its existing selection flow", async () => {
    mock.prompt.mockResolvedValue("2");
    mock.showMenuWithBack.mockImplementation(async ({ title, items }) => {
      if (title === "🔧 CLI Tools") await items.find((item) => item.label === "Factory Droid").action();
      if (title === "🤖 Factory Droid Settings") await items.find((item) => item.label === "⚡ Quick Setup").action();
    });
    await cli.showCliToolsMenu(20128);
    expect(require(paths["utils/modelSelector"]).selectModelFromList).toHaveBeenCalledWith("Select Droid Model", "cc/claude-sonnet-4-5-20250929", { excludeCombos: true });
    expect(mock.applyCliToolSettings).toHaveBeenCalledWith("droid", { baseUrl: "http://localhost:20128/v1", apiKey: "private-fixture-key", model: "cx/other" });
  });

  it("does not apply an unavailable default in quick setup", async () => {
    mock.getAvailableModels.mockResolvedValue({ success: true, data: { data: [{ id: "cx/other", owned_by: "cx" }] } });
    mock.showMenuWithBack.mockImplementation(async ({ title, items }) => {
      if (title === "🔧 CLI Tools") await items.find((item) => item.label === "Codex CLI").action();
      if (title === "🤖 Codex CLI Settings") await items.find((item) => item.label === "⚡ Quick Setup").action();
    });
    await cli.showCliToolsMenu(20128);
    expect(mock.applyCliToolSettings).not.toHaveBeenCalled();
  });
});
