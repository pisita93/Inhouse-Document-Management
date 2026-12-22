import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { BackupStatusDTOSchema, type BackupStatusDTO } from '../../../shared/schemas.js';
import type { DB } from '../db/connection.js';
import type { FileVersionsRepo } from '../db/fileVersionsRepo.js';
import { logger } from '../logger.js';
import { createFileStore, type FileStore } from '../storage/fileStore.js';
import { cleanUp } from './cleanUp.js';
import {
  assertSpace,
  copyFiles,
  diskFreeBytes,
  NoSpaceError,
  type FreeBytes,
} from './copyFiles.js';
import { laterNightlyName, nightlyName } from './names.js';
import { createSnapshot, DamagedDatabaseError } from './snapshot.js';
import { listStoredFiles } from './storedFiles.js';

const HOUR_MS = 60 * 60 * 1000;
const OVERDUE_AFTER_MS = 48 * HOUR_MS;
/** With no backup ever, the first one gets this long after startup before it counts as overdue. */
const FIRST_BACKUP_GRACE_MS = HOUR_MS;

/** What `last-backup.json` holds. */
const LastResultSchema = BackupStatusDTOSchema.pick({
  fileCount: true,
  totalBytes: true,
  missingFiles: true,
  lastError: true,
}).extend({ lastSuccessAt: z.string().datetime().nullable() });
type LastResult = z.infer<typeof LastResultSchema>;

const NO_BACKUP_YET: LastResult = {
  lastSuccessAt: null,
  fileCount: 0,
  totalBytes: 0,
  missingFiles: 0,
  lastError: null,
};

export const NOT_CONFIGURED: BackupStatusDTO = {
  configured: false,
  running: false,
  overdue: false,
  ...NO_BACKUP_YET,
};

class FolderUnavailableError extends Error {}

const FOLDER_CODES = new Set(['EACCES', 'EPERM', 'EROFS', 'ENOENT', 'ENOTDIR', 'EEXIST']);
const FULL_CODES = new Set(['ENOSPC', 'EDQUOT', 'SQLITE_FULL']);

const codeOf = (e: unknown): string => String((e as { code?: unknown } | null)?.code ?? '');

/**
 * The backup folder itself is never created: if its mount is missing, the copy would land
 * inside the container and disappear with it.
 */
async function prepareFolders(backupDir: string): Promise<void> {
  const probe = path.join(backupDir, '.write-probe');
  try {
    await fsp.writeFile(probe, '');
    await fsp.rm(probe, { force: true });
    await fsp.mkdir(path.join(backupDir, 'db'), { recursive: true });
    await fsp.mkdir(path.join(backupDir, 'file'), { recursive: true });
  } catch (e) {
    if (FOLDER_CODES.has(codeOf(e))) {
      throw new FolderUnavailableError(`can't write to ${backupDir}`, { cause: e });
    }
    throw e;
  }
}

function toLastError(e: unknown): NonNullable<LastResult['lastError']> {
  if (e instanceof NoSpaceError) return { code: 'NO_SPACE', neededBytes: e.neededBytes };
  if (e instanceof DamagedDatabaseError) return { code: 'DATABASE_DAMAGED' };
  if (e instanceof FolderUnavailableError) return { code: 'FOLDER_UNAVAILABLE' };
  if (FULL_CODES.has(codeOf(e))) return { code: 'NO_SPACE' };
  return { code: 'FAILED' };
}

function readLastResult(file: string): LastResult {
  try {
    return LastResultSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (err) {
    if (codeOf(err) !== 'ENOENT') logger.warn({ err }, 'last-backup.json is unreadable; ignored');
    return NO_BACKUP_YET;
  }
}

/** The size of the database file a copy will have. */
function databaseBytes(db: DB): number {
  const pages = db.pragma('page_count', { simple: true }) as number;
  return pages * (db.pragma('page_size', { simple: true }) as number);
}

export interface BackupService {
  /** Starts a run and resolves when it ends; null if one is already running. Never rejects. */
  run(): Promise<void> | null;
  status(): BackupStatusDTO;
  /** Since this process started. */
  lastAttemptAt(): Date | null;
}

interface BackupServiceOptions {
  db: DB;
  live: FileStore;
  fileVersionsRepo: FileVersionsRepo;
  backupDir: string;
  now?: () => Date;
  freeBytes?: FreeBytes;
}

export function createBackupService(opts: BackupServiceOptions): BackupService {
  const { db, live, fileVersionsRepo, backupDir } = opts;
  const now = opts.now ?? (() => new Date());
  const freeBytes = opts.freeBytes ?? diskFreeBytes;
  const resultFile = path.join(backupDir, 'last-backup.json');
  const startedAt = now();
  let last = readLastResult(resultFile);
  let running = false;
  let attemptedAt: Date | null = null;

  async function backUp(at: Date): Promise<LastResult> {
    await prepareFolders(backupDir);
    await assertSpace(backupDir, databaseBytes(db), freeBytes);
    // A later backup on the same day gets its own name. Replacing the first one would lose
    // the files of documents deleted since, which is when someone presses "Back up now".
    const first = path.join(backupDir, 'db', nightlyName(at));
    const isLater = fs.existsSync(first);
    const snapshot = isLater ? path.join(backupDir, 'db', laterNightlyName(at)) : first;
    await createSnapshot(db, snapshot);
    try {
      return await copyListedFiles(snapshot);
    } catch (e) {
      // Failed runs are retried hourly; don't keep another database for each.
      if (isLater) await fsp.rm(snapshot, { force: true });
      throw e;
    }
  }

  async function copyListedFiles(snapshot: string): Promise<LastResult> {
    const copied = await copyFiles({
      files: listStoredFiles(snapshot),
      live,
      backup: createFileStore(path.join(backupDir, 'file')),
      backupRoot: backupDir,
      storedStems: () => fileVersionsRepo.allFileStems(),
      freeBytes,
    });
    return { ...copied, lastSuccessAt: now().toISOString(), lastError: null };
  }

  async function remember(result: LastResult): Promise<void> {
    last = result;
    try {
      await fsp.writeFile(`${resultFile}.tmp`, JSON.stringify(result, null, 2));
      await fsp.rename(`${resultFile}.tmp`, resultFile);
    } catch (err) {
      logger.warn({ err }, "couldn't write last-backup.json");
    }
  }

  async function runOnce(at: Date): Promise<void> {
    try {
      const result = await backUp(at);
      await remember(result);
      logger.info({ ...result }, 'backup finished');
    } catch (err) {
      logger.error({ err }, 'backup failed');
      const lastError = toLastError(err);
      await remember({ ...last, lastError });
      // Only a full disk goes on to the clean-up: expired copies may be what fills it.
      if (lastError.code !== 'NO_SPACE') return;
    }
    try {
      await cleanUp(backupDir);
    } catch (err) {
      logger.error({ err }, 'backup clean-up failed; nothing was lost');
    }
  }

  function isOverdue(): boolean {
    const elapsedSince = (t: Date): number => now().getTime() - t.getTime();
    return last.lastSuccessAt
      ? elapsedSince(new Date(last.lastSuccessAt)) > OVERDUE_AFTER_MS
      : elapsedSince(startedAt) > FIRST_BACKUP_GRACE_MS;
  }

  return {
    run() {
      if (running) return null;
      running = true;
      attemptedAt = now();
      return runOnce(attemptedAt).finally(() => {
        running = false;
      });
    },
    status: () => ({ configured: true, running, overdue: isOverdue(), ...last }),
    lastAttemptAt: () => attemptedAt,
  };
}
