import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import { makeTestEnv } from './helpers.js';
import { splitFilename } from '../src/storage/fileStore.js';

describe('POST /api/documents/:id/file', () => {
  let env: ReturnType<typeof makeTestEnv>;

  beforeEach(() => {
    env = makeTestEnv();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    env.cleanup();
  });

  async function upload(
    bytes: Buffer,
    name: string,
  ): Promise<{ id: string; createdAt: string; filename: string }> {
    const res = await request(env.app)
      .post('/api/documents')
      .field('metadata', JSON.stringify({ documentName: 'Doc', type: 'contract' }))
      .attach('file', bytes, name);
    expect(res.status).toBe(201);
    return res.body;
  }

  function replace(id: string, bytes: Buffer, name: string) {
    return request(env.app).post(`/api/documents/${id}/file`).attach('file', bytes, name);
  }

  function filesIn(createdAt: string): string[] {
    const dir = path.join(env.tmp, 'file', createdAt.slice(0, 4), createdAt.slice(5, 7));
    return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  }

  it('replaces the file and returns the updated document', async () => {
    const doc = await upload(env.fixtures.PNG_1x1, 'old.png');
    const res = await replace(doc.id, env.fixtures.PDF_MIN, 'new.pdf');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: doc.id,
      originalName: 'new.pdf',
      mimeType: 'application/pdf',
    });
    expect(res.body.filename).not.toBe(doc.filename);
    const file = await request(env.app).get(`/api/documents/${doc.id}/file`).buffer(true);
    expect(Buffer.compare(file.body as Buffer, env.fixtures.PDF_MIN)).toBe(0);
  });

  it('keeps the old file on disk as version 1', async () => {
    const doc = await upload(env.fixtures.PNG_1x1, 'old.png');
    await replace(doc.id, env.fixtures.PDF_MIN, 'new.pdf');

    const { stem, ext } = splitFilename(doc.filename);
    expect(env.store.exists(stem, ext, doc.createdAt)).toBe(true);
    expect(env.fileVersionsRepo.getVersion(doc.id, 1)?.filename).toBe(doc.filename);
  });

  it('replacing with a different format is allowed (WAV → MP3)', async () => {
    const doc = await upload(env.fixtures.WAV_MIN, 'take.wav');
    const res = await replace(doc.id, env.fixtures.MP3_MIN, 'take.mp3');
    expect(res.status).toBe(200);
    expect(res.body.mimeType).toBe('audio/mpeg');
  });

  it("writes the replacement into the document's created_at folder", async () => {
    const id = '66666666-6666-4666-8666-666666666666';
    const createdAt = '2025-01-10T08:00:00.000Z';
    env.repo.insertWithRelations({
      dto: {
        id,
        documentName: 'Old month',
        type: 'contract',
        documentDate: '2025-01-10',
        invoiceDate: null,
        amount: null,
        currency: null,
        shortNote: null,
        note: null,
        filename: `${id}.png`,
        originalName: 'old.png',
        mimeType: 'image/png',
        sizeBytes: env.fixtures.PNG_1x1.length,
        fileHash: 'not-read',
        createdAt,
      },
      categoryId: null,
      tagNames: [],
    });
    await env.store.write(id, 'png', createdAt, env.fixtures.PNG_1x1);

    const res = await replace(id, env.fixtures.PDF_MIN, 'new.pdf');
    expect(res.status).toBe(200);
    const { stem, ext } = splitFilename(res.body.filename);
    expect(env.store.exists(stem, ext, createdAt)).toBe(true);
    expect(filesIn(createdAt).sort()).toEqual([`${id}.png`, res.body.filename].sort());
    const file = await request(env.app).get(`/api/documents/${id}/file`).buffer(true);
    expect(file.status).toBe(200);
  });

  it('records the replacement in the history', async () => {
    const doc = await upload(env.fixtures.PNG_1x1, 'old.png');
    await replace(doc.id, env.fixtures.PDF_MIN, 'new.pdf');
    const res = await request(env.app).get(`/api/documents/${doc.id}/revisions`);
    expect(res.body.items[0]).toMatchObject({
      field: 'file',
      oldValue: 'old.png',
      newValue: 'new.pdf',
    });
  });

  it('a file replacement records who made it', async () => {
    const doc = await upload(env.fixtures.PNG_1x1, 'old.png');
    await replace(doc.id, env.fixtures.PDF_MIN, 'new.pdf');

    const version = env.db
      .prepare('SELECT replaced_by FROM document_file_versions WHERE document_id = ?')
      .get(doc.id);
    expect(version).toEqual({ replaced_by: env.user.id });
    expect(env.repo.getRevisions(doc.id)[0]).toMatchObject({
      field: 'file',
      changedBy: env.user.id,
      changedByName: 'tester',
    });
  });

  it('404 for an unknown document, without reading the body', async () => {
    const replaceSpy = vi.spyOn(env.fileVersionsRepo, 'replaceFile');
    const res = await replace(
      '00000000-0000-4000-8000-000000000000',
      env.fixtures.PDF_MIN,
      'x.pdf',
    );
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(replaceSpy).not.toHaveBeenCalled();
  });

  it('400 VALIDATION without a file', async () => {
    const doc = await upload(env.fixtures.PNG_1x1, 'old.png');
    const res = await request(env.app).post(`/api/documents/${doc.id}/file`).field('x', '1');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION');
  });

  it('415 for an unsupported file, leaving the document unchanged', async () => {
    const doc = await upload(env.fixtures.PNG_1x1, 'old.png');
    const res = await replace(doc.id, Buffer.from('MZ\x90\x00not really'), 'tool.exe');
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(filesIn(doc.createdAt)).toEqual([doc.filename]);
  });

  it('unlinks the new file when the database update fails', async () => {
    const doc = await upload(env.fixtures.PNG_1x1, 'old.png');
    vi.spyOn(env.fileVersionsRepo, 'replaceFile').mockImplementation(() => {
      throw new Error('db down');
    });
    const res = await replace(doc.id, env.fixtures.PDF_MIN, 'new.pdf');
    expect(res.status).toBe(500);
    expect(filesIn(doc.createdAt)).toEqual([doc.filename]);
    expect(env.repo.getById(doc.id, env.admin)?.filename).toBe(doc.filename);
  });

  it('stores a Thai replacement file name as sent', async () => {
    const doc = await upload(env.fixtures.PNG_1x1, 'old.png');
    const res = await replace(doc.id, env.fixtures.PDF_MIN, 'สัญญาเช่า.pdf');
    expect(res.body.originalName).toBe('สัญญาเช่า.pdf');
  });
});
