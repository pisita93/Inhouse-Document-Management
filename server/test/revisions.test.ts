import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeTestEnv } from './helpers.js';
import type { DocumentRowInput } from '../src/db/documentsRepo.js';

function dto(id: string, name: string): DocumentRowInput {
  return {
    id,
    documentName: name,
    type: 'invoice',
    documentDate: '2026-01-01',
    invoiceDate: '2026-01-01',
    amount: 1000,
    currency: 'THB',
    shortNote: null,
    note: null,
    filename: `${id}.pdf`,
    originalName: 'x.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 10,
    fileHash: 'not-read',
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('documentsRepo.update', () => {
  it('updates fields, logs one revision row per changed field, and returns the DTO', () => {
    const env = makeTestEnv();
    try {
      env.repo.insertWithRelations({ dto: dto('id1', 'Old'), categoryId: null, tagNames: ['a'] });

      const updated = env.repo.update('id1', { documentName: 'New', amount: 2000 }, env.admin);
      expect(updated?.documentName).toBe('New');
      expect(updated?.amount).toBe(2000);

      const revs = env.repo.getRevisions('id1');
      const byField = new Map(revs.map((r) => [r.field, r]));
      expect(byField.get('documentName')?.oldValue).toBe('Old');
      expect(byField.get('documentName')?.newValue).toBe('New');
      expect(byField.get('amount')?.oldValue).toBe('1000');
      expect(byField.get('amount')?.newValue).toBe('2000');
      expect(revs.length).toBe(2);
    } finally {
      env.cleanup();
    }
  });

  it('logs tag changes as a single tags field and category by name', () => {
    const env = makeTestEnv();
    try {
      const cat = env.categoriesRepo.create({ name: 'Finance', sortOrder: 0 });
      env.repo.insertWithRelations({ dto: dto('id1', 'Doc'), categoryId: null, tagNames: ['a'] });

      env.repo.update('id1', { tagNames: ['a', 'b'], categoryId: cat.id }, env.admin);

      const revs = env.repo.getRevisions('id1');
      const byField = new Map(revs.map((r) => [r.field, r]));
      expect(byField.get('tags')?.oldValue).toBe('a');
      expect(byField.get('tags')?.newValue).toBe('a, b');
      expect(byField.get('category')?.oldValue).toBeNull();
      expect(byField.get('category')?.newValue).toBe('Finance');
    } finally {
      env.cleanup();
    }
  });

  it('writes no revision rows for a no-op save and returns the DTO', () => {
    const env = makeTestEnv();
    try {
      env.repo.insertWithRelations({ dto: dto('id1', 'Doc'), categoryId: null, tagNames: [] });
      const updated = env.repo.update('id1', { documentName: 'Doc' }, env.admin);
      expect(updated?.documentName).toBe('Doc');
      expect(env.repo.getRevisions('id1').length).toBe(0);
    } finally {
      env.cleanup();
    }
  });

  it('returns null for an unknown id', () => {
    const env = makeTestEnv();
    try {
      expect(env.repo.update('nope', { documentName: 'X' }, env.admin)).toBeNull();
    } finally {
      env.cleanup();
    }
  });

  it('cascade-deletes revisions when the document is deleted', () => {
    const env = makeTestEnv();
    try {
      env.repo.insertWithRelations({ dto: dto('id1', 'Old'), categoryId: null, tagNames: [] });
      env.repo.update('id1', { documentName: 'New' }, env.admin);
      env.db.prepare('DELETE FROM documents WHERE id = ?').run('id1');
      expect(env.repo.getRevisions('id1').length).toBe(0);
    } finally {
      env.cleanup();
    }
  });
});

describe('who made a change', () => {
  it('an edit records who made it', async () => {
    const env = makeTestEnv();
    try {
      const id = '11111111-1111-4111-8111-111111111111';
      env.repo.insertWithRelations({
        dto: {
          ...dto(id, 'Old'),
          type: 'contract',
          invoiceDate: null,
          amount: null,
          currency: null,
        },
        categoryId: null,
        tagNames: [],
      });

      const patched = await request(env.app)
        .patch(`/api/documents/${id}`)
        .send({ documentName: 'New' });
      expect(patched.status).toBe(200);

      const res = await request(env.app).get(`/api/documents/${id}/revisions`);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0]).toMatchObject({
        changedBy: env.user.id,
        changedByName: 'tester',
      });
    } finally {
      env.cleanup();
    }
  });

  it('older revisions stay anonymous', () => {
    const env = makeTestEnv();
    try {
      env.repo.insertWithRelations({ dto: dto('id1', 'Doc'), categoryId: null, tagNames: [] });
      env.db
        .prepare(
          `INSERT INTO document_revisions (id, document_id, field, old_value, new_value, changed_by, changed_at)
           VALUES ('r1', 'id1', 'documentName', 'A', 'Doc', NULL, '2026-01-02T00:00:00.000Z')`,
        )
        .run();

      expect(env.repo.getRevisions('id1')[0]).toMatchObject({
        changedBy: null,
        changedByName: null,
      });
    } finally {
      env.cleanup();
    }
  });
});

describe('document_revisions migration', () => {
  it('creates the table with the expected columns', () => {
    const env = makeTestEnv();
    try {
      const cols = (
        env.db.prepare(`PRAGMA table_info(document_revisions)`).all() as Array<{ name: string }>
      ).map((c) => c.name);
      expect(cols).toEqual([
        'id',
        'document_id',
        'field',
        'old_value',
        'new_value',
        'changed_by',
        'changed_at',
      ]);
    } finally {
      env.cleanup();
    }
  });
});
