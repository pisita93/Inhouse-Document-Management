import express, { type Express } from 'express';
import { pinoHttp } from 'pino-http';
import { logger } from './logger.js';
import { errorHandler } from './middleware/errorHandler.js';
import { backupRouter } from './routes/backup.js';
import { binRouter } from './routes/bin.js';
import { bulkRouter } from './routes/bulk.js';
import { categoriesRouter } from './routes/categories.js';
import { documentsRouter } from './routes/documents.js';
import { documentTypesRouter } from './routes/documentTypes.js';
import { healthRouter } from './routes/health.js';
import { maintenanceRouter } from './routes/maintenance.js';
import { tagsRouter } from './routes/tags.js';
import { zipRouter } from './routes/zip.js';
import { authRouter } from './routes/auth.js';
import { usersRouter } from './routes/users.js';
import { originCheck } from './auth/originCheck.js';
import { requireAdmin } from './auth/requireAdmin.js';
import { requireSession } from './auth/requireSession.js';
import type { UsersRepo } from './db/usersRepo.js';
import type { SessionsRepo } from './db/sessionsRepo.js';
import type { createCategoriesRepo } from './db/categoriesRepo.js';
import type { createDocumentsRepo } from './db/documentsRepo.js';
import type { createDocumentTypesRepo } from './db/documentTypesRepo.js';
import type { createTagsRepo } from './db/tagsRepo.js';
import type { FileVersionsRepo } from './db/fileVersionsRepo.js';
import type { FileStore } from './storage/fileStore.js';
import type { DB } from './db/connection.js';
import type { BackupService } from './backup/service.js';

export interface AppDeps {
  repo: ReturnType<typeof createDocumentsRepo>;
  documentTypesRepo: ReturnType<typeof createDocumentTypesRepo>;
  categoriesRepo: ReturnType<typeof createCategoriesRepo>;
  tagsRepo: ReturnType<typeof createTagsRepo>;
  fileVersionsRepo: FileVersionsRepo;
  usersRepo: UsersRepo;
  sessionsRepo: SessionsRepo;
  store: FileStore;
  db: DB;
  fileRoot: string;
  /** Where database backups are written, e.g. before a file name repair. */
  backupDir: string;
  /** The nightly backup; left out when BACKUP_DIR isn't set. */
  backup?: BackupService;
  staticDir?: string;
  testResetEnabled?: boolean;
}

export function buildApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(pinoHttp({ logger }));
  app.use(express.json());
  app.use('/api/health', healthRouter());
  if (deps.testResetEnabled) {
    app.post('/api/test/reset', async (_req, res, next) => {
      try {
        deps.repo.reset();
        const viewer = { id: '', isAdmin: true };
        const categories = deps.categoriesRepo.list({ includeDisabled: true }, viewer);
        for (const { id } of categories) deps.categoriesRepo.delete(id);
        await deps.store.reset();
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    });
  }
  app.use('/api', originCheck());
  app.use('/api', requireSession({ sessionsRepo: deps.sessionsRepo }));
  app.use('/api/auth', authRouter({ usersRepo: deps.usersRepo, sessionsRepo: deps.sessionsRepo }));
  app.use(
    '/api/users',
    requireAdmin(),
    usersRouter({ usersRepo: deps.usersRepo, sessionsRepo: deps.sessionsRepo }),
  );
  app.use('/api/documents', documentsRouter(deps));
  app.use('/api/bin', binRouter(deps));
  app.use('/api/bulk/zip', zipRouter(deps));
  app.use('/api/bulk', bulkRouter(deps));
  app.use('/api/document-types', documentTypesRouter({ repo: deps.documentTypesRepo }));
  app.use('/api/categories', categoriesRouter({ repo: deps.categoriesRepo }));
  app.use('/api/tags', tagsRouter({ repo: deps.tagsRepo }));
  app.use('/api/maintenance', requireAdmin());
  app.use('/api/maintenance/backup', backupRouter({ backup: deps.backup }));
  app.use(
    '/api/maintenance',
    maintenanceRouter({
      db: deps.db,
      fileVersionsRepo: deps.fileVersionsRepo,
      fileRoot: deps.fileRoot,
      backupDir: deps.backupDir,
    }),
  );
  if (deps.staticDir) {
    app.use(express.static(deps.staticDir));
    app.get('*', (_req, res) => res.sendFile('index.html', { root: deps.staticDir }));
  }
  app.use(errorHandler);
  return app;
}
