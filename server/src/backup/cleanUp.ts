import fsp from 'node:fs/promises';
import path from 'node:path';
import { createFileStore } from '../storage/fileStore.js';
import { NIGHTLY_NAME } from './names.js';
import { listStoredFiles } from './storedFiles.js';

const KEEP_DAYS = 30;

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const STORED_FILE = new RegExp(`^\\d{4}/\\d{2}/${UUID}\\.\\w+$`);
const STORED_FILE_LEFTOVER = new RegExp(`^\\d{4}/\\d{2}/${UUID}\\.\\w+\\.tmp$`);
const NIGHTLY_LEFTOVER = /^nightly-\d{8}(-\d{6})?\.db\.tmp(-wal|-shm|-journal)?$/;

/** Everything below `dir` as `a/b/c`, or nothing if the folder doesn't exist yet. */
async function listBelow(dir: string): Promise<string[]> {
  try {
    const found = await fsp.readdir(dir, { recursive: true });
    return found.map((f) => f.split(path.sep).join('/'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
}

/**
 * Keeps every nightly database of the newest days, and removes a backed-up file only when none of them
 * lists it. Reads every kept database before deleting anything: if one can't be read, this
 * rejects and nothing is removed. Names that aren't the app's own are never touched.
 */
export async function cleanUp(backupDir: string, keepDays = KEEP_DAYS): Promise<void> {
  const dbDir = path.join(backupDir, 'db');
  const fileDir = path.join(backupDir, 'file');
  const dbNames = await listBelow(dbDir);
  const dayOf = (name: string): string | undefined => NIGHTLY_NAME.exec(name)?.[1];
  const nightly = dbNames.filter((f) => dayOf(f) !== undefined);
  const days = new Set([...new Set(nightly.map(dayOf))].sort().slice(-keepDays));
  const kept = nightly.filter((f) => days.has(dayOf(f)));
  if (kept.length === 0) return;

  const store = createFileStore(fileDir);
  const needed = new Set(
    kept.flatMap((name) =>
      listStoredFiles(path.join(dbDir, name)).map((f) =>
        store.derivePath(f.stem, f.ext, f.createdAt),
      ),
    ),
  );

  const surplus = nightly.filter((f) => !days.has(dayOf(f)));
  for (const name of [...surplus, ...dbNames.filter((f) => NIGHTLY_LEFTOVER.test(f))]) {
    await fsp.rm(path.join(dbDir, name), { force: true });
  }
  for (const name of await listBelow(fileDir)) {
    const full = path.join(fileDir, name);
    const isUnlisted = STORED_FILE.test(name) && !needed.has(full);
    if (isUnlisted || STORED_FILE_LEFTOVER.test(name)) await fsp.rm(full, { force: true });
  }
}
