import { Router } from 'express';
import { requireAdmin } from '../auth/requireAdmin.js';
import { deleteForever, type PurgeDeps } from '../bin/purge.js';
import { ApiError } from '../middleware/errorHandler.js';

const notInBin = (): ApiError =>
  new ApiError(404, 'NOT_FOUND', 'document is not in the recycle bin');

export function binRouter(deps: PurgeDeps): Router {
  const r = Router();

  r.get('/', (_req, res, next) => {
    try {
      res.json({ items: deps.repo.listDeleted() });
    } catch (e) {
      next(e);
    }
  });

  r.post('/:id/restore', (req, res, next) => {
    try {
      const id = req.params.id ?? '';
      if (!deps.repo.restore(id)) throw notInBin();
      res.json(deps.repo.getById(id));
    } catch (e) {
      next(e);
    }
  });

  r.delete('/:id', requireAdmin(), async (req, res, next) => {
    try {
      if (!(await deleteForever(deps, req.params.id ?? ''))) throw notInBin();
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  return r;
}
