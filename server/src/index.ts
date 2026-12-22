import fs from 'node:fs';
import { loadConfig } from './config.js';
import { logger } from './logger.js';
import { openDatabase } from './db/connection.js';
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
import { buildApp } from './app.js';
import { ensureAccounts } from './auth/bootstrap.js';
import path from 'node:path';

function assertWritable(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
  const probe = path.join(dir, `.write-probe-${process.pid}`);
  fs.writeFileSync(probe, '');
  fs.unlinkSync(probe);
}

async function main(): Promise<void> {
  const cfg = loadConfig(process.env);
  logger.info({ port: cfg.port, dataDir: cfg.dataDir }, 'starting');

  assertWritable(cfg.fileRoot);
  assertWritable(path.dirname(cfg.dbPath));

  const db = openDatabase(cfg.dbPath);
  const dbBackupsDir = path.join(path.dirname(cfg.dbPath), 'backups');
  const copy = await backupBeforeMigrations(db, dbBackupsDir, new Date());
  if (copy) logger.info({ copy }, 'copied the database before migrating it');
  runMigrations(db);
  const repo = createDocumentsRepo(db);
  const documentTypesRepo = createDocumentTypesRepo(db);
  const categoriesRepo = createCategoriesRepo(db);
  const tagsRepo = createTagsRepo(db);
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
    documentTypesRepo,
    categoriesRepo,
    tagsRepo,
    fileVersionsRepo,
    usersRepo,
    sessionsRepo,
    store,
    db,
    fileRoot: cfg.fileRoot,
    backupDir: dbBackupsDir,
    backup,
    staticDir: fs.existsSync(staticDir) ? staticDir : undefined,
    testResetEnabled: process.env.E2E_RESET_ENABLED === '1',
  });

  const server = app.listen(cfg.port, () => {
    logger.info({ port: cfg.port }, 'listening');
  });

  const stopPurges = startPurgeSchedule({ repo, fileVersionsRepo, store });
  const stopBackups = backup ? startBackupSchedule(backup) : undefined;

  for (const sig of ['SIGINT', 'SIGTERM'] as const) {
    process.on(sig, () => {
      logger.info({ sig }, 'shutting down');
      stopPurges();
      stopBackups?.();
      server.close(() => {
        db.close();
        process.exit(0);
      });
    });
  }
}

main().catch((err: unknown) => {
  logger.fatal({ err }, err instanceof Error ? err.message : 'startup failed');
  process.exit(1);
});
