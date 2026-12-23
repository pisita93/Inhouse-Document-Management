import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createReadStream } from 'node:fs';
import type { Readable } from 'node:stream';

/** Splits a stored filename ('<stem>.<ext>') into its stem and extension. */
export function splitFilename(filename: string): { stem: string; ext: string } {
  const ext = path.extname(filename);
  return { stem: path.basename(filename, ext), ext: ext.slice(1) };
}

/**
 * Stores file bytes under <root>/<YYYY>/<MM>/<stem>.<ext>, where the folder comes from the
 * document's created_at. Every stored file has its own stem (a UUID); for files uploaded
 * before versioning, the stem is the document id.
 */
export function createFileStore(root: string) {
  function derivePath(stem: string, ext: string, createdAt: string): string {
    const year = createdAt.slice(0, 4);
    const month = createdAt.slice(5, 7);
    return path.join(root, year, month, `${stem}.${ext}`);
  }

  async function write(stem: string, ext: string, createdAt: string, bytes: Buffer): Promise<void> {
    const full = derivePath(stem, ext, createdAt);
    await fsp.mkdir(path.dirname(full), { recursive: true });
    await fsp.writeFile(full, bytes);
  }

  function openStream(stem: string, ext: string, createdAt: string): Readable {
    return createReadStream(derivePath(stem, ext, createdAt));
  }

  function exists(stem: string, ext: string, createdAt: string): boolean {
    return fs.existsSync(derivePath(stem, ext, createdAt));
  }

  /** The file's size in bytes, or null if there is no such file. */
  function size(stem: string, ext: string, createdAt: string): number | null {
    const stats = fs.statSync(derivePath(stem, ext, createdAt), { throwIfNoEntry: false });
    return stats?.isFile() ? stats.size : null;
  }

  async function unlink(stem: string, ext: string, createdAt: string): Promise<void> {
    try {
      await fsp.unlink(derivePath(stem, ext, createdAt));
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') throw err;
    }
  }

  async function reset(): Promise<void> {
    await fsp.rm(root, { recursive: true, force: true });
    await fsp.mkdir(root, { recursive: true });
  }

  return { derivePath, write, openStream, exists, size, unlink, reset };
}

export type FileStore = ReturnType<typeof createFileStore>;
