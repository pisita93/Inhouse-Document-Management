import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import { makeTestEnv } from './helpers.js';

describe('POST /api/test/reset', () => {
  let env: ReturnType<typeof makeTestEnv>;

  afterEach(() => env.cleanup());

  describe('when testResetEnabled is true', () => {
    beforeEach(() => {
      env = makeTestEnv({ testResetEnabled: true });
    });

    it('returns 200 and wipes documents + files', async () => {
      const upload = await request(env.app)
        .post('/api/documents')
        .field(
          'metadata',
          JSON.stringify({
            documentName: 'To wipe',
            type: 'invoice',
            invoiceDate: '2026-05-01',
            amount: 100,
            currency: 'THB',
          }),
        )
        .attach('file', env.fixtures.PDF_MIN, 'wipe.pdf');
      expect(upload.status).toBe(201);
      const yyyy = upload.body.createdAt.slice(0, 4);
      const mm = upload.body.createdAt.slice(5, 7);
      const onDisk = path.join(env.tmp, 'file', yyyy, mm, `${upload.body.id}.pdf`);
      expect(fs.existsSync(onDisk)).toBe(true);

      const res = await request(env.app).post('/api/test/reset');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });

      expect(env.repo.list({ page: 1, pageSize: 20 }, env.admin).total).toBe(0);
      expect(fs.existsSync(onDisk)).toBe(false);
    });

    it('removes the categories, also disabled ones, because every page shows them', async () => {
      env.categoriesRepo.create({ name: 'Finance', sortOrder: 1 });
      const { id } = env.categoriesRepo.create({ name: 'Old', sortOrder: 2 });
      env.categoriesRepo.patch(id, { disabledAt: '2026-01-01T00:00:00.000Z' });
      await request(env.app).post('/api/test/reset').expect(200);
      expect(env.categoriesRepo.list({ includeDisabled: true }, env.admin)).toEqual([]);
    });
  });

  describe('when testResetEnabled is false (default)', () => {
    beforeEach(() => {
      env = makeTestEnv();
    });

    it('does not register the route', async () => {
      const res = await request(env.app).post('/api/test/reset');
      expect(res.status).toBe(404);
    });
  });
});
