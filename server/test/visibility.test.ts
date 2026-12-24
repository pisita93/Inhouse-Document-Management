import { createHash } from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import type { Express } from 'express';
import request, { type Response } from 'supertest';
import { sweepOrphans } from '../src/storage/orphanSweep.js';
import { purgeExpired } from '../src/bin/purge.js';
import { makeTestEnv } from './helpers.js';
import { listRoutes } from './listRoutes.js';
import { readZip } from './readZip.js';

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

type Env = ReturnType<typeof makeTestEnv>;
type Doc = { id: string; createdAt: string; tags: Array<{ id: string; name: string }> };

let env: Env;
let listedId: string;
/** On the list of the restricted category. */
let listedApp: Express;
let categoryId: string;
/** In the restricted category: two versions, a history, and a tag that nothing else has. */
let hidden: Doc;
/** Without a category. Shares a tag with `hidden`. */
let open: Doc;

const bytes = (comment: string): Buffer =>
  Buffer.concat([env.fixtures.PDF_MIN, Buffer.from(`\n% ${comment}`)]);

const upload = (app: Express, metadata: object, file: Buffer) =>
  request(app)
    .post('/api/documents')
    .field('metadata', JSON.stringify({ type: 'contract', ...metadata }))
    .attach('file', file, 'a.pdf');
const replace = (app: Express, id: string, file: Buffer) =>
  request(app).post(`/api/documents/${id}/file`).attach('file', file, 'b.pdf');
const bulk = (app: Express, ids: string[], change: object) =>
  request(app).post('/api/bulk').send({ ids, change });
const zip = (app: Express, ids: string[]) =>
  request(app)
    .get(`/api/bulk/zip?ids=${ids.join(',')}`)
    .buffer(true)
    .parse((r, done) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => done(null, Buffer.concat(chunks)));
    });
const setList = (memberIds: string[]) => env.categoriesRepo.patch(categoryId, { memberIds });
const storedFiles = () =>
  fs
    .readdirSync(`${env.tmp}/file`, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => f.name)
    .sort();
const namesFor = async (app: Express, query = '') => {
  const { items, total } = (await request(app).get(`/api/documents${query}`)).body;
  expect(total).toBe(items.length);
  return items.map((d: { documentName: string }) => d.documentName).sort();
};

/** The same request for the hidden document and for one that never was: no difference allowed. */
async function expectUnknown(send: (id: string) => PromiseLike<Response>): Promise<void> {
  const [forHidden, forUnknown] = [await send(hidden.id), await send(UNKNOWN_ID)];
  expect(forUnknown.status).toBe(404);
  expect(forHidden.status).toBe(404);
  expect(forHidden.body).toEqual(forUnknown.body);
  const { date: _a, ...headers } = forHidden.headers;
  const { date: _b, ...expected } = forUnknown.headers;
  expect(headers).toEqual(expected);
}

beforeEach(async () => {
  env = makeTestEnv({ backup: true });
  listedId = env.addUser('listed', 'member').id;
  listedApp = env.appOf(listedId);
  categoryId = env.categoriesRepo.create({ name: 'Payroll', sortOrder: 0 }).id;
  env.categoriesRepo.patch(categoryId, { isRestricted: true, memberIds: [listedId] });

  const meta = { documentName: 'Salaries', categoryId, tagNames: ['secret', 'shared'] };
  hidden = (await upload(env.app, { ...meta, note: 'zebra' }, bytes('one'))).body;
  expect((await replace(env.app, hidden.id, bytes('two'))).status).toBe(200);
  open = (await upload(env.app, { documentName: 'Menu', tagNames: ['shared'] }, bytes('menu')))
    .body;
});
afterEach(() => {
  vi.restoreAllMocks();
  env.cleanup();
});

