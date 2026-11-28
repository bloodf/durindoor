import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

let dir, database, adapter, secrets;
const previousDataDir = process.env.DATA_DIR;
const headers = [
  { name: "X-Neutral", value: "private-neutral-A" },
  { name: "Authorization", value: "Bearer {{API_KEY}}" },
  { name: "X-Delete", value: "" },
];
const fixture = (id = "openai-compatible-chat-storage") => ({
  id, type: "openai-compatible", apiType: "chat", name: "Storage", prefix: "storage",
  baseUrl: "https://example.com/v1", customHeaders: headers,
});
const raw = (id) => JSON.parse(adapter.get("SELECT data FROM providerNodes WHERE id = ?", [id]).data);
async function load() {
  database = await import("@/lib/db/index.js");
  adapter = await (await import("@/lib/db/driver.js")).getAdapter();
  secrets = await import("@/lib/db/helpers/providerNodeHeaderSecrets.js");
}
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "private-5731-storage-"));
  process.env.DATA_DIR = dir;
  delete global._dbAdapter;
  vi.resetModules();
  await load();
});
afterEach(async () => {
  await disposeLoadedRequestDetailsRepo();
  await adapter?.close();
  delete global._dbAdapter;
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("private node header storage", () => {
  it("encrypts every value including neutral and empty rows, and reads after reopening SQLite", async () => {
    const node = await database.createProviderNode(fixture());
    const stored = raw(node.id);
    expect(stored.customHeaders.map(({ name }) => name)).toEqual(["X-Neutral", "Authorization", "X-Delete"]);
    for (const entry of stored.customHeaders) {
      expect(entry.value).toMatchObject({ v: 2, iv: expect.any(String), ct: expect.any(String) });
      expect(entry.value).not.toBe("");
    }
    const text = JSON.stringify(stored);
    expect(text).not.toContain("private-neutral-A");
    expect(text).not.toContain("Bearer {{API_KEY}}");
    expect(text).not.toContain('"value":""');
    await disposeLoadedRequestDetailsRepo();
    await adapter.close();
    delete global._dbAdapter;
    vi.resetModules();
    await load();
    expect((await database.getProviderNodeById(node.id)).customHeaders).toEqual(headers);
    expect((await database.getProviderNodes())[0].customHeaders).toEqual(headers);
  });

  it("binds ciphertext to node and lowercase name and refuses tamper/malformed/plaintext/version-1 rows", async () => {
    const encrypted = secrets.encryptNodeHeaderValues(headers, "node-A");
    expect(secrets.decryptNodeHeaderValues(encrypted, "node-A")).toEqual(headers);
    expect(secrets.decryptNodeHeaderValues([{ ...encrypted[0], name: "x-neutral" }], "node-A")).toEqual([{ name: "x-neutral", value: "private-neutral-A" }]);
    expect(() => secrets.decryptNodeHeaderValues(encrypted, "node-B")).toThrow("Invalid encrypted node headers");
    for (const value of [headers[0].value, {}, { ...encrypted[0].value, v: 1 }, { ...encrypted[0].value, iv: "bad" }, { ...encrypted[0].value, ct: "AAAA" }, { ...encrypted[0].value, ct: encrypted[0].value.ct + "!" }]) {
      expect(() => secrets.decryptNodeHeaderValues([{ name: "X-Neutral", value }], "node-A")).toThrow("Invalid encrypted node headers");
    }
    expect(() => secrets.decryptNodeHeaderValues([{ ...encrypted[0], name: "X-Other" }], "node-A")).toThrow("Invalid encrypted node headers");
    const tampered = structuredClone(encrypted);
    const bytes = Buffer.from(tampered[0].value.ct, "base64");
    bytes[0] ^= 1;
    tampered[0].value.ct = bytes.toString("base64");
    expect(() => secrets.decryptNodeHeaderValues(tampered, "node-A")).toThrow("Invalid encrypted node headers");
    const node = await database.createProviderNode(fixture());
    adapter.run("UPDATE providerNodes SET data = ? WHERE id = ?", [JSON.stringify({ ...raw(node.id), customHeaders: tampered }), node.id]);
    await expect(database.getProviderNodeById(node.id)).rejects.toThrow("Invalid encrypted node headers");
    await expect(database.exportDb({ includeSecrets: true })).rejects.toThrow("Invalid encrypted node headers");
    expect((await database.exportDb()).providerNodes[0]).not.toHaveProperty("customHeaders");
  });

  it("preserves omissions, resolves current same-name masks, rejects new/create masks and clears explicitly", async () => {
    const node = await database.createProviderNode(fixture());
    await database.updateProviderNode(node.id, { name: "Renamed", customHeaders: undefined });
    expect((await database.getProviderNodeById(node.id)).customHeaders).toEqual(headers);
    await database.updateProviderNode(node.id, { customHeaders: [{ name: "X-Neutral", value: "new-current-secret" }] });
    await Promise.all([
      database.updateProviderNode(node.id, { customHeaders: [{ name: " x-NEUTRAL ", value: "••••••••" }] }),
      database.updateProviderNode(node.id, { name: "Concurrent" }),
    ]);
    expect((await database.getProviderNodeById(node.id)).customHeaders).toEqual([{ name: "x-NEUTRAL", value: "new-current-secret" }]);
    const before = raw(node.id);
    await expect(database.updateProviderNode(node.id, { customHeaders: [{ name: "X-Renamed", value: "••••••••" }] })).rejects.toThrow("Re-enter the header value");
    expect(raw(node.id)).toEqual(before);
    await expect(database.createProviderNode({ ...fixture("openai-compatible-new"), customHeaders: [{ name: "X-New", value: "••••••••" }] })).rejects.toThrow("Re-enter the header value");
    expect(await database.getProviderNodeById("openai-compatible-new")).toBeNull();
    await database.updateProviderNode(node.id, { customHeaders: [] });
    expect(raw(node.id).customHeaders).toEqual([]);
  });

  it("rejects invalid or unsupported header writes without mutation and preserves insert-only IDs", async () => {
    const node = await database.createProviderNode(fixture());
    const before = raw(node.id);
    for (const list of [[{ name: "Host", value: "secret" }], [{ name: "X-A", value: "secret\r" }], [{ name: "X-A", value: "one" }, { name: "x-a", value: "two" }], [{ name: "X-A", value: { v: 2, iv: "a", ct: "b" } }]]) {
      await expect(database.updateProviderNode(node.id, { customHeaders: list })).rejects.toMatchObject({ code: "PROVIDER_NODE_INVALID" });
      expect(raw(node.id)).toEqual(before);
    }
    await expect(database.createProviderNode(fixture())).rejects.toMatchObject({ code: "PROVIDER_NODE_ID_CONFLICT" });
    await expect(database.createProviderNode({ ...fixture("custom-embedding-test"), type: "custom-embedding" })).rejects.toMatchObject({ code: "PROVIDER_NODE_INVALID" });
    await expect(database.createProviderNode(fixture("built-in"))).rejects.toMatchObject({ code: "PROVIDER_NODE_INVALID" });
    const withoutId = fixture();
    delete withoutId.id;
    await expect(database.createProviderNode(withoutId)).rejects.toMatchObject({ code: "PROVIDER_NODE_INVALID" });
    expect(raw(node.id)).toEqual(before);
  });

  it("scrubs defaults, exports original templates explicitly, and re-encrypts a portable import for its destination ID", async () => {
    const node = await database.createProviderNode(fixture());
    const scrubbed = await database.exportDb();
    expect(scrubbed.providerNodes[0]).not.toHaveProperty("customHeaders");
    expect(JSON.stringify(scrubbed)).not.toContain("private-neutral-A");
    expect(JSON.stringify(scrubbed)).not.toContain(raw(node.id).customHeaders[0].value.ct);
    const portable = await database.exportDb({ includeSecrets: true });
    expect(portable.providerNodes[0].customHeaders).toEqual(headers);
    portable.providerNodes[0].id = "openai-compatible-destination";
    await database.importDb(portable);
    expect(await database.getProviderNodeById(node.id)).toBeNull();
    expect((await database.getProviderNodeById("openai-compatible-destination")).customHeaders).toEqual(headers);
    expect(() => secrets.decryptNodeHeaderValues(raw("openai-compatible-destination").customHeaders, node.id)).toThrow("Invalid encrypted node headers");
    expect(JSON.stringify(raw("openai-compatible-destination"))).not.toContain("private-neutral-A");
    const sourceCiphertext = raw("openai-compatible-destination").customHeaders;
    await disposeLoadedRequestDetailsRepo();
    await adapter.close();
    delete global._dbAdapter;
    vi.resetModules();
    process.env.DATA_DIR = path.join(dir, "destination-installation");
    await load();
    await database.importDb(portable);
    expect((await database.getProviderNodeById("openai-compatible-destination")).customHeaders).toEqual(headers);
    expect(raw("openai-compatible-destination").customHeaders).not.toEqual(sourceCiphertext);
    expect(() => secrets.decryptNodeHeaderValues(sourceCiphertext, "openai-compatible-destination")).toThrow("Invalid encrypted node headers");
  });

  it("preserves omitted same-ID same-origin secrets and refuses changed origin/type without explicit replace or clear", async () => {
    const node = await database.createProviderNode(fixture());
    const original = raw(node.id).customHeaders;
    const scrubbed = await database.exportDb();
    scrubbed.providerNodes[0].baseUrl = "https://example.com/another/path";
    await database.importDb(scrubbed);
    expect(raw(node.id).customHeaders).toEqual(original);
    expect((await database.getProviderNodeById(node.id)).customHeaders).toEqual(headers);
    const before = raw(node.id);
    scrubbed.providerNodes[0].baseUrl = "https://other.example/v1";
    await expect(database.importDb(scrubbed)).rejects.toThrow("Explicit custom headers or clear required for changed node identity");
    expect(raw(node.id)).toEqual(before);
    scrubbed.providerNodes[0].type = "anthropic-compatible";
    await expect(database.importDb(scrubbed)).rejects.toThrow("Invalid provider node identity");
    expect(raw(node.id)).toEqual(before);
    scrubbed.providerNodes[0].type = "openai-compatible";
    scrubbed.providerNodes[0].customHeaders = [];
    await database.importDb(scrubbed);
    expect((await database.getProviderNodeById(node.id)).customHeaders).toEqual([]);
  });

  it("does not borrow omitted secrets from another node ID", async () => {
    const node = await database.createProviderNode(fixture());
    const scrubbed = await database.exportDb();
    scrubbed.providerNodes.push({ ...scrubbed.providerNodes[0], id: "openai-compatible-second", prefix: "second" });
    await database.importDb(scrubbed);
    expect((await database.getProviderNodeById(node.id)).customHeaders).toEqual(headers);
    expect(await database.getProviderNodeById("openai-compatible-second")).not.toHaveProperty("customHeaders");
  });

  it("validates all import nodes before mutation and rolls back a later failure including existing credentials", async () => {
    const node = await database.createProviderNode(fixture());
    const conn = await database.createProviderConnection({ provider: node.id, authType: "apikey", apiKey: "existing-connection-key", providerSpecificData: { cookie: "existing-cookie" }, name: "Existing" });
    const key = await database.createApiKey("Existing", "fixture-machine");
    const keyRow = adapter.get("SELECT * FROM apiKeys WHERE id = ?", [key.id]);
    const connectionRow = adapter.get("SELECT * FROM providerConnections WHERE id = ?", [conn.id]);
    const before = raw(node.id);
    const full = await database.exportDb({ includeSecrets: true });
    for (const patch of [
      { customHeaders: [{ name: "X-Neutral", value: "••••••••" }] },
      { customHeaders: raw(node.id).customHeaders },
      { customHeaders: [{ name: "Host", value: "secret" }] },
      { baseUrl: "https://user:secret@example.com/v1" },
      { baseUrl: "file:///private" },
    ]) {
      const invalid = structuredClone(full);
      Object.assign(invalid.providerNodes[0], patch);
      await expect(database.importDb(invalid)).rejects.toThrow();
      expect(raw(node.id)).toEqual(before);
      expect(adapter.get("SELECT * FROM providerConnections WHERE id = ?", [conn.id])).toEqual(connectionRow);
      expect(adapter.get("SELECT * FROM apiKeys WHERE id = ?", [key.id])).toEqual(keyRow);
    }
    // Import's existing relay-secret refusal occurs after destructive writes.
    const late = structuredClone(full);
    late.providerNodes[0].customHeaders = [{ name: "X-New", value: "replacement" }];
    late.proxyPools = [{ id: "broken", name: "Broken", relaySecret: raw(node.id).customHeaders[0].value }];
    await expect(database.importDb(late)).rejects.toThrow('Import field "relaySecret" must not contain an encrypted credential blob');
    expect(raw(node.id)).toEqual(before);
    expect(adapter.get("SELECT * FROM providerConnections WHERE id = ?", [conn.id])).toEqual(connectionRow);
    expect(adapter.get("SELECT * FROM apiKeys WHERE id = ?", [key.id])).toEqual(keyRow);
    expect((await database.getProviderConnectionById(conn.id)).apiKey).toBe("existing-connection-key");
    expect((await database.getProviderConnectionById(conn.id)).providerSpecificData.cookie).toBe("existing-cookie");
  });
});
