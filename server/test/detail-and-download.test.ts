import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Readable } from 'node:stream';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import { makeTestEnv } from './helpers.js';

describe('GET /api/documents/:id and :id/file', () => {
  let env: ReturnType<typeof makeTestEnv>;

  beforeEach(() => {
    env = makeTestEnv();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    env.cleanup();
  });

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
      .attach('file', env.fixtures.PDF_MIN, 'orig.pdf');
    return res.body.id;
  }

  it('returns metadata for an existing document', async () => {
    const id = await uploadAndGetId();
    const res = await request(env.app).get(`/api/documents/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(id);
  });

  it('404 for unknown id', async () => {
    const res = await request(env.app).get('/api/documents/00000000-0000-4000-8000-000000000000');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('streams file with Content-Disposition', async () => {
    const id = await uploadAndGetId();
    const res = await request(env.app).get(`/api/documents/${id}/file`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/pdf/);
    expect(res.headers['content-disposition']).toMatch(/^attachment;/);
    expect(res.headers['content-disposition']).toMatch(/orig\.pdf/);
    expect(res.body.length).toBe(env.fixtures.PDF_MIN.length);
  });

  it('serves Content-Disposition: inline when ?inline=1', async () => {
    const id = await uploadAndGetId();
    const res = await request(env.app).get(`/api/documents/${id}/file?inline=1`);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/^inline;/);
    expect(res.headers['content-type']).toMatch(/^application\/pdf/);
  });

  it('defaults to Content-Disposition: attachment without ?inline=1', async () => {
    const id = await uploadAndGetId();
    const res = await request(env.app).get(`/api/documents/${id}/file`);
    expect(res.headers['content-disposition']).toMatch(/^attachment;/);
  });

  it('returns 410 FILE_GONE if DB row exists but file is missing', async () => {
    const id = await uploadAndGetId();
    const dto = env.repo.getById(id, env.admin)!;
    const yyyy = dto.createdAt.slice(0, 4);
    const mm = dto.createdAt.slice(5, 7);
    fs.unlinkSync(path.join(env.tmp, 'file', yyyy, mm, dto.filename));
    const res = await request(env.app).get(`/api/documents/${id}/file`);
    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe('FILE_GONE');
  });

  describe('file names, stems and caching', () => {
    const THAI_NAME = 'ใบเสนอราคา.pdf';

    async function uploadNamed(name: string) {
      return request(env.app)
        .post('/api/documents')
        .field('metadata', JSON.stringify({ documentName: 'T', type: 'contract' }))
        .attach('file', env.fixtures.PDF_MIN, name);
    }

    it('stores a Thai original file name as sent (UTF-8), not garbled', async () => {
      const res = await uploadNamed(THAI_NAME);
      expect(res.status).toBe(201);
      expect(res.body.originalName).toBe(THAI_NAME);
    });

    it('downloads a file with a Thai original name', async () => {
      const { body } = await uploadNamed(THAI_NAME);
      const res = await request(env.app).get(`/api/documents/${body.id}/file`).buffer(true);
      expect(res.status).toBe(200);
      expect(Buffer.compare(res.body as Buffer, env.fixtures.PDF_MIN)).toBe(0);
      const header = res.headers['content-disposition'] as string;
      expect(header).toMatch(/^attachment; filename="[\x20-\x7e]+"; filename\*=UTF-8''/);
      expect(decodeURIComponent(header.split("filename*=UTF-8''")[1]!)).toBe(THAI_NAME);
    });

    it('serves the file by the stem of filename, not the document id', async () => {
      const id = '44444444-4444-4444-8444-444444444444';
      const stem = '55555555-5555-4555-8555-555555555555';
      const createdAt = '2026-03-01T00:00:00.000Z';
      env.repo.insertWithRelations({
        dto: {
          id,
          documentName: 'Stem',
          type: 'contract',
          documentDate: '2026-03-01',
          invoiceDate: null,
          amount: null,
          currency: null,
          shortNote: null,
          note: null,
          filename: `${stem}.pdf`,
          originalName: 'stem.pdf',
          mimeType: 'application/pdf',
          sizeBytes: env.fixtures.PDF_MIN.length,
          fileHash: 'not-read',
          createdAt,
        },
        categoryId: null,
        tagNames: [],
      });
      await env.store.write(stem, 'pdf', createdAt, env.fixtures.PDF_MIN);

      const res = await request(env.app).get(`/api/documents/${id}/file`).buffer(true);
      expect(res.status).toBe(200);
      expect(Buffer.compare(res.body as Buffer, env.fixtures.PDF_MIN)).toBe(0);
    });

    it('file responses send Cache-Control: private, no-cache', async () => {
      const id = await uploadAndGetId();
      const res = await request(env.app).get(`/api/documents/${id}/file?inline=1`);
      expect(res.headers['cache-control']).toBe('private, no-cache');
    });
  });

  describe('when reading the stored file fails mid-request', () => {
    function failingStream(code: string): NodeJS.ReadableStream {
      const stream = new Readable({ read() {} });
      setImmediate(() => stream.destroy(Object.assign(new Error(`${code}: simulated`), { code })));
      return stream;
    }

    it('answers 410 FILE_GONE if the file vanished after the existence check', async () => {
      const id = await uploadAndGetId();
      vi.spyOn(env.store, 'openStream').mockImplementation(() => failingStream('ENOENT'));
      const res = await request(env.app).get(`/api/documents/${id}/file`);
      expect(res.status).toBe(410);
      expect(res.body.error.code).toBe('FILE_GONE');
    });

    it('passes other read errors to the error handler instead of crashing', async () => {
      const id = await uploadAndGetId();
      vi.spyOn(env.store, 'openStream').mockImplementation(() => failingStream('EACCES'));
      const res = await request(env.app).get(`/api/documents/${id}/file`);
      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe('INTERNAL');
    });
  });
});
