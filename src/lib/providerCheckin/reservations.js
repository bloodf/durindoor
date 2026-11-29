import { isString } from "../../shared/utils/typeChecks.js";
import { mkdir, open, readdir, rmdir, lstat } from "node:fs/promises";
import path from "node:path";
import { constants } from "node:fs";
const KEY = /^[a-f0-9]{64}$/;
/** Permanent credential-free fences. Crashed locks fail closed; never auto-reap.
 * Requires exclusive create, mkdir and fsync on the local DATA_DIR filesystem.
 */
export function createReservationStore(dataDir, { capacity = 10000 } = {}) {
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 10000) throw new Error("Invalid capacity");
  const root = path.join(dataDir, "provider-checkin-reservations");
  const lock = path.join(root, ".lock");
  const check = key => { if (!isString(key) || !KEY.test(key)) throw new Error("Invalid reservation"); };
  async function prepare() {
    await mkdir(root, { recursive: true, mode: 0o700 });
    if (!(await lstat(root)).isDirectory()) throw new Error("Storage unavailable");
    // Persist the newly created directory before its first fence can dispatch.
    const parent = await open(dataDir, "r");
    try { await parent.sync(); } finally { await parent.close(); }
  }
  return {
    async runExclusive(action) {
      await prepare();
      const lease = path.join(root, ".action");
      await mkdir(lease, { mode: 0o700 });
      try { return await action(); } finally { await rmdir(lease); }
    },
    async reserve(key) {
      check(key);
      await prepare();
      await mkdir(lock, { mode: 0o700 });
      try {
        const names = await readdir(root);
        if (names.includes(key)) return false;
        if (names.filter(name => ![".lock", ".action"].includes(name)).length >= capacity) throw new Error("Reservation capacity reached");
        const fd = await open(path.join(root, key), "wx", 0o600);
        try { await fd.sync(); } finally { await fd.close(); }
        const dir = await open(root, "r");
        try { await dir.sync(); } finally { await dir.close(); }
        return true;
      } finally { await rmdir(lock); }
    },
    async mark(key, kind) {
      check(key);
      if (!["claimed", "already-claimed"].includes(kind)) throw new Error("Invalid result");
      // Diagnostic status only: even partial writes leave the fence intact.
      const fd = await open(path.join(root, key), constants.O_RDWR | constants.O_NOFOLLOW);
      try { await fd.writeFile(kind); await fd.sync(); } finally { await fd.close(); }
    },
  };
}
