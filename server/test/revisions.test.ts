import { describe, it, expect } from 'vitest';
import { makeTestEnv } from './helpers.js';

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
