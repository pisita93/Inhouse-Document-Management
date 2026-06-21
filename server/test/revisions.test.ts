import { describe, it, expect } from 'vitest';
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
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('documentsRepo.update', () => {
  it('updates fields, logs one revision row per changed field, and returns the DTO', () => {
    const env = makeTestEnv();
    try {
      env.repo.insertWithRelations({ dto: dto('id1', 'Old'), categoryId: null, tagNames: ['a'] });

      const updated = env.repo.update('id1', { documentName: 'New', amount: 2000 });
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

      env.repo.update('id1', { tagNames: ['a', 'b'], categoryId: cat.id });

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
      const updated = env.repo.update('id1', { documentName: 'Doc' });
      expect(updated?.documentName).toBe('Doc');
      expect(env.repo.getRevisions('id1').length).toBe(0);
    } finally {
      env.cleanup();
    }
  });

  it('returns null for an unknown id', () => {
    const env = makeTestEnv();
    try {
      expect(env.repo.update('nope', { documentName: 'X' })).toBeNull();
    } finally {
      env.cleanup();
    }
  });

  it('cascade-deletes revisions when the document is deleted', () => {
    const env = makeTestEnv();
    try {
      env.repo.insertWithRelations({ dto: dto('id1', 'Old'), categoryId: null, tagNames: [] });
      env.repo.update('id1', { documentName: 'New' });
      env.repo.delete('id1');
      expect(env.repo.getRevisions('id1').length).toBe(0);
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
