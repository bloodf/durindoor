// #2305: the key reveal read in cliEndpointPresets, driven through its exported flows over a stubbed fetch.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ENDPOINT_PRESETS_STORAGE_KEY,
  buildEndpointPreset,
  knownKeysForSecretMatch,
  resolveEndpointPresetSecret,
  revealDurindoorApiKey,
  writeEndpointPresets,
} from "../../src/app/(dashboard)/dashboard/cli-tools/components/cliEndpointPresets.js";

const SECRET = "sk-machine-keyId-crc8-secret";
const revealUrl = (id) => `/api/keys/${id}/reveal`;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

let fetchMock;
let storage;
let consoleSpies;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  storage = new Map();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
    },
  });
  consoleSpies = ["log", "info", "warn", "error", "debug"].map((level) => vi.spyOn(console, level));
});

afterEach(() => {
  // No outcome of a reveal, good or bad, may print anything: bodies can carry the secret.
  for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("revealDurindoorApiKey", () => {
  it("sends a bare same-origin read and returns the revealed key", async () => {
    fetchMock.mockResolvedValueOnce(json({ key: SECRET }));

    await expect(revealDurindoorApiKey("key-1")).resolves.toBe(SECRET);
    // One argument: no method, headers, body or signal were added to the request.
    expect(fetchMock.mock.calls).toEqual([[revealUrl("key-1")]]);
  });

  it.each([401, 403, 404, 500])("returns null on status %i without reading the body", async (status) => {
    const read = vi.fn(async () => ({ key: SECRET }));
    fetchMock.mockResolvedValueOnce({ ok: false, status, statusText: "Rejected", json: read });

    await expect(revealDurindoorApiKey("key-1")).resolves.toBeNull();
    expect(read).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["malformed JSON", () => new Response("<html>login</html>", { status: 200 })],
    ["truncated JSON", () => new Response(`{"key":"${SECRET}`, { status: 200 })],
    ["an empty body", () => new Response("", { status: 200 })],
    ["JSON null", () => json(null)],
    ["status 204", () => new Response(null, { status: 204 })],
    ["status 205", () => new Response(null, { status: 205 })],
    ["a missing key", () => json({})],
    ["a non-string key", () => json({ key: 42 })],
    ["a bare string body", () => json(SECRET)],
  ])("returns null for a success response with %s", async (_label, respond) => {
    fetchMock.mockResolvedValueOnce(respond());

    await expect(revealDurindoorApiKey("key-1")).resolves.toBeNull();
  });

  it("keeps an empty string key as returned", async () => {
    fetchMock.mockResolvedValueOnce(json({ key: "" }));

    await expect(revealDurindoorApiKey("key-1")).resolves.toBe("");
  });

  it("returns null when the transport rejects, and reads again on the next call", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValueOnce(json({ key: SECRET }));

    await expect(revealDurindoorApiKey("key-1")).resolves.toBeNull();
    await expect(revealDurindoorApiKey("key-1")).resolves.toBe(SECRET);
    expect(fetchMock.mock.calls).toEqual([[revealUrl("key-1")], [revealUrl("key-1")]]);
  });

  it.each([[""], [null], [undefined], [7]])("never requests anything for the id %j", async (id) => {
    await expect(revealDurindoorApiKey(id)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("applying a saved endpoint preset", () => {
  it("resolves the secret through the default reveal read", async () => {
    fetchMock.mockResolvedValueOnce(json({ key: SECRET }));

    await expect(resolveEndpointPresetSecret({ apiKeyId: "key-1" })).resolves.toBe(SECRET);
    expect(fetchMock.mock.calls).toEqual([[revealUrl("key-1")]]);
  });

  it("clears the field when the reveal is rejected, even if the error body carries a key", async () => {
    fetchMock.mockResolvedValueOnce(json({ key: SECRET, error: "Key not found" }, 404));

    await expect(resolveEndpointPresetSecret({ apiKeyId: "key-1" })).resolves.toBe("");
  });

  it("does not request anything for a preset without a key id", async () => {
    await expect(resolveEndpointPresetSecret({ name: "External", baseUrl: "https://x.test/v1" })).resolves.toBe("");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("saving an endpoint preset", () => {
  it("reveals managed keys one at a time, skips failures and stops at the match", async () => {
    const pending = [];
    fetchMock.mockImplementation(() => new Promise((resolve) => pending.push(resolve)));
    const result = knownKeysForSecretMatch(SECRET, [
      { id: "denied" },
      { id: "garbled" },
      { id: "other" },
      { id: "match", maskedKey: "sk-••••" },
      { id: "never" },
    ]);

    const responses = [
      json({ error: "Failed to reveal key" }, 500),
      new Response("oops", { status: 200 }),
      json({ key: "sk-some-other-key" }),
      json({ key: SECRET }),
    ];
    for (const [index, response] of responses.entries()) {
      await vi.waitFor(() => expect(pending).toHaveLength(index + 1));
      expect(fetchMock).toHaveBeenCalledTimes(index + 1);
      pending[index](response);
    }

    await expect(result).resolves.toEqual([
      { id: "other", key: "sk-some-other-key", maskedKey: undefined },
      { id: "match", key: SECRET, maskedKey: "sk-••••" },
    ]);
    expect(fetchMock.mock.calls).toEqual(["denied", "garbled", "other", "match"].map((id) => [revealUrl(id)]));
  });

  it("stores only the key id and mask once the reveal matches", async () => {
    fetchMock.mockResolvedValueOnce(json({ key: SECRET }));
    const known = await knownKeysForSecretMatch(SECRET, [{ id: "key-1", maskedKey: "sk-••••" }]);
    writeEndpointPresets([buildEndpointPreset({ name: "Prod", baseUrl: "https://r.test/v1", apiKey: SECRET }, known)]);

    expect(JSON.parse(storage.get(ENDPOINT_PRESETS_STORAGE_KEY))).toEqual([
      { name: "Prod", baseUrl: "https://r.test/v1", apiKeyId: "key-1", maskedLabel: "sk-••••" },
    ]);
    expect(storage.get(ENDPOINT_PRESETS_STORAGE_KEY)).not.toContain(SECRET);
  });

  it("stores no key id and no secret when every reveal fails", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    const known = await knownKeysForSecretMatch(SECRET, [{ id: "key-1" }, { id: "key-2" }]);
    writeEndpointPresets([buildEndpointPreset({ name: "Prod", baseUrl: "https://r.test/v1", apiKey: SECRET }, known)]);

    expect(known).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [stored] = JSON.parse(storage.get(ENDPOINT_PRESETS_STORAGE_KEY));
    expect(stored).not.toHaveProperty("apiKeyId");
    expect(storage.get(ENDPOINT_PRESETS_STORAGE_KEY)).not.toContain(SECRET);
  });
});
