import { beforeEach, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  files: new Map(),
  io: { readFile: vi.fn(), mkdir: vi.fn(), access: vi.fn() },
  write: vi.fn(),
}));
vi.mock("fs/promises", () => ({ default: fixture.io }));
vi.mock("os", () => ({ default: { homedir: () => "/inert", platform: () => "linux" } }));
vi.mock("child_process", () => ({ exec: vi.fn((...args) => args.at(-1)(null, "", "")) }));
vi.mock("next/server", () => ({ NextResponse: { json: (body, init) => Response.json(body, init) } }));
vi.mock("@/lib/cliTools/readExistingConfig", () => ({ writeConfigAtomic: fixture.write }));
import { GET, POST, DELETE } from "@/app/api/cli-tools/openclaw-settings/route.js";

const main = "/inert/.openclaw/openclaw.json";
const first = "/inert/a/models.json";
const second = "/inert/b/models.json";
const secret = "synthetic-existing-key";
const base = () => ({
  keepMe: 'literal ,} and ,] and escaped " quote',
  agents: { list: [{ id: "a", agentDir: "/inert/a" }, { id: "b", agentDir: "/inert/b" }] },
  models: { providers: { other: { keep: true }, "9router": { apiKey: secret, models: [] } } },
});
const apply = () => POST({ json: async () => ({ baseUrl: "http://inert", model: "new", apiKey: "", agentModels: { a: "override" } }) });
const written = (file) => JSON.parse(fixture.write.mock.calls.find(([p]) => p === file)[1]);
beforeEach(() => {
  vi.clearAllMocks();
  fixture.files.clear();
  fixture.io.readFile.mockImplementation(async (file) => {
    const value = fixture.files.get(file);
    if (value instanceof Error) throw value;
    if (value === undefined) throw Object.assign(new Error("absent"), { code: "ENOENT" });
    return value;
  });
  fixture.write.mockResolvedValue(undefined);
});
it("preserves trailing-comma config, literal strings, agents, other providers and blank-key credentials", async () => {
  const original = base();
  fixture.files.set(main, JSON.stringify(original).replace(/}$/, ",}"));
  fixture.files.set(first, '{"keepMe":"agent ,}","providers":{"other":{}},}');
  expect((await apply()).status).toBe(200);
  expect(written(main).keepMe).toBe(original.keepMe);
  expect(written(main).agents.list).toHaveLength(2);
  expect(written(main).agents.list[0].model).toBe("9router/override");
  expect(written(main).models.providers.other).toEqual({ keep: true });
  expect(written(main).models.providers["9router"].apiKey).toBe(secret);
  expect(written(first).keepMe).toBe("agent ,}");
  expect(written(first).providers.other).toEqual({});
});
it("GET uses the same parsing and redacts keys without changing literals", async () => {
  fixture.files.set(main, JSON.stringify(base()).replace(/}$/, ",}"));
  const response = await GET();
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.settings.keepMe).toBe(base().keepMe);
  expect(JSON.stringify(body)).not.toContain(secret);
});
const invalid = ["{ malformed synthetic-existing-key", "null", "[]", "12", '"text"', '{"models":[]}', '{"agents":{"defaults":null}}', '{"agents":{"list":[null]}}'];
for (const raw of invalid) {
  it(`refuses main config without writing: ${raw}`, async () => {
    fixture.files.set(main, raw);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect((await apply()).status).toBe(500);
      expect((await DELETE()).status).toBe(500);
      expect(fixture.write).not.toHaveBeenCalled();
      expect(fixture.files.get(main)).toBe(raw);
      expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
    } finally { log.mockRestore(); }
  });
}
for (const value of ["{ broken", "null", "[]", "3", '{"providers":[]}', '{"providers":{"9router":null}}', ...["EACCES", "EIO"].map(code => Object.assign(new Error(secret), { code }))]) {
  it(`preflights every agent before any write: ${value instanceof Error ? value.code : value}`, async () => {
    fixture.files.set(main, JSON.stringify(base()));
    fixture.files.set(first, '{"providers":{"other":{}}}');
    fixture.files.set(second, value);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect((await apply()).status).toBe(500);
      expect(fixture.write).not.toHaveBeenCalled();
      expect(fixture.io.mkdir).not.toHaveBeenCalled();
      expect(fixture.files.get(first)).toBe('{"providers":{"other":{}}}');
      expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
    } finally { log.mockRestore(); }
  });
}
for (const code of ["EACCES", "EIO"]) {
  it(`refuses unreadable main config: ${code}`, async () => {
    fixture.files.set(main, Object.assign(new Error(secret), { code }));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect((await apply()).status).toBe(500);
      expect((await DELETE()).status).toBe(500);
      expect(fixture.write).not.toHaveBeenCalled();
      expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
    } finally { log.mockRestore(); }
  });
}
it("creates only absent files and resets only owned settings", async () => {
  expect((await apply()).status).toBe(200);
  expect(written(main).models.providers["9router"].apiKey).toBe("your_api_key");
  fixture.write.mockClear();
  expect((await DELETE()).status).toBe(200);
  expect(fixture.write).not.toHaveBeenCalled();
  const existing = base();
  existing.agents.defaults = { model: { primary: "9router/old", fallbacks: ["other/model"] }, models: { "9router/old": {}, "other/model": {} } };
  fixture.files.set(main, JSON.stringify(existing).replace(/}$/, ",}"));
  expect((await DELETE()).status).toBe(200);
  expect(written(main).keepMe).toBe(existing.keepMe);
  expect(written(main).models.providers).toEqual({ other: { keep: true } });
  expect(written(main).agents.defaults).toEqual({ model: { fallbacks: ["other/model"] }, models: { "other/model": {} } });
});

