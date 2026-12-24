import { ApiError } from '../middleware/errorHandler.js';
import type { Viewer } from '../auth/types.js';
import type { createCategoriesRepo } from '../db/categoriesRepo.js';

/** Throws unless the viewer can put a document in this category. Null means none, which is fine. */
export function assertValidCategory(
  categoryId: string | null,
  categoriesRepo: ReturnType<typeof createCategoriesRepo>,
  viewer: Viewer,
): void {
  if (!categoryId) return;
  const cat = categoriesRepo.getById(categoryId, viewer);
  if (!cat || cat.disabledAt) {
    throw new ApiError(
      400,
      'UNKNOWN_OR_DISABLED_CATEGORY',
      `category '${categoryId}' is not available`,
    );
  }
}
