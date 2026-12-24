import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import { makeTestEnv } from './helpers.js';
import { splitFilename } from '../src/storage/fileStore.js';

describe('DELETE /api/documents/:id', () => {
  let env: ReturnType<typeof makeTestEnv>;

  beforeEach(() => {
    env = makeTestEnv();
  });
  afterEach(() => env.cleanup());

  async function uploadAndGetId(): Promise<string> {
    const res = await request(env.app)
      .post('/api/documents')
      .field(
        'metadata',
        JSON.stringify({
          documentName: 'D',
          type: 'invoice',
          invoiceDate: '2026-01-15',
          amount: 1,
          currency: 'THB',
        }),
      )
      .attach('file', env.fixtures.PDF_MIN, 'x.pdf');
    return res.body.id;
  }

  it('hides the document and keeps the file for the recycle bin', async () => {
    const id = await uploadAndGetId();
    const dto = env.repo.getById(id, env.admin)!;
    const yyyy = dto.createdAt.slice(0, 4);
    const mm = dto.createdAt.slice(5, 7);
    const res = await request(env.app).delete(`/api/documents/${id}`);
    expect(res.status).toBe(204);
    expect(env.repo.getById(id, env.admin)).toBeNull();
    expect(fs.existsSync(path.join(env.tmp, 'file', yyyy, mm, dto.filename))).toBe(true);
  });

  it('returns 204 even if the file is already gone (orphan tolerance)', async () => {
    const id = await uploadAndGetId();
    const dto = env.repo.getById(id, env.admin)!;
    const yyyy = dto.createdAt.slice(0, 4);
    const mm = dto.createdAt.slice(5, 7);
    fs.unlinkSync(path.join(env.tmp, 'file', yyyy, mm, dto.filename));
    const res = await request(env.app).delete(`/api/documents/${id}`);
    expect(res.status).toBe(204);
    expect(env.repo.getById(id, env.admin)).toBeNull();
  });

  it('returns 404 for unknown id', async () => {
    const res = await request(env.app).delete(
      '/api/documents/00000000-0000-4000-8000-000000000000',
    );
    expect(res.status).toBe(404);
  });

  it('is no longer found by search', async () => {
    const id = await uploadAndGetId();
    await request(env.app).delete(`/api/documents/${id}`);
    const search = await request(env.app).get('/api/documents?q=D');
    expect(search.body.total).toBe(0);
  });

  it('deleting it from the bin removes the current and every archived file', async () => {
    const id = await uploadAndGetId();
    const first = env.repo.getById(id, env.admin)!;
    await request(env.app)
      .post(`/api/documents/${id}/file`)
      .attach('file', env.fixtures.PNG_1x1, 'v2.png');
    const second = await request(env.app)
      .post(`/api/documents/${id}/file`)
      .attach('file', env.fixtures.PDF_MIN, 'v3.pdf');
    const filenames = [
      first.filename,
      env.fileVersionsRepo.getVersion(id, 2)!.filename,
      second.body.filename,
    ];

    const res = await request(env.app).delete(`/api/documents/${id}`);
    expect(res.status).toBe(204);
    expect((await request(env.app).delete(`/api/bin/${id}`)).status).toBe(204);
    for (const name of filenames) {
      const { stem, ext } = splitFilename(name);
      expect(env.store.exists(stem, ext, first.createdAt), name).toBe(false);
    }
  });
});