// Comments + trailing commas + literal comma/brace strings, real Apply -> Reset through the
// file map: the writer mock feeds content back so Reset reads what Apply actually wrote.
it("round-trips commented JSONC through Apply then Reset, keeping literals and opaque foreign data", async () => {
  fixture.write.mockImplementation(async (file, content) => { fixture.files.set(file, content); });
  const foreign = { models: "opaque-not-an-array", nested: [1, { x: null }, "a,}"] };
  fixture.files.set(main, `// head comment
{
  /* block */ "keepMe": "literal ,} and ,] // not a comment /* nor this */",
  "agents": { "list": [ { "id": "a", "agentDir": "/inert/a", }, ], },
  "models": { "providers": { "other": ${JSON.stringify(foreign)}, }, },
}`);
  fixture.files.set(first, '{ // c\n "providers": { "foreign": {"models": {"weird": true}} , }, "keep": "x,]", }');
  expect((await apply()).status).toBe(200);
  const applied = JSON.parse(fixture.files.get(main));
  expect(applied.keepMe).toBe("literal ,} and ,] // not a comment /* nor this */");
  expect(applied.models.providers.other).toEqual(foreign);
  expect(applied.models.providers["9router"].models.map((m) => m.id)).toEqual(["new", "override"]);
  expect(applied.agents.defaults.model.primary).toBe("9router/new");
  expect(applied.agents.list[0]).toEqual({ id: "a", agentDir: "/inert/a", model: "9router/override" });
  const agent = JSON.parse(fixture.files.get(first));
  expect(agent.keep).toBe("x,]");
  expect(agent.providers.foreign).toEqual({ models: { weird: true } });
  expect(agent.providers["9router"].models[0].id).toBe("override");
  expect((await DELETE()).status).toBe(200);
  const reset = JSON.parse(fixture.files.get(main));
  expect(reset.keepMe).toBe(applied.keepMe);
  expect(reset.models.providers).toEqual({ other: foreign });
  expect(reset.agents.defaults).toEqual({ model: {} });
});
const keyFixture = (globalKey) => {
  fixture.files.set(main, JSON.stringify({
    agents: { list: [{ id: "a", agentDir: "/inert/a" }, { id: "b", agentDir: "/inert/b" }] },
    models: { providers: globalKey ? { "9router": { apiKey: globalKey } } : {} },
  }));
  fixture.files.set(first, JSON.stringify({ providers: { "9router": { apiKey: "agent-a-real-key", models: [] } } }));
  fixture.files.set(second, JSON.stringify({ providers: { "9router": { apiKey: "your_api_key" } } }));
};
const applyKey = (apiKey) => POST({ json: async () => ({ baseUrl: "http://inert", model: "new", apiKey }) });
it("omitted key preserves per-agent real key and falls back to the global real key for missing agent keys", async () => {
  keyFixture("global-real-key");
  expect((await applyKey(undefined)).status).toBe(200);
  expect(written(main).models.providers["9router"].apiKey).toBe("global-real-key");
  expect(written(first).providers["9router"].apiKey).toBe("agent-a-real-key");
  expect(written(second).providers["9router"].apiKey).toBe("global-real-key");
});
it("placeholder only when no real key exists, without overwriting a real per-agent key", async () => {
  keyFixture(null);
  expect((await applyKey("")).status).toBe(200);
  expect(written(main).models.providers["9router"].apiKey).toBe("your_api_key");
  expect(written(first).providers["9router"].apiKey).toBe("agent-a-real-key");
  expect(written(second).providers["9router"].apiKey).toBe("your_api_key");
});
it("explicit replacement key applies to global and every agent", async () => {
  keyFixture("global-real-key");
  expect((await applyKey("explicit-replacement")).status).toBe(200);
  for (const file of [main, first, second]) {
    const cfg = written(file);
    expect((cfg.models ?? cfg).providers["9router"].apiKey).toBe("explicit-replacement");
  }
});
it("malformed JSONC (comment-unterminated / garbage) in second agent: zero mkdir and zero writes", async () => {
  for (const raw of ['{ "providers": {} /* open', '{"providers":{}} trailing']) {
    vi.clearAllMocks();
    fixture.files.set(main, JSON.stringify(base()));
    fixture.files.set(first, "{}");
    fixture.files.set(second, raw);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect((await apply()).status).toBe(500);
      expect(fixture.io.mkdir).not.toHaveBeenCalled();
      expect(fixture.write).not.toHaveBeenCalled();
    } finally { log.mockRestore(); }
  }
});
it("GET redacts nested secrets inside enriched agent records", async () => {
  fixture.files.set(main, JSON.stringify({
    agents: { list: [{ id: "a", agentDir: "/inert/a", apiKey: "agent-top-secret", env: { TOKEN: "agent-env-secret" }, nested: { deep: { token: "agent-deep-secret" } }, label: "visible" }] },
  }));
  fixture.files.set(first, JSON.stringify({ providers: { "9router": { apiKey: "agent-file-secret", models: [{ id: "m1" }] } } }));
  const response = await GET();
  expect(response.status).toBe(200);
  const body = await response.json();
  const text = JSON.stringify(body);
  for (const leaked of ["agent-top-secret", "agent-env-secret", "agent-deep-secret", "agent-file-secret"]) expect(text).not.toContain(leaked);
  expect(body.agents[0].label).toBe("visible");
  expect(body.agents[0].currentModel).toBe("m1");
});
