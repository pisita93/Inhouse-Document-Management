import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import { makeTestEnv } from './helpers.js';
import { splitFilename } from '../src/storage/fileStore.js';

describe('file version routes', () => {
  let env: ReturnType<typeof makeTestEnv>;
  let id: string;
  let createdAt: string;
  let v1Filename: string;

  beforeEach(async () => {
    env = makeTestEnv();
    const res = await request(env.app)
      .post('/api/documents')
      .field('metadata', JSON.stringify({ documentName: 'Doc', type: 'contract' }))
      .attach('file', env.fixtures.PNG_1x1, 'first.png');
    ({ id, createdAt, filename: v1Filename } = res.body);
    await request(env.app)
      .post(`/api/documents/${id}/file`)
      .attach('file', env.fixtures.PDF_MIN, 'second.pdf');
    await request(env.app)
      .post(`/api/documents/${id}/file`)
      .attach('file', env.fixtures.WAV_MIN, 'third.wav');
  });
  afterEach(() => env.cleanup());

  it('lists versions newest first', async () => {
    const res = await request(env.app).get(`/api/documents/${id}/versions`);
    expect(res.status).toBe(200);
    expect(res.body.items.map((v: { versionNo: number }) => v.versionNo)).toEqual([3, 2, 1]);
    expect(res.body.items.map((v: { isCurrent: boolean }) => v.isCurrent)).toEqual([
      true,
      false,
      false,
    ]);
    expect(res.body.items[2]).toMatchObject({ originalName: 'first.png', mimeType: 'image/png' });
  });

  it('404 when listing versions of an unknown document', async () => {
    const res = await request(env.app).get(
      '/api/documents/00000000-0000-4000-8000-000000000000/versions',
    );
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('downloads an archived version with its original bytes and name', async () => {
    const res = await request(env.app).get(`/api/documents/${id}/versions/1/file`).buffer(true);
    expect(res.status).toBe(200);
    expect(Buffer.compare(res.body as Buffer, env.fixtures.PNG_1x1)).toBe(0);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['content-disposition']).toContain('attachment; filename="first.png"');
    expect(res.headers['cache-control']).toBe('private, no-cache');
  });

  it('serves an archived version inline with ?inline=1', async () => {
    const res = await request(env.app).get(`/api/documents/${id}/versions/2/file?inline=1`);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/^inline; filename="second.pdf"/);
  });

  it('redirects the current version to the current file URL', async () => {
    const res = await request(env.app).get(`/api/documents/${id}/versions/3/file`);
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(`/api/documents/${id}/file`);
    const inline = await request(env.app).get(`/api/documents/${id}/versions/3/file?inline=1`);
    expect(inline.headers.location).toBe(`/api/documents/${id}/file?inline=1`);
  });

  it.each([
    ['an unknown version', () => `/api/documents/${id}/versions/9/file`],
    ['version 0', () => `/api/documents/${id}/versions/0/file`],
    ['a non-numeric version', () => `/api/documents/${id}/versions/abc/file`],
    [
      'an unknown document',
      () => '/api/documents/00000000-0000-4000-8000-000000000000/versions/1/file',
    ],
  ])('404 NOT_FOUND for %s', async (_label, url) => {
    const res = await request(env.app).get(url());
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('410 FILE_GONE when an archived file is missing on disk, while the list still loads', async () => {
    const { stem, ext } = splitFilename(v1Filename);
    fs.unlinkSync(env.store.derivePath(stem, ext, createdAt));

    const res = await request(env.app).get(`/api/documents/${id}/versions/1/file`);
    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe('FILE_GONE');
    const list = await request(env.app).get(`/api/documents/${id}/versions`);
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(3);
  });
});
