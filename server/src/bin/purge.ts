import type { createDocumentsRepo } from '../db/documentsRepo.js';
import type { FileVersionsRepo } from '../db/fileVersionsRepo.js';
import { logger } from '../logger.js';
import { splitFilename, type FileStore } from '../storage/fileStore.js';
import { BIN_DAYS, DAY_MS } from './retention.js';

const CHECK_EVERY_MS = 60 * 60_000;

export interface PurgeDeps {
  repo: ReturnType<typeof createDocumentsRepo>;
  fileVersionsRepo: FileVersionsRepo;
  store: FileStore;
}

/**
 * Removes a document in the recycle bin and all its files. False, with nothing removed, when it
 * isn't in the bin (any more), or was deleted after `deletedBefore`. A file that can't be
 * removed is logged; the orphan clean-up in Settings removes it later.
 */
export async function deleteForever(
  deps: PurgeDeps,
  id: string,
  deletedBefore?: string,
): Promise<boolean> {
  const doc = deps.repo.getDeleted(id);
  if (!doc) return false;
  // Read the archived names first: deleting the row cascades to the archive rows.
  const filenames = [doc.filename, ...deps.fileVersionsRepo.archivedFilenames(id)];
  if (!deps.repo.deleteForever(id, deletedBefore)) return false;
  for (const filename of filenames) {
    const { stem, ext } = splitFilename(filename);
    try {
      await deps.store.unlink(stem, ext, doc.createdAt);
    } catch (err) {
      logger.error({ err, filename }, "a deleted document's file couldn't be removed");
    }
  }
  return true;
}

/** Removes every document whose time in the recycle bin is over. Returns how many. */
export async function purgeExpired(deps: PurgeDeps, now: Date): Promise<number> {
  const before = new Date(now.getTime() - BIN_DAYS * DAY_MS).toISOString();
  let removed = 0;
  for (const id of deps.repo.expiredIds(before)) {
    try {
      if (await deleteForever(deps, id, before)) removed += 1;
    } catch (err) {
      logger.error({ err, id }, "an expired document couldn't be removed; trying again in an hour");
    }
  }
  if (removed > 0) logger.info({ removed }, 'emptied expired documents from the recycle bin');
  return removed;
}

/** Purges now and then every hour. Returns a function that stops it. */
export function startPurgeSchedule(
  deps: PurgeDeps,
  now: () => Date = () => new Date(),
): () => void {
  const purge = (): void => {
    purgeExpired(deps, now()).catch((err: unknown) => {
      logger.error({ err }, 'emptying the recycle bin failed; trying again in an hour');
    });
  };
  purge();
  const timer = setInterval(purge, CHECK_EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
