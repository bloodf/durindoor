// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseTOML } from "confbox";
import { DELETE, GET, POST } from "@/app/api/cli-tools/deepseek-tui-settings/route.js";
import DeepSeekTuiToolCard from "@/app/(dashboard)/dashboard/cli-tools/components/DeepSeekTuiToolCard.js";

const boundary = vi.hoisted(() => ({ content: "", exists: true, readError: null, writes: vi.fn(), exec: vi.fn() }));
vi.mock("fs/promises", () => ({ default: {
  readFile: vi.fn(async () => {
    if (boundary.readError) throw boundary.readError;
    if (!boundary.exists) throw Object.assign(new Error("absent"), { code: "ENOENT" });
    return boundary.content;
  }),
  access: vi.fn(async () => { if (!boundary.exists) throw new Error("absent"); }),
  mkdir: vi.fn(),
} }));
vi.mock("os", () => ({ default: { homedir: () => "/inert-deepseek-home", platform: () => "linux" } }));
vi.mock("child_process", () => {
  const exec = (...args) => { boundary.exec(...args); args.at(-1)(new Error("not installed")); };
  return { exec, default: { exec } };
});
vi.mock("@/lib/cliTools/readExistingConfig", () => ({
  writeConfigAtomic: (...args) => {
    boundary.writes(...args);
    boundary.content = args[1];
    boundary.exists = true;
  },
}));
vi.mock("next/server", () => ({
  NextResponse: { json: (data, init = {}) => ({ status: init.status ?? 200, json: async () => data }) },
}));
vi.mock("@/shared/utils/modelAliases", () => ({ loadModelAliases: (set) => set({}) }));
vi.mock("@/shared/components", () => ({ ModelSelectModal: () => null, ManualConfigModal: () => null }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/cli-tools/components/BaseUrlSelect", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect", () => ({ default: () => null }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const apply = (body = {}) => POST({ json: async () => ({
  baseUrl: "http://127.0.0.1:20128", model: 'deepseek/model-"quoted"', ...body,
}) });
let root, host;
beforeEach(() => {
  boundary.content = "";
  boundary.exists = true;
  boundary.readError = null;
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network forbidden"); }));
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove(); root = null; host = null;
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});
async function renderStatus(status) {
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(React.createElement(DeepSeekTuiToolCard, {
    tool: { name: "DeepSeek TUI", description: "" }, isExpanded: true,
    initialStatus: status, onToggle: () => {}, apiKeys: [], activeProviders: [],
  })));
}

describe("DeepSeek canonical nested TOML settings", () => {
  it("applies then GETs the gateway, preserves original secrets and unrelated TOML, and renders the actual card", async () => {
    boundary.content = `provider = "deepseek"
[ui]
theme = "dark"
[providers.other]
token = "other-private-token"
[providers.openai]
api_key = "original-private-key"
timeout = 42
`;
    expect((await apply()).status).toBe(200);
    expect(boundary.writes).toHaveBeenCalledExactlyOnceWith("/inert-deepseek-home/.deepseek/config.toml", boundary.content, "utf-8");
    const stored = parseTOML(boundary.content);
    expect(stored).toEqual({
      provider: "openai", ui: { theme: "dark" },
      providers: { other: { token: "other-private-token" }, openai: {
        api_key: "original-private-key", timeout: 42,
        base_url: "http://127.0.0.1:20128/v1", model: 'deepseek/model-"quoted"',
      } },
    });
    const response = await GET();
    expect(response.status).toBe(200);
    const status = await response.json();
    expect(status).toMatchObject({ installed: true, has9Router: true, settings: {
      providers: { openai: { api_key: "[REDACTED]" }, other: { token: "[REDACTED]" } },
    } });
    expect(JSON.stringify(status)).not.toContain("original-private-key");
    expect(JSON.stringify(status)).not.toContain("other-private-token");
    expect(parseTOML(boundary.content)).toEqual(stored);
    await renderStatus(status);
    expect(host.textContent).toContain("Connected");
    expect(host.textContent).toContain("http://127.0.0.1:20128/v1");
    expect(host.querySelector('input[aria-label="Model ID"]').value).toBe(stored.providers.openai.model);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['provider = "openai"\n', "Not configured", ""],
    ['provider = "openai"\n[providers.openai]\nbase_url = "https://api.example/v1"\nmodel = "external"\n', "Other", "external"],
    ['provider = "deepseek"\n[providers.openai]\nbase_url = "https://api.example/v1"\n', "Other", ""],
    ['provider = "openai"\n["providers.openai"]\nbase_url = "http://localhost:20128/v1"\n', "Not configured", ""],
  ])("does not classify non-gateway or absent nested configuration as local: %s", async (content, badge, model) => {
    boundary.content = content;
    const status = await (await GET()).json();
    expect(status.has9Router).toBe(false);
    await renderStatus(status);
    expect(host.textContent).toContain(badge);
    expect(host.querySelector('input[aria-label="Model ID"]').value).toBe(model);
    expect(boundary.writes).not.toHaveBeenCalled();
  });

  it("reports absent installation without process execution or writes beyond the inert boundary", async () => {
    boundary.exists = false;
    expect(await (await GET()).json()).toMatchObject({ installed: false, settings: null });
    expect(boundary.exec).toHaveBeenCalledTimes(1);
    expect(boundary.writes).not.toHaveBeenCalled();
  });

  it("refuses malformed TOML on GET and Apply without overwriting it", async () => {
    boundary.content = "provider = = broken\n";
    expect((await GET()).status).toBe(500);
    expect((await apply()).status).toBe(500);
    expect(boundary.content).toBe("provider = = broken\n");
    expect(boundary.writes).not.toHaveBeenCalled();
  });

  it.each([{ baseUrl: "" }, { model: "" }, { apiKey: "bad\nkey" }, { baseUrl: "http://localhost\n" }])("preserves validation and no-write guards: %j", async (body) => {
    expect((await apply(body)).status).toBe(400);
    expect(boundary.writes).not.toHaveBeenCalled();
  });

  describe("Reset switches only the active provider and preserves all other data", () => {
    const original = `provider = "openai"
top_level = "keep-me"
[ui]
theme = "dark"
[ui.nested]
depth = 2
[providers.other]
token = "other-private-token"
[providers.openai]
api_key = "original-private-key"
base_url = "http://127.0.0.1:20128/v1"
model = "deepseek/custom-model"
custom_key = "custom-openai-value"
`;
    const expected = {
      provider: "deepseek", top_level: "keep-me", ui: { theme: "dark", nested: { depth: 2 } },
      providers: {
        other: { token: "other-private-token" },
        openai: {
          api_key: "original-private-key", base_url: "http://127.0.0.1:20128/v1",
          model: "deepseek/custom-model", custom_key: "custom-openai-value",
        },
      },
    };

    it("keeps unrelated top-level values, nested tables, secrets and providers.openai keys, repeatedly", async () => {
      boundary.content = original;
      expect((await (await GET()).json()).has9Router).toBe(true);
      const first = await DELETE();
      expect(first.status).toBe(200);
      expect((await first.json()).success).toBe(true);
      expect(boundary.writes).toHaveBeenCalledExactlyOnceWith("/inert-deepseek-home/.deepseek/config.toml", boundary.content, "utf-8");
      expect(parseTOML(boundary.content)).toEqual(expected);
      expect((await (await GET()).json()).has9Router).toBe(false);

      const afterFirst = boundary.content;
      expect((await DELETE()).status).toBe(200);
      expect(boundary.writes).toHaveBeenCalledTimes(2);
      expect(parseTOML(boundary.content)).toEqual(expected);
      expect(parseTOML(boundary.content)).toEqual(parseTOML(afterFirst));
      expect(fetch).not.toHaveBeenCalled();
    });

    it("is an idempotent success without any write when the config is absent", async () => {
      boundary.exists = false;
      for (let i = 0; i < 2; i += 1) {
        const response = await DELETE();
        expect(response.status).toBe(200);
        expect((await response.json()).success).toBe(true);
      }
      expect(boundary.writes).not.toHaveBeenCalled();
      expect(boundary.exists).toBe(false);
    });

    it("fails before any write on malformed TOML", async () => {
      boundary.content = "provider = = broken\n";
      const response = await DELETE();
      expect(response.status).toBe(500);
      expect((await response.json()).success).toBeUndefined();
      expect(boundary.content).toBe("provider = = broken\n");
      expect(boundary.writes).not.toHaveBeenCalled();
    });

    it.each(["EACCES", "EIO"])("fails before any write on %s instead of treating it as absence", async (code) => {
      boundary.content = original;
      boundary.readError = Object.assign(new Error(code), { code });
      const response = await DELETE();
      expect(response.status).toBe(500);
      expect((await response.json()).success).toBeUndefined();
      expect(boundary.content).toBe(original);
      expect(boundary.writes).not.toHaveBeenCalled();
    });
  });
});
