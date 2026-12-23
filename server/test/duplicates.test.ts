import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import { makeTestEnv } from './helpers.js';

describe('files that are stored already', () => {
  let env: ReturnType<typeof makeTestEnv>;
  let pdf: Buffer;
  let png: Buffer;

  beforeEach(() => {
    env = makeTestEnv();
    pdf = env.fixtures.PDF_MIN;
    png = env.fixtures.PNG_1x1;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    env.cleanup();
  });

  function upload(bytes: Buffer, documentName: string, extra: Record<string, unknown> = {}) {
    return request(env.app)
      .post('/api/documents')
      .field('metadata', JSON.stringify({ documentName, type: 'contract', ...extra }))
      .attach('file', bytes, `${documentName}.pdf`);
  }

  async function uploadOk(bytes: Buffer, documentName: string): Promise<string> {
    const res = await upload(bytes, documentName);
    expect(res.status).toBe(201);
    return res.body.id as string;
  }

  function replace(id: string, bytes: Buffer) {
    return request(env.app).post(`/api/documents/${id}/file`).attach('file', bytes, 'new.pdf');
  }

  function filesOnDisk(): string[] {
    return fs
      .readdirSync(path.join(env.tmp, 'file'), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name);
  }

  function documentCount(): number {
    return (env.db.prepare('SELECT COUNT(*) AS c FROM documents').get() as { c: number }).c;
  }

  /** Holds every write until `count` of them have started, so the requests really overlap. */
  function writeTogether(count: number): void {
    const write = env.store.write;
    let started = 0;
    let release = (): void => {};
    const allStarted = new Promise<void>((resolve) => (release = resolve));
    vi.spyOn(env.store, 'write').mockImplementation(async (...args) => {
      started += 1;
      if (started === count) release();
      await allStarted;
      await write(...args);
    });
  }

  describe('uploading', () => {
    it('refuses the same bytes under another name and says where they are', async () => {
      const id = await uploadOk(pdf, 'Lease 2026');
      const res = await upload(pdf, 'Copy');

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('DUPLICATE_FILE');
      expect(res.body.error.fields).toEqual({ documentId: id, documentName: 'Lease 2026' });
      expect(documentCount()).toBe(1);
      expect(filesOnDisk()).toHaveLength(1);
    });

    it('stores them again when the user asks for it', async () => {
      await uploadOk(pdf, 'Lease 2026');
      const res = await upload(pdf, 'Copy', { allowDuplicate: true });

      expect(res.status).toBe(201);
      expect(res.body).not.toHaveProperty('allowDuplicate');
      expect(documentCount()).toBe(2);
      expect(filesOnDisk()).toHaveLength(2);
    });

    it('stores one of two identical files sent at the same moment', async () => {
      writeTogether(2);
      const answers = await Promise.all([upload(pdf, 'One'), upload(pdf, 'Two')]);

      expect(answers.map((a) => a.status).sort()).toEqual([201, 409]);
      const stored = answers.find((a) => a.status === 201)!;
      const refused = answers.find((a) => a.status === 409)!;
      expect(refused.body.error.fields.documentId).toBe(stored.body.id);
      expect(documentCount()).toBe(1);
      expect(filesOnDisk()).toEqual([stored.body.filename]);
    });

    it('names the oldest document when several have the file', async () => {
      const id = await uploadOk(pdf, 'First');
      await upload(pdf, 'Second', { allowDuplicate: true });
      const res = await upload(pdf, 'Third');
      expect(res.body.error.fields.documentId).toBe(id);
    });

    it('accepts a file that differs in one byte', async () => {
      await uploadOk(pdf, 'Lease 2026');
      await uploadOk(Buffer.concat([pdf, Buffer.from('\n')]), 'Lease 2027');
    });

    it('accepts a file whose only other copy is in the recycle bin', async () => {
      const id = await uploadOk(pdf, 'Lease 2026');
      await request(env.app).delete(`/api/documents/${id}`).expect(204);
      await uploadOk(pdf, 'Lease again');
    });

    it('goes by the current file, not by older versions', async () => {
      const id = await uploadOk(pdf, 'Lease 2026');
      expect((await replace(id, png)).status).toBe(200);

      const res = await upload(png, 'Scan');
      expect(res.status).toBe(409);
      expect(res.body.error.fields.documentId).toBe(id);
      await uploadOk(pdf, 'Old lease');
    });
  });

  describe('replacing', () => {
    it('refuses the file the document already has, and changes nothing', async () => {
      const id = await uploadOk(pdf, 'Lease 2026');
      const res = await replace(id, pdf);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SAME_FILE');
      expect(env.fileVersionsRepo.listVersions(id)).toHaveLength(1);
      expect(env.repo.getRevisions(id)).toEqual([]);
      expect(filesOnDisk()).toHaveLength(1);
    });

    it('makes one version of two identical files sent at the same moment', async () => {
      const id = await uploadOk(pdf, 'Lease 2026');
      writeTogether(2);
      const answers = await Promise.all([replace(id, png), replace(id, png)]);

      expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
      expect(answers.find((a) => a.status === 409)!.body.error.code).toBe('SAME_FILE');
      expect(env.fileVersionsRepo.listVersions(id)).toHaveLength(2);
      expect(env.repo.getRevisions(id)).toHaveLength(1);
      expect(filesOnDisk()).toHaveLength(2);
    });

    it("accepts another document's file, and an older version of its own", async () => {
      const id = await uploadOk(pdf, 'Lease 2026');
      await uploadOk(png, 'Scan');
      expect((await replace(id, png)).status).toBe(200);
      expect((await replace(id, pdf)).status).toBe(200);
      expect(env.fileVersionsRepo.listVersions(id)).toHaveLength(3);
    });
  });
});