/** What another member gets, and that admins and listed members get the real thing. */
const CHECKS: Record<string, () => Promise<void>> = {
  async list() {
    const tagId = hidden.tags.find((t) => t.name === 'secret')!.id;
    for (const query of ['?q=salaries', '?q=zebra', '?q=payroll', `?categoryId=${categoryId}`]) {
      expect(await namesFor(env.memberApp, query)).toEqual([]);
      expect(await namesFor(listedApp, query)).toEqual(['Salaries']);
      expect(await namesFor(env.app, query)).toEqual(['Salaries']);
    }
    expect(await namesFor(env.memberApp, `?tagIds=${tagId}`)).toEqual([]);
    expect(await namesFor(listedApp, `?tagIds=${tagId}`)).toEqual(['Salaries']);
    expect(await namesFor(env.memberApp)).toEqual(['Menu']);
    expect(await namesFor(listedApp)).toEqual(['Menu', 'Salaries']);
    expect(await namesFor(env.app)).toEqual(['Menu', 'Salaries']);
  },

  async read() {
    const paths = ['', '/file', '/file?inline=1', '/versions', '/revisions'];
    for (const path of [...paths, '/versions/1/file', '/versions/2/file', '/versions/9/file']) {
      await expectUnknown((id) => request(env.memberApp).get(`/api/documents/${id}${path}`));
    }
    for (const app of [env.app, listedApp]) {
      for (const path of [...paths, '/versions/1/file']) {
        const res = await request(app).get(`/api/documents/${hidden.id}${path}`);
        expect(res.status).toBe(200);
      }
      const { body } = await request(app).get(`/api/documents/${hidden.id}`);
      expect(body.category).toEqual({ id: categoryId, name: 'Payroll', isRestricted: true });
    }
  },

  async edit() {
    for (const body of [{ documentName: 'Mine' }, { categoryId: null }, { amount: 'nonsense' }]) {
      await expectUnknown((id) => request(env.memberApp).patch(`/api/documents/${id}`).send(body));
    }
    expect(env.repo.getById(hidden.id, env.admin)?.documentName).toBe('Salaries');
    const patch = (app: Express, documentName: string) =>
      request(app).patch(`/api/documents/${hidden.id}`).send({ documentName });
    expect((await patch(listedApp, 'Wages')).status).toBe(200);
    expect((await patch(env.app, 'Pay')).status).toBe(200);
  },

  async replace() {
    const before = storedFiles();
    await expectUnknown((id) => replace(env.memberApp, id, bytes('three')));
    await expectUnknown((id) => replace(env.memberApp, id, bytes('two'))); // the current file
    expect(storedFiles()).toEqual(before);
    expect((await replace(listedApp, hidden.id, bytes('three'))).status).toBe(200);
  },

  async delete() {
    await expectUnknown((id) => request(env.memberApp).delete(`/api/documents/${id}`));
    expect(env.repo.getById(hidden.id, env.admin)).not.toBeNull();
    const res = await request(listedApp).delete(`/api/documents/${hidden.id}`);
    expect(res.status).toBe(204);
  },

  async bin() {
    await request(env.app).delete(`/api/documents/${hidden.id}`);
    const inBin = async (app: Express) => (await request(app).get('/api/bin')).body.items.length;
    expect(await inBin(env.memberApp)).toBe(0);
    expect(await inBin(listedApp)).toBe(1);
    expect(await inBin(env.app)).toBe(1);
    await expectUnknown((id) => request(env.memberApp).post(`/api/bin/${id}/restore`));
    expect(await inBin(env.app)).toBe(1);
    const res = await request(listedApp).post(`/api/bin/${hidden.id}/restore`);
    expect(res.body.documentName).toBe('Salaries');
  },

  async 'delete for good'() {
    await request(env.app).delete(`/api/documents/${hidden.id}`);
    for (const app of [env.memberApp, listedApp]) {
      expect((await request(app).delete(`/api/bin/${hidden.id}`)).status).toBe(403);
    }
    expect((await request(env.app).delete(`/api/bin/${hidden.id}`)).status).toBe(204);
  },

  async bulk() {
    const ids = [hidden.id, open.id];
    for (const change of [
      { kind: 'category', categoryId: null },
      { kind: 'addTags', tagNames: ['mine'] },
      { kind: 'delete' },
    ]) {
      const res = await bulk(env.memberApp, ids, change);
      expect(res.body).toEqual({ done: 1, skipped: [{ id: hidden.id, reason: 'GONE' }] });
    }
    const doc = env.repo.getById(hidden.id, env.admin);
    expect(doc?.category?.id).toBe(categoryId);
    expect(doc?.tags.map((t) => t.name)).toEqual(['secret', 'shared']);
    expect((await bulk(listedApp, [hidden.id], { kind: 'delete' })).body.done).toBe(1);
  },

  async zip() {
    const both = await zip(env.memberApp, [hidden.id, open.id]);
    expect(readZip(both.body as Buffer).map((e) => e.name)).toEqual(['Menu.pdf']);
    const sent = (id: string) => request(env.memberApp).get(`/api/bulk/zip?ids=${id}`);
    await expectUnknown(sent);
    const listed = await zip(listedApp, [hidden.id, open.id]);
    expect(readZip(listed.body as Buffer)).toHaveLength(2);
  },

  async upload() {
    const res = await upload(env.memberApp, { documentName: 'Copy' }, bytes('two'));
    expect(res.status).toBe(201);
    expect(JSON.stringify(res.body)).not.toContain(hidden.id);
    // The member's own copy is the only one they can be told about.
    const again = await upload(env.memberApp, { documentName: 'Copy 2' }, bytes('two'));
    expect(again.body.error.fields.documentId).toBe(res.body.id);
    const listed = await upload(listedApp, { documentName: 'Copy 3' }, bytes('two'));
    expect(listed.body.error.fields.documentId).toBe(hidden.id);
  },

  async tags() {
    const tagsFor = async (app: Express, query = '') =>
      (await request(app).get(`/api/tags${query}`)).body.items.map(
        (t: { name: string; usageCount: number }) => `${t.name} ${t.usageCount}`,
      );
    expect(await tagsFor(env.memberApp)).toEqual(['shared 1']);
    expect(await tagsFor(env.memberApp, '?q=s')).toEqual(['shared 1']);
    expect(await tagsFor(env.memberApp, '?q=secret')).toEqual([]);
    for (const app of [env.app, listedApp]) {
      expect(await tagsFor(app)).toEqual(['secret 1', 'shared 2']);
      expect(await tagsFor(app, '?q=s')).toEqual(['secret 1', 'shared 2']);
    }
    // Admins manage the tags, so they also see the unused ones.
    env.tagsRepo.upsertByName('unused');
    expect(await tagsFor(env.app, '?q=unused')).toEqual(['unused 0']);
    expect(await tagsFor(listedApp, '?q=unused')).toEqual([]);
  },
};

