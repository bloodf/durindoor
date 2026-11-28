import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { Worker } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ db: null, jar: new Map(), checks: 0, rotate: false }));
vi.mock('next/headers', () => ({ cookies: async () => ({
  get: (key) => state.jar.has(key) ? { value: state.jar.get(key) } : undefined,
  set: (key, value) => state.jar.set(key, value),
}) }));
vi.mock('@/lib/db/driver', () => ({ getAdapter: async () => state.db }));
vi.mock('@/lib/localDb', () => ({ getSettings: async () => ({ password: 'synthetic-hash', passwordSessionEpoch: 'epoch', passkeyMode: 'on' }) }));
vi.mock('@/lib/auth/dashboardSession', () => ({
  getDashboardAuthSession: async () => {
    state.checks += 1;
    // Rotate after the final session validation has observed its epoch, before
    // the repository is entered. The returned session is intentionally stale.
    if (state.rotate && state.checks === 2) state.db.run('UPDATE settings SET data = ? WHERE id = 1', [JSON.stringify({ passwordSessionEpoch: 'rotated' })]);
    return { passwordSessionEpoch: 'epoch' };
  },
  shouldUseSecureCookie: () => true, isUsingDefaultPassword: async () => false,
  verifyDashboardPassword: async () => true, setDashboardAuthCookie: vi.fn(),
}));
vi.mock('@/lib/auth/mfa', () => ({ isMfaEnabled: () => false, verifySecondFactor: async () => ({ ok: true }) }));
vi.mock('@/dashboardGuard', () => ({ isLocalRequest: () => false }));
vi.mock('@/lib/auth/oidc', () => ({ isPasswordLoginAllowed: () => true }));
// Only the external WebAuthn boundary is synthetic. Repository and adapters are real.
vi.mock('@simplewebauthn/server', () => ({
  generateRegistrationOptions: async () => ({ challenge: 'registration', user: { id: 'admin' } }),
  verifyRegistrationResponse: async () => ({ verified: true, registrationInfo: {
    userVerified: true, credential: { id: 'Y3JlZA', publicKey: new Uint8Array([1, 2, 3]), counter: 0 },
  } }),
  generateAuthenticationOptions: vi.fn(), verifyAuthenticationResponse: vi.fn(),
}));
import { POST as options } from '../../src/app/api/auth/passkey/register/options/route.js';
import { POST as verify } from '../../src/app/api/auth/passkey/register/verify/route.js';
import { clearChallenges } from '../../src/lib/auth/passkey.js';
import { createPasskeySync } from '../../src/lib/db/repos/passkeysRepo.js';
import migration from '../../src/lib/db/migrations/040-passkeys.js';

const request = (body) => new Request('https://admin.example/api/auth/passkey', {
  method: 'POST', headers: { origin: 'https://admin.example' }, body: JSON.stringify(body),
});
const credential = { id: 'Y3JlZA', publicKey: 'AQID', rpId: 'admin.example' };
const pgUrl = process.env.DURINDOOR_TEST_PG_URL;
if (!pgUrl && process.env.DURINDOOR_TEST_PG_REQUIRED === '1') throw new Error('Disposable PostgreSQL URL required; refusing to skip');

