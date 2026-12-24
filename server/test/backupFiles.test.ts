import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { makeTestEnv } from './helpers.js';
import { addDocument, CREATED_AT, uuid } from './backupHelpers.js';
import { createSnapshot } from '../src/backup/snapshot.js';
import { listStoredFiles } from '../src/backup/storedFiles.js';
import {
  copyFiles,
  diskFreeBytes,
  MIN_FREE_BYTES,
  NoSpaceError,
  type FreeBytes,
} from '../src/backup/copyFiles.js';
import { cleanUp } from '../src/backup/cleanUp.js';
import { createFileStore } from '../src/storage/fileStore.js';

let env: ReturnType<typeof makeTestEnv>;
let root: string;

beforeEach(() => {
  env = makeTestEnv();
  root = path.join(env.tmp, 'backup');
});
afterEach(() => {
  vi.restoreAllMocks();
  env.cleanup();
});

const nightly = (date: string): string => path.join(root, 'db', `nightly-${date}.db`);
const backedUp = (n: number): string => path.join(root, 'file', '2026', '01', `${uuid(n)}.pdf`);
const live = (n: number): string => env.store.derivePath(uuid(n), 'pdf', CREATED_AT);

/** One night's copy: the database, then its files. */
async function backUp(
  date = '20260115',
  opts: { storedStems?: () => string[]; freeBytes?: FreeBytes } = {},
) {
  await createSnapshot(env.db, nightly(date));
  return copyFiles({
    files: listStoredFiles(nightly(date)),
    live: env.store,
    backup: createFileStore(path.join(root, 'file')),
    backupRoot: root,
    storedStems: opts.storedStems ?? (() => env.fileVersionsRepo.allFileStems()),
    freeBytes: opts.freeBytes ?? diskFreeBytes,
  });
}

