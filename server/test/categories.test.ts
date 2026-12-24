import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { openDatabase, type DB } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrations.js';
import { createCategoriesRepo } from '../src/db/categoriesRepo.js';
import { makeTestEnv } from './helpers.js';

const ADMIN = { id: 'an-admin', isAdmin: true };

function setupDb() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dms-categories-'));
  fs.mkdirSync(path.join(tmp, 'db'), { recursive: true });
  const db: DB = openDatabase(path.join(tmp, 'db', 'documents.db'));
  runMigrations(db);
  return {
    db,
    tmp,
    cleanup() {
      db.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    },
  };
}

describe('categoriesRepo', () => {
  let env: ReturnType<typeof setupDb>;
  let repo: ReturnType<typeof createCategoriesRepo>;

  beforeEach(() => {
    env = setupDb();
    repo = createCategoriesRepo(env.db);
  });
  afterEach(() => env.cleanup());

  it('list returns empty when no categories exist', () => {
    expect(repo.list({ includeDisabled: false }, ADMIN)).toEqual([]);
  });

  it('create + getById returns DTO with generated UUID', () => {
    const dto = repo.create({ name: 'Finance', sortOrder: 10 });
    expect(dto.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(dto.name).toBe('Finance');
    expect(dto.sortOrder).toBe(10);
    expect(dto.disabledAt).toBeNull();
    const got = repo.getById(dto.id, ADMIN);
    expect(got?.name).toBe('Finance');
  });

  it('list orders by sort_order then name; hides disabled by default', () => {
    const a = repo.create({ name: 'Alpha', sortOrder: 20 });
    repo.create({ name: 'Beta', sortOrder: 10 });
    repo.create({ name: 'Gamma', sortOrder: 30 });
    repo.patch(a.id, { disabledAt: new Date().toISOString() });
    expect(repo.list({ includeDisabled: false }, ADMIN).map((c) => c.name)).toEqual([
      'Beta',
      'Gamma',
    ]);
    expect(repo.list({ includeDisabled: true }, ADMIN).map((c) => c.name)).toEqual([
      'Beta',
      'Alpha',
      'Gamma',
    ]);
  });

  it('patch renames and updates sortOrder/disabledAt', () => {
    const dto = repo.create({ name: 'Old', sortOrder: 0 });
    const updated = repo.patch(dto.id, { name: 'New', sortOrder: 5 });
    expect(updated?.name).toBe('New');
    expect(updated?.sortOrder).toBe(5);
  });

  it('create rejects duplicate name (case-insensitive)', () => {
    repo.create({ name: 'Finance', sortOrder: 0 });
    expect(() => repo.create({ name: 'finance', sortOrder: 0 })).toThrow();
  });

  it('delete removes the row, and says so when there is none', () => {
    const dto = repo.create({ name: 'Temp', sortOrder: 0 });
    expect(repo.delete(dto.id)).toBe('deleted');
    expect(repo.getById(dto.id, ADMIN)).toBeNull();
    expect(repo.delete(dto.id)).toBe('missing');
  });
});

describe('categories routes', () => {
  let env: ReturnType<typeof makeTestEnv>;

  beforeEach(() => {
    env = makeTestEnv();
  });
  afterEach(() => env.cleanup());

  it('GET /api/categories lists active categories', async () => {
    await request(env.app).post('/api/categories').send({ name: 'Finance', sortOrder: 10 });
    await request(env.app).post('/api/categories').send({ name: 'Legal', sortOrder: 20 });
    const res = await request(env.app).get('/api/categories');
    expect(res.status).toBe(200);
    expect(res.body.items.map((c: { name: string }) => c.name)).toEqual(['Finance', 'Legal']);
  });

  it('POST /api/categories creates and returns 201', async () => {
    const res = await request(env.app)
      .post('/api/categories')
      .send({ name: 'Operations', sortOrder: 5 });
    expect(res.status).toBe(201);
    expect(res.body.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(res.body.name).toBe('Operations');
  });

  it('POST duplicate name returns 409 NAME_TAKEN', async () => {
    await request(env.app).post('/api/categories').send({ name: 'Finance' });
    const res = await request(env.app).post('/api/categories').send({ name: 'finance' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('NAME_TAKEN');
  });

  it('PATCH renames; PATCH on missing id returns 404', async () => {
    const created = await request(env.app)
      .post('/api/categories')
      .send({ name: 'Original', sortOrder: 0 });
    const res = await request(env.app)
      .patch(`/api/categories/${created.body.id}`)
      .send({ name: 'Renamed' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Renamed');

    const missing = await request(env.app)
      .patch('/api/categories/00000000-0000-0000-0000-000000000000')
      .send({ name: 'Nope' });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });

  it('DELETE returns 204 and sets documents.category_id to NULL', async () => {
    const cat = await request(env.app).post('/api/categories').send({ name: 'Temp' });
    const categoryId = cat.body.id as string;

    env.db
      .prepare(
        `INSERT INTO documents (
          id, document_name, type, category_id, document_date,
          filename, original_name, mime_type, size_bytes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'doc-1',
        'Doc',
        'other',
        categoryId,
        '2026-05-23',
        'doc-1.pdf',
        'doc.pdf',
        'application/pdf',
        100,
        new Date().toISOString(),
      );

    const del = await request(env.app).delete(`/api/categories/${categoryId}`);
    expect(del.status).toBe(204);

    const row = env.db.prepare('SELECT category_id FROM documents WHERE id = ?').get('doc-1') as {
      category_id: string | null;
    };
    expect(row.category_id).toBeNull();

    const missing = await request(env.app).delete(`/api/categories/${categoryId}`);
    expect(missing.status).toBe(404);
  });
});

describe('restricted categories', () => {
  let env: ReturnType<typeof makeTestEnv>;
  let listed: ReturnType<ReturnType<typeof makeTestEnv>['addUser']>;
  let listedApp: ReturnType<ReturnType<typeof makeTestEnv>['appOf']>;
  let id: string;

  const patch = (body: object, categoryId = id) =>
    request(env.app).patch(`/api/categories/${categoryId}`).send(body);
  const upload = (app: typeof listedApp, categoryId: string | null, name = 'Doc') =>
    request(app)
      .post('/api/documents')
      .field(
        'metadata',
        JSON.stringify({ documentName: name, type: 'contract', categoryId, allowDuplicate: true }),
      )
      .attach('file', env.fixtures.PDF_MIN, 'a.pdf');
  const stored = () => env.categoriesRepo.getById(id, env.admin)!;

  beforeEach(async () => {
    env = makeTestEnv();
    listed = env.addUser('listed', 'member');
    listedApp = env.appOf(listed.id);
    id = env.categoriesRepo.create({ name: 'Payroll', sortOrder: 0 }).id;
    expect((await patch({ isRestricted: true, memberIds: [listed.id] })).status).toBe(200);
  });
  afterEach(() => env.cleanup());

  it('admins see who is on the list and how many documents there are', async () => {
    const doc = await upload(env.app, id);
    await upload(env.app, id);
    await request(env.app).delete(`/api/documents/${doc.body.id}`);
    const res = await request(env.app).get('/api/categories');
    expect(res.body.items).toMatchObject([
      { name: 'Payroll', isRestricted: true, memberIds: [listed.id], documentCount: 2 },
    ]);
  });

  it('a listed member sees the category, but not the list or the count', async () => {
    const { items } = (await request(listedApp).get('/api/categories')).body;
    expect(items).toMatchObject([{ id, name: 'Payroll', isRestricted: true }]);
    expect(items[0]).not.toHaveProperty('memberIds');
    expect(items[0]).not.toHaveProperty('documentCount');
  });

  it("another member doesn't see it, switched off or not", async () => {
    await patch({ disabledAt: new Date().toISOString() });
    for (const query of ['', '?includeDisabled=true']) {
      const res = await request(env.memberApp).get(`/api/categories${query}`);
      expect(res.body.items).toEqual([]);
    }
  });

  it("another member can't put a document in it, and is told what an unknown id is told", async () => {
    const doc = await upload(env.memberApp, null);
    const unknown = '00000000-0000-4000-8000-000000000000';
    const tries = (categoryId: string) => [
      upload(env.memberApp, categoryId),
      request(env.memberApp).patch(`/api/documents/${doc.body.id}`).send({ categoryId }),
      request(env.memberApp)
        .post('/api/bulk')
        .send({ ids: [doc.body.id], change: { kind: 'category', categoryId } }),
    ];
    const hidden = await Promise.all(tries(id));
    const missing = await Promise.all(tries(unknown));
    hidden.forEach((res, i) => {
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('UNKNOWN_OR_DISABLED_CATEGORY');
      expect(JSON.stringify(res.body).replaceAll(id, unknown)).toBe(
        JSON.stringify(missing[i]!.body),
      );
    });
    expect((await upload(listedApp, id)).status).toBe(201);
  });

  it('an empty list means admins only', async () => {
    expect((await patch({ memberIds: [] })).body.memberIds).toEqual([]);
    expect((await request(listedApp).get('/api/categories')).body.items).toEqual([]);
    expect((await request(env.app).get('/api/categories')).body.items).toHaveLength(1);
  });

  it('refuses an unknown person, and changes nothing', async () => {
    const before = stored();
    const unknown = '00000000-0000-4000-8000-000000000000';
    const res = await patch({ name: 'Other', memberIds: [env.member.id, unknown] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('UNKNOWN_USER');
    expect(stored()).toEqual(before);
  });

  it('refuses a list for a category that everyone sees, and changes nothing', async () => {
    const before = stored();
    const refused = await patch({ isRestricted: false, memberIds: [listed.id] });
    expect(refused.status).toBe(400);
    expect(stored()).toEqual(before);
    const open = env.categoriesRepo.create({ name: 'Open', sortOrder: 0 }).id;
    const res = await patch({ name: 'Renamed', memberIds: [listed.id] }, open);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('NOT_RESTRICTED');
    expect(env.categoriesRepo.getById(open, env.admin)?.name).toBe('Open');
  });

  it('a name that is taken changes the list no more than the name', async () => {
    env.categoriesRepo.create({ name: 'Taken', sortOrder: 0 });
    const res = await patch({ name: 'taken', memberIds: [] });
    expect(res.status).toBe(409);
    expect(stored().memberIds).toEqual([listed.id]);
  });

  it('leaves admins off the list, who see it anyway, and takes everyone once', async () => {
    const res = await patch({ memberIds: [env.user.id, listed.id, listed.id] });
    expect(res.status).toBe(200);
    expect(res.body.memberIds).toEqual([listed.id]);
  });

  it('switching it off and on again keeps the list', async () => {
    await patch({ disabledAt: new Date().toISOString() });
    await patch({ disabledAt: null, name: 'Salaries' });
    expect(stored()).toMatchObject({ isRestricted: true, memberIds: [listed.id] });
  });

  it('opening it to everyone forgets the list', async () => {
    expect((await patch({ isRestricted: false })).body).toMatchObject({
      isRestricted: false,
      memberIds: [],
    });
    expect((await request(env.memberApp).get('/api/categories')).body.items).toHaveLength(1);
    expect((await patch({ isRestricted: true })).body.memberIds).toEqual([]);
  });

  it("can't be deleted while it has documents, those in the recycle bin included", async () => {
    const doc = await upload(env.app, id);
    const remove = () => request(env.app).delete(`/api/categories/${id}`);
    const inUse = await remove();
    expect(inUse.status).toBe(409);
    expect(inUse.body.error.code).toBe('CATEGORY_IN_USE');
    await request(env.app).delete(`/api/documents/${doc.body.id}`);
    expect((await remove()).status).toBe(409);
    await request(env.app).delete(`/api/bin/${doc.body.id}`);
    expect((await remove()).status).toBe(204);
  });
});
