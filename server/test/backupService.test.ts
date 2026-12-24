import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { makeTestEnv } from './helpers.js';
import { addDocument, CREATED_AT, uuid } from './backupHelpers.js';
import { createBackupService, type BackupService } from '../src/backup/service.js';
import * as snapshot from '../src/backup/snapshot.js';
import * as cleanUpModule from '../src/backup/cleanUp.js';
import { openDatabase, type DB } from '../src/db/connection.js';
import { createDocumentsRepo } from '../src/db/documentsRepo.js';
import { ListQuerySchema } from '../../shared/schemas.js';

// The real functions, wrapped so that single tests can make them fail.
vi.mock('../src/backup/snapshot.js', async (importOriginal) => {
  const original = await importOriginal<typeof snapshot>();
  return { ...original, createSnapshot: vi.fn(original.createSnapshot) };
});
vi.mock('../src/backup/cleanUp.js', async (importOriginal) => {
  const original = await importOriginal<typeof cleanUpModule>();
  return { ...original, cleanUp: vi.fn(original.cleanUp) };
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

let env: ReturnType<typeof makeTestEnv>;
let backupDir: string;
let now: Date;

beforeEach(() => {
  env = makeTestEnv();
  backupDir = path.join(env.tmp, 'backup');
  fs.mkdirSync(backupDir);
  now = new Date(2026, 0, 15, 2, 0, 0);
});
afterEach(() => {
  vi.restoreAllMocks();
  env.cleanup();
});

function makeService(opts: Partial<Parameters<typeof createBackupService>[0]> = {}): BackupService {
  return createBackupService({
    db: env.db,
    live: env.store,
    fileVersionsRepo: env.fileVersionsRepo,
    backupDir,
    now: () => now,
    ...opts,
  });
}
const later = (ms: number): void => {
  now = new Date(now.getTime() + ms);
};
const resultFile = (): string => path.join(backupDir, 'last-backup.json');

describe('backup service', () => {
  it("writes tonight's database, the files and the result, and reports them", async () => {
    await addDocument(env, { id: uuid(1), bytes: Buffer.from('12345') });
    const service = makeService();
    expect(service.lastAttemptAt()).toBeNull();

    const run = service.run();
    expect(service.status().running).toBe(true);
    await run;

    expect(service.status()).toEqual({
      configured: true,
      running: false,
      overdue: false,
      lastSuccessAt: now.toISOString(),
      fileCount: 1,
      totalBytes: 5,
      missingFiles: 0,
      lastError: null,
    });
    expect(service.lastAttemptAt()).toEqual(now);
    expect(fs.readdirSync(path.join(backupDir, 'db'))).toEqual(['nightly-20260115.db']);
    expect(fs.existsSync(path.join(backupDir, 'file', '2026', '01', `${uuid(1)}.pdf`))).toBe(true);
    expect(fs.readdirSync(backupDir).sort()).toEqual(['db', 'file', 'last-backup.json']);
  });

  it('a new service reads the last result', async () => {
    await addDocument(env, { id: uuid(1) });
    const first = makeService();
    await first.run();
    expect(makeService().status()).toEqual(first.status());
  });

  it.each(['{"lastSuccessAt": "2026-', '{"lastSuccessAt": "yesterday"}', ''])(
    'counts a corrupt last-backup.json as no backup yet: %j',
    (text) => {
      fs.writeFileSync(resultFile(), text);
      expect(makeService().status()).toMatchObject({ lastSuccessAt: null, lastError: null });
    },
  );

  it('a second run while one is going returns null', async () => {
    const service = makeService();
    const run = service.run();
    expect(service.run()).toBeNull();
    await run;
    await expect(service.run()).resolves.toBeUndefined();
  });

  it('a failed run keeps the last good result, and the next good run clears the error', async () => {
    let free = Number.MAX_SAFE_INTEGER;
    const service = makeService({ freeBytes: async () => free });
    await service.run();
    const goodAt = now.toISOString();

    later(24 * HOUR);
    free = 0;
    await service.run();
    expect(service.status()).toMatchObject({
      running: false,
      lastSuccessAt: goodAt,
      lastError: { code: 'NO_SPACE', neededBytes: expect.any(Number) },
    });
    expect(service.status().lastError!.neededBytes).toBeGreaterThan(2 * 1024 ** 3);
    expect(makeService().status().lastError?.code).toBe('NO_SPACE');

    free = Number.MAX_SAFE_INTEGER;
    await service.run();
    expect(service.status()).toMatchObject({ lastSuccessAt: now.toISOString(), lastError: null });
  });

  it.each([
    [new snapshot.DamagedDatabaseError('row 1 missing'), { code: 'DATABASE_DAMAGED' }],
    [Object.assign(new Error('disk full'), { code: 'ENOSPC' }), { code: 'NO_SPACE' }],
    [Object.assign(new Error('disk full'), { code: 'SQLITE_FULL' }), { code: 'NO_SPACE' }],
    [new Error('something else'), { code: 'FAILED' }],
  ])('reports %s', async (error, expected) => {
    vi.mocked(snapshot.createSnapshot).mockRejectedValueOnce(error);
    const service = makeService();
    await service.run();
    expect(service.status().lastError).toEqual(expected);
  });

  it.each([
    ['is missing', () => fs.rmdirSync(backupDir)],
    [
      'is a plain file',
      () => {
        fs.rmdirSync(backupDir);
        fs.writeFileSync(backupDir, 'x');
      },
    ],
    [
      "can't be written to",
      () =>
        vi
          .spyOn(fsp, 'writeFile')
          .mockRejectedValue(Object.assign(new Error('read-only'), { code: 'EROFS' })),
    ],
  ])('reports FOLDER_UNAVAILABLE when the folder %s', async (_name, arrange) => {
    arrange();
    const service = makeService();
    await service.run();
    expect(service.status()).toMatchObject({
      lastSuccessAt: null,
      lastError: { code: 'FOLDER_UNAVAILABLE' },
    });
  });

  it('a document deleted, and one uploaded, during the run are not reported missing', async () => {
    await addDocument(env, { id: uuid(1) });
    const { createSnapshot } = await vi.importActual<typeof snapshot>('../src/backup/snapshot.js');
    vi.mocked(snapshot.createSnapshot).mockImplementationOnce(async (db, target) => {
      await createSnapshot(db, target);
      env.db.prepare('DELETE FROM documents WHERE id = ?').run(uuid(1));
      await env.store.unlink(uuid(1), 'pdf', CREATED_AT);
      await addDocument(env, { id: uuid(2) });
    });
    const service = makeService();
    await service.run();
    expect(service.status()).toMatchObject({ missingFiles: 0, lastError: null, fileCount: 0 });
  });

  it('a run with missing files counts as good', async () => {
    await addDocument(env, { id: uuid(1), bytes: null });
    const service = makeService();
    await service.run();
    expect(service.status()).toMatchObject({
      lastSuccessAt: now.toISOString(),
      missingFiles: 1,
      lastError: null,
    });
  });

  it('a clean-up failure still counts as good', async () => {
    vi.mocked(cleanUpModule.cleanUp).mockRejectedValueOnce(new Error('unreadable'));
    const service = makeService();
    await service.run();
    expect(service.status()).toMatchObject({
      lastSuccessAt: now.toISOString(),
      lastError: null,
    });
  });

  it('a second backup on the day of a mistaken delete keeps the deleted files', async () => {
    const file = path.join(backupDir, 'file', '2026', '01', `${uuid(1)}.pdf`);
    await addDocument(env, { id: uuid(1) });
    const service = makeService();
    await service.run();

    env.repo.reset();
    await env.store.reset();
    later(8 * HOUR);
    await service.run();
    expect(fs.existsSync(file)).toBe(true);
    expect(fs.readdirSync(path.join(backupDir, 'db'))).toEqual([
      'nightly-20260115-100000.db',
      'nightly-20260115.db',
    ]);

    // Nor does the next night remove them.
    later(16 * HOUR);
    await service.run();
    expect(fs.existsSync(file)).toBe(true);
  });

  it('hourly retries do not pile up databases', async () => {
    await addDocument(env, { id: uuid(1) });
    let checks = 0;
    // Enough space for the database, never for the files.
    const service = makeService({
      freeBytes: async () => (checks++ % 2 === 0 ? Number.MAX_SAFE_INTEGER : 0),
    });
    for (let i = 0; i < 3; i++) {
      await service.run();
      expect(service.status().lastError?.code).toBe('NO_SPACE');
      later(HOUR);
    }
    expect(fs.readdirSync(path.join(backupDir, 'db'))).toEqual(['nightly-20260115.db']);
  });

  it('a full disk still removes expired copies, so the next try has more space', async () => {
    const dbDir = path.join(backupDir, 'db');
    const service = makeService();
    await service.run();
    const oldest = path.join(dbDir, 'nightly-20260115.db');
    for (let day = 1; day < 30; day++) {
      const date = new Date(2026, 0, 15 + day);
      const name = `nightly-2026${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}.db`;
      fs.copyFileSync(oldest, path.join(dbDir, name));
    }
    expect(fs.readdirSync(dbDir)).toHaveLength(30);

    // Enough space for the database on day 31, but not for the new file.
    later(30 * 24 * HOUR);
    await addDocument(env, { id: uuid(1) });
    let checks = 0;
    const full = makeService({
      freeBytes: async () => (checks++ === 0 ? Number.MAX_SAFE_INTEGER : 0),
    });
    await full.run();
    expect(full.status().lastError?.code).toBe('NO_SPACE');
    expect(fs.existsSync(oldest)).toBe(false);
    expect(fs.readdirSync(dbDir)).toHaveLength(30);
  });

  it('removes nothing after any other failure', async () => {
    vi.mocked(cleanUpModule.cleanUp).mockClear();
    vi.mocked(snapshot.createSnapshot).mockRejectedValueOnce(new Error('something else'));
    await makeService().run();
    expect(cleanUpModule.cleanUp).not.toHaveBeenCalled();
  });

  it('is overdue 48 hours after the last good backup', async () => {
    const service = makeService();
    await service.run();
    later(47 * HOUR);
    expect(service.status().overdue).toBe(false);
    later(2 * HOUR);
    expect(service.status().overdue).toBe(true);
  });

  it('is overdue after an hour of uptime with no backup ever', () => {
    const service = makeService();
    later(59 * MINUTE);
    expect(service.status().overdue).toBe(false);
    later(2 * MINUTE);
    expect(service.status().overdue).toBe(true);
  });
});

/** Every row of every table, search index included. */
function dump(db: DB): Record<string, unknown[]> {
  const tables = db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
    .all() as Array<{ name: string }>;
  return Object.fromEntries(
    tables.map((t) => [t.name, db.prepare(`SELECT * FROM ${t.name}`).all()]),
  );
}

/** Every file below `dir`, by relative path. */
function filesBelow(dir: string): Record<string, string> {
  const names = fs.readdirSync(dir, { recursive: true }) as string[];
  const files = names.filter((n) => fs.statSync(path.join(dir, n)).isFile()).sort();
  return Object.fromEntries(files.map((n) => [n, fs.readFileSync(path.join(dir, n), 'base64')]));
}

it('round trip: a restored backup equals the original', async () => {
  const uploaded = await request(env.app)
    .post('/api/documents')
    .field(
      'metadata',
      JSON.stringify({
        documentName: 'ใบเสนอราคา 2569',
        type: 'contract',
        tagNames: ['q1', 'home'],
      }),
    )
    .attach('file', env.fixtures.PNG_1x1, 'v1.png');
  expect(uploaded.status).toBe(201);
  const replaced = await request(env.app)
    .post(`/api/documents/${uploaded.body.id}/file`)
    .attach('file', env.fixtures.PDF_MIN, 'v2.pdf');
  expect(replaced.status).toBe(200);
  await addDocument(env, { id: uuid(1), name: 'Second', tagNames: ['home'] });

  await makeService().run();
  const before = { rows: dump(env.db), files: filesBelow(path.join(env.tmp, 'file')) };
  expect(Object.keys(before.files)).toHaveLength(3);
  env.repo.reset();
  await env.store.reset();

  // README, "Everything": a new folder with file/ and the nightly copy as db/receipts.db.
  const restored = path.join(env.tmp, 'restored');
  fs.cpSync(path.join(backupDir, 'file'), path.join(restored, 'file'), { recursive: true });
  fs.mkdirSync(path.join(restored, 'db'));
  fs.copyFileSync(
    path.join(backupDir, 'db', 'nightly-20260115.db'),
    path.join(restored, 'db', 'receipts.db'),
  );

  const db = openDatabase(path.join(restored, 'db', 'receipts.db'));
  try {
    expect(dump(db)).toEqual(before.rows);
    expect(filesBelow(path.join(restored, 'file'))).toEqual(before.files);
    const found = createDocumentsRepo(db).list(
      ListQuerySchema.parse({ q: 'ใบเสนอราคา' }),
      env.admin,
    );
    expect(found.items.map((d) => d.id)).toEqual([uploaded.body.id]);
  } finally {
    db.close();
  }
});