/** The check above that covers each route. A new route has to be added here. */
const COVERED_BY: Record<string, keyof typeof CHECKS> = {
  'GET /api/documents': 'list',
  'POST /api/documents': 'upload',
  'GET /api/documents/:id': 'read',
  'PATCH /api/documents/:id': 'edit',
  'DELETE /api/documents/:id': 'delete',
  'GET /api/documents/:id/file': 'read',
  'POST /api/documents/:id/file': 'replace',
  'GET /api/documents/:id/revisions': 'read',
  'GET /api/documents/:id/versions': 'read',
  'GET /api/documents/:id/versions/:n/file': 'read',
  'GET /api/bin': 'bin',
  'POST /api/bin/:id/restore': 'bin',
  'DELETE /api/bin/:id': 'delete for good',
  'POST /api/bulk': 'bulk',
  'GET /api/bulk/zip': 'zip',
  'GET /api/tags': 'tags',
};
/** Routes that say nothing about documents, or that only admins can use. See roles.test.ts. */
const NOT_ABOUT_DOCUMENTS =
  /^\w+ \/api\/(health|auth|users|maintenance|categories|document-types)\b|^(POST|PATCH|DELETE) \/api\/tags/;

describe('documents of a restricted category', () => {
  it('each route about documents has a check', () => {
    const routes = listRoutes(env.anonApp).filter((r) => !NOT_ABOUT_DOCUMENTS.test(r));
    expect(routes).toEqual(Object.keys(COVERED_BY).sort());
    expect(new Set(Object.values(COVERED_BY))).toEqual(new Set(Object.keys(CHECKS)));
  });

  it.each(Object.keys(CHECKS))('another member: %s', (name) => CHECKS[name]!());

  it('giving and taking away access works on the next request', async () => {
    const status = async () =>
      (await request(env.memberApp).get(`/api/documents/${hidden.id}`)).status;
    expect(await status()).toBe(404);
    setList([listedId, env.member.id]);
    expect(await status()).toBe(200);
    setList([listedId]);
    expect(await status()).toBe(404);
    env.categoriesRepo.patch(categoryId, { isRestricted: false });
    expect(await status()).toBe(200);
  });

  /** Runs `change` while the file of a request is being written. */
  function duringWrite(change: () => void): void {
    const { write } = env.store;
    vi.spyOn(env.store, 'write').mockImplementationOnce(async (...args) => {
      await write(...args);
      change();
    });
  }

  it('access taken away during an upload: refused, and no file stays', async () => {
    const before = storedFiles();
    duringWrite(() => setList([]));
    const res = await upload(listedApp, { documentName: 'Late', categoryId }, bytes('late'));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('UNKNOWN_OR_DISABLED_CATEGORY');
    expect(storedFiles()).toEqual(before);
    expect(await namesFor(env.app)).toEqual(['Menu', 'Salaries']);
  });

  it('access taken away while a file is replaced: refused, and no file stays', async () => {
    const before = storedFiles();
    duringWrite(() => setList([]));
    const res = await replace(listedApp, hidden.id, bytes('late'));
    expect(res.status).toBe(404);
    expect(storedFiles()).toEqual(before);
    expect(env.fileVersionsRepo.listVersions(hidden.id)).toHaveLength(2);
  });

  it('access taken away while a file is replaced: not told that it is the same file', async () => {
    duringWrite(() => {
      setList([]);
      env.db
        .prepare('UPDATE documents SET file_hash = (SELECT file_hash FROM documents WHERE id = ?)')
        .run(open.id);
    });
    const res = await replace(listedApp, hidden.id, bytes('menu'));
    expect(res.status).toBe(404);
  });

  describe('the account itself changes while a file is sent', () => {
    const demote = () => {
      env.usersRepo.update(env.admin.id, { role: 'member' });
    };
    const switchOff = () => {
      env.usersRepo.update(listedId, { disabledAt: new Date().toISOString() });
    };
    beforeEach(() => {
      env.addUser('second-admin', 'admin'); // there has to be one
    });

    it('an admin made a member can no longer replace a hidden file', async () => {
      const before = storedFiles();
      duringWrite(demote);
      const res = await replace(env.app, hidden.id, bytes('late'));
      expect(res.status).toBe(404);
      expect(JSON.stringify(res.body)).not.toContain('Salaries');
      expect(storedFiles()).toEqual(before);
      expect(env.fileVersionsRepo.listVersions(hidden.id)).toHaveLength(2);
    });

    it('an admin made a member is not told of a hidden copy', async () => {
      duringWrite(() => {
        demote();
        env.db
          .prepare('UPDATE documents SET file_hash = ? WHERE id = ?')
          .run(createHash('sha256').update(bytes('late')).digest('hex'), hidden.id);
      });
      const res = await upload(env.app, { documentName: 'Late' }, bytes('late'));
      expect(res.status).toBe(201);
    });

    it('someone switched off can neither replace nor upload', async () => {
      const before = storedFiles();
      duringWrite(switchOff);
      const replaced = await replace(listedApp, hidden.id, bytes('late'));
      expect(replaced.status).toBe(401);
      env.usersRepo.update(listedId, { disabledAt: null });
      duringWrite(switchOff);
      const uploaded = await upload(listedApp, { documentName: 'Late' }, bytes('late'));
      expect(uploaded.status).toBe(401);
      expect(uploaded.body.error.code).toBe('UNAUTHENTICATED');
      expect(storedFiles()).toEqual(before);
      expect(env.fileVersionsRepo.listVersions(hidden.id)).toHaveLength(2);
    });
  });

  it('a document without a category is for everyone', async () => {
    for (const app of [env.app, listedApp, env.memberApp]) {
      const res = await request(app).get(`/api/documents/${open.id}`);
      expect(res.status).toBe(200);
      expect(res.body.category).toBeNull();
    }
  });

  it('moved to an ordinary category it is for everyone, its history and old files too', async () => {
    const ordinary = env.categoriesRepo.create({ name: 'Office', sortOrder: 0 }).id;
    const move = await request(listedApp)
      .patch(`/api/documents/${hidden.id}`)
      .send({ categoryId: ordinary });
    expect(move.body.category).toEqual({ id: ordinary, name: 'Office', isRestricted: false });
    for (const path of ['', '/file', '/versions/1/file', '/revisions']) {
      const res = await request(env.memberApp).get(`/api/documents/${hidden.id}${path}`);
      expect(res.status).toBe(200);
    }
  });

  it('stored files may not be kept by a shared cache', async () => {
    const res = await request(listedApp).get(`/api/documents/${hidden.id}/file`);
    expect(res.headers['cache-control']).toBe('private, no-cache');
  });

  it('the backup copies its files, and the clean-ups treat it like any other', async () => {
    const filesOfHidden = [
      env.repo.getById(hidden.id, env.admin)!.filename,
      ...env.fileVersionsRepo.archivedFilenames(hidden.id),
    ];
    await env.backup!.run();
    const copied = fs
      .readdirSync(`${env.tmp}-backup`, { recursive: true })
      .map((f) => String(f).split(/[\\/]/).pop());
    expect(copied).toEqual(expect.arrayContaining(filesOfHidden));

    const before = storedFiles();
    await sweepOrphans({
      fileRoot: `${env.tmp}/file`,
      knownIds: new Set(env.fileVersionsRepo.allFileStems()),
      minAgeMs: 0,
    });
    expect(storedFiles()).toEqual(before);

    const longAgo = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();
    env.repo.softDelete(hidden.id, env.admin, longAgo);
    await purgeExpired(env, new Date());
    expect(storedFiles().filter((f) => filesOfHidden.includes(f))).toEqual([]);
  });
});