const adapters = [
  ['better-sqlite3', async (file) => (await import('../../src/lib/db/adapters/betterSqliteAdapter.js')).createBetterSqliteAdapter(file)],
  ['node:sqlite', async (file) => (await import('../../src/lib/db/adapters/nodeSqliteAdapter.js')).createNodeSqliteAdapter(file)],
  ['sql.js', async (file) => (await import('../../src/lib/db/adapters/sqljsAdapter.js')).createSqlJsAdapter(file)],
  ['pg', null],
];
for (const [name, open] of adapters) {
  describe.skipIf(name === 'pg' && !pgUrl)(`atomic enrollment on ${name}`, () => {
    let dir, admin, testUrl;
    const database = `dd_enrollment_${process.pid}_${Date.now()}`;
    beforeAll(async () => {
      if (name !== 'pg') return;
      admin = new pg.Client({ connectionString: pgUrl });
      await admin.connect();
      await admin.query(`CREATE DATABASE ${database}`);
      testUrl = new URL(pgUrl);
      testUrl.pathname = `/${database}`;
    });
    beforeEach(async () => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-enrollment-'));
      if (name === 'pg') {
        const { createPostgresAdapter } = await import('../../src/lib/db/adapters/pgAdapter.js');
        state.db = await createPostgresAdapter({ url: testUrl.toString() });
      } else state.db = await open(path.join(dir, 'data.sqlite'));
      state.db.exec('CREATE TABLE settings (id INTEGER PRIMARY KEY, data TEXT NOT NULL)');
      migration.up(state.db);
      state.db.run('INSERT INTO settings(id, data) VALUES(1, ?)', [JSON.stringify({ passwordSessionEpoch: 'epoch' })]);
      state.jar.clear(); state.jar.set('auth_token', 'synthetic-cookie');
      state.checks = 0; state.rotate = false; clearChallenges();
      vi.stubEnv('BASE_URL', 'https://admin.example');
      vi.stubEnv('NEXT_PUBLIC_BASE_URL', '');
    });
    afterEach(async () => {
      if (name === 'pg') state.db.exec('DROP TABLE passkeys, "passkeySessionRevocations", settings');
      await state.db?.close(); state.db = null;
      fs.rmSync(dir, { recursive: true, force: true });
      vi.unstubAllEnvs(); clearChallenges();
    });
    afterAll(async () => {
      if (admin) {
        await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
        await admin.end();
      }
    });
    it('rejects rotation at the enrollment boundary without inserting, and consumes the challenge', async () => {
      expect((await options(request({ currentPassword: 'synthetic' }))).status).toBe(200);
      state.checks = 0; state.rotate = true;
      const result = await verify(request({ response: { id: 'Y3JlZA' } }));
      expect(result.status).toBe(401);
      expect(await result.json()).toEqual({ error: 'Session changed' });
      expect(state.db.get('SELECT COUNT(*) AS n FROM passkeys').n).toBe(0);
      expect((await verify(request({ response: { id: 'Y3JlZA' } }))).status).toBe(400);
    });
    it('inserts a verified credential with the public response contract and preserves uniqueness', async () => {
      expect((await options(request({ currentPassword: 'synthetic' }))).status).toBe(200);
      const result = await verify(request({ response: { id: 'Y3JlZA' }, name: 'Laptop' }));
      expect(result.status).toBe(200);
      expect(result.headers.get('cache-control')).toBe('no-store');
      const body = await result.json();
      expect(body).toMatchObject({ success: true, passkey: { id: 'Y3JlZA', name: 'Laptop', rpId: 'admin.example' } });
      expect(Object.keys(body.passkey).sort()).toEqual(['backedUp', 'createdAt', 'deviceType', 'id', 'lastUsedAt', 'name', 'rpId']);
      expect(state.db.get('SELECT COUNT(*) AS n FROM passkeys').n).toBe(1);
      expect(createPasskeySync(state.db, credential, { expectedSessionEpoch: 'epoch' })).toMatchObject({ ok: false, status: 409, reason: 'duplicate' });
    });
    it('keeps the capacity guard inside epoch-bound enrollment', () => {
      for (let i = 0; i < 20; i += 1) expect(createPasskeySync(state.db, { ...credential, id: `cred-${i}` }, { expectedSessionEpoch: 'epoch' }).ok).toBe(true);
      expect(createPasskeySync(state.db, credential, { expectedSessionEpoch: 'epoch' })).toMatchObject({ ok: false, status: 409, reason: 'capacity' });
      expect(state.db.get('SELECT COUNT(*) AS n FROM passkeys').n).toBe(20);
    });
    it('locks enrollment against the initial epoch even when settings is absent', () => {
      state.db.run('DELETE FROM settings');
      expect(createPasskeySync(state.db, credential, { expectedSessionEpoch: 'epoch' })).toMatchObject({ ok: false, status: 401 });
      expect(createPasskeySync(state.db, credential, { expectedSessionEpoch: 'initial' }).ok).toBe(true);
    });
    if (name === 'pg') it('waits for an in-flight settings rotation and rejects its old epoch', async () => {
      const require = createRequire(import.meta.url);
      const worker = new Worker(`
        const { parentPort, workerData } = require('node:worker_threads');
        const { Client } = require(workerData.pg);
        (async () => {
          const client = new Client({ connectionString: workerData.url });
          await client.connect();
          await client.query('BEGIN');
          await client.query('UPDATE settings SET data = $1 WHERE id = 1', [JSON.stringify({passwordSessionEpoch:'rotated'})]);
          parentPort.postMessage('locked');
          const deadline = Date.now() + 10000;
          for (;;) {
            const result = await client.query("SELECT 1 FROM pg_locks WHERE NOT granted AND relation = 'settings'::regclass");
            if (result.rowCount > 0) break;
            if (Date.now() > deadline) throw new Error('Enrollment never waited for the settings lock');
            await new Promise(resolve => setTimeout(resolve, 10));
          }
          await client.query('COMMIT'); await client.end(); parentPort.postMessage('committed-after-wait');
        })().catch(error => { throw error; });
      `, { eval: true, workerData: { pg: require.resolve('pg'), url: testUrl.toString() } });
      try {
        await new Promise((resolve, reject) => { worker.once('message', resolve); worker.once('error', reject); });
        const committed = new Promise((resolve, reject) => { worker.once('message', resolve); worker.once('error', reject); });
        expect(createPasskeySync(state.db, credential, { expectedSessionEpoch: 'epoch' })).toMatchObject({ ok: false, status: 401, reason: 'epoch' });
        expect(await committed).toBe('committed-after-wait');
        expect(state.db.get('SELECT COUNT(*) AS n FROM passkeys').n).toBe(0);
      } finally { await worker.terminate(); }
    });
  });
}
