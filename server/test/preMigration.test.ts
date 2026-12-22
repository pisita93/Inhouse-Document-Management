import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { makeTestEnv } from './helpers.js';
import { addDocument, uuid } from './backupHelpers.js';
import { backupBeforeMigrations } from '../src/backup/preMigration.js';
import { openDatabase } from '../src/db/connection.js';

const NOW = new Date(2026, 0, 15, 9, 5, 7);

describe('backupBeforeMigrations', () => {
  let env: ReturnType<typeof makeTestEnv>;
  let migrationsDir: string;

  beforeEach(() => {
    env = makeTestEnv();
    // The real migrations plus one that hasn't run yet.
    migrationsDir = path.join(env.tmp, 'migrations');
    fs.cpSync('migrations', migrationsDir, { recursive: true });
    fs.writeFileSync(path.join(migrationsDir, '999_next.sql'), 'CREATE TABLE next_one (id TEXT);');
  });
  afterEach(() => env.cleanup());

  it('copies when a migration is pending and documents exist', async () => {
    await addDocument(env, { id: uuid(1) });
    const name = await backupBeforeMigrations(env.db, env.backupDir, NOW, migrationsDir);

    expect(name).toBe('pre-migration-20260115-090507.db');
    const copy = new Database(path.join(env.backupDir, name!), { readonly: true });
    try {
      expect(copy.prepare('SELECT id FROM documents').all()).toEqual([{ id: uuid(1) }]);
    } finally {
      copy.close();
    }
  });

  it('copies a database from before the rename to documents', async () => {
    const old = openDatabase(path.join(env.tmp, 'old.db'));
    try {
      old.exec(`CREATE TABLE receipts (id TEXT); INSERT INTO receipts VALUES ('a')`);
      expect(await backupBeforeMigrations(old, env.backupDir, NOW, migrationsDir)).not.toBeNull();
    } finally {
      old.close();
    }
  });

  it('does nothing when no migration is pending', async () => {
    await addDocument(env, { id: uuid(1) });
    expect(await backupBeforeMigrations(env.db, env.backupDir, NOW)).toBeNull();
    expect(fs.existsSync(env.backupDir)).toBe(false);
  });

  it('does nothing when there are no documents, or no tables at all', async () => {
    expect(await backupBeforeMigrations(env.db, env.backupDir, NOW, migrationsDir)).toBeNull();
    const fresh = openDatabase(path.join(env.tmp, 'fresh.db'));
    try {
      expect(await backupBeforeMigrations(fresh, env.backupDir, NOW, migrationsDir)).toBeNull();
    } finally {
      fresh.close();
    }
    expect(fs.existsSync(env.backupDir)).toBe(false);
  });

  it('rejects when the copy fails, and the migration has not run', async () => {
    await addDocument(env, { id: uuid(1) });
    fs.writeFileSync(env.backupDir, 'not a folder');
    await expect(
      backupBeforeMigrations(env.db, env.backupDir, NOW, migrationsDir),
    ).rejects.toThrow();
    expect(
      env.db.prepare(`SELECT name FROM sqlite_master WHERE name = 'next_one'`).get(),
    ).toBeUndefined();
  });

  it('keeps the newest 5 and leaves other files alone', async () => {
    await addDocument(env, { id: uuid(1) });
    fs.mkdirSync(env.backupDir);
    const old = [1, 2, 3, 4, 5, 6].map((d) => `pre-migration-2025120${d}-000000.db`);
    for (const f of [...old, 'receipts-20250101-000000.db', 'notes.txt']) {
      fs.writeFileSync(path.join(env.backupDir, f), 'x');
    }
    await backupBeforeMigrations(env.db, env.backupDir, NOW, migrationsDir);
    expect(fs.readdirSync(env.backupDir).sort()).toEqual([
      'notes.txt',
      ...old.slice(2),
      'pre-migration-20260115-090507.db',
      'receipts-20250101-000000.db',
    ]);
  });

  it('removes what an interrupted copy left behind, and nothing else', async () => {
    await addDocument(env, { id: uuid(1) });
    fs.mkdirSync(env.backupDir);
    const leftovers = ['', '-wal', '-shm', '-journal'].map(
      (suffix) => `pre-migration-20260114-080000.db.tmp${suffix}`,
    );
    const others = ['notes.tmp', 'receipts-20250101-000000.db.tmp'];
    for (const f of [...leftovers, ...others]) fs.writeFileSync(path.join(env.backupDir, f), 'x');
    await backupBeforeMigrations(env.db, env.backupDir, NOW, migrationsDir);
    expect(fs.readdirSync(env.backupDir).sort()).toEqual([
      'notes.tmp',
      'pre-migration-20260115-090507.db',
      'receipts-20250101-000000.db.tmp',
    ]);
  });
});
