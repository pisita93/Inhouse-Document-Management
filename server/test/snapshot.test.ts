import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { makeTestEnv } from './helpers.js';
import { addDocument, uuid } from './backupHelpers.js';
import { createSnapshot, DamagedDatabaseError } from '../src/backup/snapshot.js';

describe('createSnapshot', () => {
  let env: ReturnType<typeof makeTestEnv>;
  let dir: string;
  let target: string;

  beforeEach(() => {
    env = makeTestEnv();
    dir = path.join(env.tmp, 'copies');
    target = path.join(dir, 'nightly-20260115.db');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    env.cleanup();
  });

  it('snapshot is one file that opens without WAL', async () => {
    await createSnapshot(env.db, target);

    expect(fs.readdirSync(dir)).toEqual(['nightly-20260115.db']);
    const copy = new Database(target, { readonly: true });
    try {
      expect(copy.pragma('journal_mode', { simple: true })).toBe('delete');
    } finally {
      copy.close();
    }
  });

  it('snapshot includes a row written just before, and search finds it', async () => {
    await addDocument(env, { id: uuid(1), name: 'Lighthouse lease' });
    await createSnapshot(env.db, target);

    const copy = new Database(target, { readonly: true });
    try {
      const found = copy
        .prepare(
          `SELECT d.id FROM documents_fts f JOIN documents d ON d.rowid = f.rowid
            WHERE documents_fts MATCH 'lighthouse'`,
        )
        .all();
      expect(found).toEqual([{ id: uuid(1) }]);
    } finally {
      copy.close();
    }
  });

  it('removes what an interrupted copy left behind', async () => {
    fs.mkdirSync(dir);
    fs.writeFileSync(`${target}.tmp`, 'half a database');
    fs.writeFileSync(`${target}.tmp-wal`, 'x');
    await createSnapshot(env.db, target);
    expect(fs.readdirSync(dir)).toEqual(['nightly-20260115.db']);
  });

  it.each([
    ['reports a problem', () => [{ integrity_check: 'row 3 missing from index' }]],
    [
      'cannot read the copy',
      () => {
        throw new Database.SqliteError('database disk image is malformed', 'SQLITE_CORRUPT');
      },
    ],
  ])('keeps the old copy when the check %s', async (_name, result) => {
    fs.mkdirSync(dir);
    fs.writeFileSync(target, 'the earlier copy');
    const pragma = Database.prototype.pragma;
    vi.spyOn(Database.prototype, 'pragma').mockImplementation(function (
      this: Database.Database,
      source: string,
      options?: Database.PragmaOptions,
    ) {
      return source.startsWith('integrity_check') ? result() : pragma.call(this, source, options);
    });

    await expect(createSnapshot(env.db, target)).rejects.toBeInstanceOf(DamagedDatabaseError);
    expect(fs.readdirSync(dir)).toEqual(['nightly-20260115.db']);
    expect(fs.readFileSync(target, 'utf8')).toBe('the earlier copy');
  });
});
