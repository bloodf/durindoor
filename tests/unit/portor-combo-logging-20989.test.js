import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/localDb", () => ({ getComboByName: vi.fn() }));
vi.mock("@/lib/usageDb.js", () => ({}));
import { getComboByName } from "@/lib/localDb";
import { getComboRoutingPolicy, mergeComboRouting } from "../../open-sse/services/comboRoutingPolicy.js";
import { buildRequestDetail } from "../../open-sse/handlers/chatCore/requestDetail.js";

describe("combo payload logging", () => {
  it("resolves strict opt-out and preserves it across nested combos", async () => {
    getComboByName.mockResolvedValue({ id: "outer", name: "outer", noLog: true });
    const outer = await getComboRoutingPolicy("outer", { getComboByName });
    expect(outer.noLog).toBe(true);
    expect(mergeComboRouting(outer, { id: "inner", noLog: false }).noLog).toBe(true);
    expect(mergeComboRouting({ id: "outer", noLog: false }, { id: "inner", noLog: true }).noLog).toBe(true);
    getComboByName.mockResolvedValue({ id: "other", name: "other", noLog: "true" });
    expect((await getComboRoutingPolicy("other", { getComboByName })).noLog).toBe(false);
  });

  it("removes payloads after overrides while retaining usage metadata", () => {
    const base = { provider: "test", model: "model", comboNoLog: true, tokens: { prompt_tokens: 3 }, request: { secret: 1 }, providerRequest: "secret", providerResponse: "secret", response: { content: "secret" } };
    const detail = buildRequestDetail(base, { response: { content: "override secret" }, endpoint: "/v1/chat" });
    expect(detail).toMatchObject({ provider: "test", model: "model", tokens: { prompt_tokens: 3 }, endpoint: "/v1/chat", request: null, providerRequest: null, providerResponse: null, response: {} });
    expect(buildRequestDetail({ ...base, comboNoLog: false }).request).toEqual({ secret: 1 });
  });
});

it("passes the opt-out into every request-detail construction site", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");

  // Why the retarget: chatCore.js used to construct all three dispatch-stage
  // request details inline. Those stages were extracted into
  // chatCore/providerDispatch.js (2 sites) and chatCore/upstreamFailure.js
  // (1 site), so the core module now constructs none, while streaming (3),
  // sseToJson (3) and nonStreaming (1) are unchanged. Same 10 construction
  // sites in total — only relocated — so chatCore.js expects 0 instead of 3
  // and the two extracted stage modules carry the count that moved.
  const sites = [
    ["../../open-sse/handlers/chatCore.js", 0],
    ["../../open-sse/handlers/chatCore/providerDispatch.js", 2],
    ["../../open-sse/handlers/chatCore/upstreamFailure.js", 1],
    ["../../open-sse/handlers/chatCore/streamingHandler.js", 3],
    ["../../open-sse/handlers/chatCore/sseToJsonHandler.js", 3],
    ["../../open-sse/handlers/chatCore/nonStreamingHandler.js", 1],
  ];
  for (const [file, count] of sites) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    // `.match` yields null at zero hits, which chatCore.js legitimately is now.
    expect(source.match(/saveRequestDetail\(buildRequestDetail\(\{/g) ?? []).toHaveLength(count);
    expect(source.match(/saveRequestDetail\(buildRequestDetail\(\{\s*comboNoLog,/g) ?? []).toHaveLength(count);
  }

  // Guard: scan the core module and every stage module for buildRequestDetail
  // call sites (definition excluded), so a newly introduced construction site
  // that is not listed above fails here instead of silently skipping the
  // opt-out assertions. Every discovered site must also pass comboNoLog as the
  // first property, whether or not it is wrapped in saveRequestDetail.
  const coreUrl = new URL("../../open-sse/handlers/chatCore.js", import.meta.url);
  const stageDirUrl = new URL("../../open-sse/handlers/chatCore/", import.meta.url);
  const modules = [["chatCore.js", coreUrl]];
  for (const name of readdirSync(stageDirUrl).filter(entry => entry.endsWith(".js")).sort()) {
    modules.push([`chatCore/${name}`, new URL(`../../open-sse/handlers/chatCore/${name}`, import.meta.url)]);
  }

  const discovered = {};
  for (const [label, url] of modules) {
    const source = readFileSync(url, "utf8");
    const calls = (source.match(/\bbuildRequestDetail\s*\(/g) ?? []).length;
    const definitions = (source.match(/\bfunction\s+buildRequestDetail\s*\(/g) ?? []).length;
    const constructed = source.match(/\bbuildRequestDetail\s*\(\s*\{/g) ?? [];
    const withOptOut = source.match(/\bbuildRequestDetail\s*\(\s*\{\s*comboNoLog,/g) ?? [];
    // Every construction passes comboNoLog, saved or not.
    expect(withOptOut).toHaveLength(constructed.length);
    const callSites = calls - definitions;
    if (callSites > 0) discovered[label] = callSites;
  }

  const expected = {};
  for (const [file, count] of sites) {
    if (count > 0) expected[file.replace("../../open-sse/handlers/", "")] = count;
  }
  expect(discovered).toEqual(expected);
});
