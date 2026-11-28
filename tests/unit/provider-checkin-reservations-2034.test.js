import { describe, it, expect } from "vitest";
import { mkdtemp, rm, mkdir, readdir, readFile, writeFile, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createReservationStore } from "../../src/lib/providerCheckin/reservations.js";
const key = text => createHash("sha256").update(text).digest("hex");
async function temporary(fn) {
  const dir = await mkdtemp(join(tmpdir(), "checkin-reserve-"));
  try { await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}
describe("production durable check-in reservations", () => {
  it("two owners contend atomically and restart cannot replay", () => temporary(async dir => {
    const owners = [createReservationStore(dir), createReservationStore(dir)];
    const settled = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => owners[i % 2].reserve(key("account/day/region"))));
    expect(settled.filter(r => r.status === "fulfilled" && r.value === true)).toHaveLength(1);
    expect(await createReservationStore(dir).reserve(key("account/day/region"))).toBe(false);
    expect(await readdir(join(dir, "provider-checkin-reservations"))).toEqual([key("account/day/region")]);
  }));
  it("cross-process contention uses exclusive production filesystem operations", () => temporary(async dir => {
    const moduleUrl = new URL("../../src/lib/providerCheckin/reservations.js", import.meta.url).href;
    const script = `import { createReservationStore } from ${JSON.stringify(moduleUrl)}; try { process.stdout.write(String(await createReservationStore(process.argv[1]).reserve(process.argv[2]))); } catch { process.stdout.write('fenced'); }`;
    const run = () => promisify(execFile)(process.execPath, ["--input-type=module", "-e", script, dir, key("same")], { timeout: 10000, env: { PATH: process.env.PATH, HOME: process.env.HOME, DATA_DIR: dir, TMPDIR: process.env.TMPDIR } });
    const results = await Promise.all([run(), run(), run()]);
    expect(results.filter(r => r.stdout === "true")).toHaveLength(1);
    expect(await createReservationStore(dir).reserve(key("same"))).toBe(false);
  }));
  it("account/day/region/zone keys remain independent", () => temporary(async dir => {
    const store = createReservationStore(dir);
    for (const value of ["cn/a/day/zone", "intl/a/day/zone", "cn/b/day/zone", "cn/a/next/zone", "cn/a/day/other"]) expect(await store.reserve(key(value))).toBe(true);
    expect(await readdir(join(dir, "provider-checkin-reservations"))).toHaveLength(5);
  }));
  it("capacity is bounded and failure cannot fabricate success", () => temporary(async dir => {
    const store = createReservationStore(dir, { capacity: 1 });
    expect(await store.reserve(key("one"))).toBe(true);
    await expect(store.reserve(key("two"))).rejects.toThrow("capacity");
    expect(await store.reserve(key("one"))).toBe(false);
    expect(await readdir(join(dir, "provider-checkin-reservations"))).toEqual([key("one")]);
  }));
  it("crashed lock fails closed without stale recovery or writes", () => temporary(async dir => {
    await mkdir(join(dir, "provider-checkin-reservations", ".lock"), { recursive: true });
    await expect(createReservationStore(dir).reserve(key("unknown"))).rejects.toThrow();
    expect(await readdir(join(dir, "provider-checkin-reservations"))).toEqual([".lock"]);
  }));
  it("proved mark and failed mark never remove a fence or store secrets", () => temporary(async dir => {
    const store = createReservationStore(dir); const hash = key("raw-secret-account");
    await store.reserve(hash);
    await expect(store.mark(hash, "unknown")).rejects.toThrow();
    expect(await createReservationStore(dir).reserve(hash)).toBe(false);
    await store.mark(hash, "claimed");
    expect(await readFile(join(dir, "provider-checkin-reservations", hash), "utf8")).toBe("claimed");
    await expect(store.mark(key("missing"), "claimed")).rejects.toThrow();
    expect(await store.reserve(hash)).toBe(false);
  }));
  it("filesystem initialization failure leaves no successful reservation", () => temporary(async dir => {
    await writeFile(join(dir, "provider-checkin-reservations"), "occupied");
    await expect(createReservationStore(dir).reserve(key("failed"))).rejects.toThrow();
    expect(await readFile(join(dir, "provider-checkin-reservations"), "utf8")).toBe("occupied");
  }));
  it("symlinked storage is rejected without writing outside DATA_DIR", () => temporary(async dir => {
    await mkdir(join(dir, "outside"));
    await symlink(join(dir, "outside"), join(dir, "provider-checkin-reservations"));
    await expect(createReservationStore(dir).reserve(key("escape"))).rejects.toThrow();
    expect(await readdir(join(dir, "outside"))).toEqual([]);
  }));
  it.each(["../escape", "x".repeat(64), "A".repeat(64), null])("rejects traversal and malformed keys %s", input => temporary(async dir => {
    await expect(createReservationStore(dir).reserve(input)).rejects.toThrow("Invalid reservation");
    expect(await readdir(dir)).toEqual([]);
  }));
});
