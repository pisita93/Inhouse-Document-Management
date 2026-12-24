import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import type { RevisionDTO } from '../../shared/schemas.js';
import { makeTestEnv } from './helpers.js';

describe('POST /api/bulk', () => {
  let env: ReturnType<typeof makeTestEnv>;
  beforeEach(() => {
    env = makeTestEnv();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    env.cleanup();
  });

  async function upload(documentName: string, extra: Record<string, unknown> = {}) {
    const metadata = { documentName, type: 'contract', allowDuplicate: true, ...extra };
    const res = await request(env.app)
      .post('/api/documents')
      .field('metadata', JSON.stringify(metadata))
      .attach('file', env.fixtures.PDF_MIN, 'a.pdf');
    expect(res.status).toBe(201);
    return res.body.id as string;
  }
  async function category(name: string): Promise<string> {
    const res = await request(env.app).post('/api/categories').send({ name });
    return res.body.id as string;
  }
  const bulk = (ids: string[], change: Record<string, unknown>) =>
    request(env.app).post('/api/bulk').send({ ids, change });
  const get = async (id: string) => (await request(env.app).get(`/api/documents/${id}`)).body;
  const tagsOf = async (id: string) =>
    ((await get(id)).tags as Array<{ name: string }>).map((t) => t.name);
  const history = async (id: string): Promise<RevisionDTO[]> =>
    (await request(env.app).get(`/api/documents/${id}/revisions`)).body.items;

  it('sets the category, and notes it in each history', async () => {
    const legal = await category('Legal');
    const a = await upload('A');
    const b = await upload('B', { categoryId: legal });
    const res = await bulk([a, b], { kind: 'category', categoryId: legal });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ done: 2, skipped: [] });
    expect((await get(a)).category).toEqual({ id: legal, name: 'Legal', isRestricted: false });
    expect(await history(a)).toMatchObject([
      { field: 'category', oldValue: null, newValue: 'Legal', changedByName: 'tester' },
    ]);
    expect(await history(b)).toEqual([]); // had it already
  });

  it('clears the category', async () => {
    const a = await upload('A', { categoryId: await category('Legal') });
    expect((await bulk([a], { kind: 'category', categoryId: null })).body.done).toBe(1);
    expect((await get(a)).category).toBeNull();
  });

  it('adds tags to those already there', async () => {
    const a = await upload('A', { tagNames: ['old'] });
    const b = await upload('B', { tagNames: ['new', 'old'] });
    const res = await bulk([a, b], { kind: 'addTags', tagNames: ['New', 'old'] });
    expect(res.body).toEqual({ done: 2, skipped: [] });
    expect(await tagsOf(a)).toEqual(['new', 'old']);
    expect(await history(a)).toMatchObject([
      { field: 'tags', oldValue: 'old', newValue: 'new, old', changedByName: 'tester' },
    ]);
    expect(await history(b)).toEqual([]);
  });

  it('skips a document that would get more than 20 tags', async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => `t${String(i).padStart(2, '0')}`);
    const full = await upload('Full', { tagNames: twenty });
    const ok = await upload('Ok');
    const res = await bulk([full, ok], { kind: 'addTags', tagNames: ['extra'] });
    expect(res.body).toEqual({ done: 1, skipped: [{ id: full, reason: 'TOO_MANY_TAGS' }] });
    expect(await tagsOf(full)).toEqual(twenty);
    expect(await tagsOf(ok)).toEqual(['extra']);
    // Tags it has already don't count.
    expect((await bulk([full], { kind: 'addTags', tagNames: ['t00'] })).body.done).toBe(1);
  });

  it('moves documents to the recycle bin', async () => {
    const a = await upload('A');
    const b = await upload('B');
    const kept = await upload('Kept');
    expect((await bulk([a, b], { kind: 'delete' })).body).toEqual({ done: 2, skipped: [] });
    const list = await request(env.app).get('/api/documents');
    expect(list.body.items.map((d: { id: string }) => d.id)).toEqual([kept]);
    const bin = await request(env.app).get('/api/bin');
    expect(bin.body.items).toHaveLength(2);
    expect(bin.body.items[0].deletedByName).toBe('tester');
  });

  it.each([
    ['category', { kind: 'category', categoryId: null }],
    ['addTags', { kind: 'addTags', tagNames: ['x'] }],
    ['delete', { kind: 'delete' }],
  ])('%s skips what is gone and does the rest', async (_kind, change) => {
    const gone = await upload('Gone');
    await request(env.app).delete(`/api/documents/${gone}`);
    const unknown = randomUUID();
    const ok = await upload('Ok');
    const res = await bulk([gone, unknown, ok], change);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      done: 1,
      skipped: [
        { id: gone, reason: 'GONE' },
        { id: unknown, reason: 'GONE' },
      ],
    });
  });

  it('counts the same document once', async () => {
    const a = await upload('A');
    expect((await bulk([a, a], { kind: 'delete' })).body).toEqual({ done: 1, skipped: [] });
  });

  it('refuses no documents, too many, and what is not an id', async () => {
    const many = Array.from({ length: 101 }, () => randomUUID());
    for (const ids of [[], many, ['x']]) {
      const res = await bulk(ids, { kind: 'delete' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION');
    }
    expect((await bulk(many.slice(1), { kind: 'delete' })).status).toBe(200);
  });

  it('refuses an unknown change, no tags, and a category that is off or unknown', async () => {
    const a = await upload('A');
    const off = await category('Off');
    await request(env.app).patch(`/api/categories/${off}`).send({ disabledAt: '2026-01-01' });
    expect((await bulk([a], { kind: 'rename' })).status).toBe(400);
    expect((await bulk([a], { kind: 'addTags', tagNames: [] })).status).toBe(400);
    for (const categoryId of [off, randomUUID()]) {
      const res = await bulk([a], { kind: 'category', categoryId });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('UNKNOWN_OR_DISABLED_CATEGORY');
    }
    expect((await get(a)).category).toBeNull();
  });

  it('changes nothing when one document fails', async () => {
    const ids = [await upload('A'), await upload('B'), await upload('C')];
    const update = env.repo.update;
    vi.spyOn(env.repo, 'update').mockImplementation((id, ...rest) => {
      if (id === ids[2]) throw new Error('disk full');
      return update(id, ...rest);
    });
    expect((await bulk(ids, { kind: 'addTags', tagNames: ['x'] })).status).toBe(500);
    for (const id of ids) {
      expect(await tagsOf(id)).toEqual([]);
      expect(await history(id)).toEqual([]);
    }
  });

  it('needs a session', async () => {
    const res = await request(env.anonApp)
      .post('/api/bulk')
      .send({ ids: [randomUUID()], change: { kind: 'delete' } });
    expect(res.status).toBe(401);
  });
});
