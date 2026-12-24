import { Router } from 'express';
import { BulkChangeSchema } from '../../../shared/schemas.js';
import { requireUser } from '../auth/types.js';
import { applyBulkChange } from '../db/bulkChange.js';
import { assertValidCategory } from './checks.js';
import type { DB } from '../db/connection.js';
import type { createCategoriesRepo } from '../db/categoriesRepo.js';
import type { createDocumentsRepo } from '../db/documentsRepo.js';

interface Deps {
  db: DB;
  repo: ReturnType<typeof createDocumentsRepo>;
  categoriesRepo: ReturnType<typeof createCategoriesRepo>;
}

export function bulkRouter(deps: Deps): Router {
  const r = Router();

  r.post('/', (req, res, next) => {
    try {
      const input = BulkChangeSchema.parse(req.body);
      const viewer = requireUser(req);
      if (input.change.kind === 'category') {
        assertValidCategory(input.change.categoryId, deps.categoriesRepo, viewer);
      }
      res.json(applyBulkChange(deps, input, viewer, new Date().toISOString()));
    } catch (e) {
      next(e);
    }
  });

  return r;
}
