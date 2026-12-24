import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import Database from 'better-sqlite3';
import { makeTestEnv } from './helpers.js';

function backdate(file: string): void {
  const old = new Date(Date.now() - 5 * 60_000);
  fs.utimesSync(file, old, old);
}

describe('POST /api/maintenance/orphans/sweep', () => {
  it('removes orphan files and keeps files with a matching document row', async () => {
    const env = makeTestEnv();
    try {
      const dir = path.join(env.tmp, 'file', '2026', '01');
      fs.mkdirSync(dir, { recursive: true });
      const orphan = path.join(dir, 'orphan-id.pdf');
      fs.writeFileSync(orphan, 'orphaned');
      backdate(orphan);

      env.repo.insertWithRelations({
        dto: {
          id: 'known-id',
          documentName: 'Keep',
          type: 'other',
          documentDate: '2026-01-01',
          invoiceDate: null,
          amount: null,
          currency: null,
          shortNote: null,
          note: null,
          filename: 'known-id.pdf',
          originalName: 'k.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 5,
          fileHash: 'not-read',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        categoryId: null,
        tagNames: [],
      });
      const known = path.join(dir, 'known-id.pdf');
      fs.writeFileSync(known, 'keep');
      backdate(known);

      const res = await request(env.app).post('/api/maintenance/orphans/sweep');
      expect(res.status).toBe(200);
      expect(res.body.removed).toBe(1);
      expect(fs.existsSync(orphan)).toBe(false);
      expect(fs.existsSync(known)).toBe(true);
    } finally {
      env.cleanup();
    }
  });

  it('dryRun=true reports without deleting', async () => {
    const env = makeTestEnv();
    try {
      const dir = path.join(env.tmp, 'file', '2026', '01');
      fs.mkdirSync(dir, { recursive: true });
      const orphan = path.join(dir, 'orphan-id.pdf');
      fs.writeFileSync(orphan, 'orphaned');
      backdate(orphan);

      const res = await request(env.app).post('/api/maintenance/orphans/sweep?dryRun=true');
      expect(res.status).toBe(200);
      expect(res.body.removed).toBe(1);
      expect(fs.existsSync(orphan)).toBe(true);
    } finally {
      env.cleanup();
    }
  });

  it('keeps archived version files and replacement files', async () => {
    const env = makeTestEnv();
    try {
      const up = await request(env.app)
        .post('/api/documents')
        .field('metadata', JSON.stringify({ documentName: 'V', type: 'contract' }))
        .attach('file', env.fixtures.PNG_1x1, 'v1.png');
      for (const name of ['v2.pdf', 'v3.pdf']) {
        await request(env.app)
          .post(`/api/documents/${up.body.id}/file`)
          .attach('file', Buffer.concat([env.fixtures.PDF_MIN, Buffer.from(name)]), name);
      }
      // v1's stem is the document id; v2 and v3 have fresh stems the old id-based
      // sweep didn't know about. Backdate them all past the minimum age.
      const dir = path.dirname(env.store.derivePath('x', 'pdf', up.body.createdAt));
      const files = fs.readdirSync(dir).map((f) => path.join(dir, f));
      expect(files).toHaveLength(3);
      files.forEach(backdate);

      const res = await request(env.app).post('/api/maintenance/orphans/sweep');
      expect(res.body.removed).toBe(0);
      for (const f of files) expect(fs.existsSync(f), f).toBe(true);
    } finally {
      env.cleanup();
    }
  });
});

describe('POST /api/maintenance/file-names/repair', () => {
  const THAI = 'ใบเสนอราคา.pdf';
  const garble = (v: string): string => Buffer.from(v, 'utf8').toString('latin1');
  const DOC_ID = '33333333-3333-4333-8333-333333333333';

  function seedGarbled(env: ReturnType<typeof makeTestEnv>): void {
    env.repo.insertWithRelations({
      dto: {
        id: DOC_ID,
        documentName: 'Quote',
        type: 'other',
        documentDate: '2026-01-01',
        invoiceDate: null,
        amount: null,
        currency: null,
        shortNote: null,
        note: null,
        filename: `${DOC_ID}.pdf`,
        originalName: garble(THAI),
        mimeType: 'application/pdf',
        sizeBytes: 5,
        fileHash: 'not-read',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      categoryId: null,
      tagNames: [],
    });
  }
  const storedName = (env: ReturnType<typeof makeTestEnv>): string =>
    env.repo.getById(DOC_ID, env.admin)!.originalName;

  it('dry run lists repairs and writes nothing', async () => {
    const env = makeTestEnv();
    try {
      seedGarbled(env);
      const res = await request(env.app).post('/api/maintenance/file-names/repair?dryRun=1');
      expect(res.status).toBe(200);
      expect(res.body.applied).toBe(false);
      expect(res.body.backupFile).toBeNull();
      expect(res.body.repairs).toHaveLength(1);
      expect(res.body.repairs[0].after).toBe(THAI);
      expect(storedName(env)).toBe(garble(THAI));
      expect(fs.existsSync(env.backupDir)).toBe(false);
    } finally {
      env.cleanup();
    }
  });

  it('apply writes a backup first, then repairs', async () => {
    const env = makeTestEnv();
    try {
      seedGarbled(env);
      const res = await request(env.app).post('/api/maintenance/file-names/repair');
      expect(res.status).toBe(200);
      expect(res.body.applied).toBe(true);
      expect(res.body.repairs).toHaveLength(1);
      expect(res.body.backupFile).toMatch(/^receipts-\d{8}-\d{6}\.db$/);

      const backupPath = path.join(env.backupDir, res.body.backupFile);
      const backup = new Database(backupPath, { readonly: true });
      try {
        expect(
          backup.prepare('SELECT original_name AS n FROM documents WHERE id = ?').get(DOC_ID),
        ).toEqual({ n: garble(THAI) });
      } finally {
        backup.close();
      }

      expect(storedName(env)).toBe(THAI);
      const detail = await request(env.app).get(`/api/documents/${DOC_ID}`);
      expect(detail.body.originalName).toBe(THAI);
    } finally {
      env.cleanup();
    }
  });

  it('apply with nothing to repair skips the backup', async () => {
    const env = makeTestEnv();
    try {
      const res = await request(env.app).post('/api/maintenance/file-names/repair');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        scanned: 0,
        repairCount: 0,
        repairs: [],
        applied: true,
        backupFile: null,
      });
      expect(fs.existsSync(env.backupDir)).toBe(false);
    } finally {
      env.cleanup();
    }
  });

  it('a failed backup changes nothing', async () => {
    const env = makeTestEnv({ backupDirIsFile: true });
    try {
      seedGarbled(env);
      const res = await request(env.app).post('/api/maintenance/file-names/repair');
      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe('INTERNAL');
      expect(storedName(env)).toBe(garble(THAI));
    } finally {
      env.cleanup();
    }
  });

  it('the response never contains the data directory path', async () => {
    const env = makeTestEnv();
    try {
      seedGarbled(env);
      const res = await request(env.app).post('/api/maintenance/file-names/repair');
      expect(res.status).toBe(200);
      const body = JSON.stringify(res.body);
      expect(body.includes(env.tmp)).toBe(false);
      expect(body.includes(JSON.stringify(env.tmp).slice(1, -1))).toBe(false);
    } finally {
      env.cleanup();
    }
  });

  describe('follow-ups', () => {
    afterEach(() => vi.useRealTimers());

    it('two applies in the same second write two different backups', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 11, 15, 20, 48, 0));
      const env = makeTestEnv();
      try {
        seedGarbled(env);
        const first = await request(env.app).post('/api/maintenance/file-names/repair');
        env.db
          .prepare('UPDATE documents SET original_name = ? WHERE id = ?')
          .run(garble(THAI), DOC_ID);
        const second = await request(env.app).post('/api/maintenance/file-names/repair');

        expect(first.body.backupFile).toBe('receipts-20261215-204800.db');
        expect(second.body.backupFile).toBe('receipts-20261215-204800-2.db');
        expect(fs.readdirSync(env.backupDir).sort()).toEqual([
          'receipts-20261215-204800-2.db',
          'receipts-20261215-204800.db',
        ]);
      } finally {
        env.cleanup();
      }
    });

    it('lists at most 100 repairs but reports the full count', async () => {
      const env = makeTestEnv();
      try {
        for (let i = 0; i < 101; i++) {
          env.repo.insertWithRelations({
            dto: {
              id: `doc-${String(i).padStart(3, '0')}`,
              documentName: 'Quote',
              type: 'other',
              documentDate: '2026-01-01',
              invoiceDate: null,
              amount: null,
              currency: null,
              shortNote: null,
              note: null,
              filename: `doc-${i}.pdf`,
              originalName: garble(THAI),
              mimeType: 'application/pdf',
              sizeBytes: 5,
              fileHash: 'not-read',
              createdAt: '2026-01-01T00:00:00.000Z',
            },
            categoryId: null,
            tagNames: [],
          });
        }
        const check = await request(env.app).post('/api/maintenance/file-names/repair?dryRun=1');
        expect(check.body.repairCount).toBe(101);
        expect(check.body.repairs).toHaveLength(100);

        const apply = await request(env.app).post('/api/maintenance/file-names/repair');
        expect(apply.body.repairCount).toBe(101);
        expect(apply.body.repairs).toHaveLength(100);
        expect(
          env.db.prepare('SELECT COUNT(*) AS n FROM documents WHERE original_name = ?').get(THAI),
        ).toEqual({ n: 101 });
      } finally {
        env.cleanup();
      }
    });
  });
});
