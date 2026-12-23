import type { Readable } from 'node:stream';
import type { createDocumentsRepo } from '../db/documentsRepo.js';
import { logger } from '../logger.js';
import { hashStream } from './fileHash.js';
import { splitFilename, type FileStore } from './fileStore.js';

export interface HashBackfillDeps {
  repo: ReturnType<typeof createDocumentsRepo>;
  store: FileStore;
}

export interface HashBackfill {
  /** Ends the run at once; nothing is written after this. */
  stop(): void;
  /** How many files were read. Never rejects. */
  done: Promise<number>;
}

/**
 * Reads the files stored before the duplicate check existed, one at a time, so that they count
 * too. A file that can't be read is logged and tried again at the next start.
 */
export function startHashBackfill({ repo, store }: HashBackfillDeps): HashBackfill {
  let isStopped = false;
  let current: Readable | undefined;

  async function readAll(): Promise<number> {
    let count = 0;
    let afterRowid = 0;
    while (!isStopped) {
      const doc = repo.nextUnhashed(afterRowid);
      if (!doc) break;
      afterRowid = doc.rowid;
      const { stem, ext } = splitFilename(doc.filename);
      try {
        current = store.openStream(stem, ext, doc.createdAt);
        const hash = await hashStream(current);
        if (!isStopped && repo.setHash(doc.id, doc.filename, hash)) count += 1;
      } catch (err) {
        if (isStopped) break; // stop() closed the file
        logger.warn({ err, filename: doc.filename }, "a stored file couldn't be read");
      }
    }
    return count;
  }

  const done = readAll().then(
    (count) => {
      if (count > 0) logger.info({ count }, 'read earlier files for the duplicate check');
      return count;
    },
    (err: unknown) => {
      logger.error({ err }, 'reading earlier files for the duplicate check failed');
      return 0;
    },
  );

  return {
    stop() {
      isStopped = true;
      current?.destroy();
    },
    done,
  };
}
