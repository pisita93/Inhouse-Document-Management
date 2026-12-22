import { Router } from 'express';
import { NOT_CONFIGURED, type BackupService } from '../backup/service.js';
import { ApiError } from '../middleware/errorHandler.js';

interface Deps {
  backup?: BackupService;
}

export function backupRouter({ backup }: Deps): Router {
  const r = Router();
  r.get('/', (_req, res) => {
    res.json(backup?.status() ?? NOT_CONFIGURED);
  });
  r.post('/', (_req, res, next) => {
    if (!backup) {
      next(new ApiError(409, 'BACKUP_NOT_CONFIGURED', 'BACKUP_DIR is not set on the server'));
      return;
    }
    // The run goes on after this response; it never rejects.
    if (!backup.run()) {
      next(new ApiError(409, 'BACKUP_RUNNING', 'a backup is already running'));
      return;
    }
    res.status(202).json(backup.status());
  });
  return r;
}
