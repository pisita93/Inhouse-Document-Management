import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { logger } from '../logger.js';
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

/** Like sizeOf, but a live file that can't be looked up counts as gone instead of failing. */
async function liveSizeOf(file: string): Promise<number | null> {
  try {
    return await sizeOf(file);
  } catch (err) {
    logger.error({ err, file }, "stored file can't be read");
    return null;
  }
}

/** Reads the file to its end, to tell a damaged original from a problem in the backup folder. */
async function isReadable(file: string): Promise<boolean> {
  try {
    for await (const _chunk of fs.createReadStream(file));
    return true;
  } catch (err) {
    if (!isNotFound(err)) logger.error({ err, file }, "stored file can't be read");
    return false;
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
  /** The files that exist now, asked once at the end if any are missing: a file that is no
   * longer listed had its document deleted during the backup. */
  storedStems: () => string[];
  freeBytes: FreeBytes;
}

export interface CopyFilesResult {
  fileCount: number;
  totalBytes: number;
  missingFiles: number;
}

/**
 * Copies the files the backup doesn't have yet. Only reads from the live folder. A live file
 * that is gone, unreadable or the wrong size is counted, never replaces a good copy, and
 * doesn't stop the others from being copied.
 */
export async function copyFiles(opts: CopyFilesOptions): Promise<CopyFilesResult> {
  const pathIn = (store: FileStore, f: StoredFileRef): string =>
    store.derivePath(f.stem, f.ext, f.createdAt);
  const toCopy: StoredFileRef[] = [];
  let fileCount = 0;
  let totalBytes = 0;
  const missing: StoredFileRef[] = [];

  const countCopy = (f: StoredFileRef): void => {
    fileCount += 1;
    totalBytes += f.sizeBytes;
  };

  for (const f of opts.files) {
    const isLiveGood = (await liveSizeOf(pathIn(opts.live, f))) === f.sizeBytes;
    const isBackedUp = (await sizeOf(pathIn(opts.backup, f))) === f.sizeBytes;
    if (!isLiveGood) missing.push(f);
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
      // A good original means the backup folder is the problem, and that ends the run.
      if (await isReadable(from)) throw e;
      missing.push(f);
    }
  }
  const stored = new Set(missing.length > 0 ? opts.storedStems() : []);
  const missingFiles = missing.filter((f) => stored.has(f.stem)).length;
  return { fileCount, totalBytes, missingFiles };
}
