import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { logger } from '../src/logger.js';
import { startHashBackfill } from '../src/storage/hashBackfill.js';
import { addDocument, CREATED_AT, uuid } from './backupHelpers.js';
import { makeTestEnv } from './helpers.js';

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

describe('startHashBackfill', () => {
  let env: ReturnType<typeof makeTestEnv>;

  beforeEach(() => {
    env = makeTestEnv();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    env.cleanup();
  });

  /** A document from before the duplicate check. Its file holds `text`, or is missing. */
  async function addUnread(n: number, text: string | null): Promise<void> {
    await addDocument(env, { id: uuid(n), bytes: text === null ? null : Buffer.from(text) });
    env.db.prepare('UPDATE documents SET file_hash = NULL WHERE id = ?').run(uuid(n));
  }

  function hashes(): Array<string | null> {
    return env.db.prepare('SELECT file_hash FROM documents ORDER BY id').pluck().all() as Array<
      string | null
    >;
  }

  function replaceFile(n: number, fileHash: string): void {
    const next = { originalName: 'n.pdf', mimeType: 'application/pdf', sizeBytes: 3, fileHash };
    env.fileVersionsRepo.replaceFile(
      uuid(n),
      { ...next, filename: `${uuid(99)}.pdf` },
      '2026-02-01T00:00:00.000Z',
      env.admin,
    );
  }

  it('gives every document without a hash the hash of its file', async () => {
    await addUnread(1, 'one');
    await addDocument(env, { id: uuid(2) }); // has a hash already
    await addUnread(3, 'three');
    env.repo.softDelete(uuid(3), env.admin, CREATED_AT); // it can be restored

    expect(await startHashBackfill(env).done).toBe(2);
    expect(hashes()).toEqual([sha256('one'), 'not-read', sha256('three')]);
  });

  it('reads one file at a time', async () => {
    await addUnread(1, 'one');
    await addUnread(2, 'two');
    await addUnread(3, 'three');
    let open = 0;
    let mostOpen = 0;
    vi.spyOn(env.store, 'openStream').mockImplementation(() => {
      open += 1;
      mostOpen = Math.max(mostOpen, open);
      return Readable.from([Buffer.from('x')]).on('close', () => (open -= 1));
    });

    expect(await startHashBackfill(env).done).toBe(3);
    expect(mostOpen).toBe(1);
  });

  it('logs and skips a missing file, and goes on', async () => {
    const warn = vi.spyOn(logger, 'warn');
    await addUnread(1, null);
    await addUnread(2, 'two');

    expect(await startHashBackfill(env).done).toBe(1);
    expect(hashes()).toEqual([null, sha256('two')]);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]![0]).toMatchObject({ filename: `${uuid(1)}.pdf` });
  });

  it('keeps the hash of a file that replaced the one being read', async () => {
    await addUnread(1, 'one');
    const openStream = env.store.openStream;
    vi.spyOn(env.store, 'openStream').mockImplementation((...args) => {
      replaceFile(1, 'hash-of-new');
      return openStream(...args);
    });

    expect(await startHashBackfill(env).done).toBe(0);
    expect(hashes()).toEqual(['hash-of-new']);
  });

  it('closes the file and writes nothing after stop()', async () => {
    await addUnread(1, 'one');
    await addUnread(2, 'two');
    const warn = vi.spyOn(logger, 'warn');
    const endless = new Readable({
      read() {
        setImmediate(() => this.push('x'));
      },
    });
    const open = vi.spyOn(env.store, 'openStream').mockReturnValue(endless);

    const backfill = startHashBackfill(env);
    await vi.waitFor(() => expect(open).toHaveBeenCalled());
    backfill.stop();

    expect(await backfill.done).toBe(0);
    expect(endless.destroyed).toBe(true);
    expect(open).toHaveBeenCalledOnce();
    expect(hashes()).toEqual([null, null]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('writes nothing when stop() comes just as the file ends', async () => {
    await addUnread(1, 'one');
    const stream = Readable.from([Buffer.from('one')]);
    vi.spyOn(env.store, 'openStream').mockReturnValue(stream);
    const backfill = startHashBackfill(env);
    stream.on('end', () => backfill.stop());

    expect(await backfill.done).toBe(0);
    expect(hashes()).toEqual([null]);
  });

  it('never rejects, also when the database fails', async () => {
    const error = vi.spyOn(logger, 'error');
    vi.spyOn(env.repo, 'nextUnhashed').mockImplementation(() => {
      throw new Error('db down');
    });
    expect(await startHashBackfill(env).done).toBe(0);
    expect(error).toHaveBeenCalledOnce();
  });
});
