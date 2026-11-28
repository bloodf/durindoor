import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));

it("generates registered migration 39 as a real engine-aware upgrade and repeats without drift", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pgcombo5433-"));
  try {
    fs.mkdirSync(path.join(directory, "scripts"));
    fs.cpSync(path.join(root, "scripts/migrate-sqlite-ddl-to-pg.mjs"), path.join(directory, "scripts/migrate-sqlite-ddl-to-pg.mjs"));
    fs.cpSync(path.join(root, "src/lib/db/migrations"), path.join(directory, "src/lib/db/migrations"), { recursive: true });
    const output = path.join(directory, "src/lib/db/migrations/postgres");
    // Force actual generation instead of accepting checked-in output as evidence.
    fs.rmSync(path.join(output, "039-combo-custom-prompt.js"));
    fs.rmSync(path.join(output, "index.js"));
    const run = (...args) => spawnSync(process.execPath, ["scripts/migrate-sqlite-ddl-to-pg.mjs", ...args], { cwd: directory, encoding: "utf8", timeout: 30_000 });
    const generated = run();
    expect(generated.status, generated.stderr).toBe(0);
    const wrapper = fs.readFileSync(path.join(output, "039-combo-custom-prompt.js"), "utf8");
    expect(wrapper).toContain('export { default } from "../039-combo-custom-prompt.js";');
    expect(wrapper).not.toMatch(/no.op|up\s*\(/i);
    const registry = fs.readFileSync(path.join(output, "index.js"), "utf8");
    expect(registry).toContain('import m039 from "./039-combo-custom-prompt.js";');
    expect(registry).toContain("m037, m038, m039,");
    const shared = fs.readFileSync(path.join(directory, "src/lib/db/migrations/039-combo-custom-prompt.js"), "utf8");
    expect(shared).toContain('tableColumnNames(db, "combos")');
    expect(shared).toContain('ALTER TABLE "combos" ADD COLUMN "customPrompt" TEXT');
    const helper = fs.readFileSync(path.join(root, "src/lib/db/helpers/tableColumns.js"), "utf8");
    expect(helper).toContain('db.driver === "pg"');
    expect(helper).toContain("table_schema = current_schema() AND table_name = ?");
    const checked = run("--check");
    expect(checked.status, checked.stderr).toBe(0);
    expect(run().status).toBe(0);
    expect(fs.readFileSync(path.join(output, "039-combo-custom-prompt.js"), "utf8")).toBe(wrapper);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
