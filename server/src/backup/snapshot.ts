import fsp from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { DB } from '../db/connection.js';

/** The copy didn't pass SQLite's integrity check, so the live database may be damaged too. */
export class DamagedDatabaseError extends Error {
  constructor(detail: string) {
    super(`database copy failed its integrity check: ${detail}`);
    this.name = 'DamagedDatabaseError';
  }
}

const DAMAGED_CODES = /^SQLITE_(CORRUPT|NOTADB)/;

/** Removes `<target>.tmp` and SQLite's files beside it (`-wal`, `-shm`, `-journal`). */
async function removeTemporary(target: string): Promise<void> {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    await fsp.rm(`${target}.tmp${suffix}`, { force: true });
  }
}

function checkCopy(file: string): void {
  const copy = new Database(file);
  try {
    // Without this the copy needs -wal and -shm files beside it.
    copy.pragma('journal_mode = DELETE');
    const [first] = copy.pragma('integrity_check') as Array<{ integrity_check: string }>;
    if (first?.integrity_check !== 'ok') {
      throw new DamagedDatabaseError(first?.integrity_check ?? 'no result');
    }
  } finally {
    copy.close();
  }
}

/**
 * Copies the database to one checked file at `target`, safely while it is in use. An existing
 * `target` is replaced only once the new copy has passed. Not `VACUUM INTO`: that may
 * renumber rowids, which `documents_fts` joins on.
 */
export async function createSnapshot(db: DB, target: string): Promise<void> {
  await fsp.mkdir(path.dirname(target), { recursive: true });
  await removeTemporary(target);
  try {
    await db.backup(`${target}.tmp`);
    checkCopy(`${target}.tmp`);
    await fsp.rename(`${target}.tmp`, target);
  } catch (e) {
    await removeTemporary(target);
    if (e instanceof Database.SqliteError && DAMAGED_CODES.test(e.code)) {
      throw new DamagedDatabaseError(e.message);
    }
    throw e;
  }
}
