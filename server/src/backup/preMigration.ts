import fsp from 'node:fs/promises';
import path from 'node:path';
import type { DB } from '../db/connection.js';
import { pendingMigrations } from '../db/migrations.js';
import { PRE_MIGRATION_LEFTOVER, PRE_MIGRATION_NAME, preMigrationName } from './names.js';
import { createSnapshot } from './snapshot.js';

const KEEP = 5;

function hasDocuments(db: DB): boolean {
  // `receipts` is what the table was called before migration 002.
  const tables = db
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('documents', 'receipts')`,
    )
    .all() as Array<{ name: string }>;
  return tables.some((t) => db.prepare(`SELECT 1 FROM ${t.name} LIMIT 1`).get() !== undefined);
}

/**
 * Copies the database into `dir` when migrations are about to change one that has documents.
 * Returns the file name, or null when no copy was needed. Rejects if the copy fails, so
 * startup stops before anything has changed.
 */
export async function backupBeforeMigrations(
  db: DB,
  dir: string,
  now: Date,
  migrationsDir?: string,
): Promise<string | null> {
  if (pendingMigrations(db, migrationsDir).length === 0 || !hasDocuments(db)) return null;
  const name = preMigrationName(now);
  await createSnapshot(db, path.join(dir, name));

  const names = await fsp.readdir(dir);
  const surplus = names
    .filter((f) => PRE_MIGRATION_NAME.test(f))
    .sort()
    .slice(0, -KEEP);
  const leftovers = names.filter((f) => PRE_MIGRATION_LEFTOVER.test(f));
  for (const f of [...surplus, ...leftovers]) await fsp.rm(path.join(dir, f), { force: true });
  return name;
}
