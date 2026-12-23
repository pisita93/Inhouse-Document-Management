import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { nightlyName } from '../src/backup/names.js';
import { loadConfig, type AppConfig } from '../src/config.js';
import { openDatabase } from '../src/db/connection.js';
import { createDocumentsRepo } from '../src/db/documentsRepo.js';
import { runMigrations } from '../src/db/migrations.js';
import { logger } from '../src/logger.js';
import { startServer, type RunningServer } from '../src/start.js';
import { createFileStore } from '../src/storage/fileStore.js';
import { addDocument, CREATED_AT, uuid } from './backupHelpers.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** 01:00 local time, an hour before the nightly backup. */
const START = new Date(2026, 2, 31, 1);

let tmp: string;
let running: RunningServer | undefined;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dms-start-'));
  vi.useFakeTimers({
    now: START,
    toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  });
});
afterEach(async () => {
  await running?.stop();
  running = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const backupDir = (): string => path.join(tmp, 'backup');

/** The settings a server gets from its environment, on a free port. */
function config(env: Record<string, string> = {}): AppConfig {
  const cfg = loadConfig({
    DATA_DIR: path.join(tmp, 'data'),
    DMS_INITIAL_USERNAME: 'tester',
    DMS_INITIAL_PASSWORD: 'a-test-password',
    ...env,
  });
  return { ...cfg, port: 0 };
}

function configWithBackup(): AppConfig {
  fs.mkdirSync(backupDir());
  return config({ BACKUP_DIR: backupDir() });
}

/** Adds a document that was deleted `days` ago. Returns its file. */
async function addDeletedDocument(cfg: AppConfig, days: number): Promise<string> {
  const db = openDatabase(cfg.dbPath);
  runMigrations(db);
  const repo = createDocumentsRepo(db);
  const store = createFileStore(cfg.fileRoot);
  await addDocument({ repo, store }, { id: uuid(1) });
  repo.softDelete(uuid(1), 'a-user', new Date(START.getTime() - days * DAY).toISOString());
  db.close();
  return store.derivePath(uuid(1), 'pdf', CREATED_AT);
}

/** Adds documents from before the duplicate check: their files haven't been read yet. */
async function addUnreadDocuments(cfg: AppConfig, count: number): Promise<void> {
  const db = openDatabase(cfg.dbPath);
  runMigrations(db);
  const env = { repo: createDocumentsRepo(db), store: createFileStore(cfg.fileRoot) };
  for (let n = 1; n <= count; n += 1) await addDocument(env, { id: uuid(n) });
  db.prepare('UPDATE documents SET file_hash = NULL').run();
  db.close();
}

function countUnread(cfg: AppConfig): number {
  const db = openDatabase(cfg.dbPath);
  try {
    const sql = 'SELECT COUNT(*) AS c FROM documents WHERE file_hash IS NULL';
    return (db.prepare(sql).get() as { c: number }).c;
  } finally {
    db.close();
  }
}

function countDocuments(cfg: AppConfig): number {
  const db = openDatabase(cfg.dbPath);
  try {
    return (db.prepare('SELECT COUNT(*) AS c FROM documents').get() as { c: number }).c;
  } finally {
    db.close();
  }
}

/** Lets work that a timer started finish. The clock doesn't move: `setImmediate` is real. */
async function settle(isDone: () => boolean = () => false, forMs = 300): Promise<void> {
  const end = performance.now() + forMs;
  while (!isDone() && performance.now() < end) await new Promise((r) => setImmediate(r));
}

const nightlyDatabases = (): string[] => {
  const dir = path.join(backupDir(), 'db');
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
};

describe('startServer', () => {
  it('answers on the port it reports', async () => {
    running = await startServer(config());
    expect(running.port).toBeGreaterThan(0);
    const res = await fetch(`http://127.0.0.1:${running.port}/api/health`);
    expect(res.status).toBe(200);
  });

  it('removes expired documents from the recycle bin a day after the start', async () => {
    const cfg = config();
    const file = await addDeletedDocument(cfg, 31);
    running = await startServer(cfg);

    vi.advanceTimersByTime(23 * HOUR);
    await settle();
    expect(fs.existsSync(file)).toBe(true);
    expect(countDocuments(cfg)).toBe(1);

    vi.advanceTimersByTime(2 * HOUR);
    await settle(() => !fs.existsSync(file), 5000);
    expect(fs.existsSync(file)).toBe(false);
    expect(countDocuments(cfg)).toBe(0);
  });

  it('makes a backup at 02:00 when there is a backup folder', async () => {
    const cfg = configWithBackup();
    const lastNight = {
      lastSuccessAt: new Date(START.getTime() - 23 * HOUR + MINUTE).toISOString(),
      fileCount: 0,
      totalBytes: 0,
      missingFiles: 0,
      lastError: null,
    };
    fs.writeFileSync(path.join(backupDir(), 'last-backup.json'), JSON.stringify(lastNight));
    running = await startServer(cfg);

    vi.advanceTimersByTime(59 * MINUTE);
    await settle();
    expect(nightlyDatabases()).toEqual([]);

    vi.advanceTimersByTime(2 * MINUTE);
    await settle(() => nightlyDatabases().some((name) => name.endsWith('.db')), 4000);
    await settle(); // the run writes its result after the copy
    expect(nightlyDatabases()).toEqual([nightlyName(START)]);
  });

  it('makes no backup without a backup folder', async () => {
    running = await startServer(config());
    vi.advanceTimersByTime(2 * HOUR);
    await settle();
    expect(fs.readdirSync(tmp)).toEqual(['data']);
  });

  it('reads the files of earlier documents for the duplicate check', async () => {
    const cfg = config();
    await addUnreadDocuments(cfg, 2);
    running = await startServer(cfg);
    await settle(() => countUnread(cfg) === 0, 4000);
    expect(countUnread(cfg)).toBe(0);
  });

  it('stop() ends that reading before the database closes', async () => {
    const cfg = config();
    await addUnreadDocuments(cfg, 200);
    const logged = [vi.spyOn(logger, 'error'), vi.spyOn(logger, 'warn')];
    const { stop } = await startServer(cfg);
    await stop();
    await settle();

    expect(countUnread(cfg)).toBeGreaterThan(0);
    for (const log of logged) expect(log).not.toHaveBeenCalled();
  });

  it('stop() ends the timers and closes the database, also when called twice', async () => {
    const cfg = configWithBackup();
    const file = await addDeletedDocument(cfg, 31);
    const { stop, port } = await startServer(cfg);

    expect(vi.getTimerCount()).toBeGreaterThan(0);
    await Promise.all([stop(), stop()]);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(2 * DAY);
    await settle();

    expect(fs.existsSync(file)).toBe(true);
    expect(nightlyDatabases()).toEqual([]);
    expect(countDocuments(cfg)).toBe(1);
    await expect(fetch(`http://127.0.0.1:${port}/api/health`)).rejects.toThrow();
    // Windows refuses to delete a file that is still open.
    expect(() => fs.rmSync(cfg.dbPath)).not.toThrow();
  });

  it('rejects, with the database closed, when the port is taken', async () => {
    const other = net.createServer();
    await new Promise<void>((resolve) => other.listen(0, () => resolve()));
    const { port } = other.address() as net.AddressInfo;
    const cfg = { ...config(), port };
    try {
      await expect(startServer(cfg)).rejects.toMatchObject({ code: 'EADDRINUSE' });
      expect(() => fs.rmSync(cfg.dbPath)).not.toThrow();
    } finally {
      await new Promise((resolve) => other.close(resolve));
    }
  });
});
