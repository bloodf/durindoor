// Files + Batches storage boundary (#2255/#2314).
//
// Core (open-sse/services/localFilesBatches.js) takes its data directory from an
// injected synchronous `getDataDir` callback instead of importing the app's
// resolver. These tests use disposable directories and an inert in-memory
// executor (no providers, no network) to prove:
//   - the callback reaches every internal call, including the deferred runner
//     that writes batch result files;
//   - an explicit `filesRoot` bypasses the callback and the legacy root;
//   - legacy ~/.9router/files records stay readable/deletable through the callback;
//   - owner isolation and cancellation are unchanged;
//   - core fails closed without storage, and the app adapter binds DATA_DIR.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as core from "../../open-sse/services/localFilesBatches.js";

const CORE_PATH = path.resolve(__dirname, "../../open-sse/services/localFilesBatches.js");
const ADAPTER_PATH = path.resolve(__dirname, "../../src/sse/services/localFilesBatches.js");

let tmp;
let dataDir;
let home;
let previousEnv;

const row = (custom_id) => JSON.stringify({ custom_id, method: "POST", url: "/v1/chat/completions", body: { model: "inert", messages: [] } });
const inertExecutor = vi.fn(async ({ custom_id }) => ({ status_code: 200, body: { echoed: custom_id } }));
const fileDirs = (root) => (fs.existsSync(root) ? fs.readdirSync(root).filter((name) => name.startsWith("file_")) : []);

function writeLegacyFile(id, { ownerId, content = "legacy-bytes" } = {}) {
  const dir = path.join(home, ".9router", "files", id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "content"), content);
  const meta = { id, object: "file", bytes: content.length, created_at: 1, filename: "legacy.jsonl", purpose: "batch" };
  if (ownerId !== undefined) meta.ownerId = ownerId;
  fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(meta));
  return dir;
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "files-storage-v5-"));
  dataDir = path.join(tmp, "data");
  home = path.join(tmp, "home");
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  previousEnv = { HOME: process.env.HOME, DATA_DIR: process.env.DATA_DIR };
  // os.homedir() reads HOME, so the legacy root lives inside the disposable dir.
  process.env.HOME = home;
  process.env.DATA_DIR = path.join(tmp, "env-data-must-not-be-used");
  inertExecutor.mockClear();
  core._resetBatches();
});

