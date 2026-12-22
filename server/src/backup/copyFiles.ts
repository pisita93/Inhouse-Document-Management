import fsp from 'node:fs/promises';
import path from 'node:path';
import type { FileStore } from '../storage/fileStore.js';
import type { StoredFileRef } from './storedFiles.js';

/** A backup never leaves less free space than this, so it can't stop the DMS itself. */
export const MIN_FREE_BYTES = 2 * 1024 ** 3;

export class NoSpaceError extends Error {
  constructor(
    /** How much more space must be freed. */
    readonly neededBytes: number,
  ) {
    super(`not enough free space for the backup: ${neededBytes} more bytes needed`);
    this.name = 'NoSpaceError';
  }
}

export type FreeBytes = (dir: string) => Promise<number>;

export const diskFreeBytes: FreeBytes = async (dir) => {
  const { bavail, bsize } = await fsp.statfs(dir);
  return bavail * bsize;
};

export async function assertSpace(dir: string, bytes: number, freeBytes: FreeBytes): Promise<void> {
  const needed = bytes + MIN_FREE_BYTES - (await freeBytes(dir));
  if (needed > 0) throw new NoSpaceError(needed);
}

const isNotFound = (e: unknown): boolean => (e as NodeJS.ErrnoException).code === 'ENOENT';

/** The file's size, or null if it doesn't exist. */
async function sizeOf(file: string): Promise<number | null> {
  try {
    return (await fsp.stat(file)).size;
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
}

/** Copies through a `.tmp` name, so a finished name always means a complete file. */
async function copyOne(from: string, to: string, sizeBytes: number): Promise<void> {
  const tmp = `${to}.tmp`;
  await fsp.mkdir(path.dirname(to), { recursive: true });
  try {
    await fsp.copyFile(from, tmp);
    const copied = await sizeOf(tmp);
    if (copied !== sizeBytes) {
      throw new Error(`copy of ${from} has ${copied} bytes instead of ${sizeBytes}`);
    }
    await fsp.rename(tmp, to);
  } catch (e) {
    await fsp.rm(tmp, { force: true });
    throw e;
  }
}

interface CopyFilesOptions {
  files: StoredFileRef[];
  live: FileStore;
  backup: FileStore;
  backupRoot: string;
  /** Asked when a live file is missing: false means its document was deleted meanwhile. */
  isStillStored: (stem: string) => boolean;
  freeBytes: FreeBytes;
}

export interface CopyFilesResult {
  fileCount: number;
  totalBytes: number;
  missingFiles: number;
}

/**
 * Copies the files the backup doesn't have yet. Only reads from the live folder. A live file
 * that is gone or has the wrong size is counted, and never replaces a good copy.
 */
export async function copyFiles(opts: CopyFilesOptions): Promise<CopyFilesResult> {
  const pathIn = (store: FileStore, f: StoredFileRef): string =>
    store.derivePath(f.stem, f.ext, f.createdAt);
  const toCopy: StoredFileRef[] = [];
  let fileCount = 0;
  let totalBytes = 0;
  let missingFiles = 0;

  const countCopy = (f: StoredFileRef): void => {
    fileCount += 1;
    totalBytes += f.sizeBytes;
  };
  const countMissing = (f: StoredFileRef): void => {
    if (opts.isStillStored(f.stem)) missingFiles += 1;
  };

  for (const f of opts.files) {
    const isLiveGood = (await sizeOf(pathIn(opts.live, f))) === f.sizeBytes;
    const isBackedUp = (await sizeOf(pathIn(opts.backup, f))) === f.sizeBytes;
    if (!isLiveGood) countMissing(f);
    if (isBackedUp) countCopy(f);
    else if (isLiveGood) toCopy.push(f);
  }

  if (toCopy.length > 0) {
    const bytes = toCopy.reduce((sum, f) => sum + f.sizeBytes, 0);
    await assertSpace(opts.backupRoot, bytes, opts.freeBytes);
  }

  for (const f of toCopy) {
    const from = pathIn(opts.live, f);
    try {
      await copyOne(from, pathIn(opts.backup, f), f.sizeBytes);
      countCopy(f);
    } catch (e) {
      // Deleted since the check above; anything else is a real failure.
      if (!isNotFound(e) || (await sizeOf(from)) !== null) throw e;
      countMissing(f);
    }
  }
  return { fileCount, totalBytes, missingFiles };
}