describe('copyFiles', () => {
  it('copies current files and archived versions in the same layout, and only once', async () => {
    await addDocument(env, { id: uuid(1), bytes: Buffer.from('first') });
    await env.store.write(uuid(2), 'png', CREATED_AT, Buffer.from('second!'));
    env.fileVersionsRepo.replaceFile(
      uuid(1),
      {
        filename: `${uuid(2)}.png`,
        originalName: 'b.png',
        mimeType: 'image/png',
        sizeBytes: 7,
        fileHash: 'not-read',
      },
      '2026-02-01T00:00:00.000Z',
      env.admin,
    );

    expect(await backUp()).toEqual({ fileCount: 2, totalBytes: 12, missingFiles: 0 });
    const second = path.join(root, 'file', '2026', '01', `${uuid(2)}.png`);
    expect(fs.readFileSync(backedUp(1), 'utf8')).toBe('first');
    expect(fs.readFileSync(second, 'utf8')).toBe('second!');

    const copy = vi.spyOn(fsp, 'copyFile');
    expect(await backUp()).toEqual({ fileCount: 2, totalBytes: 12, missingFiles: 0 });
    expect(copy).not.toHaveBeenCalled();
  });

  it('copies a backed-up file with the wrong size again', async () => {
    await addDocument(env, { id: uuid(1), bytes: Buffer.from('complete') });
    fs.mkdirSync(path.dirname(backedUp(1)), { recursive: true });
    fs.writeFileSync(backedUp(1), 'comp');
    await backUp();
    expect(fs.readFileSync(backedUp(1), 'utf8')).toBe('complete');
  });

  it('counts a truncated live file as missing and keeps the good copy', async () => {
    await addDocument(env, { id: uuid(1), bytes: Buffer.from('complete') });
    await backUp();
    fs.writeFileSync(live(1), 'comp');
    expect((await backUp()).missingFiles).toBe(1);
    expect(fs.readFileSync(backedUp(1), 'utf8')).toBe('complete');
  });

  it('counts a file gone from the live folder only while its document exists', async () => {
    await addDocument(env, { id: uuid(1), bytes: null });
    await addDocument(env, { id: uuid(2) });

    expect(await backUp()).toMatchObject({ fileCount: 1, missingFiles: 1 });
    expect(fs.existsSync(backedUp(2))).toBe(true);
    expect(await backUp('20260115', { storedStems: () => [] })).toMatchObject({
      fileCount: 1,
      missingFiles: 0,
    });
  });

  it('looks up the stored names once, however many files are missing', async () => {
    for (const n of [1, 2, 3]) await addDocument(env, { id: uuid(n), bytes: null });
    const storedStems = vi.fn(() => [uuid(1), uuid(3)]);
    expect((await backUp('20260115', { storedStems })).missingFiles).toBe(2);
    expect(storedStems).toHaveBeenCalledTimes(1);
  });

  it('treats a file deleted between the check and the copy as gone', async () => {
    await addDocument(env, { id: uuid(1) });
    await addDocument(env, { id: uuid(2) });
    const copyFile = fsp.copyFile;
    vi.spyOn(fsp, 'copyFile').mockImplementation(async (src, dest, mode) => {
      if (src === live(1)) fs.rmSync(live(1), { force: true });
      return copyFile(src, dest, mode);
    });
    expect(await backUp('20260115', { storedStems: () => [] })).toMatchObject({
      fileCount: 1,
      missingFiles: 0,
    });
  });

  it('stops before copying anything when less than 2 GB would stay free', async () => {
    await addDocument(env, { id: uuid(1), bytes: Buffer.alloc(60) });
    await addDocument(env, { id: uuid(2), bytes: Buffer.alloc(40) });
    const error = await backUp('20260115', { freeBytes: async () => MIN_FREE_BYTES + 70 }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(NoSpaceError);
    expect((error as NoSpaceError).neededBytes).toBe(30);
    expect(fs.existsSync(path.join(root, 'file'))).toBe(false);
  });

  it('leaves nothing half-written after a failed copy', async () => {
    await addDocument(env, { id: uuid(1) });
    vi.spyOn(fsp, 'copyFile').mockImplementation(async (_src, dest) => {
      fs.writeFileSync(dest as string, 'half');
      throw Object.assign(new Error('disk error'), { code: 'EIO' });
    });
    await expect(backUp()).rejects.toThrow('disk error');
    expect(fs.readdirSync(path.dirname(backedUp(1)))).toEqual([]);
  });

  it('counts an unreadable live file as missing and still copies the others', async () => {
    for (const n of [1, 2, 3]) await addDocument(env, { id: uuid(n) });
    const broken = Object.assign(new Error('bad sector'), { code: 'EIO' });
    const { copyFile, stat } = fsp;
    // The first can't be read; the second can't even be looked up.
    vi.spyOn(fsp, 'copyFile').mockImplementation(async (src, dest, mode) => {
      if (src === live(1)) throw broken;
      return copyFile(src, dest, mode);
    });
    vi.spyOn(fs, 'createReadStream').mockImplementation(
      () =>
        new Readable({
          read() {
            this.destroy(broken);
          },
        }) as fs.ReadStream,
    );
    vi.spyOn(fsp, 'stat').mockImplementation((async (file: string) => {
      if (file === live(2)) throw broken;
      return stat(file);
    }) as typeof fsp.stat);

    expect(await backUp()).toMatchObject({ fileCount: 1, missingFiles: 2 });
    expect(fs.existsSync(backedUp(3))).toBe(true);
  });

  it('reads the real free space', async () => {
    expect(await diskFreeBytes(env.tmp)).toBeGreaterThan(0);
  });
});

describe('cleanUp', () => {
  it('keeps the newest nightly databases', async () => {
    for (const day of ['01', '02', '03', '04']) await backUp(`202601${day}`);
    await cleanUp(root, 2);
    expect(fs.readdirSync(path.join(root, 'db'))).toEqual([
      'nightly-20260103.db',
      'nightly-20260104.db',
    ]);
  });

  it('keeps every database of the newest days', async () => {
    for (const name of ['20260101', '20260101-090000', '20260102', '20260102-090000', '20260103']) {
      await backUp(name);
    }
    fs.writeFileSync(`${nightly('20260103-100000')}.tmp`, 'x');
    await cleanUp(root, 2);
    expect(fs.readdirSync(path.join(root, 'db')).sort()).toEqual([
      'nightly-20260102-090000.db',
      'nightly-20260102.db',
      'nightly-20260103.db',
    ]);
  });

  it('keeps 30 by default', async () => {
    await backUp('20260101');
    for (let day = 1; day <= 31; day++) {
      fs.copyFileSync(nightly('20260101'), nightly(`202603${String(day).padStart(2, '0')}`));
    }
    await cleanUp(root);
    const left = fs.readdirSync(path.join(root, 'db'));
    expect(left).toHaveLength(30);
    expect(left[0]).toBe('nightly-20260302.db');
  });

  it('keeps the files of deleted documents while a kept database lists them', async () => {
    await addDocument(env, { id: uuid(1) });
    await addDocument(env, { id: uuid(2) });
    await backUp('20260101');
    // Everything is deleted by mistake, then the next backups run.
    env.repo.reset();
    await env.store.reset();
    await backUp('20260102');
    await cleanUp(root, 2);
    expect(fs.existsSync(backedUp(1))).toBe(true);
    expect(fs.existsSync(backedUp(2))).toBe(true);

    await backUp('20260103');
    await cleanUp(root, 2);
    expect(fs.existsSync(backedUp(1))).toBe(false);
    expect(fs.existsSync(backedUp(2))).toBe(false);
  });

  it("removes nothing when a kept database can't be read", async () => {
    await addDocument(env, { id: uuid(1) });
    await backUp('20260101');
    env.repo.reset();
    await backUp('20260102');
    fs.writeFileSync(nightly('20260103'), 'not a database');
    await expect(cleanUp(root, 2)).rejects.toThrow();
    expect(fs.readdirSync(path.join(root, 'db'))).toHaveLength(3);
    expect(fs.existsSync(backedUp(1))).toBe(true);
  });

  it('removes nothing when there is no database to compare with', async () => {
    await addDocument(env, { id: uuid(1) });
    await backUp('20260101');
    fs.rmSync(nightly('20260101'));
    await cleanUp(root);
    expect(fs.existsSync(backedUp(1))).toBe(true);
  });

  it('leaves unknown names alone and removes its own leftovers', async () => {
    await backUp('20260101');
    const month = path.join(root, 'file', '2026', '01');
    fs.mkdirSync(month, { recursive: true });
    const unknown = [
      path.join(root, 'notes.txt'),
      path.join(root, 'db', 'receipts.db'),
      path.join(root, 'db', 'mine.tmp'),
      path.join(month, 'not-a-uuid.pdf'),
      path.join(root, 'file', `${uuid(8)}.pdf`),
    ];
    const leftovers = [
      `${nightly('20260102')}.tmp`,
      `${nightly('20260102')}.tmp-wal`,
      `${backedUp(9)}.tmp`,
    ];
    for (const f of [...unknown, ...leftovers]) fs.writeFileSync(f, 'x');
    await cleanUp(root);
    for (const f of unknown) expect(fs.existsSync(f), f).toBe(true);
    for (const f of leftovers) expect(fs.existsSync(f), f).toBe(false);
  });

  it('works when no file has been copied yet', async () => {
    await backUp('20260101');
    await expect(cleanUp(root)).resolves.toBeUndefined();
  });
});