afterEach(() => {
  core._resetBatches();
  for (const [name, value] of Object.entries(previousEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  vi.resetModules();
  vi.doUnmock("@/lib/dataDir.js");
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("core storage callback", () => {
  it("does not import the app data-dir resolver", () => {
    const source = fs.readFileSync(CORE_PATH, "utf8");
    expect(source).not.toMatch(/src\/lib\/dataDir|@\/lib\/dataDir/);
  });

  it("fails closed when neither filesRoot nor getDataDir is supplied", async () => {
    await expect(core.uploadFile({ filename: "a.txt", bytes: "x" }, {})).rejects.toMatchObject({ statusCode: 500, message: expect.stringMatching(/not configured/) });
    await expect(core.listFiles({})).rejects.toMatchObject({ statusCode: 500 });
    await expect(core.uploadFile({ filename: "a.txt", bytes: "x" }, { getDataDir: () => "" })).rejects.toMatchObject({ statusCode: 500 });
    expect(fs.existsSync(process.env.DATA_DIR)).toBe(false);
  });

  it("propagates getDataDir through files, the deferred runner, and result reads", async () => {
    const getDataDir = vi.fn(() => dataDir);
    const storage = { getDataDir, ownerId: "owner-a" };
    const input = await core.uploadFile({ filename: "in.jsonl", bytes: `${row("one")}\n${row("two")}\n`, purpose: "batch" }, storage);
    expect(fs.existsSync(path.join(dataDir, "files", input.id, "content"))).toBe(true);
    expect(await core.getFile(input.id, storage)).toMatchObject({ id: input.id, filename: "in.jsonl" });
    expect((await core.listFiles(storage)).data.map((f) => f.id)).toEqual([input.id]);

    const callsBeforeBatch = getDataDir.mock.calls.length;
    const view = await core.createOpenAIBatch({ input_file_id: input.id }, { ...storage, executor: inertExecutor, concurrency: 1 });
    await core._waitForBatch(view.id);
    // The background runner resolved its root through the same callback.
    expect(getDataDir.mock.calls.length).toBeGreaterThan(callsBeforeBatch);
    expect(inertExecutor).toHaveBeenCalledTimes(2);

    const done = await core.getBatch(view.id, { ...storage, surface: "openai" });
    expect(done).toMatchObject({ status: "completed", request_counts: { total: 2, completed: 2, failed: 0 } });
    expect(fs.existsSync(path.join(dataDir, "files", done.output_file_id, "content"))).toBe(true);
    const output = await core.getBatchOutputText(view.id, "output", storage);
    expect(output.trim().split("\n").map((line) => JSON.parse(line).response.body)).toEqual([{ echoed: "one" }, { echoed: "two" }]);

    const anthropic = await core.createAnthropicBatch({ requests: [{ custom_id: "m1", params: { model: "inert" } }] }, { ...storage, executor: inertExecutor });
    await core._waitForBatch(anthropic.id);
    const results = await core.getAnthropicResultsJsonl(anthropic.id, storage);
    expect(JSON.parse(results.trim())).toEqual({ custom_id: "m1", result: { type: "succeeded", message: { echoed: "m1" } } });
    // Nothing escaped to the process DATA_DIR or the legacy home root.
    expect(fs.existsSync(process.env.DATA_DIR)).toBe(false);
    expect(fs.existsSync(path.join(home, ".9router"))).toBe(false);
  });

  it("evaluates the callback lazily so a changed data directory applies to the next call", async () => {
    let current = path.join(tmp, "first");
    const getDataDir = () => current;
    const first = await core.uploadFile({ filename: "1.txt", bytes: "1" }, { getDataDir });
    current = path.join(tmp, "second");
    const second = await core.uploadFile({ filename: "2.txt", bytes: "2" }, { getDataDir });
    expect(fileDirs(path.join(tmp, "first", "files"))).toEqual([first.id]);
    expect(fileDirs(path.join(tmp, "second", "files"))).toEqual([second.id]);
  });

  it("explicit filesRoot bypasses the callback and the legacy root", async () => {
    const getDataDir = vi.fn(() => { throw new Error("callback must not run with an explicit filesRoot"); });
    const filesRoot = path.join(tmp, "explicit");
    const legacyId = "file_" + "a".repeat(24);
    writeLegacyFile(legacyId);

    const meta = await core.uploadFile({ filename: "in.jsonl", bytes: `${row("x")}\n`, purpose: "batch" }, { filesRoot, getDataDir });
    expect(fileDirs(filesRoot)).toEqual([meta.id]);
    expect((await core.listFiles({ filesRoot, getDataDir })).data.map((f) => f.id)).toEqual([meta.id]);
    expect(await core.getFile(legacyId, { filesRoot, getDataDir })).toBeNull();

    const view = await core.createOpenAIBatch({ input_file_id: meta.id }, { filesRoot, getDataDir, executor: inertExecutor });
    await core._waitForBatch(view.id);
    const done = await core.getBatch(view.id, { surface: "openai" });
    expect(done.status).toBe("completed");
    expect(fileDirs(filesRoot)).toContain(done.output_file_id);
    expect(getDataDir).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(dataDir, "files"))).toBe(false);
  });

  it("keeps legacy home files readable and deletable in place through the callback", async () => {
    const getDataDir = () => dataDir;
    const legacyId = "file_" + "b".repeat(24);
    const legacyDir = writeLegacyFile(legacyId, { content: `${row("legacy")}\n` });
    const fresh = await core.uploadFile({ filename: "new.txt", bytes: "new" }, { getDataDir });

    expect(await core.getFile(legacyId, { getDataDir })).toMatchObject({ id: legacyId, filename: "legacy.jsonl" });
    const content = await core.getFileContent(legacyId, { getDataDir });
    expect(content.buffer.toString("utf8")).toBe(`${row("legacy")}\n`);
    expect((await core.listFiles({ getDataDir })).data.map((f) => f.id).sort()).toEqual([fresh.id, legacyId].sort());
    // Legacy files are never copied into the new root.
    expect(fileDirs(path.join(dataDir, "files"))).toEqual([fresh.id]);

    // A batch can consume a legacy input; its results land in the new root.
    const view = await core.createOpenAIBatch({ input_file_id: legacyId }, { getDataDir, executor: inertExecutor });
    await core._waitForBatch(view.id);
    const done = await core.getBatch(view.id, { surface: "openai" });
    expect(fileDirs(path.join(dataDir, "files"))).toContain(done.output_file_id);

    expect(await core.deleteFile(legacyId, { getDataDir })).toEqual({ id: legacyId, object: "file", deleted: true });
    expect(fs.existsSync(legacyDir)).toBe(false);
  });

  it("preserves owner isolation for files, legacy records, and batches", async () => {
    const getDataDir = () => dataDir;
    const ownerA = { getDataDir, ownerId: "key-a" };
    const ownerB = { getDataDir, ownerId: "key-b" };
    const file = await core.uploadFile({ filename: "in.jsonl", bytes: `${row("p")}\n`, purpose: "batch" }, ownerA);
    expect(file).not.toHaveProperty("ownerId");
    expect(await core.getFile(file.id, ownerB)).toBeNull();
    expect(await core.getFileContent(file.id, ownerB)).toBeNull();
    expect((await core.listFiles(ownerB)).data).toEqual([]);
    expect(await core.deleteFile(file.id, ownerB)).toBeNull();
    await expect(core.createOpenAIBatch({ input_file_id: file.id }, { ...ownerB, executor: inertExecutor })).rejects.toMatchObject({ statusCode: 404 });

    // Ownerless legacy metadata belongs to the local identity only.
    const legacyId = "file_" + "c".repeat(24);
    writeLegacyFile(legacyId);
    expect(await core.getFile(legacyId, { getDataDir })).toMatchObject({ id: legacyId });
    expect(await core.getFile(legacyId, ownerA)).toBeNull();

    const view = await core.createOpenAIBatch({ input_file_id: file.id }, { ...ownerA, executor: inertExecutor });
    await core._waitForBatch(view.id);
    expect(await core.getBatch(view.id, ownerB)).toBeNull();
    expect(await core.getBatchOutputText(view.id, "output", ownerB)).toBeNull();
    expect(await core.cancelBatch(view.id, ownerB)).toBeNull();
    expect(await core.getBatchOutputText(view.id, "output", ownerA)).toContain('"custom_id":"p"');
    // The result file carries the batch owner.
    expect(await core.getFile((await core.getBatch(view.id, ownerA)).output_file_id, ownerB)).toBeNull();
    await expect(core.getFile("../../etc/passwd", ownerA)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("cancellation stops scheduling and finalizes results through the callback", async () => {
    const getDataDir = vi.fn(() => dataDir);
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const started = [];
    const executor = async ({ custom_id }) => { started.push(custom_id); await gate; return { body: { done: custom_id } }; };
    const batch = await core.createAnthropicBatch(
      { requests: ["a", "b", "c"].map((custom_id) => ({ custom_id, params: { model: "inert" } })) },
      { getDataDir, executor, concurrency: 1, ownerId: "owner" }
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(started).toEqual(["a"]);
    expect(await core.cancelBatch(batch.id, { surface: "anthropic", ownerId: "intruder" })).toBeNull();

    const cancelling = core.cancelBatch(batch.id, { surface: "anthropic", ownerId: "owner" });
    release();
    const view = await cancelling;
    expect(view).toMatchObject({ processing_status: "ended", request_counts: { succeeded: 1, canceled: 2, processing: 0 } });
    expect(started).toEqual(["a"]);
    const results = await core.getAnthropicResultsJsonl(batch.id, { getDataDir, ownerId: "owner" });
    expect(results.trim().split("\n").map((line) => JSON.parse(line).custom_id)).toEqual(["a"]);
    expect(getDataDir).toHaveBeenCalled();
    expect(fileDirs(path.join(dataDir, "files"))).toHaveLength(1);
  });
});

describe("app adapter", () => {
  it("binds the app data-dir resolver lazily and keeps the export API", async () => {
    const appDataDir = vi.fn(() => dataDir);
    vi.resetModules();
    vi.doMock("@/lib/dataDir.js", () => ({ getDataDir: appDataDir }));
    const adapter = await import(ADAPTER_PATH);
    const coreFresh = await import(CORE_PATH);
    for (const name of Object.keys(coreFresh)) expect(typeof adapter[name], name).toBe(typeof coreFresh[name]);
    expect(appDataDir).not.toHaveBeenCalled();

    const owner = { ownerId: "owner" };
    const input = await adapter.uploadFile({ filename: "in.jsonl", bytes: `${row("z")}\n`, purpose: "batch" }, owner);
    expect(appDataDir).toHaveBeenCalled();
    expect(fs.existsSync(path.join(dataDir, "files", input.id, "meta.json"))).toBe(true);
    const view = await adapter.createOpenAIBatch({ input_file_id: input.id }, { ...owner, executor: inertExecutor });
    await adapter._waitForBatch(view.id);
    expect(await adapter.getBatchOutputText(view.id, "output", owner)).toContain('"echoed":"z"');

    // Explicit roots still bypass the bound callback.
    appDataDir.mockClear();
    const explicit = path.join(tmp, "adapter-explicit");
    const other = await adapter.uploadFile({ filename: "x.txt", bytes: "x" }, { filesRoot: explicit });
    expect(fileDirs(explicit)).toEqual([other.id]);
    expect(appDataDir).not.toHaveBeenCalled();
    adapter._resetBatches();
  });

  it("routes import storage through the adapter, never core directly", () => {
    const routeRoot = path.resolve(__dirname, "../../src/app/api/v1");
    const routes = [
      "files/route.js", "files/[id]/route.js", "files/[id]/content/route.js",
      "batches/route.js", "batches/[id]/route.js", "batches/[id]/cancel/route.js",
      "messages/batches/route.js", "messages/batches/[id]/route.js",
      "messages/batches/[id]/cancel/route.js", "messages/batches/[id]/results/route.js"
    ];
    for (const route of routes) {
      const source = fs.readFileSync(path.join(routeRoot, route), "utf8");
      expect(source, route).toContain('from "@/sse/services/localFilesBatches.js"');
      expect(source, route).not.toContain("open-sse/services/localFilesBatches.js");
    }
  });
});
