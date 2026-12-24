import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { deleteForever, purgeExpired, startPurgeSchedule } from '../src/bin/purge.js';
import { sweepOrphans } from '../src/storage/orphanSweep.js';
import { openDatabase } from '../src/db/connection.js';
import { createDocumentsRepo } from '../src/db/documentsRepo.js';
import { createFileVersionsRepo } from '../src/db/fileVersionsRepo.js';
import { createFileStore, splitFilename } from '../src/storage/fileStore.js';
import { makeTestEnv } from './helpers.js';
import { addDocument, CREATED_AT, uuid } from './backupHelpers.js';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const NOW = new Date('2026-03-31T12:00:00.000Z');
const daysAgo = (n: number): string => new Date(NOW.getTime() - n * DAY).toISOString();

let env: ReturnType<typeof makeTestEnv>;
beforeEach(() => {
  env = makeTestEnv({ backup: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  env.cleanup();
});

const deps = () => ({
  repo: env.repo,
  fileVersionsRepo: env.fileVersionsRepo,
  store: env.store,
});
const live = (n: number): string => env.store.derivePath(uuid(n), 'pdf', CREATED_AT);

/** A document with a category, a tag, a note, an edit in its history and one replaced file. */
async function addFullDocument() {
  const category = env.categoriesRepo.create({ name: 'Property', sortOrder: 1 });
  const created = await request(env.app)
    .post('/api/documents')
    .field(
      'metadata',
      JSON.stringify({
        documentName: 'สัญญาเช่า',
        type: 'contract',
        categoryId: category.id,
        tagNames: ['home'],
        note: 'signed',
      }),
    )
    .attach('file', env.fixtures.PNG_1x1, 'v1.png');
  const id = created.body.id as string;
  await request(env.app)
    .post(`/api/documents/${id}/file`)
    .attach('file', env.fixtures.PDF_MIN, 'v2.pdf');
  await request(env.app).patch(`/api/documents/${id}`).send({ note: 'signed twice' });
  const doc = env.repo.getById(id, env.admin)!;
  const files = [doc.filename, ...env.fileVersionsRepo.archivedFilenames(id)].map((name) => {
    const { stem, ext } = splitFilename(name);
    return env.store.derivePath(stem, ext, doc.createdAt);
  });
  expect(files).toHaveLength(2);
  return { id, categoryId: category.id, files };
}

describe('deleting', () => {
  it('hides the document everywhere and keeps its files', async () => {
    const { id, files } = await addFullDocument();
    const { app } = env;
    expect((await request(app).delete(`/api/documents/${id}`)).status).toBe(204);

    expect((await request(app).get('/api/documents')).body.total).toBe(0);
    expect((await request(app).get('/api/documents').query({ q: 'เช่า' })).body.total).toBe(0);
    const tags = (await request(app).get('/api/tags')).body.items;
    expect(tags).toMatchObject([{ name: 'home', usageCount: 0 }]);
    const found = (await request(app).get('/api/tags').query({ q: 'home' })).body.items;
    expect(found).toMatchObject([{ name: 'home', usageCount: 0 }]);

    const url = `/api/documents/${id}`;
    const answers = {
      page: await request(app).get(url),
      file: await request(app).get(`${url}/file`),
      versions: await request(app).get(`${url}/versions`),
      'old file': await request(app).get(`${url}/versions/1/file`),
      history: await request(app).get(`${url}/revisions`),
      edit: await request(app).patch(url).send({ note: 'x' }),
      replace: await request(app)
        .post(`${url}/file`)
        .attach('file', env.fixtures.PDF_MIN, 'v3.pdf'),
      'delete again': await request(app).delete(url),
    };
    for (const [name, res] of Object.entries(answers)) expect(res.status, name).toBe(404);

    for (const file of files) expect(fs.existsSync(file)).toBe(true);
    const report = await sweepOrphans({
      fileRoot: path.join(env.tmp, 'file'),
      knownIds: new Set(env.fileVersionsRepo.allFileStems()),
      minAgeMs: 0,
    });
    expect(report.removed).toBe(0);
  });

  it('a replacement that was uploading when the document was deleted is refused', async () => {
    await addDocument(env, { id: uuid(1) });
    env.repo.softDelete(uuid(1), env.admin, daysAgo(1));
    const next = {
      filename: `${uuid(2)}.pdf`,
      originalName: 'b.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1,
      fileHash: 'not-read',
    };
    expect(env.fileVersionsRepo.replaceFile(uuid(1), next, daysAgo(0), env.admin)).toBeNull();
    expect(env.fileVersionsRepo.listVersions(uuid(1))).toEqual([]);
  });

  it('the backup still copies the files', async () => {
    await addDocument(env, { id: uuid(1) });
    await request(env.app).delete(`/api/documents/${uuid(1)}`);
    await env.backup!.run();
    expect(env.backup!.status()).toMatchObject({ fileCount: 1, missingFiles: 0 });
  });
});

describe('the bin', () => {
  it('lists what was deleted, newest first, with who and until when', async () => {
    for (const n of [1, 2, 3]) await addDocument(env, { id: uuid(n), name: `Doc ${n}` });
    env.repo.softDelete(uuid(1), env.admin, '2026-03-01T10:00:00.000Z');
    env.repo.softDelete(uuid(2), env.admin, '2026-03-02T10:00:00.000Z');
    const res = await request(env.app).get('/api/bin');
    expect(res.status).toBe(200);
    expect(res.body.items.map((d: { id: string }) => d.id)).toEqual([uuid(2), uuid(1)]);
    expect(res.body.items[1]).toEqual({
      id: uuid(1),
      documentName: 'Doc 1',
      mimeType: 'application/pdf',
      deletedAt: '2026-03-01T10:00:00.000Z',
      deletedByName: 'tester',
      expiresAt: '2026-03-31T10:00:00.000Z',
    });
  });

  it('restores everything', async () => {
    const { id, files } = await addFullDocument();
    const read = async () => ({
      doc: (await request(env.app).get(`/api/documents/${id}`)).body,
      history: (await request(env.app).get(`/api/documents/${id}/revisions`)).body,
      versions: (await request(env.app).get(`/api/documents/${id}/versions`)).body,
    });
    const before = await read();
    await request(env.app).delete(`/api/documents/${id}`);

    const res = await request(env.app).post(`/api/bin/${id}/restore`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(before.doc);
    expect(await read()).toEqual(before);
    expect((await request(env.app).get('/api/documents')).body.total).toBe(1);
    expect((await request(env.app).get('/api/bin')).body.items).toEqual([]);
    const old = await request(env.app).get(`/api/documents/${id}/versions/1/file`);
    expect(old.status).toBe(200);
    expect(Buffer.compare(old.body, env.fixtures.PNG_1x1)).toBe(0);
    expect(files.every((f) => fs.existsSync(f))).toBe(true);
  });

  it('restores without a category that was deleted meanwhile', async () => {
    const { id, categoryId } = await addFullDocument();
    await request(env.app).delete(`/api/documents/${id}`);
    expect((await request(env.app).delete(`/api/categories/${categoryId}`)).status).toBe(204);
    const res = await request(env.app).post(`/api/bin/${id}/restore`);
    expect(res.body).toMatchObject({ category: null, tags: [{ name: 'home' }] });
  });

  it('delete forever removes the row and every file', async () => {
    const { id, files } = await addFullDocument();
    await request(env.app).delete(`/api/documents/${id}`);
    expect((await request(env.app).delete(`/api/bin/${id}`)).status).toBe(204);
    for (const file of files) expect(fs.existsSync(file)).toBe(false);
    expect(env.fileVersionsRepo.allFileStems()).toEqual([]);
    expect((await request(env.app).get('/api/bin')).body.items).toEqual([]);
    expect((await request(env.app).post(`/api/bin/${id}/restore`)).status).toBe(404);
  });

  it('answers 404 for a document that is not in the bin, and leaves it alone', async () => {
    await addDocument(env, { id: uuid(1) });
    for (const id of [uuid(1), uuid(9)]) {
      expect((await request(env.app).post(`/api/bin/${id}/restore`)).status).toBe(404);
      expect((await request(env.app).delete(`/api/bin/${id}`)).status).toBe(404);
    }
    expect(env.repo.getById(uuid(1), env.admin)).not.toBeNull();
    expect(fs.existsSync(live(1))).toBe(true);
  });

  it('needs a session', async () => {
    const { anonApp } = env;
    expect((await request(anonApp).get('/api/bin')).status).toBe(401);
    expect((await request(anonApp).post(`/api/bin/${uuid(1)}/restore`)).status).toBe(401);
    expect((await request(anonApp).delete(`/api/bin/${uuid(1)}`)).status).toBe(401);
  });
});

describe('purge', () => {
  it('removes documents after 30 days, not before', async () => {
    for (const n of [1, 2, 3]) await addDocument(env, { id: uuid(n) });
    env.repo.softDelete(uuid(1), env.admin, daysAgo(31));
    env.repo.softDelete(uuid(2), env.admin, daysAgo(29));
    expect(await purgeExpired(deps(), NOW)).toBe(1);
    expect(env.repo.listDeleted(env.admin).map((d) => d.id)).toEqual([uuid(2)]);
    expect([1, 2, 3].map((n) => fs.existsSync(live(n)))).toEqual([false, true, true]);
  });

  it('spares a document restored, or deleted again, after the purge looked', async () => {
    for (const n of [1, 2]) await addDocument(env, { id: uuid(n) });
    for (const n of [1, 2]) env.repo.softDelete(uuid(n), env.admin, daysAgo(31));
    const { expiredIds } = env.repo;
    vi.spyOn(env.repo, 'expiredIds').mockImplementation((before) => {
      const ids = expiredIds(before);
      env.repo.restore(uuid(1), env.admin);
      env.repo.restore(uuid(2), env.admin);
      env.repo.softDelete(uuid(2), env.admin, daysAgo(0));
      return ids;
    });
    expect(await purgeExpired(deps(), NOW)).toBe(0);
    expect(env.repo.getById(uuid(1), env.admin)).not.toBeNull();
    expect(env.repo.listDeleted(env.admin).map((d) => d.id)).toEqual([uuid(2)]);
    expect(fs.existsSync(live(1)) && fs.existsSync(live(2))).toBe(true);
  });

  it("a file that can't be removed doesn't stop the others", async () => {
    const { id, files } = await addFullDocument();
    await addDocument(env, { id: uuid(1) });
    env.repo.softDelete(id, env.admin, daysAgo(32));
    env.repo.softDelete(uuid(1), env.admin, daysAgo(31));
    const { unlink } = env.store;
    const spy = vi.spyOn(env.store, 'unlink').mockImplementation(async (...args) => {
      if (spy.mock.calls.length === 1) throw new Error('in use');
      return unlink(...args);
    });
    expect(await purgeExpired(deps(), NOW)).toBe(2);
    expect(env.repo.listDeleted(env.admin)).toEqual([]);
    expect(files.filter((f) => fs.existsSync(f))).toHaveLength(1);
    expect(fs.existsSync(live(1))).toBe(false);
  });

  it("a document that can't be removed doesn't stop the others", async () => {
    for (const n of [1, 2]) await addDocument(env, { id: uuid(n) });
    for (const n of [1, 2]) env.repo.softDelete(uuid(n), env.admin, daysAgo(31));
    vi.spyOn(env.repo, 'deleteForever').mockImplementationOnce(() => {
      throw new Error('database is locked');
    });
    expect(await purgeExpired(deps(), NOW)).toBe(1);
    expect(env.repo.listDeleted(env.admin)).toHaveLength(1);
  });

  it('deleteForever says whether the document was in the bin', async () => {
    await addDocument(env, { id: uuid(1) });
    expect(await deleteForever(deps(), uuid(1))).toBe(false);
    env.repo.softDelete(uuid(1), env.admin, daysAgo(0));
    expect(await deleteForever(deps(), uuid(1))).toBe(true);
  });

  it('waits a day after startup, then runs every hour until stopped, and survives a failure', () => {
    vi.useFakeTimers({ now: NOW });
    const expiredIds = vi.spyOn(env.repo, 'expiredIds').mockImplementationOnce(() => {
      throw new Error('database is locked');
    });
    const stop = startPurgeSchedule(deps());
    vi.advanceTimersByTime(DAY - 1);
    expect(expiredIds).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(expiredIds).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(HOUR);
    expect(expiredIds).toHaveBeenCalledTimes(2);
    expect(expiredIds).toHaveBeenLastCalledWith(
      new Date(NOW.getTime() + HOUR - 29 * DAY).toISOString(),
    );
    stop();
    vi.advanceTimersByTime(5 * HOUR);
    expect(expiredIds).toHaveBeenCalledTimes(2);
  });

  it('stopped within the first day, never runs', () => {
    vi.useFakeTimers({ now: NOW });
    const expiredIds = vi.spyOn(env.repo, 'expiredIds');
    startPurgeSchedule(deps())();
    vi.advanceTimersByTime(3 * DAY);
    expect(expiredIds).not.toHaveBeenCalled();
  });
});

it('a document gone from the bin can be restored from a backup of a night it was in the bin', async () => {
  await addDocument(env, { id: uuid(1), bytes: Buffer.from('lease') });
  env.repo.softDelete(uuid(1), env.admin, daysAgo(31));
  await env.backup!.run();
  await purgeExpired(deps(), NOW);
  expect(fs.existsSync(live(1))).toBe(false);

  // The README's steps: a new folder with the backed-up files and that night's database.
  const from = `${env.tmp}-backup`;
  const to = path.join(env.tmp, 'restored');
  const night = fs.readdirSync(path.join(from, 'db')).find((f) => f.startsWith('nightly-'))!;
  fs.mkdirSync(path.join(to, 'db'), { recursive: true });
  fs.cpSync(path.join(from, 'file'), path.join(to, 'file'), { recursive: true });
  fs.copyFileSync(path.join(from, 'db', night), path.join(to, 'db', 'receipts.db'));
  const db = openDatabase(path.join(to, 'db', 'receipts.db'));
  const store = createFileStore(path.join(to, 'file'));
  const ADMIN = { id: 'an-admin', isAdmin: true };
  const repo = createDocumentsRepo(db);
  const stop = startPurgeSchedule({ repo, fileVersionsRepo: createFileVersionsRepo(db), store });
  try {
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(repo.restore(uuid(1), ADMIN)).toBe(true);
    expect(repo.getById(uuid(1), ADMIN)?.documentName).toBe('Document');
    expect(fs.readFileSync(store.derivePath(uuid(1), 'pdf', CREATED_AT), 'utf8')).toBe('lease');
  } finally {
    stop();
    db.close();
  }
});
