/**
 * #2289 compression config single source.
 *
 * The flat compression toggles and the compressionEngines map are two
 * spellings of the same switch, and a stored row can carry both at once -- a
 * backup restore writes the row verbatim, so the two spellings can disagree
 * even though the settings write path mirrors them into each other.
 *
 * This file pins the four states such a row can be in -- flat only, map only,
 * agreeing, disagreeing -- and proves that:
 *
 *   - the shared resolver decides one value per switch;
 *   - the repository hands out that same value, and records which spelling
 *     decided it;
 *   - the per-key token-saver policy inherits that same value, so the chat
 *     call site and the dispatch path can never disagree;
 *   - the stored row keeps every key it had, and gains none.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveCompressionConfig } from "@/shared/utils/compressionConfig.js";
import { resolveKeyTokenSaverFlags } from "@/lib/tokenSaver/keyPolicy.js";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

const originalDataDir = process.env.DATA_DIR;
let tempDir, db, driver;

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "compression-single-source-"));
  process.env.DATA_DIR = tempDir;
  vi.resetModules();
  db = await import("@/lib/db/index.js");
  driver = await import("@/lib/db/driver.js");
  await db.initDb();
});

afterAll(async () => {
  await disposeLoadedRequestDetailsRepo();
  fs.rmSync(tempDir, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
});

/** Write the settings row verbatim, the way a backup restore does. */
async function storeRow(row) {
  (await driver.getAdapter()).run(
    "INSERT INTO settings(id, data) VALUES(1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data",
    [JSON.stringify(row)],
  );
}

/** The row as it sits in the database, untouched by any read. */
async function storedRow() {
  const row = (await driver.getAdapter()).get("SELECT data FROM settings WHERE id = 1");
  return row ? JSON.parse(row.data) : {};
}

/**
 * headroom is the switch that shows the disagreement: its default is off, so
 * a map entry that turns it on is visible in the resolved value.
 */
const CASES = [
  {
    name: "flat only",
    row: { headroomEnabled: true },
    enabled: true,
    source: "flat",
  },
  {
    name: "map only",
    row: { compressionEnabled: true, compressionEngines: { headroom: { enabled: true } } },
    enabled: true,
    source: "map",
  },
  {
    name: "agreeing",
    row: { headroomEnabled: true, compressionEnabled: true, compressionEngines: { headroom: { enabled: true } } },
    enabled: true,
    source: "both",
  },
  {
    name: "disagreeing, the map never cancels a stored true flat value",
    row: { headroomEnabled: true, compressionEnabled: true, compressionEngines: { headroom: { enabled: false } } },
    enabled: true,
    source: "flat",
  },
  {
    name: "disagreeing, the map turns a stored false flat value on",
    row: { headroomEnabled: false, compressionEnabled: true, compressionEngines: { headroom: { enabled: true } } },
    enabled: true,
    source: "map",
  },
  {
    name: "disagreeing, the master switch keeps the map from turning it on",
    row: { headroomEnabled: false, compressionEnabled: false, compressionEngines: { headroom: { enabled: true } } },
    enabled: false,
    source: "flat",
  },
];

describe("#2289 one resolver for the flat toggles and the engine map", () => {
  beforeEach(async () => {
    await storeRow({});
  });

  it.each(CASES)("resolves $name to $enabled from the $source", async ({ row, enabled, source }) => {
    await storeRow(row);

    // The resolver is the single decision point.
    expect(resolveCompressionConfig(row).headroomEnabled).toBe(enabled);

    // The repository hands out that same value ...
    const settings = await db.getSettings();
    expect(settings.headroomEnabled).toBe(enabled);
    // ... and records which spelling decided it.
    expect(settings.compressionConfigSources.headroomEnabled).toBe(source);

    // The per-key token-saver policy inherits it, so the chat call site and
    // the dispatch path cannot disagree about the same switch.
    expect(resolveKeyTokenSaverFlags(settings, null).headroomEnabled).toBe(enabled);
    expect(resolveKeyTokenSaverFlags(settings, { policy: { tokenSaver: { overrideEnabled: false, enabled: true, rtkEnabled: true, headroomEnabled: true, cavemanEnabled: true, ponytailEnabled: true } } }).headroomEnabled).toBe(enabled);

    // The chat call site resolves the switches through the same resolver
    // before deriving that policy, so it lands on the same value.
    const chatView = { ...settings, ...resolveCompressionConfig(settings) };
    expect(resolveKeyTokenSaverFlags(chatView, null).headroomEnabled).toBe(enabled);

    // The stored row keeps every key it had and gains none.
    expect(await storedRow()).toEqual(row);
  });

  it("keeps the flat-only and map-only spellings of the other switches apart", async () => {
    await storeRow({ compressionEngines: { pxpipe: { enabled: true } } });
    const settings = await db.getSettings();
    expect(settings.rtkEnabled).toBe(true);
    expect(settings.pxpipeEnabled).toBe(true);
    // RTK has no stored spelling at all, so its default decided it.
    expect(settings.compressionConfigSources.rtkEnabled).toBe("default");
    // PXPIPE is off by default and its map entry says on: the two agree.
    expect(settings.compressionConfigSources.pxpipeEnabled).toBe("both");
  });

  it("does not let the view rewrite the stored row", async () => {
    const row = { headroomEnabled: false, compressionEnabled: true, compressionEngines: { headroom: { enabled: true } } };
    await storeRow(row);
    const settings = await db.getSettings();
    expect(settings.headroomEnabled).toBe(true);
    expect(settings.compressionConfigSources.headroomEnabled).toBe("map");
    expect(await storedRow()).toEqual(row);
  });

  it("keeps every stored setting key and its behaviour", async () => {
    const row = {
      rtkEnabled: false,
      headroomEnabled: false,
      cavemanEnabled: true,
      cavemanLevel: "lite",
      pxpipeEnabled: false,
      ponytailEnabled: true,
      compressionEnabled: true,
      compressionEngines: { lite: { enabled: true, maxToolLength: 500 }, headroom: { enabled: true } },
      theme: "dark",
    };
    await storeRow(row);
    const settings = await db.getSettings();
    for (const key of Object.keys(row)) {
      if (key === "compressionEngines") continue;
      expect(Object.hasOwn(settings, key)).toBe(true);
    }
    expect(settings.compressionEngines).toEqual(row.compressionEngines);
    expect(settings.cavemanLevel).toBe("lite");
    expect(settings.ponytailEnabled).toBe(true);
    expect(settings.theme).toBe("dark");
    expect(await storedRow()).toEqual(row);
  });

  it("mirrors a write through the same alias map the resolver reads", async () => {
    await storeRow({});
    await db.updateSettings({ compressionEngines: { headroom: { enabled: true } } });
    const settings = await db.getSettings();
    expect(settings.headroomEnabled).toBe(true);
    expect(settings.compressionConfigSources.headroomEnabled).toBe("both");
    expect((await storedRow()).headroomEnabled).toBe(true);
  });
});
