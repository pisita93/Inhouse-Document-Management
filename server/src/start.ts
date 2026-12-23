import { once } from 'node:events';
import fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { AppConfig } from './config.js';
import { logger } from './logger.js';
import { openDatabase, type DB } from './db/connection.js';
import { runMigrations } from './db/migrations.js';
import { backupBeforeMigrations } from './backup/preMigration.js';
import { createCategoriesRepo } from './db/categoriesRepo.js';
import { createDocumentsRepo } from './db/documentsRepo.js';
import { createDocumentTypesRepo } from './db/documentTypesRepo.js';
import { createTagsRepo } from './db/tagsRepo.js';
import { createFileVersionsRepo } from './db/fileVersionsRepo.js';
import { createUsersRepo } from './db/usersRepo.js';
import { createSessionsRepo } from './db/sessionsRepo.js';
import { startPurgeSchedule } from './bin/purge.js';
import { startBackupSchedule } from './backup/schedule.js';
import { createBackupService } from './backup/service.js';
import { createFileStore } from './storage/fileStore.js';
import { startHashBackfill, type HashBackfill } from './storage/hashBackfill.js';
import { buildApp } from './app.js';
import { ensureAccounts } from './auth/bootstrap.js';

export interface StartOptions {
  testResetEnabled?: boolean;
}

export interface RunningServer {
  /** The real port, also when the configured one is 0. */
  port: number;
  /** Stops the timers and the background reading, then the server, then closes the database. Safe to call twice. */
  stop(): Promise<void>;
}

function assertWritable(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
  const probe = path.join(dir, `.write-probe-${process.pid}`);
  fs.writeFileSync(probe, '');
  fs.unlinkSync(probe);
}

/** Everything the app does at startup, apart from reading the environment and handling signals. */
export async function startServer(
  cfg: AppConfig,
  options: StartOptions = {},
): Promise<RunningServer> {
  assertWritable(cfg.fileRoot);
  assertWritable(path.dirname(cfg.dbPath));

  const db = openDatabase(cfg.dbPath);
  try {
    return await startWithDatabase(db, cfg, options);
  } catch (err) {
    db.close();
    throw err;
  }
}

async function startWithDatabase(
  db: DB,
  cfg: AppConfig,
  options: StartOptions,
): Promise<RunningServer> {
  const dbBackupsDir = path.join(path.dirname(cfg.dbPath), 'backups');
  const copy = await backupBeforeMigrations(db, dbBackupsDir, new Date());
  if (copy) logger.info({ copy }, 'copied the database before migrating it');
  runMigrations(db);
  const repo = createDocumentsRepo(db);
  const fileVersionsRepo = createFileVersionsRepo(db);
  const usersRepo = createUsersRepo(db);
  const sessionsRepo = createSessionsRepo(db);
  const store = createFileStore(cfg.fileRoot);

  const now = new Date();
  sessionsRepo.deleteExpired(now);
  await ensureAccounts({ usersRepo, sessionsRepo }, cfg.auth, now);

  const backup = cfg.backupDir
    ? createBackupService({ db, live: store, fileVersionsRepo, backupDir: cfg.backupDir })
    : undefined;

  const staticDir = path.resolve(process.cwd(), 'client/dist');
  const app = buildApp({
    repo,
    documentTypesRepo: createDocumentTypesRepo(db),
    categoriesRepo: createCategoriesRepo(db),
    tagsRepo: createTagsRepo(db),
    fileVersionsRepo,
    usersRepo,
    sessionsRepo,
    store,
    db,
    fileRoot: cfg.fileRoot,
    backupDir: dbBackupsDir,
    backup,
    staticDir: fs.existsSync(staticDir) ? staticDir : undefined,
    testResetEnabled: options.testResetEnabled,
  });

  const server = app.listen(cfg.port);
  await once(server, 'listening'); // rejects when the port can't be used
  const { port } = server.address() as AddressInfo;
  logger.info({ port }, 'listening');

  const stopTimers = [
    startPurgeSchedule({ repo, fileVersionsRepo, store }),
    ...(backup ? [startBackupSchedule(backup)] : []),
  ];
  const backfill = startHashBackfill({ repo, store });
  let stopping: Promise<void> | undefined;
  return {
    port,
    stop: () => (stopping ??= stopAll({ stopTimers, backfill, server, db })),
  };
}

interface Running {
  stopTimers: Array<() => void>;
  backfill: HashBackfill;
  server: Server;
  db: DB;
}

async function stopAll({ stopTimers, backfill, server, db }: Running): Promise<void> {
  for (const stopTimer of stopTimers) stopTimer();
  backfill.stop();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await backfill.done;
  db.close();
}
